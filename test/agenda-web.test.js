import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import {
  appointments,
  calendar,
  nameMatches,
  newAppointments,
  repeatDates,
  weekDays,
  whatsappMessage,
  whatsappNumber,
} from '../web/modules/agenda/domain/agenda.ts';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const legacy = read('public/legacy/app-agenda.js');

const form = (extra = {}) => ({
  date: '2026-12-18',
  time: '09:30',
  kind: 'Fornecedor',
  name: ' COPPER ',
  material: ' cobre misto ',
  obs: ' placa ABC ',
  status: 'Confirmado',
  service: 'COLETA DE MATERIAL',
  payment: 'PIX',
  everyDays: 0,
  months: 3,
  ...extra,
});

test('Agenda: um agendamento leva serviço, pagamento e situação escolhidos', () => {
  assert.deepEqual(newAppointments(form()), [
    {
      data: '2026-12-18',
      hora: '09:30',
      tipo: 'Fornecedor',
      nome: 'COPPER',
      material: 'cobre misto',
      obs: 'placa ABC',
      status: 'Confirmado',
      servico: 'COLETA DE MATERIAL',
      formaPagamento: 'PIX',
    },
  ]);
  assert.equal(newAppointments(form({ status: 'Qualquer' }))[0].status, 'Agendado');
  assert.equal(newAppointments(form({ service: '' }))[0].servico, 'cobre misto');
});

test('Agenda: repetir a cada N dias vai até o fim do último mês escolhido, no mesmo horário', () => {
  assert.deepEqual(repeatDates('2026-12-18', 0, 3), ['2026-12-18']);
  const weekly = repeatDates('2026-12-18', 7, 1);
  assert.deepEqual(weekly, ['2026-12-18', '2026-12-25', '2027-01-01', '2027-01-08', '2027-01-15']);
  const list = newAppointments(form({ everyDays: 7, months: 1 }));
  assert.equal(list.length, 5);
  assert.ok(list.every((item) => item.hora === '09:30' && item.nome === 'COPPER'));
  assert.equal(repeatDates('2026-01-01', 1, 120).length, 501);
  assert.equal(repeatDates('2026-01-31', 30, 1).at(-1), '2026-03-02');
});

test('Agenda: semana começa no domingo e calendário pula os dias antes do dia 1', () => {
  assert.deepEqual(weekDays('2026-12-18'), [
    '2026-12-13',
    '2026-12-14',
    '2026-12-15',
    '2026-12-16',
    '2026-12-17',
    '2026-12-18',
    '2026-12-19',
  ]);
  const items = appointments([
    { id: 'B', data: '2026-12-01', hora: '10:00', nome: 'B' },
    { id: 'A', data: '2026-12-01', hora: '08:00', nome: 'A' },
  ]);
  const view = calendar(2026, 11, items);
  assert.equal(view.offset, 2);
  assert.equal(view.cells.length, 31);
  assert.deepEqual(view.cells[0].items.map((item) => item.id), ['A', 'B']);
  assert.equal(calendar(2027, 1, []).cells.length, 28);
});

test('Agenda: busca de nome filtra sem acento e o nome digitado inteiro vem primeiro', () => {
  const names = ['ADÃO DEOCLESIO', 'AMILTON', 'AMILTON SILVA', 'CAMILTON', 'JOSÉ'];
  assert.deepEqual(nameMatches(names, 'amilton'), ['AMILTON', 'AMILTON SILVA', 'CAMILTON']);
  assert.deepEqual(nameMatches(names, 'CAMILTON'), ['CAMILTON']);
  assert.deepEqual(nameMatches(names, 'adao'), ['ADÃO DEOCLESIO']);
  assert.deepEqual(nameMatches(names, 'jose'), ['JOSÉ']);
  assert.deepEqual(nameMatches(names, ' '), names);
  assert.deepEqual(nameMatches(names, 'zzz'), []);
  assert.equal(nameMatches(Array.from({ length: 300 }, (_, i) => 'N' + i), '').length, 120);
});

test('Agenda: lembrete do WhatsApp com DDI e texto homologado', () => {
  assert.equal(whatsappNumber('47988887777'), '5547988887777');
  assert.equal(whatsappNumber('4733330000'), '554733330000');
  assert.equal(whatsappNumber('5547988887777'), '5547988887777');
  const [item] = appointments([{ id: '1', data: '2026-12-18', hora: '', nome: 'COPPER', material: 'cobre' }]);
  assert.equal(
    whatsappMessage(item),
    'Oi COPPER, tudo bem?\nEste é um lembrete para o seu atendimento, dia 18/12/2026 às —.\nServiço: cobre\nPODENDO HAVER ATRASOS DEVIDO A DEMANDA.\nObrigada    🤝',
  );
});

