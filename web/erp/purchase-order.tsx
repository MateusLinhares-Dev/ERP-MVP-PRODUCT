import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import {
  findPrintTicket,
  isRaw,
  purchaseOrderPrintDocument,
} from '../modules/purchase-order/domain/order-print.js';
import type { PrintContext, Raw } from '../modules/purchase-order/domain/order-print.js';
import { pendingWeighings } from '../modules/purchase-order/domain/pending-weighings.js';
import { PendingWeighings } from '../modules/purchase-order/ui/PendingWeighings.js';
import type { PendingWeighingsPort } from '../modules/purchase-order/ui/PendingWeighings.js';
import type { BarterData, OrderItem } from '../modules/purchase-order/domain/order-form.js';
import { supplierAdvancePlan } from '../modules/purchase-order/domain/order-form.js';
import { createOrderController } from '../modules/purchase-order/application/order-controller.js';
import type {
  CloudOptions,
  OrderBridge,
  OrderController,
  OrderSnapshot,
  OrderUi,
  PaymentOutcome,
} from '../modules/purchase-order/application/order-controller.js';
import { PurchaseOrderPanel } from '../modules/purchase-order/ui/PurchaseOrderForm.js';
import { erpSessionUser } from '../shared/auth/erp-session.js';

interface PurchaseOrderSnapshot extends OrderSnapshot {
  suppliers: unknown;
  company: { name?: unknown; legal?: unknown; info?: unknown };
  logoSrc: unknown;
}

interface LegacyOrderBridge {
  snapshot(): PurchaseOrderSnapshot;
  nextNumber(): string;
  reserveNumber(): Promise<string>;
  cloudTicket(key: string): Promise<unknown>;
  confirmCloud(key: string, ticket: Raw, options: CloudOptions): Promise<Raw>;
  begin(): void;
  hold(key: string): void;
  release(key: string): void;
  end(committed: boolean): void;
  applyCreated(key: string, result: Raw, supplierCode: string, sources: string[]): void;
  applyEdited(key: string, result: Raw, supplierCode: string): void;
  applyDetached(ticketNo: string, result: Raw): void;
  syncPrices(code: string, items: OrderItem[], purchaseDate: string): void;
  registerMaterials(ticket: Raw): void;
  log(action: string, detail: string, snapshot: Raw | null, extra: Raw): void;
}

interface LegacyPurchaseOrder {
  erpPurchaseOrderBridge?: LegacyOrderBridge;
  showToast?: (message: string, kind: string, duration?: number) => void;
  csAbrirImpureza?: (key: string) => unknown;
  phase4OpenTicketForPurchase?: (key: string) => unknown;
  csTab?: (tab: string, ...rest: unknown[]) => unknown;
  om?: (type: string, ...rest: unknown[]) => unknown;
  _permutaSaldo?: (name: string, extra: { ticket: string }) => Promise<BarterData>;
  erpPayablesCompensateAdvance?: (id: string, amount: number) => Promise<PaymentOutcome | null>;
  erpPayablesReverse?: (id: string, index: number) => Promise<string | null | undefined>;
}

const PENDING = 'cs-pesagens-list';
const FORM = 'cs-lanc-body';
const legacy = (): LegacyPurchaseOrder => window as unknown as LegacyPurchaseOrder;

const rows = (value: unknown): Raw[] =>
  (Array.isArray(value) ? value : isRaw(value) ? Object.values(value) : []).filter(isRaw);
const record = (value: unknown): Record<string, unknown> => (isRaw(value) ? value : {});

function ticketsOf(value: unknown): Record<string, Raw> {
  const tickets: Record<string, Raw> = {};
  for (const [key, ticket] of Object.entries(record(value))) if (isRaw(ticket)) tickets[key] = ticket;
  return tickets;
}

