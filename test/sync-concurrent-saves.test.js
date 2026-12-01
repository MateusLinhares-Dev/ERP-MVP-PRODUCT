import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const sync = readFileSync(new URL('../public/legacy/firebase-sync.js', import.meta.url), 'utf8');
const start = sync.indexOf('  function _fbFiltrarJaEnviado(dados){');
const end = sync.indexOf('  function _dividirEmLotes(', start);

function filters() {
  const ctx = { window: {}, console, _fbEnviadoOk: {}, _fbRejeitadoIgual: () => false };
  runInNewContext(sync.slice(start, end) + ';this.base=_fbRegistrarBaseConfirmada;this.filter=_fbFiltrarJaEnviado;', ctx);
  return ctx;
}

test('primeiro salvamento da sessão não regrava lista nem valor simples que já está igual na nuvem', () => {
  const ctx = filters();
  ctx.base({ _ts: 1, metais: ['COBRE MEL', 'LATINHA'], viagemLimite: '300', estoque: { ANTIMONIO: { inicial: 0 } } });
  const out = ctx.filter({ _ts: 2, metais: ['COBRE MEL', 'LATINHA'], viagemLimite: '300', 'estoque/ANTIMONIO': { inicial: 0 } });
  assert.deepEqual(Object.keys(out), ['_ts']);
});

test('lista ou valor que mudou continua sendo enviado', () => {
  const ctx = filters();
  ctx.base({ metais: ['COBRE MEL'], viagemLimite: '300' });
  const out = ctx.filter({ metais: ['COBRE MEL', 'MATERIAL NOVO'], viagemLimite: '400', 'estoque/ANTIMONIO': { inicial: 900 } });
  assert.deepEqual(Object.keys(out).sort(), ['estoque/ANTIMONIO', 'metais', 'viagemLimite']);
});

test('depois de salvar, o computador relê a cópia local para pegar gravação de outro feita ao mesmo tempo', () => {
  assert.match(sync, /else if\(typeof _fbVerificarDepoisDeSalvar==='function'\) _fbVerificarDepoisDeSalvar\(\);/);
  assert.match(sync, /let _fbDeferredSyncTimer=null;\n    _fbVerificarDepoisDeSalvar=function\(\)\{ _fbAgendarSyncCompletoDeferido\(\); \};/);
  const deferred = sync.slice(sync.indexOf('function _fbAgendarSyncCompletoDeferido(){'), sync.indexOf("const _fbTsRef=window._fbDB.ref('erp/_ts');"));
  assert.match(deferred, /if\(tab==='chat'\|\|digitando\|\|modal\)\{\n\s+_fbDeferredSyncTimer=setTimeout\(tentar,1200\);/);
});
