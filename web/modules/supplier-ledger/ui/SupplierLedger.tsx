import type { CSSProperties, MouseEvent } from 'react';
import { formatAmount } from '../../../shared/domain/money.js';
import type { LedgerKpis, LedgerRow, RowTone, TitleTone, Tone } from '../domain/ledger.js';

export interface SupplierLedgerPort {
  edit(button: HTMLElement): void;
  toPayables(button: HTMLElement): void;
  returned(button: HTMLElement): void;
  undoReturn(button: HTMLElement): void;
  remove(button: HTMLElement): void;
  retry(button: HTMLElement): void;
}

const BADGE: Record<Tone, [string, string]> = {
  ok: ['#e8f5e9', '#1a5e2a'],
  warn: ['#fff3cd', '#856404'],
  due: ['#fdecea', '#c0392b'],
  info: ['#e3f2fd', '#1565c0'],
};
const TITLE: Record<TitleTone, string> = {
  debt: '#c0392b',
  balance: '#856404',
  credit: '#27ae60',
  returned: '#1565c0',
  payment: '#2980b9',
  cheque: '#8e44ad',
};
const ROW: Record<RowTone, string> = {
  purchase: '#fff8f0',
  cheque: '#f9f0ff',
  balance: '#fffde7',
  credit: '#f0fff4',
};
const BLUE = '#2980b9';
const RED = '#c0392b';
const GREEN = '#27ae60';
const cell: CSSProperties = { padding: '8px 10px' };
const button = (background: string, extra: CSSProperties = {}): CSSProperties => ({
  background,
  color: '#fff',
  border: 'none',
  borderRadius: 5,
  padding: '3px 8px',
  cursor: 'pointer',
  fontSize: '.8rem',
  ...extra,
});
const money = (value: number): string => 'R$ ' + formatAmount(value);
const press = (action: (button: HTMLElement) => void) => (event: MouseEvent<HTMLButtonElement>) =>
  action(event.currentTarget);

function Row({
  row,
  supplier,
  port,
}: {
  row: LedgerRow;
  supplier: { cod: string; nome: string };
  port: SupplierLedgerPort;
}) {
  const [background, color] = BADGE[row.badge.tone];
  const tone = row.balance > 0 ? BLUE : row.balance < 0 ? RED : GREEN;
  const owner =
    row.balance > 0 ? (
      <span style={{ color: BLUE, fontWeight: 700 }}>🔵 você deve</span>
    ) : row.balance < 0 ? (
      <span style={{ color: RED, fontWeight: 700 }}>🔴 {(supplier.nome || 'fornecedor') + ' te deve'}</span>
    ) : (
      <span style={{ color: GREEN, fontWeight: 700 }}>✔️ quitado</span>
    );
  const { actions } = row;
  return (
    <tr style={{ background: ROW[row.tone], borderBottom: '2px solid #e8e8e8', verticalAlign: 'top' }}>
      <td style={{ ...cell, whiteSpace: 'nowrap', fontSize: '.8rem', color: '#555' }}>{row.date}</td>
      <td style={cell}>
        <span
          style={{
            background,
            color,
            padding: '1px 6px',
            borderRadius: 4,
            fontSize: '.72rem',
            fontWeight: 700,
          }}
        >
          {row.badge.label}
        </span>
      </td>
      <td style={cell}>
        <div style={{ fontWeight: 700, color: TITLE[row.titleTone] }}>{row.title}</div>
        {row.detail ? (
          <div style={{ fontSize: '.76rem', color: row.muted ? '#888' : '#555', marginTop: 2 }}>
            {row.detail}
          </div>
        ) : null}
      </td>
      <td style={{ ...cell, textAlign: 'right', fontWeight: 700, color: row.debit ? RED : GREEN }}>
        {(row.debit ? '+ ' : '- ') + money(row.amount)}
      </td>
      <td style={{ ...cell, textAlign: 'right', fontWeight: 800, color: tone, whiteSpace: 'nowrap' }}>
        <span style={{ fontWeight: 800, color: tone }}>{money(Math.abs(row.balance))}</span>
        <div style={{ fontSize: '.7rem', marginTop: 2, fontWeight: 400 }}>{owner}</div>
      </td>
      <td data-ff-actions="" style={{ padding: '6px 8px', textAlign: 'center', whiteSpace: 'nowrap' }}>
        {actions.returned != null ? (
          <button
            type="button"
            data-forn={supplier.cod}
            data-cod={actions.returned}
            title="O fornecedor devolveu o dinheiro deste adiantamento"
            style={button('#1565c0', { marginRight: 4 })}
            onClick={press(port.returned)}
          >
            ↩ Devolvido
          </button>
        ) : null}
        {actions.undoReturn != null ? (
          <button
            type="button"
            data-forn={supplier.cod}
            data-cod={actions.undoReturn}
            title="Desfazer o registro desta devolução"
            style={button('#fff', { color: '#1565c0', border: '1px solid #1565c0', marginRight: 4 })}
            onClick={press(port.undoReturn)}
          >
            Desfazer
          </button>
        ) : null}
        {actions.edit ? (
          <button
            type="button"
            data-tipo={actions.edit.type}
            data-id={actions.edit.id}
            data-forn={supplier.cod}
            style={button(BLUE, { marginRight: 3 })}
            onClick={press(port.edit)}
          >
            ✏ Editar
          </button>
        ) : null}
        {actions.toPayables ? (
          <button
            type="button"
            data-forn={supplier.cod}
            style={button('#8a6d0b', { marginRight: 3 })}
            onClick={press(port.toPayables)}
          >
            Levar para Contas a Pagar
          </button>
        ) : null}
        {actions.remove ? (
          <button
            type="button"
            data-tipo={actions.remove.type}
            data-id={actions.remove.id}
            data-forn={supplier.cod}
            style={button('#e74c3c')}
            onClick={press(port.remove)}
          >
            🗑 Excluir
          </button>
        ) : null}
      </td>
    </tr>
  );
}

