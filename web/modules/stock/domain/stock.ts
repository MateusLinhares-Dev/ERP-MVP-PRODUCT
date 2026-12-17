import { formatAmount } from '../../../shared/domain/money.js';
import { foldAccents } from '../../../shared/domain/text.js';

export type Raw = Record<string, unknown>;
export type StockState = 'loading' | 'error' | 'ready';
export type StockStatus = 'ok' | 'negative' | 'zero';

export interface StockRow {
  material: string;
  initial: number;
  entries: number;
  exits: number;
  balance: number;
  price: number;
  value: number;
  status: StockStatus;
}

export interface StockKpis {
  materials: number;
  balance: number;
  entries: number;
  value: number;
}

export const isRaw = (value: unknown): value is Raw =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const finite = (value: unknown): number => {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? amount : 0;
};

export const money = (value: unknown): string => formatAmount(value);
export const kilos = (value: unknown): string => finite(value).toFixed(1);

export function stockStatus(balance: number): StockStatus {
  if (balance > 0) return 'ok';
  if (balance < 0) return 'negative';
  return 'zero';
}

export const STATUS_LABEL: Record<StockStatus, string> = { ok: 'OK', negative: 'NEGATIVO', zero: 'ZERADO' };
export const STATUS_CLASS: Record<StockStatus, string> = {
  ok: 'b-ativo',
  negative: 'b-pend',
  zero: 'b-zerado',
};

export function stockRow(value: unknown): StockRow | null {
  if (!isRaw(value)) return null;
  const material = String(value.mat ?? '');
  if (!material.trim()) return null;
  const initial = finite(value.inicial);
  const entries = finite(value.entradas);
  const exits = finite(value.saidas);
  const price = finite(value.precoVenda);
  const raw = initial + entries - exits;
  const balance = Math.abs(raw) < 0.05 ? 0 : raw;
  return {
    material,
    initial,
    entries,
    exits,
    balance,
    price,
    value: balance * price || 0,
    status: stockStatus(balance),
  };
}

export const stockRows = (value: unknown): StockRow[] =>
  (Array.isArray(value) ? value : []).map(stockRow).filter((row): row is StockRow => row !== null);

export function stockKpis(rows: StockRow[]): StockKpis {
  return rows.reduce(
    (total, row) => ({
      materials: total.materials + 1,
      balance: total.balance + row.balance,
      entries: total.entries + row.entries,
      value: total.value + row.value,
    }),
    { materials: 0, balance: 0, entries: 0, value: 0 },
  );
}

export function stockSearchText(row: StockRow): string {
  return [
    row.material,
    kilos(row.initial),
    kilos(row.entries),
    kilos(row.exits),
    `${kilos(row.balance)} kg`,
    `R$ ${money(row.price)}`,
    `R$ ${money(row.value)}`,
    STATUS_LABEL[row.status],
  ].join(' ');
}

export function searchStock(rows: StockRow[], query: string): StockRow[] {
  const wanted = foldAccents(query).trim();
  if (!wanted) return rows;
  return rows.filter((row) => foldAccents(stockSearchText(row)).includes(wanted));
}
