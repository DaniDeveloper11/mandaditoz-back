'use strict';

const { createCoreRouter } = require('@strapi/strapi').factories;

// Solo lectura: la iniciativa se captura exclusivamente en el panel admin.
module.exports = createCoreRouter('api::initiative.initiative', {
  only: ['find', 'findOne'],
});
