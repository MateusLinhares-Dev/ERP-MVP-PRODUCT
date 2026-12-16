import { changeSale, listSaleReceivables } from '../../server/modules/sales/index.js';
import { defineApi, type Body } from '../../server/shared/http/api-handler.js';

export default defineApi({
  GET: {
    access: 'user',
    handle: ({ identity }) => listSaleReceivables(identity),
  },
  POST: {
    access: 'user',
    maxBodyBytes: 524288,
    handle: ({ identity, body }) => changeSale(identity, body as Body),
  },
});
