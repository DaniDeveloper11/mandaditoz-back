'use strict';

module.exports = {
  routes: [
    {
      method: 'GET',
      path: '/initiatives/:slug/members',
      handler: 'initiative.members',
    },
    {
      method: 'GET',
      path: '/initiatives/:slug/terms',
      handler: 'initiative.terms',
    },
  ],
};
