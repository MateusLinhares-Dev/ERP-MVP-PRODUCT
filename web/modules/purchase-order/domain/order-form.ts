import type { Raw } from './order-print.js';
import { isRaw, isoDay, money } from './order-print.js';

export interface OrderData {
  tickets: Record<string, Raw>;
  payables: Raw[];
  advances: Record<string, unknown>;
  cheques: Record<string, unknown>;
  supplierBalances: Record<string, unknown>;
  suppliers: Raw[];
  materials: string[];
  prices: Record<string, unknown>;
}

export interface OrderItem {
  id: string;
  source: boolean;
  sourceIndex?: number;
  originalIndex?: number;
  mat: string;
  descricao: string;
  unidade: string;
  quantidade: number;
  pesoBruto: number;
  preco: number;
  tablePrice?: boolean;
  ident?: string;
  codigo?: string;
}

export interface Installment {
  date: string;
  value: number;
  form: string;
  obs: string;
}

export interface InstallmentRow {
  vencimento: string;
  valor: number;
  forma: string;
  obs: string;
}

export interface AppliedAdvance {
  cod: string;
  valor: number;
  data: string;
  forma: string;
}

export interface OrderState {
  editKey: string;
  supplierName: string;
  supplierCode: string;
  items: OrderItem[];
  discount: number;
  freight: number;
  orderNumber: string;
  purchaseOrder: string;
  purchaseDate: string;
  dueDate: string;
  notes: string;
  sourceTicketKeys: string[];
  adts: Raw[];
  cheques: Raw[];
  selectedAdts: boolean[];
  selectedCheques: boolean[];
  useCredit: boolean;
  previousCredit: number;
  creditSource: string;
  creditIssues: string[];
  installments: Installment[];
  paymentCondition: string;
  installmentsLocked: boolean;
  legacyExtra: number;
  cloudSnapshot: string;
  ticketSnapshot: string;
  appliedAdvance: number;
  appliedAdvances: AppliedAdvance[];
  advanceRefundable: boolean;
  originalBalance: number;
  originalTotal: number;
  originalSupplierCode: string;
  supplierLocked: boolean;
  originalInstallmentKey: string;
  openSignature: string;
  reapplyAdvance: number;
}

export interface OrderTotals {
  productTotal: number;
  total: number;
  advances: number;
  balance: number;
  shownAdvance: number;
  refundsAdvance: boolean;
  requiresReconciliation: boolean;
}

export interface FinancialData {
  adts: Raw[];
  cheques: Raw[];
  balance: number;
  creditSource: string;
  issues: string[];
  blockedIssues: string[];
}

export const INSTALLMENT_FORMS = [
  'PIX',
  'TED',
  'Boleto',
  'Dinheiro',
  'Cheque',
  'Depósito',
  'Transferência',
  'Permuta',
];
export const MAX_INSTALLMENTS = 36;

const num = (value: unknown): number => Number(value || 0);
const str = (value: unknown): string => String(value || '');
const text = (value: unknown): string => String(value || '').trim();
const round2 = (value: number): number => Math.round(value * 100) / 100;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const rowsOf = (value: unknown): Raw[] =>
  (Array.isArray(value) ? value : isRaw(value) ? Object.values(value) : []).filter(isRaw);

