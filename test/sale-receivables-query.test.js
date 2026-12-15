import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { listSaleReceivables, saleLinkedReceivables } from '../server/modules/sales/index.ts';
import { saleRow } from '../server/modules/sales/domain/sales.ts';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');

const sales = {
  'VD-1': { id: 'VD-1', nf: 'venda nf 7321', cliente: 'LATASA', data: '27/11/2026', total: 352800, status: 'A prazo' },
  'VD-2': { id: 'VD-2', nf: 'V0040', cliente: 'MOISES', data: '01/12/2026', total: 1000, status: 'Pendente' },
  'VD-3': { id: 'VD-3', nf: 'V0041', cliente: 'APAGADA', data: '02/12/2026', total: 50, status: 'Pendente' },
};
const receivables = {
  CR1: {
    vendaId: 'VD-1',
    cli: 'LATASA',
    data: '27/11/2026',
    valor: 352800,
    venc: '31/12/2026',
    status: 'Recebido',
    forma: 'PIX',
    banco: 'itau manuela',
    bancoCod: 'BC-003',
    dataReceb: '02/12/2026',
    movBancoId: 'LB-VD-1',
    recebidoPor: 'elaine',
    cpfRecebedor: '000',
  },
  CR2: { id: 'CR2', cli: 'MOISES', data: '01/12/2026', valor: 1000, venc: '10/12/2026', status: 'Pendente', forma: 'PIX' },
  CR3: { id: 'CR3', cli: 'ALUGUEL GALPAO', data: '01/12/2026', valor: 9000, status: 'Pendente', obs: 'aluguel' },
  CR4: { id: 'CR4', vendaId: 'VD-3', cli: 'APAGADA', data: '02/12/2026', valor: 50, status: 'Pendente' },
  CR5: { id: 'CR5', vendaId: 'VD-2', cli: 'MOISES', data: '01/12/2026', valor: 1, status: 'Pendente' },
};

test('parcelas das vendas: só as ligadas a uma venda viva, sem conta de fora e com poucos campos', () => {
  const rows = saleLinkedReceivables(sales, { 'VD-3': true }, receivables, { CR5: true });
  assert.deepEqual(
    rows.map((row) => row.id),
    ['CR1', 'CR2'],
  );
  assert.deepEqual(Object.keys(rows[0]).sort(), [
    'banco',
    'bancoCod',
    'cli',
    'data',
    'dataReceb',
    'forma',
    'id',
    'movBancoId',
    'status',
    'valor',
    'venc',
    'vendaId',
  ]);
  assert.equal(JSON.stringify(rows).includes('ALUGUEL'), false);
  assert.equal(JSON.stringify(rows).includes('cpfRecebedor'), false);
});

test('parcelas das vendas: com elas, venda recebida em Contas a Receber aparece Pago mesmo com status velho na venda', () => {
  const rows = saleLinkedReceivables(sales, null, receivables, null);
  const data = { sales: Object.values(sales), receivables: rows, clientAdvances: {}, clientCheques: {}, tickets: {} };
  const latasa = saleRow(data, sales['VD-1'], '2026-12-15');
  assert.equal(latasa.status, 'Pago');
  assert.equal(latasa.received, 352800);
  const empty = { ...data, receivables: [] };
  assert.equal(saleRow(empty, sales['VD-1'], '2026-12-15').status, 'A prazo');
});

test('parcelas das vendas: só quem tem Vendas pode ler', async () => {
  const db = {
    ref: (path) => ({
      get: async () => ({ val: () => ({ 'erp/vendas': sales, 'erp/contasReceber': receivables })[path] ?? null }),
    }),
  };
  const { receivables: rows } = await listSaleReceivables({ erpAccess: true, canSales: true }, { db });
  assert.deepEqual(
    rows.map((row) => row.id),
    ['CR1', 'CR5', 'CR4'],
  );
  for (const identity of [{ erpAccess: true, canInventory: true }, { erpAccess: false, canSales: true }])
    await assert.rejects(() => listSaleReceivables(identity, { db }), { status: 403 });
});

function bridge(claims, response) {
  const calls = [];
  const ctx = {
    CONTAS_RECEBER: [{ id: 'LOCAL', vendaId: 'VD-1', status: 'Pendente' }],
    window: { __ERP_RTD_CLAIMS__: claims, _fbUltimoTs: 1 },
    firebase: { auth: () => ({ currentUser: { getIdToken: async () => 't' } }) },
    fetch: async (url) => {
      calls.push(url);
      return { ok: true, json: async () => response };
    },
    document: { getElementById: () => ({ classList: { contains: () => true } }) },
    renderVendas: () => calls.push('render'),
    console: { warn: () => {} },
  };
  const start = core.indexOf('const _vendaCRServidor=');
  runInNewContext(core.slice(start, core.indexOf('window.erpSalesBridge={', start)), ctx);
  return { ctx, calls };
}

test('tela de vendas: quem não lê Contas a Receber usa as parcelas do servidor; quem lê continua com as próprias', async () => {
  const only = bridge({ canSales: true }, { receivables: [{ id: 'CR1', vendaId: 'VD-1', status: 'Recebido' }] });
  assert.equal(only.ctx._vendaContasReceber().length, 0);
  await only.ctx._vendaCRServidorAtualizar();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    only.ctx._vendaContasReceber().map((row) => row.status),
    ['Recebido'],
  );
  assert.deepEqual(only.calls, ['/api/finance/sales', 'render']);
  only.ctx._vendaContasReceber();
  assert.equal(only.calls.length, 2);
  only.ctx._vendaCRServidorVencer();
  await only.ctx._vendaCRServidorAtualizar();
  assert.equal(only.calls[2], '/api/finance/sales');

  const finance = bridge({ canSales: true, canFinance: true }, { receivables: [] });
  assert.deepEqual(
    finance.ctx._vendaContasReceber().map((row) => row.id),
    ['LOCAL'],
  );
  assert.deepEqual(finance.calls, []);
});

test('tela de vendas: o resumo, a baixa e a reabertura leem as parcelas pela mesma função', () => {
  const start = core.indexOf('window.erpSalesBridge={');
  assert.match(core.slice(start, start + 300), /receivables:_vendaContasReceber\(\)/);
  for (const name of ['function _vendaNoBanco(v){', 'function _vendaBaixaPrevista(v){']) {
    const from = core.indexOf(name);
    const body = core.slice(from, core.indexOf('\n}\n', from));
    assert.match(body, /_vendaContasReceber\(\)/);
    assert.doesNotMatch(body, /CONTAS_RECEBER/);
  }
});
