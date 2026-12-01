import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { startFakeRtdb } from './support/fake-rtdb-server.mjs';
import { normalizeInstallments } from '../server/modules/purchases/domain/installments.ts';

const today = '2026-11-27';
const identity = { uid: 'erp:elaine', erpUser: 'elaine', erpAccess: true, canPurchasing: true, canAdvances: true, canPayables: true, canFinance: true, canBanking: true };
let srv, db, app, mod = {};
const read = async (path) => (await db.ref(path).get()).val();
const baseData = () => ({ erp: {
  fornecedores: { f1: { cod: 'F1', nome: 'LUCAS PEREIRA', ativo: true } },
  bancos: { b1: { cod: 'B1', banco: 'Sicredi' } },
  tickets: {}, contasPagar: {}, adiantamentos: {}, lancBanco: {}, _ts: 1,
} });
const ticket = (no, total, parcelas) => ({ ticket: no, fornecedorCod: 'F1', fornecedor: 'LUCAS PEREIRA', fornecedorNome: 'LUCAS PEREIRA',
  itens: [{ mat: 'INOX 316', pesoLiq: 1000, quantidade: 1000, preco: total / 1000, total }], totalProdutos: total, totalGeral: total,
  descontoCompra: 0, freteCompra: 0, dataCompra: today, vencimentoSaldo: today, status: 'Pendente', _consolidado: true, _purchaseOperationId: 'x',
  ...(parcelas ? { parcelas } : {}) });
const create = (t) => mod.createPurchaseOrder(identity, { operationId: randomUUID(), ticketNo: t.ticket, fornecedorCod: 'F1', ticket: t,
  advanceCodes: [], chequeIds: [], useLegacyCredit: false, sourceTicketKeys: [] }, { db });
async function edit(ticketNo, change) {
  const expectedTicket = await read('erp/tickets/' + ticketNo);
  const next = structuredClone(expectedTicket);
  change(next);
  return mod.editPurchaseOrder(identity, { operationId: randomUUID(), ticketNo, expectedTicket, ticket: next }, { db });
}
const bank = () => Object.values(srv.read('erp/lancBanco') || {});

before(async () => {
  srv = await startFakeRtdb();
  process.env.USE_FIREBASE_EMULATORS = 'true';
  process.env.FIREBASE_PROJECT_ID = 'demo-erp-test';
  process.env.FIREBASE_DATABASE_URL = srv.databaseURL;
  process.env.FIREBASE_DATABASE_EMULATOR_HOST = srv.host;
  process.env.FIREBASE_STORAGE_BUCKET = 'demo-erp-test.appspot.com';
  delete process.env.APP_ENV; delete process.env.VERCEL_ENV;
  const admin = await import('../server/shared/firebase/firebase-admin.js');
  ({ app, db } = admin.getFirebaseAdmin());
  mod = {
    ...(await import('../server/modules/purchases/application/create-purchase-order.js')),
    ...(await import('../server/modules/purchases/application/edit-purchase-order.js')),
    ...(await import('../server/modules/payables/application/payables.js')),
    ...(await import('../server/modules/payables/application/payment-reversal.js')),
  };
});
after(async () => {
  try { await app?.delete(); } catch {}
  await srv?.close();
});

test('parcela em permuta é forma aceita, sem diferença de maiúscula', () => {
  const rows = normalizeInstallments([{ vencimento: today, valor: 100, forma: 'permuta' }, { vencimento: today, forma: 'PIX' }],
    { balanceCents: 30000, purchaseDate: today, defaultDueDate: today });
  assert.deepEqual(rows.map((row) => [row.valor, row.forma]), [[100, 'Permuta'], [200, 'PIX']]);
});

test('compra do Lucas: R$ 22.398,95 com R$ 13.612,50 em permuta e o resto em PIX', async () => {
  srv.reset(baseData());
  await create(ticket('T1735', 22398.95, [{ vencimento: today, valor: 13612.5, forma: 'Permuta' }, { vencimento: today, forma: 'PIX' }]));
  const barter = srv.read('erp/contasPagar/CPPO_T1735-1');
  const rest = srv.read('erp/contasPagar/CPPO_T1735-2');
  assert.equal(barter.status, 'Pago');
  assert.equal(barter.valor, 13612.5);
  assert.equal(barter.valorPago, 13612.5);
  assert.equal(barter.dataPgto, '27/11/2026');
  const [payment] = Object.values(barter.pagamentos);
  assert.equal(payment.permuta, true);
  assert.equal(payment.forma, 'Permuta');
  assert.equal(payment.valor, 13612.5);
  assert.equal(payment.movBancoId, undefined);
  assert.equal(rest.status, 'Pendente');
  assert.equal(rest.valor, 8786.45);
  assert.equal(rest.formaPrevista, 'PIX');
  const stored = srv.read('erp/tickets/T1735');
  assert.equal(stored.totalGeral, 22398.95);
  assert.equal(stored.saldoPagar, 8786.45);
  assert.equal(stored.status, 'Parcial');
  assert.equal(bank().length, 0, 'permuta não cria saída no extrato');
  await mod.payPayable(identity, { payableId: 'CPPO_T1735-2', operationId: randomUUID(), bankCode: 'B1', date: today, amount: 8786.45, advanceAmount: 0, fornCod: 'F1',
    expected: { valor: 8786.45, status: 'Pendente', paymentsCount: 0 } }, { db });
  assert.equal(srv.read('erp/tickets/T1735').status, 'Pago');
  assert.equal(bank().length, 1);
  assert.equal(bank()[0].valor, 8786.45);
});

