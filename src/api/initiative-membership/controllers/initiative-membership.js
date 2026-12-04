'use strict';

const { createCoreController } = require('@strapi/strapi').factories;
const {
  MEMBERSHIP_UID,
  INITIATIVE_UID,
  findInitiative,
  cityIdsOf,
  eligibility,
  checkRequirements,
  needsReaccept,
  reapplyAvailableAt,
  publicMedia,
} = require('../../../utils/initiatives');
const { sendAdminRequestEmail } = require('../../../utils/initiative-emails');

const BUSINESS_UID = 'api::business.business';
const OPEN_STATUSES = ['pending', 'active'];

// Acepta id numérico o documentId. Nunca un objeto: el body solo trae refs.
async function findBusinessRow(strapi, raw) {
  if (raw === undefined || raw === null || raw === '' || typeof raw === 'object') return null;
  const ref = String(raw);
  const where = /^\d+$/.test(ref) ? { id: Number(ref) } : { documentId: ref };
  return strapi.db.query(BUSINESS_UID).findOne({
    where,
    select: ['id', 'documentId', 'name', 'slug', 'businessStatus', 'archivedAt'],
    populate: { owner: { select: ['id'] }, city: { select: ['id', 'name', 'slug'] } },
  });
}

function isUniqueViolation(err) {
  return (
    err?.details?.code === 'MEMBERSHIP_EXISTS' ||
    err?.code === '23505' ||
    err?.cause?.code === '23505' ||
    /unique/i.test(String(err?.message ?? ''))
  );
}

/** Lo que ve el dueño de su adhesión. Sin aval, hash ni acceptedBy. */
function ownerView(m, initiative, ownerId) {
  if (!m) return null;
  return {
    documentId: m.documentId,
    membershipStatus: m.membershipStatus,
    enrollmentSource: m.enrollmentSource,
    termsVersionAccepted: m.termsVersionAccepted ?? null,
    acceptedAt: m.acceptedAt ?? null,
    reviewedAt: m.reviewedAt ?? null,
    reviewNote: m.reviewNote ?? null,
    withdrawnAt: m.withdrawnAt ?? null,
    needsReaccept: needsReaccept(m, initiative, ownerId),
    canReapplyAt: reapplyAvailableAt(m),
  };
}

