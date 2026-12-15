import type { Database } from 'firebase-admin/database';
import type { Identity } from '../../../shared/auth/identity.js';
import { fail } from '../../../shared/errors/app-error.js';
import { isRaw, receivablesOf, text, type Raw } from '../domain/sales.js';

const FIELDS = [
  'id',
  'vendaId',
  'cli',
  'nf',
  'data',
  'valor',
  'venc',
  'status',
  'forma',
  'banco',
  'bancoCod',
  'movBancoId',
  'dataReceb',
  'obs',
] as const;
const MAX_ROWS = 20000;

async function database(db?: Pick<Database, 'ref'>): Promise<Pick<Database, 'ref'>> {
  return db ?? (await import('../../../shared/firebase/firebase-admin.js')).getFirebaseAdmin().db;
}

const deletedKeys = (raw: unknown): Set<string> =>
  new Set(
    Object.entries(isRaw(raw) ? raw : {})
      .filter(([, value]) => Boolean(value))
      .map(([key]) => key),
  );

const alive = (raw: unknown, deleted: Set<string>): Raw[] =>
  Object.entries(isRaw(raw) ? raw : {})
    .filter((entry): entry is [string, Raw] => isRaw(entry[1]))
    .map(([key, row]) => ({ ...row, id: text(row.id) || key }))
    .filter((row) => !deleted.has(text(row.id)));

export function saleLinkedReceivables(
  salesRaw: unknown,
  salesDeleted: unknown,
  receivablesRaw: unknown,
  receivablesDeleted: unknown,
): Raw[] {
  const sales = alive(salesRaw, deletedKeys(salesDeleted));
  const receivables = alive(receivablesRaw, deletedKeys(receivablesDeleted));
  if (receivables.length > MAX_ROWS)
    fail(413, 'RECEIVABLES_TOO_LARGE', 'Contas a receber demais para mostrar nas vendas.');
  const data = { sales, receivables, clientAdvances: {}, clientCheques: {}, tickets: {} };
  const seen = new Set<string>();
  const result: Raw[] = [];
  for (const sale of sales)
    for (const row of receivablesOf(data, sale)) {
      const id = text(row.id);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const projected: Raw = {};
      for (const field of FIELDS)
        if (row[field] !== undefined && row[field] !== null) projected[field] = row[field];
      result.push(projected);
    }
  return result;
}

export async function listSaleReceivables(identity: Identity, { db }: { db?: Pick<Database, 'ref'> } = {}) {
  if (identity.erpAccess !== true || identity.canSales !== true)
    fail(403, 'SALES_REQUIRED', 'Seu perfil não pode ver vendas.');
  const instance = await database(db);
  const [sales, salesDeleted, receivables, receivablesDeleted] = await Promise.all(
    ['vendas', 'vendasDeletedV2', 'contasReceber', 'contasReceberDeletedV2'].map((node) =>
      instance.ref('erp/' + node).get(),
    ),
  );
  return {
    receivables: saleLinkedReceivables(
      sales?.val(),
      salesDeleted?.val(),
      receivables?.val(),
      receivablesDeleted?.val(),
    ),
  };
}
