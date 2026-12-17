import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { todayISO } from '../shared/domain/dates.js';
import { isRaw, kpisOf, purchaseRows, supplierCredits } from '../modules/purchase-history/domain/history.js';
import type { HistoryData, Raw } from '../modules/purchase-history/domain/history.js';
import { PurchaseHistory } from '../modules/purchase-history/ui/PurchaseHistory.js';
import { PurchaseKpis } from '../modules/purchase-history/ui/PurchaseKpis.js';
import type { PurchaseHistoryPort } from '../modules/purchase-history/ui/ports.js';
import '../modules/purchase-history/ui/purchase-history.css';

interface PurchaseHistorySnapshot {
  tickets: unknown;
  advances: unknown;
  suppliers: unknown;
}

interface LegacyPurchaseHistory {
  erpPurchaseHistoryBridge?: { snapshot(): PurchaseHistorySnapshot };
  phase4PurchaseEditTicket?: (key: string) => unknown;
  excluirEntradaCompra?: (key: string) => unknown;
  abrirBaixaCompraNoFinanceiro?: (ticket: string) => unknown;
  desmarcarCompraPaga?: (key: string) => unknown;
  phase4PurchasePrint?: (key: string) => unknown;
  phase1PurchasePrint?: (key: string) => unknown;
}

const HISTORY = 'compras-historico-app';
const KPIS = 'compra-kpis-app';
const legacy = (): LegacyPurchaseHistory => window as unknown as LegacyPurchaseHistory;

const rows = (value: unknown): Raw[] =>
  (Array.isArray(value) ? value : isRaw(value) ? Object.values(value) : []).filter(isRaw);

function dataOf(snapshot: PurchaseHistorySnapshot): HistoryData {
  const tickets: Record<string, Raw> = {};
  if (isRaw(snapshot.tickets))
    for (const [key, ticket] of Object.entries(snapshot.tickets)) if (isRaw(ticket)) tickets[key] = ticket;
  const advances: Record<string, Raw[]> = {};
  if (isRaw(snapshot.advances))
    for (const [code, list] of Object.entries(snapshot.advances)) advances[code] = rows(list);
  return { tickets, advances, suppliers: rows(snapshot.suppliers) };
}

const port: PurchaseHistoryPort = {
  edit: (key) => void legacy().phase4PurchaseEditTicket?.(key),
  remove: (key) => void legacy().excluirEntradaCompra?.(key),
  pay: (ticket) => void legacy().abrirBaixaCompraNoFinanceiro?.(ticket),
  unmarkPaid: (key) => void legacy().desmarcarCompraPaga?.(key),
  print: (key) => {
    const app = legacy();
    void (app.phase4PurchasePrint ?? app.phase1PurchasePrint)?.(key);
  },
};

export function installPurchaseHistory(): void {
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

  function render(): void {
    const source = legacy().erpPurchaseHistoryBridge;
    if (!source) return;
    const data = dataOf(source.snapshot());
    rootFor(KPIS)?.render(
      <StrictMode>
        <PurchaseKpis kpis={kpisOf(data, todayISO())} />
      </StrictMode>,
    );
    rootFor(HISTORY)?.render(
      <StrictMode>
        <PurchaseHistory rows={purchaseRows(data)} credits={supplierCredits(data)} port={port} />
      </StrictMode>,
    );
  }

  Object.assign(window, { renderTickets: render });
  document.addEventListener('erp:ready', render);
  render();
}