module.exports = createCoreController(MEMBERSHIP_UID, ({ strapi }) => ({
  /**
   * GET /api/initiative-memberships/mine
   *
   * Todo lo que necesita "Mis negocios" en una llamada: por cada negocio del
   * usuario, el checklist de requisitos y, por cada iniciativa publicada que
   * cubre su municipio (o en la que ya tiene adhesión), si es elegible y el
   * estado de su adhesión.
   */
  async mine(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();

    const businesses = await strapi.db.query(BUSINESS_UID).findMany({
      where: { owner: user.id, archivedAt: null },
      select: ['id', 'documentId', 'name', 'slug', 'businessStatus', 'archivedAt'],
      populate: { city: { select: ['id', 'name', 'slug'] } },
      orderBy: { updatedAt: 'desc' },
    });
    if (!businesses.length) return { data: [] };

    const [initiatives, memberships] = await Promise.all([
      strapi.db.query(INITIATIVE_UID).findMany({
        where: { initiativeStatus: 'published' },
        select: ['id', 'documentId', 'name', 'slug', 'tagline', 'termsVersion', 'termsHash', 'termsUpdatedAt'],
        populate: { cities: { select: ['id', 'name', 'slug'] }, logo: true },
      }),
      strapi.db.query(MEMBERSHIP_UID).findMany({
        where: { business: { id: { $in: businesses.map((b) => b.id) } } },
        populate: {
          business: { select: ['id'] },
          initiative: { select: ['id'] },
          acceptedBy: { select: ['id'] },
        },
      }),
    ]);

    const membershipOf = (b, i) =>
      memberships.find((m) => m.business?.id === b.id && m.initiative?.id === i.id) ?? null;

    const data = [];
    for (const b of businesses) {
      const requirements = await checkRequirements(strapi, b.id);
      data.push({
        business: {
          documentId: b.documentId,
          name: b.name,
          slug: b.slug,
          businessStatus: b.businessStatus,
          city: b.city ? { name: b.city.name, slug: b.city.slug } : null,
        },
        requirements,
        requirementsMet: requirements.every((r) => r.ok),
        initiatives: initiatives
          .filter((i) => cityIdsOf(i).includes(b.city?.id) || membershipOf(b, i))
          .map((i) => ({
            initiative: {
              documentId: i.documentId,
              slug: i.slug,
              name: i.name,
              tagline: i.tagline ?? null,
              logo: publicMedia(i.logo),
              termsVersion: i.termsVersion ?? null,
              termsUpdatedAt: i.termsUpdatedAt ?? null,
            },
            ...eligibility(b, i),
            membership: ownerView(membershipOf(b, i), i, user.id),
          })),
      });
    }
    return { data };
  },

  /**
   * POST /api/initiative-memberships
   * Body: { data: { business, initiative, termsVersion } } — nada más se lee.
   *
   * Estado, origen y quién acepta los fija el servidor: mandar
   * `membershipStatus: 'active'` o un `acceptedBy` ajeno no tiene efecto.
   * Una sola adhesión por negocio + iniciativa: re-solicitar reutiliza la fila.
   */
  async create(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();

    const body = ctx.request.body?.data ?? ctx.request.body ?? {};
    const termsVersion = typeof body.termsVersion === 'string' ? body.termsVersion.trim() : '';

    const business = await findBusinessRow(strapi, body.business);
    if (!business) return ctx.notFound('Negocio no encontrado');
    if (business.owner?.id !== user.id) return ctx.forbidden('Este negocio no es tuyo.');

    const initiative = await findInitiative(strapi, typeof body.initiative === 'object' ? null : body.initiative);
    if (!initiative) return ctx.notFound('Iniciativa no encontrada');

    const elig = eligibility(business, initiative);
    if (!elig.eligible) {
      return ctx.forbidden('Este negocio no puede unirse a esta iniciativa.', { code: 'NOT_ELIGIBLE', reason: elig.reason });
    }
    if (!initiative.termsVersion) {
      return ctx.badRequest('La iniciativa todavía no publica sus términos.', { code: 'NO_TERMS' });
    }
    if (termsVersion !== initiative.termsVersion) {
      return ctx.badRequest('Los términos cambiaron. Vuelve a leerlos y acéptalos.', {
        code: 'TERMS_OUTDATED',
        termsVersion: initiative.termsVersion,
      });
    }

    const acceptance = {
      termsVersionAccepted: initiative.termsVersion,
      termsHashAccepted: initiative.termsHash ?? null,
      acceptedAt: new Date(),
      acceptedBy: user.documentId,
      enrollmentSource: 'owner',
    };

    const existing = await strapi.db.query(MEMBERSHIP_UID).findOne({
      where: { business: business.id, initiative: initiative.id },
      populate: { acceptedBy: { select: ['id'] } },
    });

    let saved;
    let notifyAdmin = false;
    try {
      if (existing && OPEN_STATUSES.includes(existing.membershipStatus)) {
        // Ya pendiente o activa: solo se vuelve a aceptar si hace falta
        // (términos nuevos o dueño nuevo). El estado no cambia.
        if (!needsReaccept(existing, initiative, user.id)) {
          return ctx.conflict(
            existing.membershipStatus === 'active'
              ? 'Este negocio ya forma parte de la iniciativa.'
              : 'Ya enviaste la solicitud. Te avisaremos cuando la revisemos.',
            { code: 'MEMBERSHIP_EXISTS', membershipStatus: existing.membershipStatus }
          );
        }
        saved = await strapi.documents(MEMBERSHIP_UID).update({ documentId: existing.documentId, data: acceptance });
      } else if (existing) {
        const availableAt = reapplyAvailableAt(existing);
        if (availableAt) {
          ctx.set('Retry-After', String(Math.ceil((availableAt.getTime() - Date.now()) / 1000)));
          return ctx.tooManyRequests('Podrás volver a solicitarlo 24 horas después.', {
            code: 'REAPPLY_COOLDOWN',
            canReapplyAt: availableAt,
          });
        }
        saved = await strapi.documents(MEMBERSHIP_UID).update({
          documentId: existing.documentId,
          data: { ...acceptance, membershipStatus: 'pending', reviewedAt: null, reviewNote: null, withdrawnAt: null },
        });
        notifyAdmin = true;
      } else {
        saved = await strapi.documents(MEMBERSHIP_UID).create({
          data: {
            ...acceptance,
            business: business.documentId,
            initiative: initiative.documentId,
            membershipStatus: 'pending',
          },
        });
        notifyAdmin = true;
        ctx.status = 201;
      }
    } catch (err) {
      // Dos POST casi simultáneos: el índice UNIQUE de uniqueKey deja pasar uno.
      if (isUniqueViolation(err)) {
        return ctx.conflict('Ya enviaste la solicitud. Te avisaremos cuando la revisemos.', { code: 'MEMBERSHIP_EXISTS' });
      }
      throw err;
    }

    if (notifyAdmin) {
      const requirements = await checkRequirements(strapi, business.id);
      setImmediate(() =>
        sendAdminRequestEmail(strapi, { membership: saved, business, initiative, user, requirements })
      );
    }

    const row = await strapi.db.query(MEMBERSHIP_UID).findOne({
      where: { documentId: saved.documentId },
      populate: { acceptedBy: { select: ['id'] } },
    });
    return { data: ownerView(row, initiative, user.id) };
  },

  /** POST /api/initiative-memberships/:id/withdraw — el dueño se sale. */
  async withdraw(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();

    const m = await strapi.db.query(MEMBERSHIP_UID).findOne({
      where: { documentId: String(ctx.params.id ?? '') },
      populate: { business: { select: ['id'], populate: { owner: { select: ['id'] } } } },
    });
    if (!m) return ctx.notFound();
    if (m.business?.owner?.id !== user.id) return ctx.forbidden('Este negocio no es tuyo.');
    if (!OPEN_STATUSES.includes(m.membershipStatus)) {
      return ctx.conflict('Esta adhesión no está activa ni pendiente.', { code: 'NOT_OPEN' });
    }

    await strapi.documents(MEMBERSHIP_UID).update({
      documentId: m.documentId,
      data: { membershipStatus: 'withdrawn' },
    });
    return { data: { documentId: m.documentId, membershipStatus: 'withdrawn' } };
  },
}));