function bridge(db) {
  const saves = [];
  const toasts = [];
  const removed = [];
  const ctx = {
    AGENDA_DB: [{ id: 'AG1', data: '2026-12-18', nome: 'COPPER', status: 'Agendado', _upd: 1 }],
    cu: { name: 'Thais' },
    localStorage: { setItem() {} },
    fbSalvar: () => saves.push(1),
    showToast: (message) => toasts.push(message),
    window: { _fbDB: db, __ERP_RTD_CLAIMS__: { erpUser: 'thais' }, __erpServerNow: () => 5000 },
  };
  let next = 0;
  ctx._syncAgenda = {
    novoId: () => 'AGN' + ++next,
    remover(pos) {
      removed.push(ctx.AGENDA_DB[pos].id);
      ctx.AGENDA_DB.splice(pos, 1);
    },
  };
  runInNewContext(legacy, ctx);
  return { ctx, saves, toasts, removed, api: ctx.window.erpAgendaBridge };
}

test('Agenda: a tela nova grava pela mesma lista sincronizada de antes', () => {
  const { ctx, saves, api } = bridge(null);
  const ids = api.create(newAppointments(form({ everyDays: 7, months: 1 })));
  assert.deepEqual([...ids], ['AGN1', 'AGN2', 'AGN3', 'AGN4', 'AGN5']);
  const created = ctx.AGENDA_DB.find((item) => item.id === 'AGN1');
  assert.equal(created.criadoPor, 'Thais');
  assert.equal(created.servico, 'COLETA DE MATERIAL');
  assert.equal(created.formaPagamento, 'PIX');
  assert.equal(created.status, 'Confirmado');
  assert.equal(saves.length, 1, 'uma gravação para todas as repetições');
  assert.equal(api.create([{ data: '', nome: 'X' }, { data: '2026-12-18', nome: '  ' }]).length, 0);
  assert.equal(saves.length, 1);
  assert.equal(api.snapshot().items.length, 6);
});

test('Agenda: excluir não pergunta de novo e remove pela sincronia por chave', () => {
  const { ctx, saves, removed, api } = bridge(null);
  ctx.confirm = () => {
    throw new Error('a tela já confirmou');
  };
  api.remove('AG1');
  assert.deepEqual(removed, ['AG1']);
  assert.equal(ctx.AGENDA_DB.length, 0);
  assert.equal(saves.length, 1);
});

test('Agenda: WhatsApp digitado fica guardado no próprio agendamento e avisa os outros computadores', async () => {
  const updates = [];
  const db = { ref: () => ({ update: (change) => (updates.push(change), Promise.resolve()) }) };
  const { ctx, saves, api } = bridge(db);
  api.rememberPhone('AG1', '47988887777');
  assert.equal(ctx.AGENDA_DB[0].whats, '47988887777');
  assert.deepEqual(updates.map((change) => ({ ...change })), [
    { 'agendaEntregas/AG1/whats': '47988887777', 'agendaEntregas/AG1/_upd': 5000, _ts: 5000, _user: 'thais' },
  ]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(saves.length, 1);
  const failing = { ref: () => ({ update: () => Promise.reject(new Error('sem internet')) }) };
  const other = bridge(failing);
  other.api.rememberPhone('AG1', '47911112222');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(other.ctx.AGENDA_DB[0].whats, undefined);
  assert.match(other.toasts[0], /não foi guardado na nuvem \(sem internet\)/);
});

test('Agenda: aba usa a ilha React e o legado só desenha por ela', () => {
  const html = read('public/index.template.html');
  const tab = html.slice(html.indexOf('id="tab-agenda_entregas"'), html.indexOf('id="tab-vales"'));
  assert.match(tab, /<div id="agenda-app" class="phase1-no-arrow-nav"><\/div>/);
  assert.doesNotMatch(tab, /onclick=/);
  assert.match(legacy, /function agendaRender\(\)\{ const v=window\.erpAgendaView; if\(v&&typeof v\.render==='function'\) v\.render\(\); \}/);
  assert.doesNotMatch(legacy, /innerHTML|getElementById|confirm\(/);
  const islands = read('web/erp/islands.tsx');
  assert.match(islands, /installAgenda\(\);/);
  const island = read('web/erp/agenda.tsx');
  assert.match(island, /Object\.assign\(window, \{ erpAgendaView: \{ render \} \}\)/);
  assert.match(island, /document\.addEventListener\('erp:whatsapp-mode', render\)/);
});
