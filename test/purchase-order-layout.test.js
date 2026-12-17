import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const js=fs.readFileSync(new URL('../public/modules/purchase-order/purchase-order.js',import.meta.url),'utf8');
const css=fs.readFileSync(new URL('../public/modules/purchase-order/purchase-order.css',import.meta.url),'utf8');
const bootstrap=fs.readFileSync(new URL('../public/app/bootstrap.js',import.meta.url),'utf8');
const print=fs.readFileSync(new URL('../web/modules/purchase-order/domain/order-print.ts',import.meta.url),'utf8');
const island=fs.readFileSync(new URL('../web/erp/purchase-order.tsx',import.meta.url),'utf8');
const ui=fs.readFileSync(new URL('../web/modules/purchase-order/ui/PurchaseOrderForm.tsx',import.meta.url),'utf8');
const controller=fs.readFileSync(new URL('../web/modules/purchase-order/application/order-controller.ts',import.meta.url),'utf8');
const domain=fs.readFileSync(new URL('../web/modules/purchase-order/domain/order-form.ts',import.meta.url),'utf8');

test('bootstrap carrega o módulo de pedido de compra por último',()=>{
  assert.match(bootstrap,/purchase-order\/purchase-order\.css/);
  assert.match(bootstrap,/purchase-order\/purchase-order\.js/);
  assert.ok(bootstrap.indexOf('phase3-homologation.js') < bootstrap.indexOf('purchase-order.js'));
});

test('layout possui campos pedidos pelo cliente e remove identificação da interface nova',()=>{
  for(const label of ['Fornecedor','Itens do pedido de compra','Detalhes','Quantidade','Preço unitário','Preço total','Desconto R$','Frete R$','Número do pedido','Ordem de compra','Data da compra']){
    assert.ok(ui.includes(label),`faltando ${label}`);
  }
  assert.doesNotMatch(ui,/>Identificação</);
});
test('salvamento confirma no servidor e depois sincroniza preços, materiais e listas',()=>{
  assert.ok(controller.indexOf('result = await createPurchase(')<controller.indexOf('bridge.applyCreated(number, result'));
  assert.ok(controller.indexOf('bridge.applyCreated(number, result')<controller.indexOf('bridge.syncPrices(prepared.supplierCode'));
  assert.match(controller,/bridge\.registerMaterials\(saved\)/);
  assert.match(js,/function syncPrices\(code,items,purchaseDate\)/);
  assert.match(js,/function applyCreatedPurchase\([\s\S]*saveDB\(\)/);
  assert.match(domain,/pedidoCompra: \{\s*versao: 1,/);
});
test('impressão usa modelo de pedido de compra com fornecedor itens e totais',()=>{
  assert.match(print,/Pedido de compra Nº/);
  assert.match(print,/Itens do pedido de compra/);
  assert.match(print,/Descrição do material/);
  assert.match(print,/Número do pedido/);
  assert.match(print,/Ordem de compra/);
  assert.match(print,/Total do pedido/);
  assert.match(island,/phase4PurchasePrint: printPurchase,\s*phase1PurchasePrint: printPurchase/);
  assert.match(js,/global\.imprimirCanhoto=function/);
  assert.match(js,/global\.erpPurchaseOrderBridge=/);
});

test('itens vindos da pesagem continuam vinculados e quantidade fica protegida',()=>{
  assert.match(domain,/source: true,/);
  assert.match(ui,/Quantidade originada da pesagem/);
  assert.match(ui,/readOnly=\{fromWeighing\}/);
  assert.match(domain,/sourceTicketKeys: \[key\]/);
});
test('estilo preserva tema do ERP em vez de copiar tema escuro do Bling',()=>{
  assert.match(css,/var\(--primary/);
  assert.doesNotMatch(css,/background:\s*#1[0-2]1[0-2]1[0-2]/i);
});

test('descrição detalhada usa ícone e modal em vez de input aberto na grade',()=>{
  assert.match(ui,/phase4-po-detail-button/);
  assert.match(ui,/controller\.openDescription\(index\)/);
  assert.match(ui,/controller\.saveDescription\(index, ref\.current\?\.value \?\? ''\)/);
  assert.match(ui,/Descrição detalhada preenchida/);
  assert.match(ui,/id="phase4-po-description-overlay" className="phase4-po-description-overlay"/);
  assert.match(css,/\.phase4-po-detail-button\.active/);
  assert.match(css,/\.phase4-po-description-overlay/);
});
test('pesagens pendentes viram fila unitária de pesagens a fechar',()=>{
  const pending=fs.readFileSync(new URL('../web/modules/purchase-order/ui/PendingWeighings.tsx',import.meta.url),'utf8');
  assert.match(pending,/Pesagens a fechar/);
  assert.match(island,/csRenderPesagens: renderPending/);
  assert.match(island,/phase4OpenTicketForPurchase: \(key: unknown\) => \{[\s\S]*controller\.openSource\(/);
  assert.match(controller,/Esta pesagem já virou o pedido/);
});
test('salvar pedido limpa lançamento e termina no histórico sem permitir duplicar a origem',()=>{
  assert.match(controller,/closeForm\('saved'\);/);
  assert.match(controller,/bridge\.showTab\('historico'\);/);
  assert.match(controller,/validateSourceTickets\(snapshot, state\);/);
  assert.match(domain,/export function existingPurchaseForSources\(/);
  assert.match(domain,/Esta pesagem já foi fechada no pedido/);
  assert.match(ui,/Pedido concluído\. Selecione uma nova pesagem em <b>Pesagens a fechar<\/b> ou use <b>\+ Nova Entrada<\/b>\./);
});
test('pedido impresso segue estrutura operacional inspirada no documento de referência',()=>{
  for(const label of ['Data prevista','Descrição do material','Parcelas','Data Vencimento','Observações']){
    assert.ok(print.includes(label),`faltando na impressão: ${label}`);
  }
});

test('troca de fornecedor não remove o campo no evento de blur nem mistura datasets financeiros',()=>{
  assert.match(ui,/input\.addEventListener\('change', handler\)/);
  assert.match(ui,/onCommit=\{\(text\) => \{\s*controller\.supplierChanged\(text\);/);
  assert.doesNotMatch(ui,/onBlur=\{[^}]*supplierChanged/);
  assert.match(controller,/stateForSupplier\(\s*snapshot,\s*\{ \.\.\.old, sourceTicketKeys: \[\] \},\s*supplier,/);
  assert.match(domain,/const fin = financialData\(data, code, sources, reservedNumber\);/);
});
test('valor total do item aparece em campo somente leitura recalculado por quantidade e preço',()=>{
  assert.match(ui,/className="phase4-po-row-total"/);
  assert.match(ui,/type="text"\s+readOnly/);
  assert.match(ui,/value=\{'R\$ ' \+ money\(Number\(item\.quantidade \|\| 0\) \* Number\(item\.preco \|\| 0\)\)\}/);
  assert.match(css,/\.phase4-po-row-total/);
});