export function printContextOf(
  snapshot: Pick<
    PurchaseOrderSnapshot,
    'tickets' | 'payables' | 'advances' | 'cheques' | 'suppliers' | 'company' | 'logoSrc'
  >,
  issued: string,
): PrintContext {
  return {
    tickets: ticketsOf(snapshot.tickets),
    payables: rows(snapshot.payables),
    advances: record(snapshot.advances),
    cheques: record(snapshot.cheques),
    suppliers: rows(snapshot.suppliers),
    company: {
      name: String(snapshot.company.name ?? ''),
      legal: String(snapshot.company.legal ?? ''),
      info: record(snapshot.company.info),
    },
    logoSrc: String(snapshot.logoSrc ?? ''),
    issued,
  };
}

function printPurchase(ref: unknown): void {
  const bridge = legacy().erpPurchaseOrderBridge;
  if (!bridge) return;
  const ctx = printContextOf(bridge.snapshot(), new Date().toLocaleString('pt-BR'));
  const found = findPrintTicket(String(ref ?? ''), ctx.tickets);
  if (!found) {
    legacy().showToast?.('Compra não encontrada.', 'error');
    return;
  }
  const win = window.open('', '_blank', 'width=900,height=950');
  if (!win) return;
  win.document.write(purchaseOrderPrintDocument(found[0], found[1], ctx));
  win.document.close();
}

const port: PendingWeighingsPort = {
  impurity: (key) => void legacy().csAbrirImpureza?.(key),
  open: (key) => void legacy().phase4OpenTicketForPurchase?.(key),
};

const missingBridge = (): never => {
  throw new Error('O módulo de compras ainda não carregou. Atualize a página.');
};

export function orderBridge(source: () => LegacyOrderBridge | undefined): OrderBridge {
  const call = (): LegacyOrderBridge => source() ?? missingBridge();
  return {
    snapshot: () => call().snapshot(),
    nextNumber: () => call().nextNumber(),
    reserveNumber: () => call().reserveNumber(),
    cloudTicket: (key) => call().cloudTicket(key),
    confirmCloud: (key, ticket, options) => call().confirmCloud(key, ticket, options),
    begin: () => call().begin(),
    hold: (key) => call().hold(key),
    release: (key) => call().release(key),
    end: (committed) => call().end(committed),
    applyCreated: (key, result, code, sources) => call().applyCreated(key, result, code, sources),
    applyEdited: (key, result, code) => call().applyEdited(key, result, code),
    applyDetached: (ticketNo, result) => call().applyDetached(ticketNo, result),
    syncPrices: (code, items, date) => call().syncPrices(code, items, date),
    registerMaterials: (ticket) => call().registerMaterials(ticket),
    log: (action, detail, snapshot, extra) => call().log(action, detail, snapshot, extra),
    render(names) {
      const app = window as unknown as Record<string, unknown>;
      for (const name of names) {
        const fn = app[name];
        try {
          if (typeof fn === 'function') (fn as () => unknown)();
        } catch {
          continue;
        }
      }
    },
    showTab: (tab) => void legacy().csTab?.(tab),
    get barter() {
      const fn = legacy()._permutaSaldo;
      return typeof fn === 'function' ? (name: string, ticket: string) => fn(name, { ticket }) : null;
    },
    get compensate() {
      const fn = legacy().erpPayablesCompensateAdvance;
      return typeof fn === 'function' ? (id: string, amount: number) => fn(id, amount) : null;
    },
    get reverse() {
      const fn = legacy().erpPayablesReverse;
      return typeof fn === 'function' ? (id: string, index: number) => fn(id, index) : null;
    },
    user: () => erpSessionUser(),
  };
}

const browserUi: OrderUi = {
  toast: (message, kind, ms) => legacy().showToast?.(message, kind, ms),
  confirm: (message) => window.confirm(message),
  scrollToForm: () => {
    try {
      document.getElementById('cst-lancamento')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } catch {
      return;
    }
  },
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  later: (fn, ms) => void setTimeout(fn, ms),
};

