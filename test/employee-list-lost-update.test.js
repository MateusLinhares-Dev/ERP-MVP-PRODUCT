import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext, createContext } from 'node:vm';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const sync = readFileSync(new URL('../public/legacy/firebase-sync.js', import.meta.url), 'utf8');
const plain = (value) => JSON.parse(JSON.stringify(value));

function pc(cloud, local, { canHR = true } = {}) {
  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  localStorage.setItem('mm_funcionarios_edit', JSON.stringify(local));
  const calls = { paths: [], tombstones: [] };
  const window = {
    _fbDB: {
      ref: (path) => ({
        path,
        update: async (value) => {
          calls.tombstones.push([path, plain(value)]);
          cloud.funcEditDel = { ...(cloud.funcEditDel || {}), ...value };
        },
        set: async (value) => { cloud.funcEdit = plain(value); },
      }),
    },
    __erpRunTransaction: async (ref, update) => {
      calls.paths.push(ref.path);
      const next = update(plain(cloud.funcEdit ?? null));
      cloud.funcEdit = plain(next);
      return { committed: true, snapshot: { val: () => plain(next) } };
    },
  };
  const ctx = createContext({
    window,
    localStorage,
    FUNCIONARIOS: local.slice(),
    _rtdbClaimsAtuais: async () => ({ erpAccess: true, canHR }),
    _rtdbPodeAcessar: (node, mode, claims) => claims.canHR === true,
  });
  const start = core.indexOf('let _funcEditSnapJSON = null;');
  const end = core.indexOf('const _CHAVES_DELETED_ARRAYS', start);
  runInNewContext(core.slice(start, end), ctx);
  const s = sync.indexOf('async function _funcEditGravarNaNuvem(locais){');
  const e = sync.indexOf('async function _fbSalvarAgora(){', s);
  runInNewContext(sync.slice(s, e) + '\nthis._funcEditGravarNaNuvem=_funcEditGravarNaNuvem;', ctx);
  const load = (remote, remoteDel) => {
    const merged = ctx._mesclarFuncEdit(remote, remoteDel);
    runInNewContext('_funcEditBase=_funcEditMapa(remoto);', Object.assign(ctx, { remoto: remote }));
    ctx.localStorage.setItem('mm_funcionarios_edit', JSON.stringify(merged));
    return merged;
  };
  return { ctx, calls, store, load };
}

const emp = (mat, nome, upd, extra = {}) => ({ mat, nome, sal: 2000, status: 'Ativo', _upd: upd, ...extra });

test('dois computadores editando funcionários diferentes: um não apaga a edição do outro', async () => {
  const cloud = { funcEdit: [emp('001', 'ANA', 1), emp('002', 'BRUNO', 1)] };
  const a = pc(cloud, plain(cloud.funcEdit));
  const b = pc(cloud, plain(cloud.funcEdit));
  a.load(plain(cloud.funcEdit));
  b.load(plain(cloud.funcEdit));

  const telaA = [emp('001', 'ANA PAULA', 5), emp('002', 'BRUNO', 1)];
  await a.ctx._funcEditGravarNaNuvem(telaA);
  assert.equal(cloud.funcEdit[0].nome, 'ANA PAULA');

  const telaB = [emp('001', 'ANA', 1), emp('002', 'BRUNO', 6, { cargo: 'MOTORISTA' })];
  await b.ctx._funcEditGravarNaNuvem(telaB);
  assert.deepEqual(plain(cloud.funcEdit).map((f) => [f.mat, f.nome, f.cargo || '']), [
    ['001', 'ANA PAULA', ''],
    ['002', 'BRUNO', 'MOTORISTA'],
  ]);
  assert.deepEqual(b.calls.paths, ['erp/funcEdit']);
});

test('tela velha não volta um funcionário editado depois pelo outro computador', async () => {
  const cloud = { funcEdit: [emp('001', 'ANA PAULA', 9)] };
  const b = pc(cloud, [emp('001', 'ANA', 1)]);
  runInNewContext('_funcEditBase=null;', b.ctx);
  await b.ctx._funcEditGravarNaNuvem([emp('001', 'ANA', 1)]);
  assert.equal(cloud.funcEdit[0].nome, 'ANA PAULA');
});

