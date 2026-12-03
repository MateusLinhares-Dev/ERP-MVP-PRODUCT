import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { startFakeRtdb } from './support/fake-rtdb-server.mjs';

const identity = { uid: 'erp:elaine', erpUser: 'elaine', erpAccess: true, canFinance: true, canSales: true, canReceivables: true, canBanking: true };
const NOW = Date.UTC(2026, 11, 1, 15, 0, 0);
const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
let srv, db, app, changeClientCredit, changeSale, changeReceivable;
const read = async (path) => (await db.ref(path).get()).val();
const list = (value) => (Array.isArray(value) ? value : Object.values(value || {}));
const credit = (body) => changeClientCredit(identity, { operationId: randomUUID(), ...body }, { db, now: () => NOW, random: () => 0.42 });
const sale = (order) => changeSale(identity, { operationId: randomUUID(), action: 'save', order }, { db, now: () => NOW });
const receivable = (body) => changeReceivable(identity, { operationId: randomUUID(), ...body }, { db, now: () => NOW });
const chumbo = { date: '2026-11-19', items: [{ material: 'CHUMBO', quantity: '1035', price: '11' }] };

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
  ({ changeClientCredit } = await import('../server/modules/receivables/index.js'));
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
  clientes: { C1: { id: 'C1', cod: 'C024', nome: 'EVANDRO' } },
  adtCli: { EVANDRO: [{ cod: 'ADTC1', data: '19/11/2026', valor: 5945, forma: 'PIX', status: 'Pendente', bancoNome: 'Sicredi' }] },
} }));

test('venda digitada em minúsculo grava com o nome do cadastro e usa o adiantamento dele', async () => {
  const saved = await sale({ ...chumbo, client: 'evandro', credits: ['advance:ADTC1'], installments: [{ dueDate: '2026-11-30', amount: '5440', method: 'Boleto' }] });
  assert.equal(saved.client, 'EVANDRO');
  const stored = await read('erp/vendas/' + saved.sale.id);
  assert.equal(stored.cliente, 'EVANDRO');
  assert.deepEqual(list(await read('erp/contasReceber')).map((row) => row.cli), ['EVANDRO', 'EVANDRO']);
  assert.equal(list(await read('erp/adtCli/EVANDRO'))[0].status, 'Quitado');
  assert.equal(await read('erp/adtCli/evandro'), null);
});

test('cliente sem cadastro continua com o nome digitado', async () => {
  const saved = await sale({ ...chumbo, client: 'Fulano Avulso', installments: [{ dueDate: '2026-11-30', amount: '11385', method: 'Boleto' }] });
  assert.equal((await read('erp/vendas/' + saved.sale.id)).cliente, 'Fulano Avulso');
});

test('adiantamento em permuta: sem banco, vira crédito na venda e não cria entrada no banco', async () => {
  const created = await credit({ action: 'create-advance', cliente: 'evandro', advance: { valor: 18655, data: '2026-11-26', forma: 'permuta', bancoCod: 'B1', vinculo: 'Compra T1570' } });
  assert.deepEqual([created.cliente, created.advance.forma, created.advance.bancoCod, created.advance.bancoNome, created.advance.vinculo], ['EVANDRO', 'Permuta', '', '', 'Compra T1570']);
  const { clientCredits } = await import('../server/modules/sales/domain/sales.ts');
  const offered = clientCredits({ clientAdvances: { EVANDRO: list(await read('erp/adtCli/EVANDRO')) }, clientCheques: {} }, 'evandro');
  assert.equal(offered.find((row) => row.ref === created.advance.cod).detail, '26/11/2026 · Permuta · Compra T1570');
  const saved = await sale({ ...chumbo, client: 'EVANDRO', credits: ['advance:' + created.advance.cod] });
  const stored = await read('erp/vendas/' + saved.sale.id);
  assert.equal(stored.status, 'Pago');
  assert.deepEqual(stored.abatimentos, [{ tipo: 'adiantamento', cod: created.advance.cod, valor: 11385 }]);
  const receivable = list(await read('erp/contasReceber'))[0];
  assert.deepEqual([receivable.forma, receivable.banco, receivable.valor, receivable.status], ['Adiantamento', '', 11385, 'Recebido']);
  assert.equal(await read('erp/lancBanco'), null);
  const permuta = list(await read('erp/adtCli/EVANDRO')).find((row) => row.cod === created.advance.cod);
  assert.deepEqual([permuta.status, permuta.valor, permuta.valorOriginal, permuta.vinculo], ['Pendente', 7270, 18655, 'Compra T1570']);
});

