import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { startFakeRtdb } from './support/fake-rtdb-server.mjs';

const agendaUser = { uid: 'erp:thais', erpUser: 'thais', erpAccess: true, canDeliveryAgenda: true, canCoordination: true, canCustomers: false };
const salesUser = { uid: 'erp:rafael', erpUser: 'rafael', erpAccess: true, canSales: true };
const manager = { uid: 'erp:elaine', erpUser: 'elaine', erpAccess: true, canCustomers: true };
let srv, db, app, mod = {};
const seed = () => ({ erp: {
  clientes: {
    C001: { cod: 'C001', id: 'C001', nome: 'COPPER', tel: '47 3333-0000', cpf: '', cnpj: '11.222.333/0001-81', limite: 50000, status: 'Ativo' },
    C002: { cod: 'C002', id: 'C002', nome: 'LUCAS PEREIRA', wpp: '47 98888-7777', status: 'Ativo' },
    C003: { cod: 'C003', id: 'C003', nome: 'APAGADO', status: 'Ativo' },
  },
  clientesDeleted: { C003: true }, _ts: 1,
} });

before(async () => {
  srv = await startFakeRtdb();
  process.env.USE_FIREBASE_EMULATORS = 'true';
  process.env.FIREBASE_PROJECT_ID = 'demo-erp-test';
  process.env.FIREBASE_DATABASE_URL = srv.databaseURL;
  process.env.FIREBASE_DATABASE_EMULATOR_HOST = srv.host;
  process.env.FIREBASE_STORAGE_BUCKET = 'demo-erp-test.appspot.com';
  delete process.env.APP_ENV; delete process.env.VERCEL_ENV;
  const admin = await import('../server/shared/firebase/firebase-admin.js');
  ({ app, db } = admin.getFirebaseAdmin());
  mod = await import('../server/modules/customers/index.ts');
});
after(async () => {
  try { await app?.delete(); } catch {}
  await srv?.close();
});

test('agenda: quem usa a agenda recebe só código, nome e telefone dos clientes, sem os apagados', async () => {
  srv.reset(seed());
  const { customers } = await mod.listAgendaCustomers(agendaUser, { db });
  assert.deepEqual(customers.map((c) => c.nome).sort(), ['COPPER', 'LUCAS PEREIRA']);
  assert.deepEqual(Object.keys(customers[0]).sort(), ['ativo', 'cod', 'nome', 'status', 'tel', 'wpp']);
  assert.doesNotMatch(JSON.stringify(customers), /11\.222\.333|50000/);
  await assert.rejects(mod.listAgendaCustomers(salesUser, { db }), { code: 'CUSTOMERS_LIST_REQUIRED' });
});

test('agenda: cadastro rápido cria o cliente só com os campos básicos', async () => {
  srv.reset(seed());
  const result = await mod.changeCustomer(agendaUser, { action: 'create', source: 'agenda', operationId: randomUUID(),
    customer: { nome: 'Maicon do Carmo', tel: '47 99667-7304', limite: 999999, obs: 'x' } }, { db });
  const stored = srv.read('erp/clientes/' + result.key);
  assert.equal(stored.nome.toUpperCase(), 'MAICON DO CARMO');
  assert.equal(stored.tel, '47 99667-7304');
  assert.equal(stored.limite, undefined);
  assert.equal(stored.obs, undefined);
  assert.equal(stored.criadoPor, 'thais');
  await assert.rejects(mod.changeCustomer(agendaUser, { action: 'create', source: 'agenda', operationId: randomUUID(), customer: { nome: 'Maicon do Carmo' } }, { db }), { code: 'CUSTOMER_NAME_EXISTS' });
});

test('agenda: sem "Clientes" continua sem poder editar, excluir ou criar fora da agenda', async () => {
  srv.reset(seed());
  await assert.rejects(mod.changeCustomer(agendaUser, { action: 'create', operationId: randomUUID(), customer: { nome: 'OUTRO' } }, { db }), { code: 'CUSTOMERS_REQUIRED' });
  await assert.rejects(mod.changeCustomer(agendaUser, { action: 'update', source: 'agenda', operationId: randomUUID(), cod: 'C001', customer: { nome: 'X' } }, { db }), { code: 'CUSTOMERS_REQUIRED' });
  await assert.rejects(mod.changeCustomer(agendaUser, { action: 'delete', source: 'agenda', operationId: randomUUID(), codes: ['C001'] }, { db }), { code: 'CUSTOMERS_REQUIRED' });
  await assert.rejects(mod.changeCustomer(salesUser, { action: 'create', source: 'agenda', operationId: randomUUID(), customer: { nome: 'OUTRO' } }, { db }), { code: 'CUSTOMERS_REQUIRED' });
  const full = await mod.changeCustomer(manager, { action: 'create', operationId: randomUUID(), customer: { nome: 'COM LIMITE', limite: 1000 } }, { db });
  assert.equal(srv.read('erp/clientes/' + full.key).limite, 1000);
});

test('tela da agenda: usa a lista do servidor sem a permissão Clientes e não cadastra em dobro', () => {
  const island = readFileSync(new URL('../web/erp/agenda.tsx', import.meta.url), 'utf8');
  const screen = readFileSync(new URL('../web/modules/agenda/ui/Agenda.tsx', import.meta.url), 'utf8');
  const route = readFileSync(new URL('../api/master-data/customers.ts', import.meta.url), 'utf8');
  assert.match(island, /if \(kind === 'Cliente' && claims && claims\.canCustomers !== true\) \{\s*const data = await request\('\/api\/master-data\/customers', \{ method: 'GET' \}\);/);
  assert.match(island, /return send\(\{ action: 'create', source: 'agenda', customer \}\)|await send\(\{ action: 'create', source: 'agenda', customer \}\)/);
  assert.match(screen, /if \(saving\.current\) return;/);
  assert.match(screen, /const existing = known\.find\(\(item\) => item\.trim\(\)\.toUpperCase\(\) === name\.toUpperCase\(\)\);\s*if \(existing\) \{\s*onSaved\(existing, null\);\s*return;/);
  assert.match(route, /GET: \{ access: 'user', handle: \(\{ identity \}\) => listAgendaCustomers\(identity\) \}/);
});
