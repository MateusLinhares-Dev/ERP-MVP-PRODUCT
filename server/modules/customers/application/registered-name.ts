import type { Database } from 'firebase-admin/database';
import { tombstoneIds } from '../../../shared/domain/person.js';
import { customerEntries, registeredCustomerName } from '../domain/customer-rules.js';

export async function canonicalCustomerName(db: Database, name: string): Promise<string> {
  const [raw, deleted] = await Promise.all([
    db
      .ref('erp/clientes')
      .get()
      .then((snap) => snap.val() as unknown),
    db
      .ref('erp/clientesDeleted')
      .get()
      .then((snap) => snap.val() as unknown),
  ]);
  return registeredCustomerName(customerEntries(raw, tombstoneIds(deleted)), name);
}
