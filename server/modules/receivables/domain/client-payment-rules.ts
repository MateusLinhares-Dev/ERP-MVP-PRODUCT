import { toISODate } from '../../../shared/domain/dates.js';
import { toCents } from '../../../shared/domain/money.js';
import { nameKey } from '../../../shared/domain/person.js';
import { RECEIVED, type Row } from './receivable-rules.js';

export const PAYMENT_METHODS = ['PIX', 'TED', 'Depósito', 'Dinheiro', 'Cheque', 'Boleto', 'Cartão'] as const;
export const CASH_METHOD = 'Dinheiro';
export const CHEQUE_METHOD = 'Cheque';
export const PAYMENT_ACTIVE = 'Ativo';
export const PAYMENT_REVERSED = 'Estornado';
const BARTER = 'Permuta';

const text = (value: unknown): string => (value == null ? '' : String(value).trim());
const isRow = (value: unknown): value is Row =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export interface OpenParcel {
  receivableId: string;
  saleId: string;
  number: string;
  saleDate: string;
  due: string;
  cents: number;
}

export interface Allocation extends OpenParcel {
  appliedCents: number;
  restCents: number;
}

export interface PaymentPlan {
  allocations: Allocation[];
  openCents: number;
  appliedCents: number;
  leftoverCents: number;
}

const byAge = (a: OpenParcel, b: OpenParcel): number =>
  (a.saleDate || '9999').localeCompare(b.saleDate || '9999') ||
  (a.due || '9999').localeCompare(b.due || '9999') ||
  a.number.localeCompare(b.number, 'pt-BR', { numeric: true }) ||
  a.receivableId.localeCompare(b.receivableId);

export function openParcels(receivables: readonly unknown[], client: string, saleId = ''): OpenParcel[] {
  const wanted = nameKey(client);
  if (!wanted) return [];
  return receivables
    .filter(isRow)
    .filter(
      (row) =>
        nameKey(row.cli) === wanted &&
        text(row.status) !== RECEIVED &&
        Boolean(text(row.vendaId)) &&
        text(row.forma) !== BARTER &&
        toCents(row.valor) > 0 &&
        (!saleId || text(row.vendaId) === saleId),
    )
    .map((row) => ({
      receivableId: text(row.id),
      saleId: text(row.vendaId),
      number: text(row.nf),
      saleDate: toISODate(row.data),
      due: toISODate(row.venc),
      cents: toCents(row.valor),
    }))
    .filter((row) => row.receivableId)
    .sort(byAge);
}

export function planPayment(parcels: readonly OpenParcel[], amountCents: number): PaymentPlan {
  let left = Math.max(0, Math.round(amountCents));
  const allocations: Allocation[] = [];
  let openCents = 0;
  for (const parcel of parcels) {
    openCents += parcel.cents;
    if (left <= 0) continue;
    const applied = Math.min(left, parcel.cents);
    left -= applied;
    allocations.push({ ...parcel, appliedCents: applied, restCents: parcel.cents - applied });
  }
  return {
    allocations,
    openCents,
    appliedCents: allocations.reduce((sum, row) => sum + row.appliedCents, 0),
    leftoverCents: left,
  };
}

export const planKey = (plan: PaymentPlan): string =>
  plan.allocations.map((row) => `${row.receivableId}:${row.cents}:${row.appliedCents}`).join('|') +
  `#${plan.leftoverCents}`;

export const paymentNumbers = (allocations: readonly { number: string }[]): string[] => [
  ...new Set(allocations.map((row) => row.number).filter(Boolean)),
];

export function clientPaymentLock(rows: readonly unknown[], action: string): string {
  const row = rows.filter(isRow).find((item) => text(item.clientPaymentId));
  if (!row) return '';
  return `${text(row.nf) ? 'A venda ' + text(row.nf) + ' tem' : 'Esta conta tem'} recebimento lançado pelo "Receber pagamento" da ficha do cliente (${text(row.dataReceb) || 'sem data'}). Para ${action}, abra a ficha do cliente e use "Estornar" na linha do pagamento.`;
}
