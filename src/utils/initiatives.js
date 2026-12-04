'use strict';

/**
 * Reglas de las iniciativas de zona (Conecta Valles y las que vengan).
 *
 * Todo lo que decide si un negocio "está dentro" vive aquí para que el
 * endpoint de miembros, el campo calculado de la ficha y "Mis negocios" usen
 * exactamente la misma regla. La elegibilidad se revisa al LEER, no solo al
 * inscribirse: un negocio que se suspende, se archiva o se muda fuera de la
 * zona desaparece solo, sin tocar su adhesión.
 *
 * Las lecturas van por strapi.db.query (capa de base, sin sanitizado): nada de
 * lo que sale de aquí se devuelve tal cual al cliente; los controllers arman
 * la respuesta con campos explícitos.
 */

const crypto = require('crypto');

const INITIATIVE_UID = 'api::initiative.initiative';
const MEMBERSHIP_UID = 'api::initiative-membership.initiative-membership';
const BUSINESS_UID = 'api::business.business';

const TIMEZONE = process.env.BUSINESS_TIMEZONE || 'America/Mexico_City';

// Espera para volver a solicitar tras retirarse o ser rechazado: cada
// solicitud manda un correo al admin y sin esto se podía hacer un ciclo.
const REAPPLY_COOLDOWN_MS = 24 * 60 * 60 * 1000;

const MIN_PHOTOS = 3;

function termsHash(text) {
  return crypto.createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex');
}

/** "2026-12-03-2215" en hora de Jalisco, no del proceso (que corre en UTC). */
function versionStamp(date = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .formatToParts(date)
      .map((x) => [x.type, x.value])
  );
  return `${p.year}-${p.month}-${p.day}-${String(Number(p.hour) % 24).padStart(2, '0')}${p.minute}`;
}

/**
 * Id numérico de una relación tal como llega a un lifecycle o a un body:
 * número, string numérico, `{ id }`, `{ set: [...] }`, `{ connect: [...] }`.
 * Devuelve `undefined` si la relación no viene en el payload (no se tocó) y
 * `null` si viene vacía (se desconectó).
 */
function relationId(raw) {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') return /^\d+$/.test(raw) ? Number(raw) : undefined;
  if (Array.isArray(raw)) return raw.length ? relationId(raw[0]) : null;
  if (typeof raw === 'object') {
    if (Array.isArray(raw.set)) return raw.set.length ? relationId(raw.set[0]) : null;
    if (Array.isArray(raw.connect) && raw.connect.length) return relationId(raw.connect[0]);
    if (Array.isArray(raw.disconnect) && raw.disconnect.length) return null;
    if (raw.id !== undefined) return relationId(raw.id);
  }
  return undefined;
}

/** Busca una iniciativa por slug, documentId o id. Solo publicadas si `publishedOnly`. */
async function findInitiative(strapi, ref, { publishedOnly = true } = {}) {
  if (ref === undefined || ref === null || ref === '') return null;
  const value = String(ref);
  const or = [{ slug: value }, { documentId: value }];
  if (/^\d+$/.test(value)) or.push({ id: Number(value) });
  return strapi.db.query(INITIATIVE_UID).findOne({
    where: {
      $or: or,
      ...(publishedOnly ? { initiativeStatus: 'published' } : {}),
    },
    populate: { cities: { select: ['id', 'name', 'slug'] }, logo: true },
  });
}

function cityIdsOf(initiative) {
  return (initiative?.cities ?? []).map((c) => c.id);
}

/**
 * ¿Puede este negocio estar en la iniciativa? `business` necesita
 * businessStatus, archivedAt y city poblada.
 * Devuelve `{ eligible, reason }`; reason es un código estable para el front.
 */
function eligibility(business, initiative) {
  if (!business) return { eligible: false, reason: 'not_found' };
  if (business.archivedAt) return { eligible: false, reason: 'archived' };
  if (business.businessStatus !== 'published') return { eligible: false, reason: 'not_published' };
  const cityId = business.city?.id;
  if (!cityId) return { eligible: false, reason: 'no_city' };
  if (!cityIdsOf(initiative).includes(cityId)) return { eligible: false, reason: 'out_of_zone' };
  return { eligible: true, reason: null };
}

function filled(v) {
  return typeof v === 'string' ? v.trim().length > 0 : !!v;
}

/**
 * Checklist de requisitos mínimos. No bloquea la solicitud: el dueño ve qué le
 * falta y el admin lo ve al revisar.
 */
