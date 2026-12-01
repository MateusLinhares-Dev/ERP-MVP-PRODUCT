import type { Database } from 'firebase-admin/database';
import type { Identity } from '../../../shared/auth/identity.js';
import { fail } from '../../../shared/errors/app-error.js';
import { supplierLedgerPurchases } from '../domain/supplier-ledger.js';

type Row = Record<string, unknown>;

async function database(db?: Database): Promise<Database> {
  return db ?? (await import('../../../shared/firebase/firebase-admin.js')).getFirebaseAdmin().db;
}

export async function readSupplierLedger(identity: Identity, code: unknown, { db }: { db?: Database } = {}) {
  if (
    identity.erpAccess !== true ||
    (identity.canSuppliers !== true &&
      identity.canPurchasing !== true &&
      identity.canFinance !== true &&
      identity.canAdvances !== true)
  )
    fail(403, 'SUPPLIER_LEDGER_REQUIRED', 'Seu perfil não pode consultar a ficha de fornecedores.');
  const cod = String(code ?? '').trim();
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(cod)) fail(422, 'INVALID_SUPPLIER', 'Fornecedor inválido.');
  const instance = await database(db);
  const [tickets, suppliers, balance] = await Promise.all([
    instance.ref('erp/tickets').get(),
    instance.ref('erp/fornecedores').get(),
    instance.ref('erp/saldoDevedor/' + cod).get(),
  ]);
  const raw: unknown = suppliers.val();
  const rows = raw && typeof raw === 'object' ? Object.values(raw as Row) : [];
  const supplier = (rows.find(
    (row) => row && typeof row === 'object' && String((row as Row).cod ?? '') === cod,
  ) ?? null) as Row | null;
  return {
    cod,
    tickets: supplierLedgerPurchases(tickets.val(), supplier, cod),
    saldoDevedor: balance.val() ?? null,
  };
}
