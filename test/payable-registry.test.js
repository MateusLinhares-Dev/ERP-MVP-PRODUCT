import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { startFakeRtdb } from './support/fake-rtdb-server.mjs';
import { cleanInstallments, cleanPayableFields, installmentDueDates } from '../server/modules/payables/domain/payable-rules.ts';

const identity = { uid: 'erp:thais', erpUser: 'thais', erpAccess: true, canPayables: true };
const NOW = Date.UTC(2026, 10, 13, 15, 0, 0);
let srv, db, app, changePayable;
const read = async (path) => (await db.ref(path).get()).val();
const call = (body, who = identity) => changePayable(who, { operationId: randomUUID(), ...body }, { db, now: () => NOW });
const failure = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
};

const baseData = () => ({
  erp: {
    _ts: 1,
    bancos: { B1: { cod: 'B1', banco: 'Sicredi', empresa: 'Manuela Metais' }, B2: { cod: 'B2', banco: 'Itaú', tipo: 'Conta Terceiro', titular: 'Ana' } },
    tickets: { T10: { ticket: 'T10', _purchaseOperationId: 'op-1' }, T11: { ticket: 'T11' } },
    contasPagar: {
      CP1: { id: 'CP1', desc: 'Energia', cred: 'CELESC', cat: 'Energia', valor: 300, status: 'Pendente', venc: '20/11/2026', empresa: 'Manuela Metais', _upd: 5 },
      CPPAGA: { id: 'CPPAGA', desc: 'Aluguel', valor: 0, valorPago: 1000, status: 'Pago', venc: '05/11/2026', empresa: 'Manuela Metais', pagamentos: [{ data: '05/11/2026', valor: 1000, movBancoId: 'LB-PG-1' }] },
      CPANTIGA: { id: 'CPANTIGA', desc: 'Antiga paga', valor: 50, status: 'Pago', venc: '01/10/2026' },
      CPPO_T10_1: { id: 'CPPO_T10_1', desc: 'Compra', valor: 80, status: 'Pendente', ticket: 'T10' },
      CPLEG: { id: 'CPLEG', desc: 'Compra antiga', valor: 90, status: 'Pendente', ticket: 'T10' },
      CPT11: { id: 'CPT11', desc: 'Ticket antigo', valor: 70, status: 'Pendente', ticket: 'T11' },
      '7': { id: 'CPIDX', desc: 'Formato antigo', valor: 10, status: 'Pendente', venc: '01/12/2026' },
    },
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
  ({ changePayable } = await import('../server/modules/payables/application/payable-registry.js'));
});
beforeEach(() => srv.reset(baseData()));
after(async () => {
  try {
    await app?.delete();
  } catch {}
  await srv?.close();
});

test('regras: obrigatórios, valor brasileiro, parcelas no fim do mês', () => {
  assert.equal(cleanPayableFields({ desc: 'X', valor: '0', empresa: 'A' }, true).problem.code, 'INVALID_AMOUNT');
  assert.equal(cleanPayableFields({ desc: 'X', valor: '10' }, true).problem.code, 'COMPANY_REQUIRED');
  assert.equal(cleanPayableFields({ desc: ' ', valor: '10', empresa: 'A' }, true).problem.code, 'DESCRIPTION_REQUIRED');
  assert.equal(cleanPayableFields({ tipoForn: 'outro' }, false).problem.code, 'INVALID_KIND');
  assert.deepEqual(cleanPayableFields({ desc: ' Luz  da  sede ', valor: '1.234,56', empresa: 'A', venc: '2026-12-01', cat: '' }, true).fields, {
    desc: 'Luz da sede',
    cat: 'Outros',
    empresa: 'A',
    valor: 1234.56,
    venc: '01/12/2026',
  });
  assert.equal(cleanInstallments({ count: 0, day: 10, firstMonth: '2026-12' }).problem.code, 'INVALID_INSTALLMENTS');
  assert.equal(cleanInstallments({ count: 2, day: 10, firstMonth: '2026-13' }).problem.code, 'INVALID_INSTALLMENTS');
  assert.equal(cleanInstallments(undefined).plan, null);
  assert.deepEqual(installmentDueDates({ count: 4, day: 31, firstMonth: '2026-11' }), ['30/11/2026', '31/12/2026', '31/01/2027', '28/02/2027']);
});

test('lançar avulsa e parcelada: pendente, nome do banco pelo código, grupo e parcelas', async () => {
  const single = await call({ action: 'create', payable: { desc: 'Internet', cred: 'VIVO', valor: '199,90', venc: '2026-11-25', empresa: 'Manuela Metais', bancoCod: 'B2', tipoForn: 'despesa' } });
  const row = await read('erp/contasPagar/' + single.payables[0].id);
  assert.deepEqual([row.status, row.valor, row.venc, row.bancoNome, row.lancto, row.criadoPor], ['Pendente', 199.9, '25/11/2026', 'Itaú (Ana)', '13/11/2026', 'thais']);
  assert.equal((await read('erp/_ts')), NOW);
  const plan = await call({ action: 'create', payable: { desc: 'Financiamento', valor: 500, empresa: 'Manuela Metais' }, installments: { count: 3, day: 31, firstMonth: '2027-01' } });
  assert.deepEqual(plan.payables.map((item) => [item.desc, item.venc]), [['Financiamento (1/3)', '31/01/2027'], ['Financiamento (2/3)', '28/02/2027'], ['Financiamento (3/3)', '31/03/2027']]);
  assert.equal(new Set(plan.payables.map((item) => item.grupoId)).size, 1);
  assert.equal(new Set(plan.payables.map((item) => item.id)).size, 3);
  assert.equal(plan.payables[0].totalParcelas, 3);
  assert.equal((await failure(call({ action: 'create', payable: { desc: 'X', valor: 1, empresa: 'A' } })))?.code, 'INVALID_DATE');
  assert.equal((await failure(call({ action: 'create', payable: { desc: 'X', valor: 1, empresa: 'A', venc: '2026-12-01', bancoCod: 'NAO' } })))?.code, 'BANK_NOT_FOUND');
});

test('vale-transporte e conta fixa: criadas pelo servidor (antes ficavam só no navegador e sumiam no F5)', async () => {
  const vt = await call({ action: 'create', payable: { desc: 'Vale-transporte – JOAO', cred: 'JOAO', cat: 'Vale Transporte', tipoForn: 'despesa', empresa: '', valor: 220, origem: 'vale_transporte' }, installments: { count: 2, day: 5, firstMonth: '2026-12' } });
  assert.deepEqual(vt.payables.map((item) => [item.desc, item.venc, item.origem]), [['Vale-transporte – JOAO (1/2)', '05/12/2026', 'vale_transporte'], ['Vale-transporte – JOAO (2/2)', '05/01/2027', 'vale_transporte']]);
  assert.equal((await read('erp/contasPagar/' + vt.payables[1].id)).valor, 220);
  const fixedBill = await call({ action: 'create', payable: { desc: 'Aluguel', cred: 'IMOBILIARIA', cat: 'Conta Fixa', tipoForn: 'despesa', venc: '10/11/2026', valor: 1500, origem: 'conta_fixa', fixedId: 'FIX-1732-ab1c2', fixedMonth: '2026-11' } });
  const row = await read('erp/contasPagar/' + fixedBill.payables[0].id);
  assert.deepEqual([row.origem, row.fixedId, row.fixedMonth, row.status], ['conta_fixa', 'FIX-1732-ab1c2', '2026-11', 'Pendente']);
});

test('editar: grava pelo servidor, confere versão, não mexe em conta de pedido nem no valor de conta paga', async () => {
  const updated = await call({ action: 'update', id: 'CP1', expectedUpdate: 5, payable: { desc: 'Energia sede', valor: '320', venc: '2026-11-22', bancoCod: 'B1' } });
  const row = await read('erp/contasPagar/CP1');
  assert.deepEqual([row.desc, row.valor, row.venc, row.bancoNome, row.status, row.alteradoPor, row._upd], ['Energia sede', 320, '22/11/2026', 'Sicredi', 'Pendente', 'thais', NOW]);
  assert.equal(updated.payable.id, 'CP1');
  assert.equal((await failure(call({ action: 'update', id: 'CP1', expectedUpdate: 5, payable: { desc: 'Y' } })))?.code, 'PAYABLE_CHANGED');
  assert.equal((await failure(call({ action: 'update', id: 'CPPO_T10_1', payable: { desc: 'Y' } })))?.code, 'PAYABLE_FROM_PURCHASE');
  assert.equal((await failure(call({ action: 'update', id: 'CPLEG', payable: { desc: 'Y' } })))?.code, 'PAYABLE_FROM_PURCHASE', 'ticket com pedido de compra pelo servidor');
  await call({ action: 'update', id: 'CPT11', payable: { desc: 'Ticket antigo ok' } });
  assert.equal((await read('erp/contasPagar/CPT11')).desc, 'Ticket antigo ok');
  assert.equal((await failure(call({ action: 'update', id: 'CPPAGA', payable: { valor: 900 } })))?.code, 'PAYABLE_PAID');
  await call({ action: 'update', id: 'CPPAGA', payable: { obs: 'contrato 2026' } });
  assert.equal((await read('erp/contasPagar/CPPAGA')).obs, 'contrato 2026');
  await call({ action: 'update', id: 'CPIDX', payable: { desc: 'Formato antigo ok' } });
  assert.equal((await read('erp/contasPagar/7')).desc, 'Formato antigo ok', 'conta gravada em lista antiga é achada pelo id');
  assert.equal(await read('erp/contasPagar/CPIDX'), null);
  assert.equal('status' in cleanPayableFields({ status: 'Pago' }, false).fields, false, 'situação não muda pela edição');
});

test('excluir uma ou várias: marca de exclusão; recusa conta com pagamento e conta de pedido', async () => {
  const result = await call({ action: 'delete', ids: ['CP1', 'CPANTIGA', 'CPIDX', 'SUMIU'] });
  assert.deepEqual(result.ids, ['CP1', 'CPANTIGA', 'CPIDX']);
  assert.equal(await read('erp/contasPagar/CP1'), null);
  assert.equal(await read('erp/contasPagar/7'), null);
  assert.equal(await read('erp/contasPagarDeleted/CPANTIGA'), true);
  assert.equal((await failure(call({ action: 'delete', ids: ['CPPAGA'] })))?.code, 'PAYABLE_HAS_PAYMENTS');
  const purchase = await failure(call({ action: 'delete', ids: ['CPT11', 'CPPO_T10_1'] }));
  assert.equal(purchase?.code, 'PAYABLE_FROM_PURCHASE');
  assert.ok(await read('erp/contasPagar/CPT11'), 'nada é excluído quando o lote tem conta de pedido');
  assert.equal((await failure(call({ action: 'delete', ids: [] })))?.code, 'INVALID_PAYABLE');
});

test('trava comum com o pagamento, idempotência e permissão', async () => {
  await db.ref('erpFinancePayableLocks/CP1').set({ owner: 'outro', expiresAt: NOW + 60000 });
  assert.equal((await failure(call({ action: 'update', id: 'CP1', payable: { desc: 'Y' } })))?.code, 'PAYABLE_IN_PROGRESS');
  await db.ref('erpFinancePayableLocks/CP1').remove();
  const operationId = randomUUID();
  const first = await changePayable(identity, { operationId, action: 'create', payable: { desc: 'Água', valor: 80, venc: '2026-11-30', empresa: 'Manuela Metais' } }, { db, now: () => NOW });
  const again = await changePayable(identity, { operationId, action: 'create', payable: { desc: 'Água', valor: 80, venc: '2026-11-30', empresa: 'Manuela Metais' } }, { db, now: () => NOW });
  assert.equal(again.alreadyCommitted, true);
  assert.equal(again.payables[0].id, first.payables[0].id);
  const water = Object.values(await read('erp/contasPagar')).filter((row) => row.desc === 'Água');
  assert.equal(water.length, 1);
  assert.equal((await failure(call({ action: 'delete', ids: ['CP1'] }, { ...identity, canPayables: false })))?.code, 'PAYABLES_REQUIRED');
  await call({ action: 'delete', ids: ['CP1'] }, { uid: 'erp:x', erpAccess: true, canFinance: true });
  assert.equal(await read('erp/contasPagar/CP1'), null);
});

test('endpoint e regras: só o servidor grava operações', () => {
  const api = readFileSync(new URL('../api/finance/payables.ts', import.meta.url), 'utf8');
  assert.match(api, /changePayable\(identity, body as Body\)/);
  const rules = JSON.parse(readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8'));
  assert.deepEqual(rules.rules.erp.payableOperations, { '.read': false, '.write': false });
});

test('tela de Contas a Pagar (React) grava pela API; a tela antiga saiu', () => {
  const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
  for (const name of ['salvarContaPagar', 'salvarEditContaPagar', 'editContaPagar', 'excluirContaPagar', 'cpExcluirSelecionadas', 'cpSetTipo', '_cpAplicarFiltros', 'cpRenderCalendario'])
    assert.doesNotMatch(core, new RegExp('function ' + name + '\\('), name);
  assert.match(core, /function renderContasPagar\(\)\{\}/);
  assert.doesNotMatch(core, /conta_pagar:`<h3>/);
  const actions = readFileSync(new URL('../web/modules/payables/ui/actions.ts', import.meta.url), 'utf8');
  assert.match(actions, /port\.request\(\{ action: 'delete', ids: list \}\)/);
  const html = readFileSync(new URL('../public/index.template.html', import.meta.url), 'utf8');
  assert.match(html, /<div id="contas-pagar-app">/);
  assert.doesNotMatch(html, /id="cp-filtro-sidebar"|onclick="cpSetTipo/);
  assert.match(readFileSync(new URL('../web/erp/islands.tsx', import.meta.url), 'utf8'), /installPayables\(\);/);
  assert.match(readFileSync(new URL('../web/modules/payables/ui/PayableDialogs.tsx', import.meta.url), 'utf8'), /import \{ Dialog \} from '\.\.\/\.\.\/\.\.\/shared\/ui\/Dialog\.js';/);
});

test('origem: folha, despesas, combustível, tanque, contrato e compra antiga criam pelo servidor, com vínculo e sem exigir empresa', async () => {
  const folha = await call({ action: 'create', payable: { desc: 'Folha de Pagamento – Novembro/2026', cred: 'Funcionários', cat: 'Folha de Pagamento', valor: 15230.4, venc: '05/12/2026', origem: 'folha', folhaMes: '2026-11' } });
  const row = await read('erp/contasPagar/' + folha.payables[0].id);
  assert.deepEqual([row.origem, row.folhaMes, row.empresa, row.venc, row.valor], ['folha', '2026-11', '', '05/12/2026', 15230.4]);
  const desp = await call({ action: 'create', payable: { desc: 'Luz', cred: 'CELESC', valor: 80, venc: '2026-11-30', origem: 'despesas_grupo', despId: 'D-1731' } });
  assert.equal((await read('erp/contasPagar/' + desp.payables[0].id)).despId, 'D-1731');
  const contrato = await call({ action: 'create', payable: { desc: 'Aluguel', cred: 'IMOB', valor: 2000, origem: 'contrato', contratoId: 'CTabc' }, installments: { count: 2, day: 10, firstMonth: '2026-12' } });
  assert.deepEqual(contrato.payables.map((p) => [p.desc, p.contratoId]), [['Aluguel (1/2)', 'CTabc'], ['Aluguel (2/2)', 'CTabc']]);
  assert.equal((await failure(call({ action: 'create', payable: { desc: 'X', valor: 1, venc: '2026-12-01' } })))?.code, 'COMPANY_REQUIRED', 'sem origem, empresa continua obrigatória');
  assert.equal((await failure(call({ action: 'create', payable: { desc: 'X', valor: 1, venc: '2026-12-01', origem: 'qualquer' } })))?.code, 'INVALID_ORIGIN');
  assert.equal((await failure(call({ action: 'create', payable: { desc: 'X', valor: 1, venc: '2026-12-01', origem: 'tanque', despId: 'a/b' } })))?.code, 'INVALID_LINK');
  await call({ action: 'update', id: 'CP1', payable: { desc: 'Energia', origem: 'folha', folhaMes: '2026-01' } });
  const edited = await read('erp/contasPagar/CP1');
  assert.equal(edited.origem, undefined, 'edição não troca a origem nem o vínculo');
  assert.equal(edited.folhaMes, undefined);
});

test('criadores do navegador (folha, despesas, combustível, tanque, contrato, compra antiga) pedem ao servidor', () => {
  const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
  for (const origin of ['folha', 'despesas_grupo', 'combustivel', 'tanque', 'contrato', 'compra_antiga'])
    assert.match(core, new RegExp("origem:'" + origin + "'"), origin);
  assert.doesNotMatch(core, /CONTAS_PAGAR\.push\(\{\s*id:'CP_(CR|TK)_/);
  assert.doesNotMatch(core, /patch\['contasPagar\/'\+cp\.id\]/);
  assert.match(core, /async function excluirDespesa\(id\)\{[\s\S]*?_cpExcluirDaOrigem\(_despContasPagar\(\)\.filter\(c=>c&&c\.despId===id\)/);
  assert.match(core, /async function excluirTanque\(id\)\{[\s\S]*?_cpExcluirDaOrigem\(\[reg\.contaPagarId\]/);
  const overrides = readFileSync(new URL('../public/legacy/security-overrides.js', import.meta.url), 'utf8');
  assert.match(overrides, /_cpExcluirDaOrigem\(CONTAS_PAGAR\.filter/);
  assert.doesNotMatch(overrides, /_removerCPporIndice/);
});
