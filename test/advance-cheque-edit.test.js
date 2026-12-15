import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { startFakeRtdb } from './support/fake-rtdb-server.mjs';

const identity = { uid: 'erp:thais', erpUser: 'thais', erpAccess: true, canFinance: true, canAdvances: true, canPayables: true, canBanking: true };
let srv, db, app, mod = {};
const viaSdk = async (path) => (await db.ref(path).get()).val();
const baseData = () => ({ erp: {
  fornecedores: { f1: { cod: 'F1', nome: 'CICLO', ativo: true }, f2: { cod: 'F2', nome: 'OUTRO', ativo: true } },
  bancos: { b1: { cod: 'B1', banco: 'Sicredi' } }, adiantamentos: {}, chequesControle: {}, _ts: 1,
} });
const create = (fornCod, cheques) => mod.createAdvance(identity, { operationId: randomUUID(), fornCod, data: '2026-11-11', forma: 'Cheque',
  valor: Math.round(cheques.reduce((sum, c) => sum + c.v, 0) * 100) / 100, cheques, chequeSituation: 'A', empresa: '', ticket: '', obs: '' }, { db });
async function advanceOf(fornCod, cod) {
  const list = await viaSdk('erp/adiantamentos/' + fornCod);
  return (Array.isArray(list) ? list : Object.values(list || {})).find((a) => a.cod === cod);
}
async function chequesOf(advance) {
  return Promise.all((advance.chequeIds || []).map((id) => viaSdk('erp/chequesControle/' + id)));
}
async function editCheques(fornCod, cod, rows) {
  const advance = await advanceOf(fornCod, cod);
  return mod.changeAdvance(identity, { action: 'cheques', operationId: randomUUID(), fornCod, adtCod: cod, expected: advance, cheques: rows }, { db });
}
const rowsOf = async (advance) => (await chequesOf(advance)).map((c) => ({ id: c.id, b: c.b, n: c.n, v: c.v, d: c.d.split('/').reverse().join('-'), venc: c.venc ? c.venc.split('/').reverse().join('-') : '', cli: c.emitente || '' }));
const locks = () => Object.keys(srv.read('erpFinanceAdvanceLocks') || {});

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
  mod = await import('../server/modules/advances/application/advances.js');
});
after(async () => {
  try { await app?.delete(); } catch {}
  await srv?.close();
});

test('corrige número e valor de um cheque; o total do adiantamento acompanha', async () => {
  srv.reset(baseData());
  const { advance } = await create('F1', [{ b: 'Sicredi', n: '150', v: 1000 }, { b: 'Itaú', n: '77', v: 500 }]);
  const rows = await rowsOf(await advanceOf('F1', advance.cod));
  rows[0].n = '151';
  rows[1].v = 450.5;
  rows[1].venc = '2026-12-01';
  const result = await editCheques('F1', advance.cod, rows);
  assert.equal(result.action, 'cheques');
  const stored = await advanceOf('F1', advance.cod);
  assert.equal(stored.valor, 1450.5);
  const cheques = await chequesOf(stored);
  assert.deepEqual(cheques.map((c) => [c.b, c.n, c.v, c.venc]), [['Sicredi', '151', 1000, ''], ['Itaú', '77', 450.5, '01/12/2026']]);
  assert.deepEqual(cheques.map((c) => c.id), rows.map((r) => r.id));
  const again = await rowsOf(stored);
  again[0].cli = 'JOAO';
  await editCheques('F1', advance.cod, again);
  assert.equal((await chequesOf(await advanceOf('F1', advance.cod)))[0].emitente, 'JOAO');
  await mod.changeAdvance(identity, { action: 'delete', operationId: randomUUID(), fornCod: 'F1', adtCod: advance.cod, expected: await advanceOf('F1', advance.cod) }, { db });
  assert.equal(await advanceOf('F1', advance.cod), undefined);
  assert.deepEqual(Object.keys(srv.read('erp/chequesControle') || {}), []);
  assert.deepEqual(locks(), []);
});

