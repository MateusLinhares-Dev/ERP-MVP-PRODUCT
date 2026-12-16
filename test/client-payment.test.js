import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { startFakeRtdb } from './support/fake-rtdb-server.mjs';
import { openParcels, planPayment, planKey } from '../server/modules/receivables/domain/client-payment-rules.ts';
import { lockedMovement } from '../server/modules/banking/domain/bank-ledger-rules.ts';
import { isAutomatic } from '../web/modules/banking/domain/statement-view.ts';

const identity = { uid: 'erp:elaine', erpUser: 'elaine', erpAccess: true, canReceivables: true, canFinance: true, canSales: true };
const NOW = Date.UTC(2026, 11, 14, 15, 0, 0);
let srv, db, app, changeReceivable, changeSale, changeClientCredit;
const read = async (path) => (await db.ref(path).get()).val();
const call = (body, who = identity) => changeReceivable(who, { operationId: randomUUID(), ...body }, { db, now: () => NOW });
const failure = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
};
const pay = async (body, who = identity) => {
  const preview = await call({ action: 'payment-preview', ...body }, who);
  return { preview, result: await call({ action: 'payment-receive', ...body, expected: preview.key }, who) };
};

const baseData = () => ({
  erp: {
    _ts: 1,
    clientes: { C1: { nome: 'ANDERSON' }, C2: { nome: 'TUPY' } },
    bancos: { B1: { cod: 'B1', banco: 'Sicredi' }, B2: { cod: 'B2', banco: 'Itaú' } },
    vendas: {
      'VD-1': { id: 'VD-1', nf: 'V0039', cliente: 'ANDERSON', data: '04/12/2026', total: 1000, status: 'Pendente', itens: [{ mat: 'FERRO', qt: 100, pr: 10 }] },
      'VD-2': { id: 'VD-2', nf: 'V0045', cliente: 'ANDERSON', data: '10/12/2026', total: 500, status: 'Pendente', itens: [{ mat: 'COBRE', qt: 10, pr: 50 }] },
      'VD-3': { id: 'VD-3', nf: 'V0046', cliente: 'TUPY', data: '01/12/2026', total: 700, status: 'Pendente', itens: [{ mat: 'FERRO', qt: 70, pr: 10 }] },
    },
    contasReceber: {
      CRA: { id: 'CRA', cli: 'ANDERSON', nf: 'V0039', valor: 600, status: 'Pendente', data: '04/12/2026', venc: '09/12/2026', forma: '—', banco: '—', vendaId: 'VD-1', obs: 'Venda – V0039' },
      CRB: { id: 'CRB', cli: 'Anderson', nf: 'V0039', valor: 400, status: 'Pendente', data: '04/12/2026', venc: '19/12/2026', forma: 'Boleto', banco: '—', vendaId: 'VD-1' },
      CRC: { id: 'CRC', cli: 'ANDERSON', nf: 'V0045', valor: 500, status: 'Pendente', data: '10/12/2026', venc: '10/12/2026', forma: '—', banco: '—', vendaId: 'VD-2' },
      CRP: { id: 'CRP', cli: 'ANDERSON', nf: 'V0045', valor: 50, status: 'Pendente', data: '10/12/2026', venc: '10/12/2026', forma: 'Permuta', banco: '—', vendaId: 'VD-9' },
      CRT: { id: 'CRT', cli: 'TUPY', nf: 'V0046', valor: 700, status: 'Pendente', data: '01/12/2026', venc: '05/12/2026', forma: '—', banco: '—', vendaId: 'VD-3' },
      CRX: { id: 'CRX', cli: 'ANDERSON', nf: 'V0030', valor: 80, status: 'Recebido', data: '01/11/2026', venc: '01/11/2026', forma: 'PIX', banco: 'Sicredi', vendaId: 'VD-0' },
    },
    adtCli: { ANDERSON: [{ cod: 'ADTC1', valor: 10, data: '01/12/2026', forma: 'PIX', status: 'Pendente' }] },
  },
});

