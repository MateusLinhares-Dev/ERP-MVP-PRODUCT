import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const phase2 = readFileSync(new URL('../public/modules/phase2/phase2-feedback.js', import.meta.url), 'utf8');

function slice(name) {
  const start = core.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name);
  return core.slice(start, core.indexOf('\nfunction ', start + 10));
}

function makeSync(name, options, store = {}) {
  const localStorage = {
    getItem: (key) => (key in store ? store[key] : null),
    setItem: (key, value) => { store[key] = String(value); }
  };
  const ctx = { localStorage, window: { __ERP_SERVER_TIME_OFFSET__: 0 }, console, Date, lista: [] };
  runInNewContext(slice('_criarSincroniaPorChave') + '\nvar sync=_criarSincroniaPorChave(' + JSON.stringify(name) + ', lista, "VE", ' + JSON.stringify(options) + ');', ctx);
  return { sync: ctx.sync, lista: ctx.lista, store };
}

test('placa excluída e cadastrada de novo depois aparece no computador que excluiu e não é apagada', () => {
  const store = {};
  const first = makeSync('frota', { idDigitado: true }, store);
  first.lista.push({ id: 'tesoura', tipo: 'Máquina' });
  first.sync.remover(0);
  assert.ok(first.sync.deletedSet.has('tesoura'));
  const later = makeSync('frota', { idDigitado: true }, store);
  later.sync.carregarDeRemoto({ tesoura: { id: 'tesoura', tipo: 'Máquina', _criadoEm: Date.now() + 1000 } }, true);
  assert.deepEqual(later.lista.map((v) => v.id), ['tesoura']);
  assert.ok(!later.sync.deletedSet.has('tesoura'));
  assert.ok(!JSON.parse(store.mm_frota_deletados).includes('tesoura'));
});

test('cópia antiga do veículo excluído continua escondida', () => {
  const store = {};
  const first = makeSync('frota', { idDigitado: true }, store);
  first.lista.push({ id: '01', _criadoEm: 5 });
  first.sync.remover(0);
  const later = makeSync('frota', { idDigitado: true }, store);
  later.sync.carregarDeRemoto({ '01': { id: '01', _criadoEm: 5 }, '02': { id: '02' } }, true);
  assert.deepEqual(later.lista.map((v) => v.id), ['02']);
  later.sync.carregarDeRemoto({ '01': { id: '01' } }, false);
  assert.deepEqual(later.lista.map((v) => v.id), ['02']);
});

test('listas com código gerado não mudam: item excluído continua escondido', () => {
  const store = {};
  const first = makeSync('manutencao', undefined, store);
  first.lista.push({ id: 'MN1' });
  first.sync.remover(0);
  const later = makeSync('manutencao', undefined, store);
  later.sync.carregarDeRemoto({ MN1: { id: 'MN1', _criadoEm: Date.now() + 5000 } }, true);
  assert.deepEqual(later.lista, []);
  assert.equal(store.mm_manutencao_deletados_em, undefined);
});

test('liberar tira a placa da lista de excluídos', () => {
  const { sync, lista, store } = makeSync('frota', { idDigitado: true });
  lista.push({ id: 'ABC1D23' });
  sync.remover(0);
  sync.liberar('ABC1D23');
  assert.ok(!sync.deletedSet.has('ABC1D23'));
  assert.deepEqual(JSON.parse(store.mm_frota_deletados_em), {});
});

test('frota sincroniza com placa digitada e a troca de placa leva manutenções e anexos', () => {
  assert.match(core, /_criarSincroniaPorChave\('frota', FROTA_DB, 'VE', \{idDigitado:true\}\)/);
  const save = slice('salvarEditVeiculo');
  for (const part of ["getElementById('ev-orig')", '_frotaPlacaInvalida(novoId)', '_frotaPlacaEmUso(novoId, v)', "docsKey:_frDocsKey(v)", '_syncFrota.liberar(novoId)', '_syncFrota.remover(idx)', 'm.veiId=novoId', 'saveManutencao()']) assert.ok(save.includes(part), part);
  const create = slice('salvarNovoVeiculo');
  for (const part of ['_frotaPlacaInvalida(id)', '_frotaPlacaEmUso(id)', '_syncFrota.liberar(id)', '_criadoEm:_syncFrota.agora()']) assert.ok(create.includes(part), part);
  for (const fn of ['frDocAdd', 'frDocVer', 'frDocExcluir']) assert.ok(slice(fn).includes('_frDocsKey(v)'), fn);
});

test('placa com caractere que a nuvem não aceita é recusada', () => {
  const ctx = {};
  runInNewContext(slice('_frotaPlacaInvalida') + '\nvar r=[_frotaPlacaInvalida(""),_frotaPlacaInvalida("GARRA/01"),_frotaPlacaInvalida("ABC.1234"),_frotaPlacaInvalida("GARRA-01"),_frotaPlacaInvalida("EMP 02")];', ctx);
  assert.ok(ctx.r[0] && ctx.r[1] && ctx.r[2]);
  assert.equal(ctx.r[3], '');
  assert.equal(ctx.r[4], '');
});

test('botões da lista e da ficha usam a placa, não a posição na lista', () => {
  const render = slice('renderFrota');
  for (const fn of ['editVeiculo', 'frotaDocsModal', 'excluirVeiculo']) assert.ok(render.includes(fn + "('+_jsArg(v.id)+')"), fn);
  const ficha = slice('frotaFicha');
  assert.ok(ficha.includes("editVeiculo('+_jsArg(v.id)+')"));
  assert.ok(ficha.includes("frotaDocsModal('+_jsArg(v.id)+')"));
  assert.ok(ficha.includes("editManutencao('+(m.id?_jsArg(m.id):idx)+')"));
  assert.ok(!/vIdx/.test(ficha));
  assert.ok(!/vIdx/.test(phase2));
  assert.ok(phase2.includes("editVeiculo(${esc(JSON.stringify(String(v.id||'')))})"));
  assert.ok(phase2.includes('editManutencao(${m.id?esc(JSON.stringify(String(m.id))):idx})'));
  const saveMaint = slice('salvarEditManutencao');
  assert.ok(saveMaint.includes("getElementById('em-id')"));
  assert.ok(saveMaint.includes('m._upd=Date.now()'));
  const delMaint = slice('excluirManutencao');
  assert.ok(delMaint.indexOf('_manutIdx(ref)') < delMaint.indexOf('confirm('));
});

test('_frotaIdx aceita posição ou placa', () => {
  const ctx = { FROTA_DB: [{ id: '01' }, null, { id: 'MBK7702' }] };
  runInNewContext(slice('_frotaIdx') + '\nvar r=[_frotaIdx(0),_frotaIdx(1),_frotaIdx("MBK7702"),_frotaIdx("01"),_frotaIdx("X")];', ctx);
  assert.deepEqual(Array.from(ctx.r), [0, -1, 2, 0, -1]);
});
