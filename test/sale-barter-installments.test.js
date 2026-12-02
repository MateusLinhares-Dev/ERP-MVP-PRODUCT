import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startFakeRtdb } from './support/fake-rtdb-server.mjs';
import { addInstallment, generateInstallments, orderFromSale } from '../server/modules/sales/domain/sale-order.ts';
import { orderInput } from '../server/modules/sales/domain/sale-input.ts';

const identity = { uid: 'erp:elaine', erpUser: 'elaine', erpAccess: true, canFinance: true, canSales: true, canReceivables: true, canBanking: true };
const NOW = Date.UTC(2026, 11, 2, 15, 0, 0);
let srv, db, app, changeSale, changeReceivable;
const read = async (path) => (await db.ref(path).get()).val();
const list = (value) => (Array.isArray(value) ? value : Object.values(value || {}));
const sale = (order) => changeSale(identity, { operationId: randomUUID(), action: 'save', order }, { db, now: () => NOW });
const receivable = (body) => changeReceivable(identity, { operationId: randomUUID(), ...body }, { db, now: () => NOW });

before(async () => {
  srv = await startFakeRtdb();
  process.env.USE_FIREBASE_EMULATORS = 'true';
  process.env.FIREBASE_PROJECT_ID = 'demo-erp-test';
  process.env.FIREBASE_DATABASE_URL = srv.databaseURL;
  process.env.FIREBASE_DATABASE_EMULATOR_HOST = srv.host;
  process.env.FIREBASE_STORAGE_BUCKET = 'demo-erp-test.appspot.com';
  delete process.env.APP_ENV; delete process.env.VERCEL_ENV;
  const firebase = await import('../server/shared/firebase/firebase-admin.js');
  ({ app, db } = firebase.getFirebaseAdmin());
  ({ changeSale } = await import('../server/modules/sales/application/sale-registry.js'));
  ({ changeReceivable } = await import('../server/modules/receivables/application/receivable-registry.js'));
});
after(async () => {
  try { await app?.delete(); } catch {}
  await srv?.close();
});
beforeEach(() => srv.reset({ erp: {
  _ts: 1,
  bancos: { B1: { cod: 'B1', banco: 'Sicredi' } },
  config: { legacyRepairs: { bankMovement: { cutoffDate: '' } } },
  clientes: { C1: { id: 'C1', cod: 'C024', nome: 'BERTA' } },
} }));

const berta = {
  client: 'BERTA',
  date: '2026-12-01',
  items: [{ material: 'COBRE', quantity: '1000', price: '99,852' }],
};

test('parcela em permuta gerada pela condição ou pelo "+ parcela" já vem recebida', () => {
  const order = { ...orderInput({ ...berta, installments: [{ dueDate: '2026-12-01', amount: '99852', method: 'Permuta', received: true }] }).order, condition: '3x' };
  const generated = generateInstallments(order, []).order.installments;
  assert.deepEqual(generated.map((row) => [row.method, row.received]), [['Permuta', true], ['Permuta', true], ['Permuta', true]]);
  const added = addInstallment(order).order.installments;
  assert.deepEqual(added.map((row) => [row.method, row.received]), [['Permuta', true], ['Permuta', true]]);
  const cheque = addInstallment({ ...order, installments: [{ ...order.installments[0], method: 'Cheque', received: false }] }).order.installments;
  assert.deepEqual(cheque.map((row) => row.received), [false, false]);
});

test('venda igual à V0024: permuta que chegou como não recebida é gravada recebida, sem banco', async () => {
  const cheques = Array.from({ length: 4 }, (_, i) => ({ dueDate: '2026-12-' + String(10 + i * 5), amount: '20299,25', method: 'Cheque', received: false }));
  const saved = await sale({ ...berta, installments: [{ dueDate: '2026-12-01', amount: '18655', method: 'Permuta', received: false }, ...cheques] });
  const rows = list(await read('erp/contasReceber'));
  const permuta = rows.find((row) => row.forma === 'Permuta');
  assert.deepEqual([permuta.valor, permuta.status, permuta.banco, permuta.dataReceb], [18655, 'Recebido', '—', '01/12/2026']);
  assert.equal(rows.filter((row) => row.status === 'Pendente').length, 4);
  assert.equal(await read('erp/lancBanco'), null);
  assert.deepEqual((await read('erp/vendas/' + saved.sale.id)).parcelas[0], { vencimento: '2026-12-01', valor: 18655, forma: 'Permuta', obs: '', recebido: true });
});

test('venda antiga com permuta pendente abre marcada e fica recebida ao salvar', async () => {
  srv.seed('erp/vendas/VD-24', { id: 'VD-24', nf: 'V0024', cliente: 'BERTA', data: '01/12/2026', total: 99852, status: 'Pendente', itens: [{ mat: 'COBRE', qt: 1000, pr: 99.852, total: 99852 }], atualizadoEm: 5 });
  srv.seed('erp/contasReceber/CRP', { id: 'CRP', cli: 'BERTA', nf: 'V0024', valor: 18655, forma: 'Permuta', banco: '—', status: 'Pendente', venc: '01/12/2026', data: '01/12/2026', vendaId: 'VD-24' });
  srv.seed('erp/contasReceber/CRC', { id: 'CRC', cli: 'BERTA', nf: 'V0024', valor: 81197, forma: 'Cheque', banco: '—', status: 'Pendente', venc: '10/12/2026', data: '01/12/2026', vendaId: 'VD-24' });
  const data = { sales: [await read('erp/vendas/VD-24')], receivables: list(await read('erp/contasReceber')), clientAdvances: {}, clientCheques: {}, tickets: {} };
  const order = orderFromSale(data, data.sales[0], '2026-12-02');
  assert.deepEqual(order.installments.map((row) => [row.method, row.received]).sort(), [['Cheque', false], ['Permuta', true]]);
  await changeSale(identity, { operationId: randomUUID(), action: 'save', expectedUpdate: 5, order: { ...order, saleId: 'VD-24' } }, { db, now: () => NOW });
  assert.deepEqual([(await read('erp/contasReceber/CRP')).status, (await read('erp/contasReceber/CRP')).dataReceb, (await read('erp/contasReceber/CRC')).status], ['Recebido', '01/12/2026', 'Pendente']);
  assert.equal(await read('erp/lancBanco'), null);
});

test('baixa em Contas a Receber com forma Permuta não usa banco nem lança extrato', async () => {
  srv.seed('erp/contasReceber/CRP', { id: 'CRP', cli: 'BERTA', valor: 18655, forma: 'Permuta', banco: '—', status: 'Pendente', venc: '01/12/2026', data: '01/12/2026' });
  const done = await receivable({ action: 'receive', id: 'CRP', date: '2026-12-01', bank: 'B1', method: 'Permuta' });
  assert.deepEqual([done.receivable.status, done.receivable.forma, done.receivable.bancoCod, done.bankMovements.length], ['Recebido', 'Permuta', '', 0]);
  assert.equal(await read('erp/lancBanco'), null);
});
