import { formatAmount } from '../../../shared/domain/money.js';

export type Raw = Record<string, unknown>;

export type EntryKind =
  | 'compra'
  | 'saldo_anterior'
  | 'saldo_devedor_pendente'
  | 'credito_fornecedor'
  | 'conta_antiga'
  | 'adiantamento'
  | 'devolucao_adt'
  | 'pagamento_cp'
  | 'cheque';

export type Tone = 'ok' | 'warn' | 'due' | 'info';
export type TitleTone = 'debt' | 'balance' | 'credit' | 'returned' | 'payment' | 'cheque';
export type RowTone = 'purchase' | 'cheque' | 'balance' | 'credit';

export interface LedgerInput {
  supplier: { cod: string; nome: string };
  debt: unknown;
  purchases: Raw[];
  advances: Raw[];
  cheques: Raw[];
  chequeRefs: string[];
  payables: Raw[];
  closingPurchases: Raw[];
  canPay: boolean;
  serverPurchases: boolean;
}

export interface RowActions {
  returned?: string;
  undoReturn?: string;
  edit?: { type: EntryKind; id: string };
  toPayables?: boolean;
  remove?: { type: EntryKind; id: string };
}

export interface LedgerRow {
  kind: EntryKind;
  date: string;
  badge: { label: string; tone: Tone };
  title: string;
  titleTone: TitleTone;
  detail: string;
  muted: boolean;
  amount: number;
  debit: boolean;
  balance: number;
  tone: RowTone;
  actions: RowActions;
}

export interface LedgerKpis {
  bought: number;
  otherDebts: boolean;
  paid: number;
  balance: number;
  count: number;
  until?: string;
}

export interface LedgerView {
  rows: LedgerRow[];
  kpis: LedgerKpis;
}

export interface ClosingUse {
  ticket: string;
  valor: number;
  data: unknown;
}

interface Entry {
  date: unknown;
  kind: EntryKind;
  raw: Raw;
  orig: Raw | null;
  parts: Raw[];
  amount: number | null;
  ref: string;
}

export const isRaw = (value: unknown): value is Raw =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const num = (value: unknown): number => Number(value || 0);
const str = (value: unknown): string => String(value);
export const r2 = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;
};
const money = (value: unknown): string => 'R$ ' + formatAmount(value);

export function brDate(value: unknown): string {
  const s = String(value ?? '').trim();
  if (!s) return '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(s);
  return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : s;
}

const shownDate = (value: unknown): string => brDate(value) || '-';

export function sortKey(value: unknown): string {
  if (!value) return '';
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.substring(0, 10);
  if (s.includes('/')) {
    const p = s.split('/');
    return (p[2] || '0000') + '-' + (p[1] || '01') + '-' + (p[0] || '01');
  }
  return s;
}

export const isDebit = (kind: EntryKind): boolean =>
  kind === 'compra' ||
  kind === 'saldo_anterior' ||
  kind === 'saldo_devedor_pendente' ||
  kind === 'conta_antiga';

export function closingAdvanceUses(list: unknown[]): Map<string, ClosingUse[]> {
  const uses = new Map<string, ClosingUse[]>();
  for (const ticket of list) {
    if (!isRaw(ticket)) continue;
    const receipt = isRaw(ticket.reciboFinanceiro) ? ticket.reciboFinanceiro : null;
    const source = receipt?.adiantamentos;
    const rows = Array.isArray(source) ? source : isRaw(source) ? Object.values(source) : [];
    for (const row of rows) {
      if (!isRaw(row)) continue;
      const amount = r2(row.valorAplicado);
      if (!row.cod || amount <= 0.005) continue;
      const key = str(row.cod);
      const known = uses.get(key) ?? [];
      known.push({
        ticket: String(ticket.ticket || ''),
        valor: amount,
        data: ticket.dataCompra || ticket.data || '',
      });
      uses.set(key, known);
    }
  }
  return uses;
}

