import type { Database } from 'firebase-admin/database';
import type { Identity } from '../../../shared/auth/identity.js';
import { fail } from '../../../shared/errors/app-error.js';

type Row = Record<string, unknown>;

const FIELDS = ['id', 'data', 'motorista', 'totalDiarias', 'diaria', 'numDiarias'] as const;
const MAX_ROWS = 20000;

const isRow = (value: unknown): value is Row =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

async function database(db?: Pick<Database, 'ref'>): Promise<Pick<Database, 'ref'>> {
  return db ?? (await import('../../../shared/firebase/firebase-admin.js')).getFirebaseAdmin().db;
}

export function payrollTrips(raw: unknown, deletedRaw: unknown): Row[] {
  const deleted = new Set(
    (Array.isArray(deletedRaw) ? deletedRaw : Object.entries(isRow(deletedRaw) ? deletedRaw : {}))
      .map((item) => (Array.isArray(item) ? (item[1] ? String(item[0]) : '') : String(item ?? '')))
      .filter(Boolean),
  );
  const rows = (Array.isArray(raw) ? raw : Object.values(isRow(raw) ? raw : {})).filter(isRow);
  if (rows.length > MAX_ROWS) fail(413, 'TRIPS_TOO_LARGE', 'Viagens demais para a folha.');
  return rows
    .filter((row) => !deleted.has(String(row.id ?? '')))
    .map((row) => {
      const projected: Row = {};
      for (const field of FIELDS)
        if (row[field] !== undefined && row[field] !== null) projected[field] = row[field];
      return projected;
    })
    .filter((row) => row.motorista && row.data);
}

export async function listPayrollTrips(identity: Identity, { db }: { db?: Pick<Database, 'ref'> } = {}) {
  if (identity.erpAccess !== true || identity.canPayroll !== true)
    fail(403, 'PAYROLL_REQUIRED', 'Viagens para a folha reservadas a quem faz a folha de pagamento.');
  const instance = await database(db);
  const [trips, deleted] = await Promise.all([
    instance.ref('erp/viagem').get(),
    instance.ref('erp/viagemDeleted').get(),
  ]);
  return { trips: payrollTrips(trips?.val(), deleted?.val()) };
}
