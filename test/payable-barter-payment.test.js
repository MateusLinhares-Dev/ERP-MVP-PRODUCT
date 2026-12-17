import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { startFakeRtdb } from './support/fake-rtdb-server.mjs';
import { paymentRequest } from '../web/modules/payables/domain/payment.ts';

const today = '2026-12-01';
const identity = { uid: 'erp:elaine', erpUser: 'elaine', erpAccess: true, canPurchasing: true, canAdvances: true, canPayables: true, canFinance: true, canBanking: true };
let srv, db, app, mod = {};
const read = async (path) => (await db.ref(path).get()).val();
const baseData = () => ({ erp: {
  fornecedores: { f1: { cod: 'F1', nome: 'JOAO ELIAS', ativo: true } },
  bancos: { b1: { cod: 'B1', banco: 'Sicredi' } },
  tickets: {}, contasPagar: {}, adiantamentos: {}, lancBanco: {}, _ts: 1,
} });
const ticket = (no, total) => ({ ticket: no, fornecedorCod: 'F1', fornecedor: 'JOAO ELIAS', fornecedorNome: 'JOAO ELIAS',
  itens: [{ mat: 'COBRE', pesoLiq: 533, quantidade: 533, preco: total / 533, total }], totalProdutos: total, totalGeral: total,
  descontoCompra: 0, freteCompra: 0, dataCompra: today, vencimentoSaldo: today, status: 'Pendente', _consolidado: true, _purchaseOperationId: 'x' });
const create = (t) => mod.createPurchaseOrder(identity, { operationId: randomUUID(), ticketNo: t.ticket, fornecedorCod: 'F1',
  ticket: t, advanceCodes: [], chequeIds: [], useLegacyCredit: false, sourceTicketKeys: [] }, { db });
async function pay(payableId, amount, extra = {}) {
  const current = await read('erp/contasPagar/' + payableId);
  return mod.payPayable(identity, { payableId, operationId: randomUUID(), bankCode: 'B1', date: today, amount, advanceAmount: 0, fornCod: 'F1',
    expected: { valor: current.valor, status: current.status, paymentsCount: (current.pagamentos || []).length }, ...extra }, { db });
}
const movementsOf = (payableId) => Object.values(srv.read('erp/lancBanco') || {}).filter((row) => row.payableId === payableId);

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
    ...(await import('../server/modules/payables/application/payables.js')),
    ...(await import('../server/modules/payables/application/payment-reversal.js')),
  };
});
after(async () => {
  try { await app?.delete(); } catch {}
  await srv?.close();
});

test('permuta quita a conta da compra sem banco e sem saída no extrato', async () => {
  srv.reset(baseData());
  await create(ticket('T1990', 18655));
  await pay('CPPO_T1990', 18655, { bankCode: '', method: 'permuta', obs: 'Carga levada pelo fornecedor' });
  const stored = await read('erp/contasPagar/CPPO_T1990');
  assert.equal(stored.status, 'Pago');
  assert.equal(stored.pagamentos.length, 1);
  const [payment] = stored.pagamentos;
  assert.equal(payment.valor, 18655);
  assert.equal(payment.permuta, true);
  assert.equal(payment.forma, 'Permuta');
  assert.equal(payment.banco, 'Permuta');
  assert.equal(payment.movBancoId, undefined);
  assert.equal(stored.bancoCod || '', '');
  assert.equal(movementsOf('CPPO_T1990').length, 0);
  assert.equal(srv.read('erp/tickets/T1990').saldoPagar, 0);
  assert.equal(srv.read('erp/tickets/T1990').status, 'Pago');
  const status = await mod.inspectPayablePayment(identity, { payableId: 'CPPO_T1990' }, { db });
  assert.equal(status.state, 'confirmed');
});

