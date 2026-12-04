'use strict';

// Sin router core a propósito: find/findOne genéricos de las adhesiones no
// existen para ningún rol (traen el aval y quién aceptó). El admin las ve en
// el panel, que no pasa por aquí. Lo que necesita el dueño está en `mine`.
module.exports = {
  routes: [
    {
      method: 'GET',
      path: '/initiative-memberships/mine',
      handler: 'initiative-membership.mine',
    },
    {
      method: 'POST',
      path: '/initiative-memberships',
      handler: 'initiative-membership.create',
      config: {
        middlewares: [
          { name: 'global::rate-limit-submit', config: { bucket: 'initiative-membership', key: 'user', max: 10 } },
        ],
      },
    },
    {
      method: 'POST',
      path: '/initiative-memberships/:id/withdraw',
      handler: 'initiative-membership.withdraw',
      config: {
        middlewares: [
          { name: 'global::rate-limit-submit', config: { bucket: 'initiative-membership', key: 'user', max: 10 } },
        ],
      },
    },
  ],
};
