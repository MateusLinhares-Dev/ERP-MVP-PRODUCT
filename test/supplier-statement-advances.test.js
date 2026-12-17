import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as ReactModule from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { advanceHistory } from '../web/modules/advance-list/domain/advance-list.ts';
import { AdvanceHistory } from '../web/modules/advance-list/ui/AdvanceHistory.tsx';

globalThis.React ??= ReactModule;

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');

const slice = (start, end) => {
  const from = core.indexOf(start);
  assert.ok(from >= 0, start);
  return core.slice(from, core.indexOf(end, from));
};

function helpers() {
  const ctx = {};
  runInNewContext(
    slice('function _numFinito(', '\n') +
      '\n' +
      slice('function _r2(', '\n') +
      '\n' +
      slice('function _adtOrigemCod(', 'function onCanhotFornChange('),
    ctx,
  );
  return ctx;
}

const fmt = (v) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

test('extrato do fornecedor: adiantamento usado numa compra e quitado depois em Contas a Pagar entra pelo valor original (SERJAO)', () => {
  const h = helpers();
  const lista = [
    { cod: 'ADTMWM3XD6170F55C97', data: '18/11/2026', valor: 63664.05, valorOriginal: 117900.8, valorCompensado: 117900.8, status: 'Quitado', forma: 'Cheque', obs: 'Compensado em CP 26/11/2026' },
    { cod: 'ADTmwxkkl6rec1757fb', data: '26/11/2026', valor: 54236.75, status: 'Quitado', forma: 'Cheque', origem: 'compensacao_cp', adiantamentoOrigem: 'ADTMWM3XD6170F55C97', ticket: 'T489' },
    { cod: 'ADTMX7O06EH5CEEAAFF', data: '03/12/2026', valor: 55072.52, valorOriginal: 110515.32, valorCompensado: 110515.32, status: 'Quitado', forma: 'Cheque de Terceiro', obs: 'Compensado em CP 15/12/2026' },
    { cod: 'ADTMWP6O9JK65658DDF', data: '17/11/2026', valor: 22359.9, valorOriginal: 22359.9, valorCompensado: 22359.9, status: 'Quitado', forma: 'TED', ticket: 'T489' },
  ];
  const linhas = h._adtListaExtrato(lista);
  assert.deepEqual(linhas.map((a) => [a.cod, a.valor]), [
    ['ADTMWM3XD6170F55C97', 117900.8],
    ['ADTMX7O06EH5CEEAAFF', 110515.32],
    ['ADTMWP6O9JK65658DDF', 22359.9],
  ]);
  const tot = h._adtTotaisExtrato(linhas);
  assert.equal(tot.total, 250776.02);
  assert.equal(tot.pendente, 0);
  assert.equal(tot.quitado, 250776.02);
  assert.equal(lista[0].valor, 63664.05, 'não altera o registro guardado');
});

test('extrato do fornecedor: parte compensada em Contas a Pagar não soma de novo quando a compra fecha o adiantamento (F104)', () => {
  const h = helpers();
  const lista = [
    { cod: 'ADTMXD4Q49KDC153DBA', valor: 40000, valorOriginal: 40000, valorCompensado: 40000, status: 'Quitado', ticket: 'T2881', forma: 'PIX' },
    { cod: 'ADTmxd4yc271f13b874', valor: 23892.58, status: 'Quitado', ticket: 'T2562', origem: 'compensacao_cp', adiantamentoOrigem: 'ADTMXD4Q49KDC153DBA', forma: 'PIX' },
  ];
  const tot = h._adtTotaisExtrato(h._adtListaExtrato(lista));
  assert.equal(tot.total, 40000);
});

