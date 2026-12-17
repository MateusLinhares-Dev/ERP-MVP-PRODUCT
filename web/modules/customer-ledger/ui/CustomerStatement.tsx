import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { toBRDate } from '../../../shared/domain/dates.js';
import {
  amountBR,
  clientChips,
  filterChips,
  KIND_LABEL,
  kgText,
  money,
  showDate,
  standingOf,
  statementOf,
  summaryOf,
  viewOf,
} from '../domain/statement.js';
import type { MoveKind, StatementFilter, StatementInput, StatementRow } from '../domain/statement.js';

export interface BarterBalance {
  forPurchaseCents?: number;
  forSaleCents?: number;
  sales?: string[];
  purchases?: string[];
}

export interface CustomerStatementPort {
  select(client: string): void;
  quickSale(client: string): void;
  receive(client: string): void;
  fullSale(client: string): void;
  advance(client: string): void;
  cheque(client: string): void;
  receiveSale(client: string, saleId: string): void;
  editPayment(paymentId: string): void;
  reversePayment(paymentId: string): void;
  barter(client: string): Promise<BarterBalance | null>;
  print(client: string, filter: StatementFilter): void;
  share(client: string, filter: StatementFilter): void;
}

const PILL: Record<MoveKind, [string, string]> = {
  venda: ['#fdecea', '#c0392b'],
  adt: ['#e8f5e9', '#1a5e2a'],
  cheq: ['#f3e9fb', '#6a1b9a'],
  pag: ['#e3f0fb', '#1565c0'],
  lanc: ['#fff8e1', '#8a6d0b'],
  ini: ['#eef2f7', '#34495e'],
};

const KIND_OPTIONS: Array<[string, string]> = [
  ['', 'Todas as movimentações'],
  ['venda', 'Vendas'],
  ['adiantamento', 'Adiantamentos'],
  ['cheque', 'Cheques'],
  ['pagamento', 'Pagamentos'],
];

const EMPTY_FILTER: StatementFilter = { search: '', kind: '', from: '', to: '' };

const kpiCard = (background: string): CSSProperties => ({
  borderRadius: 10,
  padding: '12px 14px',
  color: '#fff',
  background,
});
const kpiLabel: CSSProperties = { fontSize: '.72rem', opacity: 0.9, textTransform: 'uppercase' };
const kpiValue: CSSProperties = { fontSize: '1.25rem', fontWeight: 800, marginTop: 3 };
const right: CSSProperties = { textAlign: 'right' };

const balanceStyle = (value: number): CSSProperties =>
  value > 0.009
    ? { ...right, color: '#c0392b', fontWeight: 800 }
    : value < -0.009
      ? { ...right, color: '#1a5e2a', fontWeight: 800 }
      : { ...right, fontWeight: 800 };

function KindPill({ kind }: { kind: MoveKind }) {
  const [background, color] = PILL[kind];
  return (
    <span className="fc-tipo" style={{ background, color }}>
      {KIND_LABEL[kind]}
    </span>
  );
}

function StatementLine({
  row,
  client,
  port,
}: {
  row: StatementRow;
  client: string;
  port: CustomerStatementPort;
}) {
  return (
    <tr>
      <td>{showDate(row.date)}</td>
      <td>
        <KindPill kind={row.kind} />
      </td>
      <td style={{ fontSize: '.83rem' }}>
        {row.text}
        {row.saleOpen == null ? null : row.saleOpen > 0.009 ? (
          <>
            {' '}
            <span className="fc-pill fc-pill-aberta">em aberto R$ {amountBR(row.saleOpen)}</span>
          </>
        ) : (
          <>
            {' '}
            <span className="fc-pill fc-pill-paga">pago</span>
          </>
        )}
        {row.kg ? <span className="fc-kg"> ({kgText(row.kg)} kg)</span> : null}
      </td>
      <td style={right}>{row.debit ? <span className="fc-deb">{money(row.debit)}</span> : '—'}</td>
      <td style={right}>{row.credit ? <span className="fc-cred">{money(row.credit)}</span> : '—'}</td>
      <td style={balanceStyle(row.balance)}>{money(row.balance)}</td>
      <td className="fc-acoes">
        {row.receiveSale ? (
          <button
            type="button"
            className="fc-acao fc-acao-receb"
            title="Dar baixa nesta venda: escolher data, forma e banco"
            onClick={() => port.receiveSale(client, row.receiveSale)}
          >
            ✔ Recebido
          </button>
        ) : null}
        {row.payment ? (
          <>
            <button
              type="button"
              className="fc-acao fc-acao-editar"
              title="Corrigir data, forma, banco ou dados dos cheques deste pagamento, sem estornar"
              aria-label="Corrigir pagamento"
              onClick={() => port.editPayment(row.payment)}
            >
              ✏️
            </button>{' '}
            <button
              type="button"
              className="fc-acao fc-acao-estorno"
              title="Desfaz este pagamento: as vendas voltam a ficar em aberto, sai do banco e o crédito some"
              onClick={() => port.reversePayment(row.payment)}
            >
              ↩ Estornar
            </button>
          </>
        ) : null}
      </td>
    </tr>
  );
}

