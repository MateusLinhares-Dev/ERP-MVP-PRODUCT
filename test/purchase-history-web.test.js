import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  EMPTY_FILTER,
  appliedAdvance,
  compareRows,
  filterRows,
  isVisible,
  kpisOf,
  purchaseRows,
  supplierCredits,
  supplierNames,
  toRow,
  totalsOf,
} from '../web/modules/purchase-history/domain/history.ts';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const data = (tickets, advances = {}, suppliers = []) => ({ tickets, advances, suppliers });
const row = (ticket, date, extra = {}) => toRow(ticket, { ticket, data: date, ...extra }, {});

test('histórico mostra o último lançamento do dia primeiro, com número natural e datas ISO ou brasileiras', () => {
  const rows = ['T076', 'T080', 'T085', 'T089', 'T094'].map((t) => row(t, '2026-11-04'));
  rows.push(row('T066', '2026-11-03'));
  assert.deepEqual(rows.sort(compareRows).map((r) => r.ticket), ['T094', 'T089', 'T085', 'T080', 'T076', 'T066']);
  const mixed = [row('T9', '04/11/2026'), row('T10', '2026-11-04'), row('T200', '2026-11-03'), row('T11', '05/11/2026')];
  assert.deepEqual(mixed.sort(compareRows).map((r) => r.ticket), ['T11', 'T10', 'T9', 'T200']);
});

test('cartões do mês contam só as compras do mês; adiantado e saldo usam todas e o saldo desconta crédito de fornecedor', () => {
  const kpis = kpisOf(
    data(
      {
        T1: { data: '2026-11-20', totalGeral: 1000, saldoPagar: 300, adiantamento: 700 },
        T2: { data: '2026-12-02', totalGeral: 400, saldoPagar: 400 },
        T3: { data: '05/12/2026', totalGeral: 250, saldoPagar: 0, adiantamento: 250 },
        T4: { data: '2026-12-03', totalGeral: 999, _balSessao: true },
      },
      { F1: [{ forma: 'Crédito', status: 'Pendente', valor: 50, cod: 'C1' }] },
    ),
    '2026-12-11',
  );
  assert.deepEqual(kpis, { monthCount: 2, monthTotal: 650, advance: 950, balance: 650 });
});

test('histórico não mostra pesagem em sessão, entrada da rodoviária, aguardando saída, pesagem de venda nem origem de pedido consolidado', () => {
  const tickets = {
    T150: { ticket: 'T150', status: 'Consolidado', _consolidadoEm: 'T151' },
    T151: { ticket: 'T151', status: 'Pendente', _consolidado: true },
    T152: { ticket: 'T152', status: 'Pendente' },
    T153: { ticket: 'T153', _balSessao: true },
    T154: { ticket: 'T154', _rodEntrada: true },
    T155: { ticket: 'T155', status: 'Aguard. Saída' },
    T156: { ticket: 'T156', tipo: 'venda', status: 'Pendente' },
  };
  assert.equal(isVisible(tickets.T150, tickets), false);
  assert.equal(isVisible(tickets.T151, tickets), true);
  assert.equal(isVisible(tickets.T152, tickets), true);
  for (const key of ['T153', 'T154', 'T155', 'T156']) assert.equal(isVisible(tickets[key], tickets), false, key);
  delete tickets.T151;
  assert.equal(isVisible(tickets.T150, tickets), true);
});

test('compra sem total ou saldo gravado não vira quitada nem NaN; aguardando preço mostra traço', () => {
  const missing = toRow('T1', { ticket: 'T1', status: 'Pendente', itens: [{ pesoLiq: 10 }] }, {});
  assert.equal(missing.total, null);
  assert.equal(missing.balance, null);
  assert.equal(missing.advance, null);
  assert.equal(missing.paid, false);
  assert.equal(missing.status, 'Pendente');
  assert.equal(missing.sumTotal, 0);
  const waiting = toRow('T2', { ticket: 'T2', status: 'Aguard. Preço', totalGeral: 500, saldoPagar: 500, adiantamento: 0 }, {});
  assert.equal(waiting.total, null);
  assert.equal(waiting.advance, null);
  assert.equal(waiting.balance, null);
  assert.equal(waiting.status, 'Aguard. Preço');
  assert.equal(waiting.paid, false);
  const owes = toRow('T3', { ticket: 'T3', status: 'Pendente', totalGeral: 100, saldoPagar: -40, adiantamento: 140 }, {});
  assert.equal(owes.balance, -40);
  assert.equal(owes.paid, true);
  assert.equal(owes.sumBalance, 0);
  const listed = toRow('T4', { ticket: 'T4', status: 'Pago', totalGeral: 100, saldoPagar: 0, itens: { a: { pesoLiq: 2 }, b: { pesoLiq: 3 } } }, {});
  assert.equal(listed.kg, 5);
  assert.equal(listed.status, 'Quitado');
});

test('adiantamento maior que a compra mostra só o aplicado quando um único adiantamento quitado bate com o valor', () => {
  const ticket = { ticket: 'T9', fornecedorCod: 'F1', totalGeral: 300, adiantamento: 500 };
  assert.equal(appliedAdvance(ticket, { F1: [{ ticket: 'T9', status: 'Quitado', valor: 500, forma: 'PIX' }] }), 300);
  assert.equal(appliedAdvance(ticket, { F1: [{ ticket: 'T9', status: 'Quitado', valor: 500, forma: 'Cheque' }] }), 500);
  assert.equal(appliedAdvance(ticket, {}), 500);
  const shown = toRow('T9', ticket, { F1: [{ ticket: 'T9', status: 'Quitado', valor: 500, forma: 'PIX' }] });
  assert.equal(shown.advance, 300);
  assert.equal(shown.advanceOriginal, 500);
});

