'use strict';

/**
 * Correos de las adhesiones a iniciativas, por Resend (mismo patrón que claim).
 * Todo lo que escribe un usuario o el admin (nombre del negocio, reviewNote)
 * pasa por esc() antes de entrar a la plantilla. Ningún envío lanza: un correo
 * que falla no debe deshacer la adhesión.
 */

const { renderBrandedEmail, esc } = require('./email-template');

const frontendBase = () => (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');
const adminBase = () => process.env.PUBLIC_ADMIN_URL || 'http://localhost:1337/admin';

async function send(strapi, { to, subject, html }, tag) {
  try {
    await strapi.plugin('email').service('email').send({ to, from: process.env.EMAIL_FROM, subject, html });
    strapi.log.info(`[initiative.email] ${tag} enviado a ${to}`);
  } catch (err) {
    strapi.log.error(`[initiative.email] Error enviando ${tag} a ${to}:`, err);
  }
}

/** Al admin, en cada solicitud nueva (o re-solicitud) de un dueño. */
async function sendAdminRequestEmail(strapi, { membership, business, initiative, user, requirements }) {
  const to = process.env.ADMIN_NOTIFICATION_EMAIL;
  if (!to) {
    strapi.log.warn('[initiative.email] ADMIN_NOTIFICATION_EMAIL no configurado; se omite aviso al admin');
    return;
  }
  const url = `${adminBase()}/content-manager/collection-types/api::initiative-membership.initiative-membership/${membership.documentId}`;
  const missing = (requirements ?? []).filter((r) => !r.ok).map((r) => r.label);

  const html = renderBrandedEmail({
    preheader: `${business.name} quiere unirse a ${initiative.name}.`,
    title: `Solicitud para ${initiative.name}`,
    greeting: `<strong style="color:#1C1410;">${esc(business.name)}</strong> aceptó los términos y pidió unirse a <strong style="color:#1C1410;">${esc(initiative.name)}</strong>.`,
    details: [
      { label: 'Negocio', value: business.name },
      { label: 'Municipio', value: business.city?.name ?? '—' },
      { label: 'Cuenta', value: user?.email ?? '—' },
      { label: 'Términos aceptados', value: membership.termsVersionAccepted ?? '—' },
      {
        label: 'Requisitos',
        value: missing.length ? `Le falta: ${missing.join(', ')}` : 'Cumple todos',
      },
    ],
    cta: { url, label: 'Revisar en el panel' },
    calloutHtml: 'Para aprobarla cambia <strong>membershipStatus</strong> a <strong>active</strong>; para rechazarla, a <strong>rejected</strong> y escribe el motivo en <strong>reviewNote</strong> (le llega al dueño).',
    footerNote: 'Notificación interna del admin',
  });

  await send(strapi, { to, subject: `Solicitud para ${initiative.name}: ${business.name}`, html }, 'aviso admin');
}

/** Al dueño, cuando el admin aprueba o rechaza. Sin dueño no hay a quién avisar. */
async function sendOwnerDecisionEmail(strapi, { status, business, initiative, reviewNote }) {
  const owner = business?.owner;
  if (!owner?.email) return;
  const name = owner.displayName || owner.username || '';
  const approved = status === 'active';

  const html = approved
    ? renderBrandedEmail({
        preheader: `${business.name} ya es parte de ${initiative.name}.`,
        title: `¡Bienvenido a ${initiative.name}!`,
        greeting: `Hola${name ? `, <strong style="color:#1C1410;">${esc(name)}</strong>` : ''}. <strong style="color:#1C1410;">${esc(business.name)}</strong> ya forma parte de <strong style="color:#1C1410;">${esc(initiative.name)}</strong>.`,
        body: '<p style="margin:0;">Tu ficha ya muestra la insignia y tu negocio aparece en la página de la iniciativa.</p>',
        cta: { url: `${frontendBase()}/${initiative.slug}`, label: `Ver ${initiative.name}` },
      })
    : renderBrandedEmail({
        preheader: `Tu solicitud para ${initiative.name} no fue aprobada.`,
        title: 'Solicitud no aprobada',
        greeting: `Hola${name ? `, <strong style="color:#1C1410;">${esc(name)}</strong>` : ''}. Revisamos la solicitud de <strong style="color:#1C1410;">${esc(business.name)}</strong> para <strong style="color:#1C1410;">${esc(initiative.name)}</strong> y por ahora no fue aprobada.`,
        body: reviewNote
          ? `<p style="margin:0 0 8px 0;"><strong style="color:#1C1410;">Motivo:</strong></p><p style="margin:0;">${esc(reviewNote)}</p>`
          : '',
        cta: { url: `${frontendBase()}/mis-negocios`, label: 'Ir a Mis negocios' },
        calloutHtml: 'Cuando lo corrijas puedes volver a solicitarlo desde Mis negocios.',
      });

  const subject = approved
    ? `${business.name} ya es parte de ${initiative.name}`
    : `Tu solicitud para ${initiative.name} no fue aprobada`;
  await send(strapi, { to: owner.email, subject, html }, approved ? 'aprobación' : 'rechazo');
}

module.exports = { sendAdminRequestEmail, sendOwnerDecisionEmail };