test('inclui e remove cheques da lista', async () => {
  srv.reset(baseData());
  const { advance } = await create('F1', [{ b: 'Sicredi', n: '10', v: 100 }, { b: 'Sicredi', n: '11', v: 200 }]);
  const rows = await rowsOf(await advanceOf('F1', advance.cod));
  const result = await editCheques('F1', advance.cod, [rows[1], { b: 'Bradesco', n: '9', v: 50, d: '2026-11-11' }]);
  assert.deepEqual(result.removedChequeIds, [rows[0].id]);
  const stored = await advanceOf('F1', advance.cod);
  assert.equal(stored.valor, 250);
  assert.equal(stored.chequeIds.length, 2);
  assert.equal(srv.read('erp/chequesControle/' + rows[0].id), null);
  const added = (await chequesOf(stored)).find((c) => c.n === '9');
  assert.equal(added.advanceCode, advance.cod);
  assert.equal(added.s, 'A');
});

test('não aceita cheque repetido (mesmo banco e número) de outro adiantamento nem da própria lista', async () => {
  srv.reset(baseData());
  await create('F2', [{ b: 'Sicredi', n: '500', v: 10 }]);
  const { advance } = await create('F1', [{ b: 'Sicredi', n: '501', v: 10 }, { b: 'Itaú', n: '1', v: 5 }]);
  const rows = await rowsOf(await advanceOf('F1', advance.cod));
  rows[0].n = '500';
  await assert.rejects(editCheques('F1', advance.cod, rows), { code: 'CHEQUE_ALREADY_EXISTS' });
  rows[0].n = '0001';
  rows[0].b = 'Itaú';
  await assert.rejects(editCheques('F1', advance.cod, rows), { code: 'DUPLICATE_CHEQUE' });
  rows[0].b = 'Itaú';
  rows[0].n = '2';
  await editCheques('F1', advance.cod, rows);
  assert.deepEqual(locks(), []);
});

test('cheque compensado não muda, mas os outros podem ser corrigidos', async () => {
  srv.reset(baseData());
  const { advance } = await create('F1', [{ b: 'Sicredi', n: '20', v: 100 }, { b: 'Sicredi', n: '21', v: 100 }]);
  const before = await advanceOf('F1', advance.cod);
  await db.ref('erp/chequesControle/' + before.chequeIds[0]).update({ s: 'C', cd: '11/11/2026' });
  const rows = await rowsOf(before);
  rows[0].n = '25';
  await assert.rejects(editCheques('F1', advance.cod, rows), { code: 'CHEQUE_ALREADY_CLEARED' });
  rows[0].n = '20';
  rows[1].n = '22';
  await editCheques('F1', advance.cod, rows);
  const cheques = await chequesOf(await advanceOf('F1', advance.cod));
  assert.deepEqual(cheques.map((c) => [c.n, c.s]), [['20', 'C'], ['22', 'A']]);
  await assert.rejects(editCheques('F1', advance.cod, [await rowsOf(await advanceOf('F1', advance.cod)).then((r) => r[1])]), { code: 'CHEQUE_ALREADY_CLEARED' });
});

test('adiantamento já usado em compra: corrige número, mas não valor', async () => {
  srv.reset(baseData());
  const { advance } = await create('F1', [{ b: 'Sicredi', n: '30', v: 1000 }]);
  const list = await viaSdk('erp/adiantamentos/F1');
  const index = list.findIndex((a) => a.cod === advance.cod);
  await db.ref('erp/adiantamentos/F1/' + index).update({ valor: 400, valorOriginal: 1000, valorCompensado: 600 });
  const rows = await rowsOf(await advanceOf('F1', advance.cod));
  rows[0].v = 900;
  await assert.rejects(editCheques('F1', advance.cod, rows), { code: 'ADVANCE_ALREADY_COMPENSATED' });
  rows[0].v = 1000;
  rows[0].n = '31';
  await editCheques('F1', advance.cod, rows);
  const stored = await advanceOf('F1', advance.cod);
  assert.equal(stored.valor, 400);
  assert.equal((await chequesOf(stored))[0].n, '31');
});

test('tela: editar adiantamento em cheque abre a correção dos cheques', () => {
  const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
  assert.match(core, /action:'cheques'/);
});

