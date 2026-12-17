import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as ReactModule from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { financialDetail } from '../web/modules/trips/domain/trips.ts';
import { TripRecord } from '../web/modules/trips/ui/TripRecord.tsx';

globalThis.React ??= ReactModule;
const css = fs.readFileSync(new URL('../public/modules/phase2/phase2-feedback.css', import.meta.url), 'utf8');
const port = { open() {}, back() {}, newTrip() {}, edit() {}, remove() {}, settle() {}, undoSettle() {}, print() {} };
const render = (trip, limit = '120') => renderToStaticMarkup(createElement(TripRecord, { trip, mealLimit: limit, port, onBack() {} }));
const detailOf = (html) => html.slice(html.indexOf('phase2-trip-full-financial'));

test('detalhe financeiro mostra rótulo e valor juntos sem herdar grid global de table', () => {
  const html = detailOf(
    render({
      numDiarias: 3,
      diaria: 80,
      pernoite: 40,
      totalDiarias: 240,
      totalRefeicoes: 240,
      gastosExtras: 120,
      dinheiroAlim: 300,
      refeicoesPorDia: [{ data: '2026-10-21', cafeManha: 20, almoco: 40, cafeTarde: 20, janta: 40 }],
    }),
  );
  assert.equal((html.match(/class="phase2-trip-financial-group"/g) || []).length, 3);
  assert.equal((html.match(/class="phase2-trip-financial-row"/g) || []).length, 16);
  assert.match(html, /<dt>Combustível<\/dt><dd>R\$ 0,00<\/dd>/);
  assert.match(html, /<dt>Acerto financeiro<\/dt><dd>Reembolsar R\$ 60,00<\/dd>/);
  assert.match(html, /<dt>Status do limite de alimentação<\/dt><dd>Dentro do limite<\/dd>/);
  assert.doesNotMatch(html, /<th scope="row">/);
  assert.match(html, /phase2-trip-financial-scroll/);
  assert.match(css, /phase2-trip-financial-row\{display:grid/);
  assert.match(css, /phase2-trip-financial-grid\{display:grid/);
});

test('limite de alimentação: excedido, dentro e sem configuração', () => {
  const parts = { diarias: 0, alimentacao: 300, combustivel: 0, extras: 0, total: 300 };
  const status = (limit) => financialDetail({ numDiarias: 2 }, parts, 0, 0, limit).meals.at(-1)[1];
  assert.equal(status('100'), 'Excedeu R$ 100,00');
  assert.equal(status('150'), 'Dentro do limite');
  assert.equal(status(''), 'Não configurado');
});

test('texto longo não injeta HTML nem precisa alargar a página', () => {
  const html = render({ numDiarias: 2, refeicoesPorDia: [], obs: '<img src=x onerror=alert(1)>' });
  assert.match(html, /class="phase2-trip-financial-row"/);
  assert.doesNotMatch(html, /<img/);
  assert.match(css, /phase2-trip-financial-row dt\{[^}]*overflow-wrap:anywhere/);
  assert.match(css, /phase2-trip-financial-row dd\{[^}]*overflow-wrap:anywhere/);
  assert.match(css, /phase2-trip-full-financial\{[^}]*max-width:100%/);
});
