import test from 'node:test';
import assert from 'node:assert/strict';
import { wrongYear } from '../server/shared/domain/dates.ts';
import { blankOrder, validateOrder } from '../server/modules/sales/domain/sale-order.ts';
import { normalizeInstallments } from '../server/modules/purchases/domain/installments.ts';
import { cleanPayableFields } from '../server/modules/payables/domain/payable-rules.ts';
import { cleanCheques, cleanFields } from '../server/modules/receivables/domain/receivable-rules.ts';
import { cleanAccount, cleanEntry } from '../server/modules/banking/domain/bank-ledger-rules.ts';

test('ano fora de 2000 a 2099 vira mensagem com o campo e o ano; data certa ou vazia passa', () => {
  assert.equal(wrongYear('0202-09-06', 'A data'), 'A data está com o ano 0202. Confira a data.');
  assert.equal(wrongYear('06/09/2206', 'O vencimento'), 'O vencimento está com o ano 2206. Confira a data.');
  assert.equal(wrongYear('2026-09-06', 'A data'), '');
  assert.equal(wrongYear('', 'A data'), '');
});

test('venda: data da venda e data da parcela com ano errado são recusadas', () => {
  const blank = blankOrder('2026-11-12');
  const order = {
    ...blank,
    client: 'GERDAU',
    items: [{ ...blank.items[0], material: 'FERRO', quantity: '10', price: '1' }],
    installments: [{ key: 'p1', receivableId: '', dueDate: '2026-12-12', amount: '10', method: 'Boleto', bank: '', received: false, notes: '' }],
  };
  assert.equal(validateOrder(order, []), '');
  assert.equal(validateOrder({ ...order, date: '0202-11-12' }, []), 'A data da venda está com o ano 0202. Confira a data.');
  assert.equal(
    validateOrder({ ...order, installments: [{ ...order.installments[0], dueDate: '0202-12-12' }] }, []),
    'A data da parcela 1 está com o ano 0202. Confira a data.',
  );
});

test('compra, conta a pagar, conta a receber e extrato recusam ano errado', () => {
  assert.throws(
    () => normalizeInstallments([{ vencimento: '0202-12-08', forma: 'PIX' }], { balanceCents: 100_000, purchaseDate: '2026-11-08', defaultDueDate: '2026-11-08' }),
    (error) => error.code === 'INVALID_INSTALLMENT_DATE' && error.message === 'O vencimento da parcela 1 está com o ano 0202. Confira a data.',
  );
  assert.equal(cleanPayableFields({ venc: '2206-12-01' }, false).problem.message, 'O vencimento está com o ano 2206. Confira a data.');
  assert.equal(cleanFields({ venc: '0202-12-01' }, false).problem.message, 'O vencimento está com o ano 0202. Confira a data.');
  assert.equal(cleanCheques([{ num: '10', valor: '100', bomPara: '0202-12-01' }]).problem.message, 'O "bom para" do cheque 1 está com o ano 0202. Confira a data.');
  assert.equal(cleanEntry({ data: '0202-12-01' }, false).problem.message, 'A data do lançamento está com o ano 0202. Confira a data.');
  assert.equal(cleanAccount({ criadoEm: '0202-12-01' }, false).problem.message, 'A data do saldo inicial está com o ano 0202. Confira a data.');
  assert.equal(cleanEntry({ data: '2026-12-01' }, false).problem, null);
});
