import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { isRaw, kilos, money, stockKpis, stockRows } from '../modules/stock/domain/stock.js';
import type { StockState } from '../modules/stock/domain/stock.js';
import { StockList } from '../modules/stock/ui/StockList.js';
import type { StockListPort } from '../modules/stock/ui/StockList.js';
import '../modules/stock/ui/stock.css';

interface LegacyStock {
  erpStockListBridge?: { snapshot(): unknown; retry?(): void };
  editEstoque?: (material: string) => unknown;
  excluirMaterial?: (material: string) => unknown;
}

const LIST = 'estoque-lista-app';
const legacy = (): LegacyStock => window as unknown as LegacyStock;

const port: StockListPort = {
  edit: (material) => void legacy().editEstoque?.(material),
  remove: (material) => void legacy().excluirMaterial?.(material),
  retry: () => void legacy().erpStockListBridge?.retry?.(),
};

const stateOf = (value: unknown): StockState => (value === 'error' || value === 'ready' ? value : 'loading');

export function installStockList(): void {
  let root: { host: Element; root: Root } | null = null;

  function rootFor(): Root | null {
    const target = document.getElementById(LIST);
    if (!target) return null;
    if (root && root.host === target) return root.root;
    target.replaceChildren();
    root = { host: target, root: createRoot(target) };
    return root.root;
  }

  function render(): void {
    const bridge = legacy().erpStockListBridge;
    if (!bridge) return;
    const snapshot = bridge.snapshot();
    const raw = isRaw(snapshot) ? snapshot : {};
    const state = stateOf(raw.state);
    const rows = state === 'ready' ? stockRows(raw.rows) : [];
    if (state === 'ready') {
      const kpis = stockKpis(rows);
      const set = (id: string, value: string) => {
        const element = document.getElementById(id);
        if (element) element.textContent = value;
      };
      set('kpi-est-total-mat', String(kpis.materials));
      set('kpi-est-saldo', `${kilos(kpis.balance)} kg`);
      set('kpi-est-entradas', `${kilos(kpis.entries)} kg`);
      set('kpi-est-valor', `R$ ${money(kpis.value)}`);
    }
    rootFor()?.render(
      <StrictMode>
        <StockList
          state={state}
          error={String(raw.error ?? '')}
          rows={rows}
          canDelete={raw.canDelete === true}
          port={port}
        />
      </StrictMode>,
    );
  }

  Object.assign(window, { erpStockListView: { render } });
  document.addEventListener('erp:ready', render);
  render();
}
