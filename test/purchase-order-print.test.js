import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
import {purchaseOrderPrintDocument} from '../web/modules/purchase-order/domain/order-print.ts';
import {printContextOf} from '../web/erp/purchase-order.tsx';
import {buildEditedTicket,orderTotals,stableSnapshot,stateForExistingTicket} from '../web/modules/purchase-order/domain/order-form.ts';
import {fillNewOrder,purchaseHarness,supplier} from './support/purchase-order-harness.mjs';

const source=readFileSync(new URL('../public/modules/purchase-order/purchase-order.js',import.meta.url),'utf8');

function makePrint(ticket,payables=[],advances={},cheques={},others={}){
  const printedTicket=structuredClone(ticket);
  const ctx=printContextOf({
    tickets:{...structuredClone(others),TK01:printedTicket},
    payables:structuredClone(payables),
    advances:structuredClone(advances),
    cheques:structuredClone(cheques),
    suppliers:[{cod:'F1',nome:'Fornecedor de teste',cnpj:'12.345.678/0001-90'}],
    company:{name:'Manuela Metais',legal:'Manuela Metais LTDA',info:{cnpj:'28.071.250/0001-31',endereco:'Endereço comercial'}},
    logoSrc:'https://erp.exemplo.com/assets/branding/manuela-metais-logo.webp'
  },'17/12/2026, 10:00:00');
  const html=purchaseOrderPrintDocument('TK01',printedTicket,ctx);
  return {html,printedTicket};
}

function appliedAdvanceRows(html){
  const section=/<section class="print-section applied-advances">([\s\S]*?)<\/section>/.exec(html)?.[1]||'';
  return [...section.matchAll(/<tr><td>([\s\S]*?)<\/td><\/tr>/g)]
    .map(match=>match[1].split(/<\/td><td[^>]*>/).map(cell=>cell.replace(/<[^>]+>/g,'').trim()));
}

const base={
  ticket:'T827763',numeroPedido:'T827763',fornecedor:'Fornecedor de teste',fornecedorCod:'F1',
  dataCompra:'2026-10-22',vencimentoSaldo:'2026-11-03',
  itens:[{mat:'COBRE MISTO',quantidade:2.5,preco:12.50,descricaoDetalhada:'Material classificado'}],
  totalProdutos:31.25,totalGeral:31.25,adiantamento:31.25,saldoPagar:0,
  pedidoCompra:{ordemCompra:'',observacoes:''}
};

test('PDF mantém layout A4 e totais do ticket sem alterar dados',()=>{
  const {html,printedTicket}=makePrint(base);
  assert.match(html,/@page\{size:A4;margin:14mm\}/);
  assert.match(html,/Pedido de compra Nº T827763/);
  assert.match(html,/Valor unitário/);
  assert.match(html,/Quantidade \(kg\)/);
  assert.doesNotMatch(html,/<th>Un<\/th>/);
  assert.match(html,/31,25/);
  assert.match(html,/0,00/);
  assert.deepEqual(printedTicket,base);
});

test('impressão não confunde vencimento financeiro com data prevista de entrega',()=>{
  const {html}=makePrint(base);
  assert.match(html,/<th>Data prevista<\/th><td><\/td>/);
  const unpaid=makePrint({...base,saldoPagar:31.25,adiantamento:0}).html;
  assert.match(unpaid,/<td>03\/11\/2026<\/td>/);
  const withDelivery=makePrint({...base,dataPrevista:'2026-11-13'}).html;
  assert.match(withDelivery,/<th>Data prevista<\/th><td>13\/11\/2026<\/td>/);
});

test('seção de observações fica visível mesmo vazia e imprime texto salvo com escape',()=>{
  const blank=makePrint(base).html;
  assert.match(blank,/<section class="print-section order-notes"><h2>Observações<\/h2><div class="notes"><\/div><\/section>/);
  const withNotes=makePrint({...base,observacoesPedido:'Coleta no pátio <B> & revisada'}).html;
  assert.match(withNotes,/class="print-section order-notes"/);
  assert.match(withNotes,/Coleta no pátio &lt;B&gt; &amp; revisada/);
});

