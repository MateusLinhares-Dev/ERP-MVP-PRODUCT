import { StrictMode } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import {
  advanceHistory,
  advanceKpis,
  advanceRows,
  isRaw,
  money,
} from '../modules/advance-list/domain/advance-list.js';
import { AdvanceHistory } from '../modules/advance-list/ui/AdvanceHistory.js';
import { AdvanceList } from '../modules/advance-list/ui/AdvanceList.js';
import type { AdvanceListPort } from '../modules/advance-list/ui/AdvanceList.js';
import '../modules/advance-list/ui/advance-list.css';

interface AdvanceListSnapshot {
  advances: unknown;
  names: unknown;
  companyColors: unknown;
  bankTokens: unknown;
}

interface LegacyAdvanceList {
  erpAdvanceListBridge?: { snapshot(): AdvanceListSnapshot };
  editAdiantamentoLista?: (supplier: string, code: string) => unknown;
  excluirAdiantamentoLista?: (button: HTMLElement) => unknown;
  adtSetEmpresaInline?: (supplier: string, code: string, company: string) => unknown;
}

const LIST = 'adiantamentos-lista-app';
const HISTORY = 'adt-historico-cards';
const legacy = (): LegacyAdvanceList => window as unknown as LegacyAdvanceList;

const strings = (value: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (isRaw(value))
    for (const [key, item] of Object.entries(value)) if (item != null) out[key] = String(item);
  return out;
};

const port: AdvanceListPort = {
  edit: (supplier, code) => void legacy().editAdiantamentoLista?.(supplier, code),
  remove: (button) => void legacy().excluirAdiantamentoLista?.(button),
  setCompany: (supplier, code, company) => void legacy().adtSetEmpresaInline?.(supplier, code, company),
};

export function installAdvanceList(): void {
  const roots = new Map<string, { host: Element; root: Root }>();

  function rootFor(id: string): Root | null {
    const target = document.getElementById(id);
    if (!target) return null;
    const known = roots.get(id);
    if (known && known.host === target) return known.root;
    target.replaceChildren();
    const root = createRoot(target);
    roots.set(id, { host: target, root });
    return root;
  }

  function paint(id: string, node: ReactNode): void {
    rootFor(id)?.render(<StrictMode>{node}</StrictMode>);
  }

  function render(): void {
    const source = legacy().erpAdvanceListBridge;
    if (!source) return;
    const snapshot = source.snapshot();
    const rows = advanceRows(isRaw(snapshot.advances) ? snapshot.advances : {}, strings(snapshot.names));
    const kpis = advanceKpis(rows);
    const set = (id: string, value: string) => {
      const element = document.getElementById(id);
      if (element) element.textContent = value;
    };
    set('adt-kpi-total', money(kpis.open));
    set('adt-kpi-pend', String(kpis.pending));
    set('adt-kpi-quit', String(kpis.settled));
    paint(LIST, <AdvanceList rows={rows} colors={strings(snapshot.companyColors)} port={port} />);
    const panel = document.getElementById('adt-panel-historico');
    if (panel && panel.style.display !== 'none')
      paint(
        HISTORY,
        <AdvanceHistory history={advanceHistory(rows, strings(snapshot.bankTokens))} empty={!rows.length} />,
      );
  }

  Object.assign(window, { renderAdiantamentos: render });
  document.addEventListener('erp:ready', render);
  render();
}
