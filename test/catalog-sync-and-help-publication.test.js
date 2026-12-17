import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read=path=>readFileSync(new URL('../public/'+path,import.meta.url),'utf8');
test('Agenda admite tanto cliente quanto fornecedor e consulta nomes atuais na abertura',()=>{
  const agenda=read('modules/phase1/phase1-agenda.js');
  assert.match(agenda,/ERPEnhanceSearchableSelect/);
  assert.match(agenda,/TIPO DE CADASTRO/);
  assert.doesNotMatch(agenda,/wrap\.style\.display='none'/);
  assert.match(agenda,/erp:catalog-updated/);
  assert.match(agenda,/ENTREGA DE MATERIAL/);
  assert.match(agenda,/<select id="agd-novo-servico">/);
});
test('Fornecedores gravam pelo servidor e publicam atualizações entre módulos',()=>{
  const app=read('legacy/app-core.js');
  const sync=read('legacy/firebase-sync.js');
  const purchase=readFileSync(new URL('../web/erp/purchase-order.tsx',import.meta.url),'utf8');
  assert.match(app,/erp:catalog-updated/);
  assert.match(app,/\/api\/master-data\/suppliers/);
  assert.doesNotMatch(sync,/_patchIncremental\(dados, 'fornecedores'/);
  assert.doesNotMatch(sync,/dados\['fornDeleted\/'/);
  assert.match(purchase,/document\.addEventListener\('erp:catalog-updated', \(\) => controller\.refresh\(\)\);/);
});
test('Compra de sucata indica duplicados por nome normalizado, sem alterar itens',()=>{
  const src=readFileSync(new URL('../web/modules/purchase-order/domain/order-form.ts',import.meta.url),'utf8');
  const ui=readFileSync(new URL('../web/modules/purchase-order/ui/PurchaseOrderForm.tsx',import.meta.url),'utf8');
  assert.match(src,/normalize\('NFD'\)/);
  assert.match(src,/export function duplicateMaterials\(items: OrderItem\[\]\)/);
  assert.match(ui,/const warning = duplicateWarning\(state\.items\);/);
  assert.match(src,/Confira se a repetição é intencional/);
});
test('Artigo de ajuda tem publicação explícita e feedback distinto do rascunho',()=>{
  const src=readFileSync(new URL('../web/modules/engineering/ui/HelpEditor.tsx',import.meta.url),'utf8');
  assert.match(src,/eng-help-publish/);
  assert.match(src,/onClick=\{\(\) => void save\('published'\)\}/);
  assert.match(src,/Artigo publicado!/);
  assert.match(src,/Rascunho salvo/);
});
