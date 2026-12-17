import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const agenda = readFileSync(new URL('../public/legacy/app-agenda.js', import.meta.url), 'utf8');
const start = agenda.indexOf('function agdTimelineRender(){');
const end = agenda.indexOf('function agdDetalhe(id){', start);
const situations = agenda.slice(agenda.indexOf('const _AGD_SITUACOES='), agenda.indexOf('function agendaPersist(){'));

function screen(day) {
  const timeline = { innerHTML: '', scrollTop: 0, dataset: {} };
  const ctx = {
    document: { getElementById: (id) => (id === 'agd-timeline' ? timeline : null) },
    AGENDA_DB: [
      { id: 'A', data: '2026-12-01', hora: '08:00', nome: 'X', status: 'Agendado' },
      { id: 'B', data: '2026-12-01', hora: '16:30', nome: 'Y', status: 'Agendado' },
      { id: 'C', data: '2026-12-02', hora: '13:00', nome: 'Z', status: 'Agendado' },
    ],
    _agdHoje: () => '2026-12-01',
    _agdDataFiltro: () => day.value,
  };
  runInNewContext(situations + agenda.slice(start, end) + ';this.render=agdTimelineRender;', ctx);
  return { ctx, timeline };
}

test('agenda: redesenhar o mesmo dia não faz a linha do tempo subir sozinha', () => {
  const day = { value: '2026-12-01' };
  const { ctx, timeline } = screen(day);
  ctx.render();
  const first = timeline.scrollTop;
  assert.ok(first > 0, 'ao abrir o dia vai até o primeiro agendamento');
  timeline.scrollTop = 520;
  ctx.render();
  assert.equal(timeline.scrollTop, 520, 'depois de outro computador salvar, fica onde a pessoa deixou');
  day.value = '2026-12-02';
  ctx.render();
  assert.notEqual(timeline.scrollTop, 520, 'trocar de dia volta a mostrar o primeiro agendamento');
});
