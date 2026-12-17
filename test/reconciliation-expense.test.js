import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startFakeRtdb } from './support/fake-rtdb-server.mjs';

const identity = { uid: 'erp:elaine', erpUser: 'elaine', erpAccess: true, canPayables: true, canFinance: true, canBanking: true };
let srv, db, app, executeReconciliation;
const read = async (path) => (await db.ref(path).get()).val();
const movement = (id, amountCents, description, date = '2026-11-27') => ({ id, date, amountCents: String(amountCents), description, fitid: 'F-' + id });
const baseData = () => ({
  erp: {
    bancos: { b1: { cod: 'B1', banco: 'Itau Manuela' } },
    contasPagar: {},
    contasReceber: {},
    lancBanco: {},
    bankReconciliationImports: {
      B1: {
        i1: movement('i1', -15000, 'PAGAMENTO PIX-PIX_DEB 123 OFICINA DO ZE'),
        i2: movement('i2', 80000, 'RECEBIMENTO PIX COPPER'),
        i3: movement('i3', -2500, 'PIX OUTRO'),
      },
    },
    _ts: 1,
  },
});
const expense = (extra = {}) => ({
  action: 'create-expense',
  bankCode: 'B1',
  importId: 'i1',
  description: 'Manutenção do caminhão',
  category: 'Manutenção',
  party: 'Oficina do Zé',
  company: 'MANUELA METAIS',
  confirm: true,
  ...extra,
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
  const admin = await import('../server/shared/firebase/firebase-admin.js');
  ({ app, db } = admin.getFirebaseAdmin());
  ({ executeReconciliation } = await import('../server/modules/banking/application/reconciliation.js'));
});
after(async () => {
  try {
    await app?.delete();
  } catch {}
  await srv?.close();
});

test('lançar despesa pela conciliação: conta paga, saída no banco na data do extrato e movimento conciliado', async () => {
  srv.reset(baseData());
  const result = await executeReconciliation(identity, expense(), { db });
  assert.equal(result.created, true);
  const payable = await read('erp/contasPagar/' + result.payableId);
  assert.equal(payable.status, 'Pago');
  assert.equal(payable.valor, 150);
  assert.equal(payable.desc, 'Manutenção do caminhão');
  assert.equal(payable.cat, 'Manutenção');
  assert.equal(payable.cred, 'Oficina do Zé');
  assert.equal(payable.empresa, 'MANUELA METAIS');
  assert.equal(payable.tipoForn, 'despesa');
  assert.equal(payable.dataPgto, '27/11/2026');
  assert.equal(payable.movBancoIdCP, result.movementId);
  const bank = await read('erp/lancBanco/' + result.movementId);
  assert.equal(bank.bancoCod, 'B1');
  assert.equal(bank.valor, 150);
  assert.equal(bank.data, '27/11/2026');
  assert.match(bank.descricao, /Manutenção do caminhão/);
  assert.equal(result.bankMovement.id, result.movementId);
  const decision = (await read('erp/bankReconciliationState/B1')).decisions.i1;
  assert.equal(decision.status, 'reconciled');
  assert.deepEqual(
    decision.allocations.map((item) => [item.kind, item.id, String(item.amountCents)]),
    [['bankEntry', result.movementId, '15000']],
  );
  assert.equal(decision.category, 'Manutenção');
});

test('repetir o lançamento não duplica conta nem saída do banco', async () => {
  srv.reset(baseData());
  const first = await executeReconciliation(identity, expense(), { db });
  const again = await executeReconciliation(identity, expense(), { db });
  assert.equal(again.created, false);
  assert.equal(again.movementId, first.movementId);
  assert.equal(Object.keys((await read('erp/contasPagar')) || {}).length, 1);
  assert.equal(Object.keys((await read('erp/lancBanco')) || {}).length, 1);
});

test('lançamento interrompido depois de criar a conta continua de onde parou', async () => {
  srv.reset(baseData());
  const first = await executeReconciliation(identity, expense(), { db });
  await db.ref('erp/bankReconciliationExpenses/B1/i1/movementId').remove();
  await db.ref('erp/bankReconciliationState/B1/decisions/i1').remove();
  const resumed = await executeReconciliation(identity, expense(), { db });
  assert.equal(resumed.movementId, first.movementId);
  assert.equal(Object.keys((await read('erp/lancBanco')) || {}).length, 1);
  assert.equal((await read('erp/bankReconciliationState/B1')).decisions.i1.status, 'reconciled');
});

test('recusa entrada do banco, movimento já conciliado, falta de categoria e perfil sem Contas a Pagar', async () => {
  srv.reset(baseData());
  await assert.rejects(() => executeReconciliation(identity, expense({ importId: 'i2' }), { db }), /Só uma saída do banco vira despesa/);
  await assert.rejects(() => executeReconciliation(identity, expense({ category: '' }), { db }), /categoria/);
  await assert.rejects(() => executeReconciliation(identity, expense({ confirm: false }), { db }), /Confirme/);
  await assert.rejects(
    () => executeReconciliation({ ...identity, canPayables: false }, expense(), { db }),
    /não pode lançar em Contas a Pagar/,
  );
  await executeReconciliation(identity, { action: 'archive', bankCode: 'B1', importId: 'i3' }, { db });
  await assert.rejects(() => executeReconciliation(identity, expense({ importId: 'i3' }), { db }), /Esta movimentação já está arquivada.*Desfaça/);
  assert.equal(Object.keys((await read('erp/contasPagar')) || {}).length, 0);
  assert.equal(Object.keys((await read('erp/lancBanco')) || {}).length, 0);
});

test('outra pessoa lançando a mesma despesa ao mesmo tempo é recusada sem duplicar', async () => {
  srv.reset(baseData());
  await db.ref('erp/bankReconciliationExpenses/B1/i1').set({ actor: 'thais', startedAt: Date.now() });
  await assert.rejects(() => executeReconciliation(identity, expense(), { db }), /Outra pessoa está lançando/);
  assert.equal(Object.keys((await read('erp/contasPagar')) || {}).length, 0);
});
