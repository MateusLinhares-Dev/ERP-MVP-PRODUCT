import { readBarterBalance } from '../../server/modules/sales/index.js';
import { defineApi, queryParam } from '../../server/shared/http/api-handler.js';

export default defineApi({
  GET: {
    access: 'user',
    handle: ({ identity, req }) =>
      readBarterBalance(identity, {
        name: queryParam(req, 'name'),
        saleId: queryParam(req, 'saleId'),
        ticket: queryParam(req, 'ticket'),
      }),
  },
});
