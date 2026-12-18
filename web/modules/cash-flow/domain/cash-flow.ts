type Raw = Record<string, unknown>;

export interface CashFlowInput {
  payables?: unknown;
  receivables?: unknown;
  customerAdvances?: unknown;
  advances?: unknown;
  closingUses?: unknown;
}

export interface YearTotals {
  sales: number[];
  advances: number[];
  scrap: number[];
  payroll: number[];
  other: number[];
}

export type FlowKind = 'in' | 'out';

export interface FlowLine {
  key: string;
  label: string;
  kind: FlowKind;
  values: number[];
  total: number;
}

export interface CashFlow {
  year: number;
  inflows: FlowLine[];
  outflows: FlowLine[];
  totalIn: number[];
  totalOut: number[];
  result: number[];
  grandIn: number;
  grandOut: number;
  grandResult: number;
}

export type RepasseTotal = (month: number, year: number, kind: 'entradas' | 'saidas') => number;

export const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const BARTER = 'Permuta';

const isRaw = (value: unknown): value is Raw =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (value == null ? '' : String(value));
const listOf = (value: unknown): Raw[] =>
  (Array.isArray(value) ? value : isRaw(value) ? Object.values(value) : []).filter(isRaw);
const valuesOf = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : isRaw(value) ? Object.values(value) : [];
const firstSet = (...values: unknown[]): unknown => values.find((value) => Boolean(value));
const twelve = (): number[] => Array.from({ length: 12 }, () => 0);

export function money(value: number): string {
  const n = Number.isFinite(value) ? value : 0;
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function isBarterReceipt(row: Raw): boolean {
  return row.permuta === true || text(row.forma).trim() === BARTER;
}

export function yearTotals(year: number, input: CashFlowInput): YearTotals {
  const totals: YearTotals = {
    sales: twelve(),
    advances: twelve(),
    scrap: twelve(),
    payroll: twelve(),
    other: twelve(),
  };
  const monthOf = (date: unknown): number => {
    const value = text(date || '').trim();
    let match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(value);
    if (match) return Number(match[3]) === year ? Number(match[2]) : 0;
    match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value);
    return match && Number(match[1]) === year ? Number(match[2]) : 0;
  };
  const add = (list: number[], date: unknown, amount: unknown): void => {
    const month = monthOf(date);
    const v = Number(amount);
    if (month >= 1 && month <= 12 && Number.isFinite(v) && v)
      list[month - 1] = Math.round(((list[month - 1] ?? 0) + v) * 100) / 100;
  };

  listOf(input.payables).forEach((payable) => {
    const category = text(payable.cat || '').toLowerCase();
    const target = category.includes('folha')
      ? totals.payroll
      : category.includes('sucata')
        ? totals.scrap
        : totals.other;
    const payments = listOf(payable.pagamentos);
    if (payments.length) {
      payments.forEach((payment) => {
        if (payment.permuta === true) return;
        add(target, firstSet(payment.data, payable.dataPgto, payable.lancto), payment.valor);
      });
      return;
    }
    if (payable.status === 'Pago') add(target, firstSet(payable.dataPgto, payable.lancto), payable.valor);
  });

  const paymentLeftovers = new Set<string>();
  valuesOf(input.customerAdvances).forEach((raw) => {
    listOf(raw).forEach((advance) => {
      if (!advance.clientPaymentId) return;
      add(
        totals.sales,
        advance.data,
        Number(advance.valorOriginal) > 0 ? advance.valorOriginal : advance.valor,
      );
      if (advance.cod) paymentLeftovers.add(text(advance.cod));
    });
  });

  listOf(input.receivables).forEach((receivable) => {
    const leftoverUse =
      receivable.forma === 'Adiantamento' ? /(ADTC\d+)/.exec(text(receivable.obs || '')) : null;
    if (leftoverUse && paymentLeftovers.has(leftoverUse[1] ?? '')) return;
    if (isBarterReceipt(receivable)) return;
    if (receivable.status === 'Recebido' || receivable.status === 'Pago')
      add(totals.sales, firstSet(receivable.dataReceb, receivable.data), receivable.valor);
  });

  const closingUses = isRaw(input.closingUses) ? input.closingUses : {};
  valuesOf(input.advances).forEach((raw) => {
    const list = listOf(raw);
    const byCode = new Map<string, Raw>(
      list.filter((advance) => Boolean(advance.cod)).map((advance) => [text(advance.cod), advance]),
    );
    const originOf = (advance: Raw): Raw | null => {
      const partial = /^Quita[cç][aã]o parcial de (\S+)/i.exec(text(advance.obs || ''));
      const originCode = text(firstSet(advance.adiantamentoOrigem, partial ? partial[1] : '') || '');
      return originCode && originCode !== text(advance.cod || '') ? byCode.get(originCode) || null : null;
    };
    const partsByRoot = new Map<Raw, number>();
    list.forEach((advance) => {
      const origin = advance.forma === 'Crédito' ? null : originOf(advance);
      if (origin) partsByRoot.set(origin, (partsByRoot.get(origin) || 0) + Number(advance.valor || 0));
    });
    const rootAmount = (advance: Raw): unknown => {
      const rawUses = closingUses[text(advance.cod || '')];
      const uses = Array.isArray(rawUses) ? rawUses : [];
      const original = Number(advance.valorOriginal || 0);
      if (!(original > 0) || (!uses.length && !(Number(advance.valorCompensado || 0) > 0)))
        return advance.valor;
      const parts = partsByRoot.get(advance) || 0;
      const used = uses.reduce<number>((sum, use) => sum + Number((isRaw(use) && use.valor) || 0), 0);
      if (Math.round((original - parts - used) * 100) < -0.5) return advance.valor;
      return Math.round((original - parts) * 100) / 100;
    };
    list.forEach((advance) => {
      if (advance.forma === 'Crédito') return;
      const origin = originOf(advance);
      add(
        totals.advances,
        origin && origin.data ? origin.data : advance.data,
        origin ? advance.valor : rootAmount(advance),
      );
      if (Number(advance.valorDevolvido) > 0)
        add(totals.advances, firstSet(advance.dataDevolucao, advance.data), -Number(advance.valorDevolvido));
    });
  });
  return totals;
}

