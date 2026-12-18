import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../public/index.template.html', import.meta.url), 'utf8');
const between = (start, end) => {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `Trecho não encontrado: ${start} ... ${end}`);
  return src.slice(a, b);
};

const IDS = ['fiscal-sel-ano', 'fiscal-sel-ano-anual', 'fiscal-imp-ano', 'apur-ano'];

function makeSelect(initial) {
  let options = [];
  let value = initial;
  return {
    dataset: {},
    get value() { return value; },
    set value(v) { value = options.includes(String(v)) ? String(v) : (options[0] || ''); },
    get innerHTML() { return ''; },
    set innerHTML(h) { options = [...String(h).matchAll(/value="(\d{4})"/g)].map((m) => m[1]); },
  };
}

function load(year) {
  const nodes = new Map(IDS.map((id) => [id, makeSelect('2026')]));
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [year, 0, 5, 9, 0, 0])); }
  }
  const ctx = vm.createContext({
    Date: FixedDate,
    FISCAL_DB: { '2026-07': {} },
    FISCAL_APUR: { 2026: {} },
    document: { getElementById: (id) => nodes.get(id) || null },
  });
  vm.runInContext(between('function _popularAnosFiscais(){', 'function fmtR(v){'), ctx);
  return { ctx, nodes };
}

test('em janeiro de 2027 os anos do Fiscal abrem em 2027, não no 2026 que vem escrito no HTML', () => {
  const { ctx, nodes } = load(2027);
  ctx._popularAnosFiscais();
  for (const id of IDS) assert.equal(nodes.get(id).value, '2027', id);
});

test('depois que a pessoa escolhe outro ano, abrir o Fiscal de novo mantém a escolha', () => {
  const { ctx, nodes } = load(2027);
  ctx._popularAnosFiscais();
  nodes.get('fiscal-imp-ano').value = '2026';
  nodes.get('apur-ano').value = '2025';
  ctx._popularAnosFiscais();
  assert.equal(nodes.get('fiscal-imp-ano').value, '2026');
  assert.equal(nodes.get('apur-ano').value, '2025');
  assert.equal(nodes.get('fiscal-sel-ano-anual').value, '2027');
});

test('o ano da Fluxo de Caixa não vem fixo no HTML, então a tela usa o ano atual', () => {
  assert.doesNotMatch(html, /id="fluxo-ano"[^>]*\svalue="/);
  assert.match(html, /<div id="fluxo-app"><\/div>/);
  assert.match(src, /currentYear:Number\(_anoAtual\(\)\)/);
  const view = fs.readFileSync(new URL('../web/modules/cash-flow/ui/CashFlow.tsx', import.meta.url), 'utf8');
  assert.match(view, /useState\(String\(defaultYear\)\)/);
});