test('extrato do fornecedor: pendente é o saldo que falta usar, devolução sai do total, crédito continua à parte', () => {
  const h = helpers();
  const lista = [
    { cod: 'ADTMWOX8GUF4D88BC51', valor: 945, valorOriginal: 9022, valorCompensado: 8077, status: 'Pendente', forma: 'PIX' },
    { cod: 'ADTMXHG1HBO6C948D71', valor: 2998.34, valorOriginal: 7958.8, valorCompensado: 4960.46, valorDevolvido: 2998.34, status: 'Quitado', forma: 'PIX' },
    { cod: 'ADTmxhg314fc9ba6e57', valor: 4960.46, status: 'Quitado', origem: 'compensacao_cp', adiantamentoOrigem: 'ADTMXHG1HBO6C948D71', forma: 'PIX' },
    { cod: 'ADTANTIGO1', valor: 600, status: 'Pendente', forma: 'PIX' },
    { cod: 'ADTANTIGO2', valor: 400, status: 'Quitado', forma: 'PIX', obs: 'Quitação parcial de ADTANTIGO1' },
    { cod: 'CRED1', valor: 300, status: 'Pendente', forma: 'Crédito' },
  ];
  const linhas = h._adtListaExtrato(lista);
  assert.deepEqual(linhas.map((a) => [a.cod, a.valor]), [
    ['ADTMWOX8GUF4D88BC51', 9022],
    ['ADTMXHG1HBO6C948D71', 4960.46],
    ['ADTANTIGO1', 1000],
    ['CRED1', 300],
  ]);
  const tot = h._adtTotaisExtrato(linhas);
  assert.equal(tot.total, 14982.46);
  assert.equal(tot.pendente, 1545);
  assert.equal(tot.quitado, 13437.46);
  assert.equal(tot.credito, 300);
  assert.equal(h._adtSaldoTxt(linhas[0], fmt), ' (saldo R$ 945,00)');
  assert.equal(h._adtSaldoTxt(linhas[1], fmt), '');
  assert.equal(h._adtSaldoTxt(linhas[3], fmt), '');
});

test('extrato do fornecedor filtrado por período: parte compensada dentro do período não aparece sozinha quando o adiantamento é de antes', () => {
  const h = helpers();
  const todos = [
    { cod: 'R1', data: '01/11/2026', valor: 30, valorOriginal: 100, valorCompensado: 70, status: 'Pendente' },
    { cod: 'P1', data: '05/12/2026', valor: 70, status: 'Quitado', origem: 'compensacao_cp', adiantamentoOrigem: 'R1' },
    { cod: 'R2', data: '06/12/2026', valor: 50, status: 'Pendente' },
  ];
  const doPeriodo = todos.filter((a) => a.data.endsWith('/12/2026'));
  const linhas = h._adtListaExtrato(doPeriodo, todos);
  assert.deepEqual(linhas.map((a) => a.cod), ['R2']);
  assert.equal(h._adtTotaisExtrato(linhas).total, 50);
});

