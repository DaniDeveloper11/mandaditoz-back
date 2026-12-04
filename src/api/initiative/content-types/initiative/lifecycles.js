'use strict';

const { errors } = require('@strapi/utils');
const { termsHash, versionStamp, INITIATIVE_UID } = require('../../../../utils/initiatives');

/**
 * Términos versionados solos: una aceptación tiene que apuntar a un texto
 * concreto. Si el admin edita `termsText`, aquí se recalcula el hash, se pone
 * `termsUpdatedAt = ahora` y, si no tocó `termsVersion`, se genera una
 * (AAAA-MM-DD-hhmm). Las adhesiones guardan versión y hash de lo que se aceptó,
 * y `mine` marca needsReaccept cuando ya no coinciden.
 *
 * El panel manda el documento completo al guardar, así que "no tocó la
 * versión" = llegó igual a la guardada.
 */
function applyTerms(data, current) {
  // El hash lo escribe solo el sistema, nunca el panel.
  delete data.termsHash;
  if (data.termsText === undefined) return;

  const text = String(data.termsText ?? '').trim();
  const hash = text ? termsHash(text) : null;
  if (current && hash === (current.termsHash ?? null)) return;

  data.termsHash = hash;
  data.termsUpdatedAt = new Date();
  if (hash && (!data.termsVersion || (current && data.termsVersion === current.termsVersion))) {
    // Dos ediciones en el mismo minuto darían la misma versión para textos
    // distintos, y el POST de adhesión valida por versión: quien tuviera la
    // página vieja abierta aceptaría un texto que no vio. Se desempata con el
    // inicio del hash.
    let version = versionStamp();
    if (current && version === current.termsVersion) version = `${version}-${hash.slice(0, 6)}`;
    data.termsVersion = version;
  }
}

/**
 * La página pública vive en /<slug> (p. ej. /conecta-valles), una ruta estática
 * que le gana a /[city]: un municipio con el mismo slug quedaría inaccesible.
 */
async function assertSlugFree(slug) {
  if (!slug) return;
  const clash = await strapi.db.query('api::city.city').count({ where: { slug } });
  if (clash) {
    throw new errors.ApplicationError(
      `El slug "${slug}" ya lo usa un municipio. Elige otro: la página de la iniciativa y la del municipio chocarían.`
    );
  }
}

module.exports = {
  async beforeCreate(event) {
    const data = event.params.data;
    await assertSlugFree(data.slug);
    applyTerms(data, null);
  },

  async beforeUpdate(event) {
    const data = event.params.data;
    const current = await strapi.db.query(INITIATIVE_UID).findOne({
      where: event.params.where,
      select: ['id', 'slug', 'termsVersion', 'termsHash'],
    });
    if (data.slug !== undefined && data.slug !== current?.slug) await assertSlugFree(data.slug);
    applyTerms(data, current);
  },
};
