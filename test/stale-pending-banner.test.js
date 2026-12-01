import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const sync = readFileSync(new URL('../public/legacy/firebase-sync.js', import.meta.url), 'utf8');
const start = sync.indexOf('  const _fbSaveReceipt = {');
const end = sync.indexOf('  function _filtrarAdiantamentosExcluidos(', start);

function load(flag) {
  const storage = new Map(flag == null ? [] : [['mm_fb_pendente', flag]]);
  const events = [];
  const ctx = {
    window: {},
    localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)) },
    document: { dispatchEvent: (e) => events.push(e.detail) },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } },
  };
  runInNewContext(sync.slice(start, end) + ';this.receipt=_fbSaveReceipt;this.discard=_fbDescartarPendenteAnterior;this.publish=_fbPublicarRecibo;', ctx);
  return { ctx, storage, events };
}

test('aviso de pendência de outra sessão some quando não há nada para enviar', () => {
  const { ctx, storage, events } = load('1');
  assert.equal(ctx.receipt.error, 'Alterações locais ainda não confirmadas na nuvem.');
  ctx.discard();
  assert.equal(storage.get('mm_fb_pendente'), '0');
  assert.equal(ctx.receipt.error, null);
  assert.equal(ctx.receipt.pending, false);
  assert.deepEqual(JSON.parse(JSON.stringify(events.at(-1))), { requested: 0, confirmed: 0, pending: false, error: null });
});

test('falha de gravação desta sessão continua avisando', () => {
  const { ctx } = load('1');
  ctx.publish({ requested: 1, pending: true, error: 'PERMISSION_DENIED' });
  ctx.discard();
  assert.equal(ctx.receipt.error, 'PERMISSION_DENIED');
  const fresh = load(null);
  assert.equal(fresh.ctx.receipt.error, null);
});

test('carga sem dados locais descarta a pendência anterior pelo mesmo caminho', () => {
  assert.match(sync, /if\(!temLocal\)\{ _fbDescartarPendenteAnterior\(\); _fbCarregarDaNuvem\(callback\); return; \}/);
});