before(async () => {
  srv = await startFakeRtdb();
  process.env.USE_FIREBASE_EMULATORS = 'true';
  process.env.FIREBASE_PROJECT_ID = 'demo-erp-test';
  process.env.FIREBASE_DATABASE_URL = srv.databaseURL;
  process.env.FIREBASE_DATABASE_EMULATOR_HOST = srv.host;
  process.env.FIREBASE_STORAGE_BUCKET = 'demo-erp-test.appspot.com';
  delete process.env.APP_ENV;
  delete process.env.VERCEL_ENV;
  const firebase = await import('../server/shared/firebase/firebase-admin.js');
  ({ app, db } = firebase.getFirebaseAdmin());
  ({ changeReceivable } = await import('../server/modules/receivables/application/receivable-registry.js'));
  ({ changeSale } = await import('../server/modules/sales/application/sale-registry.js'));
  ({ changeClientCredit } = await import('../server/modules/receivables/application/client-credits.js'));
});
beforeEach(() => srv.reset(baseData()));
after(async () => {
  try {
    await app?.delete();
  } catch {}
  await srv?.close();
});

test('regra: parcelas em aberto do cliente da venda mais antiga para a mais nova, sem permuta nem recebidas', () => {
  const rows = Object.values(baseData().erp.contasReceber);
  const parcels = openParcels(rows, 'anderson');
  assert.deepEqual(parcels.map((row) => row.receivableId), ['CRA', 'CRB', 'CRC']);
  assert.deepEqual(openParcels(rows, 'ANDERSON', 'VD-2').map((row) => row.receivableId), ['CRC']);
  const plan = planPayment(parcels, 80000);
  assert.deepEqual(
    plan.allocations.map((row) => [row.receivableId, row.appliedCents, row.restCents]),
    [['CRA', 60000, 0], ['CRB', 20000, 20000]],
  );
  assert.equal(plan.leftoverCents, 0);
  assert.equal(planPayment(parcels, 160000).leftoverCents, 10000);
  assert.notEqual(planKey(plan), planKey(planPayment(parcels, 80001)));
});

test('prévia mostra o que vai quitar e não grava nada', async () => {
  const preview = await call({ action: 'payment-preview', client: 'anderson', amount: '800', date: '2026-12-14', method: 'PIX', bank: 'B1' });
  assert.equal(preview.client, 'ANDERSON');
  assert.deepEqual(
    preview.allocations.map((row) => [row.number, row.applied, row.rest]),
    [['V0039', 600, 0], ['V0039', 200, 200]],
  );
  assert.deepEqual([preview.open, preview.applied, preview.leftover], [1500, 800, 0]);
  assert.equal((await read('erp/contasReceber/CRA')).status, 'Pendente');
  assert.equal(await read('erp/clientPayments'), null);
});

test('confirmar: quita as mais antigas, divide a parcela parcial, um lançamento só no banco', async () => {
  const { result } = await pay({ client: 'ANDERSON', amount: 800, date: '2026-12-12', method: 'PIX', bank: 'B1' });
  const payment = result.payment;
  const cra = await read('erp/contasReceber/CRA');
  assert.deepEqual([cra.status, cra.dataReceb, cra.forma, cra.banco, cra.bancoCod, cra.clientPaymentId], ['Recebido', '12/12/2026', 'PIX', 'Sicredi', 'B1', payment.id]);
  const crb = await read('erp/contasReceber/CRB');
  assert.deepEqual([crb.status, crb.valor, crb.forma, crb.clientPaymentId ?? null], ['Pendente', 200, 'Boleto', null]);
  const partId = payment.alocacoes[1].partId;
  const part = await read('erp/contasReceber/' + partId);
  assert.deepEqual([part.status, part.valor, part.vendaId, part.nf, part.parteDe, part.clientPaymentId], ['Recebido', 200, 'VD-1', 'V0039', 'CRB', payment.id]);
  assert.equal((await read('erp/contasReceber/CRC')).status, 'Pendente');
  const movements = Object.values((await read('erp/lancBanco')) || {});
  assert.equal(movements.length, 1);
  assert.deepEqual(
    [movements[0].valor, movements[0].data, movements[0].bancoCod, movements[0].tipo, movements[0].clientPaymentId],
    [800, '12/12/2026', 'B1', 'Entrada', payment.id],
  );
  assert.match(movements[0].descricao, /ANDERSON \(V0039\)/);
  assert.equal(payment.movBancoId, movements[0].id);
  assert.equal(payment.sobra, null);
  assert.equal((await read('erp/adtCli/ANDERSON')).length, 1);
  assert.equal((await read('erp/clientPayments/' + payment.id)).status, 'Ativo');
});

