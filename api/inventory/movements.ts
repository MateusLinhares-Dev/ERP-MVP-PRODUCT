import { readStockMovements } from '../../server/modules/inventory/index.js';
import { defineApi } from '../../server/shared/http/api-handler.js';

export default defineApi({
  GET: { access: 'user', handle: ({ identity }) => readStockMovements(identity) },
});
