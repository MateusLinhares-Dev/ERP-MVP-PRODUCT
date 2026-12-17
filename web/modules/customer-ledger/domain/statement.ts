import { toBRDate, toISODate } from '../../../shared/domain/dates.js';
import { formatAmount } from '../../../shared/domain/money.js';
import { foldAccents } from '../../../shared/domain/text.js';

type Raw = Record<string, unknown>;

export interface StatementInput {
  clients: unknown;
  sales: unknown;
  receivables: unknown;
  advances: unknown;
  cheques: unknown;
  chequeControl: unknown;
  entries: unknown;
  openings: unknown;
}

export type MoveKind = 'venda' | 'pag' | 'adt' | 'cheq' | 'lanc' | 'ini';

export interface StatementMove {
  order: string;
  date: string;
  kind: MoveKind;
  text: string;
  saleOpen: number | null;
  kg: number;
  debit: number;
  credit: number;
  receiveSale: string;
  payment: string;
}

export interface StatementRow extends StatementMove {
  balance: number;
}

export interface Statement {
  client: string;
  rows: StatementRow[];
  debit: number;
  credit: number;
  kg: number;
  balance: number;
}

export interface ClientChip {
  name: string;
  historical: boolean;
}

export interface SummaryRow {
  client: string;
  historical: boolean;
  kg: number;
  debit: number;
  credit: number;
  balance: number;
}

export interface Summary {
  rows: SummaryRow[];
  kg: number;
  debit: number;
  credit: number;
  balance: number;
}

export type Standing = 'quitado' | 'deve' | 'credito';

export const KIND_LABEL: Record<MoveKind, string> = {
  venda: 'Venda',
  adt: 'Adiantamento',
  cheq: 'Cheque',
  pag: 'Pagamento',
  lanc: 'Lançamento',
  ini: 'Saldo inicial',
};

const ENTRY_NAMES: Record<string, string> = {
  entrega: 'Entrega de metal',
  deposito: 'Depósito',
  ch_devol: 'Cheque devolvido',
  reembolso: 'Reembolso',
  debito: 'Saldo anterior / débito',
};

const isRaw = (value: unknown): value is Raw =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const rows = (value: unknown): Raw[] =>
  (Array.isArray(value) ? value : isRaw(value) ? Object.values(value) : []).filter(isRaw);
const groups = (value: unknown): Array<[string, Raw[]]> =>
  isRaw(value) ? Object.keys(value).map((key) => [key, rows(value[key])]) : [];
const str = (value: unknown): string => String(value || '');
const num = (value: unknown): number => Number(value || 0);
const r2 = (value: number): number => Math.round((Number(value) || 0) * 100) / 100;

export const money = (value: number): string => 'R$ ' + formatAmount(Number.isFinite(value) ? value : 0);
export const amountBR = (value: number): string => formatAmount(r2(value));
export const kgText = (value: number): string =>
  Number(value).toLocaleString('pt-BR', { minimumFractionDigits: 1 });

