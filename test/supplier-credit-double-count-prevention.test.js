import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {emptyOrder,financialData,validatePurchaseCredits} from '../web/modules/purchase-order/domain/order-form.ts';

const purchase=readFileSync(new URL('../public/modules/purchase-order/purchase-order.js',import.meta.url),'utf8');
const controller=readFileSync(new URL('../web/modules/purchase-order/application/order-controller.ts',import.meta.url),'utf8');
const core=readFileSync(new URL('../public/legacy/app-core.js',import.meta.url),'utf8');
function financial(advances,balances,records){
  const data={tickets:records,payables:[],advances:{F001:advances},cheques:{},supplierBalances:balances,suppliers:[],materials:[],prices:{}};
  return {
    read:(code,reserved='')=>financialData(data,code,[],reserved),
    validate:(state,reserved='')=>validatePurchaseCredits(data,{...emptyOrder(),...state},reserved)
  };
}
const advance={cod:'ADT-1',ticket:'T089',status:'Pendente',valor:10003.52,forma:'PIX'};
const purchaseReceipt={T089:{ticket:'T089',fornecedorCod:'F001',status:'Pago',totalGeral:8703.50,adiantamento:10003.52,reciboFinanceiro:{adiantamentos:[{cod:'ADT-1',valorOriginal:10003.52,valorAplicado:8703.50,valorPendente:1300.02}]}}};

test('uma compensação comprovada oferece somente o saldo residual como adiantamento, sem somar o cache antigo',()=>{
  const c=financial([advance],{F001:{valor:1300.02,ticket:'T089'}},purchaseReceipt);
  const result=c.read('F001');
  assert.equal(result.adts.length,1);
  assert.equal(result.adts[0].valor,1300.02);
  assert.equal(result.balance,0);
  assert.equal(result.issues.length,0);
});

test('ticket excluído e cache residual incoerente não geram crédito automático',()=>{
  const c=financial([advance],{F001:{valor:8636.72,ticket:'T130'}},{});
  const result=c.read('F001');
  assert.equal(result.adts.length,0);
  assert.equal(result.balance,0);
  assert.ok(result.issues.length>0);
  assert.match(result.issues.join(' '),/T089.*não está no histórico/);
  assert.doesNotThrow(()=>c.validate({supplierCode:'F001',sourceTicketKeys:[],adts:[],cheques:[],previousCredit:0}));
  assert.throws(()=>c.validate({supplierCode:'F001',sourceTicketKeys:[],adts:[],cheques:[],previousCredit:50,useCredit:true}),/não está no histórico/);
});

test('adiantamento vinculado ao número da própria compra em criação é oferecido',()=>{
  const c=financial([{cod:'ADT-9',ticket:'T300',status:'Pendente',valor:500,forma:'PIX'}],{},{});
  const result=c.read('F001','T300');
  assert.equal(result.adts.length,1);
  assert.equal(result.issues.length,0);
});

test('saldo legado gerado pelo excedente de um ticket não ressuscita depois que o adiantamento foi quitado',()=>{
  const closed=Object.assign({},advance,{status:'Quitado'});
  const history={T130:{ticket:'T130',fornecedorCod:'F001',status:'Pago',adiantamento:10003.52,totalGeral:1366.80}};
  const c=financial([closed],{F001:{valor:8636.72,ticket:'T130'}},history);
  const result=c.read('F001');
  assert.equal(result.balance,0);
  assert.equal(result.adts.length,0);
  assert.ok(result.issues.length>0);
});

test('sem ticket no histórico não se presume o residual de 1300,02',()=>{
  const c=financial([advance],{},{});
  const result=c.read('F001');
  assert.equal(result.balance,0);
  assert.equal(result.adts.length,0);
  assert.ok(result.issues.length>0);
});

test('uso posterior do residual impede a reoferta após a compensação',()=>{
  const c=financial([advance],{F001:{valor:8636.72,ticket:'T130'}},{...purchaseReceipt,T130:{ticket:'T130',fornecedorCod:'F001',creditoFornecedorOrigem:'ADT-1',creditoFornecedorAplicado:1300.02}});
  const result=c.read('F001');
  assert.equal(result.adts.length,0);
  assert.equal(result.balance,0);
});

test('fechamento não cria nova conta de crédito quando o adiantamento excede a compra',()=>{
  const section=purchase.slice(purchase.indexOf('function applyCreatedPurchase('),purchase.indexOf('function applyEditedPurchase('));
  const balances={};
  const ctx={TICKETS_DB:{},ADT_POR_FORN:{},CHEQUES_POR_FORN:{},SALDO_DEVEDOR_FORN:balances,CONTAS_PAGAR:[],localStorage:{setItem(){}},purchaseRememberServerAck(){},console};
  runInNewContext(section+'\nthis.apply=applyCreatedPurchase;',ctx);
  ctx.apply('T150',{ticket:{ticket:'T150',fornecedorCod:'F001',adiantamento:1366.80,saldoPagar:0},advances:[advance],cheques:[],saldo:null,payables:[]},'F001',[]);
  assert.equal(Object.keys(balances).length,0);
});

test('compra nova não passa pelo lançamento local antigo: os adiantamentos marcados seguem para o servidor',()=>{
  assert.doesNotMatch(purchase,/csConfirmarEntrada|__ERP_PURCHASE_APPROVED_ADVANCES__/);
  assert.match(controller,/const credits = selectedCredits\(prepared\)/);
  assert.match(controller,/\.\.\.credits,/);
  assert.match(core,/const _adtDisponivel=a=>_approved\?/);
  assert.match(core,/const vAdt=_adtDisponivel\(a\)/);
  assert.match(core,/const saldoAnterior=_approved\?0:/);
});