test('sobra vira crédito do cliente com o mesmo pagamento e entra no banco no total', async () => {
  const { result } = await pay({ client: 'ANDERSON', amount: '1.600,00', date: '2026-12-14', method: 'TED', bank: 'B2' });
  const advances = await read('erp/adtCli/ANDERSON');
  assert.equal(advances.length, 2);
  const credit = advances[1];
  assert.deepEqual(
    [credit.valor, credit.valorOriginal, credit.data, credit.forma, credit.bancoCod, credit.status, credit.clientPaymentId],
    [100, 100, '14/12/2026', 'TED', 'B2', 'Pendente', result.payment.id],
  );
  assert.match(credit.cod, /^ADTC\d+$/);
  assert.deepEqual(result.payment.sobra, { cod: credit.cod, valor: 100 });
  for (const id of ['CRA', 'CRB', 'CRC']) assert.equal((await read('erp/contasReceber/' + id)).status, 'Recebido');
  assert.equal((await read('erp/contasReceber/CRP')).status, 'Pendente');
  const movement = await read('erp/lancBanco/' + result.payment.movBancoId);
  assert.equal(movement.valor, 1600);
  assert.match(movement.descricao, /crédito R\$ 100,00/);
  assert.deepEqual(result.advances.list.map((row) => row.cod), ['ADTC1', credit.cod]);
});

test('prévia velha é recusada; dinheiro sem banco não lança no extrato; data futura e forma sem banco recusadas', async () => {
  const preview = await call({ action: 'payment-preview', client: 'ANDERSON', amount: 700, date: '2026-12-14', method: 'PIX', bank: 'B1' });
  await db.ref('erp/contasReceber/CRA/valor').set(650);
  const changed = await failure(call({ action: 'payment-receive', client: 'ANDERSON', amount: 700, date: '2026-12-14', method: 'PIX', bank: 'B1', expected: preview.key }));
  assert.equal(changed.code, 'PAYMENT_CHANGED');
  const { result } = await pay({ client: 'ANDERSON', amount: 650, date: '2026-12-14', method: 'Dinheiro' });
  assert.equal(result.payment.movBancoId, '');
  assert.equal(await read('erp/lancBanco'), null);
  assert.equal((await read('erp/contasReceber/CRA')).banco, '—');
  const future = await failure(call({ action: 'payment-preview', client: 'ANDERSON', amount: 10, date: '2026-12-15', method: 'PIX', bank: 'B1' }));
  assert.equal(future.code, 'INVALID_DATE');
  const noBank = await failure(call({ action: 'payment-preview', client: 'ANDERSON', amount: 10, date: '2026-12-14', method: 'PIX' }));
  assert.equal(noBank.code, 'BANK_REQUIRED');
  const method = await failure(call({ action: 'payment-preview', client: 'ANDERSON', amount: 10, date: '2026-12-14', method: 'Vale', bank: 'B1' }));
  assert.equal(method.code, 'INVALID_METHOD');
  const noCheque = await failure(call({ action: 'payment-preview', client: 'ANDERSON', amount: 10, date: '2026-12-14', method: 'Cheque', bank: 'B1' }));
  assert.equal(noCheque.code, 'CHEQUES_REQUIRED');
  const missing = await failure(call({ action: 'payment-receive', client: 'ANDERSON', amount: 10, date: '2026-12-14', method: 'PIX', bank: 'B1' }));
  assert.equal(missing.code, 'PREVIEW_REQUIRED');
});

test('mesmo pedido repetido não lança duas vezes', async () => {
  const preview = await call({ action: 'payment-preview', client: 'ANDERSON', amount: 600, date: '2026-12-14', method: 'PIX', bank: 'B1' });
  const body = { operationId: randomUUID(), action: 'payment-receive', client: 'ANDERSON', amount: 600, date: '2026-12-14', method: 'PIX', bank: 'B1', expected: preview.key };
  const first = await changeReceivable(identity, body, { db, now: () => NOW });
  const again = await changeReceivable(identity, body, { db, now: () => NOW });
  assert.equal(again.alreadyCommitted, true);
  assert.equal(again.payment.id, first.payment.id);
  assert.equal(Object.keys((await read('erp/clientPayments')) || {}).length, 1);
  assert.equal(Object.keys((await read('erp/lancBanco')) || {}).length, 1);
});