test('todas as telas do Canhoto (quadro, período, extrato, ficha, WhatsApp e impressão) usam a mesma soma', () => {
  for (const name of ['onCanhotFornChange', 'gerarExtrato', 'imprimirExtrato', 'filtrarPeriodo', 'gerarFichaAdiantamentos', 'getMsgAdiantamentos', 'imprimirFichaAdiantamentos']) {
    const from = core.indexOf('function ' + name + '(');
    assert.ok(from >= 0, name);
    const body = core.slice(from, core.indexOf('\nfunction ', from + 10));
    assert.match(body, /_adtListaExtrato\(/, name);
    assert.match(body, /_adtTotaisExtrato\(/, name);
    assert.doesNotMatch(body, /\.reduce\(\(s,a\)=>s\+Number\(a\.valor\),0\)/, name);
  }
  const msgExtrato = core.slice(core.indexOf('function gerarExtrato('), core.indexOf('function imprimirExtrato('));
  assert.equal((msgExtrato.match(/_adtListaExtrato\(/g) || []).length, 2);
});

test('adiantamentos de cliente: "Total Recebido" soma o valor original, e a linha pendente mostra o saldo da sobra', () => {
  const els = {};
  const el = (id) => (els[id] = els[id] || { id, innerHTML: '', textContent: '' });
  const ctx = {
    document: { getElementById: el },
    fmtDate: (d) => d,
    esc: (v) => String(v),
    _jsArg: (v) => JSON.stringify(v),
    ADT_CLI: {
      ACME: [
        { cod: 'ADTC1', data: '01/12/2026', valor: 300, valorOriginal: 1000, status: 'Pendente', usos: [{ venda: 'V1', valor: 700 }] },
        { cod: 'ADTC2', data: '02/12/2026', valor: 200, valorOriginal: 500, status: 'Quitado', usos: [{ venda: 'V1', valor: 300 }, { venda: 'V2', valor: 200 }] },
        { cod: 'ADTC3', data: '03/12/2026', valor: 150, status: 'Pendente' },
      ],
    },
  };
  runInNewContext(
    slice('function _numFinito(', '\n') + '\n' + slice('function _fcAdtValor(', '\n') + '\n' + slice('function renderAdtCli(', '\nfunction ') + '\nrenderAdtCli();',
    ctx,
  );
  assert.equal(els['adtcli-kpi-total'].textContent, 'R$ ' + (1650).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const html = els['tb-adtcli-list'].innerHTML;
  assert.match(html, /R\$ 1\.000,00 <span[^>]*>\(saldo R\$ 300,00\)<\/span>/);
  assert.match(html, /R\$ 500,00<\/td>/);
  assert.match(html, /R\$ 150,00<\/td>/);
});

test('aba Adiantamentos, Histórico: total por fornecedor e cards por banco somam o valor original, sem somar de novo a parte compensada', () => {
  const all = [
    { cod: 'ADTMWM3XD6170F55C97', data: '18/11/2026', valor: 63664.05, valorOriginal: 117900.8, status: 'Quitado', forma: 'Cheque', bancoNome: 'SICOOB', fornNome: 'SERJAO', fornCod: 'F243' },
    { cod: 'ADTmwxkkl6rec1757fb', data: '26/11/2026', valor: 54236.75, status: 'Quitado', forma: 'Cheque', origem: 'compensacao_cp', adiantamentoOrigem: 'ADTMWM3XD6170F55C97', bancoNome: 'SICOOB', fornNome: 'SERJAO', fornCod: 'F243' },
    { cod: 'ADTMX7O06EH5CEEAAFF', data: '03/12/2026', valor: 55072.52, valorOriginal: 110515.32, status: 'Quitado', forma: 'Cheque de Terceiro', bancoNome: 'SICOOB', fornNome: 'SERJAO', fornCod: 'F243' },
    { cod: 'ADTMWNX8GSRAD91F750', data: '19/11/2026', valor: 5955.3, valorOriginal: 15000, valorDevolvido: 5955.3, status: 'Quitado', forma: 'PIX', bancoNome: 'BRADESCO', fornNome: 'JEFERSON', fornCod: 'F679' },
    { cod: 'ADTmwnx8qzfdd7a2c6b', data: '19/11/2026', valor: 9044.7, status: 'Quitado', forma: 'PIX', origem: 'compensacao_cp', adiantamentoOrigem: 'ADTMWNX8GSRAD91F750', bancoNome: 'BRADESCO', fornNome: 'JEFERSON', fornCod: 'F679' },
    { cod: 'ADTP1', data: '10/12/2026', valor: 400, valorOriginal: 1000, status: 'Pendente', forma: 'PIX', bancoNome: 'BRADESCO', fornNome: 'CICLO', fornCod: 'F619' },
  ];
  const history = advanceHistory(all, {});
  const line = (name) => history.suppliers.find((row) => row.name === name);
  assert.deepEqual(line('SERJAO'), { name: 'SERJAO', pending: 0, settled: 228416.12, total: 228416.12 });
  assert.deepEqual(line('JEFERSON'), { name: 'JEFERSON', pending: 0, settled: 9044.7, total: 9044.7 });
  assert.deepEqual(line('CICLO'), { name: 'CICLO', pending: 400, settled: 600, total: 1000 });
  assert.equal(history.pending, 400);
  assert.equal(history.settled, 238060.82);
  const html = renderToStaticMarkup(ReactModule.createElement(AdvanceHistory, { history, empty: false }));
  assert.match(html, /<td>TOTAL<\/td><td class="erp-adt-num">R\$ 400,00<\/td><td class="erp-adt-num">R\$ 238\.060,82<\/td><td class="erp-adt-num">R\$ 238\.460,82<\/td>/);
  assert.doesNotMatch(html, /54\.236,75/);
  assert.match(html, /⏳ Pendente: R\$ 400,00/);
  assert.match(html, /R\$ 1\.000,00 \(saldo R\$ 400,00\)/);
  assert.match(html, /✅ Quitados: R\$ 228\.416,12 \(2\)/);
  assert.match(html, /✅ Quitados: R\$ 9\.044,70 \(1\)/);
  const sicoob = history.banks.find((card) => card.label === 'Sicoob');
  assert.equal(sicoob.settledTotal, 228416.12);
  assert.equal(sicoob.settled.length, 2);
  const bradesco = history.banks.find((card) => card.label === 'Bradesco');
  assert.equal(bradesco.settledTotal, 9044.7);
  assert.equal(bradesco.pendingTotal, 400);
  assert.equal(history.banks[0].label, 'Bradesco');
  assert.equal(all.find((a) => a.cod === 'ADTMWM3XD6170F55C97').valor, 63664.05, 'não altera o registro guardado');
});
