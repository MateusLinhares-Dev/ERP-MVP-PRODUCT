import { StrictMode } from 'react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { isRaw, supplierLedger } from '../modules/supplier-ledger/domain/ledger.js';
import type { LedgerInput, Raw } from '../modules/supplier-ledger/domain/ledger.js';
import {
  SupplierLedgerKpis,
  SupplierLedgerNotice,
  SupplierLedgerRows,
} from '../modules/supplier-ledger/ui/SupplierLedger.js';
import type { SupplierLedgerPort } from '../modules/supplier-ledger/ui/SupplierLedger.js';

type Action = (button: HTMLElement) => unknown;

interface LegacySupplierLedger {
  ffAbrirEdicao?: Action;
  ffSaldoParaContas?: Action;
  ffRegistrarDevolucao?: Action;
  ffDesfazerDevolucao?: Action;
  ffExcluirEntry?: Action;
  _ffTentarDeNovo?: Action;
}

const ROWS = 'ff-tbody';
const KPIS = 'ff-kpis';
const legacy = (): LegacySupplierLedger => window as unknown as LegacySupplierLedger;
const list = (value: unknown): Raw[] =>
  (Array.isArray(value) ? value : isRaw(value) ? Object.values(value) : []).filter(isRaw);
const text = (value: unknown): string => (value == null ? '' : String(value));

function inputOf(snapshot: unknown): LedgerInput {
  const source = isRaw(snapshot) ? snapshot : {};
  const supplier = isRaw(source.supplier) ? source.supplier : {};
  return {
    supplier: { cod: text(supplier.cod), nome: text(supplier.nome) },
    debt: source.debt,
    purchases: list(source.purchases),
    advances: list(source.advances),
    cheques: list(source.cheques),
    chequeRefs: Array.isArray(source.chequeRefs) ? source.chequeRefs.map(text) : [],
    payables: list(source.payables),
    closingPurchases: list(source.closingPurchases),
    canPay: source.canPay !== false,
    serverPurchases: source.serverPurchases === true,
  };
}

const call = (name: keyof LegacySupplierLedger) => (button: HTMLElement) => {
  void legacy()[name]?.(button);
};

const port: SupplierLedgerPort = {
  edit: call('ffAbrirEdicao'),
  toPayables: call('ffSaldoParaContas'),
  returned: call('ffRegistrarDevolucao'),
  undoReturn: call('ffDesfazerDevolucao'),
  remove: call('ffExcluirEntry'),
  retry: call('_ffTentarDeNovo'),
};

export function installSupplierLedger(): void {
  const roots = new Map<string, { host: Element; root: Root }>();
  let version = 0;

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
    const root = rootFor(id);
    if (!root) return;
    flushSync(() => root.render(<StrictMode>{node}</StrictMode>));
  }

  const view = {
    render(snapshot: unknown, from: unknown, to: unknown): void {
      const input = inputOf(snapshot);
      const ledger = supplierLedger(input, text(from), text(to));
      version += 1;
      paint(
        ROWS,
        <SupplierLedgerRows rows={ledger.rows} supplier={input.supplier} port={port} version={version} />,
      );
      paint(KPIS, <SupplierLedgerKpis kpis={ledger.kpis} />);
    },
    notice(message: unknown, retry: unknown, error: unknown): void {
      version += 1;
      paint(
        ROWS,
        <SupplierLedgerNotice
          message={text(message)}
          retry={text(retry)}
          error={error === true}
          port={port}
          version={version}
        />,
      );
      paint(KPIS, null);
    },
    clear(): void {
      version += 1;
      paint(ROWS, null);
      paint(KPIS, null);
    },
  };

  Object.assign(window, { erpSupplierLedgerView: view });
}
