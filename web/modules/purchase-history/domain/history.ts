import { toISODate } from '../../../shared/domain/dates.js';
import { foldAccents } from '../../../shared/domain/text.js';

export type Raw = Record<string, unknown>;

export type StatusFilter = 'todos' | 'pendente' | 'pago';

export interface HistoryFilter {
  status: StatusFilter;
  supplier: string;
  from: string;
  to: string;
}

export const EMPTY_FILTER: HistoryFilter = { status: 'todos', supplier: '', from: '', to: '' };

export type RowStatus = 'Aguard. Preço' | 'Consolidado' | 'Quitado' | 'Pendente';

export interface PurchaseRow {
  key: string;
  ticket: string;
  date: string;
  supplier: string;
  kg: number;
  total: number | null;
  advance: number | null;
  advanceOriginal: number;
  balance: number | null;
  sumTotal: number;
  sumAdvance: number;
  sumBalance: number;
  status: RowStatus;
  paid: boolean;
  manualPaid: boolean;
  special: boolean;
  awaitingPrice: boolean;
  balanceFinished: boolean;
  rawStatus: string;
}

export interface SupplierCredit {
  code: string;
  date: string;
  supplier: string;
  note: string;
  amount: number;
}

export interface HistoryTotals {
  count: number;
  kg: number;
  total: number;
  advance: number;
  balance: number;
}

export interface HistoryKpis {
  monthCount: number;
  monthTotal: number;
  advance: number;
  balance: number;
}

export interface HistoryData {
  tickets: Record<string, Raw>;
  advances: Record<string, Raw[]>;
  suppliers: Raw[];
}

export const isRaw = (value: unknown): value is Raw =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const text = (value: unknown): string => String(value ?? '').trim();

const finite = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return Number.isFinite(Number(value)) ? 0 : null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const amount = (value: unknown): number => {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
};

export const isoDay = (value: unknown): string => toISODate(value) || text(value);

export function supplierOf(ticket: Raw): string {
  return text(ticket.fornecedor) || text(ticket.fornecedorNome) || text(ticket.forn);
}

export function isVisible(ticket: unknown, tickets: Record<string, Raw>): ticket is Raw {
  if (!isRaw(ticket)) return false;
  if (ticket._balSessao || ticket._rodEntrada || ticket.status === 'Aguard. Saída') return false;
  if (text(ticket.tipo).toLowerCase() === 'venda') return false;
  if (ticket.status === 'Consolidado' && ticket._consolidadoEm) {
    const final = tickets[String(ticket._consolidadoEm)];
    if (final && final._consolidado === true) return false;
  }
  return true;
}

export function appliedAdvance(ticket: Raw, advances: Record<string, Raw[]>): number {
  const original = Math.max(0, Number(ticket.adiantamento ?? 0));
  const total = Math.max(0, Number(ticket.totalGeral ?? 0));
  if (original <= total || !Number.isFinite(original) || !Number.isFinite(total)) return original;
  const code = text(ticket.fornecedorCod) || text(ticket.fornCod);
  const linked = (advances[code] ?? []).filter(
    (advance) =>
      advance.status === 'Quitado' &&
      text(advance.ticket) === text(ticket.ticket) &&
      !text(advance.forma).toLowerCase().includes('cheque'),
  );
  if (linked.length === 1 && Math.abs(amount(linked[0]?.valor) - original) < 0.01) return total;
  return original;
}

const listOf = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : isRaw(value) ? Object.values(value) : [];

const netWeight = (ticket: Raw): number =>
  listOf(ticket.itens).reduce<number>((sum, item) => sum + (isRaw(item) ? amount(item.pesoLiq) : 0), 0);

export function toRow(key: string, ticket: Raw, advances: Record<string, Raw[]>): PurchaseRow {
  const rawStatus = text(ticket.status);
  const awaitingPrice = rawStatus === 'Aguard. Preço';
  const special = awaitingPrice || rawStatus === 'Consolidado';
  const balance = finite(ticket.saldoPagar);
  const total = finite(ticket.totalGeral);
  const advanceOriginal = finite(ticket.adiantamento);
  const paid = !special && (rawStatus === 'Pago' || (balance !== null && balance <= 0));
  const applied = appliedAdvance(ticket, advances);
  return {
    key,
    ticket: text(ticket.ticket) || key,
    date: text(ticket.data),
    supplier: supplierOf(ticket),
    kg: netWeight(ticket),
    total: awaitingPrice ? null : total,
    advance: awaitingPrice || advanceOriginal === null ? null : applied,
    advanceOriginal: advanceOriginal ?? 0,
    balance: special ? null : balance,
    sumTotal: amount(ticket.totalGeral),
    sumAdvance: applied,
    sumBalance: Math.max(0, amount(ticket.saldoPagar)),
    status: awaitingPrice
      ? 'Aguard. Preço'
      : rawStatus === 'Consolidado'
        ? 'Consolidado'
        : paid
          ? 'Quitado'
          : 'Pendente',
    paid,
    manualPaid: isRaw(ticket._pagoUndo),
    special,
    awaitingPrice,
    balanceFinished: Boolean(ticket._balFinalizado),
    rawStatus,
  };
}

