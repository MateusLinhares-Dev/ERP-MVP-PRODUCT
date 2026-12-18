import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const sync = readFileSync(new URL('../public/legacy/firebase-sync.js', import.meta.url), 'utf8');
const order = readFileSync(new URL('../public/modules/purchase-order/purchase-order.js', import.meta.url), 'utf8');
const controller = readFileSync(new URL('../web/modules/purchase-order/application/order-controller.ts', import.meta.url), 'utf8');
const html = readFileSync(new URL('../public/index.template.html', import.meta.url), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));

function legacyPrices(extra = {}) {
  const start = core.indexOf('function _precoDataOrd(valor){');
  const end = core.indexOf('window.erpSupplierPriceUpdate=_precoFornAtualizarPelaCompra;', start);
  const calls = { warned: 0, confirmed: [], toasts: [] };
  const ctx = {
    PRECOS_FORN_DATA: {},
    localStorage: { setItem() {} },
    console: { warn() {} },
    firebase: { auth: () => ({ currentUser: { uid: 'u' } }) },
    _hojeFormatado: () => '18/12/2026',
    _avisarOutrosComputadores: () => { calls.warned += 1; },
    showToast: (message) => calls.toasts.push(message),
    renderPrecosFornTab: () => {},
    ...extra,
  };
  ctx.window = { _fbDB: { ref: (path) => ({ path }) }, __erpConfirmarNaNuvem: (path, value) => calls.confirmed.push([path, value]) };
  runInNewContext(core.slice(start, end) + ';this.api={_precoFornComManual,_precoFornComCompra,_precoFornComRenomeado,_precoFornTransacao,_precoFornSalvarManual,_precoFornAtualizarPelaCompra};', ctx);
  return { ctx, calls, api: ctx.api };
}

test('regra de preço: compra mais nova ou do mesmo dia atualiza; compra de data antiga não troca preço mais novo', () => {
  const { api } = legacyPrices();
  const atual = { 'COBRE MEL': 68, METAL: 40, _datas: { 'COBRE MEL': '17/11/2026', METAL: '10/12/2026' } };
  const depois = api._precoFornComCompra(atual, [{ mat: 'cobre mel ', preco: 62 }, { mat: 'METAL', preco: 38 }, { mat: 'FIO', preco: 0 }], '2026-12-02');
  assert.deepEqual(plain(depois), { 'COBRE MEL': 62, METAL: 40, _datas: { 'COBRE MEL': '02/12/2026', METAL: '10/12/2026' } });
  assert.equal(atual['COBRE MEL'], 68, 'não mexe no objeto recebido');
  const mesmoDia = api._precoFornComCompra(depois, [{ mat: 'METAL', preco: 39 }], '10/12/2026');
  assert.equal(mesmoDia.METAL, 39);
  assert.equal(api._precoFornComCompra(depois, [{ mat: 'COBRE MEL', preco: 62 }], '2026-12-02'), null, 'nada mudou');
  assert.equal(api._precoFornComCompra(depois, [{ mat: 'A/B', preco: 5 }, { mat: '_datas', preco: 3 }], '2026-12-20'), null, 'nome que o Firebase não aceita fica fora');
  const semData = api._precoFornComCompra({ LATAO: 20 }, [{ mat: 'LATAO', preco: 21 }], '2026-12-01');
  assert.deepEqual(plain(semData), { LATAO: 21, _datas: { LATAO: '01/12/2026' } });
});

test('preço digitado na aba: grava com a data de hoje; apagar tira preço e data; mesmo valor do dia não grava', () => {
  const { api } = legacyPrices();
  const um = api._precoFornComManual({}, 'COBRE MEL', 62.5, '18/12/2026');
  assert.deepEqual(plain(um), { 'COBRE MEL': 62.5, _datas: { 'COBRE MEL': '18/12/2026' } });
  assert.equal(api._precoFornComManual(um, 'COBRE MEL', 62.5, '18/12/2026'), null);
  assert.deepEqual(plain(api._precoFornComManual(um, 'COBRE MEL', null, '18/12/2026')), {});
  assert.equal(api._precoFornComManual({}, 'COBRE MEL', 0, '18/12/2026'), null);
});

