import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {
  buildEditedTicket,emptyOrder,fillTablePrices,financialData,newItem,purchaseLaterPayments,stableSnapshot,
  stateForExistingTicket,supplierForTicket,tablePrice
} from '../web/modules/purchase-order/domain/order-form.ts';
import {fillNewOrder,purchaseHarness,renderOrder} from './support/purchase-order-harness.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const core=read('public/legacy/app-core.js');
const island=read('web/erp/purchase-order.tsx');
const form=read('web/modules/purchase-order/ui/PurchaseOrderForm.tsx');
const controller=read('web/modules/purchase-order/application/order-controller.ts');
function extract(source,start,end){
  const first=source.indexOf(start);
  const last=source.indexOf(end,first);
  assert.ok(first>=0&&last>first,`function range missing: ${start}`);
  return source.slice(first,last);
}
const data=(extra={})=>({tickets:{},payables:[],advances:{},cheques:{},supplierBalances:{},suppliers:[],materials:[],prices:{},...extra});

test('adiantamentos recém-cadastrados prevalecem sobre dataset financeiro vazio',()=>{
  const advances={F3:[{cod:'A1',valor:100000,status:'Pendente',forma:'PIX'},{cod:'A2',valor:50000,status:'Pendente',forma:'PIX'},{cod:'A3',valor:35000,status:'Pendente',forma:'PIX'}]};
  const result=financialData(data({advances}),'F3',[],'');
  assert.equal(result.adts.length,3);
  assert.equal(result.adts.reduce((sum,a)=>sum+a.valor,0),185000);
});

test('editar pedido altera materiais sem reaplicar adiantamentos e atualiza apenas saldo restante',()=>{
  const ticket={ticket:'T100',fornecedor:'JOAO ELIAS',fornecedorCod:'F3',totalGeral:1000,
    totalProdutos:1000,adiantamento:300,saldoPagar:700,status:'Pendente',
    reciboFinanceiro:{adiantamentos:[{cod:'ADT100',valorAplicado:300}]},
    itens:[{mat:'ALUMINIO',quantidade:100,pesoLiq:100,pesoBruto:100,preco:10,ident:'LIMPO'}]};
  const before=JSON.stringify(ticket);
  const state={...emptyOrder(),editKey:'k1',ticketSnapshot:JSON.stringify(ticket),supplierName:'JOAO ELIAS',supplierCode:'F3',originalTotal:1000,originalBalance:700,
    items:[{...newItem(),mat:'ALUMINIO',originalIndex:0,ident:'LIMPO',quantidade:100,pesoBruto:100,preco:10},
           {...newItem(),mat:'COBRE',quantidade:10,pesoBruto:10,preco:20}],
    orderNumber:'T100',purchaseDate:'2026-10-27',dueDate:'2026-10-30',notes:'Teste'};
  const edited=buildEditedTicket(state,{total:1200,productTotal:1200,balance:900},data({tickets:{k1:ticket},suppliers:[{cod:'F3',nome:'JOAO ELIAS'}]}),null);
  assert.equal(edited.data,'2026-10-27','mudar a data da compra na edição muda também a data mostrada no extrato e na Ficha');
  assert.equal(JSON.stringify(ticket),before);
  assert.equal(edited.itens.length,2);
  assert.equal(edited.itens[0].ident,'LIMPO');
  assert.equal(edited.itens[1].mat,'COBRE');
  assert.equal(edited.saldoPagar,900);
  assert.equal(edited.adiantamento,300);
  assert.equal(edited.reciboFinanceiro.adiantamentos[0].valorAplicado,300);
  assert.equal(edited.parcelas,undefined);
});

test('edição impede preço total inferior ao já pago/abatido',()=>{
  const ticket={ticket:'T1',totalGeral:1000,saldoPagar:0,itens:[{mat:'COBRE',quantidade:1,preco:1000}]};
  const state={...emptyOrder(),editKey:'T1',ticketSnapshot:JSON.stringify(ticket),originalTotal:1000,originalBalance:0};
  assert.throws(()=>buildEditedTicket(state,{balance:-1,total:999},data({tickets:{T1:ticket}}),null),/abaixo de pagamento já registrado/);
});

