'use strict';

const { createCoreController } = require('@strapi/strapi').factories;
const { findInitiative, activeMemberBusinessIds } = require('../../../utils/initiatives');

const BUSINESS_UID = 'api::business.business';

// Populate fijo: nunca se toma ctx.query.populate. `cities` apunta a municipios
// (públicos) y los aliados son un componente; no hay relación por la que
// llegar a borradores ni a users.
const PUBLIC_POPULATE = {
  cities: { fields: ['name', 'slug'] },
  logo: true,
  coverPhoto: true,
  partners: { populate: { logo: true } },
  seo: { populate: { ogImage: true } },
};

// Lo único que sale de un negocio miembro. Nunca owner, outreach*, submitter*.
const MEMBER_FIELDS = [
  'name', 'slug', 'shortDescription', 'logoUrl', 'coverPhotoUrl',
  'ratingAverage', 'ratingCount', 'reviewCount', 'isVerified', 'priceLevel', 'isMobile',
  'visibleInAllCities',
];
const MEMBER_POPULATE = {
  logo: true,
  coverPhoto: true,
  category: { fields: ['name', 'slug', 'icon', 'color'] },
  city: { fields: ['name', 'slug'] },
  // Dirección pública de la ficha, para la tarjeta.
  address: true,
};

const SLUG_RE = /^[a-z0-9-]{1,120}$/;

module.exports = createCoreController('api::initiative.initiative', ({ strapi }) => ({
  async find(ctx) {
    // Sin condición de sesión, igual que city-post: una iniciativa no tiene
    // dueño y nadie la lee en borrador por la API.
    ctx.query = {
      ...ctx.query,
      populate: PUBLIC_POPULATE,
      filters: { $and: [ctx.query?.filters ?? {}, { initiativeStatus: 'published' }] },
    };
    return super.find(ctx);
  },

  // Acepta slug o documentId: el front la pide por slug.
  async findOne(ctx) {
    const initiative = await findInitiative(strapi, ctx.params.id);
    if (!initiative) return ctx.notFound();
    ctx.params.id = initiative.documentId;
    ctx.query = { ...ctx.query, populate: PUBLIC_POPULATE };
    return super.findOne(ctx);
  },

  /**
   * GET /api/initiatives/:slug/members?city=<slug>&category=<slug>&page=&pageSize=
   *
   * Negocios con adhesión activa que HOY siguen siendo elegibles. Filtros por
   * lista blanca (solo `city` y `category`, por slug): nada de `filters[...]`
   * del cliente, que convertiría la ruta en un oráculo sobre adhesiones o
   * dueños. Campos del negocio explícitos.
   */
  async members(ctx) {
    const initiative = await findInitiative(strapi, ctx.params.slug);
    if (!initiative) return ctx.notFound();

    const ids = await activeMemberBusinessIds(strapi, initiative);

    const city = typeof ctx.query.city === 'string' && SLUG_RE.test(ctx.query.city) ? ctx.query.city : null;
    const category =
      typeof ctx.query.category === 'string' && SLUG_RE.test(ctx.query.category) ? ctx.query.category : null;

    const filters = { id: { $in: ids.length ? ids : [-1] } };
    if (city) filters.city = { slug: city };
    if (category) {
      filters.$or = [{ category: { slug: category } }, { category: { parent: { slug: category } } }];
    }

    const maxLimit = strapi.config.get('api.rest.maxLimit', 100);
    const pageSize = Math.min(Math.max(parseInt(ctx.query.pageSize, 10) || 24, 1), maxLimit);
    const page = Math.max(parseInt(ctx.query.page, 10) || 1, 1);

    const docs = strapi.documents(BUSINESS_UID);
    const [results, total, categoryRows] = await Promise.all([
      docs.findMany({
        filters,
        fields: MEMBER_FIELDS,
        populate: MEMBER_POPULATE,
        sort: ['ratingAverage:desc', 'name:asc'],
        limit: pageSize,
        start: (page - 1) * pageSize,
      }),
      docs.count({ filters }),
      // Facetas para el filtro del front: categorías presentes entre TODOS los
      // miembros (no solo los de esta página ni los del filtro actual).
      ids.length
        ? strapi.db.query(BUSINESS_UID).findMany({
            where: { id: { $in: ids } },
            select: ['id'],
            populate: { category: { select: ['name', 'slug'] } },
          })
        : [],
    ]);

    const categories = new Map();
    for (const row of categoryRows) {
      if (row.category?.slug) categories.set(row.category.slug, { name: row.category.name, slug: row.category.slug });
    }

    return {
      data: results,
      meta: {
        initiative: { slug: initiative.slug, name: initiative.name },
        cities: (initiative.cities ?? []).map((c) => ({ name: c.name, slug: c.slug })),
        categories: [...categories.values()].sort((a, b) => a.name.localeCompare(b.name, 'es')),
        pagination: { page, pageSize, pageCount: Math.ceil(total / pageSize), total },
      },
    };
  },

  /** GET /api/initiatives/:slug/terms — el texto vigente con su versión. */
  async terms(ctx) {
    const initiative = await findInitiative(strapi, ctx.params.slug);
    if (!initiative) return ctx.notFound();
    return {
      data: {
        name: initiative.name,
        slug: initiative.slug,
        termsText: initiative.termsText ?? null,
        termsVersion: initiative.termsVersion ?? null,
        termsUpdatedAt: initiative.termsUpdatedAt ?? null,
      },
    };
  },
}));
