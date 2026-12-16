import type { Database } from 'firebase-admin/database';
import type { Identity } from '../../../shared/auth/identity.js';
import { businessTodayISO } from '../../../shared/domain/business-date.js';
import { isISODate, toBRDate, wrongYear } from '../../../shared/domain/dates.js';
import { formatAmount, fromCents, toCents } from '../../../shared/domain/money.js';
import { fail } from '../../../shared/errors/app-error.js';
import { customerLockPath, withLocks } from '../../../shared/firebase/locks.js';
import { canonicalCustomerName } from '../../customers/application/registered-name.js';
import { advanceUsed, nextAdvanceCode } from '../domain/client-credit-rules.js';
import {
  CASH_METHOD,
  CHEQUE_METHOD,
  PAYMENT_ACTIVE,
  PAYMENT_METHODS,
  PAYMENT_REVERSED,
  openParcels,
  paymentNumbers,
  planKey,
  planPayment,
  type PaymentPlan,
} from '../domain/client-payment-rules.js';
import {
  RECEIVED,
  cleanCheques,
  listOf,
  money,
  type ChequeInput,
  type Row,
} from '../domain/receivable-rules.js';

export interface PaymentContext {
  db: Database;
  identity: Identity;
  now: () => number;
  uuid: () => string;
}

