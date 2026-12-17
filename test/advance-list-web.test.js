import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ReactModule from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  advanceKpis,
  advanceRows,
  bankKey,
  bankLabel,
  filterAdvances,
} from '../web/modules/advance-list/domain/advance-list.ts';
import { AdvanceList } from '../web/modules/advance-list/ui/AdvanceList.tsx';

globalThis.React ??= ReactModule;
const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const port = { edit() {}, remove() {}, setCompany() {} };

const many = () => {
  const source = { F1: [], F2: [] };
  for (let day = 1; day <= 60; day++)
    source.F1.push({ cod: `A${day}`, data: `2026-11-${String((day % 28) + 1).padStart(2, '0')}`, valor: day, status: 'Quitado', forma: 'PIX', bancoNome: 'itau manuela' });
  source.F2.push({ cod: 'C1', data: '01/10/2026', valor: 500, status: 'Pendente', forma: 'PIX', bancoNome: 'sicredi manuela', obs: 'carga de cobre' });
  source.F2.push({ cod: 'C2', data: '02/10/2026', valor: 9, origem: 'compra_inline', status: 'Quitado' });
  return advanceRows(source, { F1: 'GAUCHO', F2: 'JOÃO ELIAS STRESSER' });
};

test('lista de adiantamentos: tira pagamento da carga, ordena por data (ISO e DD/MM/AAAA) e usa o nome do fornecedor', () => {
  const rows = many();
  assert.equal(rows.length, 61);
  assert.ok(!rows.some((row) => row.cod === 'C2'));
  assert.equal(rows.at(-1).cod, 'C1');
  assert.equal(rows.at(-1).fornNome, 'JOÃO ELIAS STRESSER');
  assert.equal(advanceRows({ F9: [{ cod: 'X', data: '2026-01-01' }] }, {})[0].fornNome, 'F9');
  assert.deepEqual(advanceKpis(rows), { open: 500, pending: 1, settled: 60 });
});

test('lista de adiantamentos: a busca procura na lista toda, não só na página aberta (CRIZAN sumia na produção)', () => {
  const rows = many();
  const found = filterAdvances(rows, 'joao elias', '');
  assert.deepEqual(found.map((row) => row.cod), ['C1']);
  assert.deepEqual(filterAdvances(rows, 'COBRE', '').map((row) => row.cod), ['C1']);
  assert.deepEqual(filterAdvances(rows, '', 'SICREDI').map((row) => row.cod), ['C1']);
  assert.equal(filterAdvances(rows, 'gaucho', 'itau').length, 60);
  assert.equal(filterAdvances(rows, 'gaucho sicredi', '').length, 0);
  assert.equal(filterAdvances(rows, '  ', '').length, 61);
  const html = renderToStaticMarkup(ReactModule.createElement(AdvanceList, { rows, colors: {}, port }));
  assert.equal((html.match(/<tr class="erp-adt-settled"/g) || []).length, 25);
  assert.match(html, /61 adiantamentos/);
  assert.match(html, /Página <!-- -->1<!-- --> de <!-- -->3|Página 1 de 3/);
});

test('lista de adiantamentos: linha com botões que o código antigo usa e empresa editável', () => {
  const rows = advanceRows(
    { F7: [{ cod: 'ADT1', data: '17/12/2026', valor: 134642.1, status: 'Pendente', forma: 'PIX', bancoNome: 'sicredi manuela', empresa: 'Manuela Metais', obs: 'x'.repeat(40) }] },
    { F7: 'GAUCHO' },
  );
  const html = renderToStaticMarkup(ReactModule.createElement(AdvanceList, { rows, colors: { 'Manuela Metais': '#1a5e2a' }, port }));
  assert.match(html, /<td>ADT1<\/td><td>17\/12\/2026<\/td><td><b>GAUCHO<\/b><\/td><td class="erp-adt-value">R\$ 134\.642,10<\/td>/);
  assert.match(html, /list="dlist-empresas" placeholder="De quem veio\?"[^>]*style="color:#1a5e2a" value="Manuela Metais"|value="Manuela Metais"[^>]*list="dlist-empresas"/);
  assert.match(html, /<span class="b b-pend">Pendente<\/span>/);
  assert.match(html, /📝 x{30}…/);
  assert.match(html, /title="Excluir" data-forn="GAUCHO" data-cod="ADT1"/);
  const empty = renderToStaticMarkup(ReactModule.createElement(AdvanceList, { rows: [], colors: {}, port }));
  assert.match(empty, /Nenhum adiantamento lançado ainda/);
});

test('lista de adiantamentos: banco agrupado como antes', () => {
  assert.equal(bankKey('Sicredi - Metais'), 'sicredi');
  assert.equal(bankKey('SICRED'), 'sicredi');
  assert.equal(bankKey(''), '__none__');
  assert.equal(bankLabel('sicredi', {}), 'Sicredi');
  assert.equal(bankLabel('__none__', {}), '⚠️ Sem Banco');
  assert.equal(bankLabel('bb manuela', { bb: 'Banco do Brasil' }), 'Banco do Brasil Manuela');
});

test('lista de adiantamentos: código antigo só entrega os dados; remendos de busca por página saíram', () => {
  const core = read('public/legacy/app-core.js');
  const phase1 = read('public/modules/phase1/phase1-finance.js');
  const phase2 = read('public/modules/phase2/phase2-feedback.js');
  const html = read('public/index.template.html');
  const islands = read('web/erp/islands.tsx');
  assert.match(core, /window\.erpAdvanceListBridge=\{snapshot:_adtListaSnapshot\};\nfunction renderAdiantamentos\(\)\{\}/);
  assert.doesNotMatch(core, /function _renderAdiantamentosLista\(/);
  assert.doesNotMatch(phase1, /ensureAdtSearch|applyAdtFilter|tb-adiantamentos-list/);
  assert.doesNotMatch(phase2, /cleanAdvances|tb-adiantamentos-list|adt-busca-forn/);
  assert.match(html, /<div id="adiantamentos-lista-app"><\/div>/);
  assert.doesNotMatch(html, /tb-adiantamentos-list|adt-busca-forn/);
  assert.match(islands, /installAdvanceList\(\);/);
  assert.match(read('web/erp/advance-list.tsx'), /Object\.assign\(window, \{ renderAdiantamentos: render \}\);/);
});

test('excluir adiantamento pergunta com nome do fornecedor, valor e data', () => {
  const actions = read('public/modules/finance/advance-actions.js');
  assert.match(actions, /Excluir o adiantamento \$\{advanceCode\} de \$\{who\}, R\$ \$\{brl\(record\.valor\)\}\$\{record\.data \? ' de ' \+ record\.data : ''\}\?/);
  assert.match(actions, /const who = supplier && supplier\.nome \? `\$\{supplier\.nome\} \(\$\{supplierCode\}\)` : supplierCode;/);
});
