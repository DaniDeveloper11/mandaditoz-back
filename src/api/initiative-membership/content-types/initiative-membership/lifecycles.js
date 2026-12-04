'use strict';

const { errors } = require('@strapi/utils');
const { relationId, findInitiative, MEMBERSHIP_UID } = require('../../../../utils/initiatives');
const { sendOwnerDecisionEmail } = require('../../../../utils/initiative-emails');

/**
 * Reglas de la adhesión que tienen que valer también en el panel admin (que
 * no pasa por el controller):
 *
 * - Inscrita por el admin (`enrollmentSource = 'admin'`) exige método y fecha
 *   del aval. Es la única prueba si un negocio dice "yo nunca acepté".
 * - `uniqueKey = "<businessId>:<initiativeId>"`: una adhesión por negocio e
 *   iniciativa. Aquí se revisa para dar un error legible; el índice UNIQUE de
 *   008-initiatives.sql es el candado real contra dos POST simultáneos.
 * - Al cambiar `membershipStatus`, se sella la fecha (reviewedAt/withdrawnAt) y,
 *   si el admin aprobó o rechazó, se avisa al dueño. El estado previo se lee en
 *   beforeUpdate porque en afterUpdate ya no existe, y viaja en event.state.
 */

const DECISION_STATUSES = ['active', 'rejected'];

function fail(message) {
  throw new errors.ApplicationError(message);
}

function assertConsent({ consentMethod, consentAt }) {
  if (!consentMethod || !consentAt) {
    fail('Para inscribir un negocio desde el panel registra cómo y cuándo dio su aval (consentMethod y consentAt).');
  }
}

async function assertUnique(uniqueKey, ownId) {
  const where = { uniqueKey, ...(ownId ? { id: { $ne: ownId } } : {}) };
  const clash = await strapi.db.query(MEMBERSHIP_UID).count({ where });
  if (clash) {
    throw new errors.ApplicationError('Este negocio ya tiene una adhesión a esta iniciativa. Edita la existente.', {
      code: 'MEMBERSHIP_EXISTS',
    });
  }
}

function stampStatus(data, newStatus, prevStatus) {
  if (!newStatus || newStatus === prevStatus) return;
  if (DECISION_STATUSES.includes(newStatus)) data.reviewedAt = new Date();
  if (newStatus === 'withdrawn') data.withdrawnAt = new Date();
}

/** En alta por admin, la aceptación apunta a los términos vigentes de ese momento. */
async function fillAdminAcceptance(data, initiativeId) {
  const initiative = await findInitiative(strapi, initiativeId, { publishedOnly: false });
  if (!initiative) fail('La iniciativa no existe.');
  if (!data.termsVersionAccepted) data.termsVersionAccepted = initiative.termsVersion ?? null;
  if (!data.termsHashAccepted) data.termsHashAccepted = initiative.termsHash ?? null;
  if (!data.acceptedAt) data.acceptedAt = new Date();
}

async function notifyDecision(membershipId, prevStatus) {
  const m = await strapi.db.query(MEMBERSHIP_UID).findOne({
    where: { id: membershipId },
    populate: {
      business: {
        select: ['id', 'name', 'slug'],
        populate: { owner: { select: ['id', 'email', 'username', 'displayName'] } },
      },
      initiative: { select: ['id', 'name', 'slug'] },
    },
  });
  if (!m || m.membershipStatus === prevStatus || !DECISION_STATUSES.includes(m.membershipStatus)) return;
  if (!m.business || !m.initiative) return;
  // Se lee aquí, dentro de la transacción del guardado (fuera de ella la fila
  // recién creada todavía no es visible), y el envío va después, para que un
  // Resend lento o caído no retrase ni deshaga el guardado.
  setImmediate(() =>
    sendOwnerDecisionEmail(strapi, {
      status: m.membershipStatus,
      business: m.business,
      initiative: m.initiative,
      reviewNote: m.reviewNote,
    })
  );
}

module.exports = {
  async beforeCreate(event) {
    const data = event.params.data;
    delete data.uniqueKey;

    const businessId = relationId(data.business);
    const initiativeId = relationId(data.initiative);
    if (!businessId || !initiativeId) fail('Elige el negocio y la iniciativa.');

    if ((data.enrollmentSource ?? 'admin') === 'admin') {
      assertConsent(data);
      await fillAdminAcceptance(data, initiativeId);
    }

    data.uniqueKey = `${businessId}:${initiativeId}`;
    await assertUnique(data.uniqueKey, null);
    stampStatus(data, data.membershipStatus ?? 'pending', null);
    event.state = { ...(event.state ?? {}), prevStatus: null };
  },

  async afterCreate(event) {
    // Alta directa como activa por el admin en un negocio que ya tiene dueño.
    await notifyDecision(event.result.id, null);
  },

  async beforeUpdate(event) {
    const data = event.params.data;
    delete data.uniqueKey;

    const current = await strapi.db.query(MEMBERSHIP_UID).findOne({
      where: event.params.where,
      populate: { business: { select: ['id'] }, initiative: { select: ['id'] } },
    });
    if (!current) return;
    event.state = { ...(event.state ?? {}), prevStatus: current.membershipStatus };

    const rawBusiness = relationId(data.business);
    const rawInitiative = relationId(data.initiative);
    const businessId = rawBusiness === undefined ? current.business?.id : rawBusiness;
    const initiativeId = rawInitiative === undefined ? current.initiative?.id : rawInitiative;
    if (!businessId || !initiativeId) fail('La adhesión necesita negocio e iniciativa.');

    const uniqueKey = `${businessId}:${initiativeId}`;
    if (uniqueKey !== current.uniqueKey) {
      await assertUnique(uniqueKey, current.id);
      data.uniqueKey = uniqueKey;
    }

    const merged = (k) => (data[k] !== undefined ? data[k] : current[k]);
    if (merged('enrollmentSource') === 'admin') {
      assertConsent({ consentMethod: merged('consentMethod'), consentAt: merged('consentAt') });
      if (!merged('termsVersionAccepted') || !merged('acceptedAt')) {
        await fillAdminAcceptance(data, initiativeId);
      }
    }

    stampStatus(data, data.membershipStatus, current.membershipStatus);
  },

  async afterUpdate(event) {
    const prevStatus = event.state?.prevStatus;
    if (prevStatus === undefined) return;
    await notifyDecision(event.result.id, prevStatus);
  },
};