test('"De quem veio?": trocar só a empresa do adiantamento grava no servidor e não mexe em valor, banco nem cheques', async () => {
  srv.reset(baseData());
  srv.seed('erp/adiantamentos/F1', [
    { cod: 'A1', valor: 500, status: 'Pendente', forma: 'PIX', bancoCod: 'B1', bancoNome: 'Sicredi', movBancoId: 'LB-1', empresa: 'Manuela Metais', _empresaAuto: true },
    { cod: 'A2', valor: 80, status: 'Quitado', forma: 'PIX' },
  ]);
  const result = await mod.changeAdvance(identity, { action: 'company', operationId: randomUUID(), fornCod: 'F1', adtCod: 'A1', empresa: '  RHID Reciclagem ' }, { db });
  assert.equal(result.action, 'company');
  assert.equal(result.entries.length, 2);
  const stored = await advanceOf('F1', 'A1');
  assert.deepEqual([stored.empresa, stored.valor, stored.bancoCod, stored.movBancoId, stored._empresaAuto], ['RHID Reciclagem', 500, 'B1', 'LB-1', undefined]);
  assert.equal((await advanceOf('F1', 'A2')).status, 'Quitado');
  assert.ok((await viaSdk('erp/_ts')) > 1);
  assert.deepEqual(locks(), []);
  await assert.rejects(mod.changeAdvance(identity, { action: 'company', operationId: randomUUID(), fornCod: 'F1', adtCod: 'A9', empresa: 'X' }, { db }), { code: 'ADVANCE_CHANGED' });
  assert.deepEqual(locks(), [], 'trava liberada mesmo quando recusa');
  await assert.rejects(mod.changeAdvance({ ...identity, canFinance: false, canAdvances: false }, { action: 'company', operationId: randomUUID(), fornCod: 'F1', adtCod: 'A1', empresa: 'X' }, { db }), { status: 403 });
  const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
  assert.match(core, /await _adtCommitTransacional\(\{action:'company',fornCod,adtCod,empresa\}\);/);
});

test('lançado como Cheque, mas era de terceiro: troca o tipo mesmo já usado em compra, e compensar não tira do banco', async () => {
  srv.reset(baseData());
  const { advance } = await create('F1', [{ b: 'caixa', n: '850230', v: 4625, cli: 'farpex' }, { b: 'caixa', n: '29', v: 2165, cli: 'farpex' }]);
  const list = await viaSdk('erp/adiantamentos/F1');
  const index = list.findIndex((a) => a.cod === advance.cod);
  await db.ref('erp/adiantamentos/F1/' + index).update({ valor: 2790, valorOriginal: 6790, valorCompensado: 4000 });
  const before = await advanceOf('F1', advance.cod);
  const { chequeAutoDebit } = await import('../server/modules/banking/domain/bank-ledger-rules.js');
  assert.equal(chequeAutoDebit(await viaSdk('erp/chequesControle/' + before.chequeIds[0]), await viaSdk('erp/adiantamentos/F1')), true);
  const change = async (forma, rows) => mod.changeAdvance(identity, { action: 'cheques', operationId: randomUUID(), fornCod: 'F1', adtCod: advance.cod, expected: await advanceOf('F1', advance.cod), cheques: rows, forma }, { db });
  const rows = await rowsOf(before);
  await assert.rejects(change('Dinheiro', rows), { code: 'INVALID_PAYMENT_METHOD' });
  const renamed = rows.map((row) => ({ ...row, b: 'cheque terceiros' }));
  await assert.rejects(change('Cheque', renamed), (error) => error.code === 'THIRD_PARTY_BANK_ON_COMPANY_CHEQUE' && /nº 850230/.test(error.message) && /Troque o tipo/.test(error.message));
  assert.deepEqual((await chequesOf(await advanceOf('F1', advance.cod))).map((c) => [c.b, c.tipoCheque]), [['caixa', 'Cheque'], ['caixa', 'Cheque']], 'trocar só o banco é recusado e nada muda');
  await change('Cheque de Terceiro', rows);
  const stored = await advanceOf('F1', advance.cod);
  assert.equal(stored.forma, 'Cheque de Terceiro');
  assert.equal(stored.valor, 2790);
  const cheques = await chequesOf(stored);
  assert.deepEqual(cheques.map((c) => [c.tipoCheque, c.n, c.v, c.s]), [['Cheque de Terceiro', '850230', 4625, 'A'], ['Cheque de Terceiro', '29', 2165, 'A']]);
  assert.equal(chequeAutoDebit(cheques[0], await viaSdk('erp/adiantamentos/F1')), false);
  const again = await rowsOf(stored);
  again[1].cli = '';
  await assert.rejects(change('Cheque de Terceiro', again), { code: 'CHEQUE_DRAWER_REQUIRED' });
  assert.deepEqual(locks(), []);
});