export function advanceClosingSplit(
  advance: Raw,
  parts: Raw[],
  uses: ClosingUse[],
): { slices: Raw[]; rest: number } {
  const own = r2(advance.valor);
  const original = r2(advance.valorOriginal);
  if (!uses.length || original <= 0) return { slices: [], rest: own };
  const partsTotal = parts.reduce((sum, part) => sum + num(part.valor), 0);
  const usedTotal = uses.reduce((sum, use) => sum + use.valor, 0);
  let rest = r2(original - partsTotal - usedTotal);
  if (rest < -0.005) return { slices: [], rest: own };
  const slices = uses.slice();
  if (rest <= 0.005 && String(advance.status || '') !== 'Pendente') {
    let index = slices.length - 1;
    slices.forEach((use, i) => {
      if (use.ticket === String(advance.ticket || '')) index = i;
    });
    rest = r2(Math.max(0, rest) + (slices[index]?.valor ?? 0));
    slices.splice(index, 1);
  }
  return {
    slices: slices.map((use) => ({
      cod: advance.cod,
      data: use.data,
      valor: use.valor,
      ticket: use.ticket,
      status: 'Quitado',
      forma: advance.forma || '',
      bancoNome: advance.bancoNome || '',
      fechamento: true,
    })),
    rest: Math.max(0, rest),
  };
}

const entryAmount = (entry: Entry): number => (entry.amount != null ? entry.amount : num(entry.raw.valor));

function entriesOf(input: LedgerInput): Entry[] {
  const cod = input.supplier.cod;
  const entries: Entry[] = [];
  const push = (date: unknown, kind: EntryKind, raw: Raw, extra: Partial<Entry> = {}) =>
    entries.push({ date, kind, raw, orig: null, parts: [], amount: null, ref: '', ...extra });

  const debt = input.debt;
  if (debt) {
    const object = typeof debt === 'object';
    const record = isRaw(debt) ? debt : {};
    const value = object ? record.valor || 0 : Number(debt || 0);
    const date = object ? record.data || '' : '';
    const ticket = object ? String(record.ticket || '') : '';
    if (Number(value) > 0)
      push(date, ticket ? 'credito_fornecedor' : 'saldo_devedor_pendente', {
        valor: value,
        data: date,
        ticket,
      });
  }

  for (const ticket of input.purchases) {
    push(ticket.data, 'compra', ticket);
    if (num(ticket.saldoAnterior) > 0)
      push(ticket.data, 'saldo_anterior', { valor: ticket.saldoAnterior, ticket: ticket.ticket });
  }

  const advances = input.advances.filter((a) => a.forma !== 'Crédito' && a.forma !== 'Credito');
  const partOf = (a: Raw): Raw | null =>
    (a.origem === 'compensacao_cp' || a.origem === 'devolucao') && a.adiantamentoOrigem
      ? (advances.find((x) => x !== a && x.cod === a.adiantamentoOrigem) ?? null)
      : null;
  const uses = closingAdvanceUses(input.closingPurchases);
  for (const advance of advances) {
    if (partOf(advance)) continue;
    let parts = advances.filter((x) => partOf(x) === advance);
    const split = advanceClosingSplit(advance, parts, uses.get(str(advance.cod)) ?? []);
    parts = parts.concat(split.slices);
    for (const part of parts)
      push(advance.data || part.data, 'adiantamento', part, {
        orig: advance,
        amount: part.fechamento ? num(part.valor) : null,
      });
    push(advance.data, 'adiantamento', advance, { parts, amount: split.rest });
    for (const item of parts.concat([advance])) {
      if (Number(item.valorDevolvido) > 0)
        push(item.dataDevolucao || item.data, 'devolucao_adt', {
          valor: -Number(item.valorDevolvido),
          cod: item.cod,
          adv: item,
          origemCod: advance.cod,
        });
    }
  }

  input.cheques.forEach((cheque, index) =>
    push(cheque.data, 'cheque', cheque, { ref: input.chequeRefs[index] ?? '' }),
  );

  const oldPurchase = (c: Raw) => c.origem === 'compra_antiga' && c.fornCod === cod;
  for (const c of input.payables) {
    if (c.ticket || !oldPurchase(c)) continue;
    const payments = Array.isArray(c.pagamentos) ? (c.pagamentos as unknown[]) : [];
    const paid = payments.reduce<number>(
      (sum, p) => sum + num(isRaw(p) ? p.valor : 0) + num(isRaw(p) ? p.adt : 0),
      0,
    );
    const original = c.status === 'Pago' ? paid || num(c.valor) : num(c.valor) + paid;
    push(c.lancto || c.venc || '', 'conta_antiga', {
      valor: r2(original),
      desc: c.desc || '',
      id: c.id,
      status: c.status || 'Pendente',
      venc: c.venc || '',
    });
  }

  for (const c of input.payables) {
    if (!Array.isArray(c.pagamentos) || !c.pagamentos.length) continue;
    if (!c.ticket && !oldPurchase(c)) continue;
    (c.pagamentos as unknown[]).forEach((item, index) => {
      const p = isRaw(item) ? item : null;
      const cash = num(p?.valor);
      if (cash <= 0) return;
      const barter = p?.permuta === true;
      push(p?.data || c.dataPgto || c.venc || c.lancto || '', 'pagamento_cp', {
        valor: cash,
        adt: num(p?.adt),
        ticket: c.ticket,
        bancoNome: barter ? '' : p?.banco || c.bancoNome || '',
        permuta: barter,
        obs: p?.obs || '',
        cpId: c.id,
        pIdx: index,
        movBancoId: p?.movBancoId || '',
      });
    });
  }

  return entries.sort((a, b) => sortKey(a.date).localeCompare(sortKey(b.date)));
}

