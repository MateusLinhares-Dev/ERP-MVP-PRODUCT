import type { Database } from 'firebase-admin/database';
import type { Identity } from '../../../shared/auth/identity.js';
import { fail } from '../../../shared/errors/app-error.js';
import { barterBalance, isRaw, type BarterBalance, type Raw } from '../domain/sales.js';

async function database(db?: Database): Promise<Database> {
  return db ?? (await import('../../../shared/firebase/firebase-admin.js')).getFirebaseAdmin().db;
}

const tombstones = (raw: unknown): Set<string> => {
  if (Array.isArray(raw)) return new Set(raw.map(String));
  if (isRaw(raw))
    return new Set(
      Object.entries(raw)
        .filter(([, value]) => Boolean(value))
        .map(([key]) => key),
    );
  return new Set();
};

const alive = (raw: unknown, deleted: Set<string>): Raw[] =>
  Object.entries(isRaw(raw) ? raw : {})
    .filter(([key, value]) => isRaw(value) && !deleted.has(key) && !deleted.has(String(value.id ?? '')))
    .map(([, value]) => value as Raw);

const id = (value: unknown): string => {
  const text = String(value ?? '').trim();
  return /^[A-Za-z0-9_-]{1,120}$/.test(text) ? text : '';
};

export async function readBarterBalance(
  identity: Identity,
  query: { name?: unknown; saleId?: unknown; ticket?: unknown },
  { db }: { db?: Database } = {},
): Promise<BarterBalance & { name: string }> {
  if (
    identity.erpAccess !== true ||
    (identity.canPurchasing !== true &&
      identity.canSales !== true &&
      identity.canFinance !== true &&
      identity.canCustomers !== true &&
      identity.canSuppliers !== true &&
      identity.canReceivables !== true &&
      identity.canPayables !== true)
  )
    fail(403, 'BARTER_BALANCE_REQUIRED', 'Seu perfil não pode consultar a permuta.');
  const name = String(query.name ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
  if (!name) fail(422, 'INVALID_NAME', 'Informe o cliente ou fornecedor.');
  const instance = await database(db);
  const [tickets, ticketsDeleted, receivables, receivablesDeleted, advances, payables, payablesDeleted] =
    await Promise.all(
      [
        'tickets',
        'ticketsDeletedV2',
        'contasReceber',
        'contasReceberDeletedV2',
        'adtCli',
        'contasPagar',
        'contasPagarDeleted',
      ].map((node) =>
        instance
          .ref('erp/' + node)
          .get()
          .then((snap) => snap.val() as unknown),
      ),
    );
  const ticketMap: Record<string, Raw> = {};
  const deletedTickets = tombstones(ticketsDeleted);
  for (const [key, value] of Object.entries(isRaw(tickets) ? tickets : {}))
    if (isRaw(value) && !deletedTickets.has(key)) ticketMap[key] = value;
  const balance = barterBalance(
    {
      sales: [],
      receivables: alive(receivables, tombstones(receivablesDeleted)),
      clientAdvances: (isRaw(advances) ? advances : {}) as Record<string, Raw[]>,
      clientCheques: {},
      tickets: ticketMap,
      payables: alive(payables, tombstones(payablesDeleted)),
    },
    name,
    { saleId: id(query.saleId), ticketNo: id(query.ticket) },
  );
  return { name, ...balance };
}
