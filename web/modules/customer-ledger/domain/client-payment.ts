import { PAYMENT_METHODS } from '../../../../server/modules/receivables/domain/client-payment-rules.js';
import { isISODate, toISODate } from '../../../shared/domain/dates.js';
import { parseDecimal } from '../../../shared/domain/decimal.js';

export { PAYMENT_METHODS };

export interface ChequeDraft {
  key: number;
  num: string;
  banco: string;
  valor: string;
  bomPara: string;
}

export interface PaymentForm {
  client: string;
  saleId: string;
  amount: string;
  date: string;
  method: string;
  bank: string;
  cheques: ChequeDraft[];
}

export const CHEQUE = 'Cheque';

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

export const needsBank = (method: string): boolean => method !== 'Dinheiro' && method !== CHEQUE;

export const blankCheque = (key: number): ChequeDraft => ({
  key,
  num: '',
  banco: '',
  valor: '',
  bomPara: '',
});

export function blankPayment(client: string, saleId: string, today: string): PaymentForm {
  return { client, saleId, amount: '', date: today, method: 'PIX', bank: '', cheques: [] };
}

export function chequesTotal(cheques: readonly ChequeDraft[]): number {
  return (
    cheques.reduce((sum, cheque) => {
      const value = parseDecimal(cheque.valor);
      return sum + (value != null && value > 0 ? Math.round(value * 100) : 0);
    }, 0) / 100
  );
}

function chequePayload(
  cheques: readonly ChequeDraft[],
): { ok: true; list: Raw[] } | { ok: false; message: string } {
  if (!cheques.length) return { ok: false, message: 'Adicione o cheque recebido: número e valor.' };
  const list: Raw[] = [];
  for (const [index, cheque] of cheques.entries()) {
    const value = parseDecimal(cheque.valor);
    if (!cheque.num.trim() || value == null || value <= 0)
      return { ok: false, message: `Preencha número e valor do cheque ${index + 1}.` };
    if (cheque.bomPara && !isISODate(cheque.bomPara))
      return { ok: false, message: `Data "bom para" inválida no cheque ${index + 1}.` };
    list.push({ num: cheque.num.trim(), banco: cheque.banco.trim(), valor: value, bomPara: cheque.bomPara });
  }
  return { ok: true, list };
}

export function paymentRequest(
  form: PaymentForm,
  today: string,
): { ok: true; payload: Raw } | { ok: false; message: string } {
  const fail = (message: string) => ({ ok: false as const, message });
  if (!form.client.trim()) return fail('Escolha o cliente.');
  if (form.method === CHEQUE) {
    if (!isISODate(form.date)) return fail('Informe a data em que recebeu o cheque.');
    if (form.date > today) return fail('A data do pagamento não pode ser depois de hoje.');
    const cheques = chequePayload(form.cheques);
    if (!cheques.ok) return fail(cheques.message);
    const payload: Raw = {
      client: form.client.trim(),
      date: form.date,
      method: CHEQUE,
      cheques: cheques.list,
    };
    if (form.saleId) payload.saleId = form.saleId;
    return { ok: true, payload };
  }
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
  cheques: string[];
}

export function paymentSummary(
  paymentId: string,
  receivables: readonly unknown[],
  advances: Record<string, readonly unknown[]>,
  cheques: Record<string, readonly unknown[]> = {},
): PaymentSummary {
  const summary: PaymentSummary = { id: paymentId, date: '', amount: 0, sales: [], credit: 0, cheques: [] };
  for (const list of Object.values(cheques))
    for (const row of Array.isArray(list) ? list : [])
      if (isRaw(row) && text(row.clientPaymentId) === paymentId && text(row.num))
        summary.cheques.push(text(row.num));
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

export interface PaymentEditForm {
  paymentId: string;
  client: string;
  amount: number;
  sales: string[];
  credit: number;
  date: string;
  method: string;
  bank: string;
  cheques: ChequeDraft[];
}

const rows = (list: unknown): Raw[] => (Array.isArray(list) ? list.filter(isRaw) : []);

export function paymentEditForm(
  paymentId: string,
  receivables: readonly unknown[],
  advances: Record<string, readonly unknown[]>,
  cheques: Record<string, readonly unknown[]> = {},
): PaymentEditForm | null {
  const summary = paymentSummary(paymentId, receivables, advances, cheques);
  const mine = (row: Raw) => text(row.clientPaymentId) === paymentId;
  const receivable = rows(receivables).find((row) => mine(row) && text(row.status) === 'Recebido');
  let client = receivable ? text(receivable.cli) : '';
  let credit: Raw | undefined;
  for (const [name, list] of Object.entries(advances)) {
    credit = rows(list).find(mine);
    if (credit) {
      client ||= name;
      break;
    }
  }
  const source = receivable ?? credit;
  if (!source) return null;
  const drafts: ChequeDraft[] = [];
  for (const [name, list] of Object.entries(cheques))
    for (const row of rows(list).filter(mine)) {
      client ||= name;
      drafts.push({
        key: drafts.length + 1,
        num: text(row.num),
        banco: text(row.banco),
        valor: formatChequeValue(amount(row.valor)),
        bomPara: toISODate(row.bomPara),
      });
    }
  const method = text(source.forma);
  return {
    paymentId,
    client,
    amount: summary.amount,
    sales: summary.sales,
    credit: summary.credit,
    date: toISODate(receivable ? source.dataReceb : source.data),
    method: (PAYMENT_METHODS as readonly string[]).includes(method) ? method : '',
    bank: text(source.bancoCod),
    cheques: drafts,
  };
}

const formatChequeValue = (value: number): string =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const editKey = (form: PaymentEditForm): string =>
  JSON.stringify([
    form.date,
    form.method,
    form.method === CHEQUE ? '' : form.bank,
    form.cheques.map((cheque) => [cheque.num.trim(), cheque.banco.trim(), cheque.bomPara]),
  ]);

export function paymentEditRequest(
  form: PaymentEditForm,
  original: PaymentEditForm,
  today: string,
): { ok: true; payload: Raw } | { ok: false; message: string } {
  const fail = (message: string) => ({ ok: false as const, message });
  if (!isISODate(form.date)) return fail('Informe a data do pagamento.');
  if (form.date > today) return fail('A data do pagamento não pode ser depois de hoje.');
  if (!(PAYMENT_METHODS as readonly string[]).includes(form.method))
    return fail('Escolha a forma do pagamento.');
  if (needsBank(form.method) && !form.bank) return fail('Escolha o banco onde o dinheiro entrou.');
  if (form.method === CHEQUE)
    for (const [index, cheque] of form.cheques.entries()) {
      if (!cheque.num.trim()) return fail(`Preencha o número do cheque ${index + 1}.`);
      if (cheque.bomPara && !isISODate(cheque.bomPara))
        return fail(`Data "bom para" inválida no cheque ${index + 1}.`);
    }
  if (editKey(form) === editKey(original))
    return fail('Nada foi mudado. Corrija a data, a forma, o banco ou os cheques.');
  const payload: Raw = {
    action: 'payment-edit',
    paymentId: form.paymentId,
    date: form.date,
    method: form.method,
  };
  if (form.method !== CHEQUE && form.bank) payload.bank = form.bank;
  if (form.method === CHEQUE)
    payload.cheques = form.cheques.map((cheque) => ({
      num: cheque.num.trim(),
      banco: cheque.banco.trim(),
      bomPara: cheque.bomPara,
    }));
  return { ok: true, payload };
}