export function parseBR(value: unknown): number {
  let raw = String(value == null ? '' : value)
    .trim()
    .replace(/\s/g, '')
    .replace(/R\$/gi, '')
    .replace(/[^0-9,.-]/g, '');
  if (!raw) return 0;
  if (raw.includes(',')) raw = raw.replace(/\./g, '').replace(',', '.');
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function toCents(value: unknown): number {
  const amount = num(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
}

export function todayLocal(now: Date = new Date()): string {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function addDaysISO(iso: string, days: number, today = todayLocal()): string {
  const base = new Date(String(iso || today) + 'T12:00:00');
  if (Number.isNaN(+base)) return today;
  base.setDate(base.getDate() + num(days));
  return (
    base.getFullYear() +
    '-' +
    String(base.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(base.getDate()).padStart(2, '0')
  );
}

export function daysBetween(a: unknown, b: unknown): number {
  const da = new Date(String(a || '') + 'T12:00:00');
  const db = new Date(String(b || '') + 'T12:00:00');
  if (Number.isNaN(+da) || Number.isNaN(+db)) return 0;
  return Math.max(0, Math.round((+db - +da) / 86400000));
}

export function dateBR(value: unknown): string {
  const raw = text(value);
  if (!raw) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw.split('-').reverse().join('/');
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(raw);
  return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : raw;
}

export function isoDate(value: unknown, today = todayLocal()): string {
  const date = text(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : today;
}

export const nameKey = (name: unknown): string =>
  String(name || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleUpperCase('pt-BR');

export function supplierByName(suppliers: Raw[], name: unknown): Raw | null {
  const target = nameKey(name);
  if (!target) return null;
  return suppliers.find((supplier) => nameKey(supplier.nome) === target) ?? null;
}

export function supplierForTicket(suppliers: Raw[], ticket: Raw): Raw | null {
  const code = text(ticket.fornecedorCod || ticket.fornCod);
  const byCode = code ? suppliers.find((supplier) => text(supplier.cod) === code) : null;
  if (byCode) return byCode;
  const target = nameKey(ticket.fornecedor || ticket.fornecedorNome || ticket.forn);
  if (!target) return null;
  return (
    suppliers.find((supplier) => nameKey(supplier.nome) === target) ??
    suppliers.find((supplier) => list(supplier.nomesAnteriores).some((old) => nameKey(old) === target)) ??
    null
  );
}

const fold = (name: unknown): string =>
  String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleUpperCase('pt-BR');

export function tablePrice(prices: Record<string, unknown>, code: string, mat: string): number {
  const key = text(mat);
  if (!code || !key) return 0;
  const table = isRaw(prices[code]) ? (prices[code] as Raw) : {};
  const target = key.toLocaleUpperCase('pt-BR');
  const direct = Number(table[target] ?? table[key]);
  if (direct > 0) return direct;
  const wanted = fold(key);
  const found = Object.keys(table).find((name) => name !== '_datas' && fold(name) === wanted);
  const value = found ? Number(table[found]) : 0;
  return value > 0 ? value : 0;
}

export function fillTablePrices(
  items: OrderItem[],
  prices: Record<string, unknown>,
  code: string,
): OrderItem[] {
  return items.map((item) => {
    if (!item.mat || (num(item.preco) > 0 && !item.tablePrice)) return item;
    const price = tablePrice(prices, code, item.mat);
    return price > 0 ? { ...item, preco: price, tablePrice: true } : item;
  });
}

let rowSeed = 0;
export const nextRowId = (): string => 'PO-' + ++rowSeed;

export function newItem(): OrderItem {
  return {
    id: nextRowId(),
    source: false,
    mat: '',
    descricao: '',
    unidade: 'kg',
    quantidade: 0,
    pesoBruto: 0,
    preco: 0,
  };
}

export function itemNet(item: Raw): number {
  return Number(item.pesoLiq != null ? item.pesoLiq : item.lq != null ? item.lq : num(item.quantidade)) || 0;
}

export function itemGross(item: Raw): number {
  return Number(item.pesoBruto != null ? item.pesoBruto : item.br != null ? item.br : itemNet(item)) || 0;
}

export function ticketItemsForOrder(ticket: Raw): OrderItem[] {
  const items = list(ticket.itens);
  const raw: Raw[] = items.length
    ? items.map((item) => (isRaw(item) ? item : {}))
    : rowsOf(ticket.bags).map((bag) => ({
        mat: bag.mat,
        pesoLiq: num(bag.lq || bag.br),
        pesoBruto: num(bag.br || bag.lq),
        obs: bag.obs || '',
      }));
  return raw
    .map((item, index) => ({
      id: nextRowId(),
      source: true,
      sourceIndex: index,
      mat: text(item.mat || item.matBase || item.material),
      descricao: text(item.descricaoDetalhada || item.descricao || item.obs),
      unidade: String(item.unidade || 'kg'),
      quantidade: itemNet(item),
      pesoBruto: itemGross(item),
      preco: num(item.preco) || 0,
    }))
    .filter((item) => item.mat || item.quantidade > 0);
}

export function normalizedMaterial(value: unknown): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleUpperCase('pt-BR');
}

export function duplicateMaterials(items: OrderItem[]): [string, number[]][] {
  const groups = new Map<string, number[]>();
  items.forEach((item, index) => {
    const key = normalizedMaterial(item.mat);
    if (!key) return;
    groups.set(key, [...(groups.get(key) ?? []), index + 1]);
  });
  return [...groups.entries()].filter(([, rows]) => rows.length > 1);
}

export function duplicateWarning(items: OrderItem[]): string {
  const groups = duplicateMaterials(items);
  return groups.length
    ? 'Material repetido: ' +
        groups.map(([name, rows]) => name + ' (itens ' + rows.join(' e ') + ')').join('; ') +
        '. Confira se a repetição é intencional.'
    : '';
}

export function emptyOrder(today = todayLocal()): OrderState {
  return {
    editKey: '',
    supplierName: '',
    supplierCode: '',
    items: [newItem()],
    discount: 0,
    freight: 0,
    orderNumber: '',
    purchaseOrder: '',
    purchaseDate: today,
    dueDate: today,
    notes: '',
    sourceTicketKeys: [],
    adts: [],
    cheques: [],
    selectedAdts: [],
    selectedCheques: [],
    useCredit: false,
    previousCredit: 0,
    creditSource: '',
    creditIssues: [],
    installments: [],
    paymentCondition: '',
    installmentsLocked: false,
    legacyExtra: 0,
    cloudSnapshot: '',
    ticketSnapshot: '',
    appliedAdvance: 0,
    appliedAdvances: [],
    advanceRefundable: false,
    originalBalance: 0,
    originalTotal: 0,
    originalSupplierCode: '',
    supplierLocked: false,
    originalInstallmentKey: '',
    openSignature: '',
    reapplyAdvance: 0,
  };
}

export function withCredits(state: OrderState, fin: FinancialData): OrderState {
  return {
    ...state,
    adts: fin.adts,
    cheques: fin.cheques,
    selectedAdts: fin.adts.map(() => false),
    selectedCheques: fin.cheques.map(() => false),
    useCredit: false,
    previousCredit: fin.balance,
    creditSource: fin.creditSource,
    creditIssues: fin.issues,
  };
}

export function orderTotals(state: OrderState): OrderTotals {
  const productTotal =
    state.items.reduce((sum, item) => sum + Math.round(num(item.quantidade) * num(item.preco) * 100), 0) /
    100;
  const total = Math.max(0, round2(productTotal - state.discount + state.freight + num(state.legacyExtra)));
  let advances = 0;
  state.adts.forEach((adt, index) => {
    if (state.selectedAdts[index]) advances += num(adt.valor);
  });
  state.cheques.forEach((cheque, index) => {
    if (state.selectedCheques[index]) advances += num(cheque.valor);
  });
  if (state.useCredit && state.previousCredit > 0) advances += num(state.previousCredit);
  if (state.editKey) advances = Math.max(0, num(state.appliedAdvance));
  else advances = Math.min(total, advances);
  const balance = state.editKey
    ? round2(num(state.originalBalance) + (total - num(state.originalTotal)))
    : round2(total - advances);
  const reducesSettled = Boolean(state.editKey && balance < 0 && num(state.originalBalance) >= 0);
  const refundsAdvance =
    reducesSettled && state.advanceRefundable && Math.abs(balance) <= num(state.appliedAdvance) + 0.005;
  return {
    productTotal,
    total,
    advances,
    balance,
    shownAdvance: state.editKey
      ? Math.max(0, round2(num(state.originalTotal) - num(state.originalBalance)))
      : advances,
    refundsAdvance,
    requiresReconciliation: reducesSettled && !refundsAdvance,
  };
}

export function balanceLabel(totals: OrderTotals): string {
  if (totals.refundsAdvance) return 'R$ 0,00 · volta ao adiantamento: R$ ' + money(Math.abs(totals.balance));
  if (totals.requiresReconciliation) return 'Pago a mais: R$ ' + money(Math.abs(totals.balance));
  return (totals.balance < 0 ? 'Crédito R$ ' : 'R$ ') + money(Math.abs(totals.balance));
}

export function advanceUseNotes(state: OrderState, total: number): string[] {
  const credit = state.useCredit && state.previousCredit > 0 ? state.previousCredit : 0;
  let left = Math.max(0, toCents(total) - Math.min(toCents(total), toCents(credit)));
  return state.adts.map((adt, index) => {
    if (!state.selectedAdts[index]) return '';
    const value = toCents(num(adt.valor));
    const used = Math.min(value, left);
    left -= used;
    return used <= 0
      ? 'Não entra: o pedido já fica pago com os de cima.'
      : used < value
        ? 'Usa R$ ' + money(used / 100) + ' e sobram R$ ' + money((value - used) / 100) + '.'
        : 'Usa o valor todo.';
  });
}

export function parsePaymentCondition(value: unknown): { days?: number[]; count?: number } | null {
  const raw = String(value || '')
    .trim()
    .toLocaleLowerCase('pt-BR');
  if (!raw) return null;
  if (/^(a|à)\s*vista$|^avista$/.test(raw)) return { days: [0] };
  const times = /^(\d{1,2})\s*(x|vezes|parcelas?)$/.exec(raw);
  if (times) {
    const count = Number(times[1]);
    if (count < 1 || count > MAX_INSTALLMENTS) return null;
    return { count };
  }
  const parts = raw
    .replace(/\s*dias?$/, '')
    .split(/[\s,;/+]+/)
    .filter(Boolean);
  if (!parts.length || parts.length > MAX_INSTALLMENTS || parts.some((part) => !/^\d{1,4}$/.test(part)))
    return null;
  return { days: parts.map(Number) };
}

export function generateInstallments(
  plan: { days?: number[]; count?: number },
  balance: number,
  purchaseDate: string,
  previous: Installment[],
  baseDate: string,
): Installment[] {
  const totalCents = Math.max(0, toCents(balance));
  const dates = plan.count
    ? Array.from({ length: plan.count }, () => baseDate || purchaseDate)
    : (plan.days ?? []).map((day) => addDaysISO(purchaseDate, day));
  const count = dates.length;
  const share = Math.floor(totalCents / count);
  return dates.map((date, index) => {
    const old = previous[index];
    return {
      date,
      value: (index === count - 1 ? totalCents - share * (count - 1) : share) / 100,
      form: String(old?.form || previous[0]?.form || ''),
      obs: String(old?.obs || ''),
    };
  });
}

export function balanceInstallments(rows: Installment[], balance: number): Installment[] {
  if (!rows.length) return rows;
  const others = rows.slice(0, -1).reduce((sum, row) => sum + toCents(row.value), 0);
  return rows.map((row, index) =>
    index === rows.length - 1 ? { ...row, value: (toCents(balance) - others) / 100 } : row,
  );
}

export function installmentPayload(rows: Installment[]): InstallmentRow[] {
  return rows.map((row) => ({
    vencimento: String(row.date || ''),
    valor: toCents(row.value) / 100,
    forma: String(row.form || ''),
    obs: String(row.obs || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200),
  }));
}

export function installmentKey(rows: Installment[]): string {
  return JSON.stringify(
    installmentPayload(rows).map((row) => [row.vencimento, toCents(row.valor), row.forma, row.obs]),
  );
}

export function validateInstallments(rows: Installment[], balance: number): InstallmentRow[] {
  if (toCents(balance) <= 0) return [];
  if (!rows.length) throw new Error('Informe as parcelas do saldo a pagar.');
  if (rows.length > MAX_INSTALLMENTS) throw new Error('Máximo de ' + MAX_INSTALLMENTS + ' parcelas.');
  rows.forEach((row, index) => {
    const line = index + 1;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(row.date || '')))
      throw new Error('Informe a data de vencimento da parcela ' + line + '.');
    if (toCents(row.value) <= 0)
      throw new Error(
        index === rows.length - 1 && rows.length > 1
          ? 'A soma das parcelas passa do saldo a pagar. Ajuste os valores.'
          : 'Informe o valor da parcela ' + line + '.',
      );
    if (row.form && !INSTALLMENT_FORMS.includes(row.form))
      throw new Error('Forma de pagamento da parcela ' + line + ' inválida.');
  });
  const sum = rows.reduce((total, row) => total + toCents(row.value), 0);
  if (sum !== toCents(balance))
    throw new Error(
      'A soma das parcelas (R$ ' +
        money(sum / 100) +
        ') precisa ser igual ao saldo a pagar (R$ ' +
        money(balance) +
        ').',
    );
  return installmentPayload(rows);
}

export function syncInstallments(state: OrderState, balance: number, today = todayLocal()): OrderState {
  let installments = state.installments;
  if (!state.installmentsLocked && toCents(balance) > 0) {
    if (!installments.length)
      installments = [{ date: state.dueDate || today, value: balance, form: '', obs: '' }];
    installments = balanceInstallments(installments, balance);
  }
  const dueDate =
    installments.length && toCents(balance) > 0
      ? installments[0]?.date || state.dueDate || today
      : state.dueDate;
  if (installments === state.installments && dueDate === state.dueDate) return state;
  if (
    dueDate === state.dueDate &&
    installments.length === state.installments.length &&
    installments.every((row, index) => {
      const old = state.installments[index];
      return (
        old &&
        old.date === row.date &&
        old.value === row.value &&
        old.form === row.form &&
        old.obs === row.obs
      );
    })
  )
    return state;
  return { ...state, installments, dueDate };
}

export function installmentSummary(rows: Installment[]): { alert: boolean; text: string } {
  const sum = rows.reduce((total, row) => total + toCents(row.value), 0);
  const last = rows[rows.length - 1];
  const overflow = rows.length > 1 && toCents(last?.value) <= 0;
  const barter = rows.reduce((total, row) => total + (row.form === 'Permuta' ? toCents(row.value) : 0), 0);
  return {
    alert: overflow,
    text: overflow
      ? 'A soma das parcelas passa do saldo a pagar. Ajuste os valores.'
      : rows.length +
        (rows.length === 1 ? ' parcela' : ' parcelas') +
        ' · total R$ ' +
        money(sum / 100) +
        (rows.length > 1 ? ' · a última é calculada automaticamente' : '') +
        (barter > 0
          ? ' · R$ ' + money(barter / 100) + ' em permuta: já ficam quitados ao salvar, sem banco'
          : ''),
  };
}

export function addInstallment(state: OrderState, today = todayLocal()): OrderState {
  const rows = state.installments.map((row) => ({ ...row }));
  const last = rows[rows.length - 1];
  if (last) {
    last.value = Math.floor(Math.max(0, toCents(last.value)) / 2) / 100;
    rows.push({
      date: last.date || state.purchaseDate || today,
      value: 0,
      form: String(last.form || ''),
      obs: '',
    });
  } else {
    rows.push({ date: state.dueDate || state.purchaseDate || today, value: 0, form: '', obs: '' });
  }
  return { ...state, installments: rows };
}

export function editInstallment(
  state: OrderState,
  index: number,
  field: 'days' | 'date' | 'value' | 'form' | 'obs',
  value: string,
  today = todayLocal(),
): OrderState {
  const row = state.installments[index];
  if (!row || state.installmentsLocked) return state;
  const next = { ...row };
  if (field === 'days')
    next.date = addDaysISO(
      state.purchaseDate || today,
      Math.max(0, Math.min(9999, parseInt(value, 10) || 0)),
      today,
    );
  else if (field === 'date') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) next.date = value;
  } else if (field === 'value') next.value = Math.max(0, parseBR(value));
  else if (field === 'form') next.form = INSTALLMENT_FORMS.includes(value) ? value : '';
  else next.obs = value.slice(0, 200);
  return { ...state, installments: state.installments.map((old, i) => (i === index ? next : old)) };
}

export interface BarterData {
  forPurchaseCents?: number;
  sales?: string[];
}

export function barterUsable(
  state: OrderState,
  balance: number,
  data: BarterData | null,
): { left: number; usable: number } {
  const inForm = state.installments.reduce(
    (total, row) => total + (row.form === 'Permuta' ? toCents(row.value) : 0),
    0,
  );
  const left = data ? Math.max(0, num(data.forPurchaseCents) - inForm) : 0;
  return { left, usable: Math.min(left, Math.max(0, toCents(balance) - inForm)) };
}

export function useBarter(
  state: OrderState,
  balance: number,
  data: BarterData,
  today = todayLocal(),
): OrderState {
  const balanceCents = toCents(balance);
  const rows = state.installments.map((row) => ({ ...row }));
  const inForm = rows.reduce((total, row) => total + (row.form === 'Permuta' ? toCents(row.value) : 0), 0);
  const use = Math.min(Math.max(0, num(data.forPurchaseCents) - inForm), Math.max(0, balanceCents - inForm));
  if (use <= 0) return state;
  let excess = use;
  for (let index = rows.length - 1; index >= 0 && excess > 0; index--) {
    const row = rows[index];
    if (!row || row.form === 'Permuta') continue;
    const cents = toCents(row.value);
    const cut = Math.min(cents, excess);
    row.value = (cents - cut) / 100;
    excess -= cut;
  }
  const rest = rows.filter((row) => row.form === 'Permuta' || toCents(row.value) > 0);
  const covered = rest.reduce((total, row) => total + toCents(row.value), 0) + use;
  if (covered < balanceCents)
    rest.push({ date: state.dueDate || state.purchaseDate || today, value: 0, form: '', obs: '' });
  const barter = {
    date: state.purchaseDate || today,
    value: use / 100,
    form: 'Permuta',
    obs: ('Permuta da venda ' + (data.sales ?? []).join(', ')).trim().slice(0, 200),
  };
  let installments: Installment[] = [barter, ...rest];
  const last = installments[installments.length - 1];
  if (installments.length > 1 && last?.form !== 'Permuta')
    installments = balanceInstallments(installments, balance);
  return { ...state, installments };
}

function linkedPurchase(data: OrderData, reference: unknown, supplierCode: string): Raw | null {
  const target = text(reference);
  if (!target) return null;
  const pair = Object.entries(data.tickets).find(
    ([key, ticket]) =>
      str(ticket.fornecedorCod || ticket.fornCod) === supplierCode &&
      (key === target || str(ticket.ticket) === target || str(ticket.numeroPedido) === target),
  );
  return pair?.[1] ?? null;
}

export function financialData(
  data: OrderData,
  supplierCode: string,
  sourceKeys: string[],
  reservedNumber: string,
): FinancialData {
  const code = text(supplierCode);
  const sources = new Set(sourceKeys.map(String));
  const historical = Object.values(data.tickets).filter(
    (ticket) => str(ticket.fornecedorCod || ticket.fornCod) === code && !ticket._deleted,
  );
  const receiptById = new Map<string, { applied: number; original: number }>();
  for (const ticket of historical) {
    for (const entry of list(isRaw(ticket.reciboFinanceiro) ? ticket.reciboFinanceiro.adiantamentos : [])) {
      const row = isRaw(entry) ? entry : {};
      const id = text(row.cod);
      if (!id) continue;
      const known = receiptById.get(id) ?? { applied: 0, original: 0 };
      known.applied += Math.max(0, num(row.valorAplicado));
      known.original = Math.max(known.original, num(row.valorOriginal));
      receiptById.set(id, known);
    }
  }
  const issues: string[] = [];
  const blockedIssues: string[] = [];
  const reserved = text(reservedNumber);
  const ledger = rowsOf(data.advances[code]);
  const all = ledger.filter(
    (a) =>
      String(a.status || 'Pendente')
        .trim()
        .toLowerCase() === 'pendente' && num(a.valor) > 0,
  );
  const eligible: Raw[] = [];
  let trackedSource = false;
  for (const a of all) {
    const id = text(a.cod);
    const amount = Math.max(0, num(a.valor));
    const linked = text(a.ticketOrigem || a.ticket);
    const origin = linked ? linkedPurchase(data, linked, code) : null;
    const receipt = receiptById.get(id);
    const original = Math.max(amount, num(a.valorOriginal), num(receipt?.original));
    const legacyApplied =
      origin && ['pago', 'quitado'].includes(str(origin.status).toLowerCase())
        ? Math.min(original, Math.max(0, num(origin.adiantamento)), Math.max(0, num(origin.totalGeral)))
        : 0;
    const prior = Math.max(0, num(a.valorCompensado), num(receipt?.applied), legacyApplied);
    const later = historical.reduce(
      (sum, ticket) =>
        sum +
        (str(ticket.creditoFornecedorOrigem) === id ? Math.max(0, num(ticket.creditoFornecedorAplicado)) : 0),
      0,
    );
    const remaining = round2(Math.max(0, original - prior - later));
    if (prior > 0) {
      trackedSource = true;
      if (remaining > 0.005)
        eligible.push({
          ...a,
          valor: Math.min(amount, remaining),
          valorOriginal: original,
          valorCompensado: round2(prior + later),
        });
      continue;
    }
    if (linked && !origin && !sources.has(linked)) {
      if (reserved && linked === reserved && !a.ticketOrigem) {
        eligible.push(a);
        continue;
      }
      issues.push(
        'O adiantamento ' +
          (id || 'sem código') +
          ' está vinculado ao ticket ' +
          linked +
          ', que não está no histórico, e não será oferecido nesta compra. Se ele ainda não foi usado, edite o adiantamento e limpe o campo "Vinculado ao Ticket".',
      );
      continue;
    }
    if (linked && !a.ticketOrigem && !sources.has(linked)) continue;
    if (
      linked &&
      !a.ticketOrigem &&
      sources.has(linked) &&
      (!origin || origin.status !== 'Aguard. Preço' || origin._balFinalizado !== true)
    )
      continue;
    eligible.push(a);
  }
  const isCheque = (a: Raw): boolean => str(a.forma).toLowerCase().includes('cheque');
  const adts = eligible.filter((a) => !isCheque(a));
  const advanceCheques = eligible.filter(isCheque);
  const supplierCheques = rowsOf(data.cheques[code]).filter(
    (c) => !c._aplicadoTicket && c.status !== 'Quitado',
  );
  const cheques = supplierCheques.concat(advanceCheques);
  const raw = data.supplierBalances[code];
  const persisted = Math.max(0, Number(isRaw(raw) ? raw.valor : raw) || 0);
  let balance = 0;
  let creditSource = '';
  if (persisted > 0) {
    const persistedTicket = isRaw(raw) ? str(raw.ticket) : '';
    const recordedTicket = persistedTicket ? linkedPurchase(data, persistedTicket, code) : null;
    const linkedAdvance =
      recordedTicket &&
      ledger.some((a) => {
        const id = str(a.cod);
        return (
          id &&
          (str(recordedTicket.creditoFornecedorOrigem) === id ||
            list(
              isRaw(recordedTicket.reciboFinanceiro) ? recordedTicket.reciboFinanceiro.adiantamentos : [],
            ).some((row) => isRaw(row) && str(row.cod) === id))
        );
      });
    const legacyExcess = recordedTicket
      ? Math.max(0, num(recordedTicket.adiantamento) - num(recordedTicket.totalGeral))
      : 0;
    const legacyDuplicate = legacyExcess > 0 && Math.abs(legacyExcess - persisted) < 0.01;
    const sourceAdvances = ledger.filter(
      (a) => a.status === 'Quitado' && str(a.ticket) === persistedTicket && !isCheque(a),
    );
    const laterUsed = historical.reduce(
      (sum, ticket) =>
        sum +
        (str(ticket.creditoFornecedorOrigem) === persistedTicket
          ? Math.max(0, num(ticket.creditoFornecedorAplicado))
          : 0),
      0,
    );
    const legacyVerified = Boolean(
      recordedTicket &&
        ['Pago', 'Quitado'].includes(str(recordedTicket.status)) &&
        sourceAdvances.length === 1 &&
        Math.abs(num(sourceAdvances[0]?.valor) - num(recordedTicket.adiantamento)) < 0.01 &&
        legacyExcess > 0 &&
        Math.abs(legacyExcess - laterUsed - persisted) < 0.01,
    );
    const sourceReceipts = list(
      recordedTicket && isRaw(recordedTicket.reciboFinanceiro)
        ? recordedTicket.reciboFinanceiro.adiantamentos
        : [],
    ).filter(isRaw);
    const residualAlreadyInAdvance = eligible.some(
      (a) =>
        sourceReceipts.some((row) => str(row.cod) === str(a.cod)) &&
        Math.abs(num(a.valor) - persisted) < 0.01,
    );
    if (residualAlreadyInAdvance) balance = 0;
    else if (legacyVerified) {
      balance = persisted;
      creditSource = persistedTicket;
    } else if (!all.length && (linkedAdvance || legacyDuplicate)) {
      issues.push(
        'O saldo anterior pode ser duplicação de um adiantamento já utilizado. É necessário conferir o histórico financeiro.',
      );
    } else if (all.length && !trackedSource) {
      issues.push(
        'O saldo anterior deste fornecedor não tem conciliação comprovada e não será usado automaticamente.',
      );
    } else if (persistedTicket && !recordedTicket) {
      issues.push(
        'O saldo anterior aponta para um ticket excluído ou indisponível. Confira o histórico financeiro antes de aplicá-lo.',
      );
    } else if (!all.length && !persistedTicket) {
      balance = persisted;
    } else {
      issues.push('Saldo residual sem origem financeira validada. Solicite conciliação.');
    }
  }
  return { adts, cheques, balance, creditSource, issues, blockedIssues };
}

export const creditCode = (item: Raw): string => str(item.cod || item.id || item.num || item.numero);

export function validatePurchaseCredits(data: OrderData, state: OrderState, reservedNumber: string): void {
  if (state.editKey) return;
  const latest = financialData(data, state.supplierCode, state.sourceTicketKeys, reservedNumber);
  const creditSelected = state.useCredit && state.previousCredit > 0;
  if (latest.blockedIssues.length) throw new Error(latest.blockedIssues.join(' '));
  if (creditSelected && latest.issues.length) throw new Error(latest.issues.join(' '));
  const available = new Map(latest.adts.concat(latest.cheques).map((a) => [creditCode(a), Number(a.valor)]));
  const otherSelected = state.selectedAdts.some(Boolean) || state.selectedCheques.some(Boolean);
  if (creditSelected && otherSelected)
    throw new Error(
      'Selecione somente o crédito residual OU outros adiantamentos/cheques. Não é seguro misturar as fontes na mesma compra.',
    );
  const selected = state.adts
    .filter((_, index) => state.selectedAdts[index])
    .concat(state.cheques.filter((_, index) => state.selectedCheques[index]));
  for (const item of selected) {
    const code = creditCode(item);
    const value = available.get(code);
    if (value === undefined || Math.abs(value - Number(item.valor)) > 0.005)
      throw new Error(
        'O adiantamento ou cheque selecionado já foi utilizado ou alterado. Reabra a compra para atualizar os créditos.',
      );
  }
  if (state.useCredit && Math.abs(latest.balance - num(state.previousCredit)) > 0.005)
    throw new Error('O crédito anterior do fornecedor foi alterado. Reabra a compra antes de salvar.');
}

export function selectedCredits(state: OrderState): {
  advanceCodes: string[];
  chequeIds: string[];
  useLegacyCredit: boolean;
} {
  const advanceCodes = state.adts.filter((_, index) => state.selectedAdts[index]).map((a) => str(a.cod));
  const checked = state.cheques.filter((_, index) => state.selectedCheques[index]);
  const chequeIds = checked.filter((c) => !c.cod).map((c) => str(c.id || c.num || c.numero));
  checked.filter((c) => c.cod).forEach((c) => advanceCodes.push(String(c.cod)));
  return { advanceCodes, chequeIds, useLegacyCredit: state.useCredit && state.previousCredit > 0 };
}

const sourceSignature = (keys: string[]): string => keys.map(String).filter(Boolean).sort().join('|');

export function existingPurchaseForSources(data: OrderData, keys: string[]): [string, Raw] | null {
  const signature = sourceSignature(keys);
  if (!signature) return null;
  return (
    Object.entries(data.tickets).find(
      ([, ticket]) =>
        ticket._consolidado === true &&
        sourceSignature(list(ticket._ticketsOrigemIds).map(String)) === signature,
    ) ?? null
  );
}

export function validateSourceTickets(data: OrderData, state: OrderState): void {
  const keys = state.sourceTicketKeys.filter(Boolean);
  if (!keys.length) return;
  const duplicate = existingPurchaseForSources(data, keys);
  if (duplicate)
    throw new Error(
      'Esta pesagem já foi fechada no pedido ' + str(duplicate[1].ticket || duplicate[0]) + '.',
    );
  const invalid = keys.find((key) => {
    const ticket = data.tickets[key];
    return (
      !ticket ||
      ticket.status !== 'Aguard. Preço' ||
      !ticket._balFinalizado ||
      ticket._balSessao ||
      ticket._rodEntrada
    );
  });
  if (invalid)
    throw new Error(
      'A pesagem ' +
        str(data.tickets[invalid]?.ticket || invalid) +
        ' não está mais aguardando fechamento. Atualize a fila.',
    );
}

export function isAwaitingPurchase(ticket: Raw | undefined): boolean {
  return Boolean(
    ticket &&
      ticket.status === 'Aguard. Preço' &&
      ticket._balFinalizado &&
      !ticket._balSessao &&
      !ticket._rodEntrada,
  );
}

export function cloudSourceProblem(id: string, value: unknown): string {
  const ticket = isRaw(value) ? value : null;
  return !ticket ||
    ticket.status !== 'Aguard. Preço' ||
    !ticket._balFinalizado ||
    ticket._consolidadoEm ||
    ticket._balSessao ||
    ticket._rodEntrada
    ? 'A pesagem ' +
        id +
        ' já foi fechada ou mudou em outra sessão. Atualize a lista para não gerar um pedido duplicado.'
    : '';
}

export function hasPayableActivity(data: OrderData, number: string): boolean {
  return data.payables.some(
    (cp) =>
      text(cp.ticket) === number &&
      (str(cp.status).toLowerCase() === 'pago' ||
        (Array.isArray(cp.pagamentos) && cp.pagamentos.length > 0) ||
        num(cp.valorPago) > 0 ||
        num(cp.adtCompensado) > 0),
  );
}

export function stateForSourceTicket(
  data: OrderData,
  key: string,
  nextNumber: string,
  today = todayLocal(),
): OrderState | null {
  const ticket = data.tickets[key];
  if (!ticket) return null;
  const supplier = supplierForTicket(data.suppliers, ticket);
  if (!supplier) return null;
  const code = str(supplier.cod);
  const fin = financialData(data, code, [key], nextNumber);
  let items = fillTablePrices(ticketItemsForOrder(ticket), data.prices, code);
  if (!items.length) items = [newItem()];
  return withCredits(
    {
      ...emptyOrder(today),
      supplierName: str(supplier.nome),
      supplierCode: code,
      items,
      orderNumber: nextNumber,
      sourceTicketKeys: [key],
    },
    fin,
  );
}

export function stateForSupplier(
  data: OrderData,
  state: OrderState,
  supplier: Raw,
  reservedNumber: string,
  keepSources: boolean,
): OrderState {
  const code = str(supplier.cod);
  const sources = keepSources ? state.sourceTicketKeys : [];
  const fin = financialData(data, code, sources, reservedNumber);
  const items = state.items.length ? state.items : [newItem()];
  return withCredits(
    {
      ...state,
      supplierName: str(supplier.nome),
      supplierCode: code,
      sourceTicketKeys: sources,
      items: fillTablePrices(items, data.prices, code),
    },
    fin,
  );
}

export function supplierByAnyName(suppliers: Raw[], name: unknown): Raw | null {
  const target = nameKey(name);
  if (!target) return null;
  return (
    suppliers.find((supplier) => nameKey(supplier.nome) === target) ??
    suppliers.find((supplier) => list(supplier.nomesAnteriores).some((old) => nameKey(old) === target)) ??
    null
  );
}

export function supplierPendingWeighings(data: OrderData, supplier: Raw | null, name: string): string[] {
  const code = text(supplier?.cod);
  const names = new Set(
    [name, supplier?.nome, ...list(supplier?.nomesAnteriores)].map((value) => nameKey(value)).filter(Boolean),
  );
  return Object.entries(data.tickets)
    .filter(([, ticket]) => {
      const owner = text(ticket.fornecedorCod || ticket.fornCod);
      const mine =
        code && owner
          ? owner === code
          : [ticket.fornecedor, ticket.fornecedorNome, ticket.forn].some((n) => names.has(nameKey(n)));
      return (
        mine &&
        Boolean(ticket._balFinalizado) &&
        ticket.status === 'Aguard. Preço' &&
        !ticket._balSessao &&
        !ticket._rodEntrada &&
        ticket.tipo !== 'venda'
      );
    })
    .map(([key]) => key);
}

const weighingGross = (item: Raw): number =>
  Number(item.pesoBruto != null ? item.pesoBruto : item.br != null ? item.br : item.pesoLiq || item.lq || 0);

export function weighingItemsForSupplier(data: OrderData, keys: string[]): OrderItem[] {
  const byMaterial = new Map<string, { mat: unknown; pesoLiq: number }>();
  const add = (mat: unknown, weight: unknown): void => {
    const slot = String(mat);
    const entry = byMaterial.get(slot) ?? { mat, pesoLiq: 0 };
    entry.pesoLiq += parseFloat(String(weight || 0)) || 0;
    byMaterial.set(slot, entry);
  };
  const gross: Record<string, { gross: number; notes: string[] }> = {};
  for (const key of keys) {
    const ticket = data.tickets[key];
    if (!ticket) continue;
    const items = list(ticket.itens).map((item) => (isRaw(item) ? item : {}));
    items.forEach((item) => add(item.mat, item.pesoLiq || item.lq || item.br));
    if (!items.length) rowsOf(ticket.bags).forEach((bag) => add(bag.mat, bag.lq || bag.br));
    items.forEach((item) => {
      const name = text(item.mat || item.matBase);
      if (!name) return;
      const slot = (gross[name] ??= { gross: 0, notes: [] });
      slot.gross += weighingGross(item);
      if (item.obs) slot.notes.push(String(item.obs));
    });
    rowsOf(ticket.pesagensCompra).forEach((item) => {
      const name = text(item.material);
      if (!name) return;
      (gross[name] ??= { gross: 0, notes: [] }).gross += num(item.pesoLiquido);
    });
  }
  return [...byMaterial.values()].map((entry, index) => {
    const name = text(entry.mat);
    return {
      id: nextRowId(),
      source: true,
      sourceIndex: index,
      mat: name,
      descricao: text(gross[name]?.notes.join(' | ')),
      unidade: 'kg',
      quantidade: entry.pesoLiq,
      pesoBruto: Number(gross[name]?.gross || entry.pesoLiq || 0),
      preco: 0,
    };
  });
}

export function stateForSupplierWeighings(
  data: OrderData,
  name: string,
  nextNumber: string,
  base: OrderState,
): OrderState {
  const supplier = supplierByAnyName(data.suppliers, name);
  const keys = supplierPendingWeighings(data, supplier, name);
  const code = str(supplier?.cod);
  const loaded = weighingItemsForSupplier(data, keys);
  const items = fillTablePrices(
    loaded.length ? loaded : base.items.length ? base.items : [newItem()],
    data.prices,
    code,
  );
  const fin = financialData(data, code, keys, nextNumber);
  return withCredits(
    {
      ...base,
      supplierName: supplier ? str(supplier.nome) : text(name),
      supplierCode: code,
      items,
      orderNumber: base.orderNumber || nextNumber,
      sourceTicketKeys: keys,
    },
    fin,
  );
}

export function stateForExistingTicket(
  data: OrderData,
  key: string,
  cloud: Raw,
  stableSnapshot: (value: unknown) => string,
  today = todayLocal(),
): OrderState {
  const ticket = cloud;
  const supplier = supplierForTicket(data.suppliers, ticket);
  if (!supplier)
    throw new Error(
      'O fornecedor deste pedido (' +
        (text(ticket.fornecedor || ticket.fornecedorNome || ticket.forn) || 'sem nome') +
        ') não está ativo no cadastro. Reative-o em Fornecedores para editar o pedido.',
    );
  const po = isRaw(ticket.pedidoCompra) ? ticket.pedidoCompra : {};
  const sourceItems = list(ticket.itens);
  const items = ticketItemsForOrder(ticket).map((item, index) => {
    const original = isRaw(sourceItems[index]) ? (sourceItems[index] as Raw) : {};
    return {
      ...item,
      source: false,
      originalIndex: index,
      ident: str(original.ident),
      codigo: str(original.codigo),
    };
  });
  const receipt = isRaw(ticket.reciboFinanceiro) ? ticket.reciboFinanceiro : {};
  const v2 = num(receipt.versao) === 2;
  const receiptAdvances = list(receipt.adiantamentos).filter(isRaw);
  const receiptCheques = list(receipt.cheques).filter(isRaw);
  const receiptCredits = list(receipt.creditos);
  const discount = Number(ticket.descontoCompra ?? po.desconto ?? 0) || 0;
  const freight = Number(ticket.freteCompra ?? po.frete ?? 0) || 0;
  const plan = list(ticket.parcelas);
  const installments = (
    plan.length
      ? plan
      : num(ticket.saldoPagar) > 0.005
        ? [
            {
              vencimento: ticket.vencimentoSaldo || po.vencimentoSaldo || ticket.data,
              valor: num(ticket.saldoPagar),
              forma: '',
              obs: '',
            },
          ]
        : []
  ).map((entry) => {
    const row = isRaw(entry) ? entry : {};
    return {
      date: isoDate(row.vencimento, today),
      value: Math.round(num(row.valor) * 100) / 100,
      form: str(row.forma),
      obs: str(row.obs),
    };
  });
  const activity = hasPayableActivity(data, text(ticket.ticket || key));
  return {
    ...emptyOrder(today),
    editKey: key,
    cloudSnapshot: stableSnapshot(cloud),
    ticketSnapshot: JSON.stringify(cloud),
    supplierName: str(supplier.nome),
    supplierCode: str(supplier.cod),
    items: items.length ? items : [newItem()],
    discount,
    freight,
    orderNumber: String(ticket.ticket || key || ticket.numeroPedido || po.numero),
    purchaseOrder: str(ticket.ordemCompra || po.ordemCompra),
    purchaseDate: isoDate(ticket.dataCompra || po.dataCompra || ticket.data, today),
    dueDate: isoDate(ticket.vencimentoSaldo || po.vencimentoSaldo || ticket.data, today),
    appliedAdvance: num(ticket.adiantamento) || 0,
    appliedAdvances: v2
      ? receiptAdvances
          .filter((row) => num(row.valorAplicado) > 0)
          .map((row) => ({
            cod: str(row.cod),
            valor: num(row.valorAplicado),
            data: str(row.data),
            forma: str(row.forma),
          }))
      : [],
    advanceRefundable:
      v2 &&
      receiptAdvances.some((row) => num(row.valorAplicado) > 0) &&
      !receiptCheques.some((row) => num(row.valorAplicado) > 0) &&
      !(num(ticket.creditoFornecedorAplicado) > 0),
    originalBalance: num(ticket.saldoPagar),
    originalTotal: num(ticket.totalGeral) || 0,
    installments,
    installmentsLocked: num(ticket.saldoPagar) <= 0.005 || activity,
    originalSupplierCode: str(supplier.cod),
    supplierLocked:
      num(ticket.saldoPagar) <= 0.005 ||
      num(ticket.adiantamento) > 0 ||
      num(ticket.creditoFornecedorAplicado) > 0 ||
      Boolean(receiptAdvances.length || receiptCheques.length || receiptCredits.length) ||
      activity,
    legacyExtra: round2(
      (num(ticket.totalGeral) || 0) -
        (sourceItems.reduce<number>(
          (sum, item) => sum + (isRaw(item) ? itemNet(item) * num(item.preco) : 0),
          0,
        ) -
          discount +
          freight),
    ),
    notes: str(ticket.observacoesPedido || po.observacoes),
    originalInstallmentKey: installmentKey(installments),
    paymentCondition: '',
    sourceTicketKeys: [],
  };
}

export function editFormSignature(state: OrderState): string {
  return JSON.stringify({
    items: state.items
      .filter((item) => text(item.mat) || num(item.quantidade) > 0)
      .map((item) => [
        text(item.mat).toUpperCase(),
        Math.round(num(item.quantidade) * 1000),
        Math.round(num(item.preco) * 10000),
        text(item.descricao),
        str(item.ident),
      ]),
    discount: Math.round(num(state.discount) * 100),
    freight: Math.round(num(state.freight) * 100),
    notes: text(state.notes),
    order: str(state.purchaseOrder),
    date: str(state.purchaseDate),
    due: str(state.dueDate),
    supplier: str(state.supplierName),
  });
}

export function validItems(items: OrderItem[]): OrderItem[] {
  return items.filter((item) => text(item.mat) && num(item.quantidade) > 0);
}

export function buildCreatedTicket(
  state: OrderState,
  supplier: Raw,
  totals: OrderTotals,
  plan: InstallmentRow[],
  ticketNo: string,
  operationId: string,
  today = todayLocal(),
): Raw {
  const valid = validItems(state.items);
  if (!valid.length) throw new Error('Adicione pelo menos um item com material e quantidade.');
  const name = str(supplier.nome);
  const code = str(supplier.cod);
  const itens = valid.map((item) => {
    const mat = text(item.mat).toUpperCase();
    const description = text(item.descricao);
    const amount = num(item.quantidade);
    const price = num(item.preco);
    return {
      mat,
      matBase: mat,
      ident: '',
      descricaoDetalhada: description,
      obs: description,
      pesoBruto: num(item.pesoBruto || item.quantidade),
      pesoLiq: amount,
      preco: price,
      subtotal: Math.round(amount * price * 100) / 100,
      descricao: description,
      unidade: 'kg',
      quantidade: amount,
      total: Math.round(amount * price * 100) / 100,
    };
  });
  const purchaseDate = state.purchaseDate || today;
  const dueDate = state.dueDate || today;
  const notes = text(state.notes);
  const creditUsed = state.useCredit && state.previousCredit > 0;
  const creditApplied = Math.min(Math.max(0, num(state.previousCredit)), Math.max(0, num(totals.total)));
  const ticket: Raw = {
    ticket: ticketNo,
    data: purchaseDate,
    fornecedor: name,
    fornecedorNome: name,
    fornecedorCod: code,
    itens,
    totalKg: itens.reduce((sum, item) => sum + num(item.quantidade || item.pesoLiq), 0),
    totalGeral: totals.total,
    adiantamento: totals.advances,
    saldoPagar: Math.max(0, totals.balance),
    status: totals.balance <= 0.005 ? 'Pago' : 'Pendente',
    _balFinalizado: false,
    _consolidado: true,
    _ticketsOrigemIds: state.sourceTicketKeys.slice(),
    numeroPedido: ticketNo,
    ordemCompra: state.purchaseOrder || '',
    dataCompra: purchaseDate,
    vencimentoSaldo: dueDate,
    observacoesPedido: notes,
    descontoCompra: num(state.discount),
    freteCompra: num(state.freight),
    acrescimo: 0,
    acrescimos: [],
    totalProdutos: totals.productTotal,
    pedidoCompra: {
      versao: 1,
      numero: ticketNo,
      ordemCompra: state.purchaseOrder || '',
      dataCompra: purchaseDate,
      vencimentoSaldo: dueDate,
      observacoes: notes,
      desconto: num(state.discount),
      frete: num(state.freight),
      totalProdutos: totals.productTotal,
      totalPedido: totals.total,
    },
    creditoFornecedorAplicado: creditUsed ? Math.round(creditApplied * 100) / 100 : 0,
    creditoFornecedorOrigem: creditUsed ? str(state.creditSource) : '',
    _purchaseOperationId: operationId,
  };
  if (plan.length) ticket.parcelas = plan;
  return ticket;
}

export function buildEditedTicket(
  state: OrderState,
  totals: OrderTotals,
  data: OrderData,
  plan: InstallmentRow[] | null,
): Raw {
  const ticket = state.ticketSnapshot ? (JSON.parse(state.ticketSnapshot) as Raw) : null;
  if (!ticket) throw new Error('O pedido não existe mais. Atualize o histórico.');
  if (
    Math.abs(num(ticket.totalGeral) - num(state.originalTotal)) > 0.01 ||
    Math.abs(num(ticket.saldoPagar) - num(state.originalBalance)) > 0.01
  )
    throw new Error('O pedido foi alterado por outra operação. Reabra-o para editar os valores atuais.');
  if (totals.balance < -0.005 && num(state.originalBalance) >= -0.005 && num(state.appliedAdvance) <= 0)
    throw new Error(
      purchaseLaterPayments(data, state.editKey).length && data.tickets[state.editKey]?._purchaseOperationId
        ? 'O total editado ficou R$ ' +
          money(Math.abs(totals.balance)) +
          ' abaixo do que já foi pago ou compensado. No quadro Pagamento, clique em "Desfazer" no pagamento ou compensação e salve de novo.'
        : 'O total editado ficou abaixo de pagamento já registrado. Desfaça o pagamento no 🕒 Histórico de pagamentos da conta em Contas a Pagar (filtro "Quitadas") e salve de novo.',
    );
  const supplier = supplierByName(data.suppliers, state.supplierName);
  if (!supplier || str(supplier.cod) !== str(state.supplierCode))
    throw new Error('Fornecedor do pedido divergente.');
  if (state.originalSupplierCode && state.originalSupplierCode !== str(supplier.cod)) {
    ticket.fornecedor = supplier.nome;
    ticket.fornecedorNome = supplier.nome;
    ticket.fornecedorCod = str(supplier.cod);
    if (ticket.fornCod != null) ticket.fornCod = str(supplier.cod);
  }
  const items = validItems(state.items);
  if (!items.length) throw new Error('Inclua pelo menos um material com quantidade.');
  const oldItems = list(ticket.itens);
  const oldPurchaseDay = isoDay(
    ticket.dataCompra || (isRaw(ticket.pedidoCompra) ? ticket.pedidoCompra.dataCompra : '') || ticket.data,
  );
  ticket.itens = items.map((item) => {
    const original =
      item.originalIndex !== undefined &&
      Number.isInteger(item.originalIndex) &&
      isRaw(oldItems[item.originalIndex])
        ? (oldItems[item.originalIndex] as Raw)
        : {};
    const quantity = Number(item.quantidade);
    const price = Number(item.preco);
    const mat = String(item.mat).trim().toUpperCase();
    const description = text(item.descricao);
    return {
      ...original,
      mat,
      matBase: mat,
      ident: String(item.ident || original.ident || ''),
      descricaoDetalhada: description,
      obs: description,
      unidade: 'kg',
      quantidade: quantity,
      pesoBruto: Number(item.pesoBruto || quantity),
      pesoLiq: quantity,
      preco: price,
      subtotal: Math.round(quantity * price * 100) / 100,
      total: Math.round(quantity * price * 100) / 100,
    };
  });
  ticket.totalProdutos = totals.productTotal;
  ticket.totalGeral = totals.total;
  ticket.totalKg = items.reduce((sum, item) => sum + num(item.quantidade), 0);
  ticket.descontoCompra = state.discount;
  ticket.freteCompra = state.freight;
  ticket.numeroPedido = str(ticket.ticket || state.editKey);
  ticket.ordemCompra = state.purchaseOrder;
  ticket.dataCompra = state.purchaseDate;
  if (state.purchaseDate && isoDay(state.purchaseDate) !== oldPurchaseDay)
    ticket.data = /^\d{2}\/\d{2}\/\d{4}$/.test(str(ticket.data))
      ? dateBR(state.purchaseDate)
      : state.purchaseDate;
  ticket.vencimentoSaldo = state.dueDate;
  ticket.observacoesPedido = text(state.notes);
  ticket.saldoPagar = totals.balance;
  ticket.status =
    totals.balance <= 0.005
      ? 'Pago'
      : ticket.status === 'Parcial' || purchaseLaterPayments(data, state.editKey).length
        ? 'Parcial'
        : 'Pendente';
  if (Array.isArray(plan)) {
    if (plan.length) ticket.parcelas = plan;
    else delete ticket.parcelas;
  }
  ticket.pedidoCompra = {
    ...(isRaw(ticket.pedidoCompra) ? ticket.pedidoCompra : {}),
    numero: ticket.numeroPedido,
    ordemCompra: state.purchaseOrder,
    dataCompra: state.purchaseDate,
    vencimentoSaldo: state.dueDate,
    observacoes: ticket.observacoesPedido,
    desconto: state.discount,
    frete: state.freight,
    totalProdutos: totals.productTotal,
    totalPedido: totals.total,
  };
  return ticket;
}

export interface LaterPayment {
  payableId: string;
  index: number;
  date: string;
  cash: number;
  advance: number;
  uses: { cod: string; value: number }[];
  bank: string;
  barter: boolean;
}

export function purchaseLaterPayments(data: OrderData, key: string): LaterPayment[] {
  const number = str(data.tickets[key]?.ticket || key);
  const out: LaterPayment[] = [];
  for (const cp of data.payables) {
    if (str(cp.ticket) !== number) continue;
    list(cp.pagamentos).forEach((entry, index) => {
      if (!isRaw(entry)) return;
      const cash = Math.max(0, num(entry.valor));
      const advance = Math.max(0, num(entry.adt));
      if (cash + advance <= 0.005) return;
      const uses = rowsOf(entry.adtUsos)
        .filter((use) => num(use.valor) > 0.005)
        .map((use) => ({ cod: str(use.cod), value: num(use.valor) }));
      out.push({
        payableId: str(cp.id),
        index,
        date: str(entry.data),
        cash,
        advance,
        uses,
        bank: str(entry.banco || cp.bancoNome),
        barter: entry.permuta === true,
      });
    });
  }
  return out;
}

export function laterPaymentKind(payment: LaterPayment): string {
  if (payment.advance > 0.005 && payment.cash <= 0.005) return 'Compensação de adiantamento';
  if (payment.barter) return payment.advance > 0.005 ? 'Permuta e adiantamento' : 'Pagamento em permuta';
  if (payment.advance > 0.005) return 'Pagamento e adiantamento';
  return 'Pagamento';
}

export function openPurchasePayables(data: OrderData, key: string): Raw[] {
  const number = str(data.tickets[key]?.ticket || key);
  return data.payables
    .filter((cp) => str(cp.ticket) === number && str(cp.status) !== 'Pago' && num(cp.valor) > 0.005)
    .sort((a, b) => str(a.id).localeCompare(str(b.id), 'pt-BR', { numeric: true }));
}

export function freeSupplierAdvance(data: OrderData, code: string, key: string): number {
  const number = str(data.tickets[key]?.ticket || key);
  return rowsOf(data.advances[code])
    .filter((a) => str(a.status) === 'Pendente' && (!text(a.ticket) || text(a.ticket) === number))
    .reduce((sum, a) => sum + Math.max(0, num(a.valor)), 0);
}

interface OpenPayable {
  cp: Raw;
  ticket: string;
  date: string;
  due: string;
}

export function supplierOpenPayables(data: OrderData, code: string): OpenPayable[] {
  const supplier = text(code);
  if (!supplier) return [];
  const own: Record<string, Raw> = {};
  for (const [key, ticket] of Object.entries(data.tickets)) {
    if (text(ticket.fornecedorCod) === supplier && str(ticket.tipo).toLowerCase() !== 'venda')
      own[text(ticket.ticket || key)] = ticket;
  }
  return data.payables
    .filter((cp) => {
      if (str(cp.status) === 'Pago' || toCents(cp.valor) <= 0) return false;
      const number = text(cp.ticket);
      if (number) return Boolean(own[number]);
      return text(cp.fornCod) === supplier && str(cp.origem) === 'compra_antiga';
    })
    .map((cp) => {
      const number = text(cp.ticket);
      const ticket = number ? own[number] : undefined;
      return {
        cp,
        ticket: number,
        date:
          isoDay(ticket && (ticket.dataCompra || ticket.data)) ||
          isoDay(cp.data) ||
          isoDay(cp.venc) ||
          '9999-12-31',
        due: isoDay(cp.venc),
      };
    })
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.ticket.localeCompare(b.ticket, 'pt-BR', { numeric: true }) ||
        a.due.localeCompare(b.due) ||
        str(a.cp.id).localeCompare(str(b.cp.id), 'pt-BR', { numeric: true }),
    );
}