test('histórico navega para edição completa, atalho Alt+Z e impressão enxuta',()=>{
  assert.match(read('web/erp/purchase-history.tsx'),/edit: \(key\) => void legacy\(\)\.phase4PurchaseEditTicket\?\.\(key\)/);
  assert.match(island,/phase4PurchaseEditTicket: \(ref: unknown\) => controller\.edit\(String\(ref \?\? ''\)\)/);
  assert.match(controller,/bridge\.showTab\('lancamento'\);/);
  assert.match(island,/String\(event\.key \|\| ''\)\.toLowerCase\(\) !== 'z'/);
  assert.match(form,/aria-keyshortcuts="Alt\+Z"/);
  assert.doesNotMatch(form,/<th>Código do fornecedor<\/th>/);
  assert.doesNotMatch(form,/<th>Código<\/th>/);
});

test('edição mantém valores extras legados sem modificar o total da compra ao abrir',()=>{
  const ticket={ticket:'T200',fornecedor:'JOAO ELIAS',totalGeral:1165,saldoPagar:665,adiantamento:500,
    descontoCompra:0,freteCompra:0,acrescimo:165,
    itens:[{mat:'COBRE',pesoLiq:10,quantidade:10,preco:100}]};
  const state=stateForExistingTicket(data({tickets:{T200:ticket},suppliers:[{nome:'JOAO ELIAS',cod:'F3'}]}),'T200',ticket,stableSnapshot,'2026-10-27');
  assert.equal(state.legacyExtra,165);
  assert.equal(state.originalTotal,1165);
  assert.equal(state.originalBalance,665);
  assert.equal(state.appliedAdvance,500);
  assert.equal(state.items[0].source,false);
});

test('fornecedor renomeado: editar o pedido acha o fornecedor pelo código e usa o nome atual',()=>{
  const ticket={ticket:'T178',fornecedor:'JORGE ANTONIO DA SILVA ',fornecedorCod:'F042',totalGeral:500,saldoPagar:500,
    itens:[{mat:'COBRE',pesoLiq:5,quantidade:5,preco:100}]};
  const list=[{cod:'F041',nome:'JORGE ANTONIO DA SILVA'},{cod:'F042',nome:'JORGE ANTONIO',nomesAnteriores:['JORGE ANTONIO DA SILVA']}];
  const open=()=>stateForExistingTicket(data({tickets:{T178:ticket},suppliers:list}),'T178',ticket,stableSnapshot,'2026-11-17');
  const state=open();
  assert.equal(state.supplierCode,'F042');
  assert.equal(state.supplierName,'JORGE ANTONIO');
  assert.equal(state.originalSupplierCode,'F042');
  assert.equal(supplierForTicket(list,{fornecedor:'jorge  antonio da silva'}).cod,'F041');
  assert.equal(supplierForTicket(list,{forn:'JORGE ANTONIO'}).cod,'F042');
  assert.equal(supplierForTicket(list.slice(1),{fornecedorNome:'Jorge Antonio da Silva'}).cod,'F042');
  assert.equal(supplierForTicket(list,{fornecedor:'OUTRO'}),null);
  ticket.fornecedorCod='F999';ticket.fornecedor='NINGUEM';
  assert.throws(open,/NINGUEM\) não está ativo no cadastro/);
});

test('fornecedor renomeado: pesagens e sessão do Balanceiro acham o fornecedor pelo código ou nome antigo',()=>{
  const helpers=extract(core,'function _fornChaveNome(nome){','function balIniciarNovaSessao(){');
  const forn={cod:'F042',nome:'JORGE ANTONIO',nomesAnteriores:['JORGE ANTONIO DA SILVA']};
  const ctx={getFornAtivos(){return [{cod:'F001',nome:'CICLO'},forn];}};
  const run=(expr,extra={})=>runInNewContext(`${helpers}\n${expr}`,{...ctx,...extra});
  assert.equal(run(`_fornPorNome('jorge antonio da silva')`).cod,'F042');
  assert.equal(run(`_fornPorNome(' JORGE  ANTONIO ')`).cod,'F042');
  assert.equal(run(`_fornPorNome('SEM CADASTRO')`),null);
  const match=(t)=>run(`_ticketDoForn(t,forn,'JORGE ANTONIO')`,{t,forn});
  assert.equal(match({fornecedorCod:'F042',fornecedor:'JORGE ANTONIO DA SILVA'}),true);
  assert.equal(match({fornecedorCod:'F001',fornecedor:'JORGE ANTONIO'}),false);
  assert.equal(match({forn:'JORGE ANTONIO DA SILVA',_balSessao:true}),true);
  assert.equal(match({fornecedorNome:'OUTRO'}),false);
  const load=extract(core,'function csCarregarForn(forceName){','const adtsTodos=');
  assert.match(load,/const fornObj=_fornPorNome\(fornNome\);[\s\S]*_ticketDoForn\(t,fornObj,fornNome\)/);
  assert.match(extract(core,'function balIniciarNovaSessao(){','const sessId'),/_ticketDoForn\(t,fornSel,fornNome\)/);
});