function joined(parts: string[]): string {
  return parts.filter(Boolean).join(' | ');
}

function actionsOf(entry: Entry, input: LedgerInput): RowActions {
  const { kind, raw } = entry;
  let key = '';
  if (kind === 'compra') key = String(raw.ticket || '');
  else if (kind === 'adiantamento') key = String(raw.cod || '');
  else if (kind === 'cheque') key = entry.ref;
  else if (kind === 'saldo_devedor_pendente' || kind === 'credito_fornecedor') key = '__saldo__';
  else if (kind === 'pagamento_cp') key = String(raw.cpId || '') + '§' + str(raw.pIdx);
  const editable = kind === 'adiantamento' || kind === 'cheque' || kind === 'compra';
  let edit = editable && Boolean(key);
  let toPayables = !(editable && key) && kind === 'saldo_devedor_pendente';
  const locked =
    kind === 'devolucao_adt' ||
    (kind === 'adiantamento' &&
      (Number(raw.valorDevolvido) > 0 || raw.origem === 'devolucao' || Boolean(raw.fechamento))) ||
    (kind === 'adiantamento' &&
      input.advances.some(
        (x) => x.origem === 'devolucao' && String(x.adiantamentoOrigem || '') === String(raw.cod || ''),
      )) ||
    (kind === 'compra' && input.serverPurchases) ||
    (kind === 'pagamento_cp' && !input.canPay);
  if (locked) {
    edit = false;
    toPayables = false;
    key = '';
  }
  const actions: RowActions = {};
  if (
    kind === 'adiantamento' &&
    !entry.orig &&
    String(raw.status || '') === 'Pendente' &&
    num(raw.valor) > 0.005 &&
    raw.forma !== 'Crédito'
  )
    actions.returned = String(raw.cod || '');
  else if (kind === 'devolucao_adt') actions.undoReturn = String(raw.cod || '');
  if (edit) actions.edit = { type: kind, id: key };
  if (toPayables) actions.toPayables = true;
  if (key) actions.remove = { type: kind, id: key };
  return actions;
}

