import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ReactModule from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { statementOf } from '../web/modules/customer-ledger/domain/statement.ts';
import { CustomerStatementView } from '../web/modules/customer-ledger/ui/CustomerStatement.tsx';

globalThis.React ??= ReactModule;
const h = ReactModule.createElement;
const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const pick = (from, to) => core.slice(core.indexOf(from), core.indexOf(to, core.indexOf(from)));

const base = (data) => ({ clients: [], sales: [], receivables: [], advances: {}, cheques: {}, chequeControl: {}, entries: {}, openings: {}, ...data });

test('aba Ficha do Cliente soma lançamentos manuais e saldo anterior e não conta cheque devolvido (igual à ficha da aba Clientes)', () => {
  const input = base({
    sales: [{ cliente: 'ANDERSON', data: '10/11/2026', total: 1000, itens: [{ mat: 'FERRO', qt: 100 }] }],
    advances: { ANDERSON: [{ data: '2026-11-11', valor: 300, forma: 'PIX' }] },
    cheques: { ANDERSON: [{ num: '11', valor: 200, data: '2026-11-12', status: 'Pendente' }, { num: '12', valor: 100, data: '2026-11-12', status: 'Devolvido' }] },
    entries: { Anderson: [{ data: '2026-11-13', tipo: 'entrega', debito: 500, peso: 50 }, { data: '2026-11-14', tipo: 'deposito', credito: 50 }, { data: '2026-11-15', tipo: 'pendente', valorPend: 999 }] },
    openings: { ANDERSON: { valor: 100, data: '01/11/2026' } },
  });
  const t = statementOf(input, 'ANDERSON');
  assert.equal(t.debit, 1500);
  assert.equal(t.credit, 650);
  assert.equal(t.balance, 850);
  assert.equal(t.kg, 150);
  assert.equal(t.rows[0].kind, 'ini');
  assert.equal(t.rows.at(-1).balance, 850);
  input.openings.ANDERSON.valor = -40;
  assert.equal(statementOf(input, 'ANDERSON').balance, 990, 'saldo anterior negativo é dívida do cliente');
});

test('ficha da aba: pagamento pela ficha vira uma linha só, venda mostra em aberto ou pago e botão Recebido', () => {
  const input = base({
    sales: [
      { id: 'VD-1', nf: 'V0039', cliente: 'ANDERSON', data: '04/12/2026', total: 1000, itens: [{ mat: 'FERRO', qt: 100 }] },
      { id: 'VD-2', nf: 'V0045', cliente: 'ANDERSON', data: '10/12/2026', total: 500, itens: [{ mat: 'COBRE', qt: 6 }, { mat: 'LATÃO', qt: 3 }, { mat: 'COBRE', qt: 1 }] },
    ],
    advances: { ANDERSON: [{ cod: 'ADTC1', data: '14/12/2026', valor: 40, valorOriginal: 100, forma: 'PIX', bancoNome: 'Sicredi', clientPaymentId: 'FP1' }] },
    receivables: [
      { id: 'A', cli: 'ANDERSON', nf: 'V0039', vendaId: 'VD-1', valor: 600, status: 'Recebido', dataReceb: '14/12/2026', forma: 'PIX', banco: 'Sicredi', clientPaymentId: 'FP1' },
      { id: 'B1', cli: 'ANDERSON', nf: 'V0039', vendaId: 'VD-1', valor: 300, status: 'Recebido', dataReceb: '14/12/2026', forma: 'PIX', banco: 'Sicredi', clientPaymentId: 'FP1', parteDe: 'B' },
      { id: 'B', cli: 'ANDERSON', nf: 'V0039', vendaId: 'VD-1', valor: 100, status: 'Pendente', forma: '—' },
      { id: 'C', cli: 'ANDERSON', nf: 'V0045', vendaId: 'VD-2', valor: 500, status: 'Recebido', dataReceb: '11/12/2026', forma: 'PIX', banco: 'Sicredi' },
      { id: 'D', cli: 'ANDERSON', nf: 'V0039', vendaId: 'VD-1', valor: 60, status: 'Recebido', forma: 'Adiantamento', obs: 'Adiantamento ADTC1 — V0050' },
    ],
  });
  const t = statementOf(input, 'ANDERSON');
  const pagamentos = t.rows.filter((m) => m.payment);
  assert.equal(pagamentos.length, 1);
  assert.equal(pagamentos[0].payment, 'FP1');
  assert.equal(pagamentos[0].credit, 1000);
  assert.match(pagamentos[0].text, /Pagamento R\$ 1\.000,00 \(PIX · Sicredi\) — vendas V0039, V0039 \(parte\) — sobra R\$ 100,00 ficou de crédito/);
  assert.equal(t.credit, 1500, 'pagamento 1.000 + recebido avulso 500; a sobra não entra duas vezes');
  assert.equal(t.balance, 0);
  const v39 = t.rows.find((m) => m.kind === 'venda' && m.text.includes('V0039'));
  assert.equal(v39.saleOpen, 100);
  assert.equal(v39.receiveSale, 'VD-1');
  const v45 = t.rows.find((m) => m.kind === 'venda' && m.text.includes('V0045'));
  assert.equal(v45.saleOpen, 0);
  assert.equal(v45.text, 'Venda NF V0045 — COBRE, LATÃO', 'venda com vários materiais mostra todos, sem repetir');
  assert.equal(v45.kg, 10);
  assert.equal(v45.receiveSale, '');
  const html = renderToStaticMarkup(h(CustomerStatementView, { input, ready: true, selected: 'ANDERSON', version: 1, port: {} }));
  assert.match(html, /em aberto R\$ 100,00/);
  assert.match(html, /class="fc-pill fc-pill-paga">pago</);
  assert.match(html, /aria-label="Corrigir pagamento"[^>]*>✏️<\/button>/);
  assert.match(html, />↩ Estornar</);
  assert.equal((html.match(/✔ Recebido/g) || []).length, 1);
});

