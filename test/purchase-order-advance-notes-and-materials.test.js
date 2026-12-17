import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {advanceUseNotes,emptyOrder} from '../web/modules/purchase-order/domain/order-form.ts';
import {purchaseHarness,renderOrder,supplier} from './support/purchase-order-harness.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const purchase=read('public/modules/purchase-order/purchase-order.js');
const controller=read('web/modules/purchase-order/application/order-controller.ts');
const form=read('web/modules/purchase-order/ui/PurchaseOrderForm.tsx');
function extract(start,end){
  const first=purchase.indexOf(start),last=purchase.indexOf(end,first);
  assert.ok(first>=0&&last>first,`trecho ausente: ${start}`);
  return purchase.slice(first,last);
}

test('fechamento: cada adiantamento marcado mostra quanto entra, de cima para baixo, como o servidor aplica (sobra antiga primeiro quando está antes na lista)',()=>{
  const state={...emptyOrder(),adts:[{valor:46130.98},{valor:4010},{valor:8645.15},{valor:100}],selectedAdts:[true,true,true,false]};
  assert.deepEqual(advanceUseNotes(state,32040.20),['Usa R$ 32.040,20 e sobram R$ 14.090,78.','Não entra: o pedido já fica pago com os de cima.','Não entra: o pedido já fica pago com os de cima.',''],'caso T1421: a sobra paga tudo e os PIX de 25/11 ficam livres');
  assert.deepEqual(advanceUseNotes(state,50000),['Usa o valor todo.','Usa R$ 3.869,02 e sobram R$ 140,98.','Não entra: o pedido já fica pago com os de cima.','']);
  assert.equal(advanceUseNotes({...state,useCredit:true,previousCredit:9000},10000)[0],'Usa R$ 1.000,00 e sobram R$ 45.130,98.','crédito antigo do fornecedor entra antes, como no servidor');
  assert.equal(advanceUseNotes({...state,useCredit:false,previousCredit:9000},10000)[0],'Usa R$ 10.000,00 e sobram R$ 36.130,98.');
  const h=purchaseHarness({snapshot:{activeSuppliers:[supplier],advances:{F001:[{cod:'A1',valor:46130.98,status:'Pendente',forma:'PIX',data:'2026-11-20'},{cod:'A2',valor:4010,status:'Pendente',forma:'PIX',data:'2026-11-25'}]}}});
  h.controller.openSupplier(supplier.nome);
  h.controller.setItem(0,'mat','COBRE');
  h.controller.setItem(0,'quantidade','10');
  h.controller.setItem(0,'preco','3204.02');
  h.controller.toggleAdvance(0,true);
  h.controller.toggleAdvance(1,true);
  const html=renderOrder(h.controller);
  assert.match(html,/<em class="phase4-po-adt-use" id="csadt-use-0">Usa R\$ 32\.040,20 e sobram R\$ 14\.090,78\.<\/em>/);
  assert.match(html,/<em class="phase4-po-adt-use unused" id="csadt-use-1">Não entra: o pedido já fica pago com os de cima\.<\/em>/);
  assert.match(html,/id="phase4-po-balance" title="">R\$ 0,00</);
});

test('compra lançada ou editada pela tela nova volta ao cadastro o material excluído que ela usa (caso CHAPA DURA da T781)',()=>{
  const code=extract('function registerPurchaseMaterials(ticket){','function companyLogoSrc(');
  const registrados=[];let salvou=0;
  const ctx={METAIS:['FERRO','GRANA GROSSA'],_estoqueMaterialExcluido:n=>['CHAPA DURA','MEDALHA'].includes(n),
    _nomeAtualDoMaterial:n=>n==='MEDALHA'?'GRANA GROSSA':'',_garantirMetalCadastrado:n=>registrados.push(n),saveEstoque:()=>{salvou++;}};
  runInNewContext(code+'\nthis.registerPurchaseMaterials=registerPurchaseMaterials;',ctx);
  ctx.registerPurchaseMaterials({itens:[{mat:'FERRO'},{mat:'CHAPA DURA'},{mat:'MEDALHA'},{mat:'COBRE NOVO'},{mat:''}]});
  assert.deepEqual(registrados,['CHAPA DURA','COBRE NOVO'],'nome renomeado continua no nome novo; material do cadastro não é regravado');
  assert.equal(salvou,1);
  ctx.registerPurchaseMaterials({itens:[{mat:'FERRO'}]});
  assert.equal(salvou,1,'nada a cadastrar não grava');
  assert.match(purchase,/registerMaterials:function\(ticket\)\{try\{registerPurchaseMaterials\(ticket\);\}catch\(e\)\{\}\}/);
  assert.match(controller,/closeForm\('saved'\);\s*bridge\.registerMaterials\(saved\);/);
  assert.match(controller,/bridge\.registerMaterials\(confirmed\);/);
});

test('a ordem de uso dos adiantamentos continua a da lista: nada reordena o fechamento nem a compensação depois do fechamento',()=>{
  for(const source of [purchase,controller,form,read('web/modules/purchase-order/domain/order-form.ts')]){
    assert.doesNotMatch(source,/advancesThisLoadFirst|loadFirstAdvances|purchaseAdvanceOrder|advanceOrder/);
  }
  assert.match(controller,/const outcome = bridge\.compensate \? await bridge\.compensate\(String\(cp\.id \|\| ''\), portion\) : null;/);
  assert.match(form,/Os marcados são usados de cima para baixo, até pagar o pedido\./);
});
