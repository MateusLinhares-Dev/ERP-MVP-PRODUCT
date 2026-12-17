import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ReactModule from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  clientChips,
  filterChips,
  statementOf,
  statementPrintHtml,
  summaryOf,
  viewOf,
} from '../web/modules/customer-ledger/domain/statement.ts';
import { CustomerStatementView, CustomerSummaryView } from '../web/modules/customer-ledger/ui/CustomerStatement.tsx';

globalThis.React ??= ReactModule;
const h = ReactModule.createElement;
const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const base = (data) => ({ clients: [], sales: [], receivables: [], advances: {}, cheques: {}, chequeControl: {}, entries: {}, openings: {}, ...data });
const noFilter = { search: '', kind: '', from: '', to: '' };

const busy = () =>
  base({
    clients: [{ nome: 'BERTA' }, { nome: 'ÁLVARO' }],
    sales: [
      { id: 'V1', nf: 'V0001', cliente: 'BERTA', data: '01/12/2026', total: 1000, itens: [{ mat: 'COBRE', qt: 10 }] },
      { id: 'V2', nf: 'V0002', cliente: 'BERTA', data: '10/12/2026', total: 500, itens: [{ mat: 'LATÃO', qt: 5 }] },
      { id: 'V3', nf: 'V0003', cliente: 'BERTA', data: '20/12/2026', total: 200, itens: [{ mat: 'FERRO', qt: 20 }] },
    ],
    receivables: [
      { id: 'R1', cli: 'BERTA', nf: 'V0001', vendaId: 'V1', valor: 1000, status: 'Recebido', dataReceb: '05/12/2026', forma: 'PIX' },
      { id: 'R2', cli: 'BERTA', nf: 'V0002', vendaId: 'V2', valor: 500, status: 'Pendente', forma: '—' },
      { id: 'R3', cli: 'BERTA', nf: 'V0003', vendaId: 'V3', valor: 200, status: 'Pendente', forma: 'Permuta' },
    ],
    openings: { BERTA: { valor: -300, data: '—' } },
  });

test('Ficha do cliente: cheque do controle só entra quando não é o mesmo cheque já lançado na ficha', () => {
  const input = base({
    cheques: { CARLOS: [{ num: '77', valor: 150, data: '02/12/2026', status: 'Pendente' }] },
    chequeControl: {
      a: { clienteNome: 'carlos', n: '77', v: 150, d: '02/12/2026', b: 'Itaú' },
      b: { c: 'CARLOS', n: '78', v: 90, venc: '03/12/2026', b: 'Sicredi' },
      c: { clienteNome: 'OUTRO', n: '79', v: 10, d: '03/12/2026' },
    },
  });
  const t = statementOf(input, 'CARLOS');
  assert.deepEqual(
    t.rows.map((row) => [row.kind, row.text, row.credit]),
    [
      ['cheq', 'Cheque nº 77', 150],
      ['cheq', 'Cheque nº 78 — Sicredi', 90],
    ],
  );
  assert.deepEqual(
    clientChips(input).map((chip) => [chip.name, chip.historical]),
    [
      ['CARLOS', true],
      ['OUTRO', true],
    ],
  );
});

test('Ficha do cliente: venda com parcela em permuta não mostra Recebido só pela permuta', () => {
  const t = statementOf(busy(), 'BERTA');
  const v3 = t.rows.find((row) => row.text.includes('V0003'));
  assert.equal(v3.saleOpen, 200);
  assert.equal(v3.receiveSale, '');
  const v2 = t.rows.find((row) => row.text.includes('V0002'));
  assert.equal(v2.receiveSale, 'V2');
});

test('Ficha do cliente por período começa do saldo anterior, contando o saldo de antes do sistema', () => {
  const t = statementOf(busy(), 'BERTA');
  assert.equal(t.balance, 1000);
  const view = viewOf(t, { ...noFilter, from: '2026-12-06' });
  assert.deepEqual(view.opening, { date: '2026-12-06', balance: 300 });
  assert.deepEqual(
    view.rows.map((row) => [row.text.slice(0, 13), row.balance]),
    [
      ['Venda NF V000', 800],
      ['Venda NF V000', 1000],
    ],
  );
  assert.equal(view.total, 5);
  const middle = viewOf(t, { ...noFilter, from: '2026-12-02', to: '2026-12-15' });
  assert.equal(middle.opening.balance, 1300);
  assert.deepEqual(
    middle.rows.map((row) => row.balance),
    [300, 800],
  );
  const none = viewOf(t, noFilter);
  assert.equal(none.opening, null);
  assert.equal(none.rows.length, 5, 'sem período mostra também o saldo de antes do sistema sem data');
  assert.equal(viewOf(t, { ...noFilter, to: '2026-12-31' }).rows.length, 4, 'com período, linha sem data fica de fora');
});

test('Ficha do cliente: busca sem acento e filtro por tipo', () => {
  const t = statementOf(busy(), 'BERTA');
  assert.equal(viewOf(t, { ...noFilter, search: 'latao' }).rows.length, 1);
  assert.equal(viewOf(t, { ...noFilter, kind: 'pagamento' }).rows.length, 1);
  assert.equal(viewOf(t, { ...noFilter, kind: 'venda' }).rows.length, 3);
  assert.equal(viewOf(t, { ...noFilter, search: 'em aberto' }).rows.length, 2);
  assert.deepEqual(
    filterChips(clientChips(busy()), 'álv').map((chip) => chip.name),
    ['ÁLVARO'],
  );
});