test('lançamento manual puxa o preço da tabela do fornecedor ao escolher o material, sem trocar preço digitado',()=>{
  const prices={F42:{'ALUMINIO DURO LIMPO':9.5,'Bronze ':46,COBRE:0,_datas:{'ALUMINIO DURO LIMPO':'17/11/2026'}}};
  assert.equal(tablePrice(prices,'F42','aluminio duro limpo'),9.5);
  assert.equal(tablePrice(prices,'F42','BRONZE'),46);
  assert.equal(tablePrice(prices,'F42','COBRE'),0);
  assert.equal(tablePrice(prices,'F42','_datas'),0);
  assert.equal(tablePrice(prices,'F99','BRONZE'),0);
  const items=[{mat:'Bronze',preco:0},{mat:'ALUMINIO DURO LIMPO',preco:12},{mat:'',preco:0},{mat:'aluminio duro limpo',preco:3,tablePrice:true}];
  assert.deepEqual(fillTablePrices(items,prices,'F42').map(i=>i.preco),[46,12,0,9.5]);
  const h=purchaseHarness({snapshot:{activeSuppliers:[{cod:'F42',nome:'SUCATAS 42'},{cod:'F43',nome:'OUTRO'}],prices:{...prices,F43:{BRONZE:40}}}});
  fillNewOrder(h.controller,{name:'SUCATAS 42',items:[['Bronze','1']]});
  assert.equal(h.controller.view().state.items[0].preco,46);
  h.controller.setItem(0,'preco','50');
  h.controller.setItem(0,'mat','BRONZE');
  assert.equal(h.controller.view().state.items[0].preco,50);
  h.controller.addItem();
  h.controller.setItem(1,'mat','aluminio duro limpo');
  assert.equal(h.controller.view().state.items[1].preco,9.5);
  h.controller.supplierChanged('OUTRO');
  assert.deepEqual(h.controller.view().state.items.map(i=>i.preco),[50,9.5]);
  assert.equal(h.controller.view().state.supplierCode,'F43');
});

test('janela Contas / PIX do fornecedor leva ao cadastro onde a conta é editada ou excluída',()=>{
  const compat=readFileSync(new URL('../public/legacy/supplier-compat.js',import.meta.url),'utf8');
  assert.match(compat,/id="forn-pix-edit">✏️ Editar ou excluir contas<\/button>/);
  assert.match(compat,/window\.phase3OpenPartyBanks\('fornecedor',String\(f\.cod\|\|''\),String\(f\.nome\|\|''\)\)/);
});


test('edição: compensação que usou dois adiantamentos mostra cada um com data, forma e valor, com um só Desfazer',async()=>{
  const T863={ticket:'T863',fornecedor:'METAIS 23',fornecedorCod:'F023',_purchaseOperationId:'op',data:'2026-11-20',status:'Pago',totalGeral:85773.52,saldoPagar:0,
    itens:[{mat:'COBRE',pesoLiq:1,quantidade:1,preco:85773.52}]};
  const h=purchaseHarness({snapshot:{activeSuppliers:[{cod:'F023',nome:'METAIS 23'}],tickets:{T863},
    payables:[{id:'CPPO_T863',ticket:'T863',status:'Pago',valor:0,pagamentos:[{data:'25/11/2026',valor:0,adt:85723.52,adtUsos:[{cod:'ADTMWTIC0UK13C164E9',valor:10723.52},{cod:'ADTMWUNG19715256A3B',valor:75000}]},{data:'26/11/2026',valor:0,adt:50,adtUsos:{0:{cod:'ADT-SUMIU',valor:50}}}]}],
    advances:{F023:[{cod:'ADTMWTIC0UK13C164E9',data:'16/11/2026',forma:'PIX',status:'Quitado'},{cod:'ADTMWUNG19715256A3B',data:'23/11/2026',forma:'PIX',status:'Quitado'}]}}});
  await h.controller.edit('T863');
  const html=renderOrder(h.controller);
  assert.match(html,/25\/11\/2026 · Compensação de adiantamento<\/span><strong>R\$ 85\.723,52<\/strong>/);
  assert.match(html,/<li>Adiantamento de 16\/11\/2026 \(PIX\): R\$ 10\.723,52<\/li><li>Adiantamento de 23\/11\/2026 \(PIX\): R\$ 75\.000,00<\/li>/);
  assert.match(html,/<li>Adiantamento ADT-SUMIU: R\$ 50,00<\/li>/);
  assert.equal((html.match(/>Desfazer</g)||[]).length,2);
});