test('troca de tipo é recusada se algum cheque já foi compensado', async () => {
  srv.reset(baseData());
  const { advance } = await create('F1', [{ b: 'caixa', n: '4029', v: 4672.65, cli: 'farpex' }, { b: 'caixa', n: '21', v: 532.92, cli: 'farpex' }]);
  const before = await advanceOf('F1', advance.cod);
  await db.ref('erp/chequesControle/' + before.chequeIds[0]).update({ s: 'C', cd: '01/12/2026' });
  const rows = await rowsOf(before);
  await assert.rejects(
    mod.changeAdvance(identity, { action: 'cheques', operationId: randomUUID(), fornCod: 'F1', adtCod: advance.cod, expected: before, cheques: rows, forma: 'Cheque de Terceiro' }, { db }),
    { code: 'CHEQUE_ALREADY_CLEARED' },
  );
  assert.equal((await advanceOf('F1', advance.cod)).forma, 'Cheque');
  rows[1].n = '22';
  await mod.changeAdvance(identity, { action: 'cheques', operationId: randomUUID(), fornCod: 'F1', adtCod: advance.cod, expected: before, cheques: rows, forma: 'Cheque' }, { db });
  assert.equal((await chequesOf(await advanceOf('F1', advance.cod)))[1].n, '22');
});

test('correção com muitos cheques cabe no envio: a tela manda só os campos conferidos e o limite é o mesmo do lançamento', async () => {
  const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
  const { runInNewContext } = await import('node:vm');
  const start = core.indexOf("const _ADT_CAMPOS_CONFERIDOS=");
  const end = core.indexOf('window._adtCommitTransacional=', start);
  const ctx = {};
  runInNewContext(core.slice(start, end) + '\nthis.compacto=_adtPedidoCompacto;', ctx);
  const chequeIds = Array.from({ length: 60 }, (_, i) => 'CCCHEQUETE' + (850000 + i) + '-0123456789ab-' + i.toString(36));
  const expected = { cod: 'ADTMWKNSY9S7B746EA9', valor: 29265.84, data: '17/11/2026', forma: 'Cheque', status: 'Quitado', ticket: '', empresa: '', obs: '', bancoCod: '', movBancoId: '',
    valorOriginal: 103916.57, valorCompensado: 103916.57, chequeIds, chequeFingerprints: Object.fromEntries(chequeIds.map((id) => [id, 'f'.repeat(64)])) };
  const cheques = chequeIds.map((id, i) => ({ id, b: 'cheque terceiros', n: String(850000 + i), v: 1234.56, d: '2026-11-17', venc: '2026-12-17', cli: 'farpex' }));
  const payload = { action: 'cheques', fornCod: 'F619', adtCod: expected.cod, expected, cheques, forma: 'Cheque de Terceiro' };
  assert.ok(JSON.stringify(payload).length > 8192);
  const sent = JSON.parse(JSON.stringify(ctx.compacto(payload)));
  assert.deepEqual(Object.keys(sent.expected).sort(), ['bancoCod', 'cod', 'data', 'empresa', 'forma', 'movBancoId', 'obs', 'status', 'ticket', 'valor']);
  assert.equal(sent.cheques.length, 60);
  assert.equal(sent.forma, 'Cheque de Terceiro');
  assert.ok(JSON.stringify(sent).length < 65536);
  assert.equal(payload.expected.chequeIds.length, 60);
  const api = readFileSync(new URL('../api/finance/advance-change.ts', import.meta.url), 'utf8');
  assert.match(api, /maxBodyBytes: 65536/);
  assert.match(core, /body:JSON\.stringify\(\{\.\.\._adtPedidoCompacto\(payload\),operationId:id\}\)/);
  assert.match(core, /await _adtCommitTransacional\(\{action:'cheques',fornCod,adtCod,expected:a,cheques:rows,forma\},button\);/);
  assert.match(core, /<select id="ea-chq-forma"/);
});

