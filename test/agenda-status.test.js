import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ReactModule from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { STATUSES, appointments, counts, situation } from '../web/modules/agenda/domain/agenda.ts';
import { Chip, MonthCalendar, Timeline } from '../web/modules/agenda/ui/AgendaBoard.tsx';

globalThis.React ??= ReactModule;
const h = ReactModule.createElement;
const screen = readFileSync(new URL('../web/modules/agenda/ui/Agenda.tsx', import.meta.url), 'utf8');

const ITEMS = appointments([
  { id: 'A', data: '2026-12-17', hora: '08:00', nome: 'AGENDADO SA', status: 'Agendado' },
  { id: 'B', data: '2026-12-17', hora: '09:00', nome: 'CONFIRMADO SA', status: 'Confirmado' },
  { id: 'C', data: '2026-12-17', hora: '10:00', nome: 'CHEGOU SA', status: 'Chegou' },
  { id: 'D', data: '2026-12-17', hora: '11:00', nome: 'CONCLUIDO SA', status: 'Concluído' },
  { id: 'E', data: '2026-12-17', hora: '12:00', nome: 'CANCELADO SA', status: 'Cancelado' },
]);

test('o cadastro oferece cinco situações e a Agenda entende todas', () => {
  assert.deepEqual([...STATUSES], ['Agendado', 'Confirmado', 'Chegou', 'Concluído', 'Cancelado']);
  assert.match(screen, /id="ag-status"[\s\S]{0,200}STATUSES\.map/);
  for (const name of STATUSES) {
    assert.equal(situation(name).name, name);
    assert.match(renderToStaticMarkup(h(Chip, { status: name })), new RegExp(`>[^<]* ${name}</span>$`));
  }
  assert.equal(situation(undefined).name, 'Agendado', 'entrega antiga sem situação continua Agendado');
  assert.equal(appointments([{ id: 'X', nome: 'Y' }])[0].status, 'Agendado');
  assert.deepEqual(
    STATUSES.map((name) => situation(name).group),
    ['espera', 'espera', 'feito', 'feito', 'cancelado'],
  );
  assert.doesNotMatch(renderToStaticMarkup(h(Chip, { status: '<b>x</b>', large: true })), /<b>/);
});

test('Confirmado conta como aguardando e tem "Chegou"; Concluído conta como chegou e tem "Voltar"', () => {
  assert.deepEqual(counts(ITEMS, '2026-12-17', '2026-12-17'), { today: 5, waiting: 2, arrived: 2 });
  assert.deepEqual(counts(ITEMS, '2026-12-18', '2026-12-17'), { today: 0, waiting: 2, arrived: 2 });
  assert.match(screen, /const waiting = situation\(item\.status\)\.group === 'espera';/);
  assert.match(screen, /waiting \?[\s\S]{0,300}status\('Chegou'\)[\s\S]{0,300}status\('Cancelado'\)[\s\S]{0,400}status\('Agendado'\)[\s\S]{0,80}VOLTAR/);
});

test('linha do tempo e calendário usam a cor da situação; cancelado sai riscado', () => {
  const noop = () => {};
  const timeline = renderToStaticMarkup(
    h(Timeline, { items: ITEMS, day: '2026-12-17', today: '2026-12-17', onDay: noop, onNew: noop, onOpen: noop }),
  );
  assert.match(timeline, /class="ag-block" data-agenda-item="B"[^>]*style="background:#80d8ff">☑ 09:00 · CONFIRMADO SA/);
  assert.match(timeline, /data-agenda-item="D"[^>]*style="background:#a5d6a7">✔ 11:00 · CONCLUIDO SA/);
  assert.match(timeline, /class="ag-block canceled" data-agenda-item="E"[^>]*style="background:#e0e0e0">✖ 12:00/);
  assert.match(timeline, /data-agenda-item="A"[^>]*>08:00 · AGENDADO SA/);
  const cal = renderToStaticMarkup(
    h(MonthCalendar, { items: ITEMS, today: '2026-12-17', year: 2026, month: 11, onMonth: noop, onDay: noop }),
  );
  assert.match(cal, /style="background:#e3f2fd;color:#0d47a1">09:00 CONFIRMADO SA/);
  assert.match(cal, /style="background:#c8e6c9;color:#1b5e20">11:00 CONCLUIDO SA/);
  assert.match(cal, /Dezembro \/ 2026/);
  assert.match(cal, /data-cal-day="2026-12-17" class="ag-cal-day today"/);
  assert.match(cal, /\+1 mais…/);
});