test('permuta parcial: o resto paga pelo banco normalmente e desfazer a permuta não mexe no extrato', async () => {
  srv.reset(baseData());
  await create(ticket('T1991', 1000));
  await pay('CPPO_T1991', 400, { bankCode: '', method: 'permuta' });
  assert.equal(srv.read('erp/tickets/T1991').status, 'Parcial');
  await pay('CPPO_T1991', 600);
  const paid = await read('erp/contasPagar/CPPO_T1991');
  assert.equal(paid.status, 'Pago');
  assert.equal(movementsOf('CPPO_T1991').length, 1);
  assert.equal(movementsOf('CPPO_T1991')[0].valor, 600);
  const current = await read('erp/contasPagar/CPPO_T1991');
  await mod.reversePayablePayment(identity, { payableId: 'CPPO_T1991', paymentIndex: 0, operationId: randomUUID(),
    payment: { data: current.pagamentos[0].data, valor: current.pagamentos[0].valor, movBancoId: '' },
    expected: { valor: current.valor, status: current.status, paymentsCount: 2 } }, { db });
  const after = await read('erp/contasPagar/CPPO_T1991');
  assert.equal(after.status, 'Pendente');
  assert.equal(after.valor, 400);
  assert.equal(after.pagamentos.length, 1);
  assert.equal(movementsOf('CPPO_T1991').length, 1, 'a saída de 600 do banco continua');
  assert.equal(srv.read('erp/tickets/T1991').saldoPagar, 400);
});

test('permuta recusa banco, valor zero e forma desconhecida', async () => {
  srv.reset(baseData());
  await create(ticket('T1992', 500));
  await assert.rejects(pay('CPPO_T1992', 500, { method: 'permuta' }), { code: 'INVALID_BANK' });
  await assert.rejects(pay('CPPO_T1992', 0, { bankCode: '', method: 'permuta' }), { code: 'INVALID_AMOUNT' });
  await assert.rejects(pay('CPPO_T1992', 500, { method: 'cartao' }), { code: 'INVALID_METHOD' });
  assert.equal((await read('erp/contasPagar/CPPO_T1992')).status, 'Pendente');
});

test('tela de baixa: permuta não pede banco e manda a forma; banco continua pedindo conta', () => {
  const row = { id: 'CPPO_T1990', amount: 18655, status: 'Pendente', payments: 0 };
  const options = { fornCod: 'F1', advanceLimit: 0, operationId: randomUUID() };
  const barter = paymentRequest({ total: '18655', advance: '0', date: today, bank: 'B1', method: 'permuta', notes: '' }, row, 'pay', options);
  assert.equal(barter.ok, true);
  assert.equal(barter.payload.method, 'permuta');
  assert.equal(barter.payload.bankCode, '');
  const bank = paymentRequest({ total: '18655', advance: '0', date: today, bank: '', method: 'banco', notes: '' }, row, 'pay', options);
  assert.equal(bank.ok, false);
  const plain = paymentRequest({ total: '100', advance: '0', date: today, bank: 'B1', method: 'banco', notes: '' }, row, 'pay', options);
  assert.equal(plain.payload.method, undefined);
});

test('fluxo de caixa não conta permuta como dinheiro que saiu', () => {
  const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
  const start = core.indexOf('function _fluxoTotaisAno(ano, fontes){');
  const ctx = {};
  runInNewContext(core.slice(start, core.indexOf('function renderFluxo(){', start)) + ';this.run=_fluxoTotaisAno;', ctx);
  const totals = JSON.parse(JSON.stringify(ctx.run(2026, { contasPagar: [
    { cat: 'Sucata', status: 'Pago', valor: 1000, pagamentos: [{ data: '01/12/2026', valor: 400, permuta: true }, { data: '01/12/2026', valor: 600 }] },
  ] })));
  assert.equal(totals.sucata[11], 600);
});

test('ficha, edição e exclusão da compra tratam permuta sem falar em saída do banco', () => {
  const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
  const ledger = readFileSync(new URL('../web/modules/supplier-ledger/domain/ledger.ts', import.meta.url), 'utf8');
  const order = readFileSync(new URL('../web/modules/purchase-order/domain/order-form.ts', import.meta.url), 'utf8');
  const controller = readFileSync(new URL('../web/modules/purchase-order/application/order-controller.ts', import.meta.url), 'utf8');
  const dialog = readFileSync(new URL('../web/modules/payables/ui/PaymentDialogs.tsx', import.meta.url), 'utf8');
  assert.match(ledger, /\(raw\.permuta \? 'Pagamento em permuta' : 'Pagamento'\)/);
  assert.match(core, /s\+\(p\.barter\?0:p\.cash\)/);
  assert.match(core, /r\.barter\?'pagamento em permuta'/);
  assert.match(order, /if \(payment\.barter\) return payment\.advance > 0\.005 \? 'Permuta e adiantamento' : 'Pagamento em permuta';/);
  assert.match(controller, /foram em permuta: o banco não é mexido/);
  assert.match(dialog, /Permuta \(troca por mercadoria, não sai dinheiro\)/);
  assert.match(dialog, /foram em permuta: o banco não é mexido/);
});
