import type { Database } from 'firebase-admin/database';
import type { Identity } from '../../../shared/auth/identity.js';
import { fail } from '../../../shared/errors/app-error.js';
import { stockMovements, type StockMovements } from '../domain/stock-movements.js';

export interface InventoryDeps {
  db?: Database;
}

async function database(db?: Database): Promise<Database> {
  return db ?? (await import('../../../shared/firebase/firebase-admin.js')).getFirebaseAdmin().db;
}

export async function readStockMovements(
  identity: Identity,
  { db }: InventoryDeps = {},
): Promise<StockMovements> {
  if (identity.erpAccess !== true || identity.canInventory !== true)
    fail(403, 'INVENTORY_REQUIRED', 'Seu perfil não pode consultar o estoque.');
  const instance = await database(db);
  const [tickets, sales, deliveries] = await Promise.all([
    instance.ref('erp/tickets').get(),
    instance.ref('erp/vendas').get(),
    instance.ref('erp/fcLanc').get(),
  ]);
  return stockMovements(tickets.val(), sales.val(), deliveries.val());
}