test('trocar para Cheque de terceiro com um cheque sem emitente: a tela diz qual cheque e qual campo, e marca o campo', async () => {
  const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
  const { runInNewContext } = await import('node:vm');
  const start = core.indexOf('function _adtAnoErrado(');
  const end = core.indexOf('async function editarChequesAdiantamento(', start);
  const ctx = {};
  runInNewContext(core.slice(start, end) + '\nthis.falhas=_adtChequeFalhas;this.texto=_adtChequeFalhaTexto;', ctx);
  const rows = Array.from({ length: 32 }, (_, i) => ({ b: 'cheque terceiros', n: String(4051 + i), v: 1000, d: '2026-12-03', venc: '', cli: 'farpex' }));
  rows[8] = { b: 'cheque terceiros', n: '5', v: 6328, d: '2026-12-03', venc: '2026-11-17', cli: '' };
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.falhas(rows, false))), []);
  const falhas = JSON.parse(JSON.stringify(ctx.falhas(rows, true)));
  assert.deepEqual(falhas, [{ i: 8, campos: ['cli'] }]);
  assert.equal(ctx.texto(rows, falhas), 'Cheque nº 5 de R$ 6.328,00: preencha o emitente (cheque de terceiro precisa do emitente). O campo está marcado em vermelho.');
  const varios = [{ b: '', n: '12.3', v: 0, d: '', cli: '' }, { b: 'Itaú', n: '9', v: 10, d: '2026-12-03', cli: '' }];
  const f2 = JSON.parse(JSON.stringify(ctx.falhas(varios, true)));
  assert.deepEqual(f2, [{ i: 0, campos: ['b', 'n', 'v', 'd', 'cli'] }, { i: 1, campos: ['cli'] }]);
  assert.equal(ctx.texto(varios, f2), 'Cheque da linha 1: preencha o banco; o número só pode ter letras e números; preencha o valor; preencha a emissão; preencha o emitente (cheque de terceiro precisa do emitente). Há mais 1 cheque(s) para corrigir. Os campos estão marcados em vermelho.');
  assert.doesNotMatch(core, /Confira a linha '\+\(ruim\+1\)/);
  assert.match(core, /const falhas=_adtChequeFalhas\(rows,terceiro\);/);
  assert.match(core, /primeiro\?\.scrollIntoView\(\{block:'center'\}\);/);
});

