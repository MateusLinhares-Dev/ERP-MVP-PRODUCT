import { StrictMode } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { SaleOrder } from '../../server/modules/sales/domain/sale-order.js';
import { todayISO } from '../shared/domain/dates.js';
import { messageOf } from '../shared/domain/errors.js';
import { formatAmount } from '../shared/domain/money.js';
import { paymentEditForm, paymentSummary } from '../modules/customer-ledger/domain/client-payment.js';
import { ClientPaymentDialog } from '../modules/customer-ledger/ui/ClientPaymentDialog.js';
import { ClientPaymentEditDialog } from '../modules/customer-ledger/ui/ClientPaymentEditDialog.js';
import { QuickSaleDialog } from '../modules/customer-ledger/ui/QuickSaleDialog.js';
import type { LedgerPort } from '../modules/customer-ledger/ui/ports.js';
import '../modules/customer-ledger/ui/customer-ledger.css';

type Raw = Record<string, unknown>;

interface LedgerSnapshot {
  sales: unknown[];
  receivables: unknown[];
  clientAdvances: Record<string, unknown[]>;
  clientCheques?: Record<string, unknown[]>;
  materials: unknown[];
}

interface LegacyLedger {
  erpSalesBridge?: {
    snapshot(): LedgerSnapshot;
    priceOf(client: string, material: string): number;
    stockOf(material: string, saleId: string): number | null;
    save(order: SaleOrder): Promise<{ sale?: { nf?: unknown; total?: unknown } }>;
  };
  erpReceivablesRequest?: (payload: Raw) => Promise<unknown>;
  erpBanks?: {
    snapshot(): { ready: boolean; list: { cod: string; label: string }[] };
    load(): Promise<unknown>;
  };
  showToast?: (message: string, kind: string, duration?: number) => void;
}

const legacy = (): LegacyLedger => window as unknown as LegacyLedger;
const isRaw = (value: unknown): value is Raw =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (value == null ? '' : String(value).trim());
const money = (value: number): string => 'R$ ' + formatAmount(value);

