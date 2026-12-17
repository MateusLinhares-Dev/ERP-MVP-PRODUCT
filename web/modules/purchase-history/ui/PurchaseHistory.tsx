import { useMemo, useState } from 'react';
import { toBRDate } from '../../../shared/domain/dates.js';
import { formatAmount, formatQuantity } from '../../../shared/domain/money.js';
import { Pager, pageOf } from '../../../shared/ui/Pager.js';
import { EMPTY_FILTER, filterRows, supplierNames, totalsOf } from '../domain/history.js';
import type { HistoryFilter, PurchaseRow, StatusFilter, SupplierCredit } from '../domain/history.js';
import type { PurchaseHistoryPort } from './ports.js';

interface PurchaseHistoryProps {
  rows: PurchaseRow[];
  credits: SupplierCredit[];
  port: PurchaseHistoryPort;
}

const money = (value: number): string => 'R$ ' + formatAmount(value);

function statusBadge(row: PurchaseRow) {
  if (row.status === 'Aguard. Preço') return <span className="b b-pendente">Aguard. Preço</span>;
  if (row.status === 'Consolidado') return <span className="b erp-purchase-consolidated">Consolidado</span>;
  if (row.paid) return <span className="b b-pago">Quitado</span>;
  return <span className="b b-pendente">Pendente</span>;
}

function balanceCell(row: PurchaseRow) {
  if (row.balance === null) return <span className="erp-purchase-muted">—</span>;
  if (row.balance < 0)
    return (
      <>
        <span className="erp-purchase-owes">⚠️ FORN. DEVE</span> {money(Math.abs(row.balance))}
      </>
    );
  if (row.paid) return <span className="erp-purchase-settled">✅ Quitado</span>;
  return <b className="erp-purchase-due">{money(row.balance)}</b>;
}

function advanceCell(row: PurchaseRow) {
  if (row.advance === null) return '—';
  const surplus = row.advanceOriginal - row.advance;
  const title =
    surplus > 0.005
      ? `Adiantamento original ${money(row.advanceOriginal)}; excedente de ${money(surplus)} registrado como saldo do fornecedor`
      : 'Valor efetivamente aplicado';
  return <span title={title}>{money(row.advance)}</span>;
}

