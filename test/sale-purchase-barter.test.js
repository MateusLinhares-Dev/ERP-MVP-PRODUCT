import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { barterBalance, purchaseBarterAvailable } from '../server/modules/sales/domain/sales.ts';
import { addBarterInstallment, blankOrder, orderBalance, validateOrder } from '../server/modules/sales/domain/sale-order.ts';
import { cleanEntry } from '../server/modules/receivables/domain/client-credit-rules.ts';

const purchase = (ticket, fornecedor, parcelas, saldoPagar = 0) => ({ ticket, fornecedor, fornecedorNome: fornecedor, status: saldoPagar ? 'Pendente' : 'Pago', parcelas,
  totalGeral: parcelas.reduce((sum, row) => sum + row.valor, 0), saldoPagar });
const data = (extra = {}) => ({
  sales: [],
  receivables: [],
  clientAdvances: {},
  clientCheques: {},
  tickets: {
    T2166: purchase('T2166', 'EVANDRO', [{ forma: 'Permuta', valor: 2620 }]),
    T2248: purchase('T2248', 'EVANDRO', [{ forma: '', valor: 11854.75 }], 11854.75),
    T1570: purchase('T1570', 'BERTA', [{ forma: 'Permuta', valor: 18655 }]),
    P1: { ticket: 'P1', tipo: 'venda', cliente: 'EVANDRO', fornecedor: 'EVANDRO', parcelas: [{ forma: 'Permuta', valor: 999 }] },
  },
  ...extra,
});

test('venda mostra a permuta das compras do mesmo nome, sem a parte já usada', () => {
  assert.deepEqual(purchaseBarterAvailable(data(), 'evandro'), { cents: 262000, tickets: ['T2166'] });
  const used = data({ receivables: [{ cli: 'BERTA', forma: 'Permuta', valor: 18655, vendaId: 'VD-24', status: 'Pendente' }] });
  assert.equal(purchaseBarterAvailable(used, 'BERTA').cents, 0, 'BERTA já abateu a T1570 na V0024');
  const partial = data({ receivables: [{ cli: 'EVANDRO', forma: 'Permuta', valor: 1000, vendaId: 'VD-9', status: 'Recebido' }] });
  assert.equal(purchaseBarterAvailable(partial, 'EVANDRO').cents, 162000);
  assert.equal(purchaseBarterAvailable(partial, 'EVANDRO', 'VD-9').cents, 262000, 'editando a própria venda, a permuta dela volta a contar');
  const credit = data({ clientAdvances: { EVANDRO: [{ cod: 'A1', forma: 'Permuta', valor: 0, valorOriginal: 620, status: 'Quitado' }] } });
  assert.equal(purchaseBarterAvailable(credit, 'EVANDRO').cents, 200000, 'crédito em permuta lançado à mão não conta duas vezes');
  assert.equal(purchaseBarterAvailable(data(), 'Fulano').cents, 0);
});

const order = (total, installments) => ({
  ...blankOrder('2026-12-02', 'EVANDRO'),
  items: [{ key: 'i1', material: 'BORRA DE ESTANHO', description: '', unit: 'kg', quantity: '13', price: String(total / 13).replace('.', ','), ident: '', weighing: '' }],
  installments,
});

test('botão de permuta lança a parcela Permuta recebida e deixa o resto em outra parcela', () => {
  const start = order(3419, [{ key: 'p1', receivableId: '', dueDate: '2026-12-30', amount: '3419', method: 'Boleto', bank: '', received: false, notes: '' }]);
  const next = addBarterInstallment(start, [], 262000, 'Permuta da compra T2166');
  assert.deepEqual(next.installments.map((row) => [row.method, row.amount, row.received]), [['Permuta', '2620', true], ['Boleto', '799', false]]);
  assert.equal(validateOrder(next, []), '');
  const blank = order(3419, [{ key: 'p1', receivableId: '', dueDate: '2026-12-02', amount: '', method: '', bank: '', received: false, notes: '' }]);
  const filled = addBarterInstallment(blank, [], 262000, 'Permuta da compra T2166');
  assert.deepEqual(filled.installments.map((row) => [row.method, row.amount]), [['Permuta', '2620'], ['', '799']]);
  const whole = addBarterInstallment(order(2000, [{ key: 'p1', receivableId: '', dueDate: '2026-12-02', amount: '2000', method: 'PIX', bank: '', received: false, notes: '' }]), [], 262000, 'Permuta');
  assert.deepEqual(whole.installments.map((row) => [row.method, row.amount, row.received]), [['Permuta', '2000', true]]);
  assert.equal(orderBalance(whole, []).balanceCents, 200000);
});