test('funcionário excluído não volta quando outro computador relê os dados', async () => {
  const cloud = { funcEdit: [emp('001', 'ANA', 1), emp('009', 'CADASTRO ERRADO', 2)] };
  const a = pc(cloud, plain(cloud.funcEdit));
  const b = pc(cloud, plain(cloud.funcEdit));
  a.load(plain(cloud.funcEdit));
  b.load(plain(cloud.funcEdit));

  runInNewContext('_funcEditMarcarExcluido("009");', a.ctx);
  await a.ctx._funcEditGravarNaNuvem([emp('001', 'ANA', 1)]);
  assert.deepEqual(plain(cloud.funcEdit).map((f) => f.mat), ['001']);
  assert.equal(a.calls.tombstones.length, 1);
  assert.ok(cloud.funcEditDel['009'] > 0);
  assert.equal(a.store.has('mm_funcedit_del'), false);

  const merged = b.ctx._mesclarFuncEdit(plain(cloud.funcEdit), plain(cloud.funcEditDel));
  assert.deepEqual(plain(merged).map((f) => f.mat), ['001']);
  assert.equal(b.ctx._funcEditDifere(merged, plain(cloud.funcEdit)), false);
});

test('exclusão pendente não some se a tela reler os dados antes de enviar', () => {
  const cloud = { funcEdit: [emp('001', 'ANA', 1), emp('009', 'CADASTRO ERRADO', 2)] };
  const a = pc(cloud, [emp('001', 'ANA', 1)]);
  runInNewContext('_funcEditMarcarExcluido("009");', a.ctx);
  const merged = a.ctx._mesclarFuncEdit(plain(cloud.funcEdit), undefined);
  assert.deepEqual(plain(merged).map((f) => f.mat), ['001']);
  assert.ok(a.store.has('mm_funcedit_del'));
});

test('funcionário novo que a nuvem perdeu volta a ser enviado; empate fica com a nuvem', () => {
  const cloud = { funcEdit: [emp('001', 'ANA', 1), emp('002', 'BRUNO', 3)] };
  const a = pc(cloud, [emp('001', 'ANA', 1), emp('002', 'BRUNO S', 3), emp('010', 'AGEU', 4)]);
  const merged = a.load(plain(cloud.funcEdit));
  assert.deepEqual(plain(merged).map((f) => [f.mat, f.nome]), [
    ['001', 'ANA'],
    ['002', 'BRUNO'],
    ['010', 'AGEU'],
  ]);
  assert.equal(a.ctx._funcEditDifere(merged, plain(cloud.funcEdit)), true);
});

test('edição local mais nova que a nuvem continua valendo ao reler', () => {
  const cloud = { funcEdit: [emp('001', 'ANA', 1)] };
  const a = pc(cloud, [emp('001', 'ANA PAULA', 7)]);
  const merged = a.ctx._mesclarFuncEdit(plain(cloud.funcEdit), undefined);
  assert.equal(merged[0].nome, 'ANA PAULA');
  assert.equal(a.ctx._funcEditDifere(merged, plain(cloud.funcEdit)), true);
});

test('usuário sem permissão de RH não grava a lista de funcionários', async () => {
  const cloud = { funcEdit: [emp('001', 'ANA', 1)] };
  const a = pc(cloud, [emp('001', 'X', 9)], { canHR: false });
  await a.ctx._funcEditGravarNaNuvem([emp('001', 'X', 9)]);
  assert.equal(cloud.funcEdit[0].nome, 'ANA');
  assert.deepEqual(a.calls.paths, []);
});

test('salvar envia a lista de funcionários pela transação e o resto do lote segue se ela falhar', () => {
  assert.match(sync, /if\('funcEdit' in dados\)\{ _funcEditParaEnviar=dados\.funcEdit; delete dados\.funcEdit; \}/);
  assert.match(sync, /return _funcEditGravarNaNuvem\(_funcEditParaEnviar\)\n\s+\.then\(\(gravouFunc\)=>_enviarDadosEmLotes\(dados, 150\*1024, gravouFunc===true\), \(erroFunc\)=>_enviarDadosEmLotes\(dados, 150\*1024\)\.then\(\(\)=>\{ throw erroFunc; \}\)\)/);
  assert.match(sync, /if\(avisarOutros===true && _tsAviso!==undefined\)\{\n\s+const claimsAviso=await _rtdbClaimsAtuais\(\);\n\s+await _enviarMapaErp\(\{_ts:_tsAviso,_user:String\(claimsAviso\.erpUser\|\|''\)\}\);/);
  assert.equal((sync.match(/_funcEditLista\(d\.funcEdit\)\.length && _funcEditDifere\(_mrgFE2?, d\.funcEdit\)/g) || []).length, 2);
  assert.doesNotMatch(core, /localStorage\.removeItem\('mm_funcedit_del'\); \}catch\(e\)\{\}\n\s+function pontos/);
  assert.match(core, /const f=matEdit\?FUNCIONARIOS\.find\(x=>x&&x\.mat===matEdit\):FUNCIONARIOS\[idx\];/);
});
