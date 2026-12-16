import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blankLine,
  blankQuickSale,
  lineAmount,
  quickOrder,
  quickSaleProblem,
  quickTotal,
  readyOrder,
} from '../web/modules/customer-ledger/domain/quick-sale.ts';
import { blankCheque, blankPayment, chequesTotal, needsBank, paymentEditForm, paymentEditRequest, paymentPreview, paymentRequest, paymentSummary } from '../web/modules/customer-ledger/domain/client-payment.ts';

const TODAY = '2026-12-14';
const MATERIALS = ['FERRO', 'COBRE MEL'];

function form(patch = {}) {
  const base = blankQuickSale('ANDERSON', TODAY);
  return {
    ...base,
    lines: [
      { ...blankLine(), material: 'ferro', quantity: '1.250,5', price: '1,30' },
      { ...blankLine(), material: 'cobre mel', quantity: '10', price: '42' },
    ],
    ...patch,
  };
}

test('venda rápida: total da carga, várias linhas e parcela única a receber', () => {
  const value = form();
  assert.equal(lineAmount(value.lines[0]), 1625.65);
  assert.equal(quickTotal(value), 2045.65);
  assert.equal(quickSaleProblem(value, MATERIALS, TODAY), '');
  const order = readyOrder(value, MATERIALS);
  assert.deepEqual(order.items.map((item) => [item.material, item.unit]), [['FERRO', 'kg'], ['COBRE MEL', 'kg']]);
  assert.deepEqual(order.installments.map((row) => [row.dueDate, row.amount, row.method, row.bank, row.received]), [[TODAY, '2045,65', '', '', false]]);
  assert.equal(order.client, 'ANDERSON');
  assert.equal(order.number, '');
});

test('venda rápida já recebida: data do dinheiro, forma e banco; dinheiro sem banco', () => {
  const paid = quickOrder(form({ received: true, receiptDate: '2026-12-13', method: 'PIX', bank: 'B1' }));
  assert.deepEqual(paid.installments.map((row) => [row.dueDate, row.method, row.bank, row.received]), [['2026-12-13', 'PIX', 'B1', true]]);
  const cash = quickOrder(form({ received: true, method: 'Dinheiro', bank: 'B1' }));
  assert.equal(cash.installments[0].bank, '');
  assert.equal(quickSaleProblem(form({ received: true, method: 'PIX', bank: '' }), MATERIALS, TODAY), 'Escolha o banco onde o dinheiro entrou.');
  assert.equal(quickSaleProblem(form({ received: true, method: 'Dinheiro', bank: '' }), MATERIALS, TODAY), '');
  assert.equal(quickSaleProblem(form({ received: true, receiptDate: '2026-12-15', bank: 'B1' }), MATERIALS, TODAY), 'A data do recebimento não pode ser depois de hoje.');
});

test('venda rápida recusa material fora do cadastro, linha sem peso ou preço e venda vazia', () => {
  const outside = form();
  outside.lines[0].material = 'LATINHA';
  assert.match(quickSaleProblem(outside, MATERIALS, TODAY), /LATINHA.*não está no cadastro/);
  const noWeight = form();
  noWeight.lines[1].quantity = '';
  assert.equal(quickSaleProblem(noWeight, MATERIALS, TODAY), 'Informe o peso (kg) da linha 2.');
  const noPrice = form();
  noPrice.lines[0].price = '0';
  assert.equal(quickSaleProblem(noPrice, MATERIALS, TODAY), 'Informe o preço por kg da linha 1.');
  assert.equal(quickSaleProblem(blankQuickSale('ANDERSON', TODAY), MATERIALS, TODAY), 'Informe pelo menos um material com peso e preço.');
  const blankExtra = form();
  blankExtra.lines.push(blankLine());
  assert.equal(quickSaleProblem(blankExtra, MATERIALS, TODAY), '', 'linha em branco no fim é ignorada');
});

