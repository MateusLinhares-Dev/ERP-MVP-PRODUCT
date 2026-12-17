import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ReactModule from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { sortKey, supplierLedger } from '../web/modules/supplier-ledger/domain/ledger.ts';
import {
  SupplierLedgerKpis,
  SupplierLedgerNotice,
  SupplierLedgerRows,
} from '../web/modules/supplier-ledger/ui/SupplierLedger.tsx';

globalThis.React ??= ReactModule;
const h = ReactModule.createElement;
const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const islands = readFileSync(new URL('../web/erp/islands.tsx', import.meta.url), 'utf8');

const input = (extra) => ({
  supplier: { cod: 'F9', nome: 'FERRO VELHO' },
  debt: null,
  purchases: [],
  advances: [],
  cheques: [],
  chequeRefs: [],
  payables: [],
  closingPurchases: [],
  canPay: true,
  serverPurchases: false,
  ...extra,
});
const port = { edit() {}, toPayables() {}, returned() {}, undoReturn() {}, remove() {}, retry() {} };

test('ficha do fornecedor: ordem por data (ISO e DD/MM/AAAA), saldo acumulado e quem deve', () => {
  const view = supplierLedger(
    input({
      purchases: [
        { ticket: 'T2', data: '05/11/2026', status: 'Pendente', totalGeral: 300, saldoPagar: 300, fornecedor: 'FERRO VELHO' },
        { ticket: 'T1', data: '2026-11-01', status: 'Pago', totalGeral: 100, saldoPagar: 0, saldoAnterior: 50 },
      ],
      advances: [{ cod: 'A1', data: '2026-11-03', valor: 500, status: 'Pendente', forma: 'PIX' }],
      cheques: [{ cod: 'CH1', data: '2026-11-04', valor: 20, status: 'Compensado', banco: 'Itaú' }],
      chequeRefs: ['F9|CH1'],
    }),
  );
  assert.deepEqual(
    view.rows.map((row) => [row.date, row.kind, row.amount, row.balance]),
    [
      ['01/11/2026', 'compra', 100, 100],
      ['01/11/2026', 'saldo_anterior', 50, 150],
      ['03/11/2026', 'adiantamento', 500, -350],
      ['04/11/2026', 'cheque', 20, -370],
      ['05/11/2026', 'compra', 300, -70],
    ],
  );
  assert.equal(view.rows[0].badge.label, 'Pago');
  assert.equal(view.rows[4].badge.label, 'Pendente');
  assert.equal(view.rows[1].title, '⏩ Saldo devedor incorporado – Ticket T1');
  assert.equal(view.rows[2].title, 'Adiantamento (A1) — ainda sem compra vinculada');
  assert.deepEqual(view.rows[3].actions, { edit: { type: 'cheque', id: 'F9|CH1' }, remove: { type: 'cheque', id: 'F9|CH1' } });
  assert.deepEqual(view.kpis, { bought: 450, otherDebts: true, paid: 520, balance: -70, count: 5 });
  assert.equal(sortKey('5/11/2026'), '2026-11-5');
  assert.equal(sortKey(''), '');
});

test('ficha do fornecedor: saldo devedor sem compra e crédito de sobra têm linha, botão e sinal certos', () => {
  const owed = supplierLedger(input({ debt: { valor: 800, data: '2026-11-02' } })).rows;
  assert.equal(owed[0].kind, 'saldo_devedor_pendente');
  assert.deepEqual(owed[0].actions, { toPayables: true, remove: { type: 'saldo_devedor_pendente', id: '__saldo__' } });
  assert.equal(owed[0].balance, 800);
  const credit = supplierLedger(input({ debt: { valor: 120, data: '2026-11-02', ticket: 'T7' } })).rows;
  assert.equal(credit[0].kind, 'credito_fornecedor');
  assert.equal(credit[0].title, 'Crédito do fornecedor – sobra de adiantamento da compra T7');
  assert.deepEqual(credit[0].actions, { remove: { type: 'credito_fornecedor', id: '__saldo__' } });
  assert.equal(credit[0].balance, -120);
  assert.equal(supplierLedger(input({ debt: 250 })).rows[0].kind, 'saldo_devedor_pendente');
  assert.equal(supplierLedger(input({ debt: { valor: 0 } })).rows.length, 0);
});