export function compareRows(a: PurchaseRow, b: PurchaseRow): number {
  const byDate = isoDay(b.date).localeCompare(isoDay(a.date));
  if (byDate) return byDate;
  return (b.ticket || b.key).localeCompare(a.ticket || a.key, 'pt-BR', {
    numeric: true,
    sensitivity: 'base',
  });
}

export function purchaseRows(data: HistoryData): PurchaseRow[] {
  return Object.entries(data.tickets)
    .filter(([, ticket]) => isVisible(ticket, data.tickets))
    .map(([key, ticket]) => toRow(key, ticket, data.advances))
    .sort(compareRows);
}

function matchesStatus(row: PurchaseRow, status: StatusFilter): boolean {
  if (status === 'pendente')
    return (
      row.rawStatus === 'Aguard. Preço' ||
      row.rawStatus === 'Consolidado' ||
      row.balanceFinished ||
      (row.rawStatus !== 'Pago' && row.balance !== null && row.balance > 0)
    );
  if (status === 'pago') return !row.special && !row.balanceFinished && row.paid;
  return true;
}

export function filterRows(rows: readonly PurchaseRow[], filter: HistoryFilter): PurchaseRow[] {
  const wanted = foldAccents(filter.supplier).trim();
  return rows.filter(
    (row) =>
      matchesStatus(row, filter.status) &&
      (!wanted || foldAccents(row.supplier).includes(wanted)) &&
      (!filter.from || isoDay(row.date) >= filter.from) &&
      (!filter.to || isoDay(row.date) <= filter.to),
  );
}

export function supplierCredits(data: HistoryData): SupplierCredit[] {
  const names = new Map<string, string>();
  for (const supplier of data.suppliers) {
    const code = text(supplier.cod);
    if (code && !names.has(code)) names.set(code, text(supplier.nome));
  }
  const credits: SupplierCredit[] = [];
  for (const [code, list] of Object.entries(data.advances))
    for (const advance of list)
      if (advance.forma === 'Crédito' && advance.status === 'Pendente')
        credits.push({
          code: text(advance.cod),
          date: text(advance.data),
          supplier: names.get(code) || code,
          note: text(advance.obs),
          amount: amount(advance.valor),
        });
  return credits;
}

export function totalsOf(rows: readonly PurchaseRow[]): HistoryTotals {
  return rows.reduce<HistoryTotals>(
    (sum, row) => ({
      count: sum.count + 1,
      kg: sum.kg + row.kg,
      total: sum.total + row.sumTotal,
      advance: sum.advance + row.sumAdvance,
      balance: sum.balance + row.sumBalance,
    }),
    { count: 0, kg: 0, total: 0, advance: 0, balance: 0 },
  );
}

export function kpisOf(data: HistoryData, today: string): HistoryKpis {
  const month = today.slice(0, 7);
  let monthCount = 0;
  let monthTotal = 0;
  let advance = 0;
  let balance = 0;
  for (const [, ticket] of Object.entries(data.tickets)) {
    if (!isVisible(ticket, data.tickets)) continue;
    if (isoDay(ticket.data || ticket.dataCompra).slice(0, 7) === month) {
      monthCount += 1;
      monthTotal += amount(ticket.totalGeral);
    }
    advance += appliedAdvance(ticket, data.advances);
    balance += Math.max(0, amount(ticket.saldoPagar));
  }
  const credit = supplierCredits(data).reduce((sum, item) => sum + item.amount, 0);
  return { monthCount, monthTotal, advance, balance: Math.max(0, balance - credit) };
}

export function supplierNames(rows: readonly PurchaseRow[]): string[] {
  return [...new Set(rows.map((row) => row.supplier).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'pt-BR'),
  );
}
