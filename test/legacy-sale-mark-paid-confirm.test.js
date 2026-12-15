import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const slice = (name) => {
  const start = core.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name);
  const end = core.indexOf('\n}\n', start);
  return core.slice(start, end + 2);
};

test('"✔ Pago" avisa a data de cada parcela e o banco antes de confirmar', () => {
  const context = {
    CONTAS_RECEBER: [
      { vendaId: 'V1', status: 'Pendente', forma: 'PIX', banco: 'terceiros', venc: '02/12/2026', dataReceb: '' },
      { vendaId: 'V1', status: 'Pendente', forma: 'Boleto', banco: '—', venc: '20/12/2026', dataReceb: '' },
      { vendaId: 'V1', status: 'Recebido', forma: 'PIX', banco: 'itau', venc: '01/12/2026', dataReceb: '01/12/2026' },
      { vendaId: 'V1', status: 'Pendente', forma: 'Adiantamento', banco: 'x', venc: '01/12/2026' },
      { vendaId: 'V2', status: 'Pendente', forma: 'PIX', banco: 'sicredi', venc: '01/12/2026' },
    ],
    _hojeISO: () => '2026-12-11',
  };
  vm.createContext(context);
  const fmt = core.slice(core.indexOf('function _fmtDataBR('), core.indexOf('\n', core.indexOf('function _fmtDataBR(')));
  vm.runInContext('function _vendaContasReceber(){ return CONTAS_RECEBER; }\n' + fmt + '\n' + slice('_vendaBaixaPrevista'), context);
  const text = context._vendaBaixaPrevista({ id: 'V1' });
  assert.match(text, /Data do recebimento: 02\/12\/2026, 11\/12\/2026/);
  assert.match(text, /Entra no banco: terceiros\./);
  assert.doesNotMatch(text, /itau|sicredi/);
  assert.equal(context._vendaBaixaPrevista({ id: 'V9' }), '');
  assert.match(core, /como PAGA\?'\+_vendaBaixaPrevista\(v\)/);
});
