import test from 'node:test';
import assert from 'node:assert/strict';
import { pendingWeighings, weighingItems } from '../web/modules/purchase-order/domain/pending-weighings.ts';
import { findPrintTicket, purchaseOrderPrintHtml } from '../web/modules/purchase-order/domain/order-print.ts';
import { printContextOf } from '../web/erp/purchase-order.tsx';

const weighing = (extra = {}) => ({
  ticket: 'T100',
  data: '2026-12-10',
  fornecedor: 'FERRO VELHO',
  status: 'Aguard. Preço',
  _balFinalizado: true,
  itens: [{ mat: 'COBRE', pesoLiq: 120.5 }],
  ...extra,
});

test('fila de pesagens a fechar mostra só pesagem de compra concluída e aguardando preço', () => {
  const rows = pendingWeighings({
    A: weighing(),
    B: weighing({ ticket: 'T101', _balSessao: true }),
    C: weighing({ ticket: 'T102', _rodEntrada: true }),
    D: weighing({ ticket: 'T103', tipo: 'venda' }),
    E: weighing({ ticket: 'T104', status: 'Consolidado' }),
    F: weighing({ ticket: 'T105', _balFinalizado: false }),
    G: null,
  });
  assert.deepEqual(
    rows.map((row) => row.key),
    ['A'],
  );
  assert.deepEqual(rows[0], {
    key: 'A',
    ticket: 'T100',
    date: '10/12/2026',
    supplier: 'FERRO VELHO',
    materials: 'COBRE',
    kg: 120.5,
  });
});

test('fila de pesagens ordena pela data mais nova e depois pelo número', () => {
  const rows = pendingWeighings({
    a: weighing({ ticket: 'T200', data: '2026-12-09' }),
    b: weighing({ ticket: 'T202', data: '2026-12-10' }),
    c: weighing({ ticket: 'T201', data: '2026-12-10' }),
  });
  assert.deepEqual(
    rows.map((row) => row.ticket),
    ['T202', 'T201', 'T200'],
  );
});

test('fila de pesagens soma os bags quando a pesagem não tem itens e usa o total da pesagem como reserva', () => {
  const bags = weighing({ itens: [], bags: [{ mat: 'ALUMINIO', lq: 50 }, { mat: 'ALUMINIO', br: 30 }, { mat: 'METAL' }] });
  assert.deepEqual(weighingItems(bags), [
    { mat: 'ALUMINIO', quantidade: 50 },
    { mat: 'ALUMINIO', quantidade: 30 },
    { mat: 'METAL', quantidade: 0 },
  ]);
  const [row] = pendingWeighings({ X: bags });
  assert.equal(row.kg, 80);
  assert.equal(row.materials, 'ALUMINIO, ALUMINIO, METAL');
  const [empty] = pendingWeighings({ Y: weighing({ itens: [], totalKg: 333, fornecedor: '', data: '' }) });
  assert.equal(empty.kg, 333);
  assert.equal(empty.materials, 'Material não informado');
  assert.equal(empty.supplier, 'Fornecedor');
  assert.equal(empty.date, '—');
});

const context = (tickets, suppliers) =>
  printContextOf(
    {
      tickets,
      payables: [],
      advances: {},
      cheques: {},
      suppliers,
      company: { name: 'Manuela Metais', legal: 'Manuela Metais LTDA', info: {} },
      logoSrc: 'logo.webp',
    },
    'agora',
  );

test('impressão acha a compra pela chave ou pelo número do ticket', () => {
  const tickets = { K1: { ticket: 'T300' } };
  assert.deepEqual(findPrintTicket('K1', tickets), ['K1', { ticket: 'T300' }]);
  assert.deepEqual(findPrintTicket(' T300 ', tickets), ['K1', { ticket: 'T300' }]);
  assert.equal(findPrintTicket('T999', tickets), null);
});

test('impressão de compra antiga sem código de fornecedor não puxa dados de outro fornecedor sem código', () => {
  const ticket = { ticket: 'T301', fornecedor: 'JOAO', itens: [], totalGeral: 0 };
  const html = purchaseOrderPrintHtml(
    'T301',
    ticket,
    context({ T301: ticket }, [
      { cod: '', nome: 'OUTRO', cnpj: '11.111.111/0001-11' },
      { cod: 'F9', nome: 'JOAO', cpf: '123.456.789-00' },
    ]),
  );
  assert.doesNotMatch(html, /11\.111\.111/);
  assert.match(html, /CPF: 123\.456\.789-00/);
});

test('ilha do pedido de compra substitui impressão e fila de pesagens da tela antiga', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const legacy = read('public/modules/purchase-order/purchase-order.js');
  assert.doesNotMatch(legacy, /function printHtml|function renderPendingQueue|global\.phase4PurchasePrint=function/);
  assert.match(read('web/erp/islands.tsx'), /installPurchaseOrder\(\);/);
});