test('recebido de uma venda só: valor em aberto dela, sem sobra', async () => {
  const { preview, result } = await pay({ client: 'ANDERSON', saleId: 'VD-2', date: '2026-12-13', method: 'PIX', bank: 'B1' });
  assert.deepEqual(preview.allocations.map((row) => row.receivableId), ['CRC']);
  assert.equal(result.payment.valor, 500);
  assert.equal(result.payment.vendaUnica, 'VD-2');
  assert.equal((await read('erp/contasReceber/CRC')).status, 'Recebido');
  assert.equal((await read('erp/contasReceber/CRA')).status, 'Pendente');
  const other = await failure(call({ action: 'payment-preview', client: 'ANDERSON', saleId: 'VD-1', amount: 100, date: '2026-12-13', method: 'PIX', bank: 'B1' }));
  assert.equal(other.code, 'INVALID_AMOUNT');
  const settled = await failure(call({ action: 'payment-preview', client: 'ANDERSON', saleId: 'VD-2', date: '2026-12-13', method: 'PIX', bank: 'B1' }));
  assert.equal(settled.code, 'SALE_SETTLED');
});

test('estornar desfaz tudo junto: vendas voltam a aberto, sai do banco, crédito some', async () => {
  const { result } = await pay({ client: 'ANDERSON', amount: 1600, date: '2026-12-14', method: 'PIX', bank: 'B1' });
  const partial = await pay({ client: 'TUPY', amount: 300, date: '2026-12-14', method: 'PIX', bank: 'B1' });
  const reversed = await call({ action: 'payment-reverse', paymentId: result.payment.id });
  assert.deepEqual(reversed.bankUndone, [result.payment.movBancoId]);
  assert.equal(await read('erp/lancBanco/' + result.payment.movBancoId), null);
  assert.equal(await read('erp/lancBancoDeletedV2/' + result.payment.movBancoId), true);
  const cra = await read('erp/contasReceber/CRA');
  assert.deepEqual([cra.status, cra.dataReceb, cra.forma, cra.banco, cra.bancoCod, cra.clientPaymentId ?? null, cra.recebidoPor ?? null], ['Pendente', '', '—', '—', '', null, null]);
  assert.equal((await read('erp/contasReceber/CRB')).forma, 'Boleto');
  assert.deepEqual((await read('erp/adtCli/ANDERSON')).map((row) => row.cod), ['ADTC1']);
  const record = await read('erp/clientPayments/' + result.payment.id);
  assert.deepEqual([record.status, record.estornadoPor], ['Estornado', 'elaine']);
  assert.equal((await failure(call({ action: 'payment-reverse', paymentId: result.payment.id }))).code, 'PAYMENT_REVERSED');

  const partId = partial.result.payment.alocacoes[0].partId;
  const back = await call({ action: 'payment-reverse', paymentId: partial.result.payment.id });
  assert.deepEqual(back.removedReceivables, [partId]);
  assert.equal(await read('erp/contasReceber/' + partId), null);
  assert.equal(await read('erp/contasReceberDeletedV2/' + partId), true);
  const crt = await read('erp/contasReceber/CRT');
  assert.deepEqual([crt.status, crt.valor], ['Pendente', 700]);
});

test('estorno com parcela restante já recebida em outra tela deixa a parte como conta própria em aberto', async () => {
  const { result } = await pay({ client: 'TUPY', amount: 300, date: '2026-12-14', method: 'PIX', bank: 'B1' });
  await call({ action: 'receive', id: 'CRT', date: '2026-12-14', bank: 'B1', method: 'PIX' });
  const back = await call({ action: 'payment-reverse', paymentId: result.payment.id });
  const partId = result.payment.alocacoes[0].partId;
  const part = await read('erp/contasReceber/' + partId);
  assert.deepEqual([part.status, part.valor, part.vendaId, part.parteDe ?? null], ['Pendente', 300, 'VD-3', null]);
  assert.deepEqual(back.removedReceivables, []);
});

test('estorno recusado quando a sobra já foi usada em venda', async () => {
  const { result } = await pay({ client: 'ANDERSON', amount: 1600, date: '2026-12-14', method: 'PIX', bank: 'B1' });
  const list = await read('erp/adtCli/ANDERSON');
  list[1] = { ...list[1], valor: 40, usos: [{ venda: 'V0050', valor: 60 }], vinculo: 'V0050' };
  await db.ref('erp/adtCli/ANDERSON').set(list);
  const blocked = await failure(call({ action: 'payment-reverse', paymentId: result.payment.id }));
  assert.equal(blocked.code, 'PAYMENT_CREDIT_USED');
  assert.match(blocked.message, /V0050/);
  assert.equal((await read('erp/contasReceber/CRA')).status, 'Recebido');
  assert.ok(await read('erp/lancBanco/' + result.payment.movBancoId));
});