const ID = /^[A-Za-z0-9_-]{1,120}$/;
const KEY_CHARS = /[.#$/[\]]/;
const text = (value: unknown, max = 200): string =>
  String(value ?? '')
    .trim()
    .slice(0, max);
const clean = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const actor = (identity: Identity): string => text(identity.erpUser || identity.uid, 80);
const brl = (cents: number): string => 'R$ ' + formatAmount(fromCents(cents));
const isRow = (value: unknown): value is Row =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

async function read(db: Database, path: string): Promise<unknown> {
  return (await db.ref(path).get()).val();
}

function keyed(value: unknown): Row[] {
  return Object.entries(isRow(value) ? value : {})
    .filter((entry): entry is [string, Row] => isRow(entry[1]))
    .map(([key, row]) => ({ ...row, id: text(row.id, 130) || key }));
}

const lock = <T>(context: PaymentContext, client: string, work: () => Promise<T>): Promise<T> =>
  withLocks(
    context.db,
    [customerLockPath(client)],
    {
      now: context.now,
      uuid: context.uuid,
      code: 'RECEIVABLE_IN_PROGRESS',
      message:
        'Outra operação deste cliente está em andamento (venda, recebimento ou crédito). Aguarde alguns segundos e tente de novo.',
    },
    work,
  );

interface PaymentInput {
  client: string;
  amountCents: number;
  date: string;
  method: string;
  bank: { cod: string; banco: string } | null;
  saleId: string;
  cheques: ChequeInput[];
}

const OPEN_CHEQUE = 'Pendente';

function chequesOf(body: Row): ChequeInput[] {
  const { cheques, problem } = cleanCheques(body.cheques);
  if (problem) fail(422, problem.code, problem.message);
  if (!cheques.length) fail(422, 'CHEQUES_REQUIRED', 'Informe o número e o valor de cada cheque recebido.');
  return cheques;
}

async function bankOf(db: Database, code: string): Promise<{ cod: string; banco: string }> {
  const bank = listOf(await read(db, 'erp/bancos')).find(
    (item) => text(item.cod) === code || text(item.id) === code,
  );
  if (!bank) fail(422, 'BANK_NOT_FOUND', 'Conta bancária não encontrada. Atualize a tela.');
  return { cod: text(bank?.cod) || code, banco: text(bank?.banco) };
}

function paymentDate(value: unknown, today: string): string {
  const date = text(value, 10);
  if (!isISODate(date)) fail(422, 'INVALID_DATE', 'Informe a data do pagamento.');
  const year = wrongYear(date, 'A data do pagamento');
  if (year) fail(422, 'INVALID_DATE', year);
  if (date > today)
    fail(
      422,
      'INVALID_DATE',
      'A data do pagamento não pode ser depois de hoje. Lance no dia em que o dinheiro entrou.',
    );
  return date;
}

function paymentMethod(value: unknown): string {
  const method = text(value, 40);
  if (!(PAYMENT_METHODS as readonly string[]).includes(method))
    fail(422, 'INVALID_METHOD', 'Escolha a forma do pagamento: ' + PAYMENT_METHODS.join(', ') + '.');
  return method;
}

async function paymentBank(
  db: Database,
  method: string,
  value: unknown,
): Promise<{ cod: string; banco: string } | null> {
  const bankCode = method === CHEQUE_METHOD ? '' : text(value, 130);
  if (!bankCode && method !== CASH_METHOD && method !== CHEQUE_METHOD)
    fail(
      422,
      'BANK_REQUIRED',
      'Escolha a conta bancária onde o dinheiro entrou. Sem conta, só para dinheiro em caixa.',
    );
  return bankCode ? bankOf(db, bankCode) : null;
}

async function paymentInput(context: PaymentContext, body: Row, today: string): Promise<PaymentInput> {
  const typed = text(body.client, 160).replace(/\s+/g, ' ');
  if (!typed) fail(422, 'CLIENT_REQUIRED', 'Escolha o cliente.');
  const client = await canonicalCustomerName(context.db, typed);
  if (KEY_CHARS.test(client))
    fail(
      422,
      'INVALID_CLIENT',
      'O nome deste cliente tem . # $ [ ] / e não pode receber pagamento. Corrija o cadastro.',
    );
  const saleId = text(body.saleId, 130);
  if (saleId && !ID.test(saleId)) fail(422, 'INVALID_SALE', 'Venda inválida. Atualize a tela.');
  const date = paymentDate(body.date, today);
  const method = paymentMethod(body.method);
  const byCheque = method === CHEQUE_METHOD;
  const cheques = byCheque ? chequesOf(body) : [];
  const bank = await paymentBank(context.db, method, body.bank);
  const value = body.amount == null || body.amount === '' ? null : money(body.amount);
  if (body.amount != null && body.amount !== '' && (value == null || value <= 0 || value > 1e10))
    fail(422, 'INVALID_AMOUNT', 'Informe um valor maior que zero.');
  if (byCheque) {
    const total = cheques.reduce((sum, cheque) => sum + toCents(cheque.valor), 0);
    if (value != null && toCents(value) !== total)
      fail(
        422,
        'INVALID_AMOUNT',
        `Os cheques somam ${brl(total)}, diferente do valor recebido (${brl(toCents(value))}). Confira os valores.`,
      );
    return { client, amountCents: saleId && value == null ? -1 : total, date, method, bank, saleId, cheques };
  }
  if (value == null && !saleId) fail(422, 'INVALID_AMOUNT', 'Informe o valor recebido.');
  return { client, amountCents: value == null ? -1 : toCents(value), date, method, bank, saleId, cheques };
}

function chequeTotal(input: PaymentInput): number {
  return input.cheques.reduce((sum, cheque) => sum + toCents(cheque.valor), 0);
}

async function planFor(context: PaymentContext, input: PaymentInput) {
  const receivables = keyed(await read(context.db, 'erp/contasReceber'));
  const parcels = openParcels(receivables, input.client, input.saleId);
  if (input.saleId && !parcels.length)
    fail(409, 'SALE_SETTLED', 'Esta venda não tem parcela em aberto. Atualize a tela.');
  const openCents = parcels.reduce((sum, row) => sum + row.cents, 0);
  if (input.saleId && input.cheques.length && chequeTotal(input) !== openCents)
    fail(
      422,
      'INVALID_AMOUNT',
      `Os cheques somam ${brl(chequeTotal(input))} e a venda tem ${brl(openCents)} em aberto. Para valor diferente, use Receber pagamento.`,
    );
  const amountCents = input.amountCents < 0 ? openCents : input.amountCents;
  if (input.saleId && amountCents !== openCents)
    fail(
      422,
      'INVALID_AMOUNT',
      `O recebimento desta venda é do valor em aberto (${brl(openCents)}). Para valor diferente, use Receber pagamento.`,
    );
  const plan = planPayment(parcels, amountCents);
  const rows = new Map(receivables.map((row) => [text(row.id, 130), row]));
  return { plan, amountCents, rows };
}

function previewOf(input: PaymentInput, plan: PaymentPlan, amountCents: number) {
  return {
    client: input.client,
    date: input.date,
    method: input.method,
    bank: input.bank,
    amount: fromCents(amountCents),
    open: fromCents(plan.openCents),
    applied: fromCents(plan.appliedCents),
    leftover: fromCents(plan.leftoverCents),
    allocations: plan.allocations.map((row) => ({
      receivableId: row.receivableId,
      saleId: row.saleId,
      number: row.number,
      saleDate: row.saleDate,
      due: row.due,
      open: fromCents(row.cents),
      applied: fromCents(row.appliedCents),
      rest: fromCents(row.restCents),
    })),
    cheques: input.cheques.map((cheque) => ({ ...cheque })),
    key: planKey(plan),
  };
}

export async function previewClientPayment(context: PaymentContext, body: Row) {
  const today = businessTodayISO(context.now());
  const input = await paymentInput(context, body, today);
  const { plan, amountCents } = await planFor(context, input);
  return { action: 'payment-preview', ...previewOf(input, plan, amountCents) };
}

function newId(context: PaymentContext, prefix: string, sequence: number): string {
  return (
    prefix + context.now().toString(36) + sequence.toString(36) + context.uuid().replace(/-/g, '').slice(0, 6)
  );
}

function received(row: Row, input: PaymentInput, context: PaymentContext, paymentId: string): Row {
  const next: Row = {
    ...row,
    status: RECEIVED,
    dataReceb: toBRDate(input.date),
    forma: input.method,
    banco: input.bank ? input.bank.banco : '—',
    bancoCod: input.bank ? input.bank.cod : '',
    recebidoPor: actor(context.identity),
    atualizadoEm: context.now(),
    clientPaymentId: paymentId,
  };
  delete next.movBancoId;
  delete next.chequesRecebimento;
  return next;
}

function leftoverAdvance(
  list: readonly Row[],
  input: PaymentInput,
  context: PaymentContext,
  paymentId: string,
  cents: number,
): Row {
  const seed = parseInt(context.uuid().replace(/-/g, '').slice(0, 8), 16) / 2 ** 32;
  const cod = nextAdvanceCode(new Set(list.map((item) => text(item.cod))), context.now(), () => seed);
  return {
    cod,
    valor: fromCents(cents),
    valorOriginal: fromCents(cents),
    data: toBRDate(input.date),
    forma: input.method,
    vinculo: '',
    obs: 'Sobra do pagamento recebido pela ficha em ' + toBRDate(input.date),
    bancoCod: input.bank ? input.bank.cod : '',
    bancoNome: input.bank ? input.bank.banco : '',
    status: 'Pendente',
    criadoPor: actor(context.identity),
    clientPaymentId: paymentId,
  };
}

export async function receiveClientPayment(context: PaymentContext, body: Row) {
  const today = businessTodayISO(context.now());
  const input = await paymentInput(context, body, today);
  const expected = text(body.expected, 20000);
  if (!expected) fail(422, 'PREVIEW_REQUIRED', 'Confira a prévia do pagamento antes de confirmar.');
  return lock(context, input.client, async () => {
    const { plan, amountCents, rows } = await planFor(context, input);
    if (planKey(plan) !== expected)
      fail(
        409,
        'PAYMENT_CHANGED',
        'As vendas em aberto deste cliente mudaram desde a prévia. Feche e abra o pagamento de novo para conferir.',
      );
    const paymentId = newId(context, 'FP', 0);
    const updates: Row = { 'erp/_ts': context.now() };
    let cheques: Row[] | null = null;
    if (input.cheques.length) {
      const current = listOf(await read(context.db, 'erp/chequesCli/' + input.client));
      const taken = input.cheques.find((cheque) =>
        current.some((item) => text(item.num) === cheque.num && text(item.banco) === cheque.banco),
      );
      if (taken)
        fail(409, 'CHEQUE_EXISTS', `O cheque nº ${taken.num} já está na lista de cheques deste cliente.`);
      cheques = [...current, ...chequeRows(input, paymentId, paymentNumbers(plan.allocations))];
      updates['erp/chequesCli/' + input.client] = clean(cheques);
    }
    const changed: Row[] = [];
    const allocations: Row[] = [];
    let sequence = 0;
    for (const row of plan.allocations) {
      const stored = rows.get(row.receivableId) as Row;
      const previous = {
        forma: text(stored.forma, 40) || '—',
        banco: text(stored.banco, 160) || '—',
        bancoCod: text(stored.bancoCod, 130),
      };
      const entry: Row = {
        receivableId: row.receivableId,
        vendaId: row.saleId,
        nf: row.number,
        valor: fromCents(row.appliedCents),
        aberto: fromCents(row.cents),
        anterior: previous,
      };
      if (row.restCents > 0) {
        const partId = newId(context, 'CR', ++sequence);
        const rest: Row = { ...stored, valor: fromCents(row.restCents), atualizadoEm: context.now() };
        const part = received(
          { ...stored, id: partId, valor: fromCents(row.appliedCents), parteDe: row.receivableId },
          input,
          context,
          paymentId,
        );
        part.criadoEm = new Date(context.now()).toISOString();
        updates['erp/contasReceber/' + row.receivableId] = clean(rest);
        updates['erp/contasReceber/' + partId] = clean(part);
        changed.push(rest, part);
        entry.partId = partId;
      } else {
        const next = received(stored, input, context, paymentId);
        updates['erp/contasReceber/' + row.receivableId] = clean(next);
        changed.push(next);
      }
      allocations.push(entry);
    }
    let advance: Row | null = null;
    let advances: Row[] | null = null;
    if (plan.leftoverCents > 0) {
      const list = listOf(await read(context.db, 'erp/adtCli/' + input.client));
      advance = leftoverAdvance(list, input, context, paymentId, plan.leftoverCents);
      advances = [...list, advance];
      updates['erp/adtCli/' + input.client] = clean(advances);
    }
    const movement = (await bankMovementDue(context.db, input.bank, input.date))
      ? paymentMovement(context, {
          id: '',
          client: input.client,
          bank: input.bank as { cod: string; banco: string },
          date: input.date,
          numbers: paymentNumbers(plan.allocations),
          leftoverCents: plan.leftoverCents,
          amountCents,
          paymentId,
        })
      : null;
    if (movement) updates['erp/lancBanco/' + text(movement.id)] = movement;
    const record: Row = {
      id: paymentId,
      cliente: input.client,
      data: toBRDate(input.date),
      valor: fromCents(amountCents),
      forma: input.method,
      bancoCod: input.bank ? input.bank.cod : '',
      bancoNome: input.bank ? input.bank.banco : '',
      movBancoId: movement ? movement.id : '',
      cheques: input.cheques.map((cheque) => ({ num: cheque.num, banco: cheque.banco, valor: cheque.valor })),
      vendaUnica: input.saleId,
      alocacoes: allocations,
      sobra: advance ? { cod: advance.cod, valor: advance.valor } : null,
      status: PAYMENT_ACTIVE,
      criadoPor: actor(context.identity),
      criadoEm: new Date(context.now()).toISOString(),
    };
    updates['erp/clientPayments/' + paymentId] = clean(record);
    await context.db.ref().update(updates);
    return {
      action: 'payment-receive',
      payment: clean(record),
      client: input.client,
      receivables: clean(changed),
      advances: advances ? { client: input.client, list: clean(advances) } : null,
      cheques: cheques ? { client: input.client, list: clean(cheques) } : null,
      bankMovements: movement ? [movement] : [],
    };
  });
}

async function bankMovementDue(
  db: Database,
  bank: { cod: string; banco: string } | null,
  date: string,
): Promise<boolean> {
  if (!bank) return false;
  const cutoff = text(await read(db, 'erp/config/legacyRepairs/bankMovement/cutoffDate'), 10);
  return !(cutoff && date < cutoff);
}

interface MovementInput {
  id: string;
  client: string;
  bank: { cod: string; banco: string };
  date: string;
  numbers: string[];
  leftoverCents: number;
  amountCents: number;
  paymentId: string;
}

function paymentMovement(context: PaymentContext, input: MovementInput): Row {
  return {
    id: input.id || 'LB-FP-' + context.now() + '-' + context.uuid().replace(/-/g, '').slice(0, 6),
    bancoCod: input.bank.cod,
    data: toBRDate(input.date),
    descricao:
      'Recebto pagamento: ' +
      input.client +
      (input.numbers.length ? ' (' + input.numbers.join(', ') + ')' : '') +
      (input.leftoverCents > 0 ? ' + crédito ' + brl(input.leftoverCents) : ''),
    tipo: 'Entrada',
    valor: fromCents(input.amountCents),
    clientPaymentId: input.paymentId,
    origem: 'pagamento-ficha',
  };
}

function chequeRows(input: PaymentInput, paymentId: string, numbers: string[]): Row[] {
  const sales = numbers.join(', ');
  return input.cheques.map((cheque) => ({
    num: cheque.num,
    data: toBRDate(input.date),
    bomPara: cheque.bomPara ? toBRDate(cheque.bomPara) : '',
    valor: cheque.valor,
    banco: cheque.banco,
    tipo: 'Recebimento',
    vinculo: sales,
    emitente: input.client,
    obs: 'Recebido pela ficha do cliente' + (sales ? ' — vendas ' + sales : ''),
    status: OPEN_CHEQUE,
    motivoDevolucao: '',
    clientPaymentId: paymentId,
  }));
}

function reversalProblem(message: string): never {
  return fail(409, 'PAYMENT_CHANGED', message);
}

function reopened(row: Row, previous: Row, context: PaymentContext): Row {
  const next: Row = {
    ...row,
    status: 'Pendente',
    dataReceb: '',
    forma: text(previous.forma, 40) || '—',
    banco: text(previous.banco, 160) || '—',
    bancoCod: text(previous.bancoCod, 130),
    atualizadoEm: context.now(),
    alteradoPor: actor(context.identity),
  };
  delete next.clientPaymentId;
  delete next.recebidoPor;
  delete next.movBancoId;
  delete next.parteDe;
  return next;
}

export async function reverseClientPayment(context: PaymentContext, body: Row) {
  const paymentId = text(body.paymentId, 130);
  if (!ID.test(paymentId)) fail(422, 'INVALID_PAYMENT', 'Pagamento inválido. Atualize a tela.');
  const first = await read(context.db, 'erp/clientPayments/' + paymentId);
  if (!isRow(first)) fail(404, 'PAYMENT_NOT_FOUND', 'Pagamento não encontrado. Atualize a tela.');
  const client = text((first as Row).cliente, 160);
  return lock(context, client, async () => {
    const record = (await read(context.db, 'erp/clientPayments/' + paymentId)) as Row | null;
    if (!isRow(record)) return fail(404, 'PAYMENT_NOT_FOUND', 'Pagamento não encontrado. Atualize a tela.');
    if (text(record.status) !== PAYMENT_ACTIVE)
      fail(409, 'PAYMENT_REVERSED', 'Este pagamento já foi estornado. Atualize a tela.');
    const updates: Row = { 'erp/_ts': context.now() };
    const sobra = isRow(record.sobra) ? record.sobra : null;
    let advances: Row[] | null = null;
    if (sobra && text(sobra.cod)) {
      const list = listOf(await read(context.db, 'erp/adtCli/' + client));
      const advance = list.find((item) => text(item.cod) === text(sobra.cod));
      if (!advance)
        reversalProblem(
          `O crédito ${text(sobra.cod)} que sobrou deste pagamento não está mais na lista do cliente. Nada foi alterado.`,
        );
      const item = advance as Row;
      if (advanceUsed(item) || toCents(item.valor) !== toCents(sobra.valor))
        fail(
          409,
          'PAYMENT_CREDIT_USED',
          `A sobra deste pagamento (${brl(toCents(sobra.valor))}) já foi usada como crédito` +
            (text(item.vinculo) ? ' na venda ' + text(item.vinculo) : ' em uma venda') +
            '. Primeiro tire esse crédito da venda (Vendas → editar), depois estorne o pagamento.',
        );
      advances = list.filter((entry) => entry !== advance);
      updates['erp/adtCli/' + client] = clean(advances);
    }
    let cheques: Row[] | null = null;
    if (listOf(record.cheques).length) {
      const list = listOf(await read(context.db, 'erp/chequesCli/' + client));
      const mine = (row: Row): boolean => text(row.clientPaymentId) === paymentId;
      const blocked = list
        .filter((row) => mine(row) && (text(row.status) || OPEN_CHEQUE) !== OPEN_CHEQUE)
        .map((row) => text(row.num) + ' (' + text(row.status) + ')');
      if (blocked.length)
        fail(
          409,
          'CHEQUE_ALREADY_USED',
          `Os cheques ${blocked.join(', ')} deste pagamento já mudaram de situação. Volte a situação para Pendente em Cheques de clientes antes de estornar.`,
        );
      cheques = list.filter((row) => !mine(row));
      updates['erp/chequesCli/' + client] = clean(cheques);
    }
    const restored: Row[] = [];
    const removed: string[] = [];
    for (const entry of listOf(record.alocacoes)) {
      const receivableId = text(entry.receivableId, 130);
      const partId = text(entry.partId, 130);
      const previous = isRow(entry.anterior) ? entry.anterior : {};
      const target = partId || receivableId;
      const row = await read(context.db, 'erp/contasReceber/' + target);
      if (!isRow(row) || text(row.clientPaymentId) !== paymentId || text(row.status) !== RECEIVED)
        reversalProblem(
          `A parcela da venda ${text(entry.nf) || text(entry.vendaId)} mudou depois deste pagamento. Atualize a tela e confira em Contas a Receber.`,
        );
      const current: Row = { ...(row as Row), id: target };
      if (!partId) {
        const next = reopened(current, previous, context);
        updates['erp/contasReceber/' + target] = clean(next);
        restored.push(next);
        continue;
      }
      const origin = await read(context.db, 'erp/contasReceber/' + receivableId);
      if (
        isRow(origin) &&
        text(origin.status) !== RECEIVED &&
        text(origin.vendaId) === text(current.vendaId)
      ) {
        const merged: Row = {
          ...origin,
          id: receivableId,
          valor: fromCents(toCents(origin.valor) + toCents(current.valor)),
          atualizadoEm: context.now(),
          alteradoPor: actor(context.identity),
        };
        updates['erp/contasReceber/' + receivableId] = clean(merged);
        updates['erp/contasReceber/' + target] = null;
        updates['erp/contasReceberDeletedV2/' + target] = true;
        restored.push(merged);
        removed.push(target);
      } else {
        const next = reopened(current, previous, context);
        updates['erp/contasReceber/' + target] = clean(next);
        restored.push(next);
      }
    }
    const bankUndone: string[] = [];
    const movementId = text(record.movBancoId, 130);
    if (ID.test(movementId)) {
      updates['erp/lancBanco/' + movementId] = null;
      updates['erp/lancBancoDeletedV2/' + movementId] = true;
      bankUndone.push(movementId);
    }
    const next: Row = {
      ...record,
      status: PAYMENT_REVERSED,
      estornadoEm: new Date(context.now()).toISOString(),
      estornadoPor: actor(context.identity),
    };
    updates['erp/clientPayments/' + paymentId] = clean(next);
    await context.db.ref().update(updates);
    return {
      action: 'payment-reverse',
      paymentId,
      client,
      payment: clean(next),
      receivables: clean(restored),
      removedReceivables: removed,
      advances: advances ? { client, list: clean(advances) } : null,
      cheques: cheques ? { client, list: clean(cheques) } : null,
      bankUndone,
    };
  });
}

interface ChequeFix {
  num: string;
  banco: string;
  bomPara: string;
}

function chequeFixes(body: Row, stored: Row[]): ChequeFix[] | null {
  if (!Array.isArray(body.cheques)) return null;
  const rows = body.cheques.filter(isRow);
  if (rows.length !== stored.length)
    fail(
      422,
      'INVALID_CHEQUE',
      'A quantidade de cheques não pode mudar aqui. Para tirar ou pôr cheque, estorne e lance de novo.',
    );
  const { cheques, problem } = cleanCheques(rows.map((row, at) => ({ ...row, valor: stored[at]?.valor })));
  if (problem) fail(422, problem.code, problem.message);
  return cheques.map((cheque) => ({ num: cheque.num, banco: cheque.banco, bomPara: cheque.bomPara }));
}

function editedCheques(
  list: Row[],
  stored: Row[],
  fixes: ChequeFix[] | null,
  paymentId: string,
  date: string,
  context: PaymentContext,
): { list: Row[]; record: Row[]; changed: boolean } {
  const mine = list
    .map((row, at) => ({ row, at }))
    .filter((entry) => text(entry.row.clientPaymentId) === paymentId);
  const next = list.slice();
  const record: Row[] = [];
  let changed = false;
  stored.forEach((saved, index) => {
    const found =
      mine.find(
        (entry) => text(entry.row.num) === text(saved.num) && text(entry.row.banco) === text(saved.banco),
      ) ?? mine[index];
    if (!found)
      fail(
        409,
        'PAYMENT_CHANGED',
        `O cheque nº ${text(saved.num)} deste pagamento não está mais em Cheques de clientes. Atualize a tela.`,
      );
    const entry = found as { row: Row; at: number };
    const fix = fixes ? fixes[index] : null;
    const updated: Row = {
      ...entry.row,
      num: fix ? fix.num : entry.row.num,
      banco: fix ? fix.banco : entry.row.banco,
      bomPara: fix ? (fix.bomPara ? toBRDate(fix.bomPara) : '') : entry.row.bomPara,
      data: toBRDate(date),
    };
    if (
      text(updated.num) !== text(entry.row.num) ||
      text(updated.banco) !== text(entry.row.banco) ||
      text(updated.bomPara) !== text(entry.row.bomPara) ||
      text(updated.data) !== text(entry.row.data)
    ) {
      updated.alteradoPor = actor(context.identity);
      updated._upd = context.now();
      next[entry.at] = updated;
      changed = true;
    }
    record.push({ num: updated.num, banco: updated.banco, valor: saved.valor });
  });
  const repeated = next.find(
    (row, at) =>
      text(row.clientPaymentId) === paymentId &&
      next.some(
        (other, index) =>
          index !== at && text(other.num) === text(row.num) && text(other.banco) === text(row.banco),
      ),
  );
  if (repeated)
    fail(
      409,
      'CHEQUE_EXISTS',
      `O cheque nº ${text(repeated.num)} já está na lista de cheques deste cliente.`,
    );
  return { list: next, record, changed };
}

const sobraNote = (date: string): string => 'Sobra do pagamento recebido pela ficha em ' + toBRDate(date);

export async function editClientPayment(context: PaymentContext, body: Row) {
  const paymentId = text(body.paymentId, 130);
  if (!ID.test(paymentId)) fail(422, 'INVALID_PAYMENT', 'Pagamento inválido. Atualize a tela.');
  const first = await read(context.db, 'erp/clientPayments/' + paymentId);
  if (!isRow(first)) fail(404, 'PAYMENT_NOT_FOUND', 'Pagamento não encontrado. Atualize a tela.');
  const client = text((first as Row).cliente, 160);
  const date = paymentDate(body.date, businessTodayISO(context.now()));
  const method = paymentMethod(body.method);
  const bank = await paymentBank(context.db, method, body.bank);
  return lock(context, client, async () => {
    const record = (await read(context.db, 'erp/clientPayments/' + paymentId)) as Row | null;
    if (!isRow(record)) return fail(404, 'PAYMENT_NOT_FOUND', 'Pagamento não encontrado. Atualize a tela.');
    if (text(record.status) !== PAYMENT_ACTIVE)
      fail(409, 'PAYMENT_REVERSED', 'Este pagamento foi estornado. Atualize a tela.');
    const wasCheque = text(record.forma) === CHEQUE_METHOD;
    if (wasCheque !== (method === CHEQUE_METHOD))
      fail(
        422,
        'METHOD_CHANGE_NOT_ALLOWED',
        wasCheque
          ? 'Este pagamento foi recebido em cheque. Para receber de outra forma, estorne e lance de novo.'
          : 'Para trocar para cheque, estorne este pagamento e lance de novo informando os cheques.',
      );
    const storedCheques = listOf(record.cheques);
    const fixes = wasCheque ? chequeFixes(body, storedCheques) : null;
    const before = {
      data: text(record.data, 10),
      forma: text(record.forma, 40),
      bancoCod: text(record.bancoCod, 130),
    };
    const after = { data: toBRDate(date), forma: method, bancoCod: bank ? bank.cod : '' };
    const updates: Row = {};
    let cheques: Row[] | null = null;
    let chequeRecord = storedCheques;
    if (wasCheque) {
      const list = listOf(await read(context.db, 'erp/chequesCli/' + client));
      const result = editedCheques(list, storedCheques, fixes, paymentId, date, context);
      if (result.changed) {
        cheques = result.list;
        chequeRecord = result.record;
        updates['erp/chequesCli/' + client] = clean(cheques);
      }
    }
    const headerChanged =
      before.data !== after.data || before.forma !== after.forma || before.bancoCod !== after.bancoCod;
    if (!headerChanged && !cheques)
      fail(422, 'NOTHING_CHANGED', 'Nada foi mudado. Corrija a data, a forma, o banco ou os cheques.');
    const changed: Row[] = [];
    for (const entry of listOf(record.alocacoes)) {
      const target = text(entry.partId, 130) || text(entry.receivableId, 130);
      const row = await read(context.db, 'erp/contasReceber/' + target);
      if (!isRow(row) || text(row.clientPaymentId) !== paymentId || text(row.status) !== RECEIVED)
        fail(
          409,
          'PAYMENT_CHANGED',
          `A parcela da venda ${text(entry.nf) || text(entry.vendaId)} mudou depois deste pagamento. Atualize a tela e confira em Contas a Receber.`,
        );
      if (!headerChanged) continue;
      const next: Row = {
        ...(row as Row),
        id: target,
        dataReceb: after.data,
        forma: method,
        banco: bank ? bank.banco : '—',
        bancoCod: after.bancoCod,
        atualizadoEm: context.now(),
        alteradoPor: actor(context.identity),
      };
      updates['erp/contasReceber/' + target] = clean(next);
      changed.push(next);
    }
    const sobra = isRow(record.sobra) ? record.sobra : null;
    let advances: Row[] | null = null;
    if (headerChanged && sobra && text(sobra.cod)) {
      const list = listOf(await read(context.db, 'erp/adtCli/' + client));
      const index = list.findIndex((item) => text(item.cod) === text(sobra.cod));
      if (index < 0)
        fail(
          409,
          'PAYMENT_CHANGED',
          `O crédito ${text(sobra.cod)} que sobrou deste pagamento não está mais na lista do cliente. Atualize a tela.`,
        );
      const current = list[index] as Row;
      advances = list.map((item, at) =>
        at === index
          ? {
              ...current,
              data: after.data,
              forma: method,
              bancoCod: after.bancoCod,
              bancoNome: bank ? bank.banco : '',
              obs: text(current.obs) === sobraNote(before.data) ? sobraNote(date) : current.obs,
              alteradoPor: actor(context.identity),
            }
          : item,
      );
      updates['erp/adtCli/' + client] = clean(advances);
    }
    const oldMovementId = text(record.movBancoId, 130);
    const bankMovements: Row[] = [];
    const bankUndone: string[] = [];
    let movementId = oldMovementId;
    if (headerChanged) {
      const due = await bankMovementDue(context.db, bank, date);
      if (due) {
        const stored = ID.test(oldMovementId)
          ? await read(context.db, 'erp/lancBanco/' + oldMovementId)
          : null;
        const movement: Row = isRow(stored)
          ? { ...stored, id: oldMovementId, bancoCod: after.bancoCod, data: after.data }
          : paymentMovement(context, {
              id: '',
              client,
              bank: bank as { cod: string; banco: string },
              date,
              numbers: paymentNumbers(listOf(record.alocacoes).map((entry) => ({ number: text(entry.nf) }))),
              leftoverCents: sobra ? toCents(sobra.valor) : 0,
              amountCents: toCents(record.valor),
              paymentId,
            });
        movementId = text(movement.id, 130);
        updates['erp/lancBanco/' + movementId] = clean(movement);
        bankMovements.push(movement);
        if (ID.test(oldMovementId) && oldMovementId !== movementId) {
          updates['erp/lancBanco/' + oldMovementId] = null;
          updates['erp/lancBancoDeletedV2/' + oldMovementId] = true;
          bankUndone.push(oldMovementId);
        }
      } else if (ID.test(oldMovementId)) {
        updates['erp/lancBanco/' + oldMovementId] = null;
        updates['erp/lancBancoDeletedV2/' + oldMovementId] = true;
        bankUndone.push(oldMovementId);
        movementId = '';
      }
    }
    const next: Row = {
      ...record,
      data: after.data,
      forma: method,
      bancoCod: after.bancoCod,
      bancoNome: bank ? bank.banco : '',
      movBancoId: movementId,
      cheques: chequeRecord,
      edicoes: [
        ...listOf(record.edicoes),
        {
          em: new Date(context.now()).toISOString(),
          por: actor(context.identity),
          antes: { ...before, cheques: storedCheques.map((cheque) => text(cheque.num)) },
          depois: { ...after, cheques: chequeRecord.map((cheque) => text(cheque.num)) },
        },
      ],
    };
    updates['erp/clientPayments/' + paymentId] = clean(next);
    updates['erp/_ts'] = context.now();
    await context.db.ref().update(updates);
    return {
      action: 'payment-edit',
      paymentId,
      client,
      payment: clean(next),
      receivables: clean(changed),
      advances: advances ? { client, list: clean(advances) } : null,
      cheques: cheques ? { client, list: clean(cheques) } : null,
      bankMovements: clean(bankMovements),
      bankUndone,
    };
  });
}