test('fichas contam o adiantamento pelo valor entregue, mesmo depois de usado em parte', () => {
  const start = core.indexOf('function _fcNomeKey(');
  const code = core.slice(start, core.indexOf('function fcSetAba(', start));
  const ctx = {
    esc: (v) => String(v), CLIENTES: [{ nome: 'EVANDRO' }], CONTAS_RECEBER: [{ cli: 'EVANDRO', status: 'Recebido', forma: 'Adiantamento', valor: 11385 }],
    VENDAS_DB: [{ cliente: 'EVANDRO', data: '27/11/2026', total: 11385, itens: [] }],
    ADT_CLI: { EVANDRO: [{ cod: 'ADTC9', data: '26/11/2026', valor: 7270, valorOriginal: 18655, forma: 'Permuta', status: 'Pendente' }] },
    CHEQUES_CLI: {}, CHQ_CTRL: {}, FC_LANC: {}, FC_SALDO_INI: {},
  };
  runInNewContext(code + ';this.t=_fcTotais("EVANDRO");', ctx);
  assert.deepEqual([ctx.t.deb, ctx.t.cred, ctx.t.saldo], [11385, 18655, -7270]);
  const { ctx: legacy, document } = ledger({ CLIENTES: ctx.CLIENTES, VENDAS_DB: ctx.VENDAS_DB, CONTAS_RECEBER: ctx.CONTAS_RECEBER, ADT_CLI: ctx.ADT_CLI });
  legacy.fcBuscaChange('EVANDRO');
  assert.match(document.nodes.get('fc-kpis').innerHTML, /R\$ 7\.270,00<\/div><div[^>]*>você deve a ela/);
});

function stubDocument() {
  const nodes = new Map();
  return {
    nodes,
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, { id, value: '', textContent: '', innerHTML: '', placeholder: '', style: {} });
      return nodes.get(id);
    },
  };
}

function ledger(data) {
  const start = core.indexOf('      var _fcCliAtual = null;');
  const end = core.indexOf('      function fcQuitarSaldo(', start);
  const nameKey = core.slice(core.indexOf('function _fcNomeKey('), core.indexOf('function _fcClientesAtivos('));
  const esc = core.slice(core.indexOf('function esc(s){'), core.indexOf('\n', core.indexOf('function esc(s){')));
  const calls = [];
  const document = stubDocument();
  const ctx = {
    document, CLIENTES: [], VENDAS_DB: [], CONTAS_RECEBER: [], ADT_CLI: {}, CHEQUES_CLI: {}, FC_LANC: {}, FC_SALDO_INI: {},
    ...data,
    showToast: () => {}, confirm: () => true,
    excluirAdtCli: async (...args) => { calls.push(['adt', ...args]); },
    excluirChequeCli: async (...args) => { calls.push(['cheque', ...args]); },
    editarChequeCli: (...args) => { calls.push(['editar', ...args]); },
    _cliCreditoApi: async (body) => { calls.push(['api', JSON.parse(JSON.stringify(body))]); return {}; },
  };
  ctx.window = ctx;
  runInNewContext(nameKey + esc + '\n' + core.slice(start, end), ctx);
  return { ctx, calls, document };
}

const button = (html, title) => {
  const tag = new RegExp('<span[^>]*title="' + title + '"[^>]*>').exec(html)?.[0];
  assert.ok(tag, title);
  const attrs = {};
  for (const [, name, value] of tag.matchAll(/(data-[a-z]+)="([^"]*)"/g)) attrs[name] = value.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  return { getAttribute: (name) => attrs[name] ?? null };
};

