import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (path) => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const sync = read('public/legacy/firebase-sync.js');
const html = read('public/index.template.html');
const legacy = fs
  .readdirSync(new URL('../public/legacy/', import.meta.url))
  .filter((name) => name.endsWith('.js'))
  .map((name) => read('public/legacy/' + name))
  .join('\n');
const begin = sync.indexOf('const _FB_RENDER_ABA={');
const end = sync.indexOf('\n  let _fbListenerAtivo = false;', begin);
const helper = sync.slice(begin, end);

function refresh(tab, extra = {}) {
  const calls = [];
  const win = { erpCanAccessTab: () => true };
  const names = ['renderFrota', 'renderBancos', 'renderCombustivel', 'renderTanque', 'renderPrecosFornTab', 'renderPrecosCliTab', 'renderContratos', 'despAtualizar', 'renderPontoTab', 'alxRenderItens', 'alxRenderFaltas', 'alxRenderObs', 'alxRenderPorFunc', 'reuRender', 'advRender', 'bagsRender', 'coordFuncRender', 'alxTab', 'coordTab', 'renderFichaCliente', 'fcRenderResumo', 'renderAdtCli', 'renderChequesCli', 'fcSetAba', 'fcSelecionarCliente'];
  for (const name of names) win[name] = (...args) => calls.push([name, ...args]);
  const scope = {
    window: win,
    document: { querySelector: () => ({ id: 'tab-' + tab }), dispatchEvent: () => {} },
    CustomEvent: class {
      constructor(type) {
        this.type = type;
      }
    },
    console: { warn: () => {} },
    ...extra,
  };
  vm.runInNewContext(helper, scope);
  const result = vm.runInNewContext('_fbAtualizarAbaAtivaSilenciosamente()', scope);
  return { result, calls: JSON.parse(JSON.stringify(calls)), map: scope.window.__erpRenderAbaSincronizada };
}

test('cada aba do redesenho automático existe na tela e cada função chamada existe no sistema', () => {
  const { map } = refresh('dashboard');
  const tabs = new Set([...html.matchAll(/id="tab-([a-z0-9_]+)"/g)].map((m) => m[1]));
  for (const [tab, fn] of Object.entries(map)) {
    assert.ok(tabs.has(tab), 'aba inexistente no mapa: ' + tab);
    for (const name of typeof fn === 'function' ? [] : [].concat(fn)) {
      assert.match(legacy, new RegExp('function ' + name + '\\('), 'função inexistente: ' + name);
    }
  }
  const called = [...helper.matchAll(/_fbChamarDesenho\('([A-Za-z_]+)'\)/g)].map((m) => m[1]);
  assert.ok(called.length >= 8);
  for (const name of called) assert.match(legacy, new RegExp('\\nfunction ' + name + '\\('), 'função inexistente: ' + name);
  for (const tab of ['caminhoes', 'contas_banco', 'almoxarifado', 'despesas_grupo', 'precos_fornecedores', 'precos_clientes', 'combustivel_rudnick', 'coordenacao', 'contratos', 'ponto', 'fin_clientes']) {
    assert.ok(Object.hasOwn(map, tab), 'aba sem redesenho: ' + tab);
  }
  assert.ok(!Object.hasOwn(map, 'frota'));
  assert.ok(!Object.hasOwn(map, 'bancos'));
});

test('Caminhões e Combustível redesenham quando outro computador grava', () => {
  assert.deepEqual(refresh('caminhoes').calls, [['renderFrota']]);
  assert.deepEqual(refresh('combustivel_rudnick').calls, [['renderCombustivel'], ['renderTanque']]);
  assert.deepEqual(refresh('despesas_grupo').calls, [['despAtualizar']]);
  assert.deepEqual(refresh('precos_fornecedores').calls, [['renderPrecosFornTab']]);
});

test('Ficha do cliente aberta mostra o que outro computador lançou, na subaba que está aberta', () => {
  assert.deepEqual(refresh('fin_clientes').calls, [['renderFichaCliente']]);
  assert.deepEqual(refresh('fin_clientes', { _fcAba: 'extrato' }).calls, [['renderFichaCliente']]);
  assert.deepEqual(refresh('fin_clientes', { _fcAba: 'resumo' }).calls, [['renderFichaCliente'], ['fcRenderResumo']]);
  assert.deepEqual(refresh('fin_clientes', { _fcAba: 'antigo' }).calls, [['renderFichaCliente'], ['renderAdtCli'], ['renderChequesCli']]);
  for (const sub of ['extrato', 'resumo', 'antigo']) {
    assert.ok(!refresh('fin_clientes', { _fcAba: sub }).calls.some((c) => c[0] === 'fcSetAba'));
  }
});

