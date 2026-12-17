import { formatAmount } from '../../../shared/domain/money.js';
import { foldAccents } from '../../../shared/domain/text.js';

export type Raw = Record<string, unknown>;

export interface AdvanceRow extends Raw {
  fornNome: string;
  fornCod: string;
}

export interface StatementRow extends AdvanceRow {
  _saldo?: number;
}

export interface AdvanceKpis {
  open: number;
  pending: number;
  settled: number;
}

export interface SupplierTotal {
  name: string;
  pending: number;
  settled: number;
  total: number;
}

export interface BankCard {
  label: string;
  pending: StatementRow[];
  settled: StatementRow[];
  pendingTotal: number;
  settledTotal: number;
}

export interface AdvanceHistory {
  suppliers: SupplierTotal[];
  pending: number;
  settled: number;
  banks: BankCard[];
}

export const isRaw = (value: unknown): value is Raw =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const finite = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const r2 = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;
};
const text = (value: unknown): string => (value == null ? '' : String(value));
export const money = (value: unknown): string => 'R$ ' + formatAmount(value);

export function brDate(value: unknown): string {
  const s = String(value ?? '').trim();
  if (!s) return '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(s);
  return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : s;
}

const dateKey = (value: unknown): string => {
  const s = text(value);
  return s.includes('/') ? s.split('/').reverse().join('-') : s;
};

export function advanceRows(source: Record<string, unknown>, names: Record<string, string>): AdvanceRow[] {
  const rows: AdvanceRow[] = [];
  for (const [cod, list] of Object.entries(source)) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!isRaw(item) || item.origem === 'compra_inline') continue;
      rows.push({ ...item, fornNome: names[cod] ?? cod, fornCod: cod });
    }
  }
  return rows.sort((a, b) => dateKey(b.data).localeCompare(dateKey(a.data)));
}

export const isSettled = (row: Raw): boolean => row.status === 'Quitado';

export function advanceKpis(rows: AdvanceRow[]): AdvanceKpis {
  const open = rows.filter((row) => !isSettled(row));
  return {
    open: open.reduce((sum, row) => sum + finite(row.valor), 0),
    pending: open.length,
    settled: rows.length - open.length,
  };
}

export function searchText(row: AdvanceRow): string {
  return foldAccents(
    [
      row.cod,
      brDate(row.data),
      row.fornNome,
      row.fornCod,
      money(row.valor),
      row.forma,
      row.bancoNome,
      row.empresa,
      row.ticket,
      row.status,
      row.obs,
    ]
      .map(text)
      .join(' '),
  );
}

export function filterAdvances(rows: AdvanceRow[], query: string, bank: string): AdvanceRow[] {
  const words = foldAccents(query).trim().split(/\s+/).filter(Boolean);
  const bankQuery = foldAccents(bank).trim();
  if (!words.length && !bankQuery) return rows;
  return rows.filter((row) => {
    if (bankQuery && !foldAccents(row.bancoNome).includes(bankQuery)) return false;
    if (!words.length) return true;
    const haystack = searchText(row);
    return words.every((word) => haystack.includes(word));
  });
}

export function originOf(row: Raw): string {
  const match = /^Quita[cç][aã]o parcial de (\S+)/i.exec(text(row.obs));
  const origin = text(row.adiantamentoOrigem || (match ? match[1] : '') || '');
  return origin && origin !== text(row.cod) ? origin : '';
}

export function statementList(rows: AdvanceRow[], all: AdvanceRow[]): StatementRow[] {
  const base = (all.length ? all : rows).filter(Boolean);
  const codes = new Set(base.map((row) => text(row.cod)));
  return rows
    .filter((row) => !(originOf(row) && codes.has(originOf(row))))
    .map((row) => {
      if (row.forma === 'Crédito') return row;
      const parts = base
        .filter((x) => x !== row && originOf(x) === text(row.cod))
        .reduce((sum, x) => sum + finite(x.valor), 0);
      const original = finite(row.valorOriginal) > 0 ? finite(row.valorOriginal) : finite(row.valor) + parts;
      const returned = Math.max(0, finite(row.valorDevolvido));
      const balance = isSettled(row) ? 0 : Math.max(0, finite(row.valor));
      return { ...row, valor: r2(Math.max(0, original - returned)), _saldo: r2(balance) };
    });
}

export function statementTotals(list: StatementRow[]): { total: number; pending: number; settled: number } {
  const advances = list.filter((row) => row.forma !== 'Crédito');
  const total = r2(advances.reduce((sum, row) => sum + finite(row.valor), 0));
  const pending = r2(
    advances.filter((row) => !isSettled(row)).reduce((sum, row) => sum + finite(row._saldo ?? row.valor), 0),
  );
  return { total, pending, settled: r2(total - pending) };
}

export function balanceNote(row: StatementRow): string {
  return row._saldo != null &&
    !isSettled(row) &&
    row.forma !== 'Crédito' &&
    row._saldo < finite(row.valor) - 0.005
    ? ' (saldo ' + money(row._saldo) + ')'
    : '';
}

export function bankKey(name: unknown): string {
  let s = text(name).toLowerCase().trim();
  if (!s || s === 'não informado' || s === 'nao informado' || s.includes('sem banco')) return '__none__';
  s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
  s = s.replace(/[–—\-/|·.,]/g, ' ');
  s = s.replace(/\bmetais\b/g, ' ');
  s = s.replace(/\bsicredi?\b/g, 'sicredi');
  s = s.replace(/\bitau\b/g, 'itau');
  s = s.replace(/\s+/g, ' ').trim();
  return s || '__none__';
}

const KNOWN: Record<string, string> = {
  itau: 'Itaú',
  sicredi: 'Sicredi',
  santander: 'Santander',
};
const LATE: Record<string, string> = { acredi: 'Acredi', terceiro: 'Terceiro', terceiros: 'Terceiros' };

export function bankLabel(key: string, tokens: Record<string, string>): string {
  if (key === '__none__') return '⚠️ Sem Banco';
  return key
    .split(' ')
    .map((word) => {
      if (KNOWN[word]) return KNOWN[word];
      if (tokens[word]) return String(tokens[word]);
      if (LATE[word]) return LATE[word];
      return word ? word.charAt(0).toUpperCase() + word.slice(1) : word;
    })
    .join(' ');
}

export function advanceHistory(rows: AdvanceRow[], tokens: Record<string, string>): AdvanceHistory {
  const list = statementList(rows, rows);
  const banks = new Map<string, BankCard>();
  const suppliers = new Map<string, StatementRow[]>();
  for (const row of list) {
    const key = bankKey(row.bancoNome);
    const card = banks.get(key) ?? {
      label: bankLabel(key, tokens),
      pending: [],
      settled: [],
      pendingTotal: 0,
      settledTotal: 0,
    };
    (isSettled(row) ? card.settled : card.pending).push(row);
    banks.set(key, card);
    const name = row.fornNome || '—';
    suppliers.set(name, [...(suppliers.get(name) ?? []), row]);
  }
  for (const card of banks.values()) {
    card.pendingTotal = statementTotals(card.pending).pending;
    card.settledTotal = statementTotals(card.settled).total;
  }
  const totals = [...suppliers.entries()].map(([name, items]): SupplierTotal => {
    const sum = statementTotals(items);
    return { name, pending: sum.pending, settled: sum.settled, total: sum.total };
  });
  const grand = statementTotals(list);
  return {
    suppliers: totals.sort((a, b) => b.total - a.total),
    pending: grand.pending,
    settled: grand.settled,
    banks: [...banks.values()].sort((a, b) => b.pending.length - a.pending.length),
  };
}