test('trocar o nome do material leva preço e data para o nome novo', () => {
  const { api } = legacyPrices();
  const t = api._precoFornComRenomeado({ MOLE: 10, _datas: { MOLE: '01/12/2026' } }, 'MOLE', 'CHAPARIA');
  assert.deepEqual(plain(t), { CHAPARIA: 10, _datas: { CHAPARIA: '01/12/2026' } });
  const keep = api._precoFornComRenomeado({ MOLE: 10, CHAPARIA: 11 }, 'MOLE', 'CHAPARIA');
  assert.deepEqual(plain(keep), { CHAPARIA: 11 });
  assert.equal(api._precoFornComRenomeado({ FERRO: 1 }, 'MOLE', 'CHAPARIA'), null);
});

test('gravação por transação parte do que está na nuvem: o preço que outro computador acabou de gravar não some', async () => {
  const nuvem = { 'COBRE MEL': 63, METAL: 40, _datas: { 'COBRE MEL': '18/12/2026', METAL: '10/12/2026' } };
  let gravado = null;
  const { ctx, calls, api } = legacyPrices({
    _rtdbTransacao: async (ref, update) => {
      assert.equal(ref.path, 'erp/precosForn/F324');
      const next = update(JSON.parse(JSON.stringify(nuvem)));
      if (next === undefined) return { committed: false, snapshot: { val: () => nuvem } };
      gravado = next;
      return { committed: true, snapshot: { val: () => next } };
    },
  });
  ctx.PRECOS_FORN_DATA.F324 = { 'COBRE MEL': 62, METAL: 40 };
  const r = await api._precoFornSalvarManual('F324', 'METAL', 41);
  assert.equal(r.committed, true);
  assert.equal(gravado['COBRE MEL'], 63, 'o 63 do outro computador continua');
  assert.equal(gravado.METAL, 41);
  assert.equal(ctx.PRECOS_FORN_DATA.F324['COBRE MEL'], 63, 'a tela fica com o que está na nuvem');
  assert.equal(calls.warned, 1, 'avisa os outros computadores');
  assert.equal(calls.confirmed[0][0], 'precosForn/F324');
  const igual = await api._precoFornSalvarManual('F324', 'COBRE MEL', 63);
  assert.equal(igual.committed, false, 'mesmo preço e mesma data: nada a gravar');
  assert.equal(calls.warned, 1);
  await assert.rejects(api._precoFornSalvarManual('F/1', 'METAL', 1), /Fornecedor inválido/);
});

test('falha ao atualizar a tabela depois da compra avisa e não derruba a compra', async () => {
  const { calls, api } = legacyPrices({ _rtdbTransacao: async () => { throw new Error('sem internet'); } });
  const r = await api._precoFornAtualizarPelaCompra('F324', [{ mat: 'METAL', preco: 40 }], '2026-12-18');
  assert.equal(r, null);
  assert.match(calls.toasts[0], /compra foi salva, mas a tabela de preços do fornecedor não foi atualizada: sem internet/);
});

