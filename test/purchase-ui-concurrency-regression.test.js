import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {cloudSourceProblem} from '../web/modules/purchase-order/domain/order-form.ts';
import {fillNewOrder,purchaseHarness,supplier} from './support/purchase-order-harness.mjs';

const file=p=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
const po=file('../public/modules/purchase-order/purchase-order.js');
const controller=file('../web/modules/purchase-order/application/order-controller.ts');
const form=file('../web/modules/purchase-order/domain/order-form.ts');
const core=file('../public/legacy/app-core.js');
const sync=file('../public/legacy/firebase-sync.js');
const pager=file('../public/modules/phase1/list-pagination.js');
const html=file('../public/index.template.html');
const bootstrap=file('../public/app/bootstrap.js');
const part=(text,start,end)=>{const a=text.indexOf(start),b=text.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,`Unable to extract ${start}`);return text.slice(a,b);};

test('numeração escolhida na nuvem é obrigatória na criação legada, e nunca é gerada uma segunda vez',async()=>{
 const legacy=part(core,'async function csConfirmarEntrada(fornNome){','function _balGetHistorico(){');
 assert.match(legacy,/const ticketNum=__integratedPurchase\?reserved:getNextTicketId\(\)/);
 assert.match(legacy,/if\(TICKETS_DB\[ticketNum\]\)throw/);
 assert.match(po,/reserveNumber:checkAvailablePurchaseNumber/);
 assert.match(controller,/const number = reservedNumber \|\| \(await bridge\.reserveNumber\(\)\);/);
 const h=purchaseHarness({snapshot:{activeSuppliers:[supplier]},reserved:'T151',replies:[
   {status:409,body:{code:'ADVANCE_CHANGED',message:'O adiantamento mudou.'}},
   {status:200,body:body=>({ticket:{...body.ticket},advances:[],cheques:[],payables:[]})}
 ]});
 fillNewOrder(h.controller);
 assert.equal(await h.controller.save(),false);
 assert.equal(await h.controller.save(),true);
 assert.equal(h.reserveCount(),1);
 assert.deepEqual(h.requests.map(([,body])=>body.ticketNo),['T151','T151']);
 assert.equal(h.requests[0][1].operationId,h.requests[1][1].operationId);
 assert.equal(h.requests[1][1].ticket._purchaseOperationId,h.requests[1][1].operationId);
});

test('cancelamento da transação descarta pedido temporário e preserva conta de outro usuário',async()=>{
 const snapshot={activeSuppliers:[supplier],tickets:{T100:{ticket:'T100',status:'Pago'}},payables:[{id:'CP1',ticket:'T100',valor:50}],
   advances:{F001:[{cod:'ADT1',status:'Pendente',valor:500,data:'2026-11-01'}]}};
 const h=purchaseHarness({snapshot,reserved:'T151',replies:[{status:409,body:{code:'ADVANCE_CHANGED',message:'O adiantamento ADT1 foi usado em outra compra.'}}]});
 fillNewOrder(h.controller);
 h.controller.toggleAdvance(0,true);
 assert.equal(await h.controller.save(),false);
 assert.equal(h.called('applyCreated').length,0);
 assert.equal(h.called('syncPrices').length,0);
 assert.equal(h.snap.tickets.T151,undefined);
 assert.equal(h.snap.advances.F001[0].status,'Pendente');
 assert.deepEqual(h.snap.payables.map(row=>row.id),['CP1']);
 assert.equal(h.controller.view().kind,'form');
 assert.match(h.toasts.at(-1)[0],/O adiantamento ADT1 foi usado em outra compra\. Os dados continuam na tela\./);
 assert.deepEqual(h.called('end').at(-1),['end',false]);
 assert.match(form,/export function buildCreatedTicket\(/);
 assert.doesNotMatch(po,/purchaseTakeLocalSnapshot|purchaseRollbackLocal/);
});

test('edicao recusada no servidor restaura ticket e contas a pagar originais sem afetar outras compras',async()=>{
 const T124={ticket:'T124',fornecedor:supplier.nome,fornecedorCod:'F001',data:'2026-11-02',status:'Pendente',totalGeral:1200,saldoPagar:200,adiantamento:1000,
   _purchaseOperationId:'op-124',itens:[{mat:'COBRE',pesoLiq:10,quantidade:10,preco:120,subtotal:1200,total:1200}],
   reciboFinanceiro:{versao:2,adiantamentos:[{cod:'ADT1',valorAplicado:1000}],cheques:[]}};
 const snapshot={activeSuppliers:[supplier],tickets:{T124},payables:[{id:'FIN',ticket:'T124',valor:200,status:'Pendente'},{id:'ANOTHER',ticket:'T500',valor:300}]};
 const h=purchaseHarness({snapshot,replies:[{status:409,body:{code:'FINANCE_RECONCILIATION_REQUIRED'}}]});
 await h.controller.edit('T124');
 h.controller.setItem(0,'preco','95');
 assert.equal(await h.controller.save(),false);
 assert.equal(h.called('applyEdited').length,0);
 assert.equal(h.snap.tickets.T124.totalGeral,1200);
 assert.deepEqual(h.snap.payables.map(row=>[row.id,row.valor]),[['FIN',200],['ANOTHER',300]]);
 assert.match(h.toasts.at(-1)[0],/reclassificar um saldo já liquidado/);
 assert.equal(h.controller.view().state.items[0].preco,95);
});

test('segunda sessão não fecha pesagem já consolidada no Firebase',()=>{
 assert.equal(cloudSourceProblem('T150',{ticket:'T150',status:'Aguard. Preço',_balFinalizado:true}),'');
 assert.match(cloudSourceProblem('T151',{ticket:'T151',status:'Consolidado',_consolidadoEm:'T190',_balFinalizado:false}),/já foi fechada/);
 assert.match(controller,/const problem = cloudSourceProblem\(id, await bridge\.cloudTicket\(id\)\);/);
});

test('paginador de compra aparece antes da tabela e nunca é escondido com <=25 compras',()=>{
 assert.match(pager,/key === 'compra-historico' \? 'beforebegin' : 'afterend'/);
 const history=file('../web/modules/purchase-history/ui/PurchaseHistory.tsx');
 assert.match(history,/<Pager\s+alwaysShow/);
 assert.ok(history.indexOf('<Pager')<history.indexOf('<table>'));
 assert.match(bootstrap,/const assetRevision = '20261110-parcial-cheques-v9'/);
 assert.match(html,/bootstrap\.js\?v=20261110-parcial-cheques-v9/);
});

test('sincronizador em lote não publica pedido provisório enquanto transação individual está em andamento',()=>{
 assert.match(sync,/if\(window\.__ERP_PURCHASE_IN_PROGRESS__===true\)/);
 assert.match(sync,/if\(window\.__ERP_PURCHASE_PENDING_KEYS__\?\.has\(String\(k\)\)\)return/);
 assert.match(sync,/if\(window\.__ERP_PURCHASE_PENDING_KEYS__\?\.has\(tid\)\)return/);
 assert.ok(controller.indexOf('bridge.hold(number);')<controller.indexOf('result = await createPurchase('));
 assert.match(controller,/bridge\.release\(number\);/);
 assert.match(form,/_purchaseOperationId: operationId,/);
});