test('compra inteira em permuta já nasce paga', async () => {
  srv.reset(baseData());
  await create(ticket('T2000', 5000, [{ vencimento: today, valor: 0, forma: 'Permuta' }]));
  assert.equal(srv.read('erp/contasPagar/CPPO_T2000').status, 'Pago');
  assert.equal(srv.read('erp/tickets/T2000').saldoPagar, 0);
  assert.equal(srv.read('erp/tickets/T2000').status, 'Pago');
});

test('edição: trocar as parcelas para incluir permuta quita essa parcela; desfazer a permuta volta a deixar a parcela em aberto', async () => {
  srv.reset(baseData());
  await create(ticket('T2100', 10000, [{ vencimento: today, valor: 4000, forma: 'PIX' }, { vencimento: today, forma: 'PIX' }]));
  await edit('T2100', (next) => { next.parcelas = [{ vencimento: today, valor: 4000, forma: 'Permuta' }, { vencimento: today, valor: 0, forma: 'PIX' }]; });
  assert.equal(srv.read('erp/contasPagar/CPPO_T2100-1').status, 'Pago');
  assert.equal(srv.read('erp/contasPagar/CPPO_T2100-2').status, 'Pendente');
  assert.equal(srv.read('erp/tickets/T2100').saldoPagar, 6000);
  assert.equal(srv.read('erp/tickets/T2100').status, 'Parcial');
  const cp = srv.read('erp/contasPagar/CPPO_T2100-1');
  const pay = Object.values(cp.pagamentos)[0];
  await mod.reversePayablePayment(identity, { payableId: 'CPPO_T2100-1', paymentIndex: 0, operationId: randomUUID(),
    payment: { data: pay.data, valor: pay.valor, movBancoId: '' }, expected: { valor: cp.valor, status: cp.status, paymentsCount: 1 } }, { db });
  assert.equal(srv.read('erp/contasPagar/CPPO_T2100-1').status, 'Pendente');
  assert.equal(srv.read('erp/contasPagar/CPPO_T2100-1').formaPrevista, 'Permuta');
  assert.equal(srv.read('erp/tickets/T2100').saldoPagar, 10000);
  assert.equal(bank().length, 0);
});

test('depois de excluir o pagamento pelo banco, a compra volta a aceitar mudar as parcelas (caso da T1735)', async () => {
  srv.reset(baseData());
  await create(ticket('T1735', 8786.45));
  await mod.payPayable(identity, { payableId: 'CPPO_T1735', operationId: randomUUID(), bankCode: 'B1', date: today, amount: 8786.45, advanceAmount: 0, fornCod: 'F1',
    expected: { valor: 8786.45, status: 'Pendente', paymentsCount: 0 } }, { db });
  const paid = srv.read('erp/contasPagar/CPPO_T1735');
  const pay = Object.values(paid.pagamentos)[0];
  await mod.reversePayablePayment(identity, { payableId: 'CPPO_T1735', paymentIndex: 0, operationId: randomUUID(),
    payment: { data: pay.data, valor: pay.valor, movBancoId: pay.movBancoId }, expected: { valor: paid.valor, status: paid.status, paymentsCount: 1 } }, { db });
  assert.equal(srv.read('erp/contasPagar/CPPO_T1735').bancoCod, 'B1', 'o banco do pagamento estornado continua anotado');
  await edit('T1735', (next) => {
    const total = 22398.95;
    next.itens[0].preco = total / 1000; next.itens[0].total = total; next.totalProdutos = total; next.totalGeral = total;
    next.parcelas = [{ vencimento: today, valor: 13612.5, forma: 'Permuta' }, { vencimento: today, valor: 0, forma: 'PIX' }];
  });
  assert.equal(srv.read('erp/contasPagar/CPPO_T1735'), null);
  assert.equal(srv.read('erp/contasPagar/CPPO_T1735-1').status, 'Pago');
  assert.equal(srv.read('erp/contasPagar/CPPO_T1735-2').valor, 8786.45);
  assert.equal(srv.read('erp/tickets/T1735').status, 'Parcial');
});

test('tela: Permuta aparece nas formas da parcela e o resumo avisa quanto sai quitado', () => {
  const ui = readFileSync(new URL('../public/modules/purchase-order/purchase-order.js', import.meta.url), 'utf8');
  const start = ui.indexOf('const INSTALLMENT_FORMS=');
  const end = ui.indexOf('function installmentFormOptions(', start);
  const ctx = { document: { getElementById: () => null }, today: () => today, money: (n) => Number(n).toFixed(2) };
  runInNewContext(ui.slice(start, end) + ';this.validate=validateInstallments;', ctx);
  const rows = JSON.parse(JSON.stringify(ctx.validate({ purchaseDate: today, installments: [{ date: today, value: 13612.5, form: 'Permuta' }, { date: today, value: 8786.45, form: 'PIX' }] }, 22398.95)));
  assert.deepEqual(rows.map((row) => row.forma), ['Permuta', 'PIX']);
  assert.match(ui, /em permuta: já ficam quitados ao salvar, sem banco/);
});
