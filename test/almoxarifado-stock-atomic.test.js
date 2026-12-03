import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const sync = readFileSync(new URL('../public/legacy/firebase-sync.js', import.meta.url), 'utf8');
const phase2 = readFileSync(new URL('../public/modules/phase2/phase2-feedback.js', import.meta.url), 'utf8');
const phase3 = readFileSync(new URL('../public/modules/phase3/phase3-homologation.js', import.meta.url), 'utf8');

const plain = (value) => JSON.parse(JSON.stringify(value));

function load(cloud, items) {
  const start = core.indexOf('function _alxItemDoMov(m){');
  const end = core.indexOf('let _alxMovSalvando=false;', start);
  const calls = { flush: 0, confirmed: [], paths: [] };
  const window = {
    _fbDB: { ref: (path) => ({ path }) },
    __erpSalvarAgora: async () => { calls.flush++; },
    __erpConfirmarNaNuvem: (path, value) => calls.confirmed.push([path, JSON.parse(JSON.stringify(value))]),
    __erpRunTransaction: async (ref, update) => {
      calls.paths.push(ref.path);
      const id = ref.path.split('/')[2];
      const next = update(cloud[id]);
      if (next === undefined) return { committed: false, snapshot: { val: () => cloud[id] } };
      cloud[id] = next;
      return { committed: true, snapshot: { val: () => next } };
    },
  };
  const ctx = { window, ALX_ITENS: items };
  runInNewContext(core.slice(start, end), ctx);
  return { ctx, calls };
}

test('saída usa a quantidade da nuvem, não a da tela desatualizada', async () => {
  const item = { id: 'AI1', nome: 'SPRAY PRETO', qtd: 49, un: 'un' };
  const cloud = { AI1: 45 };
  const { ctx, calls } = load(cloud, [item]);
  assert.deepEqual(plain(await ctx._alxQtdNaNuvem(item, -1)), { antes: 45, depois: 44 });
  assert.equal(cloud.AI1, 44);
  assert.equal(item.qtd, 44);
  assert.deepEqual(calls.paths, ['erp/almoxa/AI1/qtd']);
  assert.equal(calls.flush, 1);
  assert.deepEqual(calls.confirmed.at(-1), ['almoxa/AI1', { id: 'AI1', nome: 'SPRAY PRETO', qtd: 44, un: 'un' }]);
});

test('saída maior que o estoque da nuvem é recusada; excluir entrada pode zerar', async () => {
  const item = { id: 'AI1', nome: 'LUVA', qtd: 10 };
  const cloud = { AI1: 2 };
  const { ctx } = load(cloud, [item]);
  assert.deepEqual(plain(await ctx._alxQtdNaNuvem(item, -3)), { insuficiente: true, antes: 2 });
  assert.equal(cloud.AI1, 2);
  assert.equal(item.qtd, 2);
  assert.deepEqual(plain(await ctx._alxQtdNaNuvem(item, -5, { limitarEmZero: true })), { antes: 2, depois: 0 });
  assert.equal(cloud.AI1, 0);
});

test('item que ainda não está na nuvem cai no cálculo local', async () => {
  const item = { id: 'AI9', nome: 'NOVO', qtd: 3 };
  const { ctx } = load({}, [item]);
  assert.equal(await ctx._alxQtdNaNuvem(item, -1), null);
  assert.equal(item.qtd, 3);
});

test('movimento acha o item pelo código; sem código só aceita nome único', () => {
  const items = [
    { id: 'S36', nome: 'SAPATAO', tam: '36' },
    { id: 'S39', nome: 'SAPATAO', tam: '39' },
    { id: 'L1', nome: 'LUVA' },
  ];
  const { ctx } = load({}, items);
  assert.equal(ctx._alxItemDoMov({ item: 'SAPATAO', itemId: 'S39' }).tam, '39');
  assert.equal(ctx._alxItemDoMov({ item: 'SAPATAO' }), null);
  assert.equal(ctx._alxItemDoMov({ item: 'LUVA' }).id, 'L1');
});

test('todos os caminhos que mexem no estoque do almoxarifado usam a nuvem', () => {
  assert.match(core, /async function alxSalvarMov\(\)\{[\s\S]*?_alxQtdNaNuvem\(item, tipo==='entrada'\?qtd:-qtd\)/);
  assert.match(core, /item:item\.nome, itemId:item\.id\|\|''/);
  assert.match(core, /async function alxExcluirMov\(i\)\{[\s\S]*?_alxItemDoMov\(m\)[\s\S]*?_alxQtdNaNuvem\(it, delta, \{limitarEmZero:true\}\)/);
  assert.match(core, /async function alxSalvarItem\(\)\{[\s\S]*?dataset\.inicial[\s\S]*?ref\('erp\/almoxa\/'\+atual\.id\+'\/qtd'\)\.once\('value'\)/);
  assert.match(phase3, /global\.phase2EpiDeliver=async function\(\)\{[\s\S]*?global\._alxQtdNaNuvem\(item,-qty\)/);
  assert.match(phase2, /global\.phase2EpiSaveRecord=async function\(id\)\{[\s\S]*?global\._alxQtdNaNuvem\(item,-delta\)/);
  assert.match(phase2, /global\.phase2AlxSaveMovement=async function\(idx\)\{[\s\S]*?global\._alxItemDoMov\(m\)[\s\S]*?global\._alxQtdNaNuvem\(item,-delta\)/);
  assert.match(sync, /window\.__erpSalvarAgora=function\(\)\{ return _fbSalvarAgora\(\); \};/);
  assert.match(sync, /window\.__erpConfirmarNaNuvem=function\(caminho,valor\)\{ try\{ _fbEnviadoOk\[caminho\]=/);
});

test('releitura da nuvem no meio da saída não devolve a quantidade velha', async () => {
  const item = { id: 'AI1', nome: 'SPRAY PRETO', qtd: 39, un: 'un' };
  const items = [item];
  const cloud = { AI1: 39 };
  const { ctx, calls } = load(cloud, items);
  const run = ctx.window.__erpRunTransaction;
  ctx.window.__erpRunTransaction = async (ref, update) => {
    items[0] = { id: 'AI1', nome: 'SPRAY PRETO', qtd: 39, un: 'un' };
    return run(ref, update);
  };
  assert.deepEqual(plain(await ctx._alxQtdNaNuvem(item, -2)), { antes: 39, depois: 37 });
  assert.notEqual(items[0], item);
  assert.equal(items[0].qtd, 37, 'o item que está na lista agora fica com a quantidade nova');
  assert.deepEqual(calls.confirmed.at(-1), ['almoxa/AI1', { id: 'AI1', nome: 'SPRAY PRETO', qtd: 37, un: 'un' }]);
  assert.match(core, /if\(idx<0&&atual\.id\) idx=ALX_ITENS\.findIndex\(function\(x\)\{ return x&&x\.id===atual\.id; \}\);/);
});

test('documento de funcionário enviado vai para o cadastro atual, mesmo se a lista foi relida durante o envio', () => {
  assert.match(core, /\.then\(function\(\)\{\n        const atual=FUNCIONARIOS\.find\(function\(x\)\{ return x&&x\.mat===mat; \}\)\|\|f;\n        if\(!Array\.isArray\(atual\.docs\)\) atual\.docs=\[\];\n        atual\.docs\.push\(/);
});