function Standing({ balance }: { balance: number }) {
  const standing = standingOf(balance);
  if (standing === 'quitado')
    return <span className="fc-situacao-badge fc-situacao-ok">✅ Cliente QUITADO</span>;
  if (standing === 'deve')
    return <span className="fc-situacao-badge fc-situacao-deve">🔴 Cliente DEVE {money(balance)}</span>;
  return (
    <span className="fc-situacao-badge fc-situacao-ok">🟢 Cliente tem CRÉDITO de {money(-balance)}</span>
  );
}

function BarterNotice({
  client,
  version,
  port,
}: {
  client: string;
  version: number;
  port: CustomerStatementPort;
}) {
  const [notice, setNotice] = useState<{ client: string; lines: ReactNode[] }>({ client: '', lines: [] });
  useEffect(() => {
    let alive = true;
    port
      .barter(client)
      .then((balance) => {
        if (!alive) return;
        const lines: ReactNode[] = [];
        const purchase = Number(balance?.forPurchaseCents ?? 0);
        const sale = Number(balance?.forSaleCents ?? 0);
        if (purchase > 0)
          lines.push(
            <div key="compra">
              <b>Permuta pendente:</b> {client} deve {money(purchase / 100)} em material
              {balance?.sales?.length ? ' (venda ' + balance.sales.join(', ') + ')' : ''}. Na próxima compra
              dele, use o botão de permuta para abater.
            </div>,
          );
        if (sale > 0)
          lines.push(
            <div key="venda">
              <b>Permuta a favor do cliente:</b> {client} tem {money(sale / 100)} de permuta
              {balance?.purchases?.length ? ' da compra ' + balance.purchases.join(', ') : ''} para abater na
              próxima venda.
            </div>,
          );
        setNotice({ client, lines });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [client, version, port]);
  const lines = notice.client === client ? notice.lines : [];
  if (!lines.length) return null;
  return (
    <div id="fc-permuta" className="erp-permuta-aviso">
      {lines}
    </div>
  );
}

export function CustomerStatementView({
  input,
  ready,
  selected,
  version,
  port,
}: {
  input: StatementInput;
  ready: boolean;
  selected: string;
  version: number;
  port: CustomerStatementPort;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StatementFilter>(EMPTY_FILTER);
  const chips = useMemo(() => clientChips(input), [input]);
  const shown = useMemo(() => filterChips(chips, query), [chips, query]);
  const client = chips.some((chip) => chip.name === selected) ? selected : '';
  const statement = useMemo(() => (client ? statementOf(input, client) : null), [input, client]);
  const view = useMemo(() => (statement ? viewOf(statement, filter) : null), [statement, filter]);
  const change = (patch: Partial<StatementFilter>) => setFilter((current) => ({ ...current, ...patch }));
  const standing = statement ? standingOf(statement.balance) : 'quitado';
  const filtered = Boolean(filter.search || filter.kind || filter.from || filter.to);

  return (
    <>
      <div style={{ marginBottom: 12 }}>
        <input
          id="fc-cli-busca"
          placeholder="🔍 Buscar cliente..."
          autoComplete="off"
          aria-label="Buscar cliente"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div id="fc-cli-box">
          {!shown.length ? (
            <span className="fc-chips-vazio">
              {ready || chips.length ? 'Nenhum cliente encontrado.' : 'Sincronizando histórico financeiro...'}
            </span>
          ) : (
            shown.map((chip) => (
              <button
                type="button"
                key={chip.name}
                className={'fc-chip' + (chip.name === client ? ' fc-chip-ativo' : '')}
                aria-pressed={chip.name === client}
                title={
                  chip.historical
                    ? 'Sem cadastro ativo: histórico financeiro preservado'
                    : 'Cliente cadastrado'
                }
                onClick={() => port.select(chip.name)}
              >
                {chip.historical ? '⚠️ Histórico: ' : ''}
                {chip.name}
              </button>
            ))
          )}
        </div>
      </div>

      {statement && view ? (
        <>
          <div
            id="fk-kpis"
            style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 10, marginBottom: 16 }}
          >
            <div style={kpiCard('#1565c0')}>
              <div style={kpiLabel}>Total Vendido (kg)</div>
              <div style={kpiValue} id="fc-k-kg">
                {kgText(statement.kg)} kg
              </div>
            </div>
            <div style={kpiCard('#c0392b')}>
              <div style={kpiLabel}>Total Vendido (R$)</div>
              <div style={kpiValue} id="fc-k-deb">
                {money(statement.debit)}
              </div>
            </div>
            <div style={kpiCard('#1a5e2a')}>
              <div style={kpiLabel}>Total Recebido (R$)</div>
              <div style={kpiValue} id="fc-k-cred">
                {money(statement.credit)}
              </div>
            </div>
            <div style={kpiCard('#8a6d0b')}>
              <div style={kpiLabel}>Saldo Atual</div>
              <div style={kpiValue} id="fc-k-saldo">
                {money(statement.balance)}
              </div>
              <div style={{ fontSize: '.72rem', opacity: 0.9 }} id="fc-k-sit">
                {standing === 'quitado' ? 'Quitado' : standing === 'deve' ? 'A receber' : 'Crédito a favor'}
              </div>
            </div>
          </div>

          <div id="fc-lancar" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
            <button
              type="button"
              title="Lança a venda com material, peso e preço: sai do estoque, entra em Vendas e em Contas a Receber"
              onClick={() => port.quickSale(client)}
            >
              ⚡ Venda rápida
            </button>
            <button
              type="button"
              title="Recebe um valor e dá baixa nas vendas em aberto, da mais antiga para a mais nova"
              onClick={() => port.receive(client)}
            >
              💵 Receber pagamento
            </button>
            <button type="button" onClick={() => port.fullSale(client)}>
              Venda completa (tela Vendas)
            </button>
            <button type="button" onClick={() => port.advance(client)}>
              ➕ Adiantamento (crédito)
            </button>
            <button type="button" onClick={() => port.cheque(client)}>
              ➕ Cheque (crédito)
            </button>
          </div>

          <div
            id="fc-extrato-card"
            style={{ background: '#fff', border: '1px solid #d9e4dd', borderRadius: 12 }}
          >
            <div style={{ fontWeight: 800, color: '#1a3a2a' }}>
              📋 Extrato do cliente —{' '}
              <span id="fc-cli-nome" style={{ color: '#1a5e2a' }}>
                {client}
              </span>
            </div>
            <div className="fc-periodo">
              <label>
                De
                <input
                  type="date"
                  value={filter.from}
                  onChange={(event) => change({ from: event.target.value })}
                />
              </label>
              <label>
                Até
                <input
                  type="date"
                  value={filter.to}
                  onChange={(event) => change({ to: event.target.value })}
                />
              </label>
              {filter.from || filter.to ? (
                <button type="button" className="fc-limpar" onClick={() => change({ from: '', to: '' })}>
                  Limpar período
                </button>
              ) : null}
              <button type="button" onClick={() => port.print(client, filter)}>
                📄 PDF
              </button>
              <button type="button" className="whatsapp" onClick={() => port.share(client, filter)}>
                📱 WhatsApp
              </button>
            </div>
            <div className="erp-ledger-toolbar">
              <input
                type="search"
                placeholder="Buscar movimentação"
                aria-label="Buscar movimentação"
                value={filter.search}
                onChange={(event) => change({ search: event.target.value })}
              />
              <select
                aria-label="Filtrar tipo de movimentação"
                value={filter.kind}
                onChange={(event) => change({ kind: event.target.value })}
              >
                {KIND_OPTIONS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <span className="erp-data-count" aria-live="polite">
                {view.total ? `${view.rows.length} de ${view.total} lançamentos` : ''}
              </span>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Tipo</th>
                    <th>Descrição</th>
                    <th style={right}>Débito (venda)</th>
                    <th style={right}>Crédito (recebido)</th>
                    <th style={right}>Saldo</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody id="fc-extrato">
                  {view.opening ? (
                    <tr className="fc-linha-anterior">
                      <td>{toBRDate(view.opening.date)}</td>
                      <td>
                        <span className="fc-tipo" style={{ background: '#eef2f7', color: '#34495e' }}>
                          Anterior
                        </span>
                      </td>
                      <td style={{ fontSize: '.83rem' }}>
                        Saldo anterior a {toBRDate(view.opening.date)} — tudo o que aconteceu antes do período
                      </td>
                      <td style={right}>—</td>
                      <td style={right}>—</td>
                      <td style={balanceStyle(view.opening.balance)}>{money(view.opening.balance)}</td>
                      <td></td>
                    </tr>
                  ) : null}
                  {view.rows.map((row, index) => (
                    <StatementLine key={row.order + ':' + index} row={row} client={client} port={port} />
                  ))}
                  {!view.rows.length ? (
                    <tr>
                      <td colSpan={7} className="fc-extrato-vazio">
                        {statement.rows.length
                          ? filtered
                            ? 'Nenhum lançamento com esse filtro.'
                            : 'Nenhum lançamento para este cliente ainda.'
                          : 'Nenhum lançamento para este cliente ainda.'}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <div id="fc-situacao" style={{ marginTop: 12 }}>
              <Standing balance={statement.balance} />
            </div>
            <BarterNotice client={client} version={version} port={port} />
          </div>
        </>
      ) : (
        <div id="fc-vazio" style={{ color: '#999', textAlign: 'center', padding: 24 }}>
          Escolha um cliente acima para ver a ficha.
        </div>
      )}
    </>
  );
}

export function CustomerSummaryView({
  input,
  open,
}: {
  input: StatementInput;
  open: (client: string) => void;
}) {
  const summary = useMemo(() => summaryOf(input), [input]);
  return (
    <div className="tcard">
      <div className="tcard-hdr">
        <div className="tcard-title">📊 Resumo por cliente</div>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              <th>Cliente</th>
              <th style={right}>Qtd (kg)</th>
              <th style={right}>Vendido R$</th>
              <th style={right}>Recebido R$</th>
              <th style={right}>Saldo R$</th>
              <th>Situação</th>
            </tr>
          </thead>
          <tbody id="fc-resumo">
            {summary.rows.length ? (
              summary.rows.map((row) => {
                const standing = standingOf(row.balance);
                return (
                  <tr key={row.client}>
                    <td>
                      <button type="button" className="fc-resumo-cliente" onClick={() => open(row.client)}>
                        {row.historical ? '⚠️ Histórico sem cadastro: ' : ''}
                        {row.client}
                      </button>
                    </td>
                    <td style={right}>{kgText(row.kg)}</td>
                    <td style={{ ...right, color: '#c0392b' }}>{money(row.debit)}</td>
                    <td style={{ ...right, color: '#1a5e2a' }}>{money(row.credit)}</td>
                    <td style={{ ...balanceStyle(row.balance), fontWeight: 700 }}>{money(row.balance)}</td>
                    <td>
                      {standing === 'quitado' ? (
                        <span className="fc-resumo-ok">✅ Quitado</span>
                      ) : standing === 'deve' ? (
                        <span className="fc-resumo-deve">🔴 Deve</span>
                      ) : (
                        <span className="fc-resumo-ok">🟢 Crédito</span>
                      )}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={6} className="fc-extrato-vazio">
                  Sem movimentação de clientes ainda.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot id="fc-resumo-total">
            <tr className="fc-resumo-total">
              <td>💰 TOTAL GERAL</td>
              <td style={right}>{kgText(summary.kg)}</td>
              <td style={right}>{money(summary.debit)}</td>
              <td style={right}>{money(summary.credit)}</td>
              <td style={right}>{money(summary.balance)}</td>
              <td>—</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