function describe(
  entry: Entry,
  supplierName: string,
): Omit<LedgerRow, 'balance' | 'date' | 'actions' | 'tone' | 'debit'> {
  const { kind, raw } = entry;
  const base = { kind, muted: true };
  switch (kind) {
    case 'compra': {
      const paid = raw.status === 'Pago' || raw.status === 'Quitado' || num(raw.saldoPagar) <= 0;
      return {
        ...base,
        badge: paid
          ? { label: 'Pago', tone: 'ok' }
          : raw.status === 'Parcial'
            ? { label: 'Parcial', tone: 'warn' }
            : { label: 'Pendente', tone: 'due' },
        title: 'Ticket ' + str(raw.ticket),
        titleTone: 'debt',
        detail: str(raw.fornecedor || supplierName || ''),
        muted: false,
        amount: num(raw.totalGeral),
      };
    }
    case 'saldo_anterior':
      return {
        ...base,
        badge: { label: 'Saldo Ant.', tone: 'warn' },
        title: '⏩ Saldo devedor incorporado' + (raw.ticket ? ' – Ticket ' + str(raw.ticket) : ''),
        titleTone: 'balance',
        detail: 'Saldo devedor do período anterior incorporado nesta compra',
        amount: num(raw.valor),
      };
    case 'saldo_devedor_pendente':
      return {
        ...base,
        badge: { label: 'Pendente', tone: 'due' },
        title: 'Saldo devedor registrado (sem compra de origem)',
        titleTone: 'debt',
        detail:
          'Você deve este valor ao fornecedor. Leve para Contas a Pagar para pagar pelo caminho normal.',
        amount: num(raw.valor),
      };
    case 'credito_fornecedor':
      return {
        ...base,
        badge: { label: 'Crédito', tone: 'ok' },
        title: 'Crédito do fornecedor – sobra de adiantamento da compra ' + str(raw.ticket || ''),
        titleTone: 'credit',
        detail: 'O fornecedor deve este valor. Ele é oferecido para abater na próxima compra.',
        amount: num(raw.valor),
      };
    case 'conta_antiga': {
      const status = raw.status || 'Pendente';
      return {
        ...base,
        badge:
          status === 'Pago'
            ? { label: 'Pago', tone: 'ok' }
            : status === 'Parcial'
              ? { label: 'Parcial', tone: 'warn' }
              : { label: 'Pendente', tone: 'due' },
        title: 'Conta a pagar – ' + str(raw.desc || ''),
        titleTone: 'debt',
        detail: 'Vencimento ' + str(raw.venc || '—') + '. Pagamento e histórico em Contas a Pagar.',
        amount: num(raw.valor),
      };
    }
    case 'adiantamento': {
      const amount = entryAmount(entry);
      const applied = raw.status === 'Pago' || raw.status === 'Quitado';
      let title =
        'Adiantamento' +
        (raw.cod ? ' (' + str(raw.cod) + ')' : '') +
        (applied ? '' : ' — ainda sem compra vinculada');
      let detail = joined([
        raw.forma ? 'Forma: ' + str(raw.forma) : '',
        raw.ticket ? 'Ticket: ' + str(raw.ticket) : '',
        str(raw.obs || ''),
      ]);
      const orig = entry.orig;
      if (orig) {
        title =
          'Parte do adiantamento ' +
          str(orig.cod || '') +
          (orig.data ? ' de ' + shownDate(orig.data) : '') +
          (raw.origem === 'devolucao'
            ? ', devolvida pelo fornecedor'
            : raw.ticket
              ? ', usada no Ticket ' + str(raw.ticket)
              : '');
        detail = joined([
          raw.forma ? 'Forma: ' + str(raw.forma) : '',
          raw.data
            ? (raw.fechamento ? 'Usada no fechamento da compra em ' : 'Compensado em ') + shownDate(raw.data)
            : '',
        ]);
      } else if (entry.parts.length) {
        const partsTotal = entry.parts.reduce((sum, x) => sum + num(x.valor), 0);
        const total = num(raw.valorOriginal) || amount + partsTotal;
        const pieces = entry.parts.map(
          (x) =>
            money(x.valor) +
            (x.origem === 'devolucao' ? ' devolvido' : x.ticket ? ' no Ticket ' + str(x.ticket) : ''),
        );
        if (amount > 0.005)
          pieces.push(
            money(amount) +
              (Number(raw.valorDevolvido) > 0
                ? ' devolvido'
                : applied
                  ? raw.ticket
                    ? ' no Ticket ' + str(raw.ticket)
                    : ' usado'
                  : ' ainda livre'),
          );
        detail = joined([
          raw.forma ? 'Forma: ' + str(raw.forma) : '',
          'Valor total ' + money(total) + ': ' + pieces.join(', '),
        ]);
      }
      return {
        ...base,
        badge: applied ? { label: 'Pago', tone: 'ok' } : { label: 'Pendente', tone: 'warn' },
        title,
        titleTone: 'credit',
        detail,
        muted: false,
        amount,
      };
    }
    case 'devolucao_adt': {
      const advance = isRaw(raw.adv) ? raw.adv : {};
      const amount = Math.abs(num(raw.valor));
      return {
        ...base,
        badge: { label: 'Recebido', tone: 'info' },
        title: 'Devolução do adiantamento ' + str(raw.origemCod || advance.cod || ''),
        titleTone: 'returned',
        detail:
          'O fornecedor devolveu ' +
          money(amount) +
          ' em ' +
          shownDate(advance.dataDevolucao) +
          ' | ' +
          str(advance.bancoDevolucaoNome || 'Dinheiro'),
        muted: false,
        amount,
      };
    }
    case 'pagamento_cp':
      return {
        ...base,
        badge: { label: 'Pago', tone: 'ok' },
        title:
          (raw.permuta ? 'Pagamento em permuta' : 'Pagamento') +
          (raw.ticket ? ' – Ticket ' + str(raw.ticket) : ''),
        titleTone: 'payment',
        detail: joined([
          raw.permuta ? 'Permuta: troca por mercadoria, sem dinheiro' : '',
          raw.bancoNome ? 'Banco: ' + str(raw.bancoNome) : '',
          raw.ticket ? 'Ticket: ' + str(raw.ticket) : '',
          str(raw.obs || ''),
        ]),
        muted: false,
        amount: num(raw.valor),
      };
    case 'cheque':
      return {
        ...base,
        badge:
          raw.status === 'Compensado' || raw.status === 'Pago'
            ? { label: 'Compensado', tone: 'ok' }
            : { label: 'Pendente', tone: 'warn' },
        title: 'Cheque' + (raw.cod ? ' (' + str(raw.cod) + ')' : ''),
        titleTone: 'cheque',
        detail: joined([
          raw.ticket ? 'Ticket: ' + str(raw.ticket) : '',
          raw.banco ? 'Banco: ' + str(raw.banco) : '',
          str(raw.obs || ''),
        ]),
        muted: false,
        amount: num(raw.valor),
      };
  }
}