test('ficha do fornecedor: conta antiga mostra o valor original e pagamentos em dinheiro ou permuta', () => {
  const view = supplierLedger(
    input({
      payables: [
        { id: 'CP1', origem: 'compra_antiga', fornCod: 'F9', desc: 'Compra de outubro', status: 'Parcial', valor: 600, venc: '10/11/2026', lancto: '01/11/2026', pagamentos: [{ valor: 300, adt: 100, data: '05/11/2026', banco: 'sicredi' }] },
        { id: 'CP2', ticket: 'T5', status: 'Pago', valor: 200, pagamentos: [{ valor: 200, data: '06/11/2026', permuta: true, banco: 'itau' }, { valor: 0, adt: 50 }] },
        { id: 'CP3', origem: 'compra_antiga', fornCod: 'OUTRO', status: 'Pendente', valor: 999 },
      ],
    }),
  );
  assert.deepEqual(
    view.rows.map((row) => [row.kind, row.title, row.amount]),
    [
      ['conta_antiga', 'Conta a pagar – Compra de outubro', 1000],
      ['pagamento_cp', 'Pagamento', 300],
      ['pagamento_cp', 'Pagamento em permuta – Ticket T5', 200],
    ],
  );
  assert.equal(view.rows[0].detail, 'Vencimento 10/11/2026. Pagamento e histórico em Contas a Pagar.');
  assert.equal(view.rows[1].detail, 'Banco: sicredi');
  assert.equal(view.rows[2].detail, 'Permuta: troca por mercadoria, sem dinheiro | Ticket: T5');
  assert.deepEqual(view.rows[2].actions, { remove: { type: 'pagamento_cp', id: 'CP2§0' } });
});

test('ficha do fornecedor: período filtra por data, mas mantém saldo anterior e linha sem data', () => {
  const data = input({
    purchases: [
      { ticket: 'T1', data: '2026-10-01', status: 'Pago', totalGeral: 10, saldoAnterior: 5 },
      { ticket: 'T2', data: '2026-11-10', status: 'Pago', totalGeral: 20 },
      { ticket: 'T3', status: 'Pago', totalGeral: 30 },
    ],
  });
  const view = supplierLedger(data, '2026-11-01', '2026-11-30');
  assert.deepEqual(view.rows.map((row) => row.title), ['Saldo anterior a 01/11/2026', 'Ticket T3', '⏩ Saldo devedor incorporado – Ticket T1', 'Ticket T2']);
  assert.equal(view.rows[0].balance, 10);
  assert.equal(view.kpis.count, 3);
});

