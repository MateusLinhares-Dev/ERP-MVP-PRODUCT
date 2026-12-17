import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const sync = fs.readFileSync(new URL('../public/legacy/firebase-sync.js', import.meta.url), 'utf8');
const begin = sync.indexOf('  function _fbMesclarPorChave(');
const end = sync.indexOf('  function _fbRegistrarBaseConfirmada(d){', begin);
const helpers = sync.slice(begin, end);
const plain = (v) => JSON.parse(JSON.stringify(v));

function context({ base = {}, custo = {}, storage = {}, veic = [], manut = [] } = {}) {
  const store = { ...storage };
  const ctx = {
    _fbEnviadoOk: { ...base },
    CUSTO_CASA: custo,
    VEICPESS_DB: veic,
    MANUTPESS_DB: manut,
    localStorage: {
      getItem: (k) => (Object.hasOwn(store, k) ? store[k] : null),
      setItem: (k, v) => {
        store[k] = String(v);
      },
      removeItem: (k) => {
        delete store[k];
      },
    },
    _fbNoLido: (d, no) => Object.hasOwn(d, no) || (Array.isArray(d._lidos) && d._lidos.includes(no)),
  };
  vm.createContext(ctx);
  vm.runInContext(helpers, ctx);
  return { ctx, store };
}

const itemA = { desc: 'Luz', valor: 100 };
const itemB = { desc: 'Água', valor: 50 };

test('Custo da Casa: mês que este computador não mexeu recebe o lançamento feito no outro computador', () => {
  const { ctx, store } = context({ base: { 'custosCasa/2026-11': JSON.stringify([itemA]) }, custo: { '2026-11': [itemA] } });
  vm.runInContext('_fbMesclarSemDonoNoServidor(' + JSON.stringify({ custosCasa: { '2026-11': [itemA, itemB] } }) + ')', ctx);
  assert.deepEqual(plain(ctx.CUSTO_CASA), { '2026-11': [itemA, itemB] });
  assert.deepEqual(JSON.parse(store.mm_custo_casa), { '2026-11': [itemA, itemB] });
});

test('Custo da Casa: edição deste computador ainda não confirmada não é trocada pela da nuvem', () => {
  const mine = [itemA, { desc: 'Gás', valor: 80 }];
  const { ctx } = context({ base: { 'custosCasa/2026-11': JSON.stringify([itemA]) }, custo: { '2026-11': mine } });
  vm.runInContext('_fbMesclarSemDonoNoServidor(' + JSON.stringify({ custosCasa: { '2026-11': [itemA, itemB] } }) + ')', ctx);
  assert.deepEqual(plain(ctx.CUSTO_CASA['2026-11']), mine);
});

test('Custo da Casa: mês novo chega, mês apagado na nuvem sai, mês criado aqui e ainda não enviado fica', () => {
  const { ctx } = context({
    base: { 'custosCasa/2026-10': JSON.stringify([itemB]) },
    custo: { '2026-10': [itemB], '2026-12': [itemA] },
  });
  vm.runInContext('_fbMesclarSemDonoNoServidor(' + JSON.stringify({ custosCasa: { '2026-11': [itemA] } }) + ')', ctx);
  assert.deepEqual(plain(ctx.CUSTO_CASA), { '2026-11': [itemA], '2026-12': [itemA] });
});

test('nó que não veio na leitura não é mexido', () => {
  const { ctx, store } = context({ custo: { '2026-11': [itemA] }, storage: { mm_viagem_limite: '500' } });
  vm.runInContext('_fbMesclarSemDonoNoServidor({})', ctx);
  assert.deepEqual(plain(ctx.CUSTO_CASA), { '2026-11': [itemA] });
  assert.equal(store.mm_viagem_limite, '500');
});

test('Veículos de fornecedor: chegam ao outro computador e a edição local pendente fica', () => {
  const placaA = [{ motorista: 'JOAO', placa: 'AAA1A11' }];
  const placaB = [{ motorista: 'ANA', placa: 'BBB2B22' }];
  const { ctx, store } = context({
    base: { 'fornVeiculos/F1': JSON.stringify([]), 'fornVeiculos/F2': JSON.stringify(placaA) },
    storage: { mm_forn_veiculos: JSON.stringify({ F1: [], F2: placaB }) },
  });
  vm.runInContext('_fbMesclarSemDonoNoServidor(' + JSON.stringify({ fornVeiculos: { F1: placaA, F2: placaA } }) + ')', ctx);
  assert.deepEqual(JSON.parse(store.mm_forn_veiculos), { F1: placaA, F2: placaB });
});

test('Veículos pessoais, manutenções e limite da viagem seguem a mesma regra', () => {
  const v1 = { id: 'v1', placa: 'CCC3C33' };
  const m1 = { id: 'm1', veiId: 'v1' };
  const { ctx, store } = context({
    base: { veicPess: JSON.stringify([v1]), viagemLimite: JSON.stringify('300') },
    veic: [v1],
    manut: [],
    storage: { mm_viagem_limite: '300' },
  });
  vm.runInContext('_fbMesclarSemDonoNoServidor(' + JSON.stringify({ veicPess: [v1, { id: 'v2' }], manutPess: { a: m1 }, viagemLimite: '450' }) + ')', ctx);
  assert.deepEqual(plain(ctx.VEICPESS_DB), [v1, { id: 'v2' }]);
  assert.deepEqual(plain(ctx.MANUTPESS_DB), [m1]);
  assert.equal(store.mm_viagem_limite, '450');

  const pending = context({ base: { veicPess: JSON.stringify([v1]) }, veic: [v1, { id: 'novo' }] });
  vm.runInContext('_fbMesclarSemDonoNoServidor(' + JSON.stringify({ veicPess: [v1, { id: 'v2' }] }) + ')', pending.ctx);
  assert.deepEqual(plain(pending.ctx.VEICPESS_DB), [v1, { id: 'novo' }]);
});

test('a mesclagem do outro computador chama a regra antes de registrar a base confirmada', () => {
  const merge = sync.slice(sync.indexOf('const _fbTsOnValue = snap => {'), sync.indexOf('let _fbTsRetryTimer=null;'));
  const call = merge.indexOf('_fbMesclarSemDonoNoServidor(d);');
  assert.ok(call > 0);
  assert.ok(call < merge.indexOf('if(_fbConf2) _fbRegistrarBaseConfirmada(d);'));
});
