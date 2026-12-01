import { readSupplierLedger } from '../../server/modules/purchases/index.js';
import { defineApi, queryParam } from '../../server/shared/http/api-handler.js';

export default defineApi({
  GET: {
    access: 'user',
    handle: ({ identity, req }) => readSupplierLedger(identity, queryParam(req, 'cod')),
  },
});
