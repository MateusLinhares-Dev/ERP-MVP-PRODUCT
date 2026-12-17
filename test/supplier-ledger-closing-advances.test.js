import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceClosingSplit as split,
  closingAdvanceUses,
  supplierLedger,
} from '../web/modules/supplier-ledger/domain/ledger.ts';

const total = (parts, result) =>
  Math.round((parts.concat(result.slices).reduce((sum, part) => sum + part.valor, 0) + result.rest) * 100) / 100;

const input = (extra) => ({
  supplier: { cod: 'F1', nome: 'FORNECEDOR' },
  debt: null,
  purchases: [],
  advances: [],
  cheques: [],
  chequeRefs: [],
  payables: [],
  closingPurchases: [],
  canPay: true,
  serverPurchases: false,
  ...extra,
});

test('ficha: parte do adiantamento usada no fechamento vira linha própria e o saldo fecha com o valor pago', () => {
  const uses = closingAdvanceUses([
    { ticket: 'T1421', dataCompra: '2026-11-26', reciboFinanceiro: { adiantamentos: [{ cod: 'A1', valorAplicado: 32040.2 }] } },
    { ticket: 'T999', reciboFinanceiro: { adiantamentos: [{ cod: 'A1', valorAplicado: 0 }] } },
  ]);
  const advance = { cod: 'A1', valor: 14090.78, valorOriginal: 90000, status: 'Pendente', forma: 'PIX' };
  const parts = [{ valor: 30653.18 }, { valor: 13215.84 }];
  const result = split(advance, parts, uses.get('A1'));
  assert.equal(result.rest, 14090.78);
  assert.equal(result.slices.length, 1);
  assert.equal(result.slices[0].ticket, 'T1421');
  assert.equal(result.slices[0].valor, 32040.2);
  assert.equal(result.slices[0].data, '2026-11-26');
  assert.equal(result.slices[0].fechamento, true);
  assert.equal(total(parts, result), 90000);
});

test('ficha: adiantamento que terminou no fechamento mostra o último pedaço na própria linha', () => {
  const advance = { cod: 'B1', valor: 7775.07, valorOriginal: 7775.07, status: 'Quitado', ticket: 'T937' };
  const parts = [{ valor: 2002.91 }];
  const result = split(advance, parts, [{ ticket: 'T937', valor: 5772.16, data: '' }]);
  assert.equal(result.slices.length, 0);
  assert.equal(result.rest, 5772.16);
  assert.equal(total(parts, result), 7775.07);

  const whole = split({ cod: 'C1', valor: 8321, valorOriginal: 8321, status: 'Quitado', ticket: 'T1117' }, [], [{ ticket: 'T1117', valor: 8321 }]);
  assert.equal(whole.slices.length, 0);
  assert.equal(whole.rest, 8321);
});

test('ficha: sem uso no fechamento ou com dado que não fecha, a linha continua com o valor gravado', () => {
  const plain = split({ cod: 'D1', valor: 500, valorOriginal: 1000, status: 'Pendente' }, [{ valor: 500 }], []);
  assert.deepEqual({ rest: plain.rest, slices: plain.slices.length }, { rest: 500, slices: 0 });
  const broken = split({ cod: 'D2', valor: 300, valorOriginal: 400, status: 'Pendente' }, [{ valor: 200 }], [{ ticket: 'T1', valor: 500 }]);
  assert.deepEqual({ rest: broken.rest, slices: broken.slices.length }, { rest: 300, slices: 0 });
});

test('ficha: linha de uso no fechamento não tem editar nem excluir e o total pago usa o valor da linha', () => {
  const view = supplierLedger(
    input({
      purchases: [{ ticket: 'T1421', data: '2026-11-26', status: 'Pago', totalGeral: 32040.2, saldoPagar: 0 }],
      advances: [{ cod: 'A1', data: '2026-11-20', valor: 7959.8, valorOriginal: 40000, status: 'Pendente', forma: 'PIX' }],
      closingPurchases: [
        { ticket: 'T1421', dataCompra: '2026-11-26', reciboFinanceiro: { adiantamentos: [{ cod: 'A1', valorAplicado: 32040.2 }] } },
      ],
    }),
  );
  const slice = view.rows.find((row) => row.title.startsWith('Parte do adiantamento A1'));
  assert.ok(slice);
  assert.equal(slice.amount, 32040.2);
  assert.match(slice.detail, /Usada no fechamento da compra em 26\/11\/2026/);
  assert.deepEqual(slice.actions, {});
  const main = view.rows.find((row) => row.title.startsWith('Adiantamento (A1)'));
  assert.equal(main.amount, 7959.8);
  assert.match(main.detail, /Valor total R\$ 40\.000,00: R\$ 32\.040,20 no Ticket T1421, R\$ 7\.959,80 ainda livre/);
  assert.deepEqual(Object.keys(main.actions).sort(), ['edit', 'remove', 'returned']);
  assert.equal(view.kpis.paid, 40000);
  assert.equal(view.kpis.balance, -7959.8);
});

test('ficha: adiantamento com devolução parcial não tem editar nem excluir (desfazer fica na linha da devolução)', () => {
  const view = supplierLedger(
    input({
      advances: [
        { cod: 'A2', data: '2026-11-10', valor: 700, valorOriginal: 1000, status: 'Pendente', forma: 'PIX' },
        { cod: 'A2-D', data: '2026-11-12', valor: 300, origem: 'devolucao', adiantamentoOrigem: 'A2', valorDevolvido: 300, dataDevolucao: '2026-11-12', bancoDevolucaoNome: 'sicredi' },
      ],
    }),
  );
  const main = view.rows.find((row) => row.title.startsWith('Adiantamento (A2)'));
  assert.deepEqual(main.actions, { returned: 'A2' });
  const part = view.rows.find((row) => row.title.includes('devolvida pelo fornecedor'));
  assert.deepEqual(part.actions, {});
  const back = view.rows.find((row) => row.kind === 'devolucao_adt');
  assert.deepEqual(back.actions, { undoReturn: 'A2-D' });
  assert.equal(back.title, 'Devolução do adiantamento A2');
  assert.equal(back.detail, 'O fornecedor devolveu R$ 300,00 em 12/11/2026 | sicredi');
  assert.equal(back.debit, true);
});
