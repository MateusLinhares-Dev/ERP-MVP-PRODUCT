import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { staffDirectory, listStaffDirectory, canReadStaffDirectory } from '../server/modules/staff/index.ts';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const sync = readFileSync(new URL('../public/legacy/firebase-sync.js', import.meta.url), 'utf8');

const slice = (source, start, end) => {
  const from = source.indexOf(start);
  assert.ok(from >= 0, start);
  return source.slice(from, source.indexOf(end, from));
};

const rh = {
  0: { mat: 'F002', nome: 'BRUNO', cargo: 'AJUDANTE', status: 'Ativo', sal: 2100, cpf: '111', rg: '9', banco: 'X', _upd: 10 },
  1: { mat: 'F001', nome: 'ANA', cargo: 'MOTORISTA', status: 'Inativo', dataRescisao: '2026-12-01', sal: 3000, pis: '7', _upd: 10 },
  2: { mat: 'F003', nome: 'CARLOS', status: 'Ativo', sal: 1800, _upd: 5 },
  3: { mat: 'F004', nome: 'DANI', ativo: false, sal: 1, _upd: 20 },
  4: { mat: 'f002', nome: 'BRUNO DUPLICADO', _upd: 1 },
  5: { mat: '', nome: 'SEM MATRICULA' },
};

test('lista do servidor: só matrícula, nome, cargo, situação, empresa e rescisão, sem salário nem documentos, sem excluídos', () => {
  const list = staffDirectory(rh, { F003: 6, F004: 10 });
  assert.deepEqual(
    list.map((f) => f.mat),
    ['F001', 'F002', 'F004'],
  );
  for (const f of list) assert.deepEqual(Object.keys(f).sort(), ['ativo', 'cargo', 'dataRescisao', 'empresa', 'mat', 'nome', 'status']);
  assert.equal(JSON.stringify(list).includes('2100'), false);
  assert.equal(JSON.stringify(list).includes('cpf'), false);
  assert.deepEqual(list[0], { mat: 'F001', nome: 'ANA', cargo: 'MOTORISTA', status: 'Inativo', empresa: '', dataRescisao: '2026-12-01', ativo: true });
  assert.equal(list[2].ativo, false);
  assert.deepEqual(staffDirectory(Object.values(rh)).map((f) => f.mat), ['F001', 'F002', 'F003', 'F004']);
  assert.throws(() => staffDirectory(new Array(5001).fill({ mat: 'F1', nome: 'A' })), { status: 413 });
});

test('lista do servidor: RH, Almoxarifado/Coordenação, EPI e Frota podem ler; outros perfis recebem 403', async () => {
  const db = { ref: (path) => ({ get: async () => ({ val: () => (path === 'erp/funcEdit' ? rh : { F003: 6 }) }) }) };
  for (const claim of ['canHR', 'canCoordination', 'canSafetyGear', 'canFleet']) {
    const identity = { erpAccess: true, [claim]: true };
    assert.equal(canReadStaffDirectory(identity), true);
    const { employees } = await listStaffDirectory(db, identity);
    assert.deepEqual(employees.map((f) => f.mat), ['F001', 'F002', 'F004']);
  }
  for (const identity of [{ erpAccess: true, canPurchasing: true, canSales: true }, { erpAccess: false, canHR: true }]) {
    assert.equal(canReadStaffDirectory(identity), false);
    await assert.rejects(() => listStaffDirectory(db, identity), { status: 403 });
  }
});