test('cheque da empresa num banco de terceiro: a tela pede para trocar o tipo antes de mandar ao servidor', async () => {
  const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
  const { runInNewContext } = await import('node:vm');
  const start = core.indexOf('function _adtBancoDeTerceiro(');
  const end = core.indexOf('function _adtChequeFalhas(', start);
  const ctx = {};
  runInNewContext(core.slice(start, end) + '\nthis.aviso=_adtAvisoBancoDeTerceiro;this.terceiro=_adtBancoDeTerceiro;', ctx);
  assert.deepEqual(['cheque terceiros', 'terceiros', 'Cheque de Terceiro', 'TERCEIRO', 'caixa', 'SICREDI MABOR', ''].map((b) => ctx.terceiro(b)), [true, true, true, true, false, false, false]);
  assert.equal(ctx.aviso([{ b: 'caixa', n: '4029' }, { b: 'SICREDI MABOR', n: '12' }]), '');
  assert.equal(
    ctx.aviso([{ b: 'caixa', n: '4029' }, { b: 'cheque terceiros', n: '850230' }]),
    'O cheque nº 850230 está no banco "cheque terceiros", que é de cheque de terceiro, mas o tipo está como cheque da empresa. Troque o tipo para "Cheque de terceiro" e salve de novo.',
  );
  assert.match(core, /const avisoTerceiro=!terceiro&&formaEl&&!formaEl\.disabled\?_adtAvisoBancoDeTerceiro\(rows\):'';/);
  assert.match(core, /if\(forma==='Cheque'&&_adtAvisoBancoDeTerceiro\(_chqLista\)\)\{showToast\(/);
});

test('cheque com ano digitado errado (0202) é recusado no lançamento, na correção, no controle e nos cheques de fornecedor', async () => {
  srv.reset(baseData());
  await assert.rejects(
    () => create('F1', [{ b: 'Sicredi', n: '850220', v: 4000, d: '2026-11-17', venc: '0202-09-06' }]),
    { status: 422, code: 'INVALID_DATE', message: 'O "bom para" do cheque nº 850220 está com o ano 0202. Confira a data.' },
  );
  await assert.rejects(
    () => mod.createAdvance(identity, { operationId: randomUUID(), fornCod: 'F1', data: '0026-11-11', forma: 'PIX', valor: 10, bancoCod: 'B1', empresa: '', ticket: '', obs: '' }, { db }),
    { status: 422, code: 'INVALID_DATE', message: 'A data está com o ano 0026. Confira a data.' },
  );
  const { advance } = await create('F1', [{ b: 'Sicredi', n: '850220', v: 4000, d: '2026-11-17', venc: '2026-09-06' }]);
  const rows = await rowsOf(await advanceOf('F1', advance.cod));
  rows[0].d = '2206-11-17';
  await assert.rejects(() => editCheques('F1', advance.cod, rows), { code: 'INVALID_DATE', message: 'A emissão do cheque nº 850220 está com o ano 2206. Confira a data.' });
  const { cleanCheque } = await import('../server/modules/banking/domain/cheque-control-rules.js');
  const base = { b: 'Sicredi', n: '9', c: '', v: 10, d: '17/11/2026', venc: '06/09/2026', cd: '', s: 'A' };
  assert.equal(cleanCheque(base).problem, null);
  assert.equal(cleanCheque({ ...base, venc: '06/09/0202' }).problem.message, 'A data 06/09/0202 está com o ano errado. Confira a data.');
  const { cleanPatch, EDIT_FIELDS } = await import('../server/modules/banking/domain/supplier-cheque-rules.js');
  assert.equal(cleanPatch({ bomPara: '2026-09-06' }, EDIT_FIELDS).problem, null);
  assert.equal(cleanPatch({ bomPara: '0202-09-06' }, EDIT_FIELDS).problem.message, 'O bom para está com o ano 0202. Confira a data.');
});

test('tela: data de cheque com ano errado fica marcada em vermelho antes de mandar ao servidor', async () => {
  const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
  const { runInNewContext } = await import('node:vm');
  const start = core.indexOf('function _adtAnoErrado(');
  const end = core.indexOf('async function editarChequesAdiantamento(', start);
  const ctx = {};
  runInNewContext(core.slice(start, end) + '\nthis.falhas=_adtChequeFalhas;this.texto=_adtChequeFalhaTexto;this.ano=_adtAnoErrado;', ctx);
  assert.deepEqual([ctx.ano('0202-09-06'), ctx.ano('2026-09-06'), ctx.ano(''), ctx.ano('2100-01-01')], [true, false, false, true]);
  const rows = [
    { b: 'cheque terceiros', n: '850219', v: 100, d: '2026-11-17', venc: '2026-09-06', cli: 'farpex' },
    { b: 'cheque terceiros', n: '850220', v: 4000, d: '2026-11-17', venc: '0202-09-06', cli: 'farpex' },
  ];
  const falhas = JSON.parse(JSON.stringify(ctx.falhas(rows, true)));
  assert.deepEqual(falhas, [{ i: 1, campos: ['venc'] }]);
  assert.equal(ctx.texto(rows, falhas), 'Cheque nº 850220 de R$ 4.000,00: o "bom para" está com o ano 0202, confira a data. O campo está marcado em vermelho.');
  assert.match(core, /_chqAnoErrado=\[\.\.\.document\.querySelectorAll\('#adt-chq-rows \.adt-chq-row'\)\]/);
});

test('lançamento: trocar o tipo do cheque leva junto o banco das linhas que ainda estão no padrão e o da sequência', async () => {
  const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
  const { runInNewContext } = await import('node:vm');
  const start = core.indexOf('var _ADT_CHQ_BANCOS=[];');
  const end = core.indexOf('function _adtChqRowBankOptions(', start);
  const nomes = ['sicredi manuela', 'itau manuela', 'terceiros', 'cheque terceiros', 'Cheque de Terceiro'];
  const select = (value) => ({ value, style: {}, options: nomes.map((n) => ({ value: n })) });
  const forma = select('PIX');
  const seq = select('sicredi manuela');
  const linhas = [];
  const rows = { get children() { return linhas; }, querySelectorAll: () => linhas };
  const els = { 'adt-forma': forma, 'adt-cheque-box': { style: {} }, 'adt-chq-rows': rows, 'adt-seq-banco': seq };
  const ctx = {
    document: { getElementById: (id) => els[id] || null },
    ERP_BUSINESS_CONFIG: { thirdPartyChequeBank: 'Cheque de Terceiro' },
    _cfgChequeBankNames: () => nomes.slice(),
    _cfgChequeBanks: () => nomes.slice(0, 2).map((name) => ({ name })),
    _adtChqCalc: () => {},
  };
  ctx._adtChqAddRow = () => linhas.push(select(ctx._adtChqDefBanco));
  runInNewContext(core.slice(start, end), ctx);
  forma.value = 'Cheque';
  ctx._adtFormaChange();
  assert.deepEqual([linhas.map((l) => l.value), seq.value], [['sicredi manuela'], 'sicredi manuela']);
  forma.value = 'Cheque de Terceiro';
  ctx._adtFormaChange();
  assert.deepEqual([linhas.map((l) => l.value), seq.value], [['Cheque de Terceiro'], 'Cheque de Terceiro']);
  forma.value = 'Cheque';
  ctx._adtFormaChange();
  assert.deepEqual([linhas.map((l) => l.value), seq.value], [['sicredi manuela'], 'sicredi manuela']);
  linhas[0].value = 'itau manuela';
  linhas.push(select('sicredi manuela'));
  forma.value = 'Cheque de Terceiro';
  ctx._adtFormaChange();
  assert.deepEqual(linhas.map((l) => l.value), ['itau manuela', 'Cheque de Terceiro']);
  assert.equal(linhas.length, 2);
});

test('tela: corrigir cheques tem o botão que põe "Cheque de Terceiro" no banco de todas as linhas que não foram compensadas', () => {
  const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
  const start = core.indexOf('async function editarChequesAdiantamento(');
  const dialog = core.slice(start, core.indexOf('function editAdiantamento(', start));
  assert.match(dialog, /const bancoTerceiro=String\(\(ERP_BUSINESS_CONFIG&&ERP_BUSINESS_CONFIG\.thirdPartyChequeBank\)\|\|''\)\.trim\(\)\|\|'Cheque de Terceiro';/);
  assert.match(dialog, /<div id="ea-chq-terceiro-box" style="display:'\+\(terceiro\?'flex':'none'\)\+'/);
  assert.match(dialog, /id="ea-chq-terceiro">Pôr "'\+esc\(bancoTerceiro\)\+'" no banco de todas as linhas<\/button>/);
  assert.match(dialog, /if\(terceiroBox\) terceiroBox\.style\.display=terceiro\?'flex':'none';/);
  assert.match(dialog, /const livres=campos\.filter\(i=>!i\.disabled\);/);
  assert.match(dialog, /' compensado\(s\) ficaram como estavam\.'/);
  assert.match(dialog, /value="'\+esc\(c\?c\.b:\(terceiro\?bancoTerceiro:''\)\)\+'"/);
});

test('trocar para Cheque de Terceiro com o banco "Cheque de Terceiro" em todas as linhas, com um cheque já compensado mantido', async () => {
  srv.reset(baseData());
  const { advance } = await mod.createAdvance(identity, { operationId: randomUUID(), fornCod: 'F1', data: '2026-11-27', forma: 'Cheque de Terceiro', valor: 300, chequeSituation: 'A', empresa: '', ticket: '', obs: '',
    cheques: [{ b: 'cheque terceiros', n: '63', v: 100, cli: 'farpex' }, { b: 'terceiros', n: '177', v: 100, cli: 'farpex' }, { b: 'terceiros', n: '266', v: 100, cli: 'farpex' }] }, { db });
  const stored = await advanceOf('F1', advance.cod);
  const first = (await chequesOf(stored))[0];
  srv.seed('erp/chequesControle/' + first.id, { ...first, s: 'C', cd: first.d });
  const rows = (await rowsOf(stored)).map((r) => (r.id === first.id ? r : { ...r, b: 'Cheque de Terceiro' }));
  await editCheques('F1', advance.cod, rows);
  const after = await chequesOf(await advanceOf('F1', advance.cod));
  assert.deepEqual(after.map((c) => [c.n, c.b, c.s, c.tipoCheque]), [
    ['63', 'cheque terceiros', 'C', 'Cheque de Terceiro'],
    ['177', 'Cheque de Terceiro', 'A', 'Cheque de Terceiro'],
    ['266', 'Cheque de Terceiro', 'A', 'Cheque de Terceiro'],
  ]);
});
