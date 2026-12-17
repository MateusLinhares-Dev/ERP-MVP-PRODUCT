import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const agenda = readFileSync(new URL('../public/legacy/app-agenda.js', import.meta.url), 'utf8');
const phase1 = readFileSync(new URL('../public/modules/phase1/phase1-agenda.js', import.meta.url), 'utf8');
const situations = agenda.slice(agenda.indexOf('const _AGD_SITUACOES='), agenda.indexOf('function agendaPersist(){'));
const block = (start, end) => agenda.slice(agenda.indexOf(start), agenda.indexOf(end, agenda.indexOf(start)));

const ITEMS = [
  { id: 'A', data: '2026-12-17', hora: '08:00', nome: 'AGENDADO SA', status: 'Agendado' },
  { id: 'B', data: '2026-12-17', hora: '09:00', nome: 'CONFIRMADO SA', status: 'Confirmado' },
  { id: 'C', data: '2026-12-17', hora: '10:00', nome: 'CHEGOU SA', status: 'Chegou' },
  { id: 'D', data: '2026-12-17', hora: '11:00', nome: 'CONCLUIDO SA', status: 'Concluído' },
  { id: 'E', data: '2026-12-17', hora: '12:00', nome: 'CANCELADO SA', status: 'Cancelado' },
];

function screen() {
  const nodes = {};
  const node = (id) => (nodes[id] ??= { id, innerHTML: '', textContent: '', value: '', checked: false, dataset: {}, scrollTop: 0 });
  nodes['agd-filtro-data'] = { value: '2026-12-17' };
  const ctx = {
    AGENDA_DB: structuredClone(ITEMS),
    FORNECEDORES: [],
    CLIENTES: [],
    document: { getElementById: (id) => node(id), createElement: () => ({ style: {}, appendChild() {} }), body: { appendChild() {} } },
    _agdHoje: () => '2026-12-17',
    _agdBr: (iso) => iso.split('-').reverse().join('/'),
    _agdPrepararUI() {},
    agendaWhatsModoRender() {},
    agdCalRender() {},
    agdTimelineRender() {},
    _agdTelefonePor: () => '',
  };
  runInNewContext(situations + block('function agendaRender(){', 'var _agdCalRef=null;') + ';this.render=agendaRender;', ctx);
  return { ctx, nodes };
}

test('o cadastro oferece cinco situações e a Agenda entende todas', () => {
  const offered = /<select id="agd-novo-status">(.*?)<\/select>/.exec(phase1)[1].match(/<option>([^<]+)<\/option>/g).map((o) => o.replace(/<\/?option>/g, ''));
  assert.deepEqual(offered, ['Agendado', 'Confirmado', 'Chegou', 'Concluído', 'Cancelado']);
  const ctx = {};
  runInNewContext(situations + ';this.sit=_agdSituacao;this.chip=_agdChip;', ctx);
  for (const name of offered) {
    assert.equal(ctx.sit({ status: name }).nome, name);
    assert.match(ctx.chip({ status: name }, false), new RegExp(`> ?[^<]* ${name}</span>$`));
  }
  assert.equal(ctx.sit({}).nome, 'Agendado', 'entrega antiga sem situação continua Agendado');
  assert.deepEqual(
    offered.map((name) => ctx.sit({ status: name }).grupo),
    ['espera', 'espera', 'feito', 'feito', 'cancelado'],
  );
  assert.doesNotMatch(ctx.chip({ status: '<b>x</b>' }, true), /<b>/);
});

test('Confirmado conta como aguardando e tem "Chegou"; Concluído conta como chegou e tem "Voltar"', () => {
  const { ctx, nodes } = screen();
  ctx.render();
  assert.equal(nodes['agd-kpi-aguardando'].textContent, 2);
  assert.equal(nodes['agd-kpi-chegou'].textContent, 2);
  const rows = nodes['agd-tbody'].innerHTML.split('<tr>').slice(1);
  const rowOf = (name) => rows.find((r) => r.includes(name));
  assert.match(rowOf('CONFIRMADO SA'), /☑ Confirmado/);
  assert.match(rowOf('CONFIRMADO SA'), /agendaStatus\('B','Chegou'\)/);
  assert.match(rowOf('CONCLUIDO SA'), /✔ Concluído/);
  assert.doesNotMatch(rowOf('CONCLUIDO SA'), /🕐 Agendado/);
  assert.match(rowOf('CONCLUIDO SA'), /agendaStatus\('D','Agendado'\)">↩ Voltar/);
  assert.match(rowOf('AGENDADO SA'), /🕐 Agendado/);
  assert.match(rowOf('CHEGOU SA'), /✅ Chegou/);
  assert.match(rowOf('CANCELADO SA'), /✖ Cancelado/);
});

test('linha do tempo e calendário usam a cor da situação; cancelado sai riscado', () => {
  const timeline = { innerHTML: '', scrollTop: 0, dataset: {} };
  const cal = { innerHTML: '' };
  const ctx = {
    AGENDA_DB: structuredClone(ITEMS),
    document: { getElementById: (id) => ({ 'agd-timeline': timeline, 'agd-cal': cal })[id] || null },
    _agdHoje: () => '2026-12-17',
    _agdDataFiltro: () => '2026-12-17',
  };
  runInNewContext(
    situations +
      'var _agdCalRef=new Date(2026,11,1);' +
      block('function agdCalRender(){', 'function _agdDataFiltro(){') +
      block('function agdTimelineRender(){', 'function agdDetalhe(id){') +
      ';agdCalRender();agdTimelineRender();',
    ctx,
  );
  assert.match(timeline.innerHTML, /background:#80d8ff;[^"]*">☑ 09:00/);
  assert.match(timeline.innerHTML, /background:#a5d6a7;[^"]*">✔ 11:00/);
  assert.match(timeline.innerHTML, /background:#e0e0e0;[^"]*text-decoration:line-through;[^"]*">✖ 12:00/);
  assert.match(cal.innerHTML, /background:#e3f2fd;color:#0d47a1;[^"]*">09:00 CONFIRMADO SA/);
  assert.match(cal.innerHTML, /background:#c8e6c9;color:#1b5e20;[^"]*">11:00 CONCLUIDO SA/);
});
