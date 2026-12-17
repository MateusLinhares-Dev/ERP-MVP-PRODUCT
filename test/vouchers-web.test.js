import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ReactModule from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  employeeActive,
  filterVouchers,
  paymentDay,
  periodVouchers,
  records,
  searchVouchers,
  selectionState,
  signatureState,
  sortVouchers,
  validAmount,
  voucherKpis,
  voucherMonth,
} from '../web/modules/vouchers/domain/vouchers.ts';
import { VoucherList } from '../web/modules/vouchers/ui/VoucherList.tsx';

globalThis.React ??= ReactModule;
const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const employees = [
  { mat: '10', nome: 'REINALDO SOUZA', status: 'Ativo' },
  { mat: '11', nome: 'JOÃO ELIAS', status: 'Ativo' },
  { mat: '12', nome: 'ANTIGO', status: 'Desligado' },
];
const many = () => {
  const list = [];
  for (let day = 1; day <= 40; day++)
    list.push({ id: `R${day}`, mat: '10', data: `${String((day % 28) + 1).padStart(2, '0')}/11/2026`, mes: 'Novembro/2026', valor: 100, forma: 'PIX', obs: '', criadoEm: `2026-11-01T10:${String(day).padStart(2, '0')}:00Z` });
  list.push({ id: 'J1', mat: '11', data: '03/11/2026', mes: 'Novembro/2026', valor: 250, forma: 'PIX', obs: 'gasolina', criadoEm: '2026-10-01T10:00:00Z' });
  list.push({ id: 'X1', mat: '12', data: '2026-10-15', valor: 80, criadoEm: '2026-10-15T10:00:00Z' });
  return list;
};
const all = { mes: '', ano: '', dia: '', situacao: 'ativos' };
const render = (period, selected = new Set()) =>
  renderToStaticMarkup(createElement(VoucherList, { period, employees, selected, port: {}, onQuery() {} }));

test('vales: a busca procura na lista toda e respeita o filtro de período (João sumia atrás da página 1)', () => {
  const list = many();
  assert.equal(periodVouchers(list, employees, all).length, 41);
  const found = filterVouchers(list, employees, all, 'joao elias');
  assert.deepEqual(found.map((v) => v.id), ['J1']);
  assert.equal(sortVouchers(periodVouchers(list, employees, all)).findIndex((v) => v.id === 'J1'), 40, 'na lista sem busca ele fica na página 2');
  assert.deepEqual(filterVouchers(list, employees, all, 'GASOLINA').map((v) => v.id), ['J1']);
  assert.equal(filterVouchers(list, employees, all, 'reinaldo').length, 40);
  assert.equal(filterVouchers(list, employees, { ...all, mes: '2026-10' }, 'reinaldo').length, 0);
  assert.deepEqual(filterVouchers(list, employees, { ...all, situacao: 'inativos' }, '').map((v) => v.id), ['X1']);
  assert.equal(searchVouchers(list, employees, '   ').length, 42);
});

test('vales: marcar todos usa só o que aparece; cabeçalho marcado, pela metade ou vazio', () => {
  const visible = filterVouchers(many(), employees, all, 'reinaldo');
  assert.deepEqual(selectionState(visible, new Set()), { checked: false, indeterminate: false, marked: 0 });
  assert.deepEqual(selectionState(visible, new Set(['R1', 'J1'])), { checked: false, indeterminate: true, marked: 1 });
  assert.deepEqual(selectionState(visible, new Set(visible.map((v) => v.id))), { checked: true, indeterminate: false, marked: 40 });
  assert.equal(selectionState([], new Set()).checked, false);
});

