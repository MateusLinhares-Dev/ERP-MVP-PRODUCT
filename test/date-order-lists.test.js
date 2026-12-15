import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const slice = (start, end) => {
  const from = core.indexOf(start);
  return core.slice(from, core.indexOf(end, from));
};

test('Manutenções: a lista mostra da mais nova para a mais antiga, com datas dd/mm/aaaa de anos diferentes', () => {
  const datas = ['25/08/2025', '24/11/2026', '23/11/2026', '23/09/2026', '18/07/2025', '16/10/2025', '11/02/2026', '04/12/2026', '04/02/2026', '03/12/2026', '01/04/2026'];
  const tbody = { innerHTML: '' };
  const ctx = {
    MANUTENCAO_DB: datas.map((data, i) => ({ id: 'MN' + i, data, veiId: 'V' + i, tipo: '', desc: '', oficina: '', custo: 0, km: 0, status: 'Concluída' })),
    document: { getElementById: (id) => (id === 'tb-manutencoes' ? tbody : null) },
    _numFinito: (v, d) => Number(v) || d,
    esc: (s) => String(s ?? ''),
  };
  runInNewContext(slice('function _fcData2Ord(', 'function _fcAdtValor(') + slice('function renderManutencoes(', 'function _ffFechar('), ctx);
  ctx.renderManutencoes();
  const shown = [...tbody.innerHTML.matchAll(/<tr><td>(\d{2}\/\d{2}\/\d{4})<\/td>/g)].map((m) => m[1]);
  assert.deepEqual(shown, ['04/12/2026', '03/12/2026', '24/11/2026', '23/11/2026', '23/09/2026', '01/04/2026', '11/02/2026', '04/02/2026', '16/10/2025', '25/08/2025', '18/07/2025']);
});

test('EPI: a lista de entregas ordena pela data de verdade, não pelo texto dd/mm/aaaa', () => {
  const epi = slice('function renderEpi(', 'function salvarEpi');
  assert.match(epi, /const sorted=\[\.\.\.lista\]\.sort\(\(a,b\)=>_fcData2Ord\(b\.data\)\.localeCompare\(_fcData2Ord\(a\.data\)\)\);/);
  const ctx = {};
  runInNewContext(slice('function _fcData2Ord(', 'function _fcAdtValor('), ctx);
  const ordem = ['25/08/2025', '04/12/2026', '11/02/2026', '2026-12-10'].sort((a, b) => ctx._fcData2Ord(b).localeCompare(ctx._fcData2Ord(a)));
  assert.deepEqual(ordem, ['2026-12-10', '04/12/2026', '11/02/2026', '25/08/2025']);
});

test('Cheques de fornecedor e de cliente: o "bom para" dd/mm/aaaa ordena pela data de verdade', () => {
  const historico = slice('function renderCheqHistorico(', '\nfunction ');
  assert.match(historico, /sort\(\(a,b\)=>_fcData2Ord\(a\.bomPara\)\.localeCompare\(_fcData2Ord\(b\.bomPara\)\)\)/);
  const cards = core.slice(core.indexOf('const pendRows=pendentes.sort('), core.indexOf('const pendRows=pendentes.sort(') + 120);
  assert.match(cards, /pendentes\.sort\(\(a,b\)=>_fcData2Ord\(a\.bomPara\)\.localeCompare\(_fcData2Ord\(b\.bomPara\)\)\)/);
  const clientes = slice('function renderChequesCli(', '\nfunction ');
  assert.match(clientes, /all\.sort\(\(a,b\)=>_fcData2Ord\(a\.bomPara\|\|a\.data\)\.localeCompare\(_fcData2Ord\(b\.bomPara\|\|b\.data\)\)\);/);
  assert.doesNotMatch(core, /\(a\.bomPara\|\|''\)\.localeCompare\(b\.bomPara\|\|''\)/);
  const ctx = {};
  runInNewContext(slice('function _fcData2Ord(', 'function _fcAdtValor('), ctx);
  const ordem = ['30/12/2026', '05/01/2027', '15/12/2026', '2026-12-20'].sort((a, b) => ctx._fcData2Ord(a).localeCompare(ctx._fcData2Ord(b)));
  assert.deepEqual(ordem, ['15/12/2026', '2026-12-20', '30/12/2026', '05/01/2027']);
});