test('permuta menor que a venda com várias parcelas desconta de trás para frente', () => {
  const rows = [
    { key: 'a', receivableId: '', dueDate: '2026-12-10', amount: '1000', method: 'Boleto', bank: '', received: false, notes: '' },
    { key: 'b', receivableId: '', dueDate: '2026-12-20', amount: '1000', method: 'Boleto', bank: '', received: false, notes: '' },
    { key: 'c', receivableId: '', dueDate: '2026-12-30', amount: '1419', method: 'Boleto', bank: '', received: false, notes: '' },
  ];
  const next = addBarterInstallment(order(3419, rows), [], 262000, 'Permuta');
  assert.deepEqual(next.installments.map((row) => [row.method, row.amount]), [['Permuta', '2620'], ['Boleto', '799']]);
  assert.equal(validateOrder(next, []), '');
});

test('ficha do cliente aceita "Saldo anterior / débito avulso" como débito, sem cheque e sem estoque', () => {
  const { fields, problem } = cleanEntry({ tipo: 'debito', valor: 5945, data: '2026-11-27', hist: 'Saldo anterior' });
  assert.equal(problem, null);
  assert.deepEqual([fields.debito, fields.credito, fields.tipo], [5945, 0, 'debito']);
  const html = readFileSync(new URL('../public/index.template.html', import.meta.url), 'utf8');
  assert.match(html, /<option value="debito">📝 Saldo anterior \/ débito avulso \(débito\)<\/option>/);
  const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
  assert.match(core, /else if\(tipo==='debito'\) hist='Saldo anterior \/ débito';/);
  assert.match(core, /if\(t==='debito'\) return s\('#fdecea','#c0392b','Débito'\);/);
});

test('permuta desfeita em Contas a Pagar não aparece na venda', () => {
  const undone = data();
  undone.tickets.T2166 = { ...undone.tickets.T2166, status: 'Pendente', saldoPagar: 2620 };
  assert.equal(purchaseBarterAvailable(undone, 'EVANDRO').cents, 0);
  const mixed = data();
  mixed.tickets.T9 = purchase('T9', 'EVANDRO', [{ forma: 'Permuta', valor: 1000 }, { forma: 'PIX', valor: 1000 }], 1000);
  assert.equal(purchaseBarterAvailable(mixed, 'EVANDRO').cents, 362000, 'parcela em PIX em aberto não tira a permuta já quitada');
});

test('venda primeiro: cliente deve a permuta até uma compra dele em permuta abater', () => {
  const base = {
    sales: [], clientAdvances: {}, clientCheques: {}, tickets: {},
    receivables: [{ cli: 'RAFA CLIENTE', nf: 'V0040', forma: 'Permuta', valor: 5000, status: 'Recebido', vendaId: 'VD-40' }],
  };
  assert.deepEqual(JSON.parse(JSON.stringify(barterBalance(base, 'Rafa Cliente'))), { forSaleCents: 0, forPurchaseCents: 500000, purchases: [], sales: ['V0040'] });
  const paid = { ...base, tickets: { T5000: { ticket: 'T5000', fornecedor: 'RAFA CLIENTE', totalGeral: 3000, saldoPagar: 0, parcelas: [{ forma: 'Permuta', valor: 3000 }] } } };
  assert.equal(barterBalance(paid, 'RAFA CLIENTE').forPurchaseCents, 200000);
  assert.equal(barterBalance(paid, 'RAFA CLIENTE', { ticketNo: 'T5000' }).forPurchaseCents, 500000, 'editando a própria compra, a permuta dela volta a contar');
  const over = { ...base, tickets: { T5001: { ticket: 'T5001', fornecedor: 'RAFA CLIENTE', totalGeral: 8000, saldoPagar: 0, parcelas: [{ forma: 'Permuta', valor: 8000 }] } } };
  const flipped = barterBalance(over, 'RAFA CLIENTE');
  assert.deepEqual([flipped.forPurchaseCents, flipped.forSaleCents], [0, 300000], 'material a mais vira permuta a favor dele na próxima venda');
});

