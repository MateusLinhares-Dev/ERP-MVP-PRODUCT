import { getFirebaseAdmin } from '../../server/shared/firebase/firebase-admin.js';
import { deployedRulesStatus } from '../../server/shared/firebase/rules-status.js';
import { defineApi } from '../../server/shared/http/api-handler.js';

export default defineApi({
  GET: { access: 'admin', handle: () => deployedRulesStatus(getFirebaseAdmin().db) },
});