test('Almoxarifado e Coordenação redesenham só as listas da subaba aberta, sem trocar de subaba nem refazer formulários', () => {
  assert.deepEqual(refresh('almoxarifado', { _alxSubTabAtiva: 'mov' }).calls, [['alxRenderItens']]);
  assert.deepEqual(refresh('almoxarifado').calls, [['alxRenderItens']]);
  assert.deepEqual(refresh('almoxarifado', { _alxSubTabAtiva: 'faltas' }).calls, [['alxRenderItens'], ['alxRenderFaltas']]);
  assert.deepEqual(refresh('almoxarifado', { _alxSubTabAtiva: 'func' }).calls, [['alxRenderItens'], ['alxRenderPorFunc']]);
  assert.deepEqual(refresh('coordenacao').calls, [['reuRender']]);
  assert.deepEqual(refresh('coordenacao', { _coordTabAtiva: 'advertencias' }).calls, [['advRender']]);
  assert.deepEqual(refresh('coordenacao', { _coordTabAtiva: 'funcpanel' }).calls, [['coordFuncRender']]);
  for (const out of [refresh('almoxarifado', { _alxSubTabAtiva: 'func' }), refresh('coordenacao', { _coordTabAtiva: 'reunioes' })]) {
    assert.ok(!out.calls.some((c) => c[0] === 'alxTab' || c[0] === 'coordTab'));
  }
});

test('Bags: o redesenho automático mantém o que estava digitado em Devolver pra e Qtd', () => {
  const fields = { 'bags-dev-forn': { value: 'FORNECEDOR X' }, 'bags-dev-qtd': { value: '3' } };
  const calls = [];
  const win = {
    erpCanAccessTab: () => true,
    bagsRender: () => {
      calls.push('bagsRender');
      fields['bags-dev-forn'] = { value: '' };
      fields['bags-dev-qtd'] = { value: '' };
    },
  };
  const scope = {
    window: win,
    _coordTabAtiva: 'bags',
    document: { querySelector: () => ({ id: 'tab-coordenacao' }), getElementById: (id) => fields[id] || null, dispatchEvent: () => {} },
    CustomEvent: class {},
    console: { warn: () => {} },
  };
  vm.runInNewContext(helper, scope);
  assert.equal(vm.runInNewContext('_fbAtualizarAbaAtivaSilenciosamente()', scope), true);
  assert.deepEqual(calls, ['bagsRender']);
  assert.equal(fields['bags-dev-forn'].value, 'FORNECEDOR X');
  assert.equal(fields['bags-dev-qtd'].value, '3');
});

test('Almoxarifado: refazer a lista de funcionários não apaga o Responsável já escolhido na movimentação', () => {
  const core = read('public/legacy/app-core.js');
  const start = core.indexOf('function _alxPopFuncSel(){');
  const body = core.slice(start, core.indexOf('\nfunction ', start + 10));
  assert.match(body, /const respAtual=sel2\?sel2\.value:'';\n  if\(sel2\)\{ sel2\.innerHTML=opcs; if\(respAtual && \[\.\.\.sel2\.options\]\.some\(o=>o\.value===respAtual\)\) sel2\.value=respAtual; \}/);
  assert.ok(body.indexOf('respAtual=sel2') < body.indexOf('sel2.innerHTML'));
});

test('a subaba lembrada é a mesma variável que o Almoxarifado, a Coordenação e a Ficha do cliente usam', () => {
  const core = read('public/legacy/app-core.js');
  assert.match(core, /let _alxSubTabAtiva='itens';\nfunction alxTab\(name\)\{\n  _alxSubTabAtiva=name;/);
  assert.match(core, /let _coordTabAtiva='reunioes';\nfunction coordTab\(name\)\{\n  _coordTabAtiva=name;/);
  assert.match(core, /let _fcAba='extrato';/);
  assert.match(core, /function fcSetAba\(a\)\{\n  _fcAba=a;/);
});
