import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as ReactModule from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { searchStock, stockKpis, stockRow, stockRows } from '../web/modules/stock/domain/stock.ts';
import { StockList } from '../web/modules/stock/ui/StockList.tsx';

globalThis.React ??= ReactModule;
const core = fs.readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const template = fs.readFileSync(new URL('../public/index.template.html', import.meta.url), 'utf8');
const port = { edit() {}, remove() {}, retry() {} };
const render = (props) =>
  renderToStaticMarkup(createElement(StockList, { state: 'ready', error: '', rows: [], canDelete: false, port, ...props }));

const rows = stockRows([
  { mat: 'COBRE MEL', inicial: 646, entradas: 81023.9, saidas: 74923, precoVenda: 0 },
  { mat: 'BRONZE', inicial: 0, entradas: 10, saidas: 12, precoVenda: 30 },
  { mat: 'LATÃO', inicial: 0, entradas: 5, saidas: 4.96, precoVenda: 20 },
  { mat: '  ', inicial: 5 },
  null,
]);

test('saldo = inicial + entradas − saídas; menos de 50 g vira zero; valor usa o preço de venda', () => {
  assert.deepEqual(
    rows.map((row) => [row.material, Number(row.balance.toFixed(1)), row.value, row.status]),
    [
      ['COBRE MEL', 6746.9, 0, 'ok'],
      ['BRONZE', -2, -60, 'negative'],
      ['LATÃO', 0, 0, 'zero'],
    ],
  );
  assert.equal(stockRow({ mat: ' ACM ' })?.material, ' ACM ', 'o nome segue igual para Editar achar o material');
  assert.equal(stockRow({ mat: 'X', inicial: 'abc', entradas: null })?.balance, 0);
});

test('totais do topo somam saldo, entradas e valor de todos os materiais', () => {
  const kpis = stockKpis(rows);
  assert.equal(kpis.materials, 3);
  assert.equal(kpis.balance.toFixed(1), '6744.9');
  assert.equal(kpis.entries.toFixed(1), '81038.9');
  assert.equal(kpis.value, -60);
});

test('busca sem acento acha material, situação e valores', () => {
  const names = (query) => searchStock(rows, query).map((row) => row.material);
  assert.deepEqual(names('latao'), ['LATÃO']);
  assert.deepEqual(names('negativo'), ['BRONZE']);
  assert.deepEqual(names('zerado'), ['LATÃO']);
  assert.deepEqual(names('R$ 30,00'), ['BRONZE']);
  assert.deepEqual(names('  '), ['COBRE MEL', 'BRONZE', 'LATÃO']);
  assert.deepEqual(names('xyz'), []);
});

test('tabela React mantém colunas, selos, contagem e o lixo só para quem pode excluir', () => {
  const html = render({ rows, canDelete: true });
  assert.match(html, /<input type="search" id="erp-search-tb-estoque" class="erp-data-search" placeholder="Buscar material ou situação"/);
  assert.match(html, /3 de 3 registros/);
  assert.match(html, /<tbody id="tb-estoque">/);
  assert.match(html, /<td style="text-align:right;font-weight:800">6746.9 kg<\/td>/);
  assert.match(html, /<span class="b b-pend">NEGATIVO<\/span>/);
  assert.match(html, /<span class="b b-zerado">ZERADO<\/span>/);
  assert.match(html, /<td style="text-align:right">R\$ -60,00<\/td>/);
  assert.equal((html.match(/title="Excluir material do cadastro"/g) || []).length, 3);
  assert.equal((render({ rows, canDelete: false }).match(/title="Excluir material do cadastro"/g) || []).length, 0);
  assert.match(render({ rows: stockRows([{ mat: '<b>X</b>' }]) }), /<b>&lt;b&gt;X&lt;\/b&gt;<\/b>/);
});

test('carregando e erro mostram o aviso na tabela; erro tem "Tentar de novo"', () => {
  const loading = render({ state: 'loading' });
  assert.match(loading, /Carregando as compras e vendas para calcular o estoque…/);
  assert.match(loading, /<span class="erp-data-count" aria-live="polite"><\/span>/);
  const error = render({ state: 'error', error: 'sem internet' });
  assert.match(error, /Não foi possível carregar as compras e vendas para calcular o estoque: sem internet/);
  assert.match(error, />Tentar de novo<\/button>/);
});

test('o legado entrega os números e a tela React desenha; a tabela antiga saiu do HTML', () => {
  assert.match(template, /<div id="estoque-lista-app"><\/div>/);
  assert.doesNotMatch(template, /<tbody id="tb-estoque">/);
  const start = core.indexOf('function renderEstoque(){');
  const end = core.indexOf('async function excluirMaterial(mat){');
  const block = core.slice(start, end);
  assert.doesNotMatch(block, /innerHTML/);
  assert.match(block, /window\.erpStockListBridge=\{/);
  const ctx = vm.createContext({
    window: {},
    METAIS: ['COBRE MEL', 'cobre mel', 'VELHO', 'ZINCO'],
    ESTOQUE_DB: { 'COBRE MEL': { inicial: 10, saidas: 2, precoVenda: 5 }, ZINCO: { inicial: 3 } },
    _estoqueServidor: { erro: '' },
    _estoqueServidorPronto: () => true,
    _estoqueMaterialExcluido: (m) => m === 'VELHO',
    _semNomesAntigos: (list) => list,
    _normalizarChaveMaterialEstoque: (m) => String(m).toUpperCase(),
    _chaveEstoqueComAlias: (m) => String(m).toUpperCase(),
    _estoqueTotaisPorChave: () => ({ mapa: {}, ent: new Map([['COBRE MEL', 100]]), sai: new Map([['COBRE MEL', 40]]) }),
    _usuarioAtualEhAdmin: () => false,
  });
  vm.runInContext(block, ctx);
  const snapshot = JSON.parse(JSON.stringify(ctx._estoqueListaSnapshot()));
  assert.deepEqual(snapshot, {
    state: 'ready',
    error: '',
    canDelete: false,
    rows: [
      { mat: 'COBRE MEL', inicial: 10, entradas: 100, saidas: 42, precoVenda: 5 },
      { mat: 'ZINCO', inicial: 3, entradas: 0, saidas: 0, precoVenda: 0 },
    ],
  });
  ctx._estoqueServidorPronto = () => false;
  ctx._estoqueServidor.erro = 'falhou';
  assert.equal(ctx._estoqueListaSnapshot().state, 'error');
});