export function nameKey(value: unknown): string {
  return String(value || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ');
}

const sameName = (a: unknown, b: unknown): boolean => nameKey(a) === nameKey(b);

export function dateOrder(value: unknown): string {
  const text = str(value);
  if (!text) return '00000000';
  if (text.includes('/')) {
    const parts = text.split('/');
    return (parts[2] || '0000') + (parts[1] || '00') + (parts[0] || '00');
  }
  return text.replace(/-/g, '');
}

export const showDate = (value: string): string => toBRDate(value) || value;

export const advanceAmount = (advance: Raw): number => {
  const original = Number(advance.valorOriginal);
  return original > 0 ? original : num(advance.valor);
};

const byName = (pt: string, other: string): number => pt.localeCompare(other, 'pt-BR');

export function activeClients(input: StatementInput): string[] {
  const seen = new Set<string>();
  return rows(input.clients)
    .map((client) => client.nome)
    .filter((name): name is string => {
      const key = nameKey(name);
      if (!name || !key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(String)
    .sort(byName);
}

export function historicalClients(
  input: StatementInput,
  active: readonly string[] = activeClients(input),
): string[] {
  const names = new Set<string>();
  const add = (value: unknown) => {
    if (value) names.add(value as string);
  };
  rows(input.sales).forEach((sale) => add(sale.cliente));
  groups(input.advances).forEach(([key]) => add(key));
  groups(input.cheques).forEach(([key]) => add(key));
  rows(input.receivables).forEach((item) => add(item.cli));
  rows(input.chequeControl).forEach((item) => add(item.clienteNome));
  const seen = new Set(active.map(nameKey));
  return [...names]
    .filter((name) => {
      const key = nameKey(name);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort(byName);
}

export function clientChips(input: StatementInput): ClientChip[] {
  const active = activeClients(input);
  return [
    ...active.map((name) => ({ name, historical: false })),
    ...historicalClients(input, active).map((name) => ({ name, historical: true })),
  ];
}

export function filterChips(chips: readonly ClientChip[], query: string): ClientChip[] {
  const term = query.toLowerCase().trim();
  return term ? chips.filter((chip) => chip.name.toLowerCase().includes(term)) : [...chips];
}

interface PaymentGroup {
  id: string;
  date: string;
  method: string;
  bank: string;
  amount: number;
  sales: string[];
  leftover: number;
  cheques: string[];
}

function paymentGroups(input: StatementInput, client: string): PaymentGroup[] {
  const found = new Map<string, PaymentGroup>();
  const take = (id: string, date: unknown): PaymentGroup => {
    let group = found.get(id);
    if (!group) {
      group = { id, date: str(date), method: '', bank: '', amount: 0, sales: [], leftover: 0, cheques: [] };
      found.set(id, group);
    }
    return group;
  };
  rows(input.receivables).forEach((item) => {
    const id = str(item.clientPaymentId);
    if (!id || item.status !== 'Recebido' || !sameName(item.cli, client)) return;
    const group = take(id, item.dataReceb || item.data);
    group.amount = r2(group.amount + num(item.valor));
    group.method = group.method || str(item.forma);
    if (!group.bank && item.banco && item.banco !== '—') group.bank = String(item.banco);
    const ref = str(item.nf) + (item.parteDe ? ' (parte)' : '');
    if (item.nf && !group.sales.includes(ref)) group.sales.push(ref);
  });
  groups(input.advances)
    .filter(([key]) => sameName(key, client))
    .forEach(([, list]) =>
      list.forEach((advance) => {
        const id = str(advance.clientPaymentId);
        if (!id) return;
        const group = take(id, advance.data);
        group.amount = r2(group.amount + advanceAmount(advance));
        group.leftover = r2(group.leftover + advanceAmount(advance));
        group.method = group.method || str(advance.forma);
        group.bank = group.bank || str(advance.bancoNome);
      }),
    );
  groups(input.cheques)
    .filter(([key]) => sameName(key, client))
    .forEach(([, list]) =>
      list.forEach((cheque) => {
        const group = found.get(str(cheque.clientPaymentId));
        if (cheque.clientPaymentId && group && cheque.num) group.cheques.push(String(cheque.num));
      }),
    );
  return [...found.values()];
}

export function paymentText(payment: PaymentGroup): string {
  const how = [payment.method, payment.bank].filter(Boolean);
  return (
    'Pagamento R$ ' +
    amountBR(payment.amount) +
    (how.length ? ' (' + how.join(' · ') + ')' : '') +
    (payment.cheques.length
      ? ' — cheque' + (payment.cheques.length > 1 ? 's' : '') + ' nº ' + payment.cheques.join(', ')
      : '') +
    (payment.sales.length ? ' — vendas ' + payment.sales.join(', ') : '') +
    (payment.leftover > 0 ? ' — sobra R$ ' + amountBR(payment.leftover) + ' ficou de crédito' : '')
  );
}

function saleOpen(input: StatementInput, sale: Raw): { total: number; receivable: number } {
  const out = { total: 0, receivable: 0 };
  if (!sale.id) return out;
  rows(input.receivables).forEach((item) => {
    if (item.vendaId !== sale.id || item.status === 'Recebido') return;
    out.total = r2(out.total + num(item.valor));
    if (item.forma !== 'Permuta') out.receivable = r2(out.receivable + num(item.valor));
  });
  return out;
}

const move = (
  fields: Partial<StatementMove> & Pick<StatementMove, 'order' | 'date' | 'kind' | 'text'>,
): StatementMove => ({
  saleOpen: null,
  kg: 0,
  debit: 0,
  credit: 0,
  receiveSale: '',
  payment: '',
  ...fields,
});

export function statementMoves(input: StatementInput, client: string): StatementMove[] {
  const moves: StatementMove[] = [];
  rows(input.sales).forEach((sale) => {
    if (!sameName(sale.cliente, client)) return;
    const items = rows(sale.itens);
    const kg = items.reduce((sum, item) => sum + num(item.qt), 0);
    const materials = [
      ...new Set(items.map((item) => str(item.mat || item.material).trim()).filter(Boolean)),
    ];
    const open = saleOpen(input, sale);
    moves.push(
      move({
        order: dateOrder(sale.data),
        date: str(sale.data) || '—',
        kind: 'venda',
        text:
          'Venda' +
          (sale.nf ? ' NF ' + str(sale.nf) : '') +
          (materials.length ? ' — ' + materials.join(', ') : ''),
        saleOpen: sale.id ? open.total : null,
        kg,
        debit: num(sale.total),
        receiveSale: open.receivable > 0.009 ? str(sale.id) : '',
      }),
    );
  });
  paymentGroups(input, client).forEach((payment) => {
    moves.push(
      move({
        order: dateOrder(payment.date),
        date: payment.date || '—',
        kind: 'pag',
        text: paymentText(payment),
        credit: payment.amount,
        payment: payment.id,
      }),
    );
  });
  groups(input.advances)
    .filter(([key]) => sameName(key, client))
    .forEach(([, list]) =>
      list.forEach((advance) => {
        if (advance.clientPaymentId) return;
        moves.push(
          move({
            order: dateOrder(advance.data),
            date: str(advance.data) || '—',
            kind: 'adt',
            text:
              'Adiantamento' +
              (advance.forma ? ' (' + str(advance.forma) + ')' : '') +
              (advance.vinculo ? ' — ' + str(advance.vinculo) : ''),
            credit: advanceAmount(advance),
          }),
        );
      }),
    );
  const clientCheques = groups(input.cheques).filter(([key]) => sameName(key, client));
  clientCheques.forEach(([, list]) =>
    list.forEach((cheque) => {
      const when = cheque.bomPara || cheque.data;
      const label = 'Cheque nº ' + (str(cheque.num) || '—') + (cheque.banco ? ' — ' + str(cheque.banco) : '');
      if (cheque.clientPaymentId) {
        if (cheque.status === 'Devolvido')
          moves.push(
            move({
              order: dateOrder(when),
              date: str(when) || '—',
              kind: 'cheq',
              text: label + ' devolvido (era do pagamento de ' + (str(cheque.data) || '—') + ')',
              debit: num(cheque.valor),
            }),
          );
        return;
      }
      moves.push(
        move({
          order: dateOrder(when),
          date: str(when) || '—',
          kind: 'cheq',
          text: label + (cheque.status === 'Devolvido' ? ' (devolvido, não conta)' : ''),
          credit: cheque.status === 'Devolvido' ? 0 : num(cheque.valor),
        }),
      );
    }),
  );
  const known = new Set(
    clientCheques.flatMap(([, list]) =>
      list.map(
        (cheque) =>
          str(cheque.num) + '|' + num(cheque.valor).toFixed(2) + '|' + str(cheque.bomPara || cheque.data),
      ),
    ),
  );
  rows(input.chequeControl).forEach((cheque) => {
    if (!sameName(cheque.clienteNome || cheque.c, client)) return;
    const key = str(cheque.n) + '|' + num(cheque.v).toFixed(2) + '|' + str(cheque.venc || cheque.d);
    if (known.has(key)) return;
    moves.push(
      move({
        order: dateOrder(cheque.venc || cheque.d),
        date: str(cheque.venc || cheque.d) || '—',
        kind: 'cheq',
        text: 'Cheque nº ' + (str(cheque.n) || '—') + (cheque.b ? ' — ' + str(cheque.b) : ''),
        credit: num(cheque.v),
      }),
    );
  });
  rows(input.receivables).forEach((item) => {
    if (!sameName(item.cli, client) || item.status !== 'Recebido') return;
    if (item.forma === 'Adiantamento' || item.forma === 'Cheque' || item.clientPaymentId) return;
    moves.push(
      move({
        order: dateOrder(item.dataReceb || item.data),
        date: str(item.dataReceb || item.data) || '—',
        kind: 'pag',
        text:
          'Pagamento' +
          (item.forma ? ' (' + str(item.forma) + ')' : '') +
          (item.nf ? ' — NF ' + str(item.nf) : '') +
          (item.obs ? ' — ' + str(item.obs) : ''),
        credit: num(item.valor),
      }),
    );
  });
  groups(input.entries)
    .filter(([key]) => sameName(key, client))
    .forEach(([, list]) =>
      list.forEach((entry) => {
        if (entry.tipo === 'pendente') return;
        const debit = Math.max(0, num(entry.debito));
        const credit = Math.max(0, num(entry.credito));
        if (debit <= 0 && credit <= 0) return;
        moves.push(
          move({
            order: dateOrder(entry.data),
            date: str(entry.data) || '—',
            kind: 'lanc',
            text: str(entry.hist) || ENTRY_NAMES[str(entry.tipo)] || 'Lançamento da ficha',
            kg: entry.tipo === 'entrega' ? num(entry.peso) : 0,
            debit,
            credit,
          }),
        );
      }),
    );
  if (isRaw(input.openings)) {
    const openings = input.openings;
    Object.keys(openings)
      .filter((key) => sameName(key, client))
      .forEach((key) => {
        const opening = isRaw(openings[key]) ? (openings[key] as Raw) : {};
        const value = Math.round(num(opening.valor) * 100) / 100;
        if (!value) return;
        moves.push(
          move({
            order: '0',
            date: str(opening.data) || '—',
            kind: 'ini',
            text: 'Saldo anterior ao sistema' + (value > 0 ? ' (crédito do cliente)' : ' (cliente devia)'),
            debit: value < 0 ? -value : 0,
            credit: value > 0 ? value : 0,
          }),
        );
      });
  }
  return moves.sort((a, b) => a.order.localeCompare(b.order));
}

export function statementOf(input: StatementInput, client: string): Statement {
  let debit = 0;
  let credit = 0;
  let kg = 0;
  let balance = 0;
  const list = statementMoves(input, client).map((entry) => {
    debit += entry.debit;
    credit += entry.credit;
    kg += entry.kg;
    balance += entry.debit - entry.credit;
    return { ...entry, balance };
  });
  return { client, rows: list, debit, credit, kg, balance: debit - credit };
}

export function standingOf(balance: number): Standing {
  if (Math.abs(balance) < 0.009) return 'quitado';
  return balance > 0 ? 'deve' : 'credito';
}

export function summaryOf(input: StatementInput): Summary {
  const active = activeClients(input);
  const names = [...active, ...historicalClients(input, active)];
  const activeSet = new Set(active);
  let kg = 0;
  let debit = 0;
  let credit = 0;
  const list: SummaryRow[] = [];
  names.forEach((client) => {
    const statement = statementOf(input, client);
    kg += statement.kg;
    debit += statement.debit;
    credit += statement.credit;
    if (statement.debit === 0 && statement.credit === 0) return;
    list.push({
      client,
      historical: !activeSet.has(client),
      kg: statement.kg,
      debit: statement.debit,
      credit: statement.credit,
      balance: statement.balance,
    });
  });
  return { rows: list, kg, debit, credit, balance: debit - credit };
}

export interface StatementFilter {
  search: string;
  kind: string;
  from: string;
  to: string;
}

export interface StatementView {
  rows: StatementRow[];
  opening: { date: string; balance: number } | null;
  total: number;
}

const rowText = (row: StatementRow): string =>
  foldAccents(
    [
      showDate(row.date),
      KIND_LABEL[row.kind],
      row.text,
      row.saleOpen == null ? '' : row.saleOpen > 0.009 ? 'em aberto ' + money(row.saleOpen) : 'pago',
      row.kg ? kgText(row.kg) + ' kg' : '',
      row.debit ? money(row.debit) : '',
      row.credit ? money(row.credit) : '',
      money(row.balance),
    ].join(' '),
  );

export function viewOf(statement: Statement, filter: StatementFilter): StatementView {
  const search = foldAccents(filter.search).trim();
  const kind = foldAccents(filter.kind).trim();
  const from = toISODate(filter.from);
  const to = toISODate(filter.to);
  let opening: StatementView['opening'] = null;
  if (from) {
    const limit = from.replace(/-/g, '');
    let balance = 0;
    for (const row of statement.rows) {
      if (row.order >= limit) break;
      balance = row.balance;
    }
    opening = { date: from, balance };
  }
  const list = statement.rows.filter((row) => {
    if (from || to) {
      const day = toISODate(row.date);
      if (!day || (from && day < from) || (to && day > to)) return false;
    }
    if (kind && !foldAccents(KIND_LABEL[row.kind]).includes(kind)) return false;
    return !search || rowText(row).includes(search);
  });
  return { rows: list, opening, total: statement.rows.length };
}

const escapeHtml = (value: unknown): string =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char,
  );

export function statementPrintHtml(
  statement: Statement,
  view: StatementView,
  filter: StatementFilter,
): string {
  const period = [
    filter.from ? 'de ' + toBRDate(filter.from) : '',
    filter.to ? 'até ' + toBRDate(filter.to) : '',
  ]
    .filter(Boolean)
    .join(' ');
  const cells = (values: string[], className = ''): string =>
    '<tr' +
    (className ? ' class="' + className + '"' : '') +
    '>' +
    values.map((value) => '<td>' + escapeHtml(value) + '</td>').join('') +
    '</tr>';
  const body = [
    view.opening
      ? cells(
          [
            toBRDate(view.opening.date),
            'Saldo anterior',
            'Tudo antes do período',
            '',
            '',
            money(view.opening.balance),
          ],
          'opening',
        )
      : '',
    ...view.rows.map((row) =>
      cells([
        showDate(row.date),
        KIND_LABEL[row.kind],
        row.text +
          (row.saleOpen == null
            ? ''
            : row.saleOpen > 0.009
              ? ' — em aberto R$ ' + amountBR(row.saleOpen)
              : ' — pago') +
          (row.kg ? ' (' + kgText(row.kg) + ' kg)' : ''),
        row.debit ? money(row.debit) : '—',
        row.credit ? money(row.credit) : '—',
        money(row.balance),
      ]),
    ),
  ].join('');
  const standing = standingOf(statement.balance);
  const status =
    standing === 'quitado'
      ? 'Cliente quitado'
      : standing === 'deve'
        ? 'Cliente deve ' + money(statement.balance)
        : 'Cliente tem crédito de ' + money(-statement.balance);
  return (
    '<h2>Ficha Financeira — ' +
    escapeHtml(statement.client) +
    '</h2>' +
    (period ? '<p class="period">Período ' + escapeHtml(period) + '</p>' : '') +
    '<table><thead><tr><th>Data</th><th>Tipo</th><th>Descrição</th><th>Débito (venda)</th><th>Crédito (recebido)</th><th>Saldo</th></tr></thead><tbody>' +
    (body || '<tr><td colspan="6">Nenhum lançamento no período.</td></tr>') +
    '</tbody></table><p class="status">Saldo atual: ' +
    escapeHtml(money(statement.balance)) +
    ' — ' +
    escapeHtml(status) +
    '</p>'
  );
}

export const STATEMENT_PRINT_CSS =
  'body{font-family:Inter,Arial,sans-serif;padding:24px;color:#17251f}h2{margin:0 0 6px}.period{margin:0 0 12px;color:#4d6356}table{width:100%;border-collapse:collapse;font-size:13px}th{background:#173d2a;color:#fff;padding:7px;text-align:left}td{padding:6px;border-bottom:1px solid #ddd}td:nth-child(n+4){text-align:right;white-space:nowrap}tr.opening td{background:#f3f6f4;font-style:italic}.status{margin-top:14px;font-weight:700}.print-actions{text-align:center;margin:18px 0}.print-actions button{padding:10px 22px;border:0;border-radius:7px;background:#1a3a2a;color:#fff;font-weight:700;cursor:pointer}@media print{body{padding:4px}.print-actions{display:none!important}}';
