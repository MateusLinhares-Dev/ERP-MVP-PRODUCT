export interface AdvanceEntry {
  cod?: string;
  valor?: number;
  valorOriginal?: number;
  valorCompensado?: number;
  valorDisponivel?: number;
  status?: string;
  ticket?: string;
  ticketOrigem?: string;
  obs?: string;
  origem?: string;
  adiantamentoOrigem?: string;
  data?: string;
  [field: string]: unknown;
}

export interface AdvanceUse {
  cod: string;
  valor: number;
  parcial?: string;
}

export interface ReversalPayment {
  data?: unknown;
  adt?: unknown;
  adtUsos?: unknown;
}

export interface LaterUse {
  ticket: string;
  date: string;
  split: string;
}

const cents = (value: unknown): number => Math.round((Number(value) || 0) * 100);
const money = (value: number): number => Math.round(value) / 100;
const text = (value: unknown): string => String(value ?? '').trim();
const PAID = 'Quitado';
const SPLIT = 'compensacao_cp';

function recordedUses(payment: ReversalPayment): AdvanceUse[] | null {
  if (!Array.isArray(payment.adtUsos)) return null;
  return payment.adtUsos
    .filter((use): use is Record<string, unknown> => Boolean(use) && typeof use === 'object')
    .map((use) => {
      const parsed: AdvanceUse = { cod: text(use.cod), valor: Number(use.valor) || 0 };
      if (text(use.parcial)) parsed.parcial = text(use.parcial);
      return parsed;
    });
}

function inferredUses(list: readonly AdvanceEntry[], payment: ReversalPayment, ticket: string): AdvanceUse[] {
  const date = text(payment.data);
  const mark = 'Compensado em CP ' + date;
  const uses: AdvanceUse[] = [];
  for (const row of list) {
    if (text(row.status) !== PAID || text(row.ticket) !== ticket) continue;
    if (row.origem === SPLIT) {
      if (text(row.data) === date && text(row.adiantamentoOrigem))
        uses.push({
          cod: text(row.adiantamentoOrigem),
          valor: Number(row.valor) || 0,
          parcial: text(row.cod),
        });
    } else if (text(row.obs).includes(mark)) uses.push({ cod: text(row.cod), valor: Number(row.valor) || 0 });
  }
  return uses;
}

function withoutMark(obs: unknown, date: string): string {
  const value = text(obs);
  const mark = 'Compensado em CP ' + date;
  const at = value.lastIndexOf(mark);
  if (at < 0) return value;
  const before = value.slice(0, at).replace(/\s*\|\s*$/, '');
  return (before + value.slice(at + mark.length)).trim();
}

function unlink(row: AdvanceEntry, ticket: string): void {
  if (text(row.ticket) === ticket) row.ticket = '';
  if (text(row.ticketOrigem) === ticket) delete row.ticketOrigem;
}

function usesOf(ledger: readonly AdvanceEntry[], payment: ReversalPayment, ticket: string): AdvanceUse[] {
  return recordedUses(payment) ?? inferredUses(ledger, payment, text(ticket));
}

export function finishedOrigins(
  ledger: readonly AdvanceEntry[],
  payment: ReversalPayment,
  ticket: string,
): AdvanceEntry[] {
  if (cents(payment.adt) <= 0) return [];
  const found: AdvanceEntry[] = [];
  for (const use of usesOf(ledger, payment, ticket)) {
    if (!use.parcial) continue;
    const origin = ledger.find((row) => text(row.cod) === use.cod);
    if (origin && text(origin.status) === PAID && cents(origin.valor) > 0 && !found.includes(origin))
      found.push(origin);
  }
  return found;
}

function usedLaterProblem(origin: AdvanceEntry): string {
  const date = text(origin.data);
  const which = 'O restante do adiantamento' + (date ? ' de ' + date : '');
  if (cents(origin.valorDevolvido) > 0)
    return (
      which +
      ' foi devolvido pelo fornecedor. Desfaça primeiro a devolução na ficha do fornecedor e depois tente de novo.'
    );
  const where = text(origin.ticket) ? ' na compra ' + text(origin.ticket) : '';
  return (
    which +
    ' foi usado depois' +
    where +
    ', e não deu para separar esse uso com segurança. Desfaça primeiro o uso' +
    where +
    ' e depois tente de novo.'
  );
}

function reopen(entries: AdvanceEntry[], origin: AdvanceEntry, later: LaterUse): void {
  entries.push({
    cod: later.split,
    data: later.date,
    valor: origin.valor,
    status: PAID,
    ticket: later.ticket,
    forma: origin.forma ?? '',
    bancoCod: origin.bancoCod ?? '',
    bancoNome: origin.bancoNome ?? '',
    empresa: origin.empresa ?? '',
    origem: SPLIT,
    adiantamentoOrigem: origin.cod,
    obs: 'Compensação parcial – CP ' + later.date,
  });
  origin.obs = withoutMark(origin.obs, later.date);
  if (text(origin.ticket) === later.ticket) origin.ticket = '';
  origin.status = 'Pendente';
  origin.valor = 0;
  if (origin.valorDisponivel != null) origin.valorDisponivel = 0;
}

export function restoreAdvances(
  ledger: readonly AdvanceEntry[],
  payment: ReversalPayment,
  ticket: string,
  later: ReadonlyMap<string, LaterUse> = new Map(),
): { entries: AdvanceEntry[] } | { problem: string } {
  const target = cents(payment.adt);
  if (target <= 0) return { entries: ledger.map((row) => ({ ...row })) };
  const ambiguous = {
    problem:
      'Não foi possível identificar com segurança quais adiantamentos este pagamento usou. Nada foi alterado; peça ajuda ao suporte.',
  };
  const uses = usesOf(ledger, payment, ticket);
  if (!uses.length || uses.reduce((sum, use) => sum + cents(use.valor), 0) !== target) return ambiguous;
  let entries = ledger.map((row) => ({ ...row }));
  const date = text(payment.data);
  for (const use of uses) {
    const amount = cents(use.valor);
    const origin = entries.find((row) => text(row.cod) === use.cod);
    if (!origin || amount <= 0) return ambiguous;
    if (use.parcial) {
      const split = entries.find((row) => text(row.cod) === use.parcial);
      if (!split || cents(split.valor) !== amount || text(split.status) !== PAID) return ambiguous;
      if (text(origin.status) !== 'Pendente') {
        const next = later.get(use.cod);
        if (!next || text(origin.status) !== PAID || cents(origin.valor) <= 0)
          return { problem: usedLaterProblem(origin) };
        reopen(entries, origin, next);
      }
      origin.valor = money(cents(origin.valor) + amount);
      if (origin.valorDisponivel != null)
        origin.valorDisponivel = money(cents(origin.valorDisponivel) + amount);
      entries = entries.filter((row) => row !== split);
    } else {
      if (text(origin.status) !== PAID || cents(origin.valor) !== amount) return ambiguous;
      origin.status = 'Pendente';
      if (origin.valorDisponivel != null) origin.valorDisponivel = money(amount);
      origin.obs = withoutMark(origin.obs, date);
    }
    origin.valorCompensado = money(Math.max(0, cents(origin.valorCompensado) - amount));
    unlink(origin, text(ticket));
  }
  return { entries };
}
