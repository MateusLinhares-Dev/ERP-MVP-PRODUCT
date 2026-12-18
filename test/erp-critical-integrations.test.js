import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const agendaScreen = read('web/modules/agenda/ui/Agenda.tsx');
const agendaDomain = read('web/modules/agenda/domain/agenda.ts');
const supplierSrc = read('public/legacy/supplier-compat.js');
const bankSrc = read('public/modules/phase3/phase3-homologation.js');
const matrixSrc = read('public/modules/final-ops/final-ops.js');
const apiSrc = read('server/modules/training/application/training-matrix.ts');
const endpointSrc = read('api/training/matrix.ts');

test('Agenda: mostra clientes recém-salvos no Firebase sem F5 e mantém a seleção',async()=>{
  const {partyNames}=await import('../web/modules/agenda/domain/agenda.ts');
  const local=[{nome:'Cliente cadastrado localmente',status:'Ativo'}];
  const remote=Object.values({'cli-1':{nome:'DANIELA EXEMPLO',status:'Ativo'},'cli-2':{nome:'DANIELA INATIVA',status:'Inativo'},'cli-3':{nome:'daniela exemplo',status:'Ativo'}});
  const names=partyNames([local,remote]);
  assert.deepEqual(names,['Cliente cadastrado localmente','DANIELA EXEMPLO']);
  assert.match(agendaScreen,/partyNames\(\[customers, remote\.Cliente\]\)/);
  assert.match(agendaScreen,/if \(value !== shownValue\) \{\s*setShownValue\(value\);\s*setQuery\(value\);/);
});

test('Agenda: busca fornecedores ativos remotamente e não mantém seleção de cliente',async()=>{
  const {partyNames}=await import('../web/modules/agenda/domain/agenda.ts');
  assert.deepEqual(partyNames([[],[{nome:'FORNECEDOR NOVO',status:'Ativo'},{nome:'APAGADO',status:'Excluído'}]]),['FORNECEDOR NOVO']);
  assert.match(agendaScreen,/kind: e\.target\.value === 'Cliente' \? 'Cliente' : 'Fornecedor',\s*name: '',/);
  assert.match(agendaScreen,/useEffect\(\(\) => \{\s*loadRemote\(form\.kind\);\s*\}, \[form\.kind, loadRemote\]\);/);
});

test('PIX: mensagem contém titular específico da conta, país e tipo',()=>{
  assert.match(supplierSrc,/Titular da conta:/);
  assert.match(supplierSrc,/CPF\/CNPJ do titular:/);
  assert.match(supplierSrc,/Tipo de conta:/);
  assert.match(supplierSrc,/WhatsApp/);
  assert.match(supplierSrc,/api\.list\('fornecedor',String\(f\.cod\|\|''\)\)/,'a janela de PIX usa a mesma lista do cadastro de contas');
});

test('Bancos: só confirma o salvamento depois da nuvem e impede contas repetidas',()=>{
  const atSave=bankSrc.indexOf('global.phase3BankSave=async');
  const atConfirm=bankSrc.indexOf("await store.save('partyBanks'",atSave);
  const atCache=bankSrc.indexOf('partyBanks[bankKey(kind,key)]=rows;',atSave);
  assert.ok(atConfirm>atSave&&atCache>atConfirm);
  assert.match(bankSrc,/Informe o nome do titular/);
  assert.match(bankSrc,/Uma conta foi repetida/);
  assert.match(bankSrc,/Nenhuma mudança foi confirmada/);
  assert.match(bankSrc,/hasCanonicalBankList/);
});

test('Matriz: cursos inativos são filtrados, preservados no histórico e podem ser reativados',()=>{
  assert.match(matrixSrc,/trainingCourseFilter='ativos'/);
  assert.match(matrixSrc,/data-course-filter="inativos"/);
  assert.match(matrixSrc,/Inativos \(\$\{inactive.length\}\)/);
  assert.match(matrixSrc,/Reativar/);
  assert.match(apiSrc,/case 'activate':/);
  assert.match(apiSrc,/\['courses\/' \+ key \+ '\/active'\]: true/);
  assert.match(endpointSrc,/POST: \{/);assert.doesNotMatch(endpointSrc,/sameOrigin: 'optional'/);
  assert.match(apiSrc,/if \(!isTrainingManager\(identity\)\) throw err\('Somente Elaine pode alterar a matriz\.', 403\)/);
});

test('Clientes: abertura de contas reutiliza editor multibanco completo',()=>{
 const src=read('web/erp/customers.tsx');
 assert.match(src,/phase3OpenPartyBanks\?\.\('cliente'/);
});

test('Agenda: fornecedor excluído (BM SUCATAS, THIAGO HANSEN) não aparece de novo pela leitura direta do Firebase',async()=>{
  const {partyNames,withoutDeleted}=await import('../web/modules/agenda/domain/agenda.ts');
  const remote=Object.values({a:{id:'a',cod:'F617',nome:'BM SUCATA'},b:{id:'b',cod:'F510',nome:'BM SUCATAS'},c:{id:'c',cod:'F042',nome:'THIAGO HANSEN'},d:{id:'d',cod:'F202',nome:'THIAGO LEANDRO HANSEN OLIVEIRA'}});
  assert.deepEqual(partyNames([[],withoutDeleted(remote,new Set(['F510','F042']))]),['BM SUCATA','THIAGO LEANDRO HANSEN OLIVEIRA']);
  assert.deepEqual(withoutDeleted(remote,['b']).map(r=>r.cod),['F617','F042','F202']);
  assert.match(agendaScreen,/kind === 'Fornecedor' \? withoutDeleted\(rows, latest\.current\.deleted\) : rows/);
});

test('Agenda: lembrete usa o WhatsApp do cadastro (campo wpp), guarda o número digitado e começa em Fornecedor',async()=>{
  const {appointments,phoneFor}=await import('../web/modules/agenda/domain/agenda.ts');
  assert.match(agendaDomain,/digits\(row\.wpp \|\| row\.whatsapp \|\| row\.tel \|\| row\.telefone \|\| row\.celular\)/);
  assert.equal(phoneFor('LUCAS','Cliente',[],[{nome:'Lucas',wpp:'(47) 98888-7777',tel:'47 3333-0000'}],[]),'47988887777');
  const saved=appointments([{id:'1',nome:'SEM CADASTRO',whats:'47911112222',_upd:1},{id:'2',nome:'SEM CADASTRO',whats:'47933334444',_upd:2},{id:'3',nome:'SEM CADASTRO',whats:'123',_upd:3}]);
  assert.equal(phoneFor('sem cadastro','Fornecedor',[],[],saved),'47933334444');
  assert.match(agendaScreen,/port\.rememberPhone\(item\.id, typed\);/);
  assert.match(agendaScreen,/typed\.length < 10/);
  assert.match(agendaScreen,/kind: 'Fornecedor' as Kind,/);
  const ficha=read('web/erp/customer-statement.tsx');
  assert.match(ficha,/entry\.wpp \|\| entry\.whatsapp \|\| entry\.tel/);
});
