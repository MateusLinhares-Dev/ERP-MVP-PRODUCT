import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');

const slice = (source, start, end) => {
  const from = source.indexOf(start);
  assert.ok(from >= 0, start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(to > from, end);
  return source.slice(from, to);
};

function chequeBanks(claims, { bancos = [], directory = null } = {}) {
  const calls = [];
  const ctx = {
    window: { __ERP_RTD_CLAIMS__: claims, renderChequesCompensar: () => calls.push('render') },
    BANCOS_DB: bancos,
    ERP_BUSINESS_CONFIG: { chequeBanks: [] },
    _erpBankDirectory: directory || { ready: false, pending: null, error: '', banks: [] },
    _erpBankDirectoryUser: () => ({ uid: 'u1' }),
    _erpBankDirectoryLoad: () => {
      calls.push('load');
      return Promise.resolve(true);
    },
    Promise,
  };
  runInNewContext(
    slice(core, 'function _cfgChequeBanks(){', 'function _cfgChequeBankNames(){') +
      slice(core, 'function _chqBancosDoServidor(){', 'window.erpChequeControlSnapshot=function(){') +
      ';this.bancos=_cfgChequeBanks;this.carregar=_chqBancosDoServidor;',
    ctx,
  );
  return { ctx, calls };
}

test('cheques a compensar: perfil sem permissão de bancos não pede a lista ao servidor nem mostra erro', () => {
  const semBanco = chequeBanks({ admin: false, canHR: true });
  semBanco.ctx.carregar();
  assert.deepEqual(semBanco.calls, []);
  const semClaims = chequeBanks(null);
  semClaims.ctx.carregar();
  assert.deepEqual(semClaims.calls, []);
  const financeiro = chequeBanks({ admin: false, canFinance: true });
  financeiro.ctx.carregar();
  assert.deepEqual(financeiro.calls, ['load']);
  const comBancos = chequeBanks({ admin: false, canFinance: true }, { bancos: [{ cod: 'BC-001', banco: 'sicredi' }] });
  comBancos.ctx.carregar();
  assert.deepEqual(comBancos.calls, []);
});

test('cheques a compensar: bancos vindos do servidor seguem a ordem do cadastro, igual a quem lê os bancos', () => {
  const directory = {
    ready: true,
    pending: null,
    error: '',
    banks: [
      { cod: 'BC-014', banco: 'caixa' },
      { cod: 'BC-016', banco: 'cheque terceiros' },
      { cod: 'BC-002', banco: 'santander manuela' },
      { cod: 'BC-010', banco: 'sicredi c.i.e' },
      { cod: 'BC-001', banco: 'sicredi manuela' },
    ],
  };
  const doServidor = chequeBanks({ canFinance: true }, { directory }).ctx.bancos();
  const doCadastro = chequeBanks(
    { canFinance: true },
    { bancos: directory.banks.slice().sort((a, b) => a.cod.localeCompare(b.cod, 'pt-BR', { numeric: true })) },
  ).ctx.bancos();
  assert.deepEqual(
    doServidor.map((b) => b.name),
    ['sicredi manuela', 'santander manuela', 'sicredi c.i.e', 'caixa', 'cheque terceiros'],
  );
  assert.deepEqual(JSON.stringify(doServidor), JSON.stringify(doCadastro));
  assert.deepEqual(
    directory.banks.map((b) => b.cod),
    ['BC-014', 'BC-016', 'BC-002', 'BC-010', 'BC-001'],
  );
});

test('adiantamentos: só busca nomes de fornecedores no servidor quando o perfil tem Adiantamentos', () => {
  const render = slice(core, 'function _adtListaSnapshot(){', 'window.erpAdvanceListBridge=');
  assert.match(render, /if\(semNome&&window\.__ERP_RTD_CLAIMS__&&window\.__ERP_RTD_CLAIMS__\.canAdvances===true&&/);
  assert.match(render, /_adtCarregarContasPermitidas\(\)/);
});

test('painel: cartão sem permissão mostra traço e o motivo, nunca zero', () => {
  const dash = slice(core, 'const _dashClaims=', 'function ');
  for (const motivo of ['Sem acesso a Compras', 'Sem acesso a Vendas', 'Precisa de Compras e Vendas', 'Sem acesso a Cheques']) {
    assert.ok(dash.includes(motivo), motivo);
  }
  assert.match(dash, /canPurchasing/);
  assert.match(dash, /canSales/);
  assert.match(dash, /canInventory/);
});