export function cashFlowOf(year: number, totals: YearTotals, repasse?: RepasseTotal): CashFlow {
  const fromRepasse =
    (kind: 'entradas' | 'saidas') =>
    (month: number): number => {
      if (!repasse) return 0;
      const value = repasse(month, year, kind);
      return value || 0;
    };
  const defs: { key: string; label: string; kind: FlowKind; at: (month: number) => number }[] = [
    { key: 'vendas', label: 'Vendas de Metais', kind: 'in', at: (m) => totals.sales[m - 1] ?? 0 },
    {
      key: 'receb-repasse',
      label: 'Dinheiro recebido para repasse',
      kind: 'in',
      at: fromRepasse('entradas'),
    },
    { key: 'pag-repasse', label: 'PIX de repasse a fornecedores', kind: 'out', at: fromRepasse('saidas') },
    { key: 'sucata', label: 'Adiantamentos Forn.', kind: 'out', at: (m) => totals.advances[m - 1] ?? 0 },
    { key: 'saldo', label: 'Saldo Compra Sucata', kind: 'out', at: (m) => totals.scrap[m - 1] ?? 0 },
    { key: 'folha', label: 'Folha de Pagamento', kind: 'out', at: (m) => totals.payroll[m - 1] ?? 0 },
    { key: 'outros', label: 'Outras Despesas', kind: 'out', at: (m) => totals.other[m - 1] ?? 0 },
  ];
  const lines: FlowLine[] = defs.map((def) => {
    const values = Array.from({ length: 12 }, (_, i) => def.at(i + 1));
    return {
      key: def.key,
      label: def.label,
      kind: def.kind,
      values,
      total: values.reduce((s, v) => s + v, 0),
    };
  });
  const inflows = lines.filter((line) => line.kind === 'in');
  const outflows = lines.filter((line) => line.kind === 'out');
  const totalIn = Array.from({ length: 12 }, (_, i) =>
    inflows.reduce((s, line) => s + (line.values[i] ?? 0), 0),
  );
  const totalOut = Array.from({ length: 12 }, (_, i) =>
    outflows.reduce((s, line) => s + (line.values[i] ?? 0), 0),
  );
  const result = Array.from({ length: 12 }, (_, i) => (totalIn[i] ?? 0) - (totalOut[i] ?? 0));
  const grandIn = totalIn.reduce((s, v) => s + v, 0);
  const grandOut = totalOut.reduce((s, v) => s + v, 0);
  return {
    year,
    inflows,
    outflows,
    totalIn,
    totalOut,
    result,
    grandIn,
    grandOut,
    grandResult: grandIn - grandOut,
  };
}

export function yearFrom(value: string, fallback: number): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 1900 && parsed <= 2999 ? parsed : fallback;
}
