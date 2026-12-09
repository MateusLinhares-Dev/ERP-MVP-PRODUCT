import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');

function receiptText(ticket, advances) {
  const start = core.indexOf('function _reciboAdtPendenteAgora(');
  const end = core.indexOf('function _adtDescontadosRowsHtml(', start);
  const ctx = {
    ADT_POR_FORN: structuredClone(advances),
    CHEQUES_POR_FORN: {},
    _numFinito: (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d),
    _r2: (v) => Math.round(Number(v) * 100) / 100,
    _compraAdiantamentoAplicado: (tk) => Number(tk.adiantamento || 0),
    fmtDate: (v) => String(v || ''),
  };
  runInNewContext(core.slice(start, end) + '\nthis.texto=_abatimentosReciboTexto;this.html=_abatimentosReciboRowsHtml;', ctx);
  const fmt = (v) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
  return { text: ctx.texto(ticket, fmt), html: ctx.html(ticket, fmt) };
}

test('canhoto antigo: adiantamento já quitado depois ou excluído não aparece como "não quitado" (T3062)', () => {
  const ticket = { ticket: 'T3062', fornecedorCod: 'F661', adiantamento: 0, reciboFinanceiro: { versao: 2, total: 0, adiantamentos: [
    { cod: 'A50', data: '03/12/2026', forma: 'PIX', valorOriginal: 50000, valorAplicado: 0, valorPendente: 50000 },
    { cod: 'A100', data: '03/12/2026', forma: 'PIX', valorOriginal: 100000, valorAplicado: 0, valorPendente: 100000 },
    { cod: 'A100-EXCLUIDO', data: '08/12/2026', forma: 'PIX', valorOriginal: 100000, valorAplicado: 0, valorPendente: 100000 }] } };
  const advances = { F661: [
    { cod: 'A50', status: 'Quitado', valor: 50000, valorOriginal: 50000, valorCompensado: 50000, ticket: 'T3062' },
    { cod: 'A100', status: 'Quitado', valor: 100000, valorOriginal: 100000, valorCompensado: 100000, ticket: 'T3062' }] };
  const { text, html } = receiptText(ticket, advances);
  assert.doesNotMatch(text, /não quitado/);
  assert.doesNotMatch(html, /não quitado/);
});

test('canhoto antigo: adiantamento ainda pendente aparece com o que sobra hoje', () => {
  const ticket = { ticket: 'T2763', fornecedorCod: 'F619', adiantamento: 0, reciboFinanceiro: { versao: 2, total: 0, adiantamentos: [
    { cod: 'A91', data: '03/12/2026', forma: 'Cheque', valorOriginal: 91038.38, valorAplicado: 0, valorPendente: 91038.38 },
    { cod: 'A10', data: '04/12/2026', forma: 'PIX', valorOriginal: 10000, valorAplicado: 6000, valorPendente: 4000 }] } };
  const advances = { F619: { a: { cod: 'A91', status: 'Pendente', valor: 83075.5, valorOriginal: 91038.38 }, b: { cod: 'A10', status: 'Pendente', valor: 4000, valorOriginal: 10000, valorCompensado: 6000 } } };
  const { text } = receiptText(ticket, advances);
  assert.match(text, /Adiantamento não quitado – 03\/12\/2026 \(Cheque\) – A91: R\$ 83\.075,50/);
  assert.match(text, /↳ Adiantamento 04\/12\/2026 \(PIX\) – A10: R\$ 6\.000,00/);
  assert.match(text, /Adiantamento não quitado – 04\/12\/2026 \(PIX\) – A10: R\$ 4\.000,00/);
  const semLista = receiptText(ticket, {}).text;
  assert.doesNotMatch(semLista, /não quitado/, 'sem a lista de adiantamentos não dá para afirmar o que está em aberto');
  assert.match(semLista, /↳ Adiantamento 04\/12\/2026 \(PIX\) – A10: R\$ 6\.000,00/, 'o que foi abatido no fechamento continua aparecendo');
});
