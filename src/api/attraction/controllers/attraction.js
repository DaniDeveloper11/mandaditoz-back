'use strict';

const { createCoreController } = require('@strapi/strapi').factories;

// Populate fijo. `initiatives` se filtra a las publicadas: sin eso,
// ?populate=initiatives mostraría iniciativas en borrador (nombre, términos...).
const PUBLIC_POPULATE = {
  photos: true,
  geo: true,
  city: { fields: ['name', 'slug'] },
  initiatives: { fields: ['name', 'slug'], filters: { initiativeStatus: 'published' } },
};

module.exports = createCoreController('api::attraction.attraction', ({ strapi }) => ({
  // Filtrables con los filtros normales de Strapi, p. ej.
  // ?filters[initiatives][slug][$eq]=conecta-valles o ?filters[city][slug][$eq]=etzatlan
  async find(ctx) {
    ctx.query = {
      ...ctx.query,
      populate: PUBLIC_POPULATE,
      filters: { $and: [ctx.query?.filters ?? {}, { attractionStatus: 'published' }] },
      sort: ctx.query?.sort ?? ['featuredOrder:asc', 'name:asc'],
    };
    return super.find(ctx);
  },

  // Acepta slug o documentId.
  async findOne(ctx) {
    const ref = String(ctx.params.id ?? '');
    const row = await strapi.db.query('api::attraction.attraction').findOne({
      where: { $or: [{ slug: ref }, { documentId: ref }], attractionStatus: 'published' },
      select: ['documentId'],
    });
    if (!row) return ctx.notFound();
    ctx.params.id = row.documentId;
    ctx.query = { ...ctx.query, populate: PUBLIC_POPULATE };
    return super.findOne(ctx);
  },
}));
