import { useState } from 'react';
import { balanceNote, brDate, money } from '../domain/advance-list.js';
import type { AdvanceHistory as History, BankCard } from '../domain/advance-list.js';

const text = (value: unknown): string => (value == null ? '' : String(value));

function Card({ card }: { card: BankCard }) {
  const [open, setOpen] = useState(false);
  const late = card.pending.length > 0;
  return (
    <div className={`erp-adt-card${late ? ' erp-adt-card-open' : ''}`}>
      <div className="erp-adt-card-head">
        <b>{card.label}</b>
        <span>
          {card.pending.length} pend · {card.settled.length} quit
        </span>
      </div>
      {late ? <div className="erp-adt-card-pending">⏳ Pendente: {money(card.pendingTotal)}</div> : null}
      {card.pending.map((row, index) => (
        <div key={`p${index}`} className="erp-adt-card-row erp-adt-card-row-open">
          <span className="erp-adt-card-who">
            {row.fornNome} · {brDate(row.data) || '—'}
          </span>
          <span className="erp-adt-card-amount">
            {money(row.valor)}
            {balanceNote(row)}
          </span>
          <span className="erp-adt-card-meta">{text(row.forma) || '—'}</span>
        </div>
      ))}
      {card.settled.length ? (
        <>
          <button
            type="button"
            className="erp-adt-card-toggle"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            ✅ Quitados: {money(card.settledTotal)} ({card.settled.length}) {open ? '▲' : '▼'}
          </button>
          {open ? (
            <div>
              {card.settled.slice(0, 5).map((row, index) => (
                <div key={`q${index}`} className="erp-adt-card-row erp-adt-card-row-done">
                  <span className="erp-adt-card-who">
                    {row.fornNome} · {brDate(row.data) || '—'}
                  </span>
                  <span className="erp-adt-card-amount">{money(row.valor)}</span>
                  <span className="erp-adt-card-meta">{text(row.ticket) || 'quitado'}</span>
                </div>
              ))}
              {card.settled.length > 5 ? (
                <div className="erp-adt-card-more">... e mais {card.settled.length - 5}</div>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export function AdvanceHistory({ history, empty }: { history: History; empty: boolean }) {
  if (empty) return <p className="erp-adt-history-empty">Nenhum adiantamento lançado ainda</p>;
  return (
    <>
      <div className="erp-adt-history-title">💰 Total por Fornecedor</div>
      <div className="erp-adt-table-wrap erp-adt-history-block">
        <table className="erp-adt-totals">
          <thead>
            <tr>
              <th>Fornecedor</th>
              <th className="erp-adt-due">Pendente</th>
              <th className="erp-adt-done">Quitado</th>
              <th className="erp-adt-num">Total Geral</th>
            </tr>
          </thead>
          <tbody>
            {history.suppliers.map((row) => (
              <tr key={row.name}>
                <td className="erp-adt-strong">{row.name}</td>
                <td className="erp-adt-due">{row.pending > 0 ? money(row.pending) : '—'}</td>
                <td className="erp-adt-done">{row.settled > 0 ? money(row.settled) : '—'}</td>
                <td className="erp-adt-num erp-adt-strong">{money(row.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>TOTAL</td>
              <td className="erp-adt-num">{money(history.pending)}</td>
              <td className="erp-adt-num">{money(history.settled)}</td>
              <td className="erp-adt-num">{money(history.pending + history.settled)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="erp-adt-history-title">🏦 Por Banco de Saída</div>
      <div className="erp-adt-cards">
        {history.banks.length ? (
          history.banks.map((card, index) => <Card key={`${index}-${card.label}`} card={card} />)
        ) : (
          <p className="erp-adt-history-empty">—</p>
        )}
      </div>
    </>
  );
}
