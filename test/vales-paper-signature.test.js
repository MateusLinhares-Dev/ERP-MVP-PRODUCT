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

function screen({ confirmAnswer = true, failId = '' } = {}) {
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
      'vales-papel-lote': { hidden: true, disabled: false, textContent: '' },
    }),
  );
  const saved = [];
  const toasts = [];
  const printed = [];
  const ctx = vm.createContext({
    document: { getElementById: (id) => nodes.get(id) || null },
    window: { open: () => ({ document: { write: (s) => printed.push(s), close() {} } }) },
    FUNCIONARIOS: [
      { mat: '10', nome: 'REINALDO', status: 'Ativo' },
      { mat: '11', nome: 'ANA', status: 'Ativo' },
    ],
    VALES_DB: [
      { id: 'V1', mat: '10', data: '05/11/2026', valor: 300 },
      { id: 'V2', mat: '10', data: '12/11/2026', valor: 300 },
      { id: 'V3', mat: '11', data: '19/11/2026', valor: 500, assinatura: 'data:image/png;base64,AAAA', assinadoEm: '2026-11-19' },
    ],
    ERP_BUSINESS_CONFIG: {},
    cu: { name: 'Elaine' },
    esc: (s) => String(s ?? ''),
    showToast: (m, type) => toasts.push([m, type]),
    confirm: () => confirmAnswer,
    _hojeISO: () => '2026-12-14',
    _numFinito: (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d),
    _fmtDataBR: (s) => String(s || '').split('-').reverse().join('/'),
    _empresaPrincipalRazao: () => 'EMPRESA',
    _erpPaginarDados: (key, list) => list,
    encodeURIComponent,
    decodeURIComponent,
  });
  ctx._valeAtualizarSeguro = async (previous, next) => {
    if (previous.id === failId) throw new Error('O vale foi modificado em outra sessão. Atualize o histórico.');
    saved.push(next);
    const i = ctx.VALES_DB.findIndex((v) => v.id === previous.id);
    ctx.VALES_DB[i] = next;
  };
  vm.runInContext(between('function _valeMesChave(v){', 'function _erpFuncionarioAtivo(f){'), ctx);
  vm.runInContext(between('function _erpFuncionarioAtivo(f){', 'function getFolhaMes(){'), ctx);
  vm.runInContext(between('function renderVales(){', 'function salvarPontoLancamento(){'), ctx);
  vm.runInContext('this.sel=_VALES_SELECIONADOS;', ctx);
  return { ctx, nodes, saved, toasts, printed };
}

const box = (id, checked) => ({ checked, getAttribute: () => id, closest: () => ({ classList: { toggle() {} } }) });
const row = (table, id) => table.split('<tr').find((part) => part.includes(`data-vale-id="${id}"`)) || '';

test('vale assinado no papel: botão "📝 Papel" na linha deixa o vale verde, com data e quem marcou, e "↩ Desfazer" volta para Pendente', async () => {
  const { ctx, nodes, saved, toasts } = screen();
  vm.runInContext('renderVales()', ctx);
  let table = nodes.get('tb-vales').innerHTML;
  assert.match(row(table, 'V1'), /⏳ Pendente/);
  assert.match(row(table, 'V1'), /valeAssinadoPapelPorId\('V1'\)/);
  assert.match(row(table, 'V3'), /✅ Assinado</);
  assert.doesNotMatch(row(table, 'V3'), /Papel|Desfazer/);

  await ctx.valeAssinadoPapelPorId('V1');
  assert.deepEqual(
    [saved[0].assinadoPapel, saved[0].assinadoEm, saved[0].assinadoPapelPor, saved[0].valor],
    [true, '2026-12-14', 'Elaine', 300],
  );
  table = nodes.get('tb-vales').innerHTML;
  assert.match(row(table, 'V1'), /✅ Assinado no papel/);
  assert.match(row(table, 'V1'), /title="Marcado em 14\/12\/2026 por Elaine"/);
  assert.match(row(table, 'V1'), /valeDesfazerPapelPorId\('V1'\)/);
  assert.doesNotMatch(row(table, 'V1'), /valeAssinarPorId/);
  assert.match(toasts.at(-1)[0], /assinado no papel/);

  await ctx.valeDesfazerPapelPorId('V1');
  const back = ctx.VALES_DB.find((v) => v.id === 'V1');
  assert.equal(back.assinadoPapel, undefined);
  assert.equal(back.assinadoEm, undefined);
  assert.match(row(nodes.get('tb-vales').innerHTML, 'V1'), /⏳ Pendente/);
});