test('filtros de situação, fornecedor sem acento e período; totais somam os valores gravados', () => {
  const rows = purchaseRows(
    data({
      A: { ticket: 'A', data: '2026-12-01', fornecedor: 'JOÃO ELIAS', status: 'Pago', totalGeral: 100, saldoPagar: 0, adiantamento: 0, itens: [{ pesoLiq: 10 }] },
      B: { ticket: 'B', data: '2026-12-05', fornecedor: 'CICLO', status: 'Pendente', totalGeral: 200, saldoPagar: 150, adiantamento: 50, itens: [{ pesoLiq: 20 }] },
      C: { ticket: 'C', data: '2026-12-09', fornecedor: 'CICLO', status: 'Aguard. Preço', _balFinalizado: true, totalGeral: 0 },
      D: { ticket: 'D', data: '2026-12-10', fornecedor: 'Joao Elias', status: 'Parcial', totalGeral: 80, saldoPagar: 30, adiantamento: 0 },
    }),
  );
  const ids = (filter) => filterRows(rows, { ...EMPTY_FILTER, ...filter }).map((r) => r.key);
  assert.deepEqual(ids({}), ['D', 'C', 'B', 'A']);
  assert.deepEqual(ids({ status: 'pendente' }), ['D', 'C', 'B']);
  assert.deepEqual(ids({ status: 'pago' }), ['A']);
  assert.deepEqual(ids({ supplier: 'joao' }), ['D', 'A']);
  assert.deepEqual(ids({ from: '2026-12-02', to: '2026-12-09' }), ['C', 'B']);
  assert.deepEqual(totalsOf(filterRows(rows, EMPTY_FILTER)), { count: 4, kg: 30, total: 380, advance: 50, balance: 180 });
  assert.deepEqual(supplierNames(rows), ['CICLO', 'Joao Elias', 'JOÃO ELIAS']);
});

test('créditos de fornecedor (saldo devedor) aparecem com o nome do cadastro', () => {
  const credits = supplierCredits(
    data({}, { F1: [{ cod: 'SD1', forma: 'Crédito', status: 'Pendente', valor: 75, data: '2026-12-01', obs: 'carga' }, { cod: 'X', forma: 'PIX', status: 'Pendente', valor: 9 }] }, [
      { cod: 'F1', nome: 'CICLO' },
    ]),
  );
  assert.deepEqual(credits, [{ code: 'SD1', date: '2026-12-01', supplier: 'CICLO', note: 'carga', amount: 75 }]);
});

test('tela do histórico: Pagar abre a baixa de Contas a Pagar, edição completa, PDF, sem gravar nada ao filtrar', () => {
  const ui = read('web/modules/purchase-history/ui/PurchaseHistory.tsx');
  const island = read('web/erp/purchase-history.tsx');
  assert.match(ui, /onClick=\{\(\) => port\.pay\(row\.ticket\)\}/);
  assert.match(island, /pay: \(ticket\) => void legacy\(\)\.abrirBaixaCompraNoFinanceiro\?\.\(ticket\)/);
  assert.match(island, /edit: \(key\) => void legacy\(\)\.phase4PurchaseEditTicket\?\.\(key\)/);
  assert.match(island, /remove: \(key\) => void legacy\(\)\.excluirEntradaCompra\?\.\(key\)/);
  assert.match(island, /unmarkPaid: \(key\) => void legacy\(\)\.desmarcarCompraPaga\?\.\(key\)/);
  assert.match(island, /app\.phase4PurchasePrint \?\? app\.phase1PurchasePrint/);
  assert.match(ui, /↩ Reabrir edição/);
  assert.doesNotMatch(ui + island, /(?<!des)marcarCompraPaga|saveDB|saveContasPagar|fbSalvar/);
  assert.match(island, /Object\.assign\(window, \{ renderTickets: render \}\)/);
});

test('tela do histórico mantém os ids antigos e o paginador sempre visível acima da tabela', () => {
  const ui = read('web/modules/purchase-history/ui/PurchaseHistory.tsx');
  const kpis = read('web/modules/purchase-history/ui/PurchaseKpis.tsx');
  for (const id of ['filt-compra-status', 'filt-compra-forn', 'filt-compra-forn-list', 'filt-compra-de', 'filt-compra-ate', 'filt-compra-count', 'tb-compras'])
    assert.match(ui, new RegExp('id="' + id + '"'), id);
  for (const id of ['kpi-tickets-mes', 'kpi-total-compras', 'kpi-total-adt', 'kpi-saldo-pagar']) assert.match(kpis, new RegExp('id="' + id + '"'), id);
  assert.ok(ui.indexOf('<Pager') < ui.indexOf('<table>'));
  assert.match(ui, /<Pager\s+alwaysShow/);
  assert.match(read('web/shared/ui/Pager.tsx'), /if \(!alwaysShow && total <= PAGE_SIZES\[0\]\) return null;/);
  const html = read('public/index.template.html');
  assert.match(html, /<div id="compra-kpis-app"><\/div>/);
  assert.match(html, /<div id="cst-historico" style="display:none">\s*<div id="compras-historico-app"><\/div>\s*<\/div>/);
  const core = read('public/legacy/app-core.js');
  assert.match(core, /function renderTickets\(\)\{\}\nwindow\.erpPurchaseHistoryBridge=\{/);
  assert.doesNotMatch(core, /function _compraHistoricoVisivel|function compararTicketsHistorico|function limparFiltrosCompra/);
  assert.match(read('web/erp/islands.tsx'), /installPurchaseHistory\(\);/);
  assert.doesNotMatch(read('public/modules/phase1/phase1-purchase.js'), /enhanceHistory|original\.tickets/);
});
