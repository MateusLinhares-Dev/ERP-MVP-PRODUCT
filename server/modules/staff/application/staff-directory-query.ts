import type { Database } from 'firebase-admin/database';
import type { Identity } from '../../../shared/auth/identity.js';
import { fail } from '../../../shared/errors/app-error.js';
import { staffDirectory } from '../domain/staff-directory.js';

export function canReadStaffDirectory(identity: Identity): boolean {
  return (
    identity.erpAccess === true &&
    (identity.canHR === true ||
      identity.canCoordination === true ||
      identity.canSafetyGear === true ||
      identity.canFleet === true)
  );
}

export async function listStaffDirectory(db: Pick<Database, 'ref'>, identity: Identity) {
  if (!canReadStaffDirectory(identity))
    fail(
      403,
      'STAFF_REQUIRED',
      'Lista de funcionários reservada a RH, Almoxarifado, Coordenação, EPI e Frota.',
    );
  const [staff, deleted] = await Promise.all([db.ref('erp/funcEdit').get(), db.ref('erp/funcEditDel').get()]);
  return { employees: staffDirectory(staff.val(), deleted.val()) };
}