export interface PlanLine {
  id: string;
  ticket: string;
  label: string;
  date: string;
  open: number;
  use: number;
}

export interface AdvancePlan {
  free: number;
  used: number;
  lines: PlanLine[];
}

export function supplierAdvancePlan(data: OrderData, code: string): AdvancePlan {
  const pool = rowsOf(data.advances[code])
    .map((a, index) =>
      str(a.status) === 'Pendente' && toCents(a.valor) > 0
        ? { left: toCents(a.valor), ticket: text(a.ticket), day: isoDay(a.data) || '9999-12-31', index }
        : null,
    )
    .filter((a): a is { left: number; ticket: string; day: string; index: number } => a !== null)
    .sort((a, b) => a.day.localeCompare(b.day) || a.index - b.index);
  const free = pool.reduce((sum, a) => sum + a.left, 0);
  const rows = supplierOpenPayables(data, code);
  const count: Record<string, number> = {};
  for (const row of rows) if (row.ticket) count[row.ticket] = (count[row.ticket] ?? 0) + 1;
  const lines = rows.map((row) => {
    const open = toCents(row.cp.valor);
    const tied = (a: { ticket: string }): number => Number(Boolean(row.ticket) && a.ticket === row.ticket);
    let used = 0;
    pool
      .filter((a) => a.left > 0 && (!a.ticket || a.ticket === row.ticket))
      .sort((a, b) => tied(b) - tied(a))
      .forEach((a) => {
        if (used >= open) return;
        const take = Math.min(a.left, open - used);
        a.left -= take;
        used += take;
      });
    const label = row.ticket
      ? 'Pedido ' +
        row.ticket +
        ((count[row.ticket] ?? 0) > 1 && row.due ? ' (parcela de ' + dateBR(row.due) + ')' : '')
      : 'Saldo inicial';
    return {
      id: str(row.cp.id),
      ticket: row.ticket,
      label,
      date: row.date,
      open: open / 100,
      use: used / 100,
    };
  });
  const used = lines.reduce((sum, line) => sum + toCents(line.use), 0);
  return { free: free / 100, used: used / 100, lines };
}