function screen(funcionarios) {
  const calls = [];
  const selects = {
    'alx-mov-resp': { value: 'F002', options: [] },
    'adv-mat': { value: '', options: [] },
  };
  const ctx = {
    FUNCIONARIOS: funcionarios,
    window: {},
    CustomEvent: class {
      constructor(name, init) {
        this.name = name;
        this.detail = init && init.detail;
      }
    },
    document: {
      dispatchEvent: (e) => calls.push('event:' + e.detail.source),
      querySelector: () => null,
      getElementById: (id) => selects[id] || null,
    },
    renderEpi: () => calls.push('renderEpi'),
    coordFuncRender: () => calls.push('coordFuncRender'),
    _alxPopFuncSel: () => {
      selects['alx-mov-resp'].value = '';
      selects['alx-mov-resp'].options = ctx.FUNCIONARIOS.map((f) => ({ value: f.mat }));
      calls.push('_alxPopFuncSel');
    },
    _coordPopFuncs: () => calls.push('_coordPopFuncs'),
    _coordPopAdvFuncs: () => calls.push('_coordPopAdvFuncs'),
    populateViagemSelects: () => calls.push('populateViagemSelects'),
    populateCombustivelSelects: () => calls.push('populateCombustivelSelects'),
    localStorage: {
      setItem: () => calls.push('GRAVOU-LOCAL'),
      getItem: () => null,
    },
    fbSalvar: () => calls.push('GRAVOU-NUVEM'),
  };
  runInNewContext(
    slice(core, 'function _funcEditChave(f)', 'function _funcEditLista(v)') +
      slice(core, 'let _FUNC_DO_SERVIDOR=null;', 'window._erpAplicarFuncionariosDoServidor='),
    ctx,
  );
  return { ctx, calls, selects };
}

test('tela sem RH: lista vazia passa a ter os funcionários do servidor, sem gravar nada no navegador nem na nuvem', () => {
  const { ctx, calls, selects } = screen([]);
  const server = staffDirectory(rh, { F003: 6 });
  assert.equal(ctx._erpAplicarFuncionariosDoServidor(server), true);
  assert.deepEqual(ctx.FUNCIONARIOS.map((f) => f.mat), ['F001', 'F002', 'F004']);
  assert.equal(ctx.FUNCIONARIOS[2].ativo, false);
  assert.equal(ctx.FUNCIONARIOS[0].status, 'Inativo');
  assert.deepEqual(calls, [
    'event:funcionarios',
    'renderEpi',
    'coordFuncRender',
    '_alxPopFuncSel',
    '_coordPopFuncs',
    '_coordPopAdvFuncs',
    'populateViagemSelects',
    'populateCombustivelSelects',
  ]);
  assert.equal(selects['alx-mov-resp'].value, 'F002');
  calls.length = 0;
  assert.equal(ctx._erpAplicarFuncionariosDoServidor(), false);
  assert.deepEqual(calls, []);
});

test('tela sem RH com lista velha do computador: corrige nome e situação, tira excluído e mantém o resto do registro local', () => {
  const local = [
    { mat: 'F002', nome: 'BRUNO ANTIGO', status: 'Ativo', fotoLocal: 'x' },
    { mat: 'F009', nome: 'EXCLUIDO NO RH', status: 'Ativo' },
  ];
  const { ctx, calls } = screen(local.map((f) => ({ ...f })));
  ctx._erpAplicarFuncionariosDoServidor(staffDirectory(rh, { F003: 6 }));
  assert.deepEqual(ctx.FUNCIONARIOS.map((f) => [f.mat, f.nome]), [['F001', 'ANA'], ['F002', 'BRUNO'], ['F004', 'DANI']]);
  assert.equal(ctx.FUNCIONARIOS[1].fotoLocal, 'x');
  assert.equal(calls.includes('GRAVOU-LOCAL') || calls.includes('GRAVOU-NUVEM'), false);
  ctx.FUNCIONARIOS.splice(0, ctx.FUNCIONARIOS.length, ...local.map((f) => ({ ...f })));
  assert.equal(ctx._erpAplicarFuncionariosDoServidor(), true);
  assert.deepEqual(ctx.FUNCIONARIOS.map((f) => f.mat), ['F001', 'F002', 'F004']);
});

test('a tela pede a lista ao servidor depois de cada leitura, só para quem não lê o cadastro do RH e tem Almoxarifado/Coordenação, EPI ou Frota', () => {
  const fn = slice(sync, 'function _fbFuncionariosDoServidor(){', '\n  }\n') + '\n  }';
  assert.match(fn, /_rtdbPodeAcessar\('funcEdit','read',claims\)\) return;/);
  assert.match(fn, /claims\.canCoordination!==true && claims\.canSafetyGear!==true && claims\.canFleet!==true\) return;/);
  assert.match(fn, /\/api\/master-data\/employees/);
  assert.doesNotMatch(fn, /localStorage|fbSalvar|\.set\(|\.update\(/);
  assert.equal(sync.split('_fbEpiDoAlmoxarifado(d);\n        _fbFuncionariosDoServidor();').length - 1, 2);
});