test('ficha da tela Clientes junta venda em minúsculo com adiantamentos do cadastro e exclui no nome certo', async () => {
  const { ctx, calls, document } = ledger({
    CLIENTES: [{ nome: 'EVANDRO' }],
    VENDAS_DB: [{ cliente: 'evandro', data: '19/11/2026', nf: 'V0015', total: 11385, itens: [{ mat: 'CHUMBO', qt: 1035 }] }],
    ADT_CLI: { EVANDRO: [
      { cod: 'ADTC1', data: '19/11/2026', valor: 5945, forma: 'PIX', status: 'Pendente' },
      { cod: 'ADTC2', data: '19/11/2026', valor: 11385, forma: 'PIX', status: 'Pendente' },
    ] },
    CHEQUES_CLI: { Evandro: [{ num: '77', banco: 'Itaú', valor: 100, status: 'Pendente', data: '20/11/2026' }] },
    FC_LANC: { evandro: [{ id: 'L1', tipo: 'deposito', credito: 50, debito: 0, data: '21/11/2026', hist: 'DEP.' }] },
  });
  ctx.fcBuscaChange('EVANDRO');
  assert.equal(document.nodes.get('fc-titulo').textContent, 'EVANDRO');
  const kpis = document.nodes.get('fc-kpis').innerHTML;
  assert.match(kpis, /Total Recebido \(R\$\)<\/div><div[^>]*>R\$ 17\.480,00/);
  assert.match(kpis, /R\$ 6\.095,00<\/div><div[^>]*>você deve a ela/);
  const rows = document.nodes.get('fc-tbody').innerHTML;
  ctx._fcExcluirAdtFicha(button(rows, 'Excluir adiantamento'));
  ctx._fcExcluirChequeFicha(button(rows, 'Excluir cheque'));
  await ctx.fcExcluirLanc('L1', button(rows, 'Excluir').getAttribute('data-cli'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  const sorted = (rows) => rows.map((row) => JSON.stringify(row)).sort();
  assert.deepEqual(sorted(calls.slice(0, 3)), sorted([
    ['adt', 'EVANDRO', 'ADTC1'],
    ['cheque', 'Evandro', '77', 'Itaú', 0],
    ['api', { action: 'delete-entry', cliente: 'evandro', id: 'L1' }],
  ]));
});

test('ficha da tela Clientes mostra permuta sem "DEP." e com a compra', () => {
  const { ctx, document } = ledger({
    CLIENTES: [{ nome: "D'AVILA METAIS" }],
    ADT_CLI: { "D'AVILA METAIS": [{ cod: 'ADTC9', data: '26/11/2026', valor: 18655, forma: 'Permuta', vinculo: 'Compra T1570', status: 'Pendente' }] },
  });
  ctx.fcBuscaChange("d'avila");
  const rows = document.nodes.get('fc-tbody').innerHTML;
  assert.match(rows, />Permuta<\/span>/);
  assert.match(rows, /PERMUTA - Compra T1570/);
  assert.equal(button(rows, 'Excluir adiantamento').getAttribute('data-cli'), "D'AVILA METAIS");
});

test('ficha de Vendas não repete o mesmo cliente escrito de outro jeito', () => {
  const code = core.slice(core.indexOf('function _fcNomeKey('), core.indexOf('function _fcMovimentos('));
  const ctx = {
    CLIENTES: [{ nome: 'EVANDRO' }, { nome: 'TUPY' }],
    VENDAS_DB: [{ cliente: 'evandro' }, { cliente: 'Avulso' }, { cliente: 'AVULSO ' }],
    ADT_CLI: { Evandro: [] }, CHEQUES_CLI: {}, CONTAS_RECEBER: [], CHQ_CTRL: {},
  };
  runInNewContext(code + ';this.lista=_fcListaClientes();', ctx);
  assert.deepEqual([...ctx.lista], ['EVANDRO', 'TUPY', 'Avulso']);
});

test('formulário de adiantamento de cliente: permuta esconde o banco e não manda banco', async () => {
  const start = core.indexOf('function _adtCliFormaMudou(){');
  const code = core.slice(start, core.indexOf('function renderAdtCli(', start));
  const document = stubDocument();
  const calls = [];
  const ctx = { document, showToast: () => {}, cm: () => {}, _cliCreditoApi: async (body) => { calls.push(body); return {}; } };
  runInNewContext(code, ctx);
  Object.assign(document.getElementById('adtcli-cli'), { value: 'EVANDRO' });
  Object.assign(document.getElementById('adtcli-valor'), { value: '18655' });
  Object.assign(document.getElementById('adtcli-data'), { value: '2026-11-26' });
  Object.assign(document.getElementById('adtcli-banco'), { value: 'B1' });
  Object.assign(document.getElementById('adtcli-forma'), { value: 'Permuta' });
  Object.assign(document.getElementById('adtcli-vinculo'), { value: 'Compra T1570' });
  ctx._adtCliFormaMudou();
  assert.equal(document.nodes.get('adtcli-banco-fg').style.display, 'none');
  assert.equal(document.nodes.get('adtcli-permuta-dica').style.display, '');
  assert.equal(document.nodes.get('adtcli-banco').value, '');
  document.getElementById('adtcli-banco').value = 'B1';
  await ctx.salvarAdiantamentoCli();
  assert.deepEqual([calls[0].advance.forma, calls[0].advance.bancoCod, calls[0].advance.vinculo], ['Permuta', '', 'Compra T1570']);
  assert.match(core, /<option value="Permuta">Permuta \(material que o cliente entregou\)<\/option>/);
});

test('limpeza de clientes inativos só mexe nas listas de cliente, não na forma, no banco nem no tipo do cheque', () => {
  const commercial = readFileSync(new URL('../public/modules/phase1/phase1-commercial.js', import.meta.url), 'utf8');
  const selector = /document\.querySelectorAll\('([^']+)'\)\.forEach\(el=>\{Array\.from\(el\.options/.exec(commercial)[1];
  const matches = (id, tag = 'select') => selector.split(',').some((part) => {
    const m = /^(\w+)\[id([*$])="([^"]+)"\]$/.exec(part.trim());
    return m && m[1] === tag && (m[2] === '*' ? id.includes(m[3]) : id.endsWith(m[3]));
  });
  for (const id of ['adtcli-cli', 'cheqcli-cli', 'pc-cli-sel']) assert.ok(matches(id), id);
  for (const id of ['adtcli-forma', 'adtcli-banco', 'cheqcli-tipo']) assert.ok(!matches(id), id);
  const ids = [...core.matchAll(/<select id="([^"]+)"/g)].map((m) => m[1]).concat([...readFileSync(new URL('../public/index.template.html', import.meta.url), 'utf8').matchAll(/<select id="([^"]+)"/g)].map((m) => m[1]));
  assert.deepEqual(ids.filter((id) => matches(id)).sort(), ['adtcli-cli', 'cheqcli-cli', 'pc-cli-sel']);
});

