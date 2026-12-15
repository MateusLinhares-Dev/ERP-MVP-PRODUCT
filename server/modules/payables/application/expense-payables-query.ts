import type { Database } from 'firebase-admin/database';
import type { Identity } from '../../../shared/auth/identity.js';
import { fail } from '../../../shared/errors/app-error.js';

type Row = Record<string, unknown>;

const FIELDS = [
  'id',
  'venc',
  'lancto',
  'empresa',
  'bancoNome',
  'cat',
  'cred',
  'desc',
  'forma',
  'valor',
  'status',
  'tipoForn',
  'despId',
] as const;
const MAX_ROWS = 20000;

const isRow = (value: unknown): value is Row =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (value == null ? '' : String(value).trim());

async function database(db?: Pick<Database, 'ref'>): Promise<Pick<Database, 'ref'>> {
  return db ?? (await import('../../../shared/firebase/firebase-admin.js')).getFirebaseAdmin().db;
}

const listOf = (value: unknown): Array<[string, Row]> =>
  (Array.isArray(value)
    ? value.map((row, index) => [String(index), row] as const)
    : Object.entries(isRow(value) ? value : {})
  ).filter((entry): entry is [string, Row] => isRow(entry[1]));

export function expensePayables(payablesRaw: unknown, deletedRaw: unknown, banksRaw: unknown): Row[] {
  const deleted = new Set(
    Object.entries(isRow(deletedRaw) ? deletedRaw : {})
      .filter(([, value]) => Boolean(value))
      .map(([key]) => key),
  );
  const rows = listOf(payablesRaw);
  if (rows.length > MAX_ROWS)
    fail(413, 'PAYABLES_TOO_LARGE', 'Contas a pagar demais para mostrar nas despesas.');
  const banks = listOf(banksRaw).map(([, bank]) => bank);
  const companyOf = (bankName: string): string => {
    if (!bankName) return '';
    const bank = banks.find((item) => {
      const name = text(item.banco);
      const label =
        name + (text(item.tipo) === 'Conta Terceiro' && text(item.titular) ? ` (${text(item.titular)})` : '');
      return name === bankName || label === bankName;
    });
    return text(bank?.empresa);
  };
  const result: Row[] = [];
  for (const [key, row] of rows) {
    const id = text(row.id) || key;
    if (deleted.has(id) || text(row.tipoForn) === 'compra') continue;
    const projected: Row = { id };
    for (const field of FIELDS)
      if (field !== 'id' && row[field] !== undefined && row[field] !== null) projected[field] = row[field];
    if (!text(projected.empresa)) {
      const company = companyOf(text(row.bancoNome));
      if (company) projected.empresa = company;
    }
    const payments = listOf(row.pagamentos).map(([, payment]) => ({
      valor: Number(payment.valor) || 0,
      adt: Number(payment.adt) || 0,
    }));
    if (payments.length) projected.pagamentos = payments;
    result.push(projected);
  }
  return result;
}

export async function listExpensePayables(identity: Identity, { db }: { db?: Pick<Database, 'ref'> } = {}) {
  if (identity.erpAccess !== true || identity.canExpenses !== true)
    fail(403, 'EXPENSES_REQUIRED', 'Seu perfil não pode ver as despesas do grupo.');
  const instance = await database(db);
  const [payables, deleted, banks] = await Promise.all(
    ['contasPagar', 'contasPagarDeleted', 'bancos'].map((node) => instance.ref('erp/' + node).get()),
  );
  return { payables: expensePayables(payables?.val(), deleted?.val(), banks?.val()) };
}