export function installCustomerLedger(): void {
  let open: { host: HTMLElement; root: Root; view: () => ReactNode } | null = null;
  let bankLoad: Promise<unknown> | null = null;

  const notify = (message: string, kind: 'success' | 'error' | 'info' = 'success') => {
    const toast = legacy().showToast;
    if (toast) toast(message, kind, kind === 'error' ? 9000 : 6000);
    else window.alert(message);
  };

  const snapshot = (): LedgerSnapshot =>
    legacy().erpSalesBridge?.snapshot() ?? { sales: [], receivables: [], clientAdvances: {}, materials: [] };

  function paint(): void {
    if (open) open.root.render(<StrictMode>{open.view()}</StrictMode>);
  }

  function close(): void {
    const current = open;
    open = null;
    if (!current) return;
    current.root.unmount();
    current.host.remove();
  }

  function show(view: () => ReactNode): void {
    close();
    const host = document.createElement('div');
    document.body.appendChild(host);
    open = { host, root: createRoot(host), view };
    paint();
  }

  function port(): LedgerPort {
    const app = legacy();
    const banks = app.erpBanks?.snapshot() ?? { ready: false, list: [] };
    const current = snapshot();
    return {
      today: () => todayISO(),
      banks: banks.list.map((bank) => ({ cod: bank.cod, label: bank.label })),
      banksReady: banks.ready,
      loadBanks: () => {
        if (bankLoad || !app.erpBanks) return;
        bankLoad = app.erpBanks
          .load()
          .catch(() => undefined)
          .finally(() => {
            paint();
            window.setTimeout(() => {
              bankLoad = null;
            }, 30_000);
          });
      },
      materials: current.materials.map((item) => text(item)).filter(Boolean),
      priceOf: (client, material) => Number(app.erpSalesBridge?.priceOf(client, material)) || 0,
      stockOf: (material) => {
        const value = app.erpSalesBridge?.stockOf(material, '');
        return value == null || !Number.isFinite(Number(value)) ? null : Number(value);
      },
      sale: (saleId) => {
        const sale = current.sales.find((item) => isRaw(item) && text(item.id) === saleId);
        if (!isRaw(sale)) return null;
        const cents = current.receivables.reduce<number>(
          (sum, row) =>
            isRaw(row) &&
            text(row.vendaId) === saleId &&
            text(row.status) !== 'Recebido' &&
            text(row.forma) !== 'Permuta'
              ? sum + Math.round((Number(row.valor) || 0) * 100)
              : sum,
          0,
        );
        return { number: text(sale.nf), open: cents / 100 };
      },
      saveSale: async (order) => {
        const bridge = app.erpSalesBridge;
        if (!bridge) throw new Error('Vendas ainda carregando. Tente de novo em instantes.');
        const reply = await bridge.save(order);
        return { number: text(reply.sale?.nf), total: Number(reply.sale?.total) || 0 };
      },
      request: async (payload) => {
        const send = app.erpReceivablesRequest;
        if (!send) throw new Error('Contas a Receber ainda carregando. Tente de novo em instantes.');
        return send(payload);
      },
      notify,
      confirm: (message) => window.confirm(message),
    };
  }

  function quickSale(client: unknown): void {
    const name = text(client);
    if (!name) return notify('Escolha um cliente primeiro.', 'info');
    show(() => <QuickSaleDialog client={name} port={port()} onClose={close} />);
  }

  function receivePayment(client: unknown, saleId: unknown): void {
    const name = text(client);
    if (!name) return notify('Escolha um cliente primeiro.', 'info');
    const sale = text(saleId);
    show(() => <ClientPaymentDialog key={sale} client={name} saleId={sale} port={port()} onClose={close} />);
  }

  function editPayment(paymentId: unknown): void {
    const id = text(paymentId);
    if (!id) return;
    const current = snapshot();
    const original = paymentEditForm(
      id,
      current.receivables,
      current.clientAdvances as Record<string, unknown[]>,
      current.clientCheques ?? {},
    );
    if (!original) return notify('Pagamento não encontrado. Atualize a tela.', 'error');
    show(() => <ClientPaymentEditDialog key={id} original={original} port={port()} onClose={close} />);
  }

  async function reversePayment(paymentId: unknown): Promise<void> {
    const id = text(paymentId);
    if (!id) return;
    const current = snapshot();
    const summary = paymentSummary(
      id,
      current.receivables,
      current.clientAdvances as Record<string, unknown[]>,
      current.clientCheques ?? {},
    );
    const lines = [
      `Estornar o pagamento de ${money(summary.amount)}${summary.date ? ' recebido em ' + summary.date : ''}?`,
      '',
      summary.sales.length ? `As vendas ${summary.sales.join(', ')} voltam a ficar em aberto.` : '',
      summary.cheques.length
        ? `Os cheques ${summary.cheques.join(', ')} saem de Cheques de clientes.`
        : 'O lançamento sai do extrato do banco e do Fluxo de Caixa.',
      summary.credit > 0 ? `O crédito de ${money(summary.credit)} que sobrou deixa de existir.` : '',
      '',
      'Use só quando o pagamento foi lançado errado.',
    ].filter((line, index, all) => line || all[index - 1]);
    if (!window.confirm(lines.join('\n'))) return;
    try {
      await port().request({ action: 'payment-reverse', paymentId: id });
      notify(
        'Pagamento estornado. As vendas voltaram a ficar em aberto e o lançamento saiu do banco.',
        'success',
      );
    } catch (failure) {
      notify(messageOf(failure, 'Não foi possível estornar o pagamento.'), 'error');
    }
  }

  Object.assign(window, {
    erpQuickSaleOpen: quickSale,
    erpClientPaymentOpen: receivePayment,
    erpClientPaymentReverse: (paymentId: unknown) => void reversePayment(paymentId),
    erpClientPaymentEdit: editPayment,
  });
}
