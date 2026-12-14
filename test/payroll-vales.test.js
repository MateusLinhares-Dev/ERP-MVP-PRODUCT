import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const between = (start, end) => {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `Trecho não encontrado: ${start} ... ${end}`);
  return src.slice(a, b);
};

function makeContext(vales, funcionarios) {
  const nodes = new Map(Object.entries({
    'tb-folha': { innerHTML: '' },
    'folha-mes': { value: '2026-12' },
    'folha-situacao': { value: 'ativos' },
    'folha-historico-aviso': { hidden: true },
    'folha-kpis': { innerHTML: '' },
  }));
  const payables = [];
  const ctx = vm.createContext({
    document: { getElementById: (id) => nodes.get(id) || null },
    FUNCIONARIOS: funcionarios || [
      { mat: 'F001', nome: 'ANA', cargo: 'RH', status: 'Ativo', sal: 2000, valeTransporte: 50 },
      { mat: 'F002', nome: 'BRUNO', cargo: 'Pátio', status: 'Ativo', sal: 1800 },
    ],
    PONTO_DB: [], PONTO_BATIDAS_DB: [], FOLHA_DB: {}, VIAGEM_DB: [], CONTAS_PAGAR: [],
    VALES_DB: vales,
    ERP_BUSINESS_CONFIG: {},
    _numFinito: (x, fallback = 0) => (Number.isFinite(Number(x)) ? Number(x) : fallback),
    _syncPonto: { limparDuplicatasExatas: () => false },
    _r2: (v) => Math.round(v * 100) / 100,
    _cpApi: (payload) => { payables.push(payload.payable); return Promise.resolve({}); },
    esc: (s) => String(s ?? ''),
    showToast: () => {}, alert: () => {}, confirm: () => true, saveDB: () => {},
  });
  vm.runInContext(between('function _erpFuncionarioAtivo(f){', 'function getFolhaMes(){'), ctx);
  vm.runInContext(between('function getFolhaMes(){', 'function setFolhaValor('), ctx);
  vm.runInContext(between('function _valeMesChave(v){', 'function _valeMesFiltroAtual(){'), ctx);
  vm.runInContext(between('function _valeMesReferencia(v){', 'function verCustoAnual(){'), ctx);
  return { ctx, nodes, payables };
}

const kpi = (html, label) => {
  const m = html.match(new RegExp(label + '</div><div class="kpi-val"[^>]*>R\\$ ([\\d.,]+)<'));
  assert.ok(m, label);
  return m[1];
};

test('vale com mês de referência "2026-12" (o campo da tela) é descontado na folha de dezembro, não na de novembro', () => {
  const vales = [
    { mat: 'F001', data: '30/11/2026', mes: '2026-12', valor: 500 },
    { mat: 'F002', data: '01/12/2026', mes: '2026-12', valor: 300 },
    { mat: 'F002', data: '20/11/2026', mes: '2026-11', valor: 100 },
  ];
  const { ctx, nodes } = makeContext(vales);
  assert.equal(ctx._folhaCalculo(ctx.FUNCIONARIOS[0], '2026-12').vales, 500);
  assert.equal(ctx._folhaCalculo(ctx.FUNCIONARIOS[1], '2026-12').vales, 300);
  assert.equal(ctx._folhaCalculo(ctx.FUNCIONARIOS[0], '2026-11').vales, 0);
  assert.equal(ctx._folhaCalculo(ctx.FUNCIONARIOS[1], '2026-11').vales, 100);
  vm.runInContext('renderFolha()', ctx);
  assert.match(nodes.get('tb-folha').innerHTML, /verValesFunc\(&#39;F001&#39;\)" title="Ver vales">R\$ 500,00</);
  assert.match(nodes.get('tb-folha').innerHTML, /verValesFunc\(&#39;F002&#39;\)" title="Ver vales">R\$ 300,00</);
});

test('mês de referência escrito à mão ("Dezembro/2026", "12/2026") também vale; sem referência, conta a data do vale', () => {
  const { ctx } = makeContext([]);
  assert.equal(ctx._valeMesReferencia({ mes: 'Dezembro/2026', data: '28/11/2026' }), '2026-12');
  assert.equal(ctx._valeMesReferencia({ mes: 'março/2027', data: '28/11/2026' }), '2027-03');
  assert.equal(ctx._valeMesReferencia({ mes: '12/2026', data: '28/11/2026' }), '2026-12');
  assert.equal(ctx._valeMesReferencia({ mes: '2026-12', data: '28/11/2026' }), '2026-12');
  assert.equal(ctx._valeMesReferencia({ mes: '', data: '28/11/2026' }), '2026-11');
  assert.equal(ctx._valeMesReferencia({ data: '2026-10-05' }), '2026-10');
});

test('"Fechar Folha" lança em Contas a Pagar o mesmo Total Líquido da tela, com vales e vale-transporte', async () => {
  const vales = [
    { mat: 'F001', data: '30/11/2026', mes: '2026-12', valor: 500 },
    { mat: 'F002', data: '10/12/2026', mes: '2027-01', valor: 250 },
  ];
  const { ctx, nodes, payables } = makeContext(vales);
  vm.runInContext('renderFolha()', ctx);
  const tela = kpi(nodes.get('folha-kpis').innerHTML, 'Total Líquido');
  vm.runInContext('fecharFolha()', ctx);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(payables.length, 1);
  const lancado = payables[0].valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  assert.equal(lancado, tela);
  const ana = 2000 - 2000 * 0.075 - 50 - 500;
  const bruno = 1800 - 1800 * 0.075;
  assert.equal(payables[0].valor, Math.round((ana + bruno) * 100) / 100);
  assert.equal(payables[0].folhaMes, '2026-12');
});