test('vales marcados: "Marcar como assinados no papel" só aparece com pendente marcado e marca de uma vez, sem regravar o já assinado', async () => {
  const { ctx, nodes, saved, toasts } = screen();
  vm.runInContext('renderVales()', ctx);
  assert.equal(nodes.get('vales-papel-lote').hidden, true);
  ctx.valeAlternarSelecao(box('V3', true));
  assert.equal(nodes.get('vales-papel-lote').hidden, true, 'só o já assinado marcado: botão escondido');
  ctx.valeAlternarSelecao(box('V1', true));
  ctx.valeAlternarSelecao(box('V2', true));
  assert.equal(nodes.get('vales-papel-lote').hidden, false);
  assert.equal(nodes.get('vales-papel-lote').textContent, 'Marcar 2 como assinados no papel');
  await ctx.valeMarcarPapelLote();
  assert.deepEqual(saved.map((v) => v.id).sort(), ['V1', 'V2']);
  assert.ok(ctx.VALES_DB.find((v) => v.id === 'V3').assinatura);
  assert.equal(ctx.VALES_DB.find((v) => v.id === 'V3').assinadoPapel, undefined);
  assert.deepEqual([...ctx.sel], ['V3']);
  assert.equal(nodes.get('vales-papel-lote').hidden, true);
  assert.equal(toasts.at(-1)[0], '2 vales marcados como assinados no papel.');
  assert.equal((nodes.get('tb-vales').innerHTML.match(/✅ Assinado no papel/g) || []).length, 2);
});

test('vales marcados: cancelar não grava; falha num vale avisa e mantém ele marcado', async () => {
  const cancel = screen({ confirmAnswer: false });
  vm.runInContext('renderVales()', cancel.ctx);
  cancel.ctx.valeAlternarSelecao(box('V1', true));
  await cancel.ctx.valeMarcarPapelLote();
  assert.equal(cancel.saved.length, 0);

  const fail = screen({ failId: 'V2' });
  vm.runInContext('renderVales()', fail.ctx);
  fail.ctx.valeAlternarSelecao(box('V1', true));
  fail.ctx.valeAlternarSelecao(box('V2', true));
  await fail.ctx.valeMarcarPapelLote();
  assert.deepEqual(fail.saved.map((v) => v.id), ['V1']);
  assert.deepEqual([...fail.ctx.sel], ['V2']);
  assert.match(fail.toasts.at(-1)[0], /1 marcado\(s\) como assinado no papel; 1 não: O vale foi modificado/);
  assert.equal(fail.toasts.at(-1)[1], 'error');
});

test('recibo de vale assinado no papel diz "Assinado no papel em"; assinatura na tela tira a marca de papel', () => {
  const { ctx, printed } = screen();
  ctx.VALES_DB[0] = { ...ctx.VALES_DB[0], assinadoPapel: true, assinadoEm: '2026-12-14' };
  vm.runInContext('valeGerarTodosRecibosMes()', ctx);
  assert.match(printed[0], /Assinado no papel em: 14\/12\/2026/);
  assert.match(printed[0], /Assinado em: 19\/11\/2026/);
  const save = between('async function valeSalvarAssinatura(', 'async function valeRemoverAssinatura(');
  assert.match(save, /delete next\.assinadoPapel;/);
  assert.match(html, /id="vales-papel-lote" onclick="valeMarcarPapelLote\(\)" hidden/);
});
