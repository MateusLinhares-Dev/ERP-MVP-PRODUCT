import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import * as ReactModule from 'react';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {costParts,driverOptions,filterTrips,settlementOf,settlementStatus} from '../web/modules/trips/domain/trips.ts';
import {TripList} from '../web/modules/trips/ui/TripList.tsx';
import {TripRecord} from '../web/modules/trips/ui/TripRecord.tsx';

const code=fs.readFileSync(new URL('../public/modules/phase2/phase2-feedback.js',import.meta.url),'utf8');
const css=fs.readFileSync(new URL('../public/modules/phase2/phase2-feedback.css',import.meta.url),'utf8');
const template=fs.readFileSync(new URL('../public/index.template.html',import.meta.url),'utf8');
const island=fs.readFileSync(new URL('../web/erp/trips.tsx',import.meta.url),'utf8');
globalThis.React??=ReactModule;
const port={open(){},back(){},newTrip(){},edit(){},remove(){},settle(){},undoSettle(){},print(){}};
const list=(trips,selected='')=>renderToStaticMarkup(createElement(TripList,{trips,employees:[],mealLimit:'',selected,port}));
const extract=(a,b)=>{const fragment=code.includes(a)?(a+code.split(a)[1]).split(b)[0]:undefined;assert.ok(fragment,`Trecho ausente: ${a}`);return fragment;};
const context=vm.createContext({});
const functions=extract('const phase2TripCostValue=v=>','function phase2TripData()');
vm.runInContext(functions+ '\nthis.helpers={parts:phase2TripCostParts,monthly:phase2TripMonthlyReport};',context);
const {parts,monthly}=context.helpers;

test('aba Por motorista e abertura de detalhe estão conectadas à área de viagens',()=>{
 const workspace=extract('function workspaceTrip(){','function workspacePoint(){');
 assert.match(workspace,/key:'drivers',label:'Por motorista'/);
 assert.match(workspace,/views\.drivers\.panel\.appendChild\(driverReport\)/);
 assert.match(workspace,/phase2TripCompactRates\(register\)/);
 const html=list([{id:'VG1',motorista:'ANA',data:'2026-12-02',volta:'2026-12-04',numDiarias:3,destino:'sp',dinheiroAlim:300,totalRefeicoes:240}]);
 assert.match(html,/Visualizar/);
 assert.match(html,/Viagens registradas/);
 assert.match(island,/edit: \(id\) => void legacy\(\)\.editViagem\?\.\(id\)/);
 assert.match(island,/remove: \(id\) => void legacy\(\)\.excluirViagem\?\.\(id\)/);
});

test('custo mensal por motorista não duplica adiantamento e separa despesas',()=>{
 const trips=[
  {motorista:'TESTE 3',data:'2026-10-21',totalDiarias:240,totalRefeicoes:90,combustivel:25,gastosExtras:15,dinheiroAlim:1000},
  {motorista:'TESTE 3',data:'2026-10-23',totalDiarias:0,refeicoesPorDia:[],cafeManha:10,almoco:20,combustivel:100,gastosExtras:50},
  {motorista:'TESTE 2',data:'2026-10-23',totalDiarias:999,totalRefeicoes:900},
  {motorista:'TESTE 3',data:'2026-09-11',totalDiarias:15}
 ];
 const out=monthly(trips,'TESTE 3','2026');
 assert.equal(out[9].quantidade,2);
 assert.equal(out[9].diarias,240);
 assert.equal(out[9].alimentacao,120);
 assert.equal(out[9].combustivel,125);
 assert.equal(out[9].extras,65);
 assert.equal(out[9].total,550);
 assert.equal(out[8].total,15);
 assert.equal(out[9].total+out[8].total,565);
 assert.equal(parts(trips[0]).total,370);
});

test('totais históricos ignoram valores inválidos e preservam diária total sem multiplicar novamente',()=>{
 assert.equal(parts({total:240,diaria:80,pernoite:40,numDiarias:2,combustivel:20}).total,260);
 assert.equal(parts({diaria:80,pernoite:40,numDiarias:2,combustivel:20}).total,260);
 assert.equal(parts({totalDiarias:0,totalRefeicoes:0,gastosExtras:NaN,combustivel:-1}).total,0);
 assert.equal(monthly([{data:'2026-13-04',motorista:'A',totalDiarias:5}], 'A','2026').reduce((s,r)=>s+r.total,0),0);
});

