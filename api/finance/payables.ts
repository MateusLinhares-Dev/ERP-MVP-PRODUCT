import { changePayable, listExpensePayables } from '../../server/modules/payables/index.js';
import { defineApi, type Body } from '../../server/shared/http/api-handler.js';

export default defineApi({
  GET: {
    access: 'user',
    handle: ({ identity }) => listExpensePayables(identity),
  },
  POST: {
    access: 'user',
    maxBodyBytes: 65536,
    handle: ({ identity, body }) => changePayable(identity, body as Body),
  },
});
