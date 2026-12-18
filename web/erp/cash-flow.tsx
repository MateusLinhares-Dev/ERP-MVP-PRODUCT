import { StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { CashFlowView } from '../modules/cash-flow/ui/CashFlow.js';
import type { CashFlowInput, RepasseTotal } from '../modules/cash-flow/domain/cash-flow.js';
import '../modules/cash-flow/ui/cash-flow.css';

type Raw = Record<string, unknown>;

interface CashFlowBridge {
  snapshot(): unknown;
}

interface LegacyCashFlow {
  erpCashFlowBridge?: CashFlowBridge;
  renderFluxo?: () => void;
  SupplierCashRepasse?: { flowTotal?: RepasseTotal };
}

const HOST = 'fluxo-app';
const legacy = (): LegacyCashFlow => window as unknown as LegacyCashFlow;
const isRaw = (value: unknown): value is Raw =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const repasse: RepasseTotal = (month, year, kind) => {
  const total = legacy().SupplierCashRepasse?.flowTotal;
  return typeof total === 'function' ? Number(total(month, year, kind)) || 0 : 0;
};

export function installCashFlow(): void {
  let host: Element | null = null;
  let root: Root | null = null;

  function rootFor(): Root | null {
    const target = document.getElementById(HOST);
    if (!target) return null;
    if (root && host === target) return root;
    target.replaceChildren();
    host = target;
    root = createRoot(target);
    return root;
  }

  const view = {
    render(): void {
      const bridge = legacy().erpCashFlowBridge;
      if (!bridge) return;
      const target = rootFor();
      if (!target) return;
      const snapshot = bridge.snapshot();
      const source = isRaw(snapshot) ? snapshot : {};
      const input: CashFlowInput = {
        payables: source.payables,
        receivables: source.receivables,
        customerAdvances: source.customerAdvances,
        advances: source.advances,
        closingUses: source.closingUses,
      };
      const currentYear = Number(source.currentYear) || new Date().getFullYear();
      flushSync(() =>
        target.render(
          <StrictMode>
            <CashFlowView
              input={input}
              defaultYear={currentYear}
              repasse={repasse}
              onRefresh={() => {
                const redraw = legacy().renderFluxo;
                if (typeof redraw === 'function') redraw();
                else view.render();
              }}
            />
          </StrictMode>,
        ),
      );
    },
  };

  Object.assign(window, { erpCashFlowView: view });
  document.addEventListener('erp:ready', () => view.render());
  view.render();
}
