import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ReactModule from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { cashFlowOf, money, yearFrom, yearTotals } from '../web/modules/cash-flow/domain/cash-flow.ts';
import { CashFlowView } from '../web/modules/cash-flow/ui/CashFlow.tsx';

globalThis.React ??= ReactModule;
const h = ReactModule.createElement;
const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Fluxo de caixa: parcela de venda recebida em permuta não entra como dinheiro', () => {
  const totals = yearTotals(2026, {
    receivables: [
      { status: 'Recebido', valor: 13612.5, dataReceb: '27/11/2026', forma: 'Permuta', banco: '—' },
      { status: 'Recebido', valor: 1000, dataReceb: '27/11/2026', forma: 'PIX' },
      { status: 'Recebido', valor: 50, dataReceb: '28/11/2026', forma: 'Dinheiro', permuta: true },
      { status: 'Pendente', valor: 999, data: '27/11/2026', forma: 'PIX' },
    ],
  });
  assert.equal(totals.sales[10], 1000);
  assert.equal(totals.sales.reduce((s, v) => s + v, 0), 1000);
});

test('Fluxo de caixa: linhas, totais, resultado e repasse', () => {
  const totals = yearTotals(2026, {
    payables: [
      { cat: 'Compra de Sucata', status: 'Pago', valor: 300, dataPgto: '10/03/2026' },
      { cat: 'Folha', status: 'Pago', valor: 200, dataPgto: '2026-03-05' },
      { cat: 'Energia', status: 'Pago', valor: 50, dataPgto: '06/04/2026' },
    ],
    receivables: [{ status: 'Recebido', valor: 1000, dataReceb: '15/03/2026' }],
    advances: { F1: [{ cod: 'A1', data: '01/03/2026', valor: 100, forma: 'PIX' }] },
  });
  const repasse = (month, year, kind) => (year === 2026 && month === 3 ? (kind === 'entradas' ? 40 : 30) : 0);
  const flow = cashFlowOf(2026, totals, repasse);
  assert.deepEqual(flow.inflows.map((l) => l.label), ['Vendas de Metais', 'Dinheiro recebido para repasse']);
  assert.deepEqual(flow.outflows.map((l) => l.label), ['PIX de repasse a fornecedores', 'Adiantamentos Forn.', 'Saldo Compra Sucata', 'Folha de Pagamento', 'Outras Despesas']);
  assert.equal(flow.totalIn[2], 1040);
  assert.equal(flow.totalOut[2], 630);
  assert.equal(flow.result[2], 410);
  assert.equal(flow.result[3], -50);
  assert.equal(flow.grandIn, 1040);
  assert.equal(flow.grandOut, 680);
  assert.equal(flow.grandResult, 360);
  assert.equal(cashFlowOf(2026, totals).inflows[1].total, 0);
});

test('Fluxo de caixa: ano digitado pela metade não zera a tela', () => {
  assert.equal(yearFrom('2025', 2026), 2025);
  assert.equal(yearFrom('202', 2026), 2026);
  assert.equal(yearFrom('', 2026), 2026);
  assert.equal(money(1234.5), '1.234,50');
  assert.equal(money(Number.NaN), '0,00');
});

test('Fluxo de caixa na tela: quadros, cabeçalho, zeros e resultado negativo', () => {
  const input = {
    payables: [{ cat: 'Energia', status: 'Pago', valor: 50, dataPgto: '06/04/2026' }],
    receivables: [{ status: 'Recebido', valor: 1234.5, dataReceb: '15/03/2026' }],
  };
  const html = renderToStaticMarkup(h(CashFlowView, { input, defaultYear: 2026, onRefresh: () => {} }));
  for (const part of ['id="fluxo-ano"', 'value="2026"', 'id="fluxo-kpis"', 'Total Entradas 2026', 'R$ 1.234,50', 'Resultado 2026', 'Superávit', 'id="tb-fluxo-body"', '📥 ENTRADAS', '📤 SAÍDAS', 'TOTAL ENTRADAS', 'TOTAL SAÍDAS', 'RESULTADO', '<th>Jan</th>', '<th>TOTAL</th>', '—'])
    assert.ok(html.includes(part), part);
  assert.equal((html.match(/<tr/g) || []).length, 1 + 12);
  const loss = renderToStaticMarkup(h(CashFlowView, { input: { payables: input.payables }, defaultYear: 2026, onRefresh: () => {} }));
  assert.ok(loss.includes('Déficit'));
  assert.ok(loss.includes('R$ -50,00'));
});

test('Fluxo de caixa: código antigo só entrega os dados e chama a tela nova', () => {
  const core = read('public/legacy/app-core.js');
  const html = read('public/index.template.html');
  const islands = read('web/erp/islands.tsx');
  assert.ok(!core.includes('function _fluxoTotaisAno('));
  assert.match(core, /function renderFluxo\(\)\{ const v=window\.erpCashFlowView; if\(v&&typeof v\.render==='function'\) v\.render\(\); \}/);
  assert.match(core, /window\.erpCashFlowBridge=\{/);
  assert.match(core, /closingUses=_ffClosingAdvanceUses\(\)/);
  assert.match(html, /<div class="tab-panel" id="tab-fluxo_caixa">\s*<div class="sec-title">📈 Fluxo de Caixa<\/div>\s*<div id="fluxo-app"><\/div>/);
  assert.ok(!html.includes('tb-fluxo-body'));
  assert.match(islands, /installCashFlow\(\);/);
  assert.match(read('web/erp/cash-flow.tsx'), /SupplierCashRepasse/);
  assert.match(read('public/legacy/firebase-sync.js'), /fluxo_caixa:'renderFluxo'/);
});
