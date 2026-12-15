import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expensePayables, listExpensePayables } from '../server/modules/payables/index.ts';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');

const payables = {
  CP1: {
    id: 'CP1',
    tipoForn: 'despesa',
    cat: 'Outros',
    cred: 'BRADESCO',
    desc: 'plano de saude (2/24)',
    venc: '20/12/2026',
    valor: 7196.05,
    status: 'Pendente',
    bancoNome: 'sicredi manuela',
    criadoPor: 'elaine',
    obs: 'interno',
  },
  CP2: { id: 'CP2', tipoForn: 'compra', cred: 'GAUCHO', valor: 146655.16, status: 'Pendente' },
  CP3: { id: 'CP3', tipoForn: 'despesa', cat: 'Energia', despId: 'D1', valor: 500, status: 'Pago', empresa: 'MABOR', pagamentos: [{ valor: 500, adt: 0, data: '01/12/2026', banco: 'X' }] },
  CP4: { id: 'CP4', tipoForn: 'despesa', cat: 'Seguro', valor: 10, status: 'Pendente' },
};
const banks = { B1: { cod: 'BC-001', banco: 'sicredi manuela', empresa: 'MANUELA' } };

test('despesas: só contas que não são de compra, sem excluídas, com a empresa do banco e poucos campos', () => {
  const rows = expensePayables(payables, { CP4: true }, banks);
  assert.deepEqual(
    rows.map((row) => row.id),
    ['CP1', 'CP3'],
  );
  assert.equal(rows[0].empresa, 'MANUELA');
  assert.equal(rows[1].empresa, 'MABOR');
  assert.equal(rows[1].despId, 'D1');
  assert.deepEqual(rows[1].pagamentos, [{ valor: 500, adt: 0 }]);
  assert.equal(JSON.stringify(rows).includes('criadoPor'), false);
  assert.equal(JSON.stringify(rows).includes('GAUCHO'), false);
});

test('despesas: só quem tem Despesas do grupo pode ler', async () => {
  const db = {
    ref: (path) => ({
      get: async () => ({ val: () => ({ 'erp/contasPagar': payables, 'erp/bancos': banks })[path] ?? null }),
    }),
  };
  const { payables: rows } = await listExpensePayables({ erpAccess: true, canExpenses: true }, { db });
  assert.deepEqual(
    rows.map((row) => row.id),
    ['CP1', 'CP3', 'CP4'],
  );
  for (const identity of [{ erpAccess: true, canPayables: true }, { erpAccess: false, canExpenses: true }])
    await assert.rejects(() => listExpensePayables(identity, { db }), { status: 403 });
});

function screen(claims, reply) {
  const calls = [];
  const ctx = {
    CONTAS_PAGAR: [{ id: 'LOCAL', tipoForn: 'despesa' }],
    DESP_DB: [{ id: 'D0' }],
    window: { __ERP_RTD_CLAIMS__: claims, _fbUltimoTs: 5 },
    firebase: { auth: () => ({ currentUser: { getIdToken: async () => 't' } }) },
    fetch: async (url) => {
      calls.push(url);
      return { ok: true, json: async () => reply };
    },
    document: { getElementById: () => ({ classList: { contains: () => true } }) },
    despAtualizar: () => calls.push('despAtualizar'),
    _cpParaDespesa: (c) => ({ id: 'CP:' + c.id }),
    console: { warn: () => {} },
  };
  const start = core.indexOf('const _despCPServidor=');
  runInNewContext(core.slice(start, core.indexOf('\nfunction _despStatusCel', start)), ctx);
  return { ctx, calls };
}

test('tela de despesas: quem não lê Contas a Pagar soma as contas do servidor; quem lê continua com as próprias', async () => {
  const only = screen({ canExpenses: true }, { payables: [{ id: 'CP1', tipoForn: 'despesa' }, { id: 'CP3', despId: 'D1' }] });
  assert.equal(only.ctx._despMescladas().length, 1);
  await only.ctx._despCPServidorAtualizar();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(JSON.parse(JSON.stringify(only.ctx._despMescladas())), [{ id: 'D0' }, { id: 'CP:CP1' }]);
  assert.deepEqual(only.calls, ['/api/finance/payables', 'despAtualizar']);
  const finance = screen({ canExpenses: true, canFinance: true }, { payables: [] });
  assert.deepEqual(JSON.parse(JSON.stringify(finance.ctx._despMescladas())), [{ id: 'D0' }, { id: 'CP:LOCAL' }]);
  assert.deepEqual(finance.calls, []);
});

test('tela de despesas: situação da conta e exclusão usam a mesma fonte', () => {
  for (const name of ['function despCpStatus(d){', 'async function excluirDespesa(id){']) {
    const from = core.indexOf(name);
    const body = core.slice(from, core.indexOf('\n}\n', from));
    assert.match(body, /_despContasPagar\(\)/);
    assert.doesNotMatch(body, /CONTAS_PAGAR/);
  }
});