function focusLastItem(): void {
  setTimeout(
    () => document.querySelector<HTMLInputElement>('#phase4-po-items tr:last-child input')?.focus(),
    0,
  );
}

function installForm(controller: OrderController): () => void {
  let form: { host: Element; root: Root } | null = null;
  return function mountForm(): void {
    const host = document.getElementById(FORM);
    if (!host || form?.host === host) return;
    host.replaceChildren();
    form = { host, root: createRoot(host) };
    form.root.render(
      <StrictMode>
        <PurchaseOrderPanel controller={controller} />
      </StrictMode>,
    );
  };
}

export function installPurchaseOrder(): void {
  let pending: { host: Element; root: Root } | null = null;
  const controller = createOrderController(
    orderBridge(() => legacy().erpPurchaseOrderBridge),
    browserUi,
  );
  const mountForm = installForm(controller);

  function renderPending(): void {
    const host = document.getElementById(PENDING);
    const bridge = legacy().erpPurchaseOrderBridge;
    if (!host || !bridge) return;
    if (!pending || pending.host !== host) {
      host.replaceChildren();
      pending = { host, root: createRoot(host) };
    }
    pending.root.render(
      <StrictMode>
        <PendingWeighings rows={pendingWeighings(ticketsOf(bridge.snapshot().tickets))} port={port} />
      </StrictMode>,
    );
  }

  const baseTab = legacy().csTab;
  const baseOm = legacy().om;
  Object.assign(window, {
    phase4PurchasePrint: printPurchase,
    phase1PurchasePrint: printPurchase,
    csRenderPesagens: renderPending,
    csTab(tab: string, ...rest: unknown[]) {
      const result = baseTab?.call(window, tab, ...rest);
      if (tab === 'lancamento') {
        mountForm();
        controller.tabShown();
      }
      return result;
    },
    csCarregarForn(forceName?: unknown) {
      const select = document.getElementById('cs-lanc-forn') as HTMLSelectElement | null;
      const name = String(forceName || select?.value || '').trim();
      mountForm();
      if (name) controller.openSupplier(name);
      else controller.openBlank(false);
    },
    om(type: string, ...rest: unknown[]) {
      if (type !== 'compra') return baseOm?.call(window, type, ...rest);
      mountForm();
      controller.openBlank(true);
      legacy().csTab?.('lancamento');
      return undefined;
    },
    phase4PurchaseEditTicket: (ref: unknown) => controller.edit(String(ref ?? '')),
    phase4OpenTicketForPurchase: (key: unknown) => {
      mountForm();
      controller.openSource(String(key ?? '').trim());
    },
    phase4PurchaseSave: (options?: { skipAdvanceOffer?: boolean }) => controller.save(options),
    phase4PurchaseCancel: () => controller.cancel(),
    phase4PurchaseDetachAdvance: (code: unknown) => controller.detachFromOrder(String(code ?? '')),
    erpPurchaseDetachAdvance: (ticketNo: unknown, adtCod: unknown, expected?: unknown) =>
      controller.detach(String(ticketNo ?? ''), String(adtCod ?? ''), isRaw(expected) ? expected : undefined),
    erpSupplierAdvancePlan: (code: unknown) => supplierAdvancePlan(controller.data(), String(code ?? '')),
    erpSupplierCompensateOldestFirst: (code: unknown, name: unknown) =>
      controller.compensateOldestFirst(String(code ?? ''), String(name ?? '')),
  });
  document.addEventListener('keydown', (event) => {
    if (
      !event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      String(event.key || '').toLowerCase() !== 'z'
    )
      return;
    const panel = document.getElementById('cst-lancamento');
    if (!panel || panel.style.display === 'none' || !panel.querySelector('.phase4-po')) return;
    event.preventDefault();
    controller.addItem();
    focusLastItem();
  });
  document.addEventListener('erp:catalog-updated', () => controller.refresh());
  document.addEventListener('erp:ready', renderPending);
  mountForm();
  renderPending();
}
