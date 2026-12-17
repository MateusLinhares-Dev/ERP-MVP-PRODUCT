import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { startFakeRtdb } from './support/fake-rtdb-server.mjs';

const today = '2026-12-02';
const identity = { uid: 'erp:thais', erpUser: 'thais', erpAccess: true, canPurchasing: true, canAdvances: true, canPayables: true, canFinance: true, canBanking: true };
let srv, db, app, mod = {};
const read = async (path) => (await db.ref(path).get()).val();
const item = (mat, kg, price, total = kg * price) => ({ mat, pesoLiq: kg, quantidade: kg, preco: price, total });
const order = (no, itens, total) => ({ ticket: no, fornecedorCod: 'F1', fornecedor: 'GILBERTO ZIMMER', fornecedorNome: 'GILBERTO ZIMMER',
  itens, totalProdutos: total, totalGeral: total, descontoCompra: 0, freteCompra: 0, dataCompra: today, vencimentoSaldo: today,
  status: 'Pendente', _consolidado: true, _purchaseOperationId: 'x' });
const create = (t) => mod.createPurchaseOrder(identity, { operationId: randomUUID(), ticketNo: t.ticket, fornecedorCod: 'F1', ticket: t,
  advanceCodes: [], chequeIds: [], useLegacyCredit: false, sourceTicketKeys: [] }, { db });
async function edit(ticketNo, change) {
  const expectedTicket = await read('erp/tickets/' + ticketNo);
  const next = structuredClone(expectedTicket);
  change(next);
  return mod.editPurchaseOrder(identity, { operationId: randomUUID(), ticketNo, expectedTicket, ticket: next }, { db });
}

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
  };
});
after(async () => {
  try { await app?.delete(); } catch {}
  await srv?.close();
});
beforeEach(() => srv.reset({ erp: {
  fornecedores: { f1: { cod: 'F1', nome: 'GILBERTO ZIMMER', ativo: true } },
  bancos: { b1: { cod: 'B1', banco: 'Sicredi' } },
  tickets: {}, contasPagar: {}, adiantamentos: {}, lancBanco: {}, _ts: 1,
} }));

test('compra com item que dá meio centavo grava o item arredondado e pode ser editada', async () => {
  await create(order('T3001', [item('PERFIL PINTADO', 1498.5, 15.6), item('PERFIL NATURAL', 2242.5, 17.15)], 61835.48));
  const saved = await read('erp/tickets/T3001');
  assert.deepEqual(saved.itens.map((row) => row.total), [23376.6, 38458.88]);
  assert.equal(saved.totalGeral, 61835.48);
  await edit('T3001', (t) => {
    t.itens.push(item('PERFIL NATURAL', 2405.5, 16.8));
    t.totalProdutos = 102247.88;
    t.totalGeral = 102247.88;
  });
  const edited = await read('erp/tickets/T3001');
  assert.equal(edited.totalGeral, 102247.88);
  assert.equal((await read('erp/contasPagar/CPPO_T3001')).valor, 102247.88);
});

test('compra antiga gravada com fração de centavo no item (como a T1954) volta a aceitar edição', async () => {
  srv.seed('erp/tickets/T1954', { ...order('T1954', [item('COBRE MISTO', 12345.5, 40.45, 499375.475)], 499375.48), saldoPagar: 499375.48 });
  srv.seed('erp/contasPagar/CPPO_T1954', { id: 'CPPO_T1954', ticket: 'T1954', fornCod: 'F1', cred: 'GILBERTO ZIMMER', valor: 499375.48, status: 'Pendente', lancto: '02/12/2026', venc: '02/12/2026', cat: 'Compra de Sucata', tipoForn: 'compra' });
  await edit('T1954', (t) => {
    t.observacoesPedido = 'conferido';
    t.itens[0].total = 499375.475;
  });
  const edited = await read('erp/tickets/T1954');
  assert.equal(edited.itens[0].total, 499375.48);
  assert.equal(edited.totalGeral, 499375.48);
});

test('tela soma os itens já arredondados, como o servidor', async () => {
  const { emptyOrder, newItem, orderTotals } = await import('../web/modules/purchase-order/domain/order-form.ts');
  const source = readFileSync(new URL('../web/modules/purchase-order/domain/order-form.ts', import.meta.url), 'utf8');
  assert.match(source, /state\.items\.reduce\(\(sum, item\) => sum \+ Math\.round\(num\(item\.quantidade\) \* num\(item\.preco\) \* 100\), 0\) \/\s*100;/);
  assert.equal((source.match(/(sub)?total: Math\.round\((amount|quantity) \* price \* 100\) \/ 100/g) || []).length, 4);
  const items = [{ ...newItem(), mat: 'A', quantidade: 3.333, preco: 1.005 }, { ...newItem(), mat: 'B', quantidade: 1.555, preco: 2.005 }];
  assert.equal(orderTotals({ ...emptyOrder(), items }).productTotal, 6.47);
});

