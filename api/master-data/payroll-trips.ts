import { listPayrollTrips } from '../../server/modules/staff/index.js';
import { defineApi } from '../../server/shared/http/api-handler.js';

export default defineApi({
  GET: { access: 'user', handle: ({ identity }) => listPayrollTrips(identity) },
});
