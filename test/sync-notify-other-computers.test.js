import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const core = fs.readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const sync = fs.readFileSync(new URL('../public/legacy/firebase-sync.js', import.meta.url), 'utf8');
const between = (source, start, end) => {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `Trecho não encontrado: ${start}`);
  return source.slice(a, b);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function valeScreen() {
  const notices = [];
  const store = {};
  const ctx = vm.createContext({
    setTimeout,
    clearTimeout,
    VALES_DB: [],
    localStorage: { setItem() {} },
    _syncVales: { remover() {}, marcarConfirmado() {} },
    firebase: { auth: () => ({ currentUser: { uid: 'u' } }) },
    window: {
      _fbDB: { ref: (path) => ({ path, set: async (v) => (store[path] = v) }) },
      __erpAvisarOutrosComputadores: async () => notices.push(Date.now()),
      __erpRunTransaction: async (ref, update) => {
        const next = update(store[ref.path] ?? null);
        if (next === undefined) return { committed: false, snapshot: { val: () => store[ref.path] ?? null } };
        store[ref.path] = next;
        return { committed: true, snapshot: { val: () => next } };
      },
    },
  });
  vm.runInContext(between(core, 'let _avisoOutrosTimer=null;', 'async function salvarValeFunc(){'), ctx);
  return { ctx, notices, store };
}

test('lançar, alterar e excluir vale avisa os outros computadores (a transação não muda erp/_ts sozinha)', async () => {
  const { ctx, notices, store } = valeScreen();
  const item = { id: 'VL1', mat: '7', data: '17/12/2026', valor: 12 };
  await ctx._valeCriarSeguro(item);
  await wait(350);
  assert.equal(notices.length, 1, 'lançar');
  const papel = { ...item, assinadoPapel: true };
  await ctx._valeAtualizarSeguro(item, papel);
  await wait(350);
  assert.equal(notices.length, 2, 'papel');
  await ctx._valeExcluirSeguro(papel);
  await wait(350);
  assert.equal(notices.length, 3, 'excluir');
  assert.equal(store['erp/vales/VL1'], null);
  assert.equal(store['erp/valesDeleted/VL1'], true);
});

test('papel em lote manda um aviso só, não um por vale', async () => {
  const { ctx, notices } = valeScreen();
  for (let i = 0; i < 5; i++) await ctx._valeCriarSeguro({ id: 'VL' + i, mat: '7', valor: i + 1 });
  await wait(350);
  assert.equal(notices.length, 1);
});

test('gravação recusada não avisa ninguém', async () => {
  const { ctx, notices, store } = valeScreen();
  store['erp/vales/VL1'] = { id: 'VL1', valor: 99 };
  await assert.rejects(ctx._valeAtualizarSeguro({ id: 'VL1', valor: 10 }, { id: 'VL1', valor: 11 }), /modificado em outra sessão/);
  await wait(350);
  assert.equal(notices.length, 0);
});

test('o aviso grava erp/_ts e o usuário, e este computador não se recarrega com o próprio aviso', () => {
  const code = between(sync, 'window.__erpAvisarOutrosComputadores=async function(){', 'function fbSalvar() {');
  assert.match(code, /_fbTsPendentesProprios\.add\(ts\)/);
  assert.match(code, /window\._fbUltimoTs=ts/);
  assert.match(code, /_enviarMapaErp\(\{_ts:ts,_user:String\(claims\.erpUser\|\|''\)\}\)/);
  assert.match(code, /catch\(e\)\{\s*window\._fbTsPendentesProprios\.delete\(ts\)/);
  const listener = between(sync, 'const _fbTsOnValue = snap => {', '_fbAgendarSyncCompletoDeferido();');
  assert.match(listener, /_fbTsPendentesProprios\.has\(ts\)/);
});

test('importação do cartão de ponto (RH iD) também avisa os outros computadores', () => {
  const code = between(core, "await window._fbDB.ref('erp/pontoBatidas').update(updates);", "showToast('Cartões do RH iD salvos no Firebase.'");
  assert.match(code, /_avisarOutrosComputadores\(\);/);
});