export function olderOpenLines(plan: AdvancePlan, number: string): PlanLine[] {
  const first = plan.lines.findIndex((line) => line.ticket === String(number || ''));
  return first > 0 ? plan.lines.slice(0, first).filter((line) => line.ticket !== String(number || '')) : [];
}

export function oldestFirstMessage(name: string, plan: AdvancePlan): string {
  const steps = plan.lines.filter((line) => line.use > 0.005);
  const rest = plan.lines.filter((line) => line.use <= 0.005);
  return (
    'Usar o adiantamento de ' +
    name +
    ' nas compras em aberto, da mais antiga para a mais nova?\n\n' +
    steps
      .map((line) => {
        const left = round2(line.open - line.use);
        return (
          '• ' +
          line.label +
          ' (' +
          dateBR(line.date) +
          '): abate R$ ' +
          money(line.use) +
          (left > 0.005 ? ' e fica R$ ' + money(left) + ' a pagar.' : ' e fica quitado.')
        );
      })
      .join('\n') +
    (rest.length
      ? '\n' +
        rest
          .map(
            (line) =>
              '• ' +
              line.label +
              ': continua com R$ ' +
              money(line.open) +
              ' a pagar (o adiantamento acabou).',
          )
          .join('\n')
      : '') +
    '\n\nAdiantamento livre: de R$ ' +
    money(plan.free) +
    ' para R$ ' +
    money(round2(plan.free - plan.used)) +
    '.\n' +
    'O banco não é mexido (o dinheiro do adiantamento já saiu). Para desfazer, use o botão Desfazer no quadro Pagamento da edição de cada pedido.'
  );
}

