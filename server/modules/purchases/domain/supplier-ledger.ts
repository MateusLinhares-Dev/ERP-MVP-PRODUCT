type Row = Record<string, unknown>;

export interface LedgerPurchase {
  ticket: string;
  fornecedorCod: string;
  fornecedor: string;
  data: string;
  dataCompra: string;
  status: string;
  totalGeral: number;
  saldoPagar: number;
  saldoAnterior: number;
  reciboFinanceiro: { adiantamentos: { cod: string; valorAplicado: number }[] };
}

const isRow = (value: unknown): value is Row =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => String(value ?? '').trim();
const amount = (value: unknown): number => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};
const nameKey = (value: unknown): string => text(value).replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR');
const list = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : isRow(value) ? Object.values(value) : [];
const HELD = new Set(['Aguard. Preço', 'Aguard. Saída', 'Consolidado']);

function merged(tickets: [string, Row][]): Set<string> {
  const keys = new Set(tickets.map(([key]) => key));
  const out = new Set<string>();
  for (const [key, ticket] of tickets) {
    for (const origin of list(ticket._ticketsOrigemIds)) {
      const id = text(origin);
      if (id && id !== key) out.add(id);
    }
  }
  for (const [key, ticket] of tickets) {
    const target = text(ticket._consolidadoEm);
    if (target && target !== key && keys.has(target)) out.add(key);
  }
  return out;
}

export function supplierLedgerPurchases(
  ticketsRaw: unknown,
  supplier: Row | null,
  code: string,
): LedgerPurchase[] {
  const tickets = Object.entries(isRow(ticketsRaw) ? ticketsRaw : {}).filter(
    (entry): entry is [string, Row] => isRow(entry[1]),
  );
  const joined = merged(tickets);
  const names = new Set([supplier?.nome, ...list(supplier?.nomesAnteriores)].map(nameKey).filter(Boolean));
  const belongs = (ticket: Row): boolean => {
    const owner = text(ticket.fornecedorCod || ticket.fornCod);
    if (owner) return owner === code;
    return [ticket.fornecedor, ticket.fornecedorNome, ticket.forn].some((name) => names.has(nameKey(name)));
  };
  return tickets
    .filter(([key, ticket]) => {
      if (text(ticket.tipo).toLowerCase() === 'venda') return false;
      if (ticket._balSessao || ticket._rodEntrada || ticket._rodSessao) return false;
      if (HELD.has(text(ticket.status))) return false;
      return !joined.has(key) && belongs(ticket);
    })
    .map(([key, ticket]) => ({
      ticket: text(ticket.ticket) || key,
      fornecedorCod: text(ticket.fornecedorCod || ticket.fornCod),
      fornecedor: text(ticket.fornecedor || ticket.fornecedorNome),
      data: text(ticket.data),
      dataCompra: text(ticket.dataCompra),
      status: text(ticket.status),
      totalGeral: amount(ticket.totalGeral),
      saldoPagar: amount(ticket.saldoPagar),
      saldoAnterior: amount(ticket.saldoAnterior),
      reciboFinanceiro: {
        adiantamentos: list(isRow(ticket.reciboFinanceiro) ? ticket.reciboFinanceiro.adiantamentos : [])
          .filter(isRow)
          .map((row) => ({ cod: text(row.cod), valorAplicado: amount(row.valorAplicado) }))
          .filter((row) => row.cod),
      },
    }));
}