test('diária e pernoite não aparecem no cadastro, mas campos legados seguem no DOM para cálculos',()=>{
 const snippet=extract('function phase2TripCompactRates(register){','function phase2TripHistoryActions(){');
 assert.match(snippet,/phase2-trip-hidden-rates/);
 assert.match(snippet,/row\.hidden=true/);
 assert.match(snippet,/aria-hidden/);
 assert.match(css,/\.phase2-trip-hidden-rates\{display:none!important\}/);
 assert.match(css,/#vg-edit-diaria/);
 assert.match(css,/#vg-edit-pernoite/);
 assert.doesNotMatch(snippet,/summary\.textContent='Valores de diária/);
});

test('após uma viagem salva com sucesso, a interface volta ao histórico',()=>{
 const snippet=extract('const originalSaveTripPhase2=global.salvarViagem;','/* ---------- Fiscal independente completo ---------- */');
 assert.match(snippet,/previous=new Set/);
 assert.match(snippet,/!previous\.has\(String\(v\.id\)\)/);
 assert.match(snippet,/history\?\.click\(\)/);
 assert.match(snippet,/global\.erpTripListView\?\.showList\?\.\(\)/);
});


const trip={id:'VG9',motorista:'JOÃO <b>',data:'2026-10-21',volta:'2026-10-23',destino:'Curitiba',numDiarias:3,diaria:80,pernoite:40,totalRefeicoes:240,gastosExtras:120,combustivel:0,dinheiroAlim:300,obs:'<script>x</script>',refeicoesPorDia:[{data:'2026-10-21',cafeManha:20,almoco:40,cafeTarde:20,janta:40}]};

test('ficha da viagem em React mantém custo e acerto separados e escapa texto',()=>{
 const html=renderToStaticMarkup(createElement(TripRecord,{trip,mealLimit:'',port,onBack(){}}));
 assert.match(html,/Despesas registradas/);
 assert.match(html,/Acerto do motorista/);
 assert.match(html,/Alimentação e extras considerados no acerto<\/span><strong>R\$ 360,00/);
 assert.match(html,/Empresa reembolsa<\/span><strong>R\$ 60,00/);
 assert.match(html,/Informações detalhadas da viagem/);
 assert.match(html,/Refeições registradas por dia/);
 assert.match(html,/JOÃO &lt;b&gt;/);
 assert.match(html,/&lt;script&gt;x&lt;\/script&gt;/);
 assert.doesNotMatch(html,/<script>/);
 assert.match(html,/Imprimir ficha/);
 assert.match(html,/Editar viagem/);
});

test('lista em React: filtros, busca sem acento, ordem por data e botões só com identificador',()=>{
 const trips=[
  {id:'A',motorista:'JOÃO',data:'2026-11-02',destino:'São Paulo',dinheiroAlim:300,totalRefeicoes:200},
  {id:'B',motorista:'ANA',data:'2026-12-01',destino:'Curitiba',acertoDevolucao:-15},
  {motorista:'ANA',data:'2026-12-05',destino:'Joinville',dinheiroAlim:100,totalRefeicoes:100},
  null
 ];
 const all={driver:'',month:'',query:'',status:''};
 assert.deepEqual(filterTrips(trips,all).map(e=>e.ref),['index:2','id:B','id:A']);
 assert.deepEqual(filterTrips(trips,{...all,query:'sao paulo'}).map(e=>e.ref),['id:A']);
 assert.deepEqual(filterTrips(trips,{...all,driver:'ANA',month:'2026-12'}).map(e=>e.ref),['index:2','id:B']);
 assert.deepEqual(filterTrips(trips,{...all,status:'pending'}).map(e=>e.ref),['id:B','id:A']);
 const html=list(trips);
 assert.equal((html.match(/class="phase2-trip-list-row"/g)||[]).length,3);
 assert.match(html,/Registro 3/);
 assert.equal((html.match(/>Excluir</g)||[]).length,2);
 assert.match(html,/3 viagens encontradas · 2 acertos pendentes/);
 assert.match(list([]),/Nenhuma viagem encontrada/);
 assert.match(list(trips,'id:B'),/id="phase2-trip-record"/);
 assert.match(list(trips,'id:B'),/class="phase2-trip-archive-list" hidden=""/);
});

test('motoristas: "— Todos —", ativos por nome com matrícula e quem só aparece em viagens antigas',()=>{
 const options=driverOptions([{mat:'2',nome:'ZECA',status:'Ativo'},{mat:'1',nome:'ANA'},{mat:'3',nome:'OLD',status:'Desligado'}],[{motorista:'OLD'},{motorista:'ANA'}]);
 assert.deepEqual(options.map(o=>o.label),['ANA (1)','ZECA (2)','OLD (viagens antigas)']);
 assert.deepEqual(options.map(o=>o.value),['ANA','ZECA','OLD']);
 assert.match(list([{id:'A',motorista:'ANA',data:'2026-11-02'}]),/<option value=""( selected="")?>— Todos —<\/option>/);
 assert.doesNotMatch(fs.readFileSync(new URL('../web/modules/trips/ui/TripList.tsx',import.meta.url),'utf8'),/id="vg-fil-mot"/,'o phase3 reescreve as opções de #vg-fil-mot');
});

test('acerto: usa o valor gravado quando existe, senão adiantamento menos alimentação e extras',()=>{
 assert.equal(settlementOf({acertoDevolucao:'-15',dinheiroAlim:500}),-15);
 assert.equal(settlementOf({dinheiroAlim:300,totalRefeicoes:160,gastosExtras:155}),-15);
 assert.equal(settlementOf({dinheiroAlim:300,cafeManha:50,almoco:50}),200);
 assert.equal(settlementStatus({dinheiroAlim:300,totalRefeicoes:300}),'none');
 assert.equal(settlementStatus({acertoDevolucao:20}),'pending');
 assert.equal(settlementStatus({acertoDevolucao:20,acertoQuitado:true}),'settled');
 assert.equal(costParts(trip).total,720,"diárias 3 × (80 + 40) + 240 de refeições + 120 de extras");
});

test('tabela antiga e filtros soltos saíram do HTML; a lista é da ilha React',()=>{
 assert.match(template,/<div id="viagens-lista-app"><\/div>/);
 assert.doesNotMatch(template,/id="tb-viagens"|id="vg-fil-mot"|id="vg-fil-mes"/);
 assert.doesNotMatch(code,/renderTripHistoryCards|phase2TripOpenDetails|phase2TripHistoryActions|phase2-trip-legacy-table/);
});
