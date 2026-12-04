'use strict';

const { errors } = require('@strapi/utils');

// Rutas estáticas del front en la raíz que le ganan a /[city]. Un municipio con
// uno de estos slugs quedaría inaccesible. Las iniciativas se revisan además
// contra la base, porque su slug lo elige el admin.
const RESERVED_CITY_SLUGS = ['conecta-valles'];

async function assertSlugAllowed(slug) {
  if (!slug) return;
  if (RESERVED_CITY_SLUGS.includes(slug)) {
    throw new errors.ApplicationError(`El slug "${slug}" está reservado para una página del sitio. Elige otro.`);
  }
  const clash = await strapi.db.query('api::initiative.initiative').count({ where: { slug } });
  if (clash) {
    throw new errors.ApplicationError(`El slug "${slug}" ya lo usa una iniciativa. Elige otro.`);
  }
}

module.exports = {
  async beforeCreate(event) {
    await assertSlugAllowed(event.params.data?.slug);
  },

  async beforeUpdate(event) {
    const slug = event.params.data?.slug;
    if (slug === undefined) return;
    const current = await strapi.db.query('api::city.city').findOne({
      where: event.params.where,
      select: ['slug'],
    });
    if (slug !== current?.slug) await assertSlugAllowed(slug);
  },
};