export function advanceUseMessage(
  name: string,
  number: string,
  open: number,
  free: number,
  amount: number,
  question: string,
): string {
  return (
    question +
    '\n\n' +
    '• Saldo a pagar do pedido ' +
    number +
    ': de R$ ' +
    money(open) +
    ' para R$ ' +
    money(open - amount) +
    '.\n' +
    '• Adiantamento livre de ' +
    name +
    ': de R$ ' +
    money(free) +
    ' para R$ ' +
    money(free - amount) +
    '.\n\n' +
    'O banco não é mexido (o dinheiro do adiantamento já saiu). Para desfazer, use o botão Desfazer no quadro Pagamento da edição.'
  );
}

export function stableSnapshot(value: unknown): string {
  if (Array.isArray(value))
    return '[' + value.map((item) => (item === undefined ? '' : stableSnapshot(item))).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map((key) => JSON.stringify(key) + ':' + stableSnapshot((value as Raw)[key]))
        .join(',') +
      '}'
    );
  return String(JSON.stringify(value));
}

const numeric = (value: unknown): number =>
  typeof value === 'number' ||
  (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)))
    ? Number(value)
    : NaN;

export function sameValue(a: unknown, b: unknown): boolean {
  const na = numeric(a);
  const nb = numeric(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return Math.abs(na - nb) <= 0.005;
  return stableSnapshot(a === undefined ? null : a) === stableSnapshot(b === undefined ? null : b);
}