export function PurchaseHistory({ rows, credits, port }: PurchaseHistoryProps) {
  const [filter, setFilter] = useState<HistoryFilter>(EMPTY_FILTER);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const filtered = useMemo(() => filterRows(rows, filter), [rows, filter]);
  const suppliers = useMemo(() => supplierNames(rows), [rows]);
  const totals = totalsOf(filtered);
  const current = pageOf(filtered, page, size);
  const shownCredits = filter.status === 'pago' ? [] : credits;
  const set = (patch: Partial<HistoryFilter>) => {
    setFilter({ ...filter, ...patch });
    setPage(1);
  };

  return (
    <div className="erp-purchase-history">
      <div className="erp-purchase-filters">
        <label>
          <span>Status:</span>
          <select
            id="filt-compra-status"
            value={filter.status}
            onChange={(event) => set({ status: event.target.value as StatusFilter })}
          >
            <option value="todos">Todos</option>
            <option value="pendente">Pendentes</option>
            <option value="pago">Quitados</option>
          </select>
        </label>
        <label>
          <span>Fornecedor:</span>
          <input
            id="filt-compra-forn"
            list="filt-compra-forn-list"
            placeholder="🔍 Digite o nome..."
            autoComplete="off"
            value={filter.supplier}
            onChange={(event) => set({ supplier: event.target.value })}
          />
          <datalist id="filt-compra-forn-list">
            {suppliers.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>
        <label>
          <span>De:</span>
          <input
            id="filt-compra-de"
            type="date"
            value={filter.from}
            onChange={(event) => set({ from: event.target.value })}
          />
        </label>
        <label>
          <span>Até:</span>
          <input
            id="filt-compra-ate"
            type="date"
            value={filter.to}
            onChange={(event) => set({ to: event.target.value })}
          />
        </label>
        <button type="button" className="erp-purchase-clear" onClick={() => set(EMPTY_FILTER)}>
          ✕ Limpar
        </button>
        <span id="filt-compra-count" className="erp-purchase-count">
          {filtered.length} registro{filtered.length !== 1 ? 's' : ''}
        </span>
      </div>
      <Pager
        alwaysShow
        total={filtered.length}
        page={current.page}
        pages={current.pages}
        size={size}
        onPage={setPage}
        onSize={(next) => {
          setSize(next);
          setPage(1);
        }}
      />
      <div className="erp-purchase-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Ticket</th>
              <th>Data</th>
              <th>Fornecedor</th>
              <th>Peso Liq. (kg)</th>
              <th>Total R$</th>
              <th>Adiantamento R$</th>
              <th>Saldo</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody id="tb-compras">
            {!filtered.length && !shownCredits.length ? (
              <tr>
                <td colSpan={9} className="erp-purchase-empty">
                  Nenhum registro encontrado
                </td>
              </tr>
            ) : null}
            {current.rows.map((row) => (
              <tr key={row.key} data-ticket={row.key} className={row.paid ? 'erp-purchase-paid' : undefined}>
                <td>
                  <b>{row.ticket}</b>
                </td>
                <td>{toBRDate(row.date) || row.date || '—'}</td>
                <td
                  className="erp-purchase-link"
                  title="Editar pedido na aba Lançamento"
                  onClick={() => port.edit(row.key)}
                >
                  {row.supplier}
                </td>
                <td>{formatQuantity(row.kg)} kg</td>
                <td
                  className="erp-purchase-link"
                  title="Editar pedido na aba Lançamento"
                  onClick={() => port.edit(row.key)}
                >
                  {row.total === null ? '—' : money(row.total)}
                </td>
                <td>{advanceCell(row)}</td>
                <td className="erp-purchase-balance">{balanceCell(row)}</td>
                <td>{statusBadge(row)}</td>
                <td className="erp-purchase-actions">
                  {row.paid ? (
                    row.manualPaid ? (
                      <button
                        type="button"
                        className="erp-purchase-unmark"
                        title="Desfazer marcação manual de pago"
                        onClick={() => port.unmarkPaid(row.key)}
                      >
                        ↩️
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="erp-purchase-reopen"
                        title="Reabrir o formulário de edição sem estornar adiantamentos ou PIX"
                        onClick={() => port.edit(row.key)}
                      >
                        ↩ Reabrir edição
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      className="erp-purchase-pay"
                      data-ticket={row.ticket}
                      title="Abrir a baixa financeira deste ticket em Contas a Pagar"
                      onClick={() => port.pay(row.ticket)}
                    >
                      💳 Pagar
                    </button>
                  )}
                  <button
                    type="button"
                    className="erp-purchase-edit"
                    title="Editar pedido completo na aba Lançamento"
                    onClick={() => port.edit(row.key)}
                  >
                    ✏️
                  </button>
                  <button
                    type="button"
                    className="btn-edit-danger"
                    title="Excluir entrada"
                    onClick={() => port.remove(row.key)}
                  >
                    🗑️
                  </button>
                  <button
                    type="button"
                    className="phase1-purchase-pdf"
                    title="PDF da compra"
                    onClick={() => port.print(row.key)}
                  >
                    📄
                  </button>
                </td>
              </tr>
            ))}
            {shownCredits.length ? (
              <tr className="erp-purchase-credit-head">
                <td colSpan={9}>
                  ⚠️ FORNECEDORES COM SALDO NEGATIVO (CRÉDITO A DESCONTAR NA PRÓXIMA COMPRA)
                </td>
              </tr>
            ) : null}
            {shownCredits.map((credit) => (
              <tr key={'credit-' + credit.code} className="erp-purchase-credit">
                <td>
                  <b>⚠️ {credit.code}</b>
                </td>
                <td>{toBRDate(credit.date) || '—'}</td>
                <td className="erp-purchase-credit-name">{credit.supplier}</td>
                <td colSpan={2} className="erp-purchase-credit-note">
                  SALDO DEVEDOR da carga anterior{credit.note ? ' – ' + credit.note : ''}
                </td>
                <td>—</td>
                <td className="erp-purchase-credit-amount">{money(credit.amount)}</td>
                <td>
                  <span className="erp-purchase-credit-badge">⚠️ SALDO DEVEDOR</span>
                </td>
                <td></td>
              </tr>
            ))}
            {filtered.length ? (
              <tr className="erp-purchase-total">
                <td colSpan={3}>
                  📊 TOTAL ({totals.count} ticket{totals.count !== 1 ? 's' : ''})
                </td>
                <td>{formatQuantity(totals.kg)} kg</td>
                <td className="erp-purchase-total-value">{money(totals.total)}</td>
                <td className="erp-purchase-total-advance">{money(totals.advance)}</td>
                <td className="erp-purchase-total-balance">{money(totals.balance)}</td>
                <td colSpan={2}></td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