async function checkRequirements(strapi, businessId) {
  const business = await strapi.db.query(BUSINESS_UID).findOne({
    where: { id: businessId },
    select: ['id', 'description', 'shortDescription', 'hoursText', 'logoUrl', 'coverPhotoUrl'],
    populate: { logo: { select: ['id'] }, coverPhoto: { select: ['id'] }, geo: true, phones: true },
  });
  if (!business) return [];

  const [photoCount, hourCount] = await Promise.all([
    strapi.db.query('api::photo.photo').count({
      where: { business: businessId, photoStatus: 'approved' },
    }),
    strapi.db.query('api::business-hour.business-hour').count({ where: { business: businessId } }),
  ]);

  const geo = business.geo;
  return [
    {
      key: 'description',
      label: 'Descripción del negocio',
      ok: filled(business.description) || filled(business.shortDescription),
    },
    {
      key: 'image',
      label: 'Logo o foto de portada',
      ok: !!(business.logo || business.coverPhoto || filled(business.coverPhotoUrl) || filled(business.logoUrl)),
    },
    {
      key: 'photos',
      label: `Al menos ${MIN_PHOTOS} fotos en la galería`,
      ok: photoCount >= MIN_PHOTOS,
      current: photoCount,
    },
    {
      key: 'hours',
      label: 'Horario',
      ok: hourCount > 0 || filled(business.hoursText),
    },
    {
      key: 'phone',
      label: 'Teléfono o WhatsApp',
      ok: (business.phones ?? []).some((p) => filled(p?.number)),
    },
    {
      key: 'location',
      label: 'Ubicación en el mapa',
      ok: geo?.lat != null && geo?.lng != null,
    },
  ];
}

/**
 * Ids de los negocios que hoy se muestran como miembros: adhesión `active` Y
 * elegibles en este momento (publicado, no archivado, municipio en la zona).
 */
async function activeMemberBusinessIds(strapi, initiative) {
  const cityIds = cityIdsOf(initiative);
  if (!initiative || !cityIds.length) return [];

  const memberships = await strapi.db.query(MEMBERSHIP_UID).findMany({
    where: { initiative: initiative.id, membershipStatus: 'active' },
    select: ['id'],
    populate: { business: { select: ['id'] } },
  });
  const ids = [...new Set(memberships.map((m) => m.business?.id).filter(Boolean))];
  if (!ids.length) return [];

  const rows = await strapi.db.query(BUSINESS_UID).findMany({
    where: {
      id: { $in: ids },
      businessStatus: 'published',
      archivedAt: null,
      city: { id: { $in: cityIds } },
    },
    select: ['id'],
  });
  return rows.map((r) => r.id);
}

/**
 * Campo calculado de la ficha: iniciativas publicadas en las que el negocio
 * está activo y sigue siendo elegible. Solo datos públicos.
 */
async function publicInitiativesForBusiness(strapi, businessId) {
  const business = await strapi.db.query(BUSINESS_UID).findOne({
    where: { id: businessId },
    select: ['id', 'businessStatus', 'archivedAt'],
    populate: { city: { select: ['id'] } },
  });
  if (!business) return [];

  const memberships = await strapi.db.query(MEMBERSHIP_UID).findMany({
    where: { business: businessId, membershipStatus: 'active' },
    select: ['id'],
    populate: {
      initiative: {
        select: ['id', 'name', 'slug', 'initiativeStatus'],
        populate: { cities: { select: ['id'] }, logo: true },
      },
    },
  });

  return memberships
    .map((m) => m.initiative)
    .filter((i) => i && i.initiativeStatus === 'published' && eligibility(business, i).eligible)
    .map((i) => ({ slug: i.slug, name: i.name, logo: publicMedia(i.logo) }));
}

/** Solo lo que el front necesita de un archivo de media. */
function publicMedia(file) {
  if (!file) return null;
  return {
    url: file.url,
    alternativeText: file.alternativeText ?? null,
    width: file.width ?? null,
    height: file.height ?? null,
    formats: file.formats ?? null,
  };
}

/**
 * ¿Hay que pedirle al dueño que vuelva a aceptar? Cuando los términos
 * cambiaron desde que se aceptaron, o cuando quien los aceptó no es el dueño
 * actual (la inscribió el admin, o el negocio cambió de manos por un reclamo).
 */
function needsReaccept(membership, initiative, ownerId) {
  if (!membership || !['pending', 'active'].includes(membership.membershipStatus)) return false;
  if ((membership.termsVersionAccepted ?? null) !== (initiative.termsVersion ?? null)) return true;
  if (initiative.termsHash && membership.termsHashAccepted !== initiative.termsHash) return true;
  const acceptedById = membership.acceptedBy?.id ?? null;
  if (ownerId && acceptedById !== ownerId) return true;
  return false;
}

/** Desde cuándo puede volver a solicitar tras un rechazo o retiro (o null si ya puede). */
function reapplyAvailableAt(membership, now = Date.now()) {
  if (!membership) return null;
  let since = null;
  if (membership.membershipStatus === 'withdrawn') since = membership.withdrawnAt;
  if (membership.membershipStatus === 'rejected') since = membership.reviewedAt;
  if (!since) return null;
  const at = new Date(since).getTime() + REAPPLY_COOLDOWN_MS;
  return at > now ? new Date(at) : null;
}

module.exports = {
  INITIATIVE_UID,
  MEMBERSHIP_UID,
  REAPPLY_COOLDOWN_MS,
  termsHash,
  versionStamp,
  relationId,
  findInitiative,
  cityIdsOf,
  eligibility,
  checkRequirements,
  activeMemberBusinessIds,
  publicInitiativesForBusiness,
  publicMedia,
  needsReaccept,
  reapplyAvailableAt,
};