test('vales: ordem, mês, valor válido, funcionário ativo, assinatura e indicadores iguais ao antigo', () => {
  const sorted = sortVouchers(many());
  assert.equal(sorted[0].id, 'R40');
  assert.equal(sortVouchers([{ id: 'A', data: '01/11/2026' }, { id: 'B', data: '02/11/2026' }])[0].id, 'B');
  assert.equal(voucherMonth({ data: '05/11/2026' }), '2026-11');
  assert.equal(voucherMonth({ data: '2026-10-15' }), '2026-10');
  assert.equal(voucherMonth({ data: 'ontem' }), '');
  assert.deepEqual([validAmount(10.005), validAmount(-1), validAmount('x'), validAmount(20000000)], [10.01, 0, 0, 0]);
  assert.equal(employeeActive({ status: 'Demitido' }), false);
  assert.equal(employeeActive({ status: '' }), true);
  assert.equal(employeeActive({ status: 'Ativo', dataRescisao: '2026-10-01' }), false);
  assert.deepEqual([signatureState({ assinatura: 'x' }), signatureState({ assinadoPapel: true }), signatureState({})], ['signed', 'paper', 'pending']);
  const kpis = voucherKpis(many(), '2026-11', new Date(2026, 11, 17));
  assert.deepEqual([kpis.month, kpis.monthTotal, kpis.monthCount, kpis.overall], ['2026-11', 4250, 41, 4330]);
  assert.equal(kpis.monthLabel, 'novembro de 2026');
  assert.equal(voucherKpis([], '', new Date(2026, 11, 17)).month, '2026-12');
  assert.deepEqual([paymentDay(undefined), paymentDay(5), paymentDay(40)], [20, 5, 31]);
  assert.equal(records({ a: { id: 1 }, b: null }).length, 1);
});

test('vales: tabela React mostra 25 por página, botões por situação e somente leitura para inativo', () => {
  const list = many();
  list[0] = { ...list[0], assinadoPapel: true, assinadoEm: '2026-12-14', assinadoPapelPor: 'Elaine', criadoEm: '2026-12-01T00:00:00Z' };
  list[1] = { ...list[1], valor: 0, criadoEm: '2026-11-30T00:00:00Z' };
  const html = render(sortVouchers(list), new Set(['R1']));
  assert.equal((html.match(/class="vale-sel"/g) || []).length, 25);
  assert.match(html, /Registros exibidos: 42 · Histórico geral preservado/);
  assert.match(html, /1–25 de 42 registros/);
  const row = (id) => html.split('<tr').find((part) => part.includes(`data-vale-id="${id}"`)) || '';
  assert.match(row('R1'), /^ class="vale-marcado"/);
  assert.match(row('R1'), /title="Marcado em 14\/12\/2026 por Elaine">✅ Assinado no papel/);
  assert.match(row('R1'), /↩ Desfazer/);
  assert.doesNotMatch(row('R1'), /Capturar assinatura/);
  assert.match(row('R2'), /Valor inválido — revisar/);
  assert.match(row('R2'), /✍️ Assinar.*📝 Papel.*📄 Recibo/);
  const old = render([{ id: 'X1', mat: '12', data: '2026-10-15', valor: 80 }]);
  assert.match(old, /\(Inativo \/ histórico\)/);
  assert.match(old, /Somente leitura/);
  assert.doesNotMatch(old, /title="Editar"|title="Excluir"/);
  assert.match(render([]), /Nenhum vale encontrado para o período selecionado/);
});

test('vales: ilha React assume a lista e o antigo só entrega os dados e cuida de marcar e imprimir', () => {
  const core = read('public/legacy/app-core.js');
  const island = read('web/erp/vouchers.tsx');
  const islands = read('web/erp/islands.tsx');
  assert.match(core, /function renderVales\(\)\{\}/);
  assert.match(core, /window\.erpVoucherListBridge=\{snapshot:_valeListaSnapshot,toolbar:_valeAtualizarSelecaoUI\};/);
  assert.match(core, /function _valeListaFiltrada\(\)\{\n  const view=typeof window!=='undefined'&&window\.erpVoucherListView;/);
  assert.doesNotMatch(core, /_erpPaginarDados\('vales'/);
  assert.doesNotMatch(core, /getElementById\('vales-sel-todos'\)/);
  assert.match(island, /Object\.assign\(window, \{ renderVales: render, erpVoucherListView: \{ filtered, query: \(\) => query \} \}\);/);
  assert.match(island, /document\.addEventListener\('erp:ready', render\);/);
  assert.match(islands, /installVoucherList\(\);/);
});
