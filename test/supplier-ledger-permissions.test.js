import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { supplierLedgerPurchases } from '../server/modules/purchases/domain/supplier-ledger.ts';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const forms = readFileSync(new URL('../public/modules/master-data/master-data-forms.js', import.meta.url), 'utf8');
const agenda = readFileSync(new URL('../public/legacy/app-agenda.js', import.meta.url), 'utf8');
const homologation = readFileSync(new URL('../public/modules/phase3/phase3-homologation.js', import.meta.url), 'utf8');

const tickets = {
  T1: { ticket: 'T1', fornecedorCod: 'F619', fornecedor: 'CICLO', data: '2026-11-20', status: 'Pago', totalGeral: 74650.73, saldoPagar: 0, itens: [{ mat: 'COBRE', preco: 40 }], reciboFinanceiro: { adiantamentos: [{ cod: 'A1', valorAplicado: 100, bancoNome: 'x' }] } },
  T2: { ticket: 'T2', fornecedor: 'CICLO METAIS', data: '2026-11-21', status: 'Pendente', totalGeral: 10, saldoPagar: 10 },
  T3: { ticket: 'T3', fornecedorCod: 'F104', fornecedor: 'KUKA', status: 'Pago', totalGeral: 5 },
  P4: { ticket: 'P4', fornecedorCod: 'F619', status: 'Aguard. Preço', totalGeral: 1 },
  P5: { ticket: 'P5', fornecedorCod: 'F619', status: 'Pendente', totalGeral: 2, _consolidadoEm: 'T1' },
  V6: { ticket: 'V6', fornecedorCod: 'F619', tipo: 'venda', totalGeral: 3 },
};

test('ficha pelo servidor: só as compras do fornecedor (pelo código ou pelo nome antigo), sem pesagem, venda ou item', () => {
  const rows = supplierLedgerPurchases(tickets, { cod: 'F619', nome: 'CICLO', nomesAnteriores: ['CICLO METAIS'] }, 'F619');
  assert.deepEqual(rows.map((row) => row.ticket).sort(), ['T1', 'T2']);
  const t1 = rows.find((row) => row.ticket === 'T1');
  assert.deepEqual(t1.reciboFinanceiro, { adiantamentos: [{ cod: 'A1', valorAplicado: 100 }] });
  assert.doesNotMatch(JSON.stringify(rows), /itens|preco|bancoNome/);
});

test('ficha pelo servidor exige alguma permissão de fornecedor, compra ou financeiro', async () => {
  const { readSupplierLedger: read } = await import('../server/modules/purchases/application/supplier-ledger.ts');
  const db = { ref: (path) => ({ get: async () => ({ val: () => ({ 'erp/tickets': tickets, 'erp/fornecedores': { a: { cod: 'F619', nome: 'CICLO' } } })[path] ?? null }) }) };
  await assert.rejects(read({ erpAccess: true, canChat: true }, 'F619', { db }), { code: 'SUPPLIER_LEDGER_REQUIRED' });
  await assert.rejects(read({ erpAccess: true, canSuppliers: true }, '../x', { db }), { code: 'INVALID_SUPPLIER' });
  const result = await read({ erpAccess: true, canSuppliers: true }, 'F619', { db });
  assert.deepEqual(result.tickets.map((row) => row.ticket), ['T1']);
});

test('ficha na tela: sem permissão de compras usa o servidor e esconde editar compra, estorno e compensar', () => {
  assert.match(core, /fetch\('\/api\/finance\/supplier-ledger\?cod='\+encodeURIComponent\(cod\)/);
  assert.match(core, /_ffComprasDoForn\(cod,forn\)\.forEach\(function\(tk\)\{/);
  assert.match(core, /var tkPg=_ffCompraPorTicket\(cod,c\.ticket\);/);
  assert.match(core, /if\(_ffSaldoDevedorDe\(cod\)\)\{/);
  assert.match(core, /if\(\(e\.tipo==='compra'&&_ffPrecisaServidor\(\)\)\|\|\(e\.tipo==='pagamento_cp'&&!_ffPodePagar\(\)\)\)\{ editBtn=''; delKey=''; \}/);
  assert.match(core, /ffPlano&&ffPlano\.used>0\.005&&_ffPodePagar\(\)\?'':'none'/);
  assert.match(core, /Carregando as compras deste fornecedor…/);
});

test('cadastros: o botão de ir para Clientes ou Fornecedores some para quem não tem acesso', () => {
  assert.match(forms, /button\.hidden=Boolean\(targetKind\)&&!partyAccess\(targetKind\);/);
});

test('entrar no sistema não tenta ler calendário nem contas da dona sem permissão', () => {
  assert.match(homologation, /calendarClaims\.canCalendar!==true\)\)return false;/);
  assert.match(homologation, /ownerClaims\.canOwnerBills!==true\)return;/);
  assert.match(agenda, /if\(mesmoDia\)\{ try\{ el\.scrollTop=rolagem; \}catch\(e\)\{\} \}/);
});

test('funcionários, cheques e lista de compras: botão e escutas respeitam a permissão', () => {
  const html = readFileSync(new URL('../public/index.template.html', import.meta.url), 'utf8');
  assert.match(html, /id="func-btn-empresas" onclick="gerenciarEmpresasFuncionarios\(\)"/);
  assert.match(core, /btnEmpresas\.style\.display=_usuarioAtualEhAdmin\(\)\?'':'none';/);
  assert.match(core, /chqClaims\.canFinance!==true\) return;/);
  assert.match(core, /lcClaims\.canShoppingList!==true\) return;/);
});