test('janela da ficha: pagamento agrupado, venda com Recebido e peso das vendas pela quantidade em kg', () => {
  const body = pick('function fcRenderFicha(nomeCliente, filtDe, filtAte){', 'function fcNovoLanc(){');
  assert.match(body, /_fcPagamentosCliente\(nomeCliente\)/);
  assert.match(body, /kind:'pagamento'/);
  assert.match(body, /!c\.clientPaymentId/);
  assert.match(body, /a && !a\.clientPaymentId/);
  assert.match(body, /_fcBotaoRecebido\(e\.raw,nomeCliente\)/);
  assert.match(body, /acoes=_fcAcoesPagamento\(e\.raw\)/);
  assert.match(core, /function _fcEditarPagamento\(el\)\{\s*const editar=_fcJanela\('erpClientPaymentEdit'\);/);
  assert.match(core, /window\._fcEditarPagamento=_fcEditarPagamento;/);
  assert.match(body, /kgItem=Number\(it\.qt\|\|0\)/);
});

test('ficha: pagamento em cheque pela ficha conta uma vez só e mostra os números; cheque devolvido volta a ser dívida', () => {
  const input = base({
    sales: [{ id: 'VD-1', nf: 'V0039', cliente: 'ANDERSON', data: '04/12/2026', total: 1000, itens: [{ mat: 'FERRO', qt: 100 }] }],
    cheques: {
      ANDERSON: [
        { num: '850101', banco: 'Sicredi', valor: 600, data: '14/12/2026', status: 'Pendente', tipo: 'Recebimento', clientPaymentId: 'FP9' },
        { num: '850102', banco: 'Sicredi', valor: 400, data: '14/12/2026', status: 'Pendente', tipo: 'Recebimento', clientPaymentId: 'FP9' },
      ],
    },
    receivables: [
      { id: 'A', cli: 'ANDERSON', nf: 'V0039', vendaId: 'VD-1', valor: 1000, status: 'Recebido', dataReceb: '14/12/2026', forma: 'Cheque', banco: '—', clientPaymentId: 'FP9' },
    ],
  });
  const t = statementOf(input, 'ANDERSON');
  assert.equal(t.credit, 1000);
  assert.equal(t.balance, 0);
  const linha = t.rows.find((m) => m.payment);
  assert.match(linha.text, /\(Cheque\) — cheques nº 850101, 850102 — vendas V0039/);
  input.cheques.ANDERSON[1].status = 'Devolvido';
  const depois = statementOf(input, 'ANDERSON');
  assert.equal(depois.balance, 400);
  assert.ok(depois.rows.some((m) => m.debit === 400 && /850102 .*devolvido/.test(m.text)));
});

test('ficha financeira: cheque do pagamento pela ficha não vira depósito de novo; devolvido entra como débito', () => {
  const body = core.slice(core.indexOf("if(typeof CHEQUES_CLI!=='undefined') _chavesDe(CHEQUES_CLI)"), core.indexOf('entries.sort(function(a,b){'));
  assert.match(body, /if\(ch\.clientPaymentId\)\{\s*if\(st==='Devolvido'\) entries\.push\(\{[^}]*kind:'cheque_devol_fp'/);
  const render = core.slice(core.indexOf("} else if(e.kind==='cheque_devol_fp'){"), core.indexOf("} else if(e.kind==='manual'){", core.indexOf("} else if(e.kind==='cheque_devol_fp'){")));
  assert.match(render, /debito=Number\(chf\.valor\|\|0\)/);
});
