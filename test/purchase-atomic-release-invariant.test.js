import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {emptyOrder,financialData,validatePurchaseCredits} from '../web/modules/purchase-order/domain/order-form.ts';
import {fillNewOrder,purchaseHarness,renderOrder,supplier} from './support/purchase-order-harness.mjs';

const purchase=readFileSync(new URL('../public/modules/purchase-order/purchase-order.js',import.meta.url),'utf8');
const sync=readFileSync(new URL('../public/legacy/firebase-sync.js',import.meta.url),'utf8');
const controller=readFileSync(new URL('../web/modules/purchase-order/application/order-controller.ts',import.meta.url),'utf8');
const api=readFileSync(new URL('../web/modules/purchase-order/application/purchase-api.ts',import.meta.url),'utf8');
function setup(advances,balance,purchases){
  const data={tickets:purchases,payables:[],advances:{F1:advances},cheques:{},supplierBalances:balance?{F1:balance}:{},suppliers:[],materials:[],prices:{}};
  return {
    financialData:(_,code)=>financialData(data,code,[],''),
    validatePurchaseCredits:(state)=>validatePurchaseCredits(data,{...emptyOrder(),...state},'')
  };
}

test('regressão: compras são confirmadas pela API financeira atômica, não por escrita individual ou saveDB',async()=>{
  assert.match(api,/'\/api\/finance\/purchase-order-create'/);
  const start=controller.indexOf('async function saveCreate(');
  const flow=controller.slice(start,controller.indexOf('async function save(',start));
  assert.ok(start>0);
  assert.match(flow,/result = await createPurchase\(/);
  assert.doesNotMatch(flow,/confirmCloud\(/);
  assert.doesNotMatch(flow,/saveContasPagar|saveDB/);
  const h=purchaseHarness({snapshot:{activeSuppliers:[supplier]},reserved:'T777',replies:[{status:503,body:{}},{status:200,body:body=>({ticket:{...body.ticket},advances:[],cheques:[],payables:[]})}]});
  fillNewOrder(h.controller);
  assert.equal(await h.controller.save(),true);
  assert.equal(h.reserveCount(),1);
  assert.deepEqual(h.requests.map(([,body])=>body.ticketNo),['T777','T777']);
  assert.equal(h.called('confirmCloud').length,0);
  assert.equal(h.called('applyCreated').length,1);
});
test('regressão: checkboxes financeiros não começam marcados',()=>{
  const h=purchaseHarness({snapshot:{activeSuppliers:[supplier],advances:{F001:[{cod:'A1',valor:100,status:'Pendente',forma:'PIX'}]},
    supplierBalances:{F001:{valor:50,ticket:'T1'}},tickets:{T1:{ticket:'T1',fornecedorCod:'F001',status:'Pago',totalGeral:300,adiantamento:350,reciboFinanceiro:{adiantamentos:[{cod:'X',valorAplicado:300,valorPendente:50}]}}}}});
  fillNewOrder(h.controller);
  const html=renderOrder(h.controller);
  assert.match(html,/id="csadt-0"/);
  assert.doesNotMatch(html,/<input type="checkbox"[^>]*checked=""/);
});
test('regressão: crédito antigo incerto não esconde novos adiantamentos não vinculados',()=>{
  const ctx=setup([{cod:'ADT12',valor:12,status:'Pendente',forma:'PIX'},{cod:'ADT124',valor:124,status:'Pendente',forma:'PIX'}],
    {valor:200,ticket:'T284'},{T284:{ticket:'T284',fornecedorCod:'F1',status:'Pago',totalGeral:300,adiantamento:500}});
  const result=ctx.financialData(null,'F1');
  assert.equal(result.balance,0);
  assert.deepEqual(Array.from(result.adts,a=>a.cod),['ADT12','ADT124']);
  assert.ok(result.issues.length);
  assert.doesNotThrow(()=>ctx.validatePurchaseCredits({supplierCode:'F1',sourceTicketKeys:[],adts:result.adts,selectedAdts:[true,false],cheques:[],previousCredit:0}));
});

test('regressão: sobra de T284 só é mostrada com origem única comprovada',()=>{
  const ctx=setup([{cod:'ADT500',valor:500,status:'Quitado',ticket:'T284',forma:'PIX'},
    {cod:'ADT12',valor:12,status:'Pendente',forma:'PIX'}],
    {valor:200,ticket:'T284'},{T284:{ticket:'T284',fornecedorCod:'F1',status:'Pago',totalGeral:300,adiantamento:500}});
  const result=ctx.financialData(null,'F1');
  assert.equal(result.balance,200);
  assert.equal(result.creditSource,'T284');
  assert.deepEqual(Array.from(result.adts,a=>a.cod),['ADT12']);
  assert.deepEqual(Array.from(result.issues),[]);
});

test('regressão: ACK do backend protege contra leitura antiga do Histórico',()=>{
  assert.match(purchase,/function applyCreatedPurchase\([\s\S]*purchaseRememberServerAck\(key,result\.ticket\);/);
  assert.match(sync,/function _fbPreservarComprasConfirmadas\(/);
  assert.match(sync,/_fbPreservarComprasConfirmadas\(d\.tickets,_tkLocal\)/);
});
