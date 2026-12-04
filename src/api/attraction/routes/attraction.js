'use strict';

const { createCoreRouter } = require('@strapi/strapi').factories;

// Solo lectura: los atractivos se capturan exclusivamente en el panel admin.
module.exports = createCoreRouter('api::attraction.attraction', {
  only: ['find', 'findOne'],
});
