import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../public/index.template.html', import.meta.url), 'utf8');
const between = (start, end) => {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `Trecho não encontrado: ${start} ... ${end}`);
  return src.slice(a, b);
};

function screen() {
  const nodes = new Map(
    Object.entries({
      'tb-vales': { innerHTML: '' },
      'vales-situacao': { value: 'ativos' },
      'vales-filtro-mes': { value: '2026-11' },
      'vales-filtro-ano': { value: '' },
      'vales-filtro-dia': { value: '' },
      'vales-sel-todos': { checked: false, indeterminate: false },
      'vales-print-lote': { textContent: '' },
      'vales-sel-limpar': { hidden: true },
    }),
  );
  const printed = [];
  const toasts = [];
  const ctx = vm.createContext({
    document: { getElementById: (id) => nodes.get(id) || null },
    window: {
      open: () => ({ document: { write: (s) => printed.push(s), close() {} } }),
    },
    FUNCIONARIOS: [
      { mat: '10', nome: 'REINALDO', status: 'Ativo' },
      { mat: '11', nome: 'ANA', status: 'Ativo' },
    ],
    VALES_DB: [
      { id: 'V1', mat: '10', data: '05/11/2026', valor: 300 },
      { id: 'V2', mat: '10', data: '12/11/2026', valor: 300 },
      { id: 'V3', mat: '10', data: '19/11/2026', valor: 300 },
      { id: 'V4', mat: '11', data: '20/11/2026', valor: 500 },
      { id: 'V5', mat: '11', data: '20/10/2026', valor: 500 },
    ],
    ERP_BUSINESS_CONFIG: {},
    esc: (s) => String(s ?? ''),
    showToast: (m) => toasts.push(m),
    _numFinito: (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d),
    _fmtDataBR: (s) => String(s || ''),
    _empresaPrincipalRazao: () => 'EMPRESA',
    _erpPaginarDados: (key, list) => list,
    encodeURIComponent,
    decodeURIComponent,
  });
  vm.runInContext(between('function _valeMesChave(v){', 'function _erpFuncionarioAtivo(f){'), ctx);
  vm.runInContext(between('function _erpFuncionarioAtivo(f){', 'function getFolhaMes(){'), ctx);
  vm.runInContext(between('function renderVales(){', 'function salvarPontoLancamento(){'), ctx);
  vm.runInContext('this.sel=_VALES_SELECIONADOS;', ctx);
  return { ctx, nodes, printed, toasts };
}

const box = (id, checked) => ({
  checked,
  getAttribute: () => id,
  closest: () => ({ classList: { toggle() {} } }),
});
const receipts = (page) => (page.match(/class="vale-recibo /g) || []).length;

test('vales: cada linha tem caixa de marcar; sem marcados imprime todos do filtro', () => {
  const { ctx, nodes, printed } = screen();
  vm.runInContext('renderVales()', ctx);
  const table = nodes.get('tb-vales').innerHTML;
  assert.equal((table.match(/class="vale-sel"/g) || []).length, 4);
  assert.match(table, /data-vale-id="V1"/);
  assert.equal(nodes.get('vales-print-lote').textContent, 'Imprimir recibos em lote');
  assert.equal(nodes.get('vales-sel-limpar').hidden, true);
  vm.runInContext('valeGerarTodosRecibosMes()', ctx);
  assert.equal(receipts(printed[0]), 4);
});

test('vales: imprime só os marcados, por exemplo só uma parcela do Reinaldo', () => {
  const { ctx, nodes, printed } = screen();
  vm.runInContext('renderVales()', ctx);
  ctx.valeAlternarSelecao(box('V1', true));
  ctx.valeAlternarSelecao(box('V4', true));
  assert.equal(nodes.get('vales-print-lote').textContent, 'Imprimir 2 marcados');
  assert.equal(nodes.get('vales-sel-todos').indeterminate, true);
  assert.equal(nodes.get('vales-sel-limpar').hidden, false);
  vm.runInContext('renderVales()', ctx);
  assert.match(nodes.get('tb-vales').innerHTML, /data-vale-id="V1" checked/);
  assert.doesNotMatch(nodes.get('tb-vales').innerHTML, /data-vale-id="V2" checked/);
  vm.runInContext('valeGerarTodosRecibosMes()', ctx);
  assert.equal(receipts(printed[0]), 2);
  assert.match(printed[0], /2 recibo\(s\) · 2026-11 · vales marcados/);
  assert.match(printed[0], /05\/11\/2026/);
  assert.doesNotMatch(printed[0], /12\/11\/2026|19\/11\/2026/);
});

test('vales: marcar todos do filtro, desmarcar um e limpar a seleção', () => {
  const { ctx, nodes, printed, toasts } = screen();
  vm.runInContext('renderVales()', ctx);
  ctx.valeMarcarTodos(true);
  assert.deepEqual([...ctx.sel].sort(), ['V1', 'V2', 'V3', 'V4']);
  assert.equal(nodes.get('vales-sel-todos').checked, true);
  ctx.valeAlternarSelecao(box('V3', false));
  assert.equal(nodes.get('vales-print-lote').textContent, 'Imprimir 3 marcados');
  vm.runInContext('valeGerarTodosRecibosMes()', ctx);
  assert.equal(receipts(printed[0]), 3);
  nodes.get('vales-filtro-mes').value = '2026-10';
  vm.runInContext('renderVales()', ctx);
  vm.runInContext('valeGerarTodosRecibosMes()', ctx);
  assert.equal(printed.length, 1, 'marcado fora do filtro não imprime o mês inteiro sem avisar');
  assert.match(toasts.at(-1), /Nenhum vale marcado está no período filtrado/);
  ctx.valeLimparSelecao();
  assert.equal(ctx.sel.size, 0);
  assert.equal(nodes.get('vales-sel-limpar').hidden, true);
  vm.runInContext('valeGerarTodosRecibosMes()', ctx);
  assert.equal(receipts(printed[1]), 1);
});

test('vales: cabeçalho com marcar todos e tabela com 10 colunas', () => {
  assert.match(html, /<th class="vale-sel-col"><input type="checkbox" id="vales-sel-todos"[^>]*onchange="valeMarcarTodos\(this\.checked\)"><\/th><th>Matr\.<\/th>/);
  assert.match(html, /id="vales-print-lote" onclick="valeGerarTodosRecibosMes\(\)"/);
  assert.match(html, /<tbody id="tb-vales"><tr><td colspan="10"/);
  assert.doesNotMatch(between('function renderVales(){', 'function salvarPontoLancamento(){'), /colspan="9"/);
});