test('a tabela de preços de fornecedor não vai mais no lote do saveDB e a nuvem sempre manda', () => {
  assert.doesNotMatch(sync, /precosForn: PRECOS_FORN_DATA/);
  assert.doesNotMatch(sync, /\['precosForn',PRECOS_FORN_DATA/);
  assert.equal((sync.match(/if\(d\.precosForn\) _fbPrecosFornDaNuvem\(d\.precosForn\);/g) || []).length, 2, 'carga completa e sincronização com outro computador');
  const start = sync.indexOf('function _fbPrecosFornDaNuvem(remoto){');
  const end = sync.indexOf('function _fbRegistrarBaseConfirmada(d){', start);
  const ctx = { PRECOS_FORN_DATA: { F1: { A: 1 }, F2: { B: 2 }, F3: {} }, localStorage: { setItem() {} } };
  runInNewContext(sync.slice(start, end) + ';_fbPrecosFornDaNuvem({F1:{A:5},F3:{C:3}});', ctx);
  assert.deepEqual(plain(ctx.PRECOS_FORN_DATA), { F1: { A: 5 }, F2: {}, F3: { C: 3 } });
});

test('compra lançada e compra editada atualizam a tabela pela mesma transação', () => {
  assert.match(controller, /bridge\.registerMaterials\(confirmed\);\n\s+bridge\.syncPrices\(state\.supplierCode, validItems\(state\.items\), state\.purchaseDate\);/);
  assert.match(controller, /bridge\.syncPrices\(prepared\.supplierCode, prepared\.items, prepared\.purchaseDate\);/);
  const start = order.indexOf('function syncPrices(code,items,purchaseDate){');
  const end = order.indexOf('function applyCreatedPurchase(', start);
  const seen = [];
  const ctx = { global: { erpSupplierPriceUpdate: (...args) => { seen.push(args); return Promise.resolve('ok'); } }, Promise };
  runInNewContext(order.slice(start, end) + ';this.syncPrices=syncPrices;', ctx);
  ctx.syncPrices('F1', [{ mat: ' cobre mel', preco: '62' }, { mat: 'FERRO', preco: 0 }, null], '2026-12-18');
  assert.deepEqual(plain(seen), [['F1', [{ mat: 'COBRE MEL', preco: 62 }], '2026-12-18']]);
  assert.doesNotMatch(order, /PRECOS_FORN_DATA\[code\]\[/);
  assert.doesNotMatch(core, /PRECOS_FORN_DATA\[fornCod\]\[it\.mat\]=it\.preco/);
});

test('aba Preços Forn. é React; antigos seletor, botões e caixa da imagem saíram', () => {
  const tab = html.slice(html.indexOf('id="tab-precos_fornecedores"'), html.indexOf('id="tab-precos_clientes"'));
  assert.match(tab, /<div id="precos-forn-app" class="phase1-no-arrow-nav"><\/div>/);
  assert.doesNotMatch(tab, /pf-forn-sel|pf-share-btns|pf-img-box|onclick=/);
  assert.match(core, /function renderPrecosFornTab\(\)\{ const v=window\.erpSupplierPricesView; if\(v&&typeof v\.render==='function'\) v\.render\(\); \}/);
  assert.doesNotMatch(core, /function compartilharPrecosFornWpp|function imprimirPrecosForn|function salvarPrecoFornInline/);
});

test('domínio da tela: leitura do preço como na tela antiga, ordem, mensagem e impressão sem HTML do cadastro', async () => {
  const d = await import('../web/modules/supplier-prices/domain/supplier-prices.ts');
  assert.equal(d.parsePrice('9,50'), 9.5);
  assert.equal(d.parsePrice('12.2'), 12.2);
  assert.equal(d.parsePrice('1.234,5'), 1234.5);
  assert.equal(d.parsePrice('R$ 62,00'), 62);
  assert.equal(d.parsePrice(''), null);
  assert.equal(d.parsePrice('abc'), null);
  assert.equal(d.priceText(9.5), '9,50');
  assert.equal(d.priceText(null), '');
  const table = { 'COBRE MISTO': 66, 'INOX 304': 5.4, 'ÁLCOOL': 1, ZERADO: 0, _datas: { 'COBRE MISTO': '01/12/2026', ZERADO: '01/12/2026' } };
  assert.deepEqual(d.pricedItems(table).map((x) => x.material), ['ÁLCOOL', 'COBRE MISTO', 'INOX 304']);
  assert.deepEqual(plain(d.tableRows(['ZERADO', 'COBRE MISTO'], table)), [
    { material: 'ZERADO', price: null, date: '' },
    { material: 'COBRE MISTO', price: 66, date: '01/12/2026' },
  ]);
  assert.deepEqual(d.supplierOptions([{ cod: 'F2', nome: 'beta' }, { cod: 'F1', nome: 'Álvaro' }, { cod: 'F2', nome: 'dup' }, { cod: '', nome: 'x' }]), [
    { code: 'F1', name: 'Álvaro' },
    { code: 'F2', name: 'beta' },
  ]);
  assert.equal(d.matchesSearch('ALUMÍNIO DURO', 'aluminio d'), true);
  assert.equal(
    d.priceMessage('JOAO', [{ material: 'COBRE', price: 62 }], '18/12/2026'),
    '🏷️ *TABELA DE PREÇOS DE COMPRA*\n━━━━━━━━━━━━━━━━━━━━━━━━━\n👤 *Fornecedor:* JOAO\n📅 *Emitida em:* 18/12/2026\n━━━━━━━━━━━━━━━━━━━━━━━━━\n▸ COBRE: *R$ 62,00/kg*\n━━━━━━━━━━━━━━━━━━━━━━━━━\n_Preços sujeitos a alteração sem aviso prévio._',
  );
  const printed = d.printHtml('A<b>', [{ material: 'X<i>', price: 1 }], '18/12/2026');
  assert.doesNotMatch(printed, /A<b>|X<i>/);
  assert.match(printed, /A&lt;b&gt;/);
  assert.match(d.imageHtml('JOAO', [{ material: 'COBRE', price: 62 }], '18/12/2026'), /<col style="width:66%"><col style="width:34%">/);
  assert.equal(d.imageFileName('JOÃO & FILHO'), 'precos-jo-o---filho.png');
  assert.equal(d.whatsappNumber('(47) 99999-0000'), '47999990000');
});