const rowTone = (kind: EntryKind): RowTone =>
  kind === 'compra' || kind === 'conta_antiga'
    ? 'purchase'
    : kind === 'cheque'
      ? 'cheque'
      : kind === 'saldo_anterior' || kind === 'saldo_devedor_pendente'
        ? 'balance'
        : 'credit';

const raisesBalance = (kind: EntryKind): boolean =>
  kind === 'compra' ||
  kind === 'saldo_anterior' ||
  kind === 'saldo_devedor_pendente' ||
  kind === 'conta_antiga' ||
  kind === 'devolucao_adt';

export function supplierLedger(input: LedgerInput, from = '', to = ''): LedgerView {
  const all = entriesOf(input);
  const inPeriod = (entry: Entry): boolean => {
    if (entry.kind === 'saldo_anterior') return true;
    const iso = sortKey(entry.date);
    if (!iso) return true;
    return !(from && iso < from) && !(to && iso > to);
  };
  const entries = from || to ? all.filter(inPeriod) : all;
  const earlier = from ? all.filter((entry) => !inPeriod(entry) && sortKey(entry.date) < from) : [];
  const opening =
    Math.round(
      earlier.reduce((sum, entry) => {
        const amount = describe(entry, input.supplier.nome).amount;
        return sum + (raisesBalance(entry.kind) ? amount : -amount);
      }, 0) * 100,
    ) / 100;
  let balance = opening;
  const openingRow: LedgerRow[] = earlier.length
    ? [
        {
          kind: 'saldo_anterior',
          date: shownDate(from),
          badge: { label: 'Anterior', tone: 'info' },
          title: 'Saldo anterior a ' + brDate(from),
          titleTone: 'balance',
          detail: 'Tudo o que aconteceu antes do período escolhido',
          muted: true,
          amount: Math.abs(opening),
          debit: opening >= 0,
          balance: opening,
          tone: 'balance',
          actions: {},
        },
      ]
    : [];
  const rows = entries.map((entry): LedgerRow => {
    const described = describe(entry, input.supplier.nome);
    balance += raisesBalance(entry.kind) ? described.amount : -described.amount;
    balance = Math.round(balance * 100) / 100;
    return {
      ...described,
      date: shownDate(entry.date),
      debit: raisesBalance(entry.kind),
      balance,
      tone: rowTone(entry.kind),
      actions: actionsOf(entry, input),
    };
  });
  const bought = entries.reduce(
    (sum, entry) =>
      entry.kind === 'compra'
        ? sum + num(entry.raw.totalGeral)
        : isDebit(entry.kind)
          ? sum + num(entry.raw.valor)
          : sum,
    0,
  );
  const paid = entries
    .filter((entry) => !isDebit(entry.kind))
    .reduce((sum, entry) => sum + entryAmount(entry), 0);
  return {
    rows: [...openingRow, ...rows],
    kpis: {
      bought,
      otherDebts: entries.some((entry) => entry.kind !== 'compra' && isDebit(entry.kind)),
      paid,
      balance: Math.round((opening + bought - paid) * 100) / 100,
      count: entries.length,
      ...(to ? { until: brDate(to) } : {}),
    },
  };
}
