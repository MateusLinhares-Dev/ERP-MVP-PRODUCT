import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { MONTHS, cashFlowOf, money, yearFrom, yearTotals } from '../domain/cash-flow.js';
import type { CashFlowInput, FlowKind, FlowLine, RepasseTotal } from '../domain/cash-flow.js';

export interface CashFlowViewProps {
  input: CashFlowInput;
  defaultYear: number;
  repasse?: RepasseTotal;
  onRefresh: () => void;
}

function Amount({ value, kind }: { value: number; kind: FlowKind }): ReactNode {
  if (value === 0) return <span className="cf-zero">—</span>;
  return <span className={kind === 'in' ? 'cf-in' : 'cf-out'}>{money(value)}</span>;
}

function LineRow({ line }: { line: FlowLine }): ReactNode {
  return (
    <tr>
      <td className="cf-label">{line.label}</td>
      {line.values.map((value, i) => (
        <td key={i} className="cf-num">
          <Amount value={value} kind={line.kind} />
        </td>
      ))}
      <td className="cf-num cf-strong">
        <Amount value={line.total} kind={line.kind} />
      </td>
    </tr>
  );
}

function SumRow({
  label,
  values,
  total,
  kind,
}: {
  label: string;
  values: number[];
  total: number;
  kind: FlowKind;
}): ReactNode {
  return (
    <tr className={kind === 'in' ? 'cf-sum cf-sum-in' : 'cf-sum cf-sum-out'}>
      <td className="cf-sum-label">{label}</td>
      {values.map((value, i) => (
        <td key={i} className="cf-num">
          {value === 0 ? <span className="cf-zero">0</span> : money(value)}
        </td>
      ))}
      <td className="cf-num cf-sum-total">{money(total)}</td>
    </tr>
  );
}

export function CashFlowView({ input, defaultYear, repasse, onRefresh }: CashFlowViewProps): ReactNode {
  const [yearText, setYearText] = useState(String(defaultYear));
  const year = yearFrom(yearText, defaultYear);
  const flow = useMemo(() => cashFlowOf(year, yearTotals(year, input), repasse), [year, input, repasse]);
  const positive = flow.grandResult >= 0;
  return (
    <>
      <div className="cf-bar">
        <label htmlFor="fluxo-ano">Ano:</label>
        <input
          type="number"
          id="fluxo-ano"
          min={2020}
          max={2099}
          value={yearText}
          onChange={(event) => setYearText(event.target.value)}
        />
        <button type="button" className="btn-add cf-refresh" onClick={onRefresh}>
          🔄 Atualizar
        </button>
      </div>
      <div className="kpi-grid" id="fluxo-kpis">
        <div className="kpi g">
          <div className="kpi-lbl">Total Entradas {flow.year}</div>
          <div className="kpi-val">R$ {money(flow.grandIn)}</div>
          <div className="kpi-sub">Recebimentos</div>
        </div>
        <div className="kpi r">
          <div className="kpi-lbl">Total Saídas {flow.year}</div>
          <div className="kpi-val">R$ {money(flow.grandOut)}</div>
          <div className="kpi-sub">Pagamentos</div>
        </div>
        <div className={positive ? 'kpi g' : 'kpi r'}>
          <div className="kpi-lbl">Resultado {flow.year}</div>
          <div className="kpi-val">R$ {money(flow.grandResult)}</div>
          <div className="kpi-sub">{positive ? 'Superávit' : 'Déficit'}</div>
        </div>
      </div>
      <div className="tcard">
        <div className="tcard-hdr">
          <div className="tcard-title">Demonstrativo Mensal</div>
        </div>
        <div className="cf-scroll">
          <table id="tb-fluxo">
            <thead>
              <tr>
                <th>Descrição</th>
                {MONTHS.map((month) => (
                  <th key={month}>{month}</th>
                ))}
                <th>TOTAL</th>
              </tr>
            </thead>
            <tbody id="tb-fluxo-body">
              <tr className="cf-section cf-section-in">
                <td colSpan={14}>
                  <b>📥 ENTRADAS</b>
                </td>
              </tr>
              {flow.inflows.map((line) => (
                <LineRow key={line.key} line={line} />
              ))}
              <SumRow label="TOTAL ENTRADAS" values={flow.totalIn} total={flow.grandIn} kind="in" />
              <tr className="cf-section cf-section-out">
                <td colSpan={14}>
                  <b>📤 SAÍDAS</b>
                </td>
              </tr>
              {flow.outflows.map((line) => (
                <LineRow key={line.key} line={line} />
              ))}
              <SumRow label="TOTAL SAÍDAS" values={flow.totalOut} total={flow.grandOut} kind="out" />
              <tr className="cf-result">
                <td>RESULTADO</td>
                {flow.result.map((value, i) => (
                  <td key={i} className={value >= 0 ? 'cf-num cf-in' : 'cf-num cf-out'}>
                    {money(value)}
                  </td>
                ))}
                <td className={positive ? 'cf-num cf-result-total cf-in' : 'cf-num cf-result-total cf-out'}>
                  {money(flow.grandResult)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
