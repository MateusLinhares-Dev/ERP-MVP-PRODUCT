export type Raw = Record<string, unknown>;

export interface CompanyInfo {
  name: string;
  legal: string;
  info: Raw;
}

export interface PrintContext {
  tickets: Record<string, Raw>;
  payables: Raw[];
  advances: Record<string, unknown>;
  cheques: Record<string, unknown>;
  suppliers: Raw[];
  company: CompanyInfo;
  logoSrc: string;
  issued: string;
}

interface AdvanceRow {
  kind: string;
  ref: string;
  date: string;
  method: string;
  amount: number;
  original: number | null;
  cents?: number;
  originalCents?: number;
  pendingCents?: number | null;
  usedBeforeCents?: number | null;
  available?: number;
  later?: boolean;
  usedOn?: string;
  usedElsewhere?: boolean;
  otherUseCents?: number;
  otherUseTickets?: string[];
}

interface Candidate {
  kind: string;
  ref: string;
  date: string;
  method: string;
  cents: number;
  originalCents: number;
  pendingCents: number | null;
}

interface PaymentLine {
  date: string;
  amount: number;
  description: string;
  details: string;
}

export interface PaymentSnapshot {
  priorDebt: number;
  amountDue: number;
  advance: number;
  balance: number;
  settled: number;
  barter: number;
  sincePurchase: number;
  payments: PaymentLine[];
}

const BARTER_NOTE = 'Parcela em permuta, quitada no lançamento da compra';

