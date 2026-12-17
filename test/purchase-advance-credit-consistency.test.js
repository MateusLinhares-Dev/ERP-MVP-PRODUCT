import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {paymentRequest} from '../web/modules/payables/domain/payment.ts';
import {emptyOrder,financialData,validatePurchaseCredits} from '../web/modules/purchase-order/domain/order-form.ts';

const purchase=readFileSync(new URL('../public/modules/purchase-order/purchase-order.js',import.meta.url),'utf8');
const core=readFileSync(new URL('../public/legacy/app-core.js',import.meta.url),'utf8');
const bootstrap=readFileSync(new URL('../public/app/bootstrap.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../public/index.template.html',import.meta.url),'utf8');
function financialContext(advances,credit,tickets){
  const data={tickets,payables:[],advances:{F089:advances},cheques:{},supplierBalances:{F089:credit},suppliers:[],materials:[],prices:{}};
  return {
    financialData:(_,code,sources=[],reserved='')=>financialData(data,code,sources,reserved),
    validatePurchaseCredits:(state)=>validatePurchaseCredits(data,{...emptyOrder(),...state},'')
  };
}
const paid={T089:{ticket:'T089',fornecedorCod:'F089',status:'Pago',totalGeral:8703.50,adiantamento:10003.52,reciboFinanceiro:{adiantamentos:[{cod:'ADT089',valorAplicado:8703.50,valorPendente:1300.02}]}}};

test('adiantamento associado a T089 quitado não volta a ser abatido em T115',()=>{
  const ctx=financialContext([{cod:'ADT089',valor:10003.52,status:'Pendente',ticket:'T089',forma:'PIX'}],{valor:1300.02,ticket:'T089'},paid);
  const result=ctx.financialData(null,'F089');
  assert.equal(result.adts.length,1);
  assert.equal(result.adts[0].valor,1300.02);
  assert.equal(result.balance,0);
  assert.equal(Number((1433.80-result.adts[0].valor).toFixed(2)),133.78);
});

test('sincronização antiga sem vínculo também não reaplica o adiantamento original registrado no recibo',()=>{
  const ctx=financialContext([{cod:'ADT089',valor:10003.52,status:'Pendente',ticket:'',forma:'PIX'}],{valor:1300.02,ticket:'T089'},paid);
  assert.equal(ctx.financialData(null,'F089').adts.length,1);
});

test('resíduo autenticado não pode ser somado novamente ao crédito antigo do mesmo ticket',()=>{
  const ctx=financialContext([{cod:'ADT089',valor:1300.02,valorOriginal:10003.52,valorCompensado:8703.50,status:'Pendente',ticket:'',ticketOrigem:'T089',forma:'PIX'}],{valor:1300.02,ticket:'T089'},paid);
  const result=ctx.financialData(null,'F089');
  assert.equal(result.adts.length,1);
  assert.equal(result.adts[0].valor,1300.02);
  assert.equal(result.balance,0);
});

test('adiantamento geral legítimo continua disponível e cancelado não é listado',()=>{
  const ctx=financialContext([{cod:'ADTNEW',valor:500,status:'Pendente',ticket:'',forma:'PIX'},{cod:'ADTCANCEL',valor:300,status:'Cancelado',ticket:'',forma:'PIX'}],null,paid);
  assert.equal(ctx.financialData(null,'F089').adts.length,1);
  assert.equal(ctx.financialData(null,'F089').adts[0].cod,'ADTNEW');
});

test('adiantamento vinculado à pesagem em aberto só é usado nela',()=>{
  const tickets={...paid,TNEW:{status:'Aguard. Preço',_balFinalizado:true,fornecedorCod:'F089'}};
  const ctx=financialContext([{cod:'ADTN',valor:400,status:'Pendente',ticket:'TNEW',forma:'PIX'}],null,tickets);
  assert.equal(ctx.financialData(null,'F089').adts.length,0);
  assert.equal(ctx.financialData(null,'F089',['TNEW']).adts[0].valor,400);
});

test('salvamento bloqueia crédito desatualizado sem modificar o ticket',()=>{
  const ctx=financialContext([{cod:'ADT089',valor:10003.52,status:'Pendente',ticket:'T089',forma:'PIX'}],{valor:1300.02,ticket:'T089'},paid);
  assert.throws(()=>ctx.validatePurchaseCredits({editKey:'',supplierCode:'F089',sourceTicketKeys:[],adts:[{cod:'ADT089',valor:10003.52}],selectedAdts:[true],cheques:[],previousCredit:1300.02,useCredit:false}),/já foi utilizado/);
});

test('usuário não vê consulta técnica do Firebase no histórico',()=>{
  for(const source of [purchase,readFileSync(new URL('../web/modules/purchase-order/ui/PurchaseOrderForm.tsx',import.meta.url),'utf8')])
    assert.doesNotMatch(source,/Localizar pedido no Firebase|phase4-ticket-lookup/);
});

test('baixa envia a data escolhida sem referência a date inexistente',()=>{
  const plan=paymentRequest({total:'50',advance:'0',date:'2026-11-07',bank:'BC-1',notes:''},{id:'CP1',amount:50,status:'Pendente',payments:0},'pay',{fornCod:'F1',advanceLimit:0,operationId:'op'});
  assert.equal(plan.payload.date,'2026-11-07');
  const source=readFileSync(new URL('../web/modules/payables/domain/payment.ts',import.meta.url),'utf8');
  assert.match(source,/date: form\.date/);
});

test('front publicado carrega os assets com revisão para não usar o JavaScript antigo',()=>{
  assert.match(bootstrap,/script\.src = src \+ '\?v=' \+ assetRevision/);
  assert.match(html,/app\/bootstrap\.js\?v=20261110-parcial-cheques-v9/);
});