test('travas: conta, venda, crédito e extrato do pagamento só se desfazem pelo estorno da ficha', async () => {
  const { result } = await pay({ client: 'ANDERSON', amount: 1600, date: '2026-12-14', method: 'PIX', bank: 'B1' });
  const reopen = await failure(call({ action: 'reopen', id: 'CRA' }));
  assert.equal(reopen.code, 'RECEIVABLE_FROM_CLIENT_PAYMENT');
  assert.match(reopen.message, /Estornar/);
  const sales = { ...identity, canReceivables: false, canFinance: false };
  const del = await failure(changeSale(sales, { action: 'delete', saleId: 'VD-1' }, { db, now: () => NOW }));
  assert.equal(del.code, 'SALE_HAS_CLIENT_PAYMENT');
  const reopenSale = await failure(changeSale(sales, { action: 'reopen', saleId: 'VD-2' }, { db, now: () => NOW }));
  assert.equal(reopenSale.code, 'SALE_HAS_CLIENT_PAYMENT');
  const credit = result.payment.sobra.cod;
  const delCredit = await failure(changeClientCredit(identity, { action: 'delete-advance', cliente: 'ANDERSON', cod: credit }, { db, now: () => NOW }));
  assert.equal(delCredit.code, 'ADVANCE_FROM_CLIENT_PAYMENT');
  const movement = await read('erp/lancBanco/' + result.payment.movBancoId);
  assert.equal(lockedMovement(movement, { advanceMovementIds: new Set(), chequeMovementIds: new Set() }).code, 'MOVEMENT_FROM_CLIENT_PAYMENT');
  assert.equal(isAutomatic(movement, { advanceMovementIds: new Set(), chequeMovementIds: new Set() }), true);
});

test('perfil de vendas pode receber pagamento; perfil só de clientes não', async () => {
  const sales = { uid: 'erp:derick', erpUser: 'derick', erpAccess: true, canSales: true };
  const { result } = await pay({ client: 'ANDERSON', amount: 600, date: '2026-12-14', method: 'PIX', bank: 'B1' }, sales);
  assert.equal(result.payment.criadoPor, 'derick');
  const customers = { uid: 'erp:x', erpUser: 'x', erpAccess: true, canCustomers: true };
  const denied = await failure(call({ action: 'payment-preview', client: 'ANDERSON', amount: 10, date: '2026-12-14', method: 'PIX', bank: 'B1' }, customers));
  assert.equal(denied.code, 'RECEIVABLES_REQUIRED');
});