test('ficha do fornecedor na tela: linhas, botões com os dados que o código antigo lê e totais marcados', () => {
  const view = supplierLedger(
    input({
      purchases: [{ ticket: 'T1', data: '2026-11-01', status: 'Parcial', totalGeral: 100, saldoPagar: 40 }],
      advances: [{ cod: 'A1', data: '2026-11-03', valor: 30, status: 'Pendente', forma: 'PIX', obs: '<b>x</b>' }],
    }),
  );
  const rows = renderToStaticMarkup(h(SupplierLedgerRows, { rows: view.rows, supplier: { cod: 'F9', nome: 'FERRO VELHO' }, port, version: 1 }));
  assert.equal((rows.match(/<tr /g) || []).length, 2);
  assert.equal((rows.match(/data-ff-actions=""/g) || []).length, 2);
  assert.match(rows, /data-tipo="compra" data-id="T1" data-forn="F9"[^>]*>✏ Editar/);
  assert.match(rows, /data-forn="F9" data-cod="A1" title="O fornecedor devolveu o dinheiro deste adiantamento"[^>]*>↩ Devolvido/);
  assert.match(rows, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.match(rows, /🔵 você deve/);
  assert.match(rows, /background:#fff8f0/);
  const empty = renderToStaticMarkup(h(SupplierLedgerRows, { rows: [], supplier: { cod: 'F9', nome: 'X' }, port, version: 2 }));
  assert.match(empty, /colSpan="6"|colspan="6"/);
  assert.match(empty, /Nenhuma movimentação encontrada\./);
  const kpis = renderToStaticMarkup(h(SupplierLedgerKpis, { kpis: view.kpis }));
  assert.equal((kpis.match(/data-kpi-label=""/g) || []).length, 4);
  assert.equal((kpis.match(/data-kpi-value=""/g) || []).length, 4);
  assert.match(kpis, /TOTAL COMPRADO.*R\$ 100,00.*TOTAL PAGO.*R\$ 30,00.*SALDO ATUAL.*R\$ 70,00 a pagar.*MOVIMENTAÇÕES.*2 reg\./s);
  const notice = renderToStaticMarkup(h(SupplierLedgerNotice, { message: 'Falhou', retry: 'F9', error: false, port, version: 3 }));
  assert.match(notice, /Falhou <button type="button" class="btn-edit" data-cod="F9">Tentar de novo<\/button>/);
});

test('ficha do fornecedor: código antigo só monta os dados e a tela React desenha', () => {
  assert.match(islands, /installSupplierLedger\(\);/);
  assert.match(core, /if\(view\) view\.render\(_ffLedgerInput\(cod,forn\),filtDe\|\|'',filtAte\|\|''\);/);
  assert.match(core, /window\.erpSupplierLedgerView\.notice\('Fornecedor não encontrado\.','',true\)/);
  assert.match(core, /window\.erpSupplierLedgerView\.clear\(\)/);
  assert.match(core, /querySelectorAll\('\[data-ff-actions\]'\)\)\.forEach\(function\(td\)\{ td\.remove\(\); \}\)/);
  assert.match(core, /querySelectorAll\('\[data-kpi-value\]'\)/);
  assert.doesNotMatch(core, /getElementById\('ff-tbody'\);\s*if\(tb\) tb\.innerHTML/);
  assert.doesNotMatch(core, /function _ffAdvanceClosingSplit|function _ffEhDebito|function _ffEntryAmount/);
  assert.match(core, /erp:supplier-ficha-rendered/);
});

test('ficha do fornecedor com período começa do saldo anterior e o saldo do fim bate com a ficha inteira', () => {
  const data = input({
    purchases: [
      { ticket: 'T1', data: '2026-12-14', status: 'Pago', totalGeral: 1000 },
      { ticket: 'T2', data: '2026-12-16', status: 'Parcial', totalGeral: 2000, saldoPagar: 1500 },
    ],
    advances: [
      { cod: 'A0', data: '2026-12-11', valor: 300, status: 'Quitado', forma: 'PIX', ticket: 'T1' },
      { cod: 'A1', data: '2026-12-14', valor: 700, status: 'Quitado', forma: 'PIX', ticket: 'T1' },
      { cod: 'A2', data: '2026-12-15', valor: 500, status: 'Quitado', forma: 'PIX', ticket: 'T2' },
    ],
  });
  const whole = supplierLedger(data);
  const period = supplierLedger(data, '2026-12-13', '2026-12-17');
  assert.deepEqual(
    { title: period.rows[0].title, amount: period.rows[0].amount, debit: period.rows[0].debit, balance: period.rows[0].balance, actions: period.rows[0].actions },
    { title: 'Saldo anterior a 13/12/2026', amount: 300, debit: false, balance: -300, actions: {} },
  );
  assert.equal(period.rows.at(-1).balance, whole.rows.at(-1).balance);
  assert.equal(period.kpis.balance, whole.kpis.balance);
  assert.equal(period.kpis.count, 4);
  assert.equal(period.kpis.until, '17/12/2026');
  assert.equal(whole.kpis.until, undefined);
  const html = renderToStaticMarkup(h(SupplierLedgerKpis, { kpis: period.kpis }));
  assert.match(html, /SALDO EM 17\/12\/2026/);
  assert.notEqual(supplierLedger(data, '2026-12-01').rows[0].title.slice(0, 14), 'Saldo anterior');
});