test('edição: compensação feita depois do fechamento aparece com Desfazer, que usa o estorno de Contas a Pagar e mantém os itens; ao salvar oferece usar o adiantamento de novo',async()=>{
  const payables=[{id:'CPPO_T1',ticket:'T1',pagamentos:[{data:'2026-11-19',valor:0,adt:9915.84},null,{data:'2026-11-20',valor:50,adt:0,banco:'Sicredi'}]},{id:'X',ticket:'T2',pagamentos:[{valor:10}]}];
  assert.deepEqual(purchaseLaterPayments(data({payables,tickets:{T1:{ticket:'T1'}}}),'T1'),[
    {payableId:'CPPO_T1',index:0,date:'2026-11-19',cash:0,advance:9915.84,uses:[],bank:'',barter:false},
    {payableId:'CPPO_T1',index:2,date:'2026-11-20',cash:50,advance:0,uses:[],bank:'Sicredi',barter:false}]);
  const T1={ticket:'T1',fornecedor:'METAIS 1',fornecedorCod:'F1',_purchaseOperationId:'op-1',data:'2026-11-18',status:'Pago',totalGeral:9915.84,saldoPagar:0,
    itens:[{mat:'COBRE',pesoLiq:10,quantidade:10,preco:991.584}]};
  const reversed=[];
  const compensated=[];
  let h;
  h=purchaseHarness({
    snapshot:{activeSuppliers:[{cod:'F1',nome:'METAIS 1'}],tickets:{T1},advances:{F1:[{cod:'ADT9',status:'Quitado',valor:0,data:'2026-11-01'}]},
      payables:[{id:'CPPO_T1',ticket:'T1',status:'Pago',valor:0,pagamentos:[{data:'2026-11-19',valor:0,adt:9915.84}]}]},
    reverse:async(id,index)=>{
      reversed.push([id,index]);
      h.snap.payables[0]={id:'CPPO_T1',ticket:'T1',status:'Pendente',valor:9915.84,pagamentos:[]};
      h.snap.tickets.T1={...h.snap.tickets.T1,saldoPagar:9915.84,status:'Pendente'};
      h.snap.advances.F1=[{cod:'ADT9',status:'Pendente',valor:9915.84,data:'2026-11-01'}];
      return null;
    },
    compensate:async(id,amount)=>{compensated.push([id,amount]);return {kind:'done'};}
  });
  await h.controller.edit('T1');
  h.controller.setText('notes','Conferido');
  h.controller.setItem(0,'mat','COBRE MEL');
  await h.controller.undoPayment('CPPO_T1',0);
  assert.deepEqual(reversed,[['CPPO_T1',0]]);
  assert.match(h.confirms[0],/Desfazer a compensação de adiantamento de R\$ 9\.915,84 no pedido T1/);
  const reopened=h.controller.view().state;
  assert.equal(reopened.items[0].mat,'COBRE MEL');
  assert.equal(reopened.notes,'Conferido');
  assert.equal(reopened.reapplyAdvance,9915.84);
  assert.equal(reopened.originalBalance,9915.84);
  assert.equal(await h.controller.save(),true);
  assert.match(h.confirms.at(-1),/Usar de novo o adiantamento de METAIS 1 no pedido T1\?/);
  assert.deepEqual(compensated,[['CPPO_T1',9915.84]]);
  assert.match(form,/clique em "Desfazer"|Desfazer/);
  assert.match(read('web/modules/purchase-order/domain/order-form.ts'),/clique em "Desfazer"/);
});
