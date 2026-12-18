import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appointments, timeline } from '../web/modules/agenda/domain/agenda.ts';

const board = readFileSync(new URL('../web/modules/agenda/ui/AgendaBoard.tsx', import.meta.url), 'utf8');

test('agenda: redesenhar o mesmo dia não faz a linha do tempo subir sozinha', () => {
  const items = appointments([
    { id: 'A', data: '2026-12-01', hora: '08:00', nome: 'X' },
    { id: 'B', data: '2026-12-01', hora: '16:30', nome: 'Y' },
    { id: 'C', data: '2026-12-02', hora: '13:00', nome: 'Z' },
  ]);
  assert.equal(timeline(items, '2026-12-01').first, 4, 'ao abrir o dia vai até o primeiro agendamento');
  assert.equal(timeline(items, '2026-12-02').first, 14);
  assert.equal(timeline(items, '2026-12-03').first, -1);
  const effect = board.slice(board.indexOf('useLayoutEffect(() => {'), board.indexOf('const block ='));
  assert.match(effect, /shown\.current === day\) return;\s*shown\.current = day;/, 'mesmo dia fica onde a pessoa deixou');
  assert.match(effect, /element\.scrollTop = Math\.max\(0, \(row\?\.offsetTop \?\? 0\) - 40\)/);
  assert.doesNotMatch(effect, /scrollTop = 0/);
});

test('agenda: horário fora da faixa vai para a primeira ou a última linha e sem hora fica em cima', () => {
  const items = appointments([
    { id: 'A', data: '2026-12-01', hora: '05:10', nome: 'CEDO' },
    { id: 'B', data: '2026-12-01', hora: '22:00', nome: 'TARDE' },
    { id: 'C', data: '2026-12-01', hora: '', nome: 'SEM' },
    { id: 'D', data: '2026-12-01', hora: '07:45', nome: 'MEIO' },
  ]);
  const view = timeline(items, '2026-12-01');
  assert.equal(view.slots.length, 26);
  assert.equal(view.slots[0].label, '06:00');
  assert.equal(view.slots[25].label, '18:30');
  assert.deepEqual(view.slots[0].items.map((i) => i.name), ['CEDO']);
  assert.deepEqual(view.slots[25].items.map((i) => i.name), ['TARDE']);
  assert.deepEqual(view.slots[3].items.map((i) => i.name), ['MEIO']);
  assert.deepEqual(view.untimed.map((i) => i.name), ['SEM']);
});