test('Ficha do cliente: impressão mostra o período, o saldo anterior e não deixa passar HTML do nome', () => {
  const input = busy();
  input.clients.push({ nome: '<b>X</b>' });
  input.sales.push({ cliente: '<b>X</b>', data: '01/12/2026', total: 10, itens: [] });
  const t = statementOf(input, 'BERTA');
  const filter = { ...noFilter, from: '2026-12-02', to: '2026-12-15' };
  const html = statementPrintHtml(t, viewOf(t, filter), filter);
  assert.match(html, /Período de 02\/12\/2026 até 15\/12\/2026/);
  assert.match(html, /<td>02\/12\/2026<\/td><td>Saldo anterior<\/td>/);
  assert.match(html, /Venda NF V0002 — LATÃO — em aberto R\$ 500,00 \(5,0 kg\)/);
  assert.match(html, /Cliente deve R\$ 1\.000,00/);
  const x = statementOf(input, '<b>X</b>');
  const other = statementPrintHtml(x, viewOf(x, noFilter), noFilter);
  assert.doesNotMatch(other, /<b>X<\/b>/);
  assert.match(other, /&lt;b&gt;X&lt;\/b&gt;/);
});

test('Ficha do cliente: resumo pula cliente sem movimento e soma o total geral', () => {
  const input = busy();
  input.sales.push({ cliente: 'ZECA', data: '01/12/2026', total: 0, itens: [{ mat: 'FERRO', qt: 3 }] });
  const summary = summaryOf(input);
  assert.deepEqual(
    summary.rows.map((row) => [row.client, row.debit, row.credit, row.balance]),
    [['BERTA', 2000, 1000, 1000]],
  );
  assert.equal(summary.kg, 38, 'total geral soma o peso de todos, como antes');
  assert.equal(summary.balance, 1000);
  const html = renderToStaticMarkup(h(CustomerSummaryView, { input, open: () => {} }));
  assert.match(html, /🔴 Deve/);
  assert.match(html, /💰 TOTAL GERAL/);
});

test('Ficha do cliente na tela: sem cliente escolhido, sincronizando, escolhido e período', () => {
  const port = {};
  const empty = renderToStaticMarkup(h(CustomerStatementView, { input: base({}), ready: false, selected: '', version: 1, port }));
  assert.match(empty, /Sincronizando histórico financeiro/);
  const idle = renderToStaticMarkup(h(CustomerStatementView, { input: busy(), ready: true, selected: '', version: 1, port }));
  assert.match(idle, /Escolha um cliente acima para ver a ficha/);
  assert.match(idle, /class="fc-chip"[^>]*>BERTA</);
  const missing = renderToStaticMarkup(h(CustomerStatementView, { input: busy(), ready: true, selected: 'NINGUEM', version: 1, port }));
  assert.match(missing, /Escolha um cliente acima/);
  const html = renderToStaticMarkup(h(CustomerStatementView, { input: busy(), ready: true, selected: 'BERTA', version: 1, port }));
  assert.match(html, /id="fc-k-saldo"[^>]*>R\$ 1\.000,00</);
  assert.match(html, /id="fc-k-sit"[^>]*>A receber</);
  assert.match(html, /🔴 Cliente DEVE R\$ 1\.000,00/);
  assert.match(html, /5 de 5 lançamentos/);
  assert.match(html, /class="fc-chip fc-chip-ativo" aria-pressed="true"/);
  assert.match(html, /Saldo inicial/);
  assert.doesNotMatch(html, /Quitar saldo/, 'o botão Quitar saldo continua fora da aba');
});

test('Ficha do cliente: o código antigo só guarda o cliente escolhido e chama a tela React', () => {
  const core = read('public/legacy/app-core.js');
  const template = read('public/index.template.html');
  assert.match(core, /function fcSelecionarCliente\(cli\)\{ _fcCliente=String\(cli\|\|''\)\.trim\(\); _fcPintar\(\); \}/);
  assert.match(core, /window\.erpCustomerStatementBridge=\{/);
  for (const gone of ['function _fcMovimentos(', 'function _fcTotais(', 'function fcRenderChips(', "getElementById('fc-extrato')"]) {
    assert.ok(!core.includes(gone), 'sobrou no código antigo: ' + gone);
  }
  assert.match(template, /<div id="fc-ficha-app"><\/div>/);
  assert.match(template, /<div id="fc-resumo-app"><\/div>/);
  assert.doesNotMatch(template, /id="fc-extrato"|id="fc-cli-box"|fcFiltrarChips/);
  assert.match(read('web/erp/islands.tsx'), /installCustomerStatement\(\);/);
  assert.doesNotMatch(read('public/modules/phase1/phase1-commercial.js'), /fc-extrato-card/);
  assert.doesNotMatch(read('public/legacy/operations-polish.js'), /tbodyId:'fc-extrato'/);
});
