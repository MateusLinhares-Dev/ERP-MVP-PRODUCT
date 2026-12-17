import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Pager, pageOf } from '../../../shared/ui/Pager.js';
import {
  brDate,
  employeeActive,
  employeeOf,
  money,
  paperSigned,
  searchVouchers,
  selectionState,
  signatureState,
  sortVouchers,
  validAmount,
} from '../domain/vouchers.js';
import type { Raw } from '../domain/vouchers.js';

export interface VoucherListPort {
  toggle(id: string, marked: boolean): void;
  selectAll(marked: boolean): void;
  sign(id: string): void;
  paper(id: string): void;
  undoPaper(id: string): void;
  receipt(id: string): void;
  edit(id: string): void;
  remove(id: string): void;
}

const text = (value: unknown): string => (value == null ? '' : String(value));
const seal: CSSProperties = { borderRadius: 10, padding: '2px 8px', fontSize: '.72rem', fontWeight: 700 };
const small: CSSProperties = { fontSize: '.72rem' };

function Seal({ voucher }: { voucher: Raw }) {
  const state = signatureState(voucher);
  if (state === 'signed')
    return <span style={{ background: '#e8f5e9', color: '#2e7d32', ...seal }}>✅ Assinado</span>;
  if (state === 'paper') {
    const by = text(voucher.assinadoPapelPor);
    return (
      <span
        style={{ background: '#e8f5e9', color: '#2e7d32', ...seal }}
        title={`Marcado em ${brDate(voucher.assinadoEm) || '—'}${by ? ' por ' + by : ''}`}
      >
        ✅ Assinado no papel
      </span>
    );
  }
  return <span style={{ background: '#fff3cd', color: '#856404', ...seal }}>⏳ Pendente</span>;
}

function SelectAll({
  visible,
  selected,
  port,
}: {
  visible: Raw[];
  selected: ReadonlySet<string>;
  port: VoucherListPort;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const state = selectionState(visible, selected);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state.indeterminate;
  }, [state.indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      id="vales-sel-todos"
      title="Marcar todos os vales que aparecem na lista"
      aria-label="Marcar todos os vales que aparecem na lista"
      checked={state.checked}
      onChange={(event) => port.selectAll(event.target.checked)}
    />
  );
}

function VoucherRow({
  voucher,
  employees,
  marked,
  port,
}: {
  voucher: Raw;
  employees: readonly Raw[];
  marked: boolean;
  port: VoucherListPort;
}) {
  const id = text(voucher.id);
  const employee = employeeOf(employees, voucher);
  const history = !employee || !employeeActive(employee);
  const name = employee ? text(employee.nome) : text(voucher.mat);
  const paper = paperSigned(voucher);
  return (
    <tr className={marked ? 'vale-marcado' : undefined} data-vale-id={id}>
      <td className="vale-sel-col">
        <input
          type="checkbox"
          className="vale-sel"
          data-vale-id={id}
          checked={marked}
          disabled={!id}
          aria-label="Marcar vale para imprimir"
          onChange={(event) => port.toggle(id, event.target.checked)}
        />
      </td>
      <td>{text(voucher.mat) || '—'}</td>
      <td>{brDate(voucher.data) || '—'}</td>
      <td>{text(voucher.mes) || '—'}</td>
      <td>
        <b>{name || '—'}</b>
        {history ? (
          <>
            {' '}
            <small style={{ color: '#7b5792' }}>(Inativo / histórico)</small>
          </>
        ) : null}
      </td>
      <td style={{ fontWeight: 700 }}>
        {validAmount(voucher.valor) ? (
          'R$ ' + money(voucher.valor)
        ) : (
          <span style={{ color: '#b42318' }}>Valor inválido — revisar</span>
        )}
      </td>
      <td>{text(voucher.forma) || '—'}</td>
      <td style={{ fontSize: '.78rem' }}>{text(voucher.obs) || '—'}</td>
      <td style={{ whiteSpace: 'nowrap', textAlign: 'center' }}>
        <Seal voucher={voucher} />
        <br />
        <div style={{ marginTop: 4, display: 'flex', gap: 4, justifyContent: 'center' }}>
          {paper ? null : (
            <button
              type="button"
              className="btn-edit"
              style={{ ...small, background: '#1565c0', color: '#fff' }}
              title="Capturar assinatura"
              onClick={() => port.sign(id)}
            >
              ✍️ Assinar
            </button>
          )}
          {voucher.assinatura ? null : paper ? (
            <button
              type="button"
              className="btn-edit"
              style={{ ...small, background: '#fff', color: '#6d4c00', border: '1px solid #e0c36a' }}
              title="Voltar para Pendente"
              onClick={() => port.undoPaper(id)}
            >
              ↩ Desfazer
            </button>
          ) : (
            <button
              type="button"
              className="btn-edit"
              style={{ ...small, background: '#fff8e1', color: '#6d4c00', border: '1px solid #e0c36a' }}
              title="O funcionário assinou o recibo impresso"
              onClick={() => port.paper(id)}
            >
              📝 Papel
            </button>
          )}
          <button
            type="button"
            className="btn-edit"
            style={{ ...small, background: '#2e7d32', color: '#fff' }}
            title="Gerar recibo"
            onClick={() => port.receipt(id)}
          >
            📄 Recibo
          </button>
        </div>
      </td>
      <td style={{ whiteSpace: 'nowrap' }}>
        {history ? (
          <span style={{ color: '#66756e', fontSize: '.78rem' }}>Somente leitura</span>
        ) : (
          <>
            <button
              type="button"
              className="btn-edit"
              title="Editar"
              style={{ marginRight: 4 }}
              onClick={() => port.edit(id)}
            >
              ✏️
            </button>
            <button type="button" className="btn-edit-danger" title="Excluir" onClick={() => port.remove(id)}>
              🗑️
            </button>
          </>
        )}
      </td>
    </tr>
  );
}

