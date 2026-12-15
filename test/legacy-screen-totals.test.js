import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const between = (start, end) => {
  const from = core.indexOf(start);
  const to = core.indexOf(end, from);
  assert.ok(from >= 0 && to > from, start);
  return core.slice(from, to);
};

function purchaseKpis(tickets, today) {
  const elements = {};
  const block = between('  const baseTodos=Object.values(TICKETS_DB)', '\n\n  let all=');
  const context = {
    TICKETS_DB: tickets,
    ADT_POR_FORN: { F1: [{ forma: 'Crédito', status: 'Pendente', valor: 50 }] },
    _compraHistoricoVisivel: (ticket) => Boolean(ticket) && !ticket._balSessao,
    _compraAdiantamentoAplicado: (ticket) => Number(ticket.adiantamento) || 0,
    _hojeISO: () => today,
    toIso: (value) => (value.includes('-') ? value : value.split('/').reverse().join('-')),
    fmt: (value) => value.toFixed(2),
    document: { getElementById: (id) => (elements[id] ||= { textContent: '' }) },
  };
  runInNewContext(block, context);
  return Object.fromEntries(Object.entries(elements).map(([id, element]) => [id, element.textContent]));
}

test('Compra de Sucata: os cartões do mês contam só as compras do mês, como o Painel', () => {
  const kpis = purchaseKpis(
    {
      T1: { data: '2026-11-20', totalGeral: 1000, saldoPagar: 300, adiantamento: 700 },
      T2: { data: '2026-12-02', totalGeral: 400, saldoPagar: 400 },
      T3: { data: '05/12/2026', totalGeral: 250, saldoPagar: 0, adiantamento: 250 },
      T4: { data: '2026-12-03', totalGeral: 999, _balSessao: true },
    },
    '2026-12-11',
  );
  assert.equal(kpis['kpi-tickets-mes'], 2);
  assert.equal(kpis['kpi-total-compras'], 'R$ 650.00');
  assert.equal(kpis['kpi-total-adt'], 'R$ 950.00');
  assert.equal(kpis['kpi-saldo-pagar'], 'R$ 650.00');
});

test('reabrir/excluir venda: só avisa que desfaz banco quando a parcela tem lançamento ligado', () => {
  const block = between('function _vendaNoBanco(v){', '\nfunction _vendaBaixaPrevista');
  const context = { CONTAS_RECEBER: [] };
  runInNewContext('function _vendaContasReceber(){ return CONTAS_RECEBER; }\n' + block + '\nthis.check=_vendaNoBanco;', context);
  const sale = { id: 'VD-1' };
  context.CONTAS_RECEBER = [{ vendaId: 'VD-1', status: 'Recebido', forma: 'PIX', banco: 'itau manuela' }];
  assert.equal(context.check(sale), false);
  context.CONTAS_RECEBER = [{ vendaId: 'VD-1', status: 'Recebido', forma: 'PIX', banco: 'itau manuela', movBancoId: 'LB-1' }];
  assert.equal(context.check(sale), true);
  context.CONTAS_RECEBER = [{ vendaId: 'VD-1', status: 'Recebido', forma: 'Adiantamento', movBancoId: 'LB-2' }];
  assert.equal(context.check(sale), false);
});

test('Painel soma o estoque como a tela de Estoque, com saldo negativo e sem resto de arredondamento', () => {
  const block = between('function renderDashboard(){', '\n}\n');
  assert.match(block, /totalEstoque\+=Math\.abs\(saldo\)<0\.05\?0:saldo;/);
  assert.match(block, /estoqueMatData\[g\.mat\]=s;/);
});

test('dinheiro nas telas antigas sai com duas casas, inclusive INSS e provisões da folha', () => {
  const line = core.split('\n').find((row) => row.startsWith('const fmt = '));
  const context = { _numFinito: (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback) };
  runInNewContext(line.replace('const fmt', 'this.fmt'), context);
  assert.equal(context.fmt(6714.064), '6.714,06');
  assert.equal(context.fmt(89520.85 / 12), '7.460,07');
  assert.equal(context.fmt(2500), '2.500,00');
  const sources = ['../public/legacy/app-core.js', '../public/legacy/app-avisos.js'].map((file) => readFileSync(new URL(file, import.meta.url), 'utf8'));
  const loose = sources.flatMap((source) => source.split('\n')).filter((row) => /\{\s*minimumFractionDigits:\s*2\s*\}/.test(row));
  assert.deepEqual(loose.map((row) => /preco/.test(row)), [true, true], 'só o preço unitário pode ter mais de duas casas');
});
