import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const slice = (from, to) => {
  const start = core.indexOf(from);
  const end = core.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return core.slice(start, end);
};

function inactive(suppliers, ticketsBySupplier, today) {
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [today]));
    }
  }
  const ctx = {
    Date: FixedDate,
    Math,
    isNaN,
    getFornAtivos: () => suppliers,
    ticketsDeForn: (cod) => ticketsBySupplier[cod] || [],
  };
  runInNewContext(slice('function _fmtDataBR(', 'const fmt = v =>') + '\n' + slice('function calcFornInativos(', 'function renderFornInativos(') + '\nthis.calc=calcFornInativos;', ctx);
  return JSON.parse(JSON.stringify(ctx.calc()));
}

test('painel: compra do servidor (data AAAA-MM-DD) conta como entrega; só fica quem passou de 30 dias ou nunca entregou', () => {
  const suppliers = [
    { cod: 'F661', nome: 'SAMOEL EVANGELISTA FILHO' },
    { cod: 'F001', nome: 'NARDO' },
    { cod: 'F002', nome: 'ANTIGO' },
    { cod: 'F003', nome: 'NUNCA ENTREGOU' },
  ];
  const tickets = {
    F661: [{ ticket: 'T3197', data: '2026-12-10' }, { ticket: 'T3062', data: '2026-12-09' }],
    F001: [{ ticket: 'T1', data: '05/12/2026' }],
    F002: [{ ticket: 'T2', data: '2026-11-01' }, { ticket: 'T3', dataCompra: '2026-11-02' }],
  };
  const list = inactive(suppliers, tickets, '2026-12-11T12:00:00');
  assert.deepEqual(list.map((i) => [i.cod, i.dias]), [
    ['F002', '39 dias sem entrega'],
    ['F003', 'sem entrega registrada'],
  ]);
});

test('ficha do fornecedor: pagamento de compra de outro cadastro com o mesmo nome não entra na ficha (MAICON DO CARMO F696 x F697)', () => {
  const ficha = slice('function _ffLedgerInput(', 'function ffAbrirEdicao(');
  assert.match(ficha, /return !!tkPg && _ticketDoForn\(tkPg,forn,forn\.nome\);/);
  assert.doesNotMatch(ficha, /tkPg\.fornecedor===forn\.nome/);
  const ctx = { _fornChaveNome: (n) => String(n || '').trim().toUpperCase() };
  runInNewContext(slice('function _ticketDoForn(', 'function balIniciarNovaSessao(') + '\nthis.match=_ticketDoForn;', ctx);
  const t2035 = { ticket: 'T2035', fornecedorCod: 'F696', fornecedor: 'MAICON DO CARMO' };
  assert.equal(ctx.match(t2035, { cod: 'F696', nome: 'MAICON DO CARMO' }, 'MAICON DO CARMO'), true);
  assert.equal(ctx.match(t2035, { cod: 'F697', nome: 'MAICON DO CARMO' }, 'MAICON DO CARMO'), false);
  const legacy = { ticket: 'T9', fornecedor: 'NOME ANTIGO' };
  assert.equal(ctx.match(legacy, { cod: 'F5', nome: 'NOME NOVO', nomesAnteriores: ['NOME ANTIGO'] }, 'NOME NOVO'), true, 'compra antiga sem código continua pelo nome');
});