export function VoucherList({
  period,
  employees,
  selected,
  port,
  onQuery,
}: {
  period: Raw[];
  employees: readonly Raw[];
  selected: ReadonlySet<string>;
  port: VoucherListPort;
  onQuery(query: string): void;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  useEffect(() => onQuery(query), [onQuery, query]);
  const visible = sortVouchers(searchVouchers(period, employees, query));
  const current = pageOf(visible, page, size);
  const searching = Boolean(query.trim());
  const empty = !period.length
    ? 'Nenhum vale encontrado para o período selecionado'
    : !visible.length
      ? `Nenhum vale encontrado para "${query.trim()}"`
      : '';
  return (
    <>
      <div id="vales-filtro-count" className="vales-result-count" role="status">
        Registros exibidos: {searching ? `${visible.length} de ${period.length}` : period.length} · Histórico
        geral preservado
      </div>
      <input
        id="vales-busca"
        type="search"
        className="erp-list-pager-search"
        aria-label="Pesquisar vale, funcionário ou observação"
        placeholder="Pesquisar vale, funcionário ou observação..."
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setPage(1);
        }}
      />
      <table>
        <thead>
          <tr>
            <th className="vale-sel-col">
              <SelectAll visible={visible} selected={selected} port={port} />
            </th>
            <th>Matr.</th>
            <th>Data</th>
            <th>Mês Ref.</th>
            <th>Nome</th>
            <th>Valor R$</th>
            <th>Forma</th>
            <th>Obs.</th>
            <th>Recibo</th>
            <th>Ações</th>
          </tr>
        </thead>
        <tbody id="tb-vales">
          {empty ? (
            <tr>
              <td colSpan={10} style={{ color: 'var(--gray)', textAlign: 'center', padding: 20 }}>
                {empty}
              </td>
            </tr>
          ) : (
            current.rows.map((voucher, index) => (
              <VoucherRow
                key={text(voucher.id) || `sem-id-${index}`}
                voucher={voucher}
                employees={employees}
                marked={selected.has(text(voucher.id))}
                port={port}
              />
            ))
          )}
        </tbody>
      </table>
      <Pager
        total={visible.length}
        page={current.page}
        pages={current.pages}
        size={size}
        onPage={setPage}
        onSize={(next) => {
          setSize(next);
          setPage(1);
        }}
      />
    </>
  );
}
