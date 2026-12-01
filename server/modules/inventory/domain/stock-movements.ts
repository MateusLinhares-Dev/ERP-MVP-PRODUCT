export interface StockMovement {
  mat: string;
  matBase: string;
  ident: string;
  kg: number;
}

export interface StockMovements {
  entries: StockMovement[];
  sales: StockMovement[];
  deliveries: StockMovement[];
}

type Row = Record<string, unknown>;

const isRow = (value: unknown): value is Row =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const text = (value: unknown): string => String(value ?? '').trim();

function records(raw: unknown): [string, Row][] {
  if (Array.isArray(raw))
    return raw.flatMap((value, index) => (isRow(value) ? [[String(index), value] as [string, Row]] : []));
  if (!isRow(raw)) return [];
  return Object.entries(raw).filter((entry): entry is [string, Row] => isRow(entry[1]));
}

function list(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  return isRow(raw) ? Object.values(raw) : [];
}

function weight(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function movement(item: Row, kg: unknown): StockMovement | null {
  const mat = text(item.mat);
  const matBase = text(item.matBase);
  if (!mat && !matBase) return null;
  return { mat, matBase, ident: text(item.ident), kg: weight(kg) };
}

function consolidatedWeighings(tickets: [string, Row][]): Set<string> {
  const keys = new Set(tickets.map(([key]) => key));
  const merged = new Set<string>();
  for (const [key, ticket] of tickets) {
    for (const origin of list(ticket._ticketsOrigemIds)) {
      const id = text(origin);
      if (id && id !== key) merged.add(id);
    }
  }
  for (const [key, ticket] of tickets) {
    const target = text(ticket._consolidadoEm);
    if (target && target !== key && keys.has(target)) merged.add(key);
  }
  return merged;
}

export function stockMovements(
  ticketsRaw: unknown,
  salesRaw: unknown,
  deliveriesRaw: unknown,
): StockMovements {
  const tickets = records(ticketsRaw);
  const merged = consolidatedWeighings(tickets);
  const entries: StockMovement[] = [];
  for (const [key, ticket] of tickets) {
    if (text(ticket.tipo).toLowerCase() === 'venda' || merged.has(key)) continue;
    for (const item of list(ticket.itens)) {
      const row = isRow(item) ? movement(item, item.pesoLiq) : null;
      if (row) entries.push(row);
    }
  }
  const sales: StockMovement[] = [];
  for (const [, sale] of records(salesRaw)) {
    for (const item of list(sale.itens)) {
      const row = isRow(item) ? movement(item, item.qt) : null;
      if (row) sales.push(row);
    }
  }
  const deliveries: StockMovement[] = [];
  for (const customer of list(deliveriesRaw)) {
    for (const launch of list(customer)) {
      if (!isRow(launch) || launch.tipo !== 'entrega') continue;
      const mat = text(launch.material);
      if (mat) deliveries.push({ mat, matBase: '', ident: '', kg: weight(launch.peso) });
    }
  }
  return { entries, sales, deliveries };
}