test('rota da permuta: confere permissão e ignora compra e conta excluídas', async () => {
  const { readBarterBalance } = await import('../server/modules/sales/application/barter-balance.ts');
  const tree = {
    'erp/tickets': { T1: { ticket: 'T1', fornecedor: 'RAFA', totalGeral: 100, saldoPagar: 0, parcelas: [{ forma: 'Permuta', valor: 100 }] }, T2: { ticket: 'T2', fornecedor: 'RAFA', totalGeral: 900, saldoPagar: 0, parcelas: [{ forma: 'Permuta', valor: 900 }] } },
    'erp/ticketsDeletedV2': { T2: true },
    'erp/contasReceber': { CR1: { id: 'CR1', cli: 'rafa', nf: 'V1', forma: 'Permuta', valor: 400 }, CR2: { id: 'CR2', cli: 'RAFA', nf: 'V2', forma: 'Permuta', valor: 9999 } },
    'erp/contasReceberDeletedV2': { CR2: true },
    'erp/adtCli': null,
    'erp/contasPagar': {
      CPPO_T1: { id: 'CPPO_T1', ticket: 'T1', cred: 'RAFA', pagamentos: [{ valor: 100, permuta: true, forma: 'Permuta' }] },
      CPPO_T2: { id: 'CPPO_T2', ticket: 'T2', cred: 'RAFA', pagamentos: [{ valor: 900, permuta: true, forma: 'Permuta' }] },
    },
    'erp/contasPagarDeleted': { CPPO_T2: true },
  };
  const db = { ref: (path) => ({ get: async () => ({ val: () => tree[path] ?? null }) }) };
  const user = { erpAccess: true, canPurchasing: true };
  const result = await readBarterBalance(user, { name: 'Rafa' }, { db });
  assert.deepEqual([result.forPurchaseCents, result.forSaleCents, result.sales, result.purchases], [30000, 0, ['V1'], ['T1']]);
  await assert.rejects(readBarterBalance({ erpAccess: true }, { name: 'Rafa' }, { db }), { code: 'BARTER_BALANCE_REQUIRED' });
  await assert.rejects(readBarterBalance(user, { name: '  ' }, { db }), { code: 'INVALID_NAME' });
});

test('com as contas a pagar: permuta paga em Contas a Pagar conta, parcela mais pagamento não conta duas vezes', () => {
  const base = {
    sales: [], clientAdvances: {}, clientCheques: {},
    receivables: [{ cli: 'lucas pereira', nf: 'V0019', forma: 'Permuta', valor: 13612.5, status: 'Recebido', vendaId: 'VD-19' }],
    tickets: {
      T1735: { ticket: 'T1735', fornecedor: 'LUCAS PEREIRA', totalGeral: 8786.45, saldoPagar: 0, descontoCompra: 13612.5, parcelas: [{ forma: '', valor: 8786.45 }] },
      T1570: { ticket: 'T1570', fornecedor: 'BERTA', totalGeral: 18655, saldoPagar: 0, parcelas: [{ forma: 'Permuta', valor: 18655 }] },
    },
    payables: [
      { id: 'CPPO_T1735', ticket: 'T1735', cred: 'LUCAS PEREIRA', pagamentos: [{ valor: 8786.45, banco: 'Itaú' }] },
      { id: 'CPPO_T1570', ticket: 'T1570', cred: 'BERTA', pagamentos: [{ valor: 18655, permuta: true, forma: 'Permuta' }] },
    ],
  };
  assert.equal(barterBalance(base, 'Lucas Pereira').forPurchaseCents, 1361250, 'compra com desconto em vez de permuta deixa a venda em permuta pendente');
  const fixed = { ...base, payables: [...base.payables, { id: 'CP-AJUSTE-T1735', ticket: 'T1735', cred: 'LUCAS PEREIRA', pagamentos: [{ valor: 13612.5, permuta: true, banco: 'Permuta' }] }] };
  assert.equal(barterBalance(fixed, 'LUCAS PEREIRA').forPurchaseCents, 0, 'pagando a diferença em permuta em Contas a Pagar, a pendência some');
  assert.deepEqual(barterBalance(base, 'BERTA').purchases, ['T1570'], 'parcela Permuta e o pagamento dela contam uma vez só');
  assert.equal(barterBalance(base, 'BERTA').forSaleCents, 1865500);
  const undone = { ...base, payables: [{ id: 'CPPO_T1570', ticket: 'T1570', cred: 'BERTA', pagamentos: [] }] };
  assert.equal(barterBalance(undone, 'BERTA').forSaleCents, 0, 'permuta desfeita em Contas a Pagar não conta');
  assert.equal(barterBalance(base, 'BERTA', { ticketNo: 'T1570' }).forSaleCents, 0);
});
