import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { startFakeRtdb } from './support/fake-rtdb-server.mjs';

const load = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
function domain() {
  const global = {};
  global.window = global;
  runInNewContext(load('public/modules/banking/bank-ledger.js'), global);
  runInNewContext(load('public/modules/banking/reconciliation-domain.js'), global);
  return global.erpBankReconciliationDomain;
}
const ofxFile = (bankId, accountId) => `OFXHEADER:100
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL
<BANKACCTFROM><BANKID>${bankId}<ACCTID>${accountId}<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261127<TRNAMT>-99.77<FITID>A1<MEMO>PAGAMENTO PIX</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
const banks = [
  { cod: 'BC-001', name: 'sicredi manuela', account: '12345-6' },
  { cod: 'BC-003', name: 'itau manuela', account: '98765-4' },
  { cod: 'BC-005', name: 'sicredi mabor', account: '55555-1' },
  { cod: 'BC-014', name: 'caixa', account: '' },
];

test('arquivo do Sicredi na conta do Itaú é recusado e diz de qual conta ele é', () => {
  const problem = domain().accountProblem(ofxFile('0748', '0718123456'), banks[1], banks, []);
  assert.equal(problem.block, true);
  assert.match(problem.message, /é do Sicredi e a conta aberta é itau manuela \(BC-003\), do Itaú/);
  assert.match(problem.message, /o arquivo é de sicredi manuela \(BC-001\)/);
});

test('arquivo de outra conta do mesmo banco é recusado pelo número da conta', () => {
  const problem = domain().accountProblem(ofxFile('748', '555551'), banks[0], banks, []);
  assert.equal(problem.block, true);
  assert.match(problem.message, /não é de sicredi manuela \(BC-001\).*sicredi mabor \(BC-005\)/);
});

test('arquivo da própria conta passa, com ou sem dígito, agência ou zeros na frente', () => {
  const ofx = domain();
  for (const account of ['12345-6', '0718123456', '00123456', '12345']) {
    const problem = ofx.accountProblem(ofxFile('0748', account), banks[0], banks, []);
    assert.deepEqual([problem.block, problem.message], [false, ''], account);
  }
  assert.equal(ofx.accountProblem(ofxFile('', ''), banks[1], banks, []).message, '');
});

test('número de conta diferente e sem outra conta parecida pede confirmação com os dois números', () => {
  const problem = domain().accountProblem(ofxFile('0341', '111222'), banks[1], banks, []);
  assert.equal(problem.block, false);
  assert.match(problem.message, /no arquivo \(111222\) é diferente do cadastrado em itau manuela \(BC-003\) \(987654\)/);
});

test('conta que já recebeu extrato de outra conta recusa o segundo arquivo', () => {
  const problem = domain().accountProblem(ofxFile('', '444333'), { cod: 'BC-014', name: 'caixa', account: '' }, banks, [
    { ofxAccount: '777888' },
  ]);
  assert.equal(problem.block, true);
  assert.match(problem.message, /já tem extrato importado da conta nº 777888.*Importações/);
});

test('nome do cadastro identifica o banco; "caixa" sozinho não é a Caixa Econômica', () => {
  const ofx = domain();
  assert.equal(ofx.bankNumberOfName('itau  gratus'), 341);
  assert.equal(ofx.bankNumberOfName('Itaú'), 341);
  assert.equal(ofx.bankNumberOfName('viacred ailos gratus'), 85);
  assert.equal(ofx.bankNumberOfName('sicred fisica'), 748);
  assert.equal(ofx.bankNumberOfName('nubanck evelin'), 260);
  assert.equal(ofx.bankNumberOfName('caixa'), 0);
  assert.equal(ofx.bankNumberOfName('terceiros'), 0);
});

const identity = { uid: 'erp:elaine', erpUser: 'elaine', erpAccess: true, canPayables: true, canFinance: true, canBanking: true };
let srv, db, app, executeReconciliation;
const read = async (path) => (await db.ref(path).get()).val();
const movement = (id, amountCents, importedAt = 1000) => ({
  id,
  bankCode: 'BC-003',
  date: '2026-11-27',
  amountCents: String(amountCents),
  description: 'PAGAMENTO PIX ' + id,
  fitid: 'F-' + id,
  importedBy: 'elaine',
  importedAt,
});
const seed = () => ({
  erp: {
    bancos: { a: { cod: 'BC-001', banco: 'sicredi manuela' }, b: { cod: 'BC-003', banco: 'itau manuela' } },
    lancBanco: {
      'LB-PG-1': { id: 'LB-PG-1', bancoCod: 'BC-001', data: '30/11/2026', valor: 99.77, tipo: 'Saida', descricao: 'Pagto: Compra T1551' },
      'LB-X-2': { id: 'LB-X-2', bancoCod: 'BC-003', data: '27/11/2026', valor: 50, tipo: 'Saida', descricao: 'Tarifa' },
    },
    contasPagar: {
      CPPO_T1551: {
        id: 'CPPO_T1551',
        valor: 99.77,
        status: 'Pago',
        bancoCod: 'BC-001',
        venc: '30/11/2026',
        desc: 'Compra T1551',
        pagamentos: [{ valor: 99.77, movBancoId: 'LB-PG-1', banco: 'sicredi manuela' }],
      },
      CP_OPEN: { id: 'CP_OPEN', valor: 99.77, status: 'Pendente', venc: '28/11/2026', desc: 'Conta em aberto' },
    },
    contasReceber: {},
    bankReconciliationImports: { 'BC-003': { i1: movement('i1', -9977), i2: movement('i2', -5000), i3: movement('i3', -9977) } },
    _ts: 1,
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

test('conta paga por outro banco não serve para conciliar e a recusa diz qual conta', async () => {
  srv.reset(seed());
  const snapshot = await executeReconciliation(identity, { action: 'snapshot', bankCode: 'BC-003' }, { db });
  const paid = snapshot.targets.find((t) => t.id === 'CPPO_T1551');
  assert.deepEqual(paid.paidBanks, ['BC-001']);
  assert.equal(snapshot.targets.find((t) => t.id === 'LB-PG-1').bankCode, 'BC-001');
  assert.deepEqual(snapshot.targets.find((t) => t.id === 'CP_OPEN').paidBanks, []);
  await assert.rejects(
    executeReconciliation(identity, { action: 'reconcile', bankCode: 'BC-003', importId: 'i1', allocations: [{ kind: 'payable', id: 'CPPO_T1551', amountCents: '9977' }] }, { db }),
    /O título CPPO_T1551 foi pago ou recebido pela conta BC-001, não por esta/,
  );
  await assert.rejects(
    executeReconciliation(identity, { action: 'reconcile', bankCode: 'BC-003', importId: 'i1', allocations: [{ kind: 'bankEntry', id: 'LB-PG-1', amountCents: '9977' }] }, { db }),
    /O lançamento LB-PG-1 é do extrato da conta BC-001/,
  );
  const ok = await executeReconciliation(identity, { action: 'reconcile', bankCode: 'BC-003', importId: 'i1', allocations: [{ kind: 'payable', id: 'CP_OPEN', amountCents: '9977' }] }, { db });
  assert.equal(ok.records[0].status, 'reconciled');
});

test('excluir importação: recusa com movimentação conciliada e exclui depois de desfazer', async () => {
  srv.reset(seed());
  await executeReconciliation(identity, { action: 'reconcile', bankCode: 'BC-003', importId: 'i2', allocations: [{ kind: 'bankEntry', id: 'LB-X-2', amountCents: '5000' }] }, { db });
  const discard = { action: 'discard-import', bankCode: 'BC-003', importIds: ['i1', 'i2', 'i3'], confirm: true };
  await assert.rejects(executeReconciliation(identity, { ...discard, confirm: false }, { db }), /Confirme a exclusão/);
  await assert.rejects(executeReconciliation(identity, discard, { db }), /1 movimentação desta importação está conciliada.*Desfaça antes/);
  assert.equal(Object.keys(await read('erp/bankReconciliationImports/BC-003')).length, 3);
  await executeReconciliation(identity, { action: 'undo', bankCode: 'BC-003', importId: 'i2' }, { db });
  const result = await executeReconciliation(identity, discard, { db });
  assert.equal(result.removed, 3);
  assert.equal(await read('erp/bankReconciliationImports/BC-003'), null);
  assert.equal(await read('erp/lancBanco/LB-X-2/valor'), 50);
  assert.equal(await read('erp/contasPagar/CPPO_T1551/status'), 'Pago');
  const log = Object.values(await read('erp/bankReconciliationDiscards/BC-003'));
  assert.deepEqual([log.length, log[0].count, log[0].actor, log[0].from, log[0].to], [1, 3, 'elaine', '2026-11-27', '2026-11-27']);
  await assert.rejects(executeReconciliation(identity, discard, { db }), /já não existe/);
});

test('movimentação excluída não pode ser conciliada por quem ainda está com a tela velha; reimportar libera', async () => {
  srv.reset(seed());
  const state = { decisions: {}, audit: {}, revision: 1, discarded: { i1: 1000 } };
  srv.seed('erp/bankReconciliationState/BC-003', state);
  await assert.rejects(
    executeReconciliation(identity, { action: 'reconcile', bankCode: 'BC-003', importId: 'i1', allocations: [{ kind: 'payable', id: 'CP_OPEN', amountCents: '9977' }] }, { db }),
    /foi excluída da conciliação/,
  );
  srv.seed('erp/bankReconciliationImports/BC-003/i1', movement('i1', -9977, 2000));
  const ok = await executeReconciliation(identity, { action: 'reconcile', bankCode: 'BC-003', importId: 'i1', allocations: [{ kind: 'payable', id: 'CP_OPEN', amountCents: '9977' }] }, { db });
  assert.equal(ok.records[0].status, 'reconciled');
});

test('tela: importação bloqueia arquivo errado, grava banco, conta e lote, e tem o painel de importações', () => {
  const ui = load('public/modules/banking/reconciliation-ui.js');
  assert.match(ui, /const problem=ofx\.accountProblem\(source,account,banks,imported\(\)\);\s*if\(problem\.block\)throw Error\(problem\.message\);/);
  assert.doesNotMatch(ui, /Conta do OFX difere da selecionada/);
  assert.match(ui, /const fileOrigin=\{batchId,ofxBank:/);
  assert.match(ui, /\{\.\.\.entry,\.\.\.fileOrigin,id,bankCode:state\.code/);
  assert.match(ui, /data-imports>Importações<\/button>/);
  assert.match(ui, /api\(\{action:'discard-import',importIds:group\.ids,confirm:true\}\)/);
  assert.match(ui, /function canPair\(movement,target\)\{\s*if\(otherBank\(target\)\)return false;/);
  assert.match(ui, /Esse lançamento é de outra conta: confira se o extrato importado é mesmo desta conta/);
  const css = load('public/modules/banking/reconciliation.css');
  assert.match(css, /\.erp-rec-import-row\{/);
});

test('lançamento de outra conta: a linha do extrato diz em qual conta o valor está e a busca pelo nome também (caso CRIZAN)', () => {
  const raw = domain().elsewhere;
  const elsewhere = (...args) => JSON.parse(JSON.stringify(raw(...args)));
  const line = { bankCode: 'BC-003', date: '2026-11-12', amountCents: '-2000655', description: 'PAGAMENTO PIX-PIX_DEB 07141404902 CRIZAN CESAR DE MELO' };
  const targets = [
    { id: 'LB-1', kind: 'bankEntry', bankCode: 'BC-001', date: '2026-11-12', amount: 20006.55, direction: 'expense', description: 'Adiantamento: CRIZAN CÉSAR DE MELO' },
    { id: 'LB-2', kind: 'bankEntry', bankCode: 'BC-001', date: '2026-11-27', amount: 18163.65, direction: 'expense', description: 'Pagto: Compra de Sucata — CRIZAN CÉSAR DE MELO — T1505' },
    { id: 'CPPO_T1505', kind: 'payable', date: '2026-11-26', amount: 18163.65, status: 'Pago', paidBanks: ['BC-001'], description: 'Compra de Sucata — CRIZAN CÉSAR DE MELO — T1505' },
    { id: 'LB-3', kind: 'bankEntry', bankCode: 'BC-003', date: '2026-11-12', amount: 500, direction: 'expense', description: 'Tarifa' },
    { id: 'LB-4', kind: 'bankEntry', bankCode: 'BC-001', date: '2026-11-12', amount: 20006.55, direction: 'income', description: 'Recebimento CRIZAN' },
  ];
  const found = elsewhere(line, targets, '');
  assert.deepEqual(found.sameValue.map((t) => [t.id, t.account]), [['LB-1', 'BC-001']]);
  assert.deepEqual(found.byName, []);
  assert.deepEqual(elsewhere(line, targets, 'Crizan').byName.map((t) => t.id), ['LB-1', 'CPPO_T1505', 'LB-2']);
  assert.deepEqual(elsewhere(line, [...targets, { id: 'LB-5', kind: 'bankEntry', bankCode: 'BC-003', date: '2026-11-13', amount: 20006.55, direction: 'expense', description: 'Adiantamento: CRIZAN' }], '').sameValue, [], 'com lançamento do mesmo valor nesta conta, não avisa');
  assert.deepEqual(elsewhere({ ...line, date: '2026-12-01' }, targets, '').sameValue, [], 'mais de 7 dias de distância não conta');
  const andre = { bankCode: 'BC-003', date: '2026-11-30', amountCents: '-1000000', description: 'PAGAMENTO PIX-PIX_DEB   09631853900 ANDRE FELIPE DE LIMA' };
  const tenThousand = [
    { id: 'CP-SI', kind: 'payable', date: '2026-12-03', amount: 10000, status: 'Pendente', paidBanks: [], description: 'Saldo inicial — FABIO DARCI BERTUZZI (KUKA)' },
    { id: 'LB-ANDRE', kind: 'bankEntry', bankCode: 'BC-001', date: '2026-11-30', amount: 10000, direction: 'expense', description: 'Adiantamento: ANDRÉ FELIPE DE LIMA' },
    { id: 'LB-KUKA', kind: 'bankEntry', bankCode: 'BC-015', date: '2026-12-02', amount: 10000, direction: 'expense', description: 'Adiantamento: FABIO DARCI BERTUZZI (KUKA)' },
  ];
  assert.deepEqual(elsewhere(andre, tenThousand, '').sameValue.map((t) => [t.id, t.account]), [['LB-ANDRE', 'BC-001'], ['LB-KUKA', 'BC-015']], 'caso ANDRÉ: o mesmo valor desta conta é de outra pessoa; o do nome dele está no Sicredi e vem primeiro');
  assert.deepEqual(elsewhere(andre, [{ ...tenThousand[0], description: 'Adiantamento: ANDRE FELIPE' }, tenThousand[1]], '').sameValue, [], 'nesta conta já há lançamento com o nome dele: sem aviso');
  assert.deepEqual(elsewhere({ ...line, bankCode: 'BC-001' }, targets, 'crizan'), { sameValue: [], byName: [] });
  const ui = load('public/modules/banking/reconciliation-ui.js');
  assert.match(ui, /const away=ofx\.elsewhere\(\{\.\.\.entry,bankCode:workspace\.code\},state\.targets\|\|\[\],q\);/);
  assert.match(ui, /Este valor está no ERP em outra conta: /);
  assert.match(ui, /Nesta conta não há lançamento com "/);
  assert.match(ui, /pane\.innerHTML=head\+expenseBlock\+\s*awayNote\+/);
});