export const isRaw = (value: unknown): value is Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const rec = (value: unknown): Raw => (value !== null && typeof value === 'object' ? (value as Raw) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const num = (value: unknown): number => Number(value || 0);
const str = (value: unknown): string => String(value || '');
const text = (value: unknown): string => String(value || '').trim();

export function esc(value: unknown): string {
  return String(value == null ? '' : value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );
}

export function money(value: unknown): string {
  return num(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function qty(value: unknown): string {
  return num(value).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 3 });
}

export function isoDay(value: unknown): string {
  const raw = text(value);
  let match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(raw);
  return match ? `${match[3]}-${String(match[2]).padStart(2, '0')}-${String(match[1]).padStart(2, '0')}` : '';
}

function toCents(value: unknown): number {
  const amount = num(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
}

export function dateBR(value: unknown): string {
  const raw = text(value);
  if (!raw) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw.split('-').reverse().join('/');
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(raw);
  return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : raw;
}

function daysBetween(a: unknown, b: unknown): number {
  const da = new Date(String(a || '') + 'T12:00:00');
  const db = new Date(String(b || '') + 'T12:00:00');
  if (Number.isNaN(+da) || Number.isNaN(+db)) return 0;
  return Math.max(0, Math.round((+db - +da) / 86400000));
}

const rowsOf = (value: unknown): Raw[] =>
  (Array.isArray(value) ? value : isRaw(value) ? Object.values(value) : []).filter(isRaw);

function ticketsOf(ctx: PrintContext): [string, Raw][] {
  return Object.entries(ctx.tickets).filter((entry): entry is [string, Raw] => isRaw(entry[1]));
}

function supplierInfo(ticket: Raw, ctx: PrintContext): Raw {
  const code = str(ticket.fornecedorCod);
  const name = text(ticket.fornecedor || ticket.fornecedorNome);
  return (
    ctx.suppliers.find((supplier) => (code && str(supplier.cod) === code) || text(supplier.nome) === name) ??
    {}
  );
}

function printPaymentForm(row: AdvanceRow): string {
  if (row.kind === 'Cheque') return row.ref ? 'Cheque nº ' + row.ref : 'Cheque';
  return text(row.method) || '—';
}

function installmentAccount(ticketNo: string, index: number, count: number, ctx: PrintContext): Raw | null {
  const id = count > 1 ? `CPPO_${ticketNo}-${index + 1}` : `CPPO_${ticketNo}`;
  return ctx.payables.find((cp) => str(cp.id) === id) ?? null;
}

function installmentStatus(ticketNo: string, index: number, count: number, ctx: PrintContext): string {
  const account = installmentAccount(ticketNo, index, count, ctx);
  if (!account) return '';
  if (str(account.status).toLowerCase() === 'pago') return 'Paga';
  const settled = toCents(account.valorPago) + toCents(account.adtCompensado);
  if (settled <= 0) return '';
  return `Abatido R$ ${money(settled / 100)} · resta R$ ${money(toCents(account.valor) / 100)}`;
}

function appliedAdvances(key: string, ticket: Raw, advance: number, ctx: PrintContext): AdvanceRow[] {
  const ticketNo = text(ticket.ticket || key);
  const supplierCode = text(ticket.fornecedorCod || ticket.fornCod);
  const appliedLimit = Math.max(0, Math.round(num(advance) * 100));
  const candidates: Candidate[] = [];
  const unique = new Set<string>();
  const take = (
    kind: string,
    ref: unknown,
    date: unknown,
    method: string,
    amount: unknown,
    identity: string,
    original?: unknown,
    pending?: unknown,
  ): void => {
    const cents = Math.round(num(amount) * 100);
    if (!Number.isSafeInteger(cents) || cents <= 0) return;
    const id = identity || `${kind}:${str(ref)}:${str(date)}`;
    if (unique.has(id)) return;
    unique.add(id);
    const originalCents = Math.round(num(original) * 100);
    const pendingCents = pending == null || pending === '' ? null : Math.round(Number(pending) * 100);
    candidates.push({
      kind,
      ref: str(ref),
      date: str(date),
      method: str(method),
      cents,
      originalCents: Number.isSafeInteger(originalCents) && originalCents >= cents ? originalCents : cents,
      pendingCents:
        pendingCents !== null && Number.isSafeInteger(pendingCents) && pendingCents >= 0
          ? pendingCents
          : null,
    });
  };
  const snap = ticket.reciboFinanceiro;
  if (snap && typeof snap === 'object') {
    const receipt = rec(snap);
    for (const entry of list(receipt.adiantamentos)) {
      if (!entry) continue;
      const a = rec(entry);
      take(
        'Adiantamento',
        a.cod,
        a.data,
        str(a.forma),
        a.valorAplicado,
        a.cod ? 'ADT:' + String(a.cod) : 'SNAP-ADT:' + candidates.length,
        a.valorOriginal,
        a.valorPendente,
      );
    }
    for (const entry of list(receipt.cheques)) {
      if (!entry) continue;
      const c = rec(entry);
      take(
        'Cheque',
        c.num || c.numero || '',
        c.bomPara,
        '',
        c.valorAplicado,
        c.id ? 'CHQ:' + String(c.id) : 'SNAP-CHQ:' + candidates.length,
        c.valorOriginal,
        c.valorPendente == null ? 0 : c.valorPendente,
      );
    }
  }
  const advances = supplierCode ? ctx.advances[supplierCode] : undefined;
  if (Array.isArray(advances)) {
    for (const entry of advances) {
      if (!entry) continue;
      const a = rec(entry);
      if (text(a.ticket) !== ticketNo || text(a.status).toLowerCase() !== 'quitado') continue;
      take(
        'Adiantamento',
        a.cod,
        a.data,
        str(a.forma),
        a.valor,
        a.cod ? 'ADT:' + String(a.cod) : 'LIVE-ADT:' + candidates.length,
        a.valorOriginal ?? a.valor,
      );
    }
  }
  const cheques = supplierCode ? ctx.cheques[supplierCode] : undefined;
  if (Array.isArray(cheques)) {
    for (const entry of cheques) {
      if (!entry) continue;
      const c = rec(entry);
      if (![c._aplicadoTicket, c.vinculo, c.ticket].some((value) => text(value) === ticketNo)) continue;
      take(
        'Cheque',
        c.num || c.numero || '',
        c.bomPara || c.data,
        '',
        c.valor,
        c.id ? 'CHQ:' + String(c.id) : 'LIVE-CHQ:' + candidates.length,
      );
    }
  }
  let remaining = appliedLimit;
  const rows: AdvanceRow[] = [];
  for (const c of candidates) {
    if (remaining <= 0) break;
    const used = Math.min(remaining, c.cents);
    if (used > 0)
      rows.push({
        ...c,
        amount: used / 100,
        original: c.originalCents / 100,
        usedBeforeCents:
          c.pendingCents == null || used !== c.cents
            ? null
            : Math.max(0, c.originalCents - c.cents - c.pendingCents),
      });
    remaining -= used;
  }
  if (remaining > 0)
    rows.push({
      kind: 'Outros abatimentos aplicados',
      ref: '',
      date: '',
      method: '',
      amount: remaining / 100,
      original: null,
    });
  return rows;
}

function advanceUsesDetailed(payment: Raw | null): payment is Raw & { adtUsos: unknown[] } {
  if (!payment || !Array.isArray(payment.adtUsos) || !payment.adtUsos.length) return false;
  const used = payment.adtUsos.reduce<number>((sum, use) => sum + Math.round(num(rec(use).valor) * 100), 0);
  return used > 0 && Math.abs(used - Math.round(num(payment.adt) * 100)) <= 1;
}

function purchaseDay(ticket: Raw): string {
  return isoDay(ticket.dataCompra || rec(ticket.pedidoCompra).dataCompra || ticket.data);
}

interface AdvanceUseElsewhere {
  ticket: string;
  day: string;
  cents: number;
}

function advanceUsesElsewhere(
  code: string,
  ticketNo: string,
  day: string,
  ctx: PrintContext,
): AdvanceUseElsewhere[] {
  if (!code) return [];
  const uses: AdvanceUseElsewhere[] = [];
  const dayOf = new Map<string, string>();
  for (const [key, ticket] of ticketsOf(ctx)) {
    const no = text(ticket.ticket || key);
    const tDay = purchaseDay(ticket);
    dayOf.set(no, tDay);
    if (no === ticketNo) continue;
    if (day && tDay && tDay > day) continue;
    for (const entry of list(rec(ticket.reciboFinanceiro).adiantamentos)) {
      const a = rec(entry);
      const cents = Math.round(num(a.valorAplicado) * 100);
      if (entry && str(a.cod) === code && cents > 0) uses.push({ ticket: no, day: tDay, cents });
    }
  }
  for (const cp of ctx.payables) {
    const no = text(cp.ticket);
    if (no === ticketNo) continue;
    for (const entry of list(cp.pagamentos)) {
      const p = rec(entry);
      if (!entry || !Array.isArray(p.adtUsos)) continue;
      const pDay = isoDay(p.data);
      if (day && pDay && pDay > day) continue;
      for (const use of p.adtUsos) {
        const cents = Math.round(num(rec(use).valor) * 100);
        if (use && str(rec(use).cod) === code && cents > 0)
          uses.push({ ticket: no, day: dayOf.get(no) ?? '', cents });
      }
    }
  }
  return uses;
}

function leftoverOf(use: AdvanceUseElsewhere, advanceDay: string): boolean {
  return !advanceDay || !use.day || use.day >= advanceDay;
}

function laterAdvanceRows(key: string, ticket: Raw, ctx: PrintContext): AdvanceRow[] {
  const ticketNo = text(ticket.ticket || key);
  const supplier = text(ticket.fornecedorCod || ticket.fornCod);
  const known = ctx.advances[supplier];
  const ledger = Array.isArray(known) ? known.filter(isRaw) : [];
  const linked = ctx.payables.filter((cp) => text(cp.ticket) === ticketNo);
  const rows: AdvanceRow[] = [];
  for (const cp of linked) {
    for (const entry of list(cp.pagamentos)) {
      const payment = isRaw(entry) ? entry : null;
      if (!advanceUsesDetailed(payment)) continue;
      for (const raw of payment.adtUsos) {
        const use = rec(raw);
        const cents = Math.round(num(raw && use.valor) * 100);
        if (!(cents > 0)) continue;
        const code = str(use.cod);
        const record = ledger.find((a) => str(a.cod) === code && a.origem !== 'compensacao_cp') ?? {};
        const original = Math.max(
          num(record.valorOriginal) || num(record.valor) + num(record.valorCompensado),
          cents / 100,
        );
        const uses = advanceUsesElsewhere(code, ticketNo, isoDay(payment.data), ctx);
        const elsewhereCents = uses.reduce((sum, use) => sum + use.cents, 0);
        const before = Math.round(original * 100 - elsewhereCents) / 100;
        const advanceDay = isoDay(record.data);
        const leftover = uses.some((use) => leftoverOf(use, advanceDay));
        rows.push({
          kind: 'Adiantamento',
          ref: code,
          date: str(record.data),
          method: str(record.forma),
          amount: cents / 100,
          original,
          available: Math.max(cents / 100, before),
          later: true,
          usedOn: str(payment.data),
          usedElsewhere: leftover,
          ...(leftover || !elsewhereCents
            ? {}
            : {
                otherUseCents: elsewhereCents,
                otherUseTickets: [...new Set(uses.map((use) => use.ticket).filter(Boolean))].sort((a, b) =>
                  a.localeCompare(b, 'pt-BR', { numeric: true }),
                ),
              }),
        });
      }
    }
  }
  return rows;
}

function carriedCutoff(key: string, ticket: Raw, ctx: PrintContext): string {
  const supplier = text(ticket.fornecedorCod || ticket.fornCod);
  const number = text(ticket.ticket || key);
  const day = purchaseDay(ticket);
  if (!supplier || !day) return '';
  let cut = '';
  const consider = (value: unknown): void => {
    const d = isoDay(value);
    if (d && d <= day && d > cut) cut = d;
  };
  for (const [k, t] of ticketsOf(ctx)) {
    const no = text(t.ticket || k);
    if (k === key || no === number || str(t.tipo).toLowerCase() === 'venda') continue;
    if (text(t.fornecedorCod || t.fornCod) !== supplier) continue;
    const tDay = purchaseDay(t);
    if (!tDay || tDay > day || (tDay === day && no.localeCompare(number, 'pt-BR', { numeric: true }) >= 0))
      continue;
    const snap = rec(t.reciboFinanceiro);
    const usedAtClose =
      num(t.adiantamento) > 0.005 ||
      [...list(snap.adiantamentos), ...list(snap.cheques)].some(
        (entry) => Boolean(entry) && num(rec(entry).valorAplicado) > 0.005,
      );
    if (usedAtClose) consider(tDay);
    const accounts = ctx.payables.filter((cp) => text(cp.ticket) === no);
    const paidDays = accounts.flatMap((cp) => list(cp.pagamentos).map((entry) => isoDay(rec(entry).data)));
    const allPaid = accounts.length > 0 && accounts.every((cp) => /^(pago|quitad)/i.test(str(cp.status)));
    for (const cp of accounts) {
      for (const entry of list(cp.pagamentos)) {
        const p = rec(entry);
        const pDay = isoDay(p.data);
        if (!entry || num(p.adt) <= 0.005) continue;
        if (allPaid && !paidDays.some((other) => other > pDay)) consider(p.data);
      }
    }
  }
  return cut;
}

export function paymentSnapshot(key: string, ticket: Raw, total: number, ctx: PrintContext): PaymentSnapshot {
  const safe = (value: unknown): number => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(0, n) : 0;
  };
  const ticketNo = text(ticket.ticket || key);
  const priorDebt = safe(ticket.saldoAnterior);
  const amountDue = safe(total) + priorDebt;
  const advance = Math.min(amountDue, safe(ticket.adiantamento));
  const recordedBalance =
    ticket.saldoPagar != null ? safe(ticket.saldoPagar) : Math.max(0, amountDue - advance);
  const linked = ctx.payables.filter((cp) => text(cp.ticket) === ticketNo);
  const payments: PaymentLine[] = [];
  let barter = 0;
  for (const account of linked) {
    if (!Array.isArray(account.pagamentos)) continue;
    for (const entry of account.pagamentos) {
      if (!entry) continue;
      const payment = rec(entry);
      const cash = safe(payment.valor);
      const applied = safe(payment.adt);
      if (cash + applied <= 0) continue;
      if (payment.permuta === true && cash > 0) {
        barter += cash;
        payments.push({
          date: str(payment.data),
          amount: cash,
          description: 'Permuta: abatido com mercadoria',
          details: text(payment.obs) === BARTER_NOTE ? '' : text(payment.obs),
        });
        if (applied > 0)
          payments.push({
            date: str(payment.data),
            amount: applied,
            description: 'Compensação de adiantamento',
            details: '',
          });
        continue;
      }
      const method = text(payment.formaPagamento || payment.forma || payment.metodoPagamento);
      if (advanceUsesDetailed(payment)) {
        if (cash > 0)
          payments.push({ date: str(payment.data), amount: cash, description: 'Pagamento', details: method });
        continue;
      }
      payments.push({
        date: str(payment.data),
        amount: cash + applied,
        description:
          applied > 0 && cash > 0
            ? 'Pagamento e adiantamento'
            : applied > 0
              ? 'Compensação de adiantamento'
              : 'Pagamento',
        details: method,
      });
    }
  }
  const hasPayableChanges = linked.some(
    (cp) =>
      str(cp.status).toLowerCase() === 'pago' ||
      (Array.isArray(cp.pagamentos) && cp.pagamentos.length > 0) ||
      safe(cp.valorPago) > 0 ||
      safe(cp.adtCompensado) > 0,
  );
  const outstanding = hasPayableChanges
    ? linked
        .filter((cp) => str(cp.status).toLowerCase() !== 'pago')
        .reduce((sum, cp) => sum + safe(cp.valor), 0)
    : recordedBalance;
  const balance = Math.max(0, Math.min(amountDue, outstanding));
  const settled = Math.max(0, Math.min(amountDue, amountDue - balance));
  barter = Math.round(barter * 100) / 100;
  return {
    priorDebt,
    amountDue,
    advance,
    balance,
    settled,
    barter,
    sincePurchase: Math.max(0, settled - advance),
    payments,
  };
}

export function supplierUnappliedAdvance(ticket: Raw, ctx: PrintContext): number {
  const code = text(ticket.fornecedorCod || ticket.fornCod);
  const ledger = rowsOf(ctx.advances[code]).filter(
    (a) => String(a.status || 'Pendente').toLowerCase() === 'pendente',
  );
  const amount = ledger.reduce((sum, a) => {
    const current = Math.max(0, num(a.valor));
    const original = Math.max(current, num(a.valorOriginal));
    const applied = Math.max(0, num(a.valorCompensado));
    return sum + Math.min(current, Math.max(0, original - applied));
  }, 0);
  return Math.round(amount * 100) / 100;
}

function oncePerAdvance(rows: AdvanceRow[], pick: (row: AdvanceRow) => number): number {
  const perAdvance = new Map<string, number>();
  let cents = 0;
  for (const row of rows) {
    const value = Math.round(num(pick(row)) * 100);
    const code = row.kind === 'Adiantamento' ? text(row.ref) : '';
    if (!code) {
      cents += value;
      continue;
    }
    perAdvance.set(code, Math.max(perAdvance.get(code) ?? 0, value));
  }
  perAdvance.forEach((value) => {
    cents += value;
  });
  return cents / 100;
}

export function purchaseOrderPrintHtml(key: string, ticket: Raw, ctx: PrintContext): string {
  const info = ctx.company.info;
  const supplier = supplierInfo(ticket, ctx);
  const po = rec(ticket.pedidoCompra);
  const orderNo = str(ticket.ticket || key || ticket.numeroPedido || po.numero);
  const purchaseDate = ticket.dataCompra || po.dataCompra || ticket.data || '';
  const expectedDate = ticket.dataPrevista || po.dataPrevista || '';
  const dueDate = ticket.vencimentoSaldo || po.vencimentoSaldo || purchaseDate;
  const items = list(ticket.itens).map(rec);
  const productTotal = Number(
    ticket.totalProdutos != null
      ? ticket.totalProdutos
      : items.reduce<number>(
          (sum, item) =>
            sum +
            Number(item.total != null ? item.total : num(item.pesoLiq || item.quantidade) * num(item.preco)),
          0,
        ),
  );
  const discount = num(ticket.descontoCompra || po.desconto);
  const freight = num(ticket.freteCompra || po.frete);
  const total = Number(
    ticket.totalGeral != null
      ? ticket.totalGeral
      : po.totalPedido != null
        ? po.totalPedido
        : Math.max(0, productTotal - discount + freight),
  );
  const finance = paymentSnapshot(key, ticket, total, ctx);
  const advance = finance.advance;
  const balance = finance.balance;
  const supplierCredit = supplierUnappliedAdvance(ticket, ctx);
  const sumQty = items.reduce((sum, item) => sum + num(item.quantidade || item.pesoLiq), 0);
  const orderNotes = text(ticket.observacoesPedido || po.observacoes);
  const supplierAddress = [
    supplier.rua || supplier.logradouro || '',
    supplier.num || supplier.numero || '',
    supplier.bairro || '',
    supplier.cidade || '',
    supplier.uf || '',
  ]
    .filter(Boolean)
    .join(', ');
  const supplierDocuments = supplier.cnpj
    ? 'CNPJ: ' + str(supplier.cnpj)
    : supplier.cpf
      ? 'CPF: ' + str(supplier.cpf)
      : '';
  const supplierContacts = [
    supplier.tel || supplier.telefone || supplier.wpp || '',
    supplier.email || '',
  ].filter(Boolean);
  const companyContacts = [info.financeiro, info.escritorio, info.compras].filter(Boolean).join(' · ');
  const purchaseOrder = text(ticket.ordemCompra || po.ordemCompra);
  const itemRows = items
    .map((item) => {
      const quantity = num(item.quantidade || item.pesoLiq);
      const price = num(item.preco);
      const description = text(item.descricaoDetalhada || item.descricao || item.obs);
      return (
        '<tr><td class="item-description"><strong>' +
        esc(item.mat || item.matBase || '—') +
        '</strong>' +
        (description ? '<span>' + esc(description) + '</span>' : '') +
        '</td>' +
        '<td class="numeric">' +
        qty(quantity) +
        '</td>' +
        '<td class="numeric">' +
        money(price) +
        '</td>' +
        '<td class="numeric">' +
        money(quantity * price) +
        '</td></tr>'
      );
    })
    .join('');
  const totalRow = (label: string, value: string, cssClass = ''): string =>
    '<tr class="' + cssClass + '"><th>' + esc(label) + '</th><td>' + esc(value) + '</td></tr>';
  const totals =
    totalRow('Nº de itens', String(items.length)) +
    totalRow('Soma das Qtdes', qty(sumQty)) +
    totalRow('Total de produtos', 'R$ ' + money(productTotal)) +
    (discount > 0 ? totalRow('Desconto', '- R$ ' + money(discount)) : '') +
    (freight > 0 ? totalRow('Frete', 'R$ ' + money(freight)) : '') +
    totalRow('Total do pedido', 'R$ ' + money(total), 'grand');
  const later = laterAdvanceRows(key, ticket, ctx);
  const allAdvanceRows = appliedAdvances(key, ticket, advance, ctx).concat(later);
  const carriedCut = carriedCutoff(key, ticket, ctx);
  const isCarried = (row: AdvanceRow): boolean => {
    if (row.kind !== 'Adiantamento') return false;
    if (row.usedElsewhere || (row.usedBeforeCents ?? 0) > 0) return true;
    if (/cr[eé]dito|saldo/i.test(row.method || '')) return true;
    const d = isoDay(row.date);
    return Boolean(carriedCut && d && d <= carriedCut);
  };
  const carriedRows = allAdvanceRows.filter(isCarried);
  const carried = carriedRows.reduce((sum, row) => sum + Math.round(num(row.amount) * 100), 0) / 100;
  const carriedBefore = oncePerAdvance(carriedRows, (row) => {
    const available =
      row.available != null
        ? Number(row.available)
        : row.pendingCents != null
          ? num(row.amount) + row.pendingCents / 100
          : num(row.amount);
    return Math.max(num(row.amount), available);
  });
  const carriedPartial = carriedBefore - carried > 0.005;
  const advanceRows = allAdvanceRows.filter((row) => !isCarried(row));
  const knownAdvances = advanceRows.filter(
    (row) => row.original != null && row.kind !== 'Outros abatimentos aplicados',
  );
  const advanceOriginal = oncePerAdvance(knownAdvances, (row) => num(row.original));
  const usedBefore =
    knownAdvances.length && knownAdvances.every((row) => row.usedBeforeCents != null)
      ? knownAdvances.reduce((sum, row) => sum + (row.usedBeforeCents ?? 0), 0) / 100
      : 0;
  const usedOnOthers = oncePerAdvance(knownAdvances, (row) => (row.otherUseCents ?? 0) / 100);
  const originalLabel = knownAdvances.some((row) => row.kind === 'Cheque')
    ? carried > 0
      ? 'Valor total dos adiantamentos e cheques novos'
      : 'Valor total dos adiantamentos e cheques usados'
    : knownAdvances.length > 1
      ? carried > 0
        ? 'Valor total dos adiantamentos novos'
        : 'Valor total dos adiantamentos usados'
      : carried > 0
        ? 'Valor total do adiantamento novo'
        : 'Valor total do adiantamento';
  const paymentSummary =
    '<section class="print-section payment-summary"><h2>Situação financeira do pedido</h2>' +
    '<table class="payment-totals"><tbody>' +
    '<tr><th>Total do pedido</th><td>R$ ' +
    money(total) +
    '</td></tr>' +
    (finance.priorDebt > 0
      ? '<tr><th>Saldo anterior incorporado</th><td>R$ ' + money(finance.priorDebt) + '</td></tr>'
      : '') +
    (carried > 0 && carriedPartial
      ? '<tr class="advance-carried"><th>Saldo devedor anterior</th><td>R$ ' +
        money(carriedBefore) +
        '</td></tr>' +
        '<tr class="advance-carried"><th>Saldo devedor anterior descontado nesta compra</th><td>R$ ' +
        money(carried) +
        '</td></tr>'
      : '') +
    (carried > 0 && !carriedPartial
      ? '<tr class="advance-carried"><th>Saldo devedor anterior descontado</th><td>R$ ' +
        money(carried) +
        '</td></tr>'
      : '') +
    (knownAdvances.length
      ? '<tr class="advance-original"><th>' +
        originalLabel +
        '</th><td>R$ ' +
        money(advanceOriginal) +
        '</td></tr>'
      : '') +
    (usedBefore > 0.005
      ? '<tr><th>Já usado em compras anteriores</th><td>R$ ' + money(usedBefore) + '</td></tr>'
      : '') +
    (usedOnOthers > 0.005
      ? '<tr><th>Usado em outras compras</th><td>R$ ' + money(usedOnOthers) + '</td></tr>'
      : '') +
    '<tr><th>Adiantamentos / abatimentos no fechamento</th><td>R$ ' +
    money(advance) +
    '</td></tr>' +
    (finance.barter > 0
      ? '<tr class="barter"><th>Abatido em permuta (troca por mercadoria)</th><td>R$ ' +
        money(finance.barter) +
        '</td></tr>'
      : '') +
    '<tr><th>Pagamentos e abatimentos posteriores</th><td>R$ ' +
    money(Math.max(0, finance.sincePurchase - finance.barter)) +
    '</td></tr>' +
    '<tr class="paid"><th>Total pago / abatido</th><td>R$ ' +
    money(finance.settled) +
    '</td></tr>' +
    '<tr class="due"><th>Saldo a pagar</th><td>R$ ' +
    money(balance) +
    '</td></tr>' +
    (supplierCredit > 0
      ? '<tr class="supplier-credit"><th>Saldo devedor do fornecedor (adiantamento não utilizado, disponível para próximas compras)</th><td>R$ ' +
        money(supplierCredit) +
        '</td></tr>'
      : '') +
    '</tbody></table></section>';
  const advanceRowsTotal =
    Math.round(allAdvanceRows.reduce((sum, row) => sum + Math.round(num(row.amount) * 100), 0)) / 100;
  const advanceDetails =
    advance > 0 || later.length
      ? '<section class="print-section applied-advances"><h2>Adiantamentos e abatimentos desta compra</h2>' +
        '<table class="installments"><colgroup><col class="col-date"><col class="col-origin"><col class="col-form"><col class="col-money"><col class="col-money"></colgroup>' +
        '<thead><tr><th>Data</th><th>Origem</th><th>Forma</th><th>Valor total do adiantamento</th><th>Valor aplicado</th></tr></thead><tbody>' +
        (carried > 0
          ? '<tr><td>—</td><td>Saldo devedor anterior</td><td>Sobra das compras anteriores</td><td class="numeric">R$ ' +
            money(carriedBefore) +
            '</td><td class="numeric">R$ ' +
            money(carried) +
            '</td></tr>'
          : '') +
        advanceRows
          .map(
            (row) =>
              '<tr><td>' +
              esc(row.date ? dateBR(row.date) : '—') +
              '</td>' +
              '<td>' +
              esc(row.kind) +
              (row.later && row.usedOn ? ' (usado em ' + esc(dateBR(row.usedOn)) + ')' : '') +
              (row.otherUseCents
                ? ' — R$ ' +
                  money(row.otherUseCents / 100) +
                  ' foi para ' +
                  esc((row.otherUseTickets ?? []).join(', ') || 'outra compra')
                : '') +
              '</td><td>' +
              esc(printPaymentForm(row)) +
              '</td>' +
              '<td class="numeric">' +
              (row.original == null ? '—' : 'R$ ' + money(row.original)) +
              '</td>' +
              '<td class="numeric">R$ ' +
              money(row.amount) +
              '</td></tr>',
          )
          .join('') +
        (later.length
          ? '<tr class="advance-total"><th colspan="4">Total de adiantamentos abatidos' +
            (advance > 0 ? ' (no fechamento e depois)' : ' (depois do fechamento)') +
            '</th><td class="numeric">R$ ' +
            money(advanceRowsTotal) +
            '</td></tr>'
          : '<tr class="advance-total"><th colspan="4">Total abatido no fechamento</th><td class="numeric">R$ ' +
            money(advance) +
            '</td></tr>') +
        '</tbody></table></section>'
      : '';
  const laterPayments = finance.payments.length
    ? '<section class="print-section payment-history"><h2>' +
      (finance.barter > 0 ? 'Pagamentos e permutas registrados' : 'Pagamentos registrados após o pedido') +
      '</h2><table class="installments"><colgroup><col class="col-date"><col class="col-operation"><col class="col-money"></colgroup>' +
      '<thead><tr><th>Data</th><th>Operação</th><th>Valor</th></tr></thead><tbody>' +
      finance.payments
        .map(
          (p) =>
            '<tr><td>' +
            esc(dateBR(p.date)) +
            '</td><td>' +
            esc(p.description) +
            (p.details ? ' · ' + esc(p.details) : '') +
            '</td><td class="numeric">R$ ' +
            money(p.amount) +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table></section>'
    : '';
  const plan = list(ticket.parcelas)
    .filter((row) => Boolean(row) && num(rec(row).valor) > 0)
    .map(rec);
  const first = plan[0];
  const installments =
    plan.length > 1
      ? plan
          .map((row, index) => {
            const situation = installmentStatus(str(ticket.ticket || key), index, plan.length, ctx);
            return (
              '<tr><td class="center">' +
              daysBetween(purchaseDate, row.vencimento) +
              '</td><td>' +
              esc(dateBR(row.vencimento)) +
              '</td><td class="numeric">R$ ' +
              money(row.valor) +
              '</td>' +
              '<td>' +
              esc(row.forma || '—') +
              '</td><td>' +
              esc([row.obs, situation].filter(Boolean).join(' · ') || '—') +
              '</td></tr>'
            );
          })
          .join('')
      : balance > 0
        ? '<tr><td class="center">' +
          daysBetween(purchaseDate, dueDate) +
          '</td><td>' +
          esc(dateBR(dueDate)) +
          '</td><td class="numeric">R$ ' +
          money(balance) +
          '</td><td>' +
          esc(first?.forma || '—') +
          '</td><td>' +
          esc(
            first?.obs ||
              (advance > 0 ? 'Abatimentos/adiantamentos aplicados: R$ ' + money(advance) : 'Saldo do pedido'),
          ) +
          '</td></tr>'
        : '<tr><td class="center">0</td><td>' +
          esc(dateBR(purchaseDate)) +
          '</td><td class="numeric">R$ 0,00</td><td>—</td><td>Pedido quitado por abatimentos/adiantamentos</td></tr>';
  const logoSrc = esc(ctx.logoSrc);
  return (
    '<main class="phase4-print">' +
    '<div class="doc-topline"><span>' +
    esc(ctx.issued) +
    '</span><span>Pedido de Compra</span></div>' +
    '<header class="doc-header"><div class="brand"><div class="logo">' +
    '<img class="logo-image" src="' +
    logoSrc +
    '" alt="Logo Manuela Metais" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\'">' +
    '<div class="logo-fallback">' +
    esc(ctx.company.name) +
    '</div></div></div>' +
    '<div class="company"><strong>' +
    esc(ctx.company.legal) +
    '</strong>' +
    (info.cnpj ? '<span>CNPJ: ' + esc(info.cnpj) + '</span>' : '') +
    (info.endereco || info.enderecoCurto
      ? '<span>' + esc(info.endereco || info.enderecoCurto) + '</span>'
      : '') +
    (companyContacts ? '<span>' + esc(companyContacts) + '</span>' : '') +
    (info.email ? '<span>' + esc(info.email) + '</span>' : '') +
    '</div></header>' +
    '<h1>Pedido de compra Nº ' +
    esc(orderNo) +
    '</h1>' +
    '<div class="phase4-print-top"><section class="supplier"><h2>Fornecedor</h2><strong>' +
    esc(ticket.fornecedor || ticket.fornecedorNome || '—') +
    '</strong>' +
    (supplierDocuments ? '<span>' + esc(supplierDocuments) + '</span>' : '') +
    (supplierAddress ? '<span>' + esc(supplierAddress) + '</span>' : '') +
    supplierContacts.map((contact) => '<span>' + esc(contact) + '</span>').join('') +
    '</section>' +
    '<table class="meta"><tbody><tr><th>Número do pedido</th><td>' +
    esc(orderNo) +
    '</td></tr>' +
    (purchaseOrder ? '<tr><th>Ordem de compra</th><td>' + esc(purchaseOrder) + '</td></tr>' : '') +
    '<tr><th>Data</th><td>' +
    esc(dateBR(purchaseDate)) +
    '</td></tr>' +
    '<tr><th>Data prevista</th><td>' +
    esc(expectedDate ? dateBR(expectedDate) : '') +
    '</td></tr></tbody></table></div>' +
    '<section class="print-section"><h2>Itens do pedido de compra</h2>' +
    '<table class="items"><colgroup><col class="col-description"><col class="col-quantity"><col class="col-unit-price"><col class="col-total"></colgroup>' +
    '<thead><tr><th>Descrição do material</th><th>Quantidade (kg)</th><th>Valor unitário</th><th>Valor total</th></tr></thead><tbody>' +
    itemRows +
    '</tbody></table>' +
    '<table class="print-totals" aria-label="Totais da compra"><tbody>' +
    totals +
    '</tbody></table></section>' +
    paymentSummary +
    advanceDetails +
    laterPayments +
    '<section class="print-section installment-plan"><h2>Parcelas</h2><table class="installments"><colgroup><col class="col-days"><col class="col-date"><col class="col-money"><col class="col-form"><col class="col-notes"></colgroup><thead><tr><th>Dias</th><th>Data Vencimento</th><th>Valor</th><th>Forma</th><th>Observações</th></tr></thead><tbody>' +
    installments +
    '</tbody></table></section>' +
    '<section class="print-section order-notes"><h2>Observações</h2><div class="notes">' +
    esc(orderNotes) +
    '</div></section>' +
    '</main>'
  );
}

export function findPrintTicket(ref: string, tickets: Record<string, Raw>): [string, Raw] | null {
  const key = text(ref);
  const direct = tickets[key];
  if (isRaw(direct)) return [key, direct];
  const pair = Object.entries(tickets).find((entry) => isRaw(entry[1]) && str(entry[1].ticket) === key);
  return pair && isRaw(pair[1]) ? [pair[0], pair[1]] : null;
}

export function purchaseOrderPrintDocument(key: string, ticket: Raw, ctx: PrintContext): string {
  return (
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Pedido ' +
    esc(ticket.ticket || key) +
    '</title><style>' +
    PURCHASE_ORDER_PRINT_CSS +
    '</style></head><body>' +
    purchaseOrderPrintHtml(key, ticket, ctx) +
    '<div class="print-actions"><button onclick="window.print()">Imprimir / Salvar PDF</button></div></body></html>'
  );
}

export const PURCHASE_ORDER_PRINT_CSS = `
    @page{size:A4;margin:14mm}
    *{box-sizing:border-box}
    html,body{margin:0;padding:0}
    body{background:#e7e9ec;color:#151515;font-family:Arial,Helvetica,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .phase4-print{width:210mm;min-height:297mm;margin:16px auto;padding:12mm;background:#fff;box-shadow:0 3px 18px #0002;font-size:14px;line-height:1.5}
    .doc-topline{display:flex;justify-content:space-between;align-items:center;font-size:12px;margin-bottom:13px}
    .doc-header{display:flex;align-items:flex-start;justify-content:space-between;gap:20px;min-height:88px}
    .brand{width:150px;flex-shrink:0;display:flex;align-items:flex-start}
    .logo{width:118px;min-height:76px;border:1px solid #29453a;background:#fff;padding:7px;display:flex;align-items:center;justify-content:center;position:relative}
    .logo-image{display:block;max-width:100%;max-height:60px;object-fit:contain}
    .logo-fallback{display:none;width:100%;min-height:60px;align-items:center;justify-content:center;text-align:center;color:#1a3a2a;font-size:13px;line-height:1.1;font-weight:900;overflow-wrap:anywhere}
    .company{display:flex;flex-direction:column;text-align:right;gap:2px;max-width:64%;font-size:12px;line-height:1.3;overflow-wrap:anywhere}
    .company strong{font-size:14px}
    .phase4-print h1{text-align:center;font-size:22px;font-weight:700;margin:10px 0 22px}
    .phase4-print-top{display:grid;grid-template-columns:minmax(0,1fr) 38%;gap:7px;align-items:start}
    .supplier{min-height:49px;border:1px solid #555;padding:5px 7px;display:flex;flex-direction:column;gap:2px;overflow-wrap:anywhere}
    .supplier h2{font-size:14px;margin:0 0 3px;font-weight:700}
    .supplier strong{font-size:15px}
    .supplier span{font-size:13px}
    .meta{width:100%;border-collapse:collapse;table-layout:fixed;font-size:14px}
    .meta th,.meta td{border:1px solid #555;text-align:left;padding:4px 5px;overflow-wrap:anywhere}
    .meta th{width:53%;font-weight:700}
    .print-section{margin-top:24px;break-inside:avoid-page}
    .print-section h2{font-size:16px;margin:0 0 5px;font-weight:700}
    .items,.installments{width:100%;border-collapse:collapse;table-layout:fixed;font-size:14px}
    .items .col-description{width:52%}
    .items .col-quantity{width:16%}
    .items .col-unit-price{width:16%}
    .items .col-total{width:16%}
    .items th,.items td,.installments th,.installments td{border:1px solid #555;padding:4px 5px;vertical-align:top;overflow-wrap:anywhere}
    .items th,.installments th{font-weight:700;text-align:left}
    .items td.numeric,.installments td.numeric{text-align:right;white-space:nowrap}
    .items td.center,.installments td.center{text-align:center}
    .item-description strong,.item-description span{display:block}
    .item-description span{white-space:pre-wrap;font-size:12px;margin-top:2px}
    .items thead{display:table-header-group}
    .items tr,.installments tr{break-inside:avoid-page}
    .print-totals{width:49%;margin:1px 0 0 auto;border-collapse:collapse;font-size:13px}
    .print-totals th,.print-totals td{padding:1px 5px;text-align:right;vertical-align:top;white-space:nowrap}
    .print-totals th{font-weight:700}
    .print-totals td{min-width:75px}
    .print-totals .grand th,.print-totals .grand td{border-top:1px solid #555;font-weight:800}
    .installments col.col-days{width:8%}
    .installments col.col-date{width:16%}
    .installments col.col-money{width:19%}
    .installment-plan col.col-form{width:17%}
    .installment-plan col.col-notes{width:40%}
    .applied-advances col.col-origin{width:17%}
    .applied-advances col.col-form{width:29%}
    .payment-history col.col-operation{width:65%}
    .payment-totals{width:62%;margin-left:auto;border-collapse:collapse;font-size:13px}
    .payment-totals th,.payment-totals td{border-bottom:1px solid #dedede;padding:4px 6px}
    .payment-totals th{text-align:left;font-weight:500}
    .payment-totals td{text-align:right;white-space:nowrap}
    .payment-totals .paid{font-weight:700;background:#f4f8f5}
    .payment-totals .paid th{font-weight:700}
    .payment-totals .due{border-top:1px solid #555;font-weight:800}
    .payment-totals .due th{font-weight:800}
    .applied-advances{margin-top:14px}
    .applied-advances .advance-total{background:#f4f8f5;font-weight:700}
    .applied-advances .advance-total th{text-align:right}
    .payment-history{margin-top:14px}
    .payment-history .installments td:nth-child(2){overflow-wrap:anywhere}
    .notes{min-height:42px;border:1px solid #555;padding:7px;white-space:pre-wrap;overflow-wrap:anywhere}
    .print-actions{text-align:center;margin:18px 0 25px}
    .print-actions button{padding:11px 25px;border:0;border-radius:7px;background:#1a3a2a;color:#fff;font-size:13px;font-weight:700;cursor:pointer}
    @media screen and (max-width:850px){.phase4-print{width:100%;min-width:0;margin:0 auto;padding:16px;box-shadow:none}.phase4-print-top{grid-template-columns:1fr}.company{text-align:left;max-width:100%}.items th,.items td{padding:6px 4px}.items{font-size:14px}}
    @media print{
      html,body{background:#fff!important;margin:0!important;padding:0!important}
      .phase4-print{width:auto;min-height:0;margin:0;padding:0;box-shadow:none;font-size:14px}
      .print-actions{display:none!important}
      .print-section{break-inside:auto}
      .print-section h2{break-after:avoid-page}
    }
  `;