test('cheque que pagou conta a receber não aparece nem é aceito como abatimento de venda', async () => {
  await receivable({ action: 'create', receivable: { cli: 'EVANDRO', valor: 500, venc: '2026-11-30' }, received: { date: '2026-12-01', cheques: [{ num: '901', valor: 500, banco: 'Itaú', bomPara: '2026-12-20' }] } });
  const { clientCredits } = await import('../server/modules/sales/domain/sales.ts');
  const cheques = list(await read('erp/chequesCli/EVANDRO'));
  assert.deepEqual(cheques.map((c) => [c.num, c.tipo, c.status]), [['901', 'Recebimento', 'Pendente']]);
  assert.deepEqual(clientCredits({ clientAdvances: {}, clientCheques: { EVANDRO: cheques } }, 'EVANDRO').map((c) => c.ref), []);
  await assert.rejects(sale({ ...chumbo, client: 'EVANDRO', credits: ['cheque:901'], installments: [{ dueDate: '2026-12-30', amount: '10885', method: 'Boleto' }] }), { code: 'SALE_INVALID' });
  assert.equal(list(await read('erp/chequesCli/EVANDRO'))[0].status, 'Pendente');
});

test('conta a receber digitada em minúsculo grava no nome do cadastro; estorno acha cheques gravados no nome antigo', async () => {
  const created = await receivable({ action: 'create', receivable: { cli: 'evandro', valor: 50, venc: '2026-11-30' } });
  assert.equal(created.receivable.cli, 'EVANDRO');
  srv.seed('erp/contasReceber/CRV', { id: 'CRV', cli: 'evandro', valor: 70, status: 'Recebido', forma: 'Cheque', chequesRecebimento: ['77'], venc: '10/11/2026' });
  srv.seed('erp/chequesCli/evandro', [{ num: '77', banco: 'Itaú', valor: 70, tipo: 'Recebimento', status: 'Pendente', contaReceberId: 'CRV' }]);
  await receivable({ action: 'reopen', id: 'CRV' });
  assert.deepEqual(list(await read('erp/chequesCli/evandro')), []);
  assert.equal((await read('erp/contasReceber/CRV')).status, 'Pendente');
  srv.seed('erp/contasReceber/CRW', { id: 'CRW', cli: 'evandro', valor: 30, status: 'Pendente', venc: '10/11/2026' });
  await receivable({ action: 'receive', id: 'CRW', date: '2026-12-01', cheques: [{ num: '78', valor: 30, banco: 'Caixa' }] });
  assert.deepEqual(list(await read('erp/chequesCli/EVANDRO')).map((c) => c.num), ['78']);
  await receivable({ action: 'reopen', id: 'CRW' });
  assert.deepEqual(list(await read('erp/chequesCli/EVANDRO')), []);
});