test('receber pagamento: pedido ao servidor, valor em formato brasileiro e banco obrigatório', () => {
  const base = { ...blankPayment('ANDERSON', '', TODAY), amount: '1.600,50', bank: 'B1' };
  assert.deepEqual(paymentRequest(base, TODAY), { ok: true, payload: { client: 'ANDERSON', date: TODAY, method: 'PIX', bank: 'B1', amount: 1600.5 } });
  assert.equal(paymentRequest({ ...base, bank: '' }, TODAY).message, 'Escolha o banco onde o dinheiro entrou.');
  assert.deepEqual(paymentRequest({ ...base, bank: '', method: 'Dinheiro' }, TODAY).payload, { client: 'ANDERSON', date: TODAY, method: 'Dinheiro', amount: 1600.5 });
  assert.equal(paymentRequest({ ...base, amount: '' }, TODAY).message, 'Informe o valor recebido.');
  assert.equal(paymentRequest({ ...base, date: '2026-12-20' }, TODAY).message, 'A data do pagamento não pode ser depois de hoje.');
  assert.deepEqual(paymentRequest({ ...base, saleId: 'VD-2', amount: '' }, TODAY).payload, { client: 'ANDERSON', date: TODAY, method: 'PIX', bank: 'B1', saleId: 'VD-2' });
});

test('prévia e resumo do estorno', () => {
  const preview = paymentPreview({ client: 'ANDERSON', amount: 800, open: 1500, applied: 800, leftover: 0, key: 'k', allocations: [{ receivableId: 'A', number: 'V0039', open: 600, applied: 600, rest: 0 }, null] });
  assert.deepEqual([preview.allocations.length, preview.allocations[0].number, preview.key], [1, 'V0039', 'k']);
  const summary = paymentSummary(
    'FP1',
    [
      { clientPaymentId: 'FP1', status: 'Recebido', valor: 600, nf: 'V0039', dataReceb: '14/12/2026' },
      { clientPaymentId: 'FP1', status: 'Recebido', valor: 300, nf: 'V0039' },
      { clientPaymentId: 'FP2', status: 'Recebido', valor: 9 },
    ],
    { ANDERSON: [{ clientPaymentId: 'FP1', valor: 40, valorOriginal: 100 }] },
  );
  assert.deepEqual(summary, { id: 'FP1', date: '14/12/2026', amount: 1000, sales: ['V0039'], credit: 100, cheques: [] });
  const withCheques = paymentSummary('FP1', [], {}, { ANDERSON: [{ num: '850101', clientPaymentId: 'FP1' }, { num: '9', clientPaymentId: 'FP2' }] });
  assert.deepEqual(withCheques.cheques, ['850101']);
});

test('receber pagamento em cheque: sem banco, com número e valor de cada cheque, total pela soma', () => {
  const cheques = [
    { ...blankCheque(1), num: ' 850101 ', banco: 'Sicredi', valor: '1.000,00', bomPara: '2026-12-20' },
    { ...blankCheque(2), num: '850102', valor: '650' },
  ];
  const base = { ...blankPayment('ANDERSON', '', TODAY), method: 'Cheque', bank: 'B1', cheques };
  assert.equal(needsBank('Cheque'), false);
  assert.equal(chequesTotal(cheques), 1650);
  assert.deepEqual(paymentRequest(base, TODAY).payload, {
    client: 'ANDERSON',
    date: TODAY,
    method: 'Cheque',
    cheques: [
      { num: '850101', banco: 'Sicredi', valor: 1000, bomPara: '2026-12-20' },
      { num: '850102', banco: '', valor: 650, bomPara: '' },
    ],
  });
  assert.equal(paymentRequest({ ...base, cheques: [] }, TODAY).message, 'Adicione o cheque recebido: número e valor.');
  assert.equal(paymentRequest({ ...base, cheques: [{ ...cheques[0], num: '' }] }, TODAY).message, 'Preencha número e valor do cheque 1.');
  assert.deepEqual(paymentRequest({ ...base, saleId: 'VD-2' }, TODAY).payload.saleId, 'VD-2');
});

