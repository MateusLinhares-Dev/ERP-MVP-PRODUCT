import type { SaleOrder } from '../../../../server/modules/sales/domain/sale-order.js';

export interface LedgerBank {
  cod: string;
  label: string;
}

export interface SaleInfo {
  number: string;
  open: number;
}

export interface LedgerPort {
  today(): string;
  banks: LedgerBank[];
  banksReady: boolean;
  loadBanks(): void;
  materials: string[];
  priceOf(client: string, material: string): number;
  stockOf(material: string): number | null;
  sale(saleId: string): SaleInfo | null;
  saveSale(order: SaleOrder): Promise<{ number: string; total: number }>;
  request(payload: Record<string, unknown>): Promise<unknown>;
  notify(message: string, kind?: 'success' | 'error' | 'info'): void;
  confirm(message: string): boolean;
}