test('regras do banco de dados: pagamentos da ficha só pelo servidor', () => {
  const rules = JSON.parse(readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8')).rules.erp;
  assert.deepEqual(rules.clientPayments, { '.read': false, '.write': false });
});

test('cheque pela ficha: quita as vendas, guarda os cheques do cliente e não lança no extrato', async () => {
  const cheques = [
    { num: '850101', banco: 'Sicredi', valor: '1.000,00', bomPara: '2026-12-20' },
    { num: '850102', banco: 'Sicredi', valor: 650, bomPara: '' },
  ];
  const { preview, result } = await pay({ client: 'ANDERSON', date: '2026-12-14', method: 'Cheque', bank: 'B1', cheques });
  assert.equal(preview.amount, 1650);
  assert.deepEqual(preview.cheques.map((c) => c.num), ['850101', '850102']);
  const payment = result.payment;
  assert.equal(payment.forma, 'Cheque');
  assert.deepEqual([payment.bancoCod, payment.movBancoId], ['', '']);
  assert.deepEqual(payment.cheques, [
    { num: '850101', banco: 'Sicredi', valor: 1000 },
    { num: '850102', banco: 'Sicredi', valor: 650 },
  ]);
  assert.equal(await read('erp/lancBanco'), null);
  for (const id of ['CRA', 'CRB', 'CRC']) {
    const row = await read('erp/contasReceber/' + id);
    assert.deepEqual([row.status, row.forma, row.banco, row.clientPaymentId], ['Recebido', 'Cheque', '—', payment.id]);
  }
  const stored = await read('erp/chequesCli/ANDERSON');
  assert.equal(stored.length, 2);
  assert.deepEqual(
    [stored[0].num, stored[0].valor, stored[0].bomPara, stored[0].data, stored[0].tipo, stored[0].status, stored[0].clientPaymentId, stored[0].vinculo],
    ['850101', 1000, '20/12/2026', '14/12/2026', 'Recebimento', 'Pendente', payment.id, 'V0039, V0045'],
  );
  assert.deepEqual(result.cheques.list.map((c) => c.num), ['850101', '850102']);
  const credit = (await read('erp/adtCli/ANDERSON'))[1];
  assert.deepEqual([credit.valor, credit.forma, credit.bancoCod, credit.clientPaymentId], [150, 'Cheque', '', payment.id]);
});

test('cheque pela ficha: valor diferente da soma, cheque repetido e venda única com outro valor são recusados', async () => {
  const one = [{ num: '1', banco: 'Itaú', valor: 300 }];
  const differs = await failure(call({ action: 'payment-preview', client: 'ANDERSON', amount: 200, date: '2026-12-14', method: 'Cheque', cheques: one }));
  assert.equal(differs.code, 'INVALID_AMOUNT');
  assert.match(differs.message, /somam R\$ 300,00/);
  const empty = await failure(call({ action: 'payment-preview', client: 'ANDERSON', date: '2026-12-14', method: 'Cheque', cheques: [{ num: '', valor: 10 }] }));
  assert.equal(empty.code, 'INVALID_CHEQUE');
  await db.ref('erp/chequesCli/ANDERSON').set([{ num: '1', banco: 'Itaú', valor: 300, status: 'Pendente', tipo: 'Adiantamento' }]);
  const preview = await call({ action: 'payment-preview', client: 'ANDERSON', date: '2026-12-14', method: 'Cheque', cheques: one });
  const taken = await failure(call({ action: 'payment-receive', client: 'ANDERSON', date: '2026-12-14', method: 'Cheque', cheques: one, expected: preview.key }));
  assert.equal(taken.code, 'CHEQUE_EXISTS');
  assert.equal((await read('erp/contasReceber/CRA')).status, 'Pendente');
  const sale = await failure(call({ action: 'payment-preview', client: 'ANDERSON', saleId: 'VD-2', date: '2026-12-14', method: 'Cheque', cheques: [{ num: '9', valor: 400 }] }));
  assert.equal(sale.code, 'INVALID_AMOUNT');
  assert.match(sale.message, /R\$ 500,00 em aberto/);
  const { result } = await pay({ client: 'ANDERSON', saleId: 'VD-2', date: '2026-12-14', method: 'Cheque', cheques: [{ num: '9', valor: 500 }] });
  assert.equal(result.payment.valor, 500);
  assert.equal((await read('erp/contasReceber/CRC')).forma, 'Cheque');
});

test('cheque pela ficha: estorno tira os cheques; cheque já compensado trava o estorno; cheque não serve de crédito em venda', async () => {
  const { result } = await pay({ client: 'ANDERSON', amount: 600, date: '2026-12-14', method: 'Cheque', cheques: [{ num: '77', banco: 'Itaú', valor: 600 }] });
  const id = result.payment.id;
  const delCheque = await failure(changeClientCredit(identity, { action: 'delete-cheque', cliente: 'ANDERSON', num: '77', banco: 'Itaú', idx: 0 }, { db, now: () => NOW }));
  assert.equal(delCheque.code, 'CHEQUE_FROM_RECEIPT');
  assert.match(delCheque.message, /Estornar/);
  const list = await read('erp/chequesCli/ANDERSON');
  await db.ref('erp/chequesCli/ANDERSON').set([{ ...list[0], status: 'Compensado' }]);
  const blocked = await failure(call({ action: 'payment-reverse', paymentId: id }));
  assert.equal(blocked.code, 'CHEQUE_ALREADY_USED');
  assert.equal((await read('erp/contasReceber/CRA')).status, 'Recebido');
  await db.ref('erp/chequesCli/ANDERSON').set([{ ...list[0], status: 'Pendente' }, { num: '88', banco: 'X', valor: 5, status: 'Pendente' }]);
  const reversed = await call({ action: 'payment-reverse', paymentId: id });
  assert.deepEqual(reversed.cheques.list.map((c) => c.num), ['88']);
  assert.deepEqual((await read('erp/chequesCli/ANDERSON')).map((c) => c.num), ['88']);
  const cra = await read('erp/contasReceber/CRA');
  assert.deepEqual([cra.status, cra.forma, cra.clientPaymentId ?? null], ['Pendente', '—', null]);
  const { openClientCheque } = await import('../server/modules/sales/domain/sales.ts');
  assert.equal(openClientCheque({ ...list[0] }), false);
});

test('corrigir pagamento: troca só o banco e a data, no mesmo lançamento do extrato, sem mexer em valor nem vendas', async () => {
  const { result } = await pay({ client: 'ANDERSON', amount: 1600, date: '2026-12-12', method: 'PIX', bank: 'B1' });
  const id = result.payment.id;
  const movementId = result.payment.movBancoId;
  const edited = await call({ action: 'payment-edit', paymentId: id, date: '2026-12-13', method: 'TED', bank: 'B2' });
  assert.equal(edited.action, 'payment-edit');
  const movement = await read('erp/lancBanco/' + movementId);
  assert.deepEqual([movement.bancoCod, movement.data, movement.valor, movement.clientPaymentId], ['B2', '13/12/2026', 1600, id]);
  assert.equal(Object.keys(await read('erp/lancBanco')).length, 1);
  assert.deepEqual(edited.bankMovements.map((row) => [row.id, row.bancoCod]), [[movementId, 'B2']]);
  assert.deepEqual(edited.bankUndone, []);
  for (const rowId of ['CRA', 'CRC', result.payment.alocacoes[1].partId ?? 'CRB']) {
    const row = await read('erp/contasReceber/' + rowId);
    assert.deepEqual([row.status, row.dataReceb, row.forma, row.banco, row.bancoCod, row.clientPaymentId], ['Recebido', '13/12/2026', 'TED', 'Itaú', 'B2', id]);
  }
  const credit = (await read('erp/adtCli/ANDERSON'))[1];
  assert.deepEqual([credit.valor, credit.data, credit.forma, credit.bancoCod, credit.bancoNome, credit.obs], [100, '13/12/2026', 'TED', 'B2', 'Itaú', 'Sobra do pagamento recebido pela ficha em 13/12/2026']);
  const record = await read('erp/clientPayments/' + id);
  assert.deepEqual([record.data, record.forma, record.bancoCod, record.bancoNome, record.valor, record.status, record.movBancoId], ['13/12/2026', 'TED', 'B2', 'Itaú', 1600, 'Ativo', movementId]);
  assert.equal(record.edicoes.length, 1);
  assert.deepEqual(record.edicoes[0].antes, { data: '12/12/2026', forma: 'PIX', bancoCod: 'B1' });
  assert.deepEqual(record.edicoes[0].depois, { data: '13/12/2026', forma: 'TED', bancoCod: 'B2' });
  assert.equal(record.edicoes[0].por, 'elaine');
  const same = await failure(call({ action: 'payment-edit', paymentId: id, date: '2026-12-13', method: 'TED', bank: 'B2' }));
  assert.equal(same.code, 'NOTHING_CHANGED');
  const reversed = await call({ action: 'payment-reverse', paymentId: id });
  assert.deepEqual(reversed.bankUndone, [movementId]);
  assert.equal((await read('erp/contasReceber/CRA')).status, 'Pendente');
});

test('corrigir pagamento: dinheiro no caixa tira do extrato, banco de novo cria lançamento; recusas', async () => {
  const { result } = await pay({ client: 'ANDERSON', amount: 600, date: '2026-12-12', method: 'PIX', bank: 'B1' });
  const id = result.payment.id;
  const cash = await call({ action: 'payment-edit', paymentId: id, date: '2026-12-12', method: 'Dinheiro' });
  assert.deepEqual(cash.bankUndone, [result.payment.movBancoId]);
  assert.equal(await read('erp/lancBanco/' + result.payment.movBancoId), null);
  assert.equal(await read('erp/lancBancoDeletedV2/' + result.payment.movBancoId), true);
  assert.equal((await read('erp/clientPayments/' + id)).movBancoId, '');
  assert.deepEqual([(await read('erp/contasReceber/CRA')).forma, (await read('erp/contasReceber/CRA')).banco], ['Dinheiro', '—']);
  const back = await call({ action: 'payment-edit', paymentId: id, date: '2026-12-12', method: 'PIX', bank: 'B2' });
  const newId = (await read('erp/clientPayments/' + id)).movBancoId;
  assert.match(newId, /^LB-FP-/);
  const movement = await read('erp/lancBanco/' + newId);
  assert.deepEqual([movement.bancoCod, movement.valor, movement.data], ['B2', 600, '12/12/2026']);
  assert.match(movement.descricao, /ANDERSON \(V0039\)/);
  assert.deepEqual(back.bankMovements.map((row) => row.id), [newId]);
  assert.equal((await failure(call({ action: 'payment-edit', paymentId: id, date: '2026-12-15', method: 'PIX', bank: 'B2' }))).code, 'INVALID_DATE');
  assert.equal((await failure(call({ action: 'payment-edit', paymentId: id, date: '2026-12-12', method: 'PIX' }))).code, 'BANK_REQUIRED');
  assert.equal((await failure(call({ action: 'payment-edit', paymentId: id, date: '2026-12-12', method: 'Cheque', cheques: [{ num: '1' }] }))).code, 'METHOD_CHANGE_NOT_ALLOWED');
  await db.ref('erp/contasReceber/CRA/status').set('Pendente');
  const changed = await failure(call({ action: 'payment-edit', paymentId: id, date: '2026-12-11', method: 'PIX', bank: 'B2' }));
  assert.equal(changed.code, 'PAYMENT_CHANGED');
  assert.equal((await read('erp/clientPayments/' + id)).data, '12/12/2026');
  await db.ref('erp/contasReceber/CRA/status').set('Recebido');
  await call({ action: 'payment-reverse', paymentId: id });
  assert.equal((await failure(call({ action: 'payment-edit', paymentId: id, date: '2026-12-11', method: 'PIX', bank: 'B2' }))).code, 'PAYMENT_REVERSED');
  const sales = { ...identity, canReceivables: false, canFinance: false, canSales: true };
  const other = await pay({ client: 'TUPY', amount: 700, date: '2026-12-12', method: 'PIX', bank: 'B1' }, sales);
  const bySales = await call({ action: 'payment-edit', paymentId: other.result.payment.id, date: '2026-12-12', method: 'PIX', bank: 'B2' }, sales);
  assert.equal(bySales.payment.bancoCod, 'B2');
});

test('corrigir pagamento em cheque: número, banco e bom para; valor e quantidade não mudam; forma continua cheque', async () => {
  const cheques = [
    { num: '501', banco: 'Sicredi', valor: 1000, bomPara: '2026-12-20' },
    { num: '502', banco: 'Sicredi', valor: 600, bomPara: '' },
  ];
  await db.ref('erp/chequesCli/ANDERSON').set([{ num: '900', banco: 'Itaú', valor: 5, status: 'Pendente' }]);
  const { result } = await pay({ client: 'ANDERSON', date: '2026-12-14', method: 'Cheque', cheques });
  const id = result.payment.id;
  const edited = await call({
    action: 'payment-edit',
    paymentId: id,
    date: '2026-12-13',
    method: 'Cheque',
    cheques: [
      { num: '511', banco: 'Banco do Brasil', bomPara: '2026-12-22', valor: 1 },
      { num: '502', banco: 'Sicredi', bomPara: '2026-12-28' },
    ],
  });
  const list = await read('erp/chequesCli/ANDERSON');
  assert.deepEqual(
    list.map((c) => [c.num, c.banco, c.valor, c.bomPara ?? '', c.data ?? '', c.clientPaymentId ?? '']),
    [
      ['900', 'Itaú', 5, '', '', ''],
      ['511', 'Banco do Brasil', 1000, '22/12/2026', '13/12/2026', id],
      ['502', 'Sicredi', 600, '28/12/2026', '13/12/2026', id],
    ],
  );
  assert.equal(list[1].alteradoPor, 'elaine');
  assert.deepEqual(edited.cheques.list.length, 3);
  const record = await read('erp/clientPayments/' + id);
  assert.deepEqual(record.cheques, [
    { num: '511', banco: 'Banco do Brasil', valor: 1000 },
    { num: '502', banco: 'Sicredi', valor: 600 },
  ]);
  assert.deepEqual([record.data, record.forma, record.movBancoId], ['13/12/2026', 'Cheque', '']);
  assert.equal(await read('erp/lancBanco'), null);
  assert.equal((await read('erp/contasReceber/CRA')).dataReceb, '13/12/2026');
  const fewer = await failure(call({ action: 'payment-edit', paymentId: id, date: '2026-12-13', method: 'Cheque', cheques: [{ num: '511' }] }));
  assert.equal(fewer.code, 'INVALID_CHEQUE');
  const taken = await failure(call({ action: 'payment-edit', paymentId: id, date: '2026-12-13', method: 'Cheque', cheques: [{ num: '900', banco: 'Itaú' }, { num: '502', banco: 'Sicredi' }] }));
  assert.equal(taken.code, 'CHEQUE_EXISTS');
  const toPix = await failure(call({ action: 'payment-edit', paymentId: id, date: '2026-12-13', method: 'PIX', bank: 'B1' }));
  assert.equal(toPix.code, 'METHOD_CHANGE_NOT_ALLOWED');
  const reversed = await call({ action: 'payment-reverse', paymentId: id });
  assert.deepEqual(reversed.cheques.list.map((c) => c.num), ['900']);
});
