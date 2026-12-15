import { PAYMENT_METHODS } from '../../../../server/modules/receivables/domain/client-payment-rules.js';
import { isISODate } from '../../../shared/domain/dates.js';
import { parseDecimal } from '../../../shared/domain/decimal.js';

export { PAYMENT_METHODS };

export interface PaymentForm {
  client: string;
  saleId: string;
  amount: string;
  date: string;
  method: string;
  bank: string;
}

export interface PreviewAllocation {
  receivableId: string;
  saleId: string;
  number: string;
  saleDate: string;
  due: string;
  open: number;
  applied: number;
  rest: number;
}

export interface PaymentPreview {
  client: string;
  amount: number;
  open: number;
  applied: number;
  leftover: number;
  allocations: PreviewAllocation[];
  key: string;
}

type Raw = Record<string, unknown>;
const isRaw = (value: unknown): value is Raw =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (value == null ? '' : String(value).trim());
const amount = (value: unknown): number => (Number.isFinite(Number(value)) ? Number(value) : 0);

export const needsBank = (method: string): boolean => method !== 'Dinheiro';

export function blankPayment(client: string, saleId: string, today: string): PaymentForm {
  return { client, saleId, amount: '', date: today, method: 'PIX', bank: '' };
}

export function paymentRequest(
  form: PaymentForm,
  today: string,
): { ok: true; payload: Raw } | { ok: false; message: string } {
  const fail = (message: string) => ({ ok: false as const, message });
  if (!form.client.trim()) return fail('Escolha o cliente.');
  const value = form.saleId ? null : parseDecimal(form.amount);
  if (!form.saleId && (value == null || value <= 0)) return fail('Informe o valor recebido.');
  if (!isISODate(form.date)) return fail('Informe a data em que o dinheiro entrou.');
  if (form.date > today) return fail('A data do pagamento não pode ser depois de hoje.');
  if (!(PAYMENT_METHODS as readonly string[]).includes(form.method))
    return fail('Escolha a forma do pagamento.');
  if (needsBank(form.method) && !form.bank) return fail('Escolha o banco onde o dinheiro entrou.');
  const payload: Raw = { client: form.client.trim(), date: form.date, method: form.method };
  if (form.bank) payload.bank = form.bank;
  if (form.saleId) payload.saleId = form.saleId;
  else payload.amount = value;
  return { ok: true, payload };
}

export function paymentPreview(reply: unknown): PaymentPreview {
  const source = isRaw(reply) ? reply : {};
  const allocations = (Array.isArray(source.allocations) ? source.allocations : [])
    .filter(isRaw)
    .map((row) => ({
      receivableId: text(row.receivableId),
      saleId: text(row.saleId),
      number: text(row.number),
      saleDate: text(row.saleDate),
      due: text(row.due),
      open: amount(row.open),
      applied: amount(row.applied),
      rest: amount(row.rest),
    }));
  return {
    client: text(source.client),
    amount: amount(source.amount),
    open: amount(source.open),
    applied: amount(source.applied),
    leftover: amount(source.leftover),
    allocations,
    key: text(source.key),
  };
}

export interface PaymentSummary {
  id: string;
  date: string;
  amount: number;
  sales: string[];
  credit: number;
}

export function paymentSummary(
  paymentId: string,
  receivables: readonly unknown[],
  advances: Record<string, readonly unknown[]>,
): PaymentSummary {
  const summary: PaymentSummary = { id: paymentId, date: '', amount: 0, sales: [], credit: 0 };
  let cents = 0;
  let creditCents = 0;
  for (const row of receivables) {
    if (!isRaw(row) || text(row.clientPaymentId) !== paymentId || text(row.status) !== 'Recebido') continue;
    cents += Math.round(amount(row.valor) * 100);
    summary.date ||= text(row.dataReceb);
    const number = text(row.nf);
    if (number && !summary.sales.includes(number)) summary.sales.push(number);
  }
  for (const list of Object.values(advances))
    for (const row of Array.isArray(list) ? list : []) {
      if (!isRaw(row) || text(row.clientPaymentId) !== paymentId) continue;
      const original = amount(row.valorOriginal) > 0 ? amount(row.valorOriginal) : amount(row.valor);
      creditCents += Math.round(original * 100);
      summary.date ||= text(row.data);
    }
  summary.amount = (cents + creditCents) / 100;
  summary.credit = creditCents / 100;
  return summary;
}
