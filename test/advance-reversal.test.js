import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { finishedOrigins, restoreAdvances } from '../server/modules/payables/domain/advance-reversal.ts';

test('uso inteiro: volta a pendente, tira a marca da observação e o vínculo com a compra', () => {
  const ledger = [{ cod: 'A1', valor: 300, valorOriginal: 300, valorCompensado: 300, valorDisponivel: 0, status: 'Quitado', ticket: 'T1', obs: 'pix | Compensado em CP 10/11/2026' }];
  const { entries } = restoreAdvances(ledger, { data: '10/11/2026', adt: 300 }, 'T1');
  assert.deepEqual(entries, [{ cod: 'A1', valor: 300, valorOriginal: 300, valorCompensado: 0, valorDisponivel: 300, status: 'Pendente', ticket: '', obs: 'pix' }]);
  assert.equal(ledger[0].status, 'Quitado', 'não altera a lista recebida');
});

test('uso parcial: devolve o valor ao adiantamento de origem, apaga a parte dividida e solta o ticket de origem', () => {
  const ledger = [
    { cod: 'A2', valor: 700, valorOriginal: 1000, valorCompensado: 300, status: 'Pendente', ticket: '', ticketOrigem: 'T2' },
    { cod: 'S1', valor: 300, status: 'Quitado', ticket: 'T2', origem: 'compensacao_cp', adiantamentoOrigem: 'A2', data: '10/11/2026' },
    { cod: 'OUTRO', valor: 50, status: 'Pendente' },
  ];
  const { entries } = restoreAdvances(ledger, { data: '10/11/2026', adt: 300 }, 'T2');
  assert.deepEqual(entries.map((row) => [row.cod, row.valor, row.valorCompensado, row.status, row.ticket, 'ticketOrigem' in row]), [
    ['A2', 1000, 0, 'Pendente', '', false],
    ['OUTRO', 50, undefined, 'Pendente', undefined, false],
  ]);
});

test('registro exato do pagamento (adtUsos) tem prioridade sobre a busca pela data', () => {
  const ledger = [
    { cod: 'A3', valor: 200, valorCompensado: 200, status: 'Quitado', ticket: 'T3', obs: 'Compensado em CP 10/11/2026' },
    { cod: 'A4', valor: 100, valorCompensado: 100, status: 'Quitado', ticket: 'T3', obs: 'Compensado em CP 10/11/2026' },
  ];
  const { entries } = restoreAdvances(ledger, { data: '10/11/2026', adt: 100, adtUsos: [{ cod: 'A4', valor: 100 }] }, 'T3');
  assert.deepEqual(entries.map((row) => row.status), ['Quitado', 'Pendente']);
  assert.match(restoreAdvances(ledger, { data: '10/11/2026', adt: 100 }, 'T3').problem, /identificar com segurança/, 'sem registro, dois pagamentos no mesmo dia não batem');
});

test('recusa quando não acha, quando o valor não bate ou quando o adiantamento foi usado de novo', () => {
  assert.match(restoreAdvances([], { data: '10/11/2026', adt: 50 }, 'T4').problem, /identificar com segurança/);
  const reused = [
    { cod: 'A5', valor: 700, valorCompensado: 1000, status: 'Quitado', ticket: 'T9' },
    { cod: 'S2', valor: 300, status: 'Quitado', ticket: 'T5', origem: 'compensacao_cp', adiantamentoOrigem: 'A5', data: '10/11/2026' },
  ];
  assert.match(restoreAdvances(reused, { data: '10/11/2026', adt: 300 }, 'T5').problem, /foi usado depois na compra T9/);
  assert.match(restoreAdvances(reused, { data: '10/11/2026', adt: 300 }, 'T5').problem, /Desfaça primeiro o uso na compra T9/);
  const refunded = [
    { cod: 'A6', data: '19/11/2026', valor: 5955.3, valorOriginal: 15000, valorDevolvido: 5955.3, status: 'Quitado' },
    { cod: 'S3', valor: 9044.7, status: 'Quitado', ticket: 'T206', origem: 'compensacao_cp', adiantamentoOrigem: 'A6', data: '19/11/2026' },
  ];
  assert.match(restoreAdvances(refunded, { data: '19/11/2026', adt: 9044.7, adtUsos: [{ cod: 'A6', parcial: 'S3', valor: 9044.7 }] }, 'T206').problem, /de 19\/11\/2026 foi devolvido pelo fornecedor\. Desfaça primeiro a devolução na ficha do fornecedor/);
  assert.deepEqual(restoreAdvances([{ cod: 'X' }], { adt: 0 }, 'T6').entries, [{ cod: 'X' }]);
});