test('corrigir pagamento: valores atuais vêm das contas e do crédito; pedido só com o que mudou', () => {
  const receivables = [
    { id: 'A', cli: 'ANDERSON', nf: 'V0039', valor: 600, status: 'Recebido', dataReceb: '12/12/2026', forma: 'PIX', banco: 'Sicredi', bancoCod: 'B1', clientPaymentId: 'FP1' },
    { id: 'B', cli: 'ANDERSON', nf: 'V0045', valor: 400, status: 'Recebido', dataReceb: '12/12/2026', forma: 'PIX', banco: 'Sicredi', bancoCod: 'B1', clientPaymentId: 'FP1' },
    { id: 'C', cli: 'ANDERSON', nf: 'V0050', valor: 70, status: 'Pendente', forma: '—' },
  ];
  const advances = { ANDERSON: [{ cod: 'ADTC2', valor: 100, valorOriginal: 100, data: '12/12/2026', forma: 'PIX', bancoCod: 'B1', clientPaymentId: 'FP1' }] };
  const original = paymentEditForm('FP1', receivables, advances);
  assert.deepEqual(
    [original.client, original.amount, original.sales, original.credit, original.date, original.method, original.bank, original.cheques],
    ['ANDERSON', 1100, ['V0039', 'V0045'], 100, '2026-12-12', 'PIX', 'B1', []],
  );
  assert.equal(paymentEditRequest(original, original, TODAY).message, 'Nada foi mudado. Corrija a data, a forma, o banco ou os cheques.');
  assert.deepEqual(paymentEditRequest({ ...original, bank: 'B2' }, original, TODAY).payload, {
    action: 'payment-edit',
    paymentId: 'FP1',
    date: '2026-12-12',
    method: 'PIX',
    bank: 'B2',
  });
  assert.equal(paymentEditRequest({ ...original, bank: '' }, original, TODAY).message, 'Escolha o banco onde o dinheiro entrou.');
  assert.equal(paymentEditRequest({ ...original, method: 'Dinheiro', bank: '' }, original, TODAY).payload.bank, undefined);
  assert.equal(paymentEditRequest({ ...original, date: '2026-12-15' }, original, TODAY).ok, false);
  const onlyCredit = paymentEditForm('FP9', [], { TUPY: [{ cod: 'ADTC3', valor: 50, data: '10/12/2026', forma: 'TED', bancoCod: 'B2', clientPaymentId: 'FP9' }] });
  assert.deepEqual([onlyCredit.client, onlyCredit.amount, onlyCredit.date, onlyCredit.method, onlyCredit.bank], ['TUPY', 50, '2026-12-10', 'TED', 'B2']);
  assert.equal(paymentEditForm('FP0', receivables, advances), null);
});

test('corrigir pagamento em cheque: cheques do pagamento com valor fixo, sem banco', () => {
  const receivables = [{ id: 'A', cli: 'ANDERSON', nf: 'V0039', valor: 1600, status: 'Recebido', dataReceb: '14/12/2026', forma: 'Cheque', banco: '—', bancoCod: '', clientPaymentId: 'FP2' }];
  const cheques = {
    ANDERSON: [
      { num: '900', banco: 'Itaú', valor: 5 },
      { num: '501', banco: 'Sicredi', valor: 1000, bomPara: '20/12/2026', clientPaymentId: 'FP2' },
      { num: '502', banco: 'Sicredi', valor: 600, clientPaymentId: 'FP2' },
    ],
  };
  const original = paymentEditForm('FP2', receivables, {}, cheques);
  assert.equal(original.method, 'Cheque');
  assert.deepEqual(original.cheques.map((c) => [c.num, c.banco, c.valor, c.bomPara]), [
    ['501', 'Sicredi', '1.000,00', '2026-12-20'],
    ['502', 'Sicredi', '600,00', ''],
  ]);
  const fixed = { ...original, cheques: original.cheques.map((c) => (c.num === '501' ? { ...c, num: ' 511 ' } : c)) };
  assert.deepEqual(paymentEditRequest(fixed, original, TODAY).payload, {
    action: 'payment-edit',
    paymentId: 'FP2',
    date: '2026-12-14',
    method: 'Cheque',
    cheques: [
      { num: '511', banco: 'Sicredi', bomPara: '2026-12-20' },
      { num: '502', banco: 'Sicredi', bomPara: '' },
    ],
  });
  const blank = { ...original, cheques: original.cheques.map((c, i) => (i === 1 ? { ...c, num: '' } : c)) };
  assert.equal(paymentEditRequest(blank, original, TODAY).message, 'Preencha o número do cheque 2.');
});