test('conta recebida em cheque não troca de cliente sem estornar', async () => {
  srv.seed('erp/clientes/C2', { id: 'C2', nome: 'TUPY' });
  srv.seed('erp/contasReceber/CRX', { id: 'CRX', cli: 'EVANDRO', valor: 70, status: 'Recebido', forma: 'Cheque', chequesRecebimento: ['77'], venc: '10/11/2026' });
  await assert.rejects(receivable({ action: 'update', id: 'CRX', receivable: { cli: 'TUPY' } }), (error) => error.code === 'RECEIVABLE_RECEIVED' && /Estorne a baixa/.test(error.message));
  const same = await receivable({ action: 'update', id: 'CRX', receivable: { cli: 'evandro', obs: 'ok' } });
  assert.equal(same.receivable.cli, 'EVANDRO');
});

test('conta de venda aceita o mesmo cliente escrito de outro jeito sem trocar o nome; outro cliente continua recusado', async () => {
  srv.seed('erp/clientes/C2', { id: 'C2', nome: 'TUPY' });
  srv.seed('erp/contasReceber/CRS', { id: 'CRS', cli: 'evandro', valor: 11385, status: 'Pendente', venc: '30/11/2026', vendaId: 'VD-1' });
  const kept = await receivable({ action: 'update', id: 'CRS', receivable: { cli: 'EVANDRO', venc: '2026-12-10' } });
  assert.equal(kept.receivable.cli, 'evandro');
  assert.equal((await read('erp/contasReceber/CRS')).cli, 'evandro');
  await assert.rejects(receivable({ action: 'update', id: 'CRS', receivable: { cli: 'TUPY' } }), { code: 'RECEIVABLE_FROM_SALE' });
});

test('conta recebida em cheque gravada em minúsculo: regravar com o nome do cadastro não perde os cheques no estorno', async () => {
  srv.seed('erp/contasReceber/CRZ', { id: 'CRZ', cli: 'evandro', valor: 70, status: 'Recebido', forma: 'Cheque', chequesRecebimento: ['77'], venc: '10/11/2026' });
  srv.seed('erp/chequesCli/evandro', [{ num: '77', banco: 'Itaú', valor: 70, tipo: 'Recebimento', status: 'Pendente', contaReceberId: 'CRZ' }]);
  const saved = await receivable({ action: 'update', id: 'CRZ', receivable: { cli: 'EVANDRO', obs: 'nota' } });
  assert.equal(saved.receivable.cli, 'evandro');
  await receivable({ action: 'reopen', id: 'CRZ' });
  assert.deepEqual(list(await read('erp/chequesCli/evandro')), []);
});

test('número de venda repetido é recusado; editar sem mudar o número continua valendo; número automático pula o que foi digitado', async () => {
  const first = await sale({ ...chumbo, client: 'EVANDRO', number: 'venda nf 7269', installments: [{ dueDate: '2026-11-30', amount: '11385', method: 'Boleto' }] });
  await assert.rejects(
    sale({ ...chumbo, client: 'EVANDRO', number: 'VENDA NF  7269', installments: [{ dueDate: '2026-11-30', amount: '11385', method: 'Boleto' }] }),
    (error) => error.code === 'SALE_NUMBER_TAKEN' && /venda nf 7269/.test(error.message),
  );
  const again = await read('erp/vendas/' + first.sale.id);
  await changeSale(identity, { operationId: randomUUID(), action: 'save', expectedUpdate: again.atualizadoEm, order: { ...chumbo, saleId: first.sale.id, client: 'EVANDRO', number: 'venda nf 7269', installments: [{ dueDate: '2026-12-10', amount: '11385', method: 'Boleto' }] } }, { db, now: () => NOW + 1 });
  await sale({ ...chumbo, client: 'EVANDRO', number: 'V0001', installments: [{ dueDate: '2026-11-30', amount: '11385', method: 'Boleto' }] });
  const auto = await sale({ ...chumbo, client: 'EVANDRO', installments: [{ dueDate: '2026-11-30', amount: '11385', method: 'Boleto' }] });
  assert.equal(auto.sale.nf, 'V0002', 'a sequência pula o V0001 digitado à mão');
});
