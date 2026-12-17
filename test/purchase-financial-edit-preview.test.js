import test from 'node:test';
import assert from 'node:assert/strict';
import {balanceLabel,emptyOrder,orderTotals} from '../web/modules/purchase-order/domain/order-form.ts';
import {purchaseHarness,renderOrder} from './support/purchase-order-harness.mjs';

function calculate({editing,price}){
  const state={...emptyOrder(),
    items:[{...emptyOrder().items[0],mat:'ANTIMONIO',quantidade:3,preco:price}],
    editKey:editing?'T275':'',originalBalance:0,originalTotal:330,appliedAdvance:100,
    discount:0,freight:0,legacyExtra:0,adts:[],cheques:[],supplierName:'TESTE'
  };
  const result=orderTotals(state);
  const cls=new Set(result.balance<0&&!result.requiresReconciliation?['credit']:[]);
  return {result,label:balanceLabel(result),cls};
}

test('T275: reduzir total quitado de R$ 330 para R$ 300 indica conciliação, não crédito disponível',()=>{
  const result=calculate({editing:true,price:100});
  assert.equal(result.result.balance,-30);
  assert.match(result.label,/Pago a mais: R\$ 30,00/);
  assert.equal(result.cls.has('credit'),false);
});

test('compra nova com adiantamento superior pode manter o crédito legítimo',()=>{
  const result=calculate({editing:false,price:100});
  assert.match(result.label,/R\$ 300,00/);
  assert.equal(result.cls.has('credit'),false);
});

test('tela: o saldo da edição mostra "Pago a mais" sem a cor de crédito',async()=>{
  const T275={ticket:'T275',fornecedor:'TESTE',fornecedorCod:'F1',_purchaseOperationId:'op',status:'Pago',totalGeral:330,adiantamento:100,saldoPagar:0,
    itens:[{mat:'ANTIMONIO',pesoLiq:3,quantidade:3,preco:110}]};
  const h=purchaseHarness({snapshot:{activeSuppliers:[{cod:'F1',nome:'TESTE'}],tickets:{T275},payables:[{id:'CPPO_T275',ticket:'T275',status:'Pago',valor:230,valorPago:230,pagamentos:[{data:'2026-11-05',valor:230}]}]}});
  await h.controller.edit('T275');
  h.controller.setItem(0,'preco','100');
  const html=renderOrder(h.controller);
  assert.match(html,/<b id="phase4-po-balance" title="[^"]+">Pago a mais: R\$ 30,00<\/b>/);
});

