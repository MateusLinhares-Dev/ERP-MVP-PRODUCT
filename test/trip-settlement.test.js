import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const between = (start, end) => {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `Trecho não encontrado: ${start} ... ${end}`);
  return src.slice(a, b);
};

const plain = (value) => JSON.parse(JSON.stringify(value));
const trip = (over = {}) => ({
  id: 'VG1',
  motorista: 'CRISTIANO',
  data: '2026-12-02',
  volta: '2026-12-04',
  dinheiroAlim: 300,
  totalRefeicoes: 240,
  gastosExtras: 0,
  acertoDevolucao: 60,
  ...over,
});

function screen({ cloud = trip(), local = cloud, answer = true } = {}) {
  const store = { 'erp/viagem/VG1': structuredClone(cloud) };
  const toasts = [];
  const dialogs = [];
  const calls = { save: 0, render: 0 };
  const ctx = vm.createContext({
    VIAGEM_DB: [structuredClone(local)],
    FUNCIONARIOS: [],
    document: { getElementById: () => null },
    firebase: { auth: () => ({ currentUser: { uid: 'u' } }) },
    window: { _fbDB: { ref: (path) => ({ path }) } },
    _rtdbTransacao: async (ref, update) => {
      const next = update(structuredClone(store[ref.path] ?? null));
      if (next === undefined) return { committed: false, snapshot: { val: () => store[ref.path] ?? null } };
      store[ref.path] = next;
      return { committed: true, snapshot: { val: () => structuredClone(next) } };
    },
    saveDB: () => calls.save++,
    renderViagens: () => calls.render++,
    showToast: (message, type) => toasts.push([message, type]),
    confirm: (message) => {
      dialogs.push(message);
      return answer;
    },
    fmt: (v) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    _hojeISO: () => '2026-12-17',
    cu: { name: 'Elaine' },
  });
  vm.runInContext(between('      function _viagemListaSnapshot(){', '      function excluirViagem(id){'), ctx);
  return { ctx, store, toasts, dialogs, calls };
}

test('dar baixa: pergunta quem acerta e o valor, grava só os campos da baixa e avisa os outros computadores', async () => {
  const { ctx, store, dialogs, calls, toasts } = screen();
  assert.equal(await ctx.viagemDarBaixa('VG1'), true);
  assert.match(dialogs[0], /Dar baixa no acerto da viagem de CRISTIANO \(02\/12\/2026 a 04\/12\/2026\)\?\nO motorista devolveu R\$ 60,00\./);
  assert.deepEqual(plain(store['erp/viagem/VG1']), {
    ...trip(),
    acertoQuitado: true,
    acertoQuitadoEm: '2026-12-17',
    acertoQuitadoPor: 'Elaine',
    acertoQuitadoValor: 60,
  });
  assert.deepEqual(plain(ctx.VIAGEM_DB[0]), plain(store['erp/viagem/VG1']));
  assert.deepEqual(calls, { save: 1, render: 1 });
  assert.equal(toasts.at(-1)[0], 'Baixa do acerto registrada.');
});

test('desfazer baixa apaga os quatro campos e volta para pendente', async () => {
  const settled = { ...trip(), acertoQuitado: true, acertoQuitadoEm: '2026-12-17', acertoQuitadoPor: 'Elaine', acertoQuitadoValor: 60 };
  const { ctx, store } = screen({ cloud: settled });
  assert.equal(await ctx.viagemDesfazerBaixa('VG1'), true);
  assert.deepEqual(plain(store['erp/viagem/VG1']), trip());
  assert.deepEqual(plain(ctx.VIAGEM_DB[0]), trip());
});

test('reembolso, cancelar, sem acerto e baixa repetida', async () => {
  const refund = screen({ cloud: trip({ acertoDevolucao: -260, dinheiroAlim: 0 }) });
  await refund.ctx.viagemDarBaixa('VG1');
  assert.match(refund.dialogs[0], /A empresa reembolsou R\$ 260,00\./);
  assert.equal(refund.store['erp/viagem/VG1'].acertoQuitadoValor, -260);

  const cancel = screen({ answer: false });
  assert.equal(await cancel.ctx.viagemDarBaixa('VG1'), false);
  assert.equal(cancel.store['erp/viagem/VG1'].acertoQuitado, undefined);

  const zero = screen({ cloud: trip({ acertoDevolucao: 0 }) });
  assert.equal(await zero.ctx.viagemDarBaixa('VG1'), false);
  assert.equal(zero.dialogs.length, 0);
  assert.match(zero.toasts[0][0], /não tem acerto a fazer/);

  const done = screen({ cloud: trip({ acertoQuitado: true }) });
  assert.equal(await done.ctx.viagemDarBaixa('VG1'), false);
  assert.match(done.toasts[0][0], /já tem baixa/);
});

