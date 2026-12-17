import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { readStockMovements, stockMovements } from '../server/modules/inventory/index.ts';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');

const tickets = {
  T1: { ticket: 'T1', fornecedor: 'CICLO', totalGeral: 900, itens: [{ mat: 'COBRE MEL', pesoLiq: 41449.5, preco: 40 }] },
  P2: { ticket: 'P2', status: 'Consolidado', _consolidadoEm: 'T1', itens: [{ mat: 'COBRE MEL', pesoLiq: 41000 }] },
  V3: { ticket: 'V3', tipo: 'venda', itens: [{ mat: 'COBRE MEL', pesoLiq: 500 }] },
  T4: { ticket: 'T4', _ticketsOrigemIds: ['P5'], itens: [{ mat: 'COBRE MEL MOÍDO', matBase: 'COBRE MEL', ident: 'MOÍDO', pesoLiq: 6910.2 }] },
  P5: { ticket: 'P5', itens: [{ mat: 'COBRE MEL MOÍDO', pesoLiq: 6900 }] },
};
const sales = {
  'VD-1': { cliente: 'MAVERICK', total: 500000, itens: [{ mat: 'COBRE MEL', qt: 12509.5, preco: 40 }, { mat: 'COBRE MEL MOÍDO', matBase: 'COBRE MEL', ident: 'MOÍDO', qt: 3354.5 }] },
};
const deliveries = { COPPER: [{ tipo: 'entrega', material: 'COBRE MISTO', peso: 100, valor: 5000 }, { tipo: 'pagamento', valor: 10 }] };

test('estoque no servidor: só material e peso, sem venda como entrada e sem pesagem já juntada na notinha', () => {
  const result = stockMovements(tickets, sales, deliveries);
  assert.deepEqual(result.entries, [
    { mat: 'COBRE MEL', matBase: '', ident: '', kg: 41449.5 },
    { mat: 'COBRE MEL MOÍDO', matBase: 'COBRE MEL', ident: 'MOÍDO', kg: 6910.2 },
  ]);
  assert.deepEqual(result.sales, [
    { mat: 'COBRE MEL', matBase: '', ident: '', kg: 12509.5 },
    { mat: 'COBRE MEL MOÍDO', matBase: 'COBRE MEL', ident: 'MOÍDO', kg: 3354.5 },
  ]);
  assert.deepEqual(result.deliveries, [{ mat: 'COBRE MISTO', matBase: '', ident: '', kg: 100 }]);
  assert.doesNotMatch(JSON.stringify(result), /MAVERICK|CICLO|COPPER|preco|total|valor/);
});

test('estoque no servidor exige a permissão de estoque', async () => {
  const reads = [];
  const db = { ref: (path) => ({ get: async () => { reads.push(path); return { val: () => ({ 'erp/tickets': tickets, 'erp/vendas': sales, 'erp/fcLanc': deliveries })[path] }; } }) };
  await assert.rejects(readStockMovements({ erpAccess: true, canSales: true }, { db }), { code: 'INVENTORY_REQUIRED' });
  assert.deepEqual(reads, []);
  const result = await readStockMovements({ erpAccess: true, canInventory: true }, { db });
  assert.equal(result.sales.length, 2);
  assert.deepEqual(reads.sort(), ['erp/fcLanc', 'erp/tickets', 'erp/vendas']);
});

function browser(claims, serverRows) {
  const start = core.indexOf('function _pesagensConsolidadas(){');
  const end = core.indexOf('function _dedupeMetais(){', start);
  const key = (name) => String(name || '').trim().toUpperCase();
  const context = {
    window: { __ERP_RTD_CLAIMS__: claims, _fbUltimoTs: 1 },
    TICKETS_DB: claims.canPurchasing ? tickets : {},
    VENDAS_DB: claims.canSales ? Object.values(sales) : [],
    FC_LANC: claims.canFinance ? deliveries : {},
    _aliasesEstoque: () => ({}),
    _chaveEstoqueComAlias: key,
    _normalizarChaveMaterialEstoque: key,
    _materialEfetivoDoItem: (item) => String(item.mat || '').trim(),
  };
  runInNewContext(core.slice(start, end) + ';this.state=_estoqueServidor;this.totals=_estoqueTotaisPorChave;this.ready=_estoqueServidorPronto;this.inn=getEntradasMaterial;this.out=getSaidasMaterial;', context);
  if (serverRows) context.state.rows = serverRows;
  return context;
}

test('estoque: quem não pode ver vendas enxerga o mesmo saldo de quem pode', () => {
  const full = browser({ erpAccess: true, canInventory: true, canPurchasing: true, canSales: true, canFinance: true });
  assert.equal(full.ready(), true);
  const partial = browser({ erpAccess: true, canInventory: true, canPurchasing: true, canSales: false, canFinance: true });
  assert.equal(partial.ready(), false, 'sem as vendas do servidor a tela espera em vez de mostrar saldo errado');
  partial.state.rows = stockMovements(tickets, sales, deliveries);
  assert.equal(partial.ready(), true);
  for (const name of ['COBRE MEL', 'COBRE MEL MOÍDO', 'COBRE MISTO']) {
    assert.equal(partial.inn(name), full.inn(name), name + ' entradas');
    assert.equal(partial.out(name), full.out(name), name + ' saídas');
    assert.equal(partial.totals().sai.get(name), full.totals().sai.get(name), name + ' tela');
  }
  assert.equal(partial.out('COBRE MEL'), 12509.5);
  const noPurchases = browser({ erpAccess: true, canInventory: true, canPurchasing: false, canSales: true, canFinance: true }, stockMovements(tickets, sales, deliveries));
  assert.equal(noPurchases.inn('COBRE MEL'), 41449.5);
});

test('estoque: sem permissão de estoque ou sem sessão carregada, segue só com os dados do navegador', () => {
  const noInventory = browser({ erpAccess: true, canInventory: false, canPurchasing: true });
  assert.equal(noInventory.ready(), true);
  assert.equal(noInventory.inn('COBRE MEL'), 41449.5);
  const unknown = browser({});
  unknown.window = {};
  assert.equal(unknown.ready(), true);
});

test('estoque: tela, editar, excluir, venda e painel esperam as compras e vendas do servidor', () => {
  const render = core.slice(core.indexOf('function renderEstoque(){'), core.indexOf('async function excluirMaterial(mat){'));
  assert.match(render, /_estoqueServidorAtualizar\(\);\n  window\.erpStockListView\?\.render\?\.\(\);/);
  assert.match(render, /function _estoqueListaSnapshot\(\)\{\n  if\(!_estoqueServidorPronto\(\)\)\{\n    return \{state:_estoqueServidor\.erro\?'error':'loading'/);
  assert.match(core, /function editEstoque\(mat\)\{\n  if\(!_estoqueServidorPronto\(\)\)\{/);
  assert.match(core, /if\(!_estoqueServidorPronto\(\)\)\{_estoqueServidorAtualizar\(\);showToast\('Aguarde: as compras e vendas ainda estão carregando para conferir o material\.'/);
  assert.match(core, /function _vendaEstoqueDisponivel\(mat, vendaId\)\{[\s\S]{0,120}if\(!_estoqueServidorPronto\(\)\) return null;/);
  assert.match(core, /fetch\('\/api\/inventory\/movements',\{method:'GET'/);
});
