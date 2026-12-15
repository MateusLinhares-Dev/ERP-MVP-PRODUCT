import {
  blankItem,
  blankOrder,
  lineTotal,
  matchMaterials,
  methodNeedsBank,
  numberOf,
  orderTotals,
  validateOrder,
} from '../../../../server/modules/sales/domain/sale-order.js';
import type { OrderItem, SaleOrder } from '../../../../server/modules/sales/domain/sale-order.js';
import { isISODate } from '../../../shared/domain/dates.js';
import { toFieldText } from '../../../shared/domain/decimal.js';

export const RECEIPT_METHODS = ['PIX', 'TED', 'Dinheiro', 'Depósito', 'Boleto', 'Cartão'] as const;

export interface QuickLine {
  key: string;
  material: string;
  quantity: string;
  price: string;
}

export interface QuickSaleForm {
  client: string;
  date: string;
  lines: QuickLine[];
  received: boolean;
  due: string;
  receiptDate: string;
  method: string;
  bank: string;
  notes: string;
}

let sequence = 0;

export function blankLine(): QuickLine {
  return { key: 'q' + ++sequence, material: '', quantity: '', price: '' };
}

export function blankQuickSale(client: string, today: string): QuickSaleForm {
  return {
    client,
    date: today,
    lines: [blankLine()],
    received: false,
    due: today,
    receiptDate: today,
    method: 'PIX',
    bank: '',
    notes: '',
  };
}

const touched = (line: QuickLine): boolean =>
  Boolean(line.material.trim() || line.quantity.trim() || line.price.trim());

function itemOf(line: QuickLine): OrderItem {
  return {
    ...blankItem(),
    key: line.key,
    material: line.material.trim(),
    quantity: line.quantity,
    price: line.price,
  };
}

export const lineAmount = (line: QuickLine): number => lineTotal(itemOf(line));

export function quickTotal(form: QuickSaleForm): number {
  return orderTotals({ ...blankOrder(form.date), items: form.lines.filter(touched).map(itemOf) }).total;
}

export function quickOrder(form: QuickSaleForm): SaleOrder {
  const items = form.lines.filter(touched).map(itemOf);
  const draft: SaleOrder = { ...blankOrder(form.date, form.client.trim()), items, notes: form.notes.trim() };
  const total = orderTotals(draft).total;
  if (total <= 0) return draft;
  const bank = form.received && methodNeedsBank(form.method) ? form.bank : '';
  return {
    ...draft,
    installments: [
      {
        key: 'p0',
        receivableId: '',
        dueDate: form.received ? form.receiptDate : form.due,
        amount: toFieldText(total),
        method: form.received ? form.method : '',
        bank,
        received: form.received,
        notes: '',
      },
    ],
  };
}

export function quickSaleProblem(form: QuickSaleForm, materials: readonly string[], today: string): string {
  if (!form.client.trim()) return 'Escolha o cliente.';
  if (!isISODate(form.date)) return 'Informe a data da venda.';
  const lines = form.lines.filter(touched);
  if (!lines.length) return 'Informe pelo menos um material com peso e preço.';
  for (const [index, line] of form.lines.entries()) {
    if (!touched(line)) continue;
    const row = index + 1;
    if (!line.material.trim()) return `Escolha o material da linha ${row}.`;
    if (numberOf(line.quantity) <= 0) return `Informe o peso (kg) da linha ${row}.`;
    if (numberOf(line.price) <= 0) return `Informe o preço por kg da linha ${row}.`;
  }
  const order = quickOrder(form);
  const matched = matchMaterials(order, materials);
  if (matched.error) return matched.error;
  if (form.received) {
    if (!isISODate(form.receiptDate)) return 'Informe a data em que o dinheiro entrou.';
    if (form.receiptDate > today) return 'A data do recebimento não pode ser depois de hoje.';
    if (!(RECEIPT_METHODS as readonly string[]).includes(form.method))
      return 'Escolha a forma do recebimento.';
    if (methodNeedsBank(form.method) && !form.bank) return 'Escolha o banco onde o dinheiro entrou.';
  } else if (!isISODate(form.due)) return 'Informe o vencimento.';
  return validateOrder(matched.order, []);
}

export function readyOrder(form: QuickSaleForm, materials: readonly string[]): SaleOrder {
  return matchMaterials(quickOrder(form), materials).order;
}