test('baixa recusa quando o acerto mudou ou a baixa já foi dada em outro computador', async () => {
  const changed = screen({ cloud: trip({ acertoDevolucao: 90 }), local: trip() });
  assert.equal(await changed.ctx.viagemDarBaixa('VG1'), false);
  assert.equal(changed.store['erp/viagem/VG1'].acertoQuitado, undefined);
  assert.match(changed.toasts.at(-1)[0], /mudou em outro computador/);
  assert.equal(changed.calls.save, 0);

  const other = screen({ cloud: trip({ acertoQuitado: true }), local: trip() });
  assert.equal(await other.ctx.viagemDarBaixa('VG1'), false);
  assert.match(other.toasts.at(-1)[0], /já recebeu baixa em outro computador/);

  const gone = screen({ cloud: null, local: trip() });
  gone.store['erp/viagem/VG1'] = null;
  assert.equal(await gone.ctx.viagemDarBaixa('VG1'), false);
  assert.match(gone.toasts.at(-1)[0], /não foi encontrada no Firebase/);
});

test('acerto sem valor gravado: adiantamento menos refeições e extras', () => {
  const { ctx } = screen();
  assert.equal(ctx._viagemAcerto({ dinheiroAlim: 300, totalRefeicoes: 160, gastosExtras: 155 }), -15);
  assert.equal(ctx._viagemAcerto({ dinheiroAlim: 300, cafeManha: 50, almoco: 50 }), 200);
  assert.equal(ctx._viagemAcerto({ acertoDevolucao: '-15', dinheiroAlim: 500 }), -15);
});

test('editar a viagem recalcula o acerto com o adiantamento novo e os extras (ficava o valor antigo)', () => {
  const values = {
    'vg-edit-id': 'VG1',
    'vg-edit-data': '2026-12-02',
    'vg-edit-volta': '2026-12-04',
    'vg-edit-diaria': '0',
    'vg-edit-pernoite': '0',
    'vg-edit-motorista': 'CRISTIANO',
    'vg-edit-destino': 'sp',
    'vg-edit-comb': '0',
    'vg-edit-dinheiro-alim': '400',
    'vg-edit-obs': '',
    'p3-vg-edit-extra': '50,00',
  };
  const day = (iso, total) => ({
    dataset: { day: iso },
    querySelector: (sel) => ({ value: sel === '[data-field=al]' ? String(total) : '0' }),
  });
  const nodes = {
    ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v }])),
    'vg-edit-dias-wrap': { querySelectorAll: () => [day('2026-12-02', 80), day('2026-12-03', 80), day('2026-12-04', 80)] },
    'modal-edit-viagem': { style: {} },
  };
  const ctx = vm.createContext({
    VIAGEM_DB: [trip({ acertoQuitado: true, acertoQuitadoValor: 60 })],
    document: { getElementById: (id) => nodes[id] || null },
    saveDB() {},
    renderViagens() {},
    showToast() {},
  });
  vm.runInContext(between('function _parseValorBR(v){', '\n}\n') + '\n}\n', ctx);
  vm.runInContext(between('      function salvarEditViagem(){', '      function calcCombustivel(){'), ctx);
  ctx.salvarEditViagem();
  const saved = ctx.VIAGEM_DB[0];
  assert.deepEqual(
    [saved.dinheiroAlim, saved.totalRefeicoes, saved.gastosExtras, saved.totalDespesasAprovadas, saved.acertoDevolucao, saved.trocoAlim],
    [400, 240, 50, 290, 110, 160],
  );
  assert.equal(saved.acertoQuitado, true, 'a baixa continua; a tela avisa que o valor mudou');
  delete nodes['p3-vg-edit-extra'];
  ctx.salvarEditViagem();
  assert.equal(ctx.VIAGEM_DB[0].gastosExtras, 50, 'sem o campo de extras, mantém o valor gravado');
  assert.equal(ctx.VIAGEM_DB[0].acertoDevolucao, 110);
});
