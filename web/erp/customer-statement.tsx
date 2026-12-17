import { StrictMode } from 'react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { openPrintWindow } from '../shared/print/order-print.js';
import {
  STATEMENT_PRINT_CSS,
  clientChips,
  statementOf,
  statementPrintHtml,
  viewOf,
} from '../modules/customer-ledger/domain/statement.js';
import type { StatementFilter, StatementInput } from '../modules/customer-ledger/domain/statement.js';
import {
  CustomerStatementView,
  CustomerSummaryView,
} from '../modules/customer-ledger/ui/CustomerStatement.js';
import type {
  BarterBalance,
  CustomerStatementPort,
} from '../modules/customer-ledger/ui/CustomerStatement.js';
import '../modules/customer-ledger/ui/customer-statement.css';

type Raw = Record<string, unknown>;

interface StatementBridge {
  snapshot(): unknown;
  select(client: string): void;
  clear(): void;
  open(client: string): void;
}

interface LegacyStatement {
  erpCustomerStatementBridge?: StatementBridge;
  fcVendaRapida?: (client: string) => unknown;
  fcLancarPagamento?: (client: string) => unknown;
  fcLancarVenda?: () => unknown;
  fcLancarAdiantamento?: () => unknown;
  fcLancarCheque?: () => unknown;
  erpClientPaymentOpen?: (client: string, saleId: string) => unknown;
  erpClientPaymentEdit?: (paymentId: string) => unknown;
  erpClientPaymentReverse?: (paymentId: string) => unknown;
  _permutaSaldo?: (client: string) => Promise<BarterBalance | null>;
  showToast?: (message: string, kind: string, duration?: number) => void;
  CLIENTES?: unknown;
}

const FICHA = 'fc-ficha-app';
const SUMMARY = 'fc-resumo-app';
const legacy = (): LegacyStatement => window as unknown as LegacyStatement;
const isRaw = (value: unknown): value is Raw =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (value == null ? '' : String(value));

interface Snapshot {
  ready: boolean;
  selected: string;
  input: StatementInput;
}

function snapshotOf(value: unknown): Snapshot {
  const source = isRaw(value) ? value : {};
  return {
    ready: source.ready === true,
    selected: text(source.selected),
    input: {
      clients: source.clients,
      sales: source.sales,
      receivables: source.receivables,
      advances: source.advances,
      cheques: source.cheques,
      chequeControl: source.chequeControl,
      entries: source.entries,
      openings: source.openings,
    },
  };
}

function notify(message: string): void {
  const toast = legacy().showToast;
  if (toast) toast(message, 'info');
  else window.alert(message);
}

function screen<T extends unknown[]>(fn: ((...args: T) => unknown) | undefined, ...args: T): void {
  if (typeof fn === 'function') {
    void fn(...args);
    return;
  }
  notify('Esta tela ainda está carregando. Tente de novo em instantes.');
}

function phoneOf(client: string): string {
  const wanted = client.trim().toUpperCase();
  let phone = '';
  const list = legacy().CLIENTES;
  (Array.isArray(list) ? list : []).filter(isRaw).forEach((entry) => {
    if (text(entry.nome).trim().toUpperCase() === wanted)
      phone = text(entry.wpp || entry.whatsapp || entry.tel || entry.telefone || entry.celular || phone);
  });
  const digits = phone.replace(/\D/g, '');
  return digits.length === 10 || digits.length === 11 ? '55' + digits : digits;
}

export function installCustomerStatement(): void {
  const roots = new Map<string, { host: Element; root: Root }>();
  let version = 0;
  let current: Snapshot = snapshotOf(null);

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

  function print(client: string, filter: StatementFilter): boolean {
    const statement = statementOf(current.input, client);
    const body = statementPrintHtml(statement, viewOf(statement, filter), filter);
    const opened = openPrintWindow('Ficha Financeira - ' + client, body, STATEMENT_PRINT_CSS);
    if (!opened)
      notify('O navegador bloqueou a janela da impressão. Libere as janelas deste site e tente de novo.');
    return opened;
  }

  const port: CustomerStatementPort = {
    select: (client) => legacy().erpCustomerStatementBridge?.select(client),
    quickSale: (client) => screen(legacy().fcVendaRapida, client),
    receive: (client) => screen(legacy().fcLancarPagamento, client),
    fullSale: () => screen(legacy().fcLancarVenda),
    advance: () => screen(legacy().fcLancarAdiantamento),
    cheque: () => screen(legacy().fcLancarCheque),
    receiveSale: (client, saleId) => screen(legacy().erpClientPaymentOpen, client, saleId),
    editPayment: (paymentId) => screen(legacy().erpClientPaymentEdit, paymentId),
    reversePayment: (paymentId) => screen(legacy().erpClientPaymentReverse, paymentId),
    barter: (client) => {
      const ask = legacy()._permutaSaldo;
      return typeof ask === 'function' ? ask(client) : Promise.resolve(null);
    },
    print: (client, filter) => {
      print(client, filter);
    },
    share: (client, filter) => {
      if (!print(client, filter)) return;
      const message = `Olá! Segue a Ficha Financeira de ${client}. O PDF foi aberto para salvar/compartilhar.`;
      const phone = phoneOf(client);
      window.setTimeout(
        () => window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, '_blank'),
        250,
      );
    },
  };

  function read(): Snapshot | null {
    const bridge = legacy().erpCustomerStatementBridge;
    if (!bridge) return null;
    const snapshot = snapshotOf(bridge.snapshot());
    if (snapshot.selected && !clientChips(snapshot.input).some((chip) => chip.name === snapshot.selected)) {
      bridge.clear();
      snapshot.selected = '';
    }
    current = snapshot;
    return snapshot;
  }

  const view = {
    render(): void {
      const snapshot = read();
      if (!snapshot) return;
      version += 1;
      paint(
        FICHA,
        <CustomerStatementView
          input={snapshot.input}
          ready={snapshot.ready}
          selected={snapshot.selected}
          version={version}
          port={port}
        />,
      );
    },
    renderSummary(): void {
      const snapshot = read();
      if (!snapshot) return;
      paint(
        SUMMARY,
        <CustomerSummaryView
          input={snapshot.input}
          open={(client) => legacy().erpCustomerStatementBridge?.open(client)}
        />,
      );
    },
  };

  Object.assign(window, { erpCustomerStatementView: view });
  document.addEventListener('erp:ready', () => {
    view.render();
    view.renderSummary();
  });
  view.render();
}
