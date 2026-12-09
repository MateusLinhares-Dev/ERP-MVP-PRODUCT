import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { startFakeRtdb } from './support/fake-rtdb-server.mjs';

const today = '2026-12-09';
const identity = { uid: 'erp:thais', erpUser: 'thais', erpAccess: true, canPurchasing: true, canAdvances: true, canPayables: true, canFinance: true, canBanking: true };
let srv, db, app, mod = {};
const viaSdk = async (path) => (await db.ref(path).get()).val();
const baseData = () => ({ erp: {
  fornecedores: { f1: { cod: 'F1', nome: 'GLOBAL', ativo: true } },
  bancos: { b1: { cod: 'B1', banco: 'Conta Principal' } },
  tickets: {}, contasPagar: {}, adiantamentos: {}, _ts: 1,
} });
const advance = async (valor) => (await mod.createAdvance(identity, { operationId: randomUUID(), fornCod: 'F1', data: today, valor, forma: 'PIX', bancoCod: 'B1', empresa: '', ticket: '', obs: '' }, { db })).advance.cod;
function ticket(no, total) {
  return { ticket: no, fornecedorCod: 'F1', fornecedor: 'GLOBAL', fornecedorNome: 'GLOBAL',
    itens: [{ mat: 'COBRE', pesoLiq: 1, quantidade: 1, preco: total, total }], totalProdutos: total, totalGeral: total,
    descontoCompra: 0, freteCompra: 0, dataCompra: today, vencimentoSaldo: today, status: 'Pendente', _consolidado: true };
}
const create = (t, advanceCodes = []) => mod.createPurchaseOrder(identity, { operationId: randomUUID(), ticketNo: t.ticket, fornecedorCod: 'F1', ticket: t, advanceCodes, chequeIds: [], useLegacyCredit: false, sourceTicketKeys: [] }, { db });
const compensate = async (payableId, advanceAmount) => {
  const row = await viaSdk('erp/contasPagar/' + payableId);
  return mod.payPayable(identity, { payableId, operationId: randomUUID(), date: today, amount: 0, advanceAmount, expected: { valor: row.valor, status: row.status, paymentsCount: (row.pagamentos || []).length } }, { db });
};
const editPrice = async (no, total) => {
  const current = await viaSdk('erp/tickets/' + no);
  const edited = structuredClone(current);
  edited.itens = [{ ...edited.itens[0], preco: total, total }];
  edited.totalProdutos = total;
  edited.totalGeral = total;
  delete edited.parcelas;
  return mod.editPurchaseOrder(identity, { operationId: randomUUID(), ticketNo: no, expectedTicket: current, ticket: edited }, { db });
};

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
    ...(await import('../server/modules/purchases/index.js')),
    ...(await import('../server/modules/advances/application/advances.js')),
    ...(await import('../server/modules/payables/application/payables.js')),
  };
});
after(async () => {
  try { await app?.delete(); } catch {}
  await srv?.close();
});

test('caso T2963: adiantamento usado depois do fechamento e pedido editado em seguida continua Parcial', async () => {
  srv.reset(baseData());
  await create(ticket('T2963', 48340));
  await advance(45000);
  await compensate('CPPO_T2963', 45000);
  const paid = await viaSdk('erp/tickets/T2963');
  assert.deepEqual([paid.saldoPagar, paid.status], [3340, 'Parcial']);
  const result = await editPrice('T2963', 48300);
  assert.deepEqual([result.ticket.saldoPagar, result.ticket.status], [3300, 'Parcial']);
  const saved = await viaSdk('erp/tickets/T2963');
  assert.deepEqual([saved.saldoPagar, saved.status], [3300, 'Parcial']);
});

test('compra que já ficou Pendente com abatimento feito volta a Parcial na próxima edição', async () => {
  srv.reset(baseData());
  await create(ticket('T2492', 1000));
  await advance(600);
  await compensate('CPPO_T2492', 600);
  await db.ref('erp/tickets/T2492/status').set('Pendente');
  const result = await editPrice('T2492', 990);
  assert.deepEqual([result.ticket.saldoPagar, result.ticket.status], [390, 'Parcial']);
});

test('compra sem pagamento nem abatimento continua Pendente depois da edição', async () => {
  srv.reset(baseData());
  await create(ticket('T800', 1000));
  const result = await editPrice('T800', 990);
  assert.deepEqual([result.ticket.saldoPagar, result.ticket.status], [990, 'Pendente']);
});

test('tirar o adiantamento do fechamento de compra que teve adiantamento usado em Contas a Pagar continua Parcial', async () => {
  srv.reset(baseData());
  const closing = await advance(300);
  await create(ticket('T810', 1000), [closing]);
  await advance(200);
  await compensate('CPPO_T810', 200);
  assert.deepEqual([(await viaSdk('erp/tickets/T810')).saldoPagar, (await viaSdk('erp/tickets/T810')).status], [500, 'Parcial']);
  await mod.detachPurchaseAdvance(identity, { operationId: randomUUID(), ticketNo: 'T810', adtCod: closing }, { db });
  const t = await viaSdk('erp/tickets/T810');
  assert.deepEqual([t.saldoPagar, t.adiantamento, t.status], [800, 0, 'Parcial']);
});

const purchase = readFileSync(new URL('../public/modules/purchase-order/purchase-order.js', import.meta.url), 'utf8');
const between = (start, end) => { const a = purchase.indexOf(start), b = purchase.indexOf(end, a); assert.ok(a >= 0 && b > a, start); return purchase.slice(a, b); };
const clientSave = (snapshot, later) => {
  const ctx = {
    supplierByName: () => ({ cod: 'F1', nome: 'GLOBAL' }),
    purchaseLaterPayments: () => later,
    tickets: () => ({ T2963: snapshot }),
    money: (v) => String(v),
  };
  runInNewContext(between('function isoDay(value){', 'function cents(value){') + between('function dateBR(value){', 'function daysBetween(a,b){') + between('function saveEditedTicket(state,totals){', 'function registerPurchaseMaterials(ticket){'), ctx);
  ctx.state = { editKey: 'T2963', ticketSnapshot: JSON.stringify(snapshot), supplierName: 'GLOBAL', supplierCode: 'F1', originalTotal: 48340, originalBalance: 3340,
    items: [{ mat: 'COBRE', originalIndex: 0, quantidade: 1, pesoBruto: 1, preco: 48340 }], discount: 0, freight: 0, purchaseOrder: '', purchaseDate: today, dueDate: today, notes: 'ok' };
  return runInNewContext('saveEditedTicket(state,{total:48340,productTotal:48340,balance:3340})', ctx);
};

test('tela: salvar a notinha sem mudar valor não troca Parcial por Pendente', () => {
  const snapshot = { ...ticket('T2963', 48340), saldoPagar: 3340, status: 'Parcial' };
  assert.equal(clientSave(snapshot, []).status, 'Parcial');
  assert.equal(clientSave({ ...snapshot, status: 'Pendente' }, [{ payableId: 'CPPO_T2963', cash: 0, advance: 45000 }]).status, 'Parcial');
  assert.equal(clientSave({ ...snapshot, status: 'Pendente' }, []).status, 'Pendente');
});
