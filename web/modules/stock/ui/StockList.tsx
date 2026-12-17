import { useState } from 'react';
import { STATUS_CLASS, STATUS_LABEL, kilos, money, searchStock } from '../domain/stock.js';
import type { StockRow, StockState } from '../domain/stock.js';

export interface StockListPort {
  edit(material: string): void;
  remove(material: string): void;
  retry(): void;
}

export interface StockListProps {
  state: StockState;
  error: string;
  rows: StockRow[];
  canDelete: boolean;
  port: StockListPort;
}

const RIGHT = { textAlign: 'right' } as const;

function Notice({ state, error, port }: Pick<StockListProps, 'state' | 'error' | 'port'>) {
  return (
    <tr>
      <td colSpan={9} style={{ padding: 16, textAlign: 'center', color: '#666' }}>
        {state === 'error' ? (
          <>
            {`Não foi possível carregar as compras e vendas para calcular o estoque: ${error} `}
            <button type="button" className="btn-edit" onClick={() => port.retry()}>
              Tentar de novo
            </button>
          </>
        ) : (
          'Carregando as compras e vendas para calcular o estoque…'
        )}
      </td>
    </tr>
  );
}

function Row({ row, canDelete, port }: { row: StockRow; canDelete: boolean; port: StockListPort }) {
  return (
    <tr data-material={row.material}>
      <td>
        <b>{row.material}</b>
      </td>
      <td style={RIGHT}>{kilos(row.initial)}</td>
      <td style={{ ...RIGHT, color: 'var(--success)' }}>{kilos(row.entries)}</td>
      <td style={{ ...RIGHT, color: 'var(--danger)' }}>{kilos(row.exits)}</td>
      <td style={{ ...RIGHT, fontWeight: 800 }}>{`${kilos(row.balance)} kg`}</td>
      <td style={RIGHT}>{`R$ ${money(row.price)}`}</td>
      <td style={RIGHT}>{`R$ ${money(row.value)}`}</td>
      <td>
        <span className={`b ${STATUS_CLASS[row.status]}`}>{STATUS_LABEL[row.status]}</span>
      </td>
      <td style={{ whiteSpace: 'nowrap' }}>
        <button type="button" className="btn-edit" onClick={() => port.edit(row.material)}>
          ✏️ Editar
        </button>
        {canDelete ? (
          <>
            {' '}
            <button
              type="button"
              className="btn-edit-danger"
              title="Excluir material do cadastro"
              onClick={() => port.remove(row.material)}
            >
              🗑️
            </button>
          </>
        ) : null}
      </td>
    </tr>
  );
}

export function StockList({ state, error, rows, canDelete, port }: StockListProps) {
  const [query, setQuery] = useState('');
  const ready = state === 'ready';
  const visible = ready ? searchStock(rows, query) : [];
  const label = 'Buscar material ou situação';
  return (
    <>
      <div className="erp-data-toolbar">
        <input
          type="search"
          id="erp-search-tb-estoque"
          className="erp-data-search"
          placeholder={label}
          aria-label={label}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <span className="erp-data-count" aria-live="polite">
          {ready && rows.length ? `${visible.length} de ${rows.length} registros` : ''}
        </span>
      </div>
      <table>
        <thead>
          <tr>
            <th>Material</th>
            <th style={RIGHT}>Ini. (kg)</th>
            <th style={RIGHT}>Entradas Auto.</th>
            <th style={RIGHT}>Saídas</th>
            <th style={RIGHT}>Saldo</th>
            <th style={RIGHT}>Preço Venda</th>
            <th style={RIGHT}>Valor Total</th>
            <th>Status</th>
            <th>Ações</th>
          </tr>
        </thead>
        <tbody id="tb-estoque">
          {ready ? (
            visible.map((row) => <Row key={row.material} row={row} canDelete={canDelete} port={port} />)
          ) : (
            <Notice state={state} error={error} port={port} />
          )}
        </tbody>
      </table>
    </>
  );
}
