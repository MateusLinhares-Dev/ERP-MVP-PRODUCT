import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { listPayrollTrips, payrollTrips } from '../server/modules/staff/index.ts';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');

const trips = {
  VG1: { id: 'VG1', data: '2026-12-02', motorista: 'CRISTIANO', destino: 'SP', totalDiarias: 150, dinheiroAlim: 300, obs: 'x' },
  VG2: { id: 'VG2', data: '2026-12-05', motorista: 'DIEGO', diaria: 50, numDiarias: 2 },
  VG3: { id: 'VG3', data: '2026-12-06', motorista: 'APAGADA', totalDiarias: 99 },
  VG4: { id: 'VG4', destino: 'sem motorista' },
};

test('viagens da folha: só data, motorista e diárias, sem excluídas', () => {
  const rows = payrollTrips(trips, ['VG3']);
  assert.deepEqual(rows, [
    { id: 'VG1', data: '2026-12-02', motorista: 'CRISTIANO', totalDiarias: 150 },
    { id: 'VG2', data: '2026-12-05', motorista: 'DIEGO', diaria: 50, numDiarias: 2 },
  ]);
  assert.deepEqual(
    payrollTrips(trips, { VG3: true }).map((row) => row.id),
    ['VG1', 'VG2'],
  );
});

test('viagens da folha: só quem faz a folha pode ler', async () => {
  const db = { ref: (path) => ({ get: async () => ({ val: () => (path === 'erp/viagem' ? trips : null) }) }) };
  const { trips: rows } = await listPayrollTrips({ erpAccess: true, canPayroll: true }, { db });
  assert.equal(rows.length, 3);
  for (const identity of [{ erpAccess: true, canHR: true }, { erpAccess: false, canPayroll: true }])
    await assert.rejects(() => listPayrollTrips(identity, { db }), { status: 403 });
});

function payroll(claims, reply) {
  const calls = [];
  const ctx = {
    VIAGEM_DB: [{ id: 'LOCAL', data: '2026-12-02', motorista: 'CRISTIANO', totalDiarias: 1 }],
    FOLHA_DB: {},
    PONTO_DB: [],
    VALES_DB: [],
    window: { __ERP_RTD_CLAIMS__: claims, _fbUltimoTs: 9 },
    firebase: { auth: () => ({ currentUser: { getIdToken: async () => 't' } }) },
    fetch: async (url) => {
      calls.push(url);
      return { ok: true, json: async () => reply };
    },
    document: { getElementById: () => ({ classList: { contains: () => true } }) },
    renderFolha: () => calls.push('renderFolha'),
    _valeMesReferencia: () => '',
    console: { warn: () => {} },
  };
  const start = core.indexOf('const _folhaViagServidor=');
  runInNewContext(
    core.slice(start, core.indexOf('function _erpTemHistoricoFolha(f,mes){', start)) +
      core.slice(core.indexOf('function _folhaCalculo(f,mes){'), core.indexOf('\nfunction fecharFolha(){')),
    ctx,
  );
  return { ctx, calls };
}

test('folha: quem não tem Viagem soma as diárias vindas do servidor no bruto; quem tem usa as próprias', async () => {
  const motorista = { mat: 'F009', nome: 'CRISTIANO', sal: 2000 };
  const only = payroll({ canPayroll: true, canHR: true }, { trips: [{ data: '2026-12-02', motorista: 'CRISTIANO', totalDiarias: 150 }] });
  assert.equal(only.ctx._folhaCalculo(motorista, '2026-12').totalDiarias, 0);
  await only.ctx._folhaViagServidorAtualizar();
  await new Promise((resolve) => setImmediate(resolve));
  const calc = only.ctx._folhaCalculo(motorista, '2026-12');
  assert.equal(calc.totalDiarias, 150);
  assert.equal(calc.bruto, 2150);
  assert.deepEqual(only.calls, ['/api/master-data/payroll-trips', 'renderFolha']);
  const fleet = payroll({ canPayroll: true, canFleet: true }, { trips: [] });
  assert.equal(fleet.ctx._folhaCalculo(motorista, '2026-12').totalDiarias, 1);
  assert.deepEqual(fleet.calls, []);
});

test('folha: fechar a folha espera as diárias do servidor', () => {
  const from = core.indexOf('function fecharFolha(){');
  const body = core.slice(from, from + 900);
  assert.match(body, /_folhaPrecisaViagServidor\(\)&&!_folhaViagServidor\.rows/);
  assert.doesNotMatch(core.slice(core.indexOf('function _folhaCalculo(f,mes){'), core.indexOf('\nfunction fecharFolha(){')), /VIAGEM_DB/);
});