test('descrição detalhada impressa preserva quebras e escapa conteúdo do item',()=>{
  const {html}=makePrint({...base,itens:[{...base.itens[0],descricaoDetalhada:'Primeira linha\nSegunda <linha>'}]});
  assert.match(html,/Primeira linha\nSegunda &lt;linha&gt;/);
  assert.match(html,/\.item-description span\{white-space:pre-wrap/);
});

test('impressão inclui a logo enviada no cabeçalho com fallback em texto',()=>{
  const {html}=makePrint(base);
  assert.match(html,/class="logo-image"/);
  assert.match(html,/assets\/branding\/manuela-metais-logo\.webp/);
  assert.match(html,/class="logo-fallback">Manuela Metais</);
});

test('cadastro das observações gerais mantém o campo único antes dos totais e a persistência existente',()=>{
  const ui=readFileSync(new URL('../web/modules/purchase-order/ui/PurchaseOrderForm.tsx',import.meta.url),'utf8');
  const domain=readFileSync(new URL('../web/modules/purchase-order/domain/order-form.ts',import.meta.url),'utf8');
  const start=ui.indexOf('<section className="phase4-po-card phase4-po-notes-card"');
  const totals=ui.indexOf('<div className="phase4-po-columns">');
  assert.ok(start>=0&&totals>start);
  assert.match(ui,/id="phase4-po-notes"\s+name="observacoesPedido"/);
  assert.match(domain,/observacoesPedido: notes,/);
  assert.match(domain,/observacoes: notes,/);
  assert.match(domain,/ticket\.observacoesPedido = text\(state\.notes\);/);
});
test('observações gerais podem ser apagadas do formulário sem ressurgir ao salvar',async()=>{
  const h=purchaseHarness({snapshot:{activeSuppliers:[supplier]},replies:[{status:200,body:body=>({ticket:{...body.ticket},advances:[],cheques:[],payables:[]})}]});
  fillNewOrder(h.controller);
  h.controller.setText('notes','Observação anterior');
  h.controller.setText('notes','');
  assert.equal(h.controller.view().state.notes,'');
  h.controller.setText('notes','Entrega no pátio <seguro>');
  assert.equal(h.controller.view().state.notes,'Entrega no pátio <seguro>');
  h.controller.setText('notes','');
  assert.equal(await h.controller.save(),true);
  assert.equal(h.requests[0][1].ticket.observacoesPedido,'');
  assert.equal(h.requests[0][1].ticket.pedidoCompra.observacoes,'');
});
test('canhoto reflete pagamento registrado após o fechamento sem dar baixa novamente',()=>{
  const ticket={...base,totalProdutos:39000,totalGeral:39000,adiantamento:15000,saldoPagar:24000};
  const accounts=[{id:'CP-1',ticket:'T827763',status:'Pendente',valor:14000,
    valorPago:10000,pagamentos:[{data:'27/10/2026',valor:10000,adt:0,banco:'Itaú'}]}];
  const {html,printedTicket}=makePrint(ticket,accounts);
  assert.match(html,/Situação financeira do pedido/);
  assert.match(html,/Total do pedido<\/th><td>R\$ 39\.000,00/);
  assert.match(html,/Adiantamentos \/ abatimentos no fechamento<\/th><td>R\$ 15\.000,00/);
  assert.match(html,/Pagamentos e abatimentos posteriores<\/th><td>R\$ 10\.000,00/);
  assert.match(html,/Total pago \/ abatido<\/th><td>R\$ 25\.000,00/);
  assert.match(html,/Saldo a pagar<\/th><td>R\$ 14\.000,00/);
  assert.match(html,/27\/10\/2026/);
  assert.doesNotMatch(html,/Itaú/);
  assert.equal(printedTicket.saldoPagar,24000);
});

test('quitado via contas a pagar aparece no canhoto mesmo se ticket estiver atrasado',()=>{
  const ticket={...base,totalGeral:39000,adiantamento:15000,saldoPagar:24000};
  const accounts=[{id:'CP-1',ticket:'T827763',status:'Pago',valor:24000,
    valorPago:24000,pagamentos:[{data:'28/10/2026',valor:24000,banco:'Sicredi'}]}];
  const {html}=makePrint(ticket,accounts);
  assert.match(html,/Total pago \/ abatido<\/th><td>R\$ 39\.000,00/);
  assert.match(html,/Saldo a pagar<\/th><td>R\$ 0,00/);
  assert.doesNotMatch(html,/Sicredi/);
});

test('não mistura pagamentos de outros pedidos ou duplica adiantamentos de origem',()=>{
  const ticket={...base,totalGeral:39000,adiantamento:15000,saldoPagar:24000};
  const accounts=[{ticket:'OUTRO-TICKET',status:'Pago',valor:10000,
    pagamentos:[{data:'28/10/2026',valor:10000}]}];
  const {html}=makePrint(ticket,accounts);
  assert.match(html,/Total pago \/ abatido<\/th><td>R\$ 15\.000,00/);
  assert.match(html,/Saldo a pagar<\/th><td>R\$ 24\.000,00/);
  assert.doesNotMatch(html,/Pagamentos registrados após o pedido/);
});

test('canhoto usa número do ticket definitivo mesmo quando numeroPedido estava defasado',()=>{
  const {html,printedTicket}=makePrint({...base,ticket:'T827797',numeroPedido:'T827796',pedidoCompra:{numero:'T827796'}});
  assert.match(html,/<h1>Pedido de compra Nº T827797<\/h1>/);
  assert.match(html,/<th>Número do pedido<\/th><td>T827797<\/td>/);
  assert.match(html,/<title>Pedido T827797<\/title>/);
  assert.doesNotMatch(html,/T827796/);
  assert.equal(printedTicket.numeroPedido,'T827796');
});

test('canhoto discrimina 3 adiantamentos vinculados ao ticket e mantém o total original',()=>{
  const purchase={...base,ticket:'T827797',numeroPedido:'T827796',totalGeral:215000,
    adiantamento:80000,saldoPagar:135000};
  const advances={F1:[
    {cod:'ADT-01',data:'2026-10-20',valor:20000,forma:'PIX',status:'Quitado',ticket:'T827797'},
    {cod:'ADT-02',data:'2026-10-22',valor:30000,forma:'TED',status:'Quitado',ticket:'T827797'},
    {cod:'ADT-03',data:'2026-10-25',valor:30000,forma:'PIX',status:'Quitado',ticket:'T827797'},
    {cod:'ADT-OUTRA',data:'2026-10-24',valor:45000,forma:'PIX',status:'Quitado',ticket:'T827798'},
    {cod:'ADT-PEND',data:'2026-10-26',valor:200000,forma:'PIX',status:'Pendente',ticket:''}
  ]};
  const {html,printedTicket}=makePrint(purchase,[],advances);
  assert.match(html,/Adiantamentos e abatimentos desta compra/);
  const rows=appliedAdvanceRows(html);
  assert.deepEqual(rows,[['20/10/2026','Adiantamento','PIX','R$ 20.000,00','R$ 20.000,00'],['22/10/2026','Adiantamento','TED','R$ 30.000,00','R$ 30.000,00'],['25/10/2026','Adiantamento','PIX','R$ 30.000,00','R$ 30.000,00']]);
  assert.doesNotMatch(html,/ADT-/);
  assert.match(html,/Total abatido no fechamento<\/th><td class="numeric">R\$ 80\.000,00/);
  assert.match(html,/Saldo a pagar<\/th><td>R\$ 135\.000,00/);
  assert.deepEqual(printedTicket,purchase);
});

test('snapshot financeiro tem precedência e não duplica adiantamento quitado no cadastro',()=>{
  const purchase={...base,totalGeral:50000,adiantamento:20000,saldoPagar:30000,
    reciboFinanceiro:{versao:1,adiantamentos:[
      {cod:'ADT-01',data:'2026-10-20',forma:'PIX',valorAplicado:12000},
      {cod:'ADT-02',data:'2026-10-22',forma:'TED',valorAplicado:8000}
    ],cheques:[]}};
  const advances={F1:[
    {cod:'ADT-01',data:'2026-10-20',forma:'PIX',ticket:'T827763',status:'Quitado',valor:12000},
    {cod:'ADT-02',data:'2026-10-22',forma:'TED',ticket:'T827763',status:'Quitado',valor:8000}
  ]};
  const {html}=makePrint(purchase,[],advances);
  assert.deepEqual(appliedAdvanceRows(html),[['20/10/2026','Adiantamento','PIX','R$ 12.000,00','R$ 12.000,00'],['22/10/2026','Adiantamento','TED','R$ 8.000,00','R$ 8.000,00']]);
  assert.doesNotMatch(html,/ADT-/);
  assert.match(html,/R\$ 20\.000,00/);
});

test('detalhe parcial do legado não inventa pagamento não vinculado',()=>{
  const purchase={...base,totalGeral:39000,adiantamento:15000,saldoPagar:24000};
  const advances={F1:[
    {cod:'ADT-01',ticket:'T827763',status:'Quitado',valor:10000,data:'26/10/2026'},
    {cod:'ADT-INDEVIDO',ticket:'',status:'Pendente',valor:5000}
  ]};
  const {html}=makePrint(purchase,[],advances);
  assert.deepEqual(appliedAdvanceRows(html),[['26/10/2026','Adiantamento','—','R$ 10.000,00','R$ 10.000,00'],['—','Outros abatimentos aplicados','—','—','R$ 5.000,00']]);
  assert.doesNotMatch(html,/ADT-/);
  assert.match(html,/Outros abatimentos aplicados/);
  assert.match(html,/R\$ 5\.000,00/);
});

test('código de criação vincula numeroPedido ao ticket definitivo',async()=>{
  const h=purchaseHarness({snapshot:{activeSuppliers:[supplier]},nextNumber:'T120',reserved:'T121',replies:[{status:200,body:body=>({ticket:{...body.ticket},advances:[],cheques:[],payables:[]})}]});
  fillNewOrder(h.controller);
  assert.equal(h.controller.view().state.orderNumber,'T120');
  assert.equal(await h.controller.save(),true);
  const sent=h.requests[0][1];
  assert.equal(sent.ticketNo,'T121');
  assert.equal(sent.ticket.ticket,'T121');
  assert.equal(sent.ticket.numeroPedido,'T121');
  assert.equal(sent.ticket.pedidoCompra.numero,'T121');
});
test('edição de ticket anterior prioriza identificador definitivo',()=>{
  const ticket={ticket:'T050',numeroPedido:'ANTIGO',fornecedor:'FERRO VELHO SILVA',fornecedorCod:'F001',totalGeral:100,saldoPagar:100,
    pedidoCompra:{numero:'ANTIGO',ordemCompra:'OC-1'},itens:[{mat:'COBRE',pesoLiq:1,quantidade:1,preco:100}]};
  const data={tickets:{k1:ticket},payables:[],advances:{},cheques:{},supplierBalances:{},suppliers:[supplier],materials:[],prices:{}};
  const state=stateForExistingTicket(data,'k1',ticket,stableSnapshot,'2026-12-01');
  assert.equal(state.orderNumber,'T050');
  const edited=buildEditedTicket({...state,purchaseOrder:'OC-2'},orderTotals(state),data,null);
  assert.equal(edited.numeroPedido,'T050');
  assert.equal(edited.pedidoCompra.numero,'T050');
  assert.equal(edited.pedidoCompra.ordemCompra,'OC-2');
});
test('notinha mostra saldo devedor remanescente do fornecedor sem confundir com saldo da compra',()=>{
  const ticket={...base,totalGeral:76850.85,adiantamento:76850.85,saldoPagar:0,
    reciboFinanceiro:{adiantamentos:[{cod:'ADT-79K',valorOriginal:79949.50,valorAplicado:76850.85,valorPendente:3098.65}]}};
  const advances={F1:[{cod:'ADT-79K',status:'Pendente',valor:3098.65,valorOriginal:79949.50,valorCompensado:76850.85}]};
  const {html,printedTicket}=makePrint(ticket,[],advances);
  assert.match(html,/Saldo a pagar<\/th><td>R\$ 0,00/);
  assert.match(html,/Saldo devedor do fornecedor \(adiantamento não utilizado, disponível para próximas compras\)<\/th><td>R\$ 3\.098,65/);
  assert.deepEqual(printedTicket,ticket);
});

function summaryRows(html){
  const section=/<section class="print-section payment-summary">([\s\S]*?)<\/section>/.exec(html)?.[1]||'';
  return [...section.matchAll(/<tr[^>]*><th>([\s\S]*?)<\/th><td>([\s\S]*?)<\/td><\/tr>/g)].map(match=>[match[1],match[2]]);
}

test('notinha mostra o valor total do adiantamento, o abatido e o que sobrou (pedido da cliente)',()=>{
  const ticket={...base,totalProdutos:9740.95,totalGeral:9740.95,adiantamento:9740.95,saldoPagar:0,
    reciboFinanceiro:{versao:2,total:9740.95,adiantamentos:[{cod:'ADT-9K',data:'19/11/2026',forma:'PIX',valorOriginal:9999.48,valorAplicado:9740.95,valorPendente:258.53}]}};
  const advances={F1:[{cod:'ADT-9K',status:'Pendente',valor:258.53,valorOriginal:9999.48,valorCompensado:9740.95}]};
  const rows=summaryRows(makePrint(ticket,[],advances).html);
  assert.deepEqual(rows.slice(0,3),[['Total do pedido','R$ 9.740,95'],['Valor total do adiantamento','R$ 9.999,48'],['Adiantamentos / abatimentos no fechamento','R$ 9.740,95']]);
  assert.ok(!rows.some(([label])=>/compras anteriores/.test(label)));
  assert.deepEqual(rows.at(-1),['Saldo devedor do fornecedor (adiantamento não utilizado, disponível para próximas compras)','R$ 258,53']);
});

test('notinha: sobra de adiantamento já usado numa compra anterior aparece só como saldo devedor anterior',()=>{
  const ticket={...base,totalProdutos:29000,totalGeral:29000,adiantamento:29000,saldoPagar:0,
    reciboFinanceiro:{versao:2,total:29000,adiantamentos:[{cod:'ADT-79K',data:'01/11/2026',forma:'PIX',valorOriginal:79949.50,valorAplicado:29000,valorPendente:949.50}]}};
  const advances={F1:[{cod:'ADT-79K',status:'Pendente',valor:949.50,valorOriginal:79949.50,valorCompensado:79000}]};
  const {html}=makePrint(ticket,[],advances);
  const rows=summaryRows(html);
  assert.deepEqual(rows.slice(1,4),[['Saldo devedor anterior','R$ 29.949,50'],['Saldo devedor anterior descontado nesta compra','R$ 29.000,00'],['Adiantamentos / abatimentos no fechamento','R$ 29.000,00']]);
  assert.ok(!rows.some(([label])=>/Valor total|compras anteriores/.test(label)));
  assert.deepEqual(appliedAdvanceRows(html),[['—','Saldo devedor anterior','Sobra das compras anteriores','R$ 29.949,50','R$ 29.000,00']]);
});

test('notinha do Ismael: tudo o que sobrou da notinha anterior aparece numa linha só de saldo devedor (R$ 10.772,16)',()=>{
  const previous={ticket:'T800',fornecedorCod:'F1',dataCompra:'2026-11-19',totalGeral:17380.06,adiantamento:0,saldoPagar:0};
  const payables=[{id:'CPPO_T800_1',ticket:'T800',fornCod:'F1',status:'Pago',valor:0,pagamentos:[{data:'2026-11-23',valor:0,adt:17380.06}]}];
  const ticket={...base,ticket:'T801',dataCompra:'2026-11-23',totalProdutos:15754.90,totalGeral:15754.90,adiantamento:10772.16,saldoPagar:4982.74,
    reciboFinanceiro:{versao:2,total:15754.90,adiantamentos:[
      {cod:'A7',data:'19/11/2026',forma:'PIX',valorOriginal:7775.07,valorAplicado:5772.16,valorPendente:0},
      {cod:'A5',data:'20/11/2026',forma:'PIX',valorOriginal:5000,valorAplicado:5000,valorPendente:0}]}};
  const {html}=makePrint(ticket,payables,{},{}, {T800:previous});
  const rows=summaryRows(html);
  assert.deepEqual(rows.slice(0,3),[['Total do pedido','R$ 15.754,90'],['Saldo devedor anterior descontado','R$ 10.772,16'],['Adiantamentos / abatimentos no fechamento','R$ 10.772,16']]);
  assert.ok(!rows.some(([label])=>/Valor total|compras anteriores/.test(label)));
  assert.deepEqual(appliedAdvanceRows(html),[['—','Saldo devedor anterior','Sobra das compras anteriores','R$ 10.772,16','R$ 10.772,16']]);
});

test('notinha: saldo devedor anterior numa linha e adiantamento dado depois da notinha anterior com o valor total',()=>{
  const previous={ticket:'T259',fornecedorCod:'F1',dataCompra:'2026-11-17',totalGeral:29963.40,adiantamento:0,saldoPagar:0};
  const payables=[{id:'CPPO_T259_1',ticket:'T259',fornCod:'F1',status:'Pago',valor:0,pagamentos:[{data:'2026-11-23',valor:0,adt:29963.40}]}];
  const ticket={...base,ticket:'T715',dataCompra:'2026-11-19',totalProdutos:103573.25,totalGeral:103573.25,adiantamento:102027.40,saldoPagar:1545.85,
    reciboFinanceiro:{versao:2,total:103573.25,adiantamentos:[
      {cod:'A17',data:'17/11/2026',forma:'PIX',valorOriginal:99990.80,valorAplicado:70027.40,valorPendente:0},
      {cod:'A19',data:'19/11/2026',forma:'PIX',valorOriginal:32000,valorAplicado:32000,valorPendente:0}]}};
  const {html}=makePrint(ticket,payables,{},{}, {T259:previous});
  const rows=summaryRows(html);
  assert.deepEqual(rows.slice(1,4),[['Saldo devedor anterior descontado','R$ 70.027,40'],['Valor total do adiantamento novo','R$ 32.000,00'],['Adiantamentos / abatimentos no fechamento','R$ 102.027,40']]);
  assert.deepEqual(appliedAdvanceRows(html),[['—','Saldo devedor anterior','Sobra das compras anteriores','R$ 70.027,40','R$ 70.027,40'],['19/11/2026','Adiantamento','PIX','R$ 32.000,00','R$ 32.000,00']]);
});

test('notinha: dois adiantamentos e um cheque somam no valor total',()=>{
  const ticket={...base,totalProdutos:1500,totalGeral:1500,adiantamento:1500,saldoPagar:0,
    reciboFinanceiro:{versao:2,total:1500,adiantamentos:[{cod:'A1',valorOriginal:500,valorAplicado:500,valorPendente:0},{cod:'A2',valorOriginal:1000,valorAplicado:600,valorPendente:400}],
      cheques:[{id:'C1',num:'77',valorOriginal:400,valorAplicado:400}]}};
  const rows=summaryRows(makePrint(ticket).html);
  assert.deepEqual(rows[1],['Valor total dos adiantamentos e cheques usados','R$ 1.900,00']);
});

test('notinha sem adiantamento não mostra linha de valor total',()=>{
  const ticket={...base,totalGeral:500,adiantamento:0,saldoPagar:500};
  assert.ok(!summaryRows(makePrint(ticket).html).some(([label])=>/Valor total/.test(label)));
});

test('notinha: toda tabela tem uma largura para cada coluna e as larguras somam 100%', () => {
  const ticket = { ...base, totalProdutos: 64099.5, totalGeral: 64099.5, adiantamento: 64099.5, saldoPagar: 0 };
  const advances = { F1: [{ cod: 'A1', data: '22/10/2026', valor: 5900.5, valorOriginal: 70000, valorCompensado: 64099.5, status: 'Pendente', forma: 'PIX', ticketOrigem: 'T827763' }] };
  const { html } = makePrint(ticket, [], advances);
  const tables = [...html.matchAll(/<table class="(items|installments)">([\s\S]*?)<\/table>/g)];
  assert.ok(tables.length >= 2);
  for (const [, , inner] of tables) {
    const cols = [...inner.matchAll(/<col class="([^"]+)">/g)].map((m) => m[1]);
    const heads = (/<thead>([\s\S]*?)<\/thead>/.exec(inner)?.[1].match(/<th>/g) || []).length;
    assert.equal(cols.length, heads, 'colunas sem largura: ' + inner.slice(0, 120));
  }
  const width = (selector) => Number(new RegExp(selector.replace(/[.]/g, '\\.') + '\\{width:(\\d+)%\\}').exec(html)?.[1]);
  const sum = (list) => list.reduce((total, selector) => total + width(selector), 0);
  assert.equal(sum(['.installments col.col-date', '.applied-advances col.col-origin', '.applied-advances col.col-form', '.installments col.col-money', '.installments col.col-money']), 100);
  assert.equal(sum(['.installments col.col-days', '.installments col.col-date', '.installments col.col-money', '.installment-plan col.col-form', '.installment-plan col.col-notes']), 100);
  assert.equal(sum(['.installments col.col-date', '.payment-history col.col-operation', '.installments col.col-money']), 100);
  assert.doesNotMatch(html, /installments th:nth-child|th:first-child\{width|th:last-child\{width/);
});

test('notinha do André: adiantamentos usados depois do fechamento aparecem separados na tabela, como no fechamento',()=>{
  const ticket={...base,ticket:'T787',dataCompra:'2026-11-20',totalProdutos:45993.05,totalGeral:45993.05,adiantamento:0,saldoPagar:20993.01,status:'Parcial'};
  const payables=[{id:'CPPO_T787',ticket:'T787',fornCod:'F1',status:'Pendente',valor:20993.01,
    pagamentos:[{data:'23/11/2026',valor:0,adt:25000.04,adtUsos:[{cod:'A15',valor:15000.04},{cod:'A10',valor:10000}]}]}];
  const advances={F1:[
    {cod:'A15',data:'18/11/2026',forma:'PIX',valor:15000.04,valorOriginal:15000.04,valorCompensado:15000.04,status:'Quitado',ticket:'T787'},
    {cod:'A10',data:'19/11/2026',forma:'PIX',valor:10000,valorOriginal:10000,valorCompensado:10000,status:'Quitado',ticket:'T787'}]};
  const {html}=makePrint(ticket,payables,advances);
  const rows=summaryRows(html);
  assert.deepEqual(rows.slice(0,4),[['Total do pedido','R$ 45.993,05'],['Valor total dos adiantamentos usados','R$ 25.000,04'],['Adiantamentos / abatimentos no fechamento','R$ 0,00'],['Pagamentos e abatimentos posteriores','R$ 25.000,04']]);
  assert.deepEqual(rows.at(-1),['Saldo a pagar','R$ 20.993,01']);
  assert.deepEqual(appliedAdvanceRows(html),[
    ['18/11/2026','Adiantamento (usado em 23/11/2026)','PIX','R$ 15.000,04','R$ 15.000,04'],
    ['19/11/2026','Adiantamento (usado em 23/11/2026)','PIX','R$ 10.000,00','R$ 10.000,00']]);
  assert.match(html,/Total de adiantamentos abatidos \(depois do fechamento\)<\/th><td class="numeric">R\$ 25\.000,04/);
  assert.doesNotMatch(html,/Pagamentos registrados após o pedido/,'a compensação não aparece de novo como pagamento');
});

test('compensação depois do fechamento: sobra de adiantamento já usado em outra compra vira saldo devedor anterior; pagamento em dinheiro continua na lista de pagamentos',()=>{
  const previous={ticket:'T259',fornecedorCod:'F1',dataCompra:'2026-11-17',totalGeral:29963.40,adiantamento:0,saldoPagar:0};
  const ticket={...base,ticket:'T715',dataCompra:'2026-11-19',totalProdutos:103573.25,totalGeral:103573.25,adiantamento:0,saldoPagar:0,status:'Pago'};
  const payables=[
    {id:'CPPO_T259',ticket:'T259',fornCod:'F1',status:'Pago',valor:0,pagamentos:[{data:'23/11/2026',valor:0,adt:29963.40,adtUsos:[{cod:'A17',valor:29963.40,parcial:'S1'}]}]},
    {id:'CPPO_T715',ticket:'T715',fornCod:'F1',status:'Pago',valor:0,pagamentos:[
      {data:'23/11/2026',valor:0,adt:102027.40,adtUsos:[{cod:'A17',valor:70027.40},{cod:'A19',valor:32000}]},
      {data:'24/11/2026',valor:1545.85,adt:0,banco:'Sicredi'}]}];
  const advances={F1:[
    {cod:'A17',data:'17/11/2026',forma:'PIX',valor:70027.40,valorOriginal:99990.80,status:'Quitado',ticket:'T715'},
    {cod:'A19',data:'19/11/2026',forma:'PIX',valor:32000,valorOriginal:32000,status:'Quitado',ticket:'T715'},
    {cod:'S1',data:'23/11/2026',forma:'PIX',valor:29963.40,status:'Quitado',ticket:'T259',origem:'compensacao_cp',adiantamentoOrigem:'A17'}]};
  const {html}=makePrint(ticket,payables,advances,{}, {T259:previous});
  const rows=summaryRows(html);
  assert.deepEqual(rows.slice(1,3),[['Saldo devedor anterior descontado','R$ 70.027,40'],['Valor total do adiantamento novo','R$ 32.000,00']]);
  assert.deepEqual(appliedAdvanceRows(html),[
    ['—','Saldo devedor anterior','Sobra das compras anteriores','R$ 70.027,40','R$ 70.027,40'],
    ['19/11/2026','Adiantamento (usado em 23/11/2026)','PIX','R$ 32.000,00','R$ 32.000,00']]);
  const history=/<section class="print-section payment-history">([\s\S]*?)<\/section>/.exec(html)?.[1]||'';
  assert.match(history,/24\/11\/2026<\/td><td>Pagamento<\/td><td class="numeric">R\$ 1\.545,85/);
  assert.doesNotMatch(history,/Compensação de adiantamento/);
});

test('notinha com sobra grande de adiantamento usada em parte depois do fechamento mostra o saldo devedor que havia antes (R$ 131.977,80), o descontado e o que sobra',()=>{
  const previous={ticket:'T353',fornecedorCod:'F1',dataCompra:'2026-11-15',totalGeral:18116.16,adiantamento:0,saldoPagar:0};
  const ticket={...base,ticket:'T750',dataCompra:'2026-11-20',totalProdutos:69519.42,totalGeral:69519.42,adiantamento:0,saldoPagar:0,status:'Pago'};
  const payables=[
    {id:'CPPO_T353',ticket:'T353',fornCod:'F1',status:'Pago',valor:0,pagamentos:[{data:'18/11/2026',valor:0,adt:18116.16,adtUsos:[{cod:'A2',valor:18116.16,parcial:'S1'}]}]},
    {id:'CPPO_T750',ticket:'T750',fornCod:'F1',status:'Pago',valor:0,pagamentos:[{data:'23/11/2026',valor:0,adt:69519.42,adtUsos:[{cod:'A2',valor:69519.42,parcial:'S2'}]}]}];
  const advances={F1:[
    {cod:'A2',data:'10/11/2026',forma:'PIX',valor:62458.38,valorOriginal:150093.96,valorCompensado:87635.58,status:'Pendente',ticket:''},
    {cod:'S1',data:'18/11/2026',forma:'PIX',valor:18116.16,status:'Quitado',ticket:'T353',origem:'compensacao_cp',adiantamentoOrigem:'A2'},
    {cod:'S2',data:'23/11/2026',forma:'PIX',valor:69519.42,status:'Quitado',ticket:'T750',origem:'compensacao_cp',adiantamentoOrigem:'A2'}]};
  const {html}=makePrint(ticket,payables,advances,{}, {T353:previous});
  const rows=summaryRows(html);
  assert.deepEqual(rows.slice(1,3),[['Saldo devedor anterior','R$ 131.977,80'],['Saldo devedor anterior descontado nesta compra','R$ 69.519,42']]);
  assert.deepEqual(rows.at(-1),['Saldo devedor do fornecedor (adiantamento não utilizado, disponível para próximas compras)','R$ 62.458,38']);
  assert.deepEqual(appliedAdvanceRows(html),[['—','Saldo devedor anterior','Sobra das compras anteriores','R$ 131.977,80','R$ 69.519,42']]);
});

test('notinha T3062: adiantamentos desvinculados e abatidos depois em Contas a Pagar não voltam como saldo devedor do fornecedor',()=>{
  const ticket={...base,ticket:'T3062',dataCompra:'2026-12-09',totalProdutos:195200,descontoCompra:2754,totalGeral:192446,adiantamento:0,saldoPagar:42446,status:'Parcial',
    reciboFinanceiro:{versao:2,total:0,
      adiantamentos:[
        {cod:'A50',data:'03/12/2026',forma:'PIX',valorOriginal:50000,valorAplicado:0,valorPendente:50000},
        {cod:'A100',data:'03/12/2026',forma:'PIX',valorOriginal:100000,valorAplicado:0,valorPendente:100000},
        {cod:'A100-EXCLUIDO',data:'08/12/2026',forma:'PIX',valorOriginal:100000,valorAplicado:0,valorPendente:100000}],
      devolucoes:[{adiantamentos:[{cod:'A50',valor:50000}],valor:50000},{adiantamentos:[{cod:'A100',valor:100000}],valor:100000},{adiantamentos:[{cod:'A100-EXCLUIDO',valor:42446}],valor:42446}]}};
  const payables=[{id:'CP-AJUSTE-T3062-1',ticket:'T3062',fornCod:'F1',status:'Pendente',valor:42446,
    pagamentos:[{data:'09/12/2026',valor:0,adt:150000,adtUsos:[{cod:'A50',valor:50000},{cod:'A100',valor:100000}],obs:'Adiantamento usado pela compra'}]}];
  const advances={F1:[
    {cod:'A40',data:'17/11/2026',forma:'PIX',valor:40000,valorOriginal:40000,valorCompensado:40000,status:'Quitado',ticket:'T368'},
    {cod:'A50',data:'03/12/2026',forma:'PIX',valor:50000,valorOriginal:50000,valorCompensado:50000,status:'Quitado',ticket:'T3062'},
    {cod:'A100',data:'03/12/2026',forma:'PIX',valor:100000,valorOriginal:100000,valorCompensado:100000,status:'Quitado',ticket:'T3062'}]};
  const rows=summaryRows(makePrint(ticket,payables,advances).html);
  assert.deepEqual(rows.find(([label])=>label==='Saldo a pagar'),['Saldo a pagar','R$ 42.446,00']);
  assert.deepEqual(rows.find(([label])=>/Total pago/.test(label)),['Total pago / abatido','R$ 150.000,00']);
  assert.ok(!rows.some(([label])=>/Saldo devedor do fornecedor/.test(label)),JSON.stringify(rows.at(-1)));
  const noAccess=summaryRows(makePrint(ticket,[],{}).html);
  assert.ok(!noAccess.some(([label])=>/Saldo devedor do fornecedor/.test(label)),'sem a lista de adiantamentos não dá para afirmar o saldo do fornecedor');
});

test('notinha T2781: adiantamento dividido entre a conta da compra e a conta de ajuste entra uma vez só no valor total',()=>{
  const ticket={...base,ticket:'T2781',dataCompra:'2026-12-07',totalProdutos:100000,totalGeral:100000,adiantamento:0,saldoPagar:20000,status:'Parcial'};
  const payables=[
    {id:'CPPO_T2781',ticket:'T2781',fornCod:'F1',status:'Pago',valor:60000,adtCompensado:60000,
      pagamentos:[{data:'14/12/2026',valor:0,adt:60000,adtUsos:[{cod:'A50',valor:50000},{cod:'A15',valor:9852.06,parcial:'P1'},{cod:'A10',valor:147.94}]}]},
    {id:'CP-AJUSTE-T2781-1',ticket:'T2781',fornCod:'F1',status:'Pendente',valor:20000,adtCompensado:20000,
      pagamentos:[{data:'14/12/2026',valor:0,adt:20000,adtUsos:[{cod:'A15',valor:5147.94},{cod:'A10',valor:9852.06},{cod:'A5',valor:5000}]}]}];
  const advances={F1:[
    {cod:'A50',data:'07/12/2026',forma:'PIX',valor:50000,valorOriginal:50000,valorCompensado:50000,status:'Quitado',ticket:'T2781'},
    {cod:'A15',data:'11/12/2026',forma:'PIX',valor:5147.94,valorOriginal:15000,valorCompensado:15000,status:'Quitado',ticket:'T2781'},
    {cod:'A10',data:'11/12/2026',forma:'PIX',valor:10000,valorOriginal:10000,valorCompensado:10000,status:'Quitado',ticket:'T2781'},
    {cod:'A5',data:'14/12/2026',forma:'PIX',valor:5000,valorOriginal:5000,valorCompensado:5000,status:'Quitado',ticket:'T2781'}]};
  const {html}=makePrint(ticket,payables,advances);
  const rows=summaryRows(html);
  assert.deepEqual(rows.find(([label])=>/Valor total dos adiantamentos/.test(label)),['Valor total dos adiantamentos usados','R$ 80.000,00']);
  assert.deepEqual(rows.find(([label])=>/Total pago/.test(label)),['Total pago / abatido','R$ 80.000,00']);
  assert.deepEqual(rows.find(([label])=>label==='Saldo a pagar'),['Saldo a pagar','R$ 20.000,00']);
  const detail=appliedAdvanceRows(html).filter(row=>row[0]==='11/12/2026');
  assert.equal(detail.length,4,'cada uso continua numa linha da tabela');
  assert.match(html,/Total de adiantamentos abatidos \(depois do fechamento\)<\/th><td class="numeric">R\$ 80\.000,00/);
});

test('notinha: saldo devedor anterior dividido entre duas contas da mesma compra aparece uma vez só',()=>{
  const previous={ticket:'T100',fornecedorCod:'F1',dataCompra:'2026-12-01',totalGeral:40000,adiantamento:0,saldoPagar:0};
  const ticket={...base,ticket:'T200',dataCompra:'2026-12-05',totalProdutos:50000,totalGeral:50000,adiantamento:0,saldoPagar:0,status:'Pago'};
  const payables=[
    {id:'CPPO_T100',ticket:'T100',fornCod:'F1',status:'Pago',valor:0,pagamentos:[{data:'02/12/2026',valor:0,adt:40000,adtUsos:[{cod:'OLD',valor:40000,parcial:'S1'}]}]},
    {id:'CPPO_T200',ticket:'T200',fornCod:'F1',status:'Pago',valor:30000,pagamentos:[{data:'14/12/2026',valor:0,adt:30000,adtUsos:[{cod:'OLD',valor:30000}]}]},
    {id:'CP-AJUSTE-T200-1',ticket:'T200',fornCod:'F1',status:'Pago',valor:20000,pagamentos:[{data:'14/12/2026',valor:0,adt:20000,adtUsos:[{cod:'OLD',valor:20000}]}]}];
  const advances={F1:[
    {cod:'OLD',data:'01/12/2026',forma:'PIX',valor:30000,valorOriginal:100000,valorCompensado:90000,status:'Pendente',ticket:''},
    {cod:'S1',data:'02/12/2026',forma:'PIX',valor:40000,status:'Quitado',ticket:'T100',origem:'compensacao_cp',adiantamentoOrigem:'OLD'}]};
  const rows=summaryRows(makePrint(ticket,payables,advances,{}, {T100:previous}).html);
  assert.deepEqual(rows.slice(1,3),[['Saldo devedor anterior','R$ 60.000,00'],['Saldo devedor anterior descontado nesta compra','R$ 50.000,00']]);
});

test('notinha T4247 (KUKA): adiantamento dado depois da carga anterior aparece como adiantamento, com a parte que pagou o resto da carga anterior',()=>{
  const previous={ticket:'T3759',fornecedorCod:'F1',dataCompra:'2026-12-14',totalGeral:405446.05,adiantamento:0,saldoPagar:0,status:'Pago'};
  const ticket={...base,ticket:'T4247',dataCompra:'2026-12-16',totalProdutos:451677.90,totalGeral:451677.90,adiantamento:0,saldoPagar:289298.65,status:'Parcial'};
  const payables=[
    {id:'CPPO_T3759',ticket:'T3759',fornCod:'F1',status:'Pago',valor:42503.75,pagamentos:[
      {data:'15/12/2026',valor:0,adt:362942.30,adtUsos:[{cod:'D30',valor:30469.30},{cod:'A111',valor:332473}]},
      {data:'17/12/2026',valor:0,adt:42503.75,adtUsos:[{cod:'A51',valor:42503.75,parcial:'S1'}]}]},
    {id:'CPPO_T4247',ticket:'T4247',fornCod:'F1',status:'Pendente',valor:289298.65,pagamentos:[
      {data:'17/12/2026',valor:0,adt:144379.25,adtUsos:[{cod:'A51',valor:9016.25},{cod:'A60',valor:60000},{cod:'A58',valor:58500},{cod:'A16',valor:16863}]},
      {data:'17/12/2026',valor:0,adt:18000,adtUsos:[{cod:'A18',valor:18000}]}]}];
  const advances={F1:[
    {cod:'D30',data:'11/12/2026',forma:'PIX',valor:30469.30,valorOriginal:61200,valorCompensado:61200,status:'Quitado',ticket:'T3759'},
    {cod:'A111',data:'14/12/2026',forma:'PIX',valor:332473,valorOriginal:332473,valorCompensado:332473,status:'Quitado',ticket:'T3759'},
    {cod:'A51',data:'15/12/2026',forma:'PIX',valor:9016.25,valorOriginal:51520,valorCompensado:51520,status:'Quitado',ticket:'T4247'},
    {cod:'A60',data:'15/12/2026',forma:'PIX',valor:60000,valorOriginal:60000,valorCompensado:60000,status:'Quitado',ticket:'T4247'},
    {cod:'A58',data:'16/12/2026',forma:'PIX',valor:58500,valorOriginal:58500,valorCompensado:58500,status:'Quitado',ticket:'T4247'},
    {cod:'A16',data:'16/12/2026',forma:'PIX',valor:16863,valorOriginal:16863,valorCompensado:16863,status:'Quitado',ticket:'T4247'},
    {cod:'A18',data:'17/12/2026',forma:'PIX',valor:18000,valorOriginal:18000,valorCompensado:18000,status:'Quitado',ticket:'T4247'},
    {cod:'S1',data:'17/12/2026',forma:'PIX',valor:42503.75,status:'Quitado',ticket:'T3759',origem:'compensacao_cp',adiantamentoOrigem:'A51'}]};
  const {html}=makePrint(ticket,payables,advances,{}, {T3759:previous});
  const rows=summaryRows(html);
  assert.ok(!rows.some(([label])=>/Saldo devedor anterior/.test(label)),JSON.stringify(rows));
  assert.deepEqual(rows.slice(1,3),[['Valor total dos adiantamentos usados','R$ 204.883,00'],['Usado em outras compras','R$ 42.503,75']]);
  assert.deepEqual(rows.find(([label])=>label==='Total pago / abatido'),['Total pago / abatido','R$ 162.379,25']);
  assert.deepEqual(rows.find(([label])=>label==='Saldo a pagar'),['Saldo a pagar','R$ 289.298,65']);
  const table=appliedAdvanceRows(html);
  assert.deepEqual(table[0],['15/12/2026','Adiantamento (usado em 17/12/2026) — R$ 42.503,75 foi para T3759','PIX','R$ 51.520,00','R$ 9.016,25']);
  assert.deepEqual(table[1],['15/12/2026','Adiantamento (usado em 17/12/2026)','PIX','R$ 60.000,00','R$ 60.000,00']);
  assert.equal(table.filter(row=>/^1[567]\/12\/2026$/.test(row[0])).length,5);
});

test('notinha: adiantamento que pagou compras anteriores e posteriores diz para quais foi o resto, sem chamar de saldo devedor',()=>{
  const older={ticket:'T762',fornecedorCod:'F1',dataCompra:'2026-11-20',totalGeral:8988.80,adiantamento:0,saldoPagar:0,status:'Pago'};
  const later={ticket:'T1084',fornecedorCod:'F1',dataCompra:'2026-11-24',totalGeral:9342.50,adiantamento:0,saldoPagar:0,status:'Pago'};
  const ticket={...base,ticket:'T1021',dataCompra:'2026-11-23',totalProdutos:47576.98,totalGeral:47576.98,adiantamento:0,saldoPagar:0,status:'Pago'};
  const payables=[
    {id:'CPPO_T762',ticket:'T762',fornCod:'F1',status:'Pago',valor:0,pagamentos:[{data:'26/11/2026',valor:0,adt:8988.80,adtUsos:[{cod:'BIG',valor:8988.80}]}]},
    {id:'CPPO_T1084',ticket:'T1084',fornCod:'F1',status:'Pago',valor:0,pagamentos:[{data:'26/11/2026',valor:0,adt:9342.50,adtUsos:[{cod:'BIG',valor:9342.50}]}]},
    {id:'CPPO_T1021',ticket:'T1021',fornCod:'F1',status:'Pago',valor:0,pagamentos:[{data:'26/11/2026',valor:0,adt:47576.98,adtUsos:[{cod:'BIG',valor:47576.98}]}]}];
  const advances={F1:[{cod:'BIG',data:'26/11/2026',forma:'PIX',valor:0,valorOriginal:65908.28,valorCompensado:65908.28,status:'Quitado',ticket:'T1021'}]};
  const {html}=makePrint(ticket,payables,advances,{}, {T762:older,T1084:later});
  const rows=summaryRows(html);
  assert.ok(!rows.some(([label])=>/Saldo devedor anterior|Já usado em compras anteriores/.test(label)),JSON.stringify(rows));
  assert.deepEqual(rows.slice(1,3),[['Valor total do adiantamento','R$ 65.908,28'],['Usado em outras compras','R$ 18.331,30']]);
  assert.deepEqual(appliedAdvanceRows(html)[0].slice(0,2),['26/11/2026','Adiantamento (usado em 26/11/2026) — R$ 18.331,30 foi para T762, T1084']);
});

test('notinha: adiantamento do dia em que a compra anterior recebeu compensação mas continuou em aberto é adiantamento novo, não sobra',()=>{
  const previous={ticket:'T2001',fornecedorCod:'F1',dataCompra:'2026-12-01',totalGeral:281151.15,adiantamento:0,saldoPagar:0,status:'Pago'};
  const ticket={...base,ticket:'T2562',dataCompra:'2026-12-04',totalProdutos:120000,totalGeral:120000,adiantamento:0,saldoPagar:0,status:'Pago'};
  const payables=[
    {id:'CPPO_T2001',ticket:'T2001',fornCod:'F1',status:'Pago',valor:0,pagamentos:[
      {data:'03/12/2026',valor:0,adt:269341.57,adtUsos:[{cod:'OLD1',valor:269341.57}]},
      {data:'07/12/2026',valor:0,adt:11809.58,adtUsos:[{cod:'OLD2',valor:11809.58}]}]},
    {id:'CPPO_T2562',ticket:'T2562',fornCod:'F1',status:'Pago',valor:0,pagamentos:[{data:'07/12/2026',valor:0,adt:120000,adtUsos:[{cod:'N70',valor:70000},{cod:'N50',valor:50000}]}]}];
  const advances={F1:[
    {cod:'OLD1',data:'01/12/2026',forma:'PIX',valor:0,valorOriginal:269341.57,valorCompensado:269341.57,status:'Quitado',ticket:'T2001'},
    {cod:'OLD2',data:'05/12/2026',forma:'PIX',valor:0,valorOriginal:11809.58,valorCompensado:11809.58,status:'Quitado',ticket:'T2001'},
    {cod:'N70',data:'03/12/2026',forma:'PIX',valor:0,valorOriginal:70000,valorCompensado:70000,status:'Quitado',ticket:'T2562'},
    {cod:'N50',data:'03/12/2026',forma:'PIX',valor:0,valorOriginal:50000,valorCompensado:50000,status:'Quitado',ticket:'T2562'}]};
  const {html}=makePrint(ticket,payables,advances,{}, {T2001:previous});
  const rows=summaryRows(html);
  assert.ok(!rows.some(([label])=>/Saldo devedor anterior/.test(label)),JSON.stringify(rows));
  assert.deepEqual(rows[1],['Valor total dos adiantamentos usados','R$ 120.000,00']);
  assert.deepEqual(appliedAdvanceRows(html).map(row=>row[0]).slice(0,2),['03/12/2026','03/12/2026']);
  const finished=structuredClone(payables);
  finished[0].pagamentos.pop();
  const carried=summaryRows(makePrint(ticket,finished,advances,{}, {T2001:previous}).html);
  assert.deepEqual(carried[1],['Saldo devedor anterior descontado','R$ 120.000,00'],'quitada no dia 03/12, o que já existia nesse dia é sobra, como antes');
});
