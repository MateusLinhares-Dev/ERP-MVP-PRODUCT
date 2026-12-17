import { useEffect, useRef, useState } from 'react';
import { Pager, pageOf } from '../../../shared/ui/Pager.js';
import { brDate, filterAdvances, isSettled, money } from '../domain/advance-list.js';
import type { AdvanceRow } from '../domain/advance-list.js';

export interface AdvanceListPort {
  edit(supplier: string, code: string): void;
  remove(button: HTMLElement): void;
  setCompany(supplier: string, code: string, company: string): void;
}

const text = (value: unknown): string => (value == null ? '' : String(value));

function CompanyInput({ row, color, port }: { row: AdvanceRow; color: string; port: AdvanceListPort }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = ref.current;
    if (!input) return undefined;
    const changed = () => port.setCompany(row.fornCod, text(row.cod), input.value);
    input.addEventListener('change', changed);
    return () => input.removeEventListener('change', changed);
  }, [port, row.fornCod, row.cod]);
  return (
    <input
      ref={ref}
      list="dlist-empresas"
      defaultValue={text(row.empresa)}
      placeholder="De quem veio?"
      aria-label={`Empresa do adiantamento ${text(row.cod)}`}
      className="erp-adt-company"
      style={{ color }}
    />
  );
}

function Notes({ value }: { value: unknown }) {
  const note = text(value);
  if (!note) return <>—</>;
  return (
    <span title={note} className="erp-adt-note">
      📝 {note.length > 30 ? note.slice(0, 30) + '…' : note}
    </span>
  );
}

export function AdvanceList({
  rows,
  colors,
  port,
}: {
  rows: AdvanceRow[];
  colors: Record<string, string>;
  port: AdvanceListPort;
}) {
  const [query, setQuery] = useState('');
  const [bank, setBank] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const filtered = filterAdvances(rows, query, bank);
  const current = pageOf(filtered, page, size);
  const search = (next: () => void) => {
    next();
    setPage(1);
  };
  const empty = !rows.length
    ? 'Nenhum adiantamento lançado ainda'
    : !filtered.length
      ? `Nenhum adiantamento encontrado para "${[query.trim(), bank.trim()].filter(Boolean).join(' / ')}"`
      : '';
  return (
    <div className="erp-adt-list">
      <div className="erp-adt-filters">
        <input
          id="erp-adt-busca"
          type="search"
          value={query}
          placeholder="🔍 Buscar fornecedor, código, compra ou obs..."
          aria-label="Buscar adiantamento"
          onChange={(event) => search(() => setQuery(event.target.value))}
        />
        <input
          id="erp-adt-banco"
          type="search"
          value={bank}
          placeholder="🏦 Buscar banco..."
          aria-label="Buscar banco de saída"
          onChange={(event) => search(() => setBank(event.target.value))}
        />
        <button
          type="button"
          className="erp-adt-clear"
          onClick={() =>
            search(() => {
              setQuery('');
              setBank('');
            })
          }
        >
          ✖ Limpar
        </button>
        <span className="erp-adt-count">
          {filtered.length === rows.length
            ? `${rows.length} adiantamento${rows.length !== 1 ? 's' : ''}`
            : `${filtered.length} de ${rows.length} adiantamentos`}
        </span>
      </div>
      <Pager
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
      <div className="erp-adt-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Cód.</th>
              <th>Data</th>
              <th>Fornecedor</th>
              <th>Valor R$</th>
              <th>Forma Pgto</th>
              <th>Banco Saída</th>
              <th>Empresa</th>
              <th>Compra relacionada</th>
              <th>Status</th>
              <th>Obs.</th>
              <th aria-label="Ações"></th>
            </tr>
          </thead>
          <tbody id="erp-adt-rows">
            {empty ? (
              <tr>
                <td colSpan={11} className="erp-adt-empty">
                  {empty}
                </td>
              </tr>
            ) : (
              current.rows.map((row) => (
                <tr
                  key={`${row.fornCod}:${text(row.cod)}`}
                  className={isSettled(row) ? 'erp-adt-settled' : undefined}
                  data-cod={text(row.cod)}
                >
                  <td>{text(row.cod)}</td>
                  <td>{brDate(row.data) || '—'}</td>
                  <td>
                    <b>{row.fornNome}</b>
                  </td>
                  <td className="erp-adt-value">{money(row.valor)}</td>
                  <td>{text(row.forma) || '—'}</td>
                  <td className="erp-adt-small">{text(row.bancoNome) || '—'}</td>
                  <td>
                    <CompanyInput
                      key={text(row.empresa)}
                      row={row}
                      color={colors[text(row.empresa)] ?? '#555'}
                      port={port}
                    />
                  </td>
                  <td>{text(row.ticket) || '—'}</td>
                  <td>
                    <span className={`b ${isSettled(row) ? 'b-pago' : 'b-pend'}`}>{text(row.status)}</span>
                  </td>
                  <td className="erp-adt-notes">
                    <Notes value={row.obs} />
                  </td>
                  <td className="erp-adt-actions">
                    <button
                      type="button"
                      className="btn-edit"
                      title="Editar"
                      onClick={() => port.edit(row.fornCod || row.fornNome, text(row.cod))}
                    >
                      ✏️
                    </button>
                    <button
                      type="button"
                      className="btn-edit-danger"
                      title="Excluir"
                      data-forn={row.fornNome}
                      data-cod={text(row.cod)}
                      onClick={(event) => port.remove(event.currentTarget)}
                    >
                      🗑️
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