export function SupplierLedgerRows({
  rows,
  supplier,
  port,
  version,
}: {
  rows: LedgerRow[];
  supplier: { cod: string; nome: string };
  port: SupplierLedgerPort;
  version: number;
}) {
  if (!rows.length)
    return (
      <tr key={version}>
        <td colSpan={6} style={{ textAlign: 'center', padding: 20, color: '#aaa' }}>
          Nenhuma movimentação encontrada.
        </td>
      </tr>
    );
  return (
    <>
      {rows.map((row, index) => (
        <Row key={`${version}-${index}`} row={row} supplier={supplier} port={port} />
      ))}
    </>
  );
}

export function SupplierLedgerNotice({
  message,
  retry,
  error,
  port,
  version,
}: {
  message: string;
  retry: string;
  error: boolean;
  port: SupplierLedgerPort;
  version: number;
}) {
  return (
    <tr key={version}>
      <td colSpan={6} style={{ padding: 16, textAlign: 'center', color: error ? RED : '#666' }}>
        {message}
        {retry ? (
          <>
            {' '}
            <button type="button" className="btn-edit" data-cod={retry} onClick={press(port.retry)}>
              Tentar de novo
            </button>
          </>
        ) : null}
      </td>
    </tr>
  );
}

function Kpi({
  label,
  value,
  color,
  background,
}: {
  label: string;
  value: string;
  color: string;
  background: string;
}) {
  return (
    <div
      style={{
        background,
        borderRadius: 7,
        padding: '8px 12px',
        textAlign: 'center',
        borderLeft: `3px solid ${color}`,
      }}
    >
      <div data-kpi-label="" style={{ fontSize: '.7rem', color: '#888', fontWeight: 700 }}>
        {label}
      </div>
      <div data-kpi-value="" style={{ fontWeight: 800, color: color === '#888' ? '#555' : color }}>
        {value}
      </div>
    </div>
  );
}

export function SupplierLedgerKpis({ kpis }: { kpis: LedgerKpis }) {
  const balance = kpis.balance;
  const color = balance > 0 ? BLUE : balance < 0 ? RED : GREEN;
  const background = balance > 0 ? '#e8f0fe' : balance < 0 ? '#fff0f0' : '#e8f5e9';
  const owed =
    balance > 0
      ? money(balance) + ' a pagar'
      : balance < 0
        ? 'Forn. deve ' + money(Math.abs(balance))
        : 'Quitado';
  return (
    <>
      <Kpi
        label={kpis.otherDebts ? 'COMPRAS E DÍVIDAS' : 'TOTAL COMPRADO'}
        value={money(kpis.bought)}
        color="#e67e22"
        background="#fff8f0"
      />
      <Kpi label="TOTAL PAGO" value={money(kpis.paid)} color={GREEN} background="#f0fff4" />
      <Kpi
        label={kpis.until ? 'SALDO EM ' + kpis.until : 'SALDO ATUAL'}
        value={owed}
        color={color}
        background={background}
      />
      <Kpi label="MOVIMENTAÇÕES" value={`${kpis.count} reg.`} color="#888" background="#f5f5f5" />
    </>
  );
}
