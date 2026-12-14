import type { Database } from 'firebase-admin/database';
import { catalogNames } from '../domain/material-catalog.js';

export async function materialCatalog(db: Database): Promise<string[]> {
  const [materials, stock, deleted] = await Promise.all(
    ['erp/metais', 'erp/estoque', 'erp/estoqueDeleted'].map(async (path) => (await db.ref(path).get()).val()),
  );
  return catalogNames(materials, stock, deleted);
}