test('tela: 🕒 permite excluir pagamento com adiantamento e atualiza os adiantamentos; exclusão de compra ignora banco gravado e estornos', () => {
  const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
  assert.doesNotMatch(core, /Este pagamento usou adiantamento/);
  assert.match(core, /ADT_POR_FORN\[result\.fornCod\]=result\.advanceEntries/);
  assert.match(readFileSync(new URL('../web/modules/payables/ui/PaymentDialogs.tsx', import.meta.url), 'utf8'), /voltam para o adiantamento do fornecedor/);
  const remove = readFileSync(new URL('../server/modules/purchases/application/delete-purchase-order.ts', import.meta.url), 'utf8');
  assert.match(remove, /return Boolean\(payable\.dataPgto \|\| payable\.movBancoIdCP\);/);
  assert.match(remove, /operation\.kind === 'reversal' \? -1 : 1/);
  assert.doesNotMatch(remove, /hasTicketRef\(paymentOps/);
});

test('resto usado depois por outro pagamento: o uso posterior vira parte e o valor desfeito volta livre (T3432/T3478)', () => {
  const ledger = [
    { cod: 'ADTMXOL019U7B4F87BD', data: '15/12/2026', valor: 29033, valorOriginal: 40000.36, valorCompensado: 40000.36, status: 'Quitado', ticket: 'T3478', obs: 'Compensado em CP 15/12/2026', forma: 'PIX', bancoCod: 'BC-001', bancoNome: 'sicredi manuela' },
    { cod: 'ADTmxp3w4haff70f827', data: '15/12/2026', valor: 10967.36, status: 'Quitado', ticket: 'T3432', origem: 'compensacao_cp', adiantamentoOrigem: 'ADTMXOL019U7B4F87BD' },
    { cod: 'ADTMXN87VSL94A64DC1', data: '11/12/2026', valor: 99999.94, valorOriginal: 100000, valorCompensado: 100000, status: 'Quitado', ticket: 'T3432', obs: 'Compensado em CP 15/12/2026' },
  ];
  const payment = { data: '15/12/2026', adt: 110967.3, adtUsos: [{ cod: 'ADTMXN87VSL94A64DC1', valor: 99999.94 }, { cod: 'ADTMXOL019U7B4F87BD', parcial: 'ADTmxp3w4haff70f827', valor: 10967.36 }] };
  assert.deepEqual(finishedOrigins(ledger, payment, 'T3432').map((row) => row.cod), ['ADTMXOL019U7B4F87BD']);
  assert.match(restoreAdvances(ledger, payment, 'T3432').problem, /usado depois na compra T3478/);
  const later = new Map([['ADTMXOL019U7B4F87BD', { ticket: 'T3478', date: '15/12/2026', split: 'ADTnovo' }]]);
  const { entries } = restoreAdvances(ledger, payment, 'T3432', later);
  const byCod = Object.fromEntries(entries.map((row) => [row.cod, row]));
  assert.deepEqual(
    [byCod.ADTMXOL019U7B4F87BD.status, byCod.ADTMXOL019U7B4F87BD.valor, byCod.ADTMXOL019U7B4F87BD.valorCompensado, byCod.ADTMXOL019U7B4F87BD.ticket, byCod.ADTMXOL019U7B4F87BD.obs],
    ['Pendente', 10967.36, 29033, '', ''],
  );
  assert.deepEqual(
    [byCod.ADTnovo.valor, byCod.ADTnovo.status, byCod.ADTnovo.ticket, byCod.ADTnovo.origem, byCod.ADTnovo.adiantamentoOrigem, byCod.ADTnovo.data, byCod.ADTnovo.bancoCod],
    [29033, 'Quitado', 'T3478', 'compensacao_cp', 'ADTMXOL019U7B4F87BD', '15/12/2026', 'BC-001'],
  );
  assert.equal(byCod.ADTmxp3w4haff70f827, undefined);
  assert.deepEqual([byCod.ADTMXN87VSL94A64DC1.status, byCod.ADTMXN87VSL94A64DC1.valor, byCod.ADTMXN87VSL94A64DC1.ticket], ['Pendente', 99999.94, '']);
  const original = entries.filter((row) => row.cod === 'ADTMXOL019U7B4F87BD' || row.adiantamentoOrigem === 'ADTMXOL019U7B4F87BD');
  assert.equal(original.reduce((sum, row) => sum + Math.round(row.valor * 100), 0), 4000036, 'saldo + parte = valor original');
  assert.equal(ledger[0].status, 'Quitado', 'não altera a lista recebida');
});
