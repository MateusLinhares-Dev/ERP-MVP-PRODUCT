import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root=process.cwd();
const sync=fs.readFileSync(path.join(root,'public/legacy/firebase-sync.js'),'utf8');
const match=/const _ERP_NOS_SINCRONIZADOS\s*=\s*\[([\s\S]*?)\];/.exec(sync);
if(!match)throw new Error('Sincronizador sem lista explícita de nós');
const nodes=[...match[1].matchAll(/'([^']+)'/g)].map((item)=>item[1]);
const current=JSON.parse(fs.readFileSync(path.join(root,'docs/database.rules.baseline.json'),'utf8')); 

const groups={
  canInventory:`metais estoque estoqueDeleted bags bagsMov bagsMovDeleted`,
  canPurchasing:`tickets ticketsDeleted adtPorFornDeleted chequesPorFornDeleted saldoDevedor saldoDevedorDeleted adtItensDeleted chequeItensDeleted historico historicoDeleted`,
  canSuppliers:`precosForn fornecedores fornecedoresDeleted fornDeleted fornVeiculos fornDespesa fornDespesaDeleted`,
  canCustomers:`precosCli clientes clientesDeleted`,
  canFinance:`custosCasa contasPagar contasPagarDeleted financeAdvanceDeleted contasReceber contasReceberDeleted saldos cheques fcSaldoIni fcSaldoIniDeleted fcLanc adtCli chequesCli`,
  canSales:`vendas vendasDeleted`,
  canBanking:`bancos bancosDeleted lancBanco lancBancoDeleted`,
  canAdvances:`adiantamentos financeAdvanceDeleted`,
  canHR:`funcEdit funcEditDel ponto pontoDeleted pontoBatidas pontoBatidasDeleted vales valesDeleted advertencias advertenciasDeleted epi epiDeleted`,
  canPayroll:`folha`,
  canFleet:`veicPess manutPess tanque tanqueDeleted tanqueDeletedV2 viagemLimite viagem viagemDeleted combustivel combustivelDeleted frota frotaDeleted manutencao manutencaoDeleted`,
  canContracts:`contratos contratosDeleted`,
  canCoordination:`coordNotas coordNotasDeleted coordFuncObs almoxa almoxaDeleted almoxaMov almoxaMovDeleted reunioes reunioesDeleted afazeres afazeresDeleted agendaEntregas agendaEntregasDeleted epi epiDeleted advertencias advertenciasDeleted bags bagsMov bagsMovDeleted`,
  canBusinessDocs:`docsEmpresas docsEmpresasDeleted`,
  canFiscalRead:`fiscal fiscalApur`,
  canFinanceExtra:`despGrupo despGrupoDeleted`,
  canTasks:`afazeres afazeresDeleted`,
  canDeliveryAgenda:`agendaEntregas agendaEntregasDeleted`,
  canSafetyGear:`epi epiDeleted almoxa almoxaDeleted almoxaMov almoxaMovDeleted`,
  canExpenses:`despGrupo despGrupoDeleted`
};
const auth='auth != null && auth.token.erpAccess == true';
const mapped=new Map();
for(const [claim,list] of Object.entries(groups)){
  for(const node of list.split(/\s+/).filter(Boolean)){
    if(!mapped.has(node))mapped.set(node,new Set());
    mapped.get(node).add(claim==='canFinanceExtra'?'canFinance':claim);
  }
}
const explicit=new Set(Object.keys(current.rules.erp).filter((key)=>!key.startsWith('$')));
const metadata=new Set(['_ts','_user','_untomb']);
const directNodes={
  listaCompras:{read:'canShoppingList',write:'canShoppingList'},
  chequesControle:{read:'canFinance',write:false},
  chequesControle_del:{read:'canFinance',write:false},
  ticketsDeletedV2:{read:'canPurchasing',write:'canPurchasing'},
  advanceBackups:{read:'admin',write:'admin'}
};
const uncovered=nodes.filter(node=>!explicit.has(node)&&!metadata.has(node)&&!mapped.has(node));
if(uncovered.length)throw new Error(`Nós sem classificação: ${uncovered.join(', ')}`);
for(const node of mapped.keys()){
  if(!nodes.includes(node))throw new Error(`Mapeamento obsoleto: ${node}`);
}
const candidate=structuredClone(current);
const partyBankRule=candidate.rules.erp.partyBanks;
partyBankRule.$partyKey['.write']=`${auth} && auth.token.canPartyBanks == true && (($partyKey.beginsWith('fornecedor-') && auth.token.canSuppliers == true) || ($partyKey.beginsWith('cliente-') && auth.token.canCustomers == true))`;
partyBankRule.$partyKey.$index['.validate']="$index.matches(/^(0|[1-9][0-9]*)$/) && newData.hasChild('bank') && newData.child('bank').isString() && newData.child('bank').val().length > 0";
const partyBankFields={
  bank:"!newData.exists() || (newData.isString() && newData.val().length > 0 && newData.val().length <= 120)",
  country:"!newData.exists() || (newData.isString() && (newData.val() == 'BR' || newData.val() == 'OUTRO'))",
  accountType:"!newData.exists() || (newData.isString() && (newData.val() == '' || newData.val() == 'Corrente' || newData.val() == 'Poupança' || newData.val() == 'Pagamento' || newData.val() == 'Outro'))",
  agency:"!newData.exists() || (newData.isString() && newData.val().length <= 60)",
  account:"!newData.exists() || (newData.isString() && newData.val().length <= 80)",
  pix:"!newData.exists() || (newData.isString() && newData.val().length <= 180)",
  holderName:"!newData.exists() || (newData.isString() && newData.val().length <= 150)",
  holderDocument:"!newData.exists() || (newData.isString() && newData.val().length <= 60)"
};
for(const [field,rule] of Object.entries(partyBankFields))partyBankRule.$partyKey.$index[field]={'.validate':rule};
partyBankRule.$partyKey.$index.$other={'.validate':false};
candidate.rules.erpTraining={'.read':false,'.write':false};
for(const node of ['fornecedorRepasses','fornecedorRepassesCaixa','fornecedorRepasseOperations']){
  candidate.rules.erp[node]={'.read':false,'.write':false};
}
candidate.rules.erpSupplierRepasseLocks={'.read':false,'.write':false};
candidate.rules.erpBankLedgerLocks={'.read':false,'.write':false};
delete candidate.rules.erp.$node;
for(const node of nodes){
  if(explicit.has(node))continue;
  if(metadata.has(node)){
    candidate.rules.erp[node]={'.read':auth,'.write':node==='_untomb'?`${auth} && auth.token.admin == true`:auth};
    if(node==='_user')candidate.rules.erp[node]['.validate']="newData.isString() && newData.val() == auth.token.erpUser";
    if(node==='_ts')candidate.rules.erp[node]['.validate']="newData.isNumber() && newData.val() >= now - 600000 && newData.val() <= now + 600000";
    continue;
  }
  const claims=[...mapped.get(node)];
  const reading=claims.some(claim=>claim==='canFiscalRead')
    ? claims.map(claim=>claim==='canFiscalRead'?`auth.token.canFiscalRead == true`:`auth.token.${claim} == true`)
    : claims.map(claim=>`auth.token.${claim} == true`);
  const writing=claims.map(claim=>claim==='canFiscalRead'?`auth.token.canFiscalWrite == true`:`auth.token.${claim} == true`);
  candidate.rules.erp[node]={
    '.read':`${auth} && (${reading.join(' || ')})`,
    '.write':`${auth} && (${writing.join(' || ')})`
  };
}
for(const node of ['fornecedores','fornDeleted','clientes','clientesDeleted','vendas','vendasDeleted','contasReceber','contasReceberDeleted','contasPagar','contasPagarDeleted','bancos','bancosDeleted','lancBanco','lancBancoDeleted','adtCli','chequesCli','cheques','chequesPorFornDeleted','chequeItensDeleted','saldos','saldoDevedor','saldoDevedorDeleted','fcLanc','fcSaldoIni','fcSaldoIniDeleted'])candidate.rules.erp[node]['.write']=false;
for(const node of ['erpSalesLocks','salesOperations','salesNumberSeq','erpReceivableLocks','receivableOperations','clientPayments','payableOperations','bankLedgerOperations','clientCreditOperations','supplierChequeOperations','supplierBalanceOperations'])candidate.rules.erp[node]={'.read':false,'.write':false};
candidate.rules.erp.contasReceber['.indexOn']=['vendaId','cli'];
candidate.rules.erp.supplierOperations={'.read':false,'.write':false};
candidate.rules.erp.customerOperations={'.read':false,'.write':false};
for(const [node,access] of Object.entries(directNodes)){
  if(candidate.rules.erp[node])throw new Error(`Regra direta duplicada: ${node}`);
  const grant=(perm)=>perm===false?false:perm==='admin'?`${auth} && auth.token.admin == true`:`${auth} && auth.token.${perm} == true`;
  candidate.rules.erp[node]={'.read':grant(access.read),'.write':grant(access.write)};
}
candidate.rules.erp.documentCategories={
  '.read':`${auth} && auth.token.canBusinessDocs == true`,
  '$categoryId':{
    '.write':`${auth} && auth.token.canBusinessDocs == true`,
    '.validate':"newData.hasChildren(['id','name']) && newData.child('id').isString() && newData.child('id').val() == $categoryId && newData.child('name').isString() && newData.child('name').val().length > 0 && newData.child('name').val().length <= 120 && (!newData.child('createdAt').exists() || (newData.child('createdAt').isString() && newData.child('createdAt').val().length <= 60))"
  }
};
const banking=`${auth} && auth.token.canBanking == true`;
const actor=`newData.child('uid').val() == auth.uid && newData.child('importedBy').val() == auth.token.erpUser`;
const eventActor=`newData.child('uid').val() == auth.uid && newData.child('actor').val() == auth.token.erpUser`;
const timeWindow=(field)=>`newData.child('${field}').isNumber() && newData.child('${field}').val() >= now - 600000 && newData.child('${field}').val() <= now + 600000`;
candidate.rules.erp.bankReconciliationImports={
  '.read':banking,
  '$bankCode':{
    '$entryId':{
      '.write':`${banking} && !data.exists() && newData.exists()`,
      '.validate':`newData.hasChildren(['id','bankCode','date','amountCents','description','fitid','importedBy','uid','importedAt']) && newData.child('id').val() == $entryId && newData.child('bankCode').val() == $bankCode && newData.child('date').isString() && newData.child('date').val().matches(/^\\d{4}-\\d{2}-\\d{2}$/) && newData.child('amountCents').isString() && newData.child('amountCents').val().matches(/^-?[0-9]{1,15}$/) && newData.child('description').isString() && newData.child('description').val().length > 0 && newData.child('description').val().length <= 240 && newData.child('fitid').isString() && newData.child('fitid').val().length <= 128 && newData.child('importedBy').isString() && newData.child('uid').isString() && ${actor} && ${timeWindow('importedAt')}`
    }
  }
};
candidate.rules.erp.bankReconciliationEvents={
  '.read':banking,
  '$bankCode':{
    '$eventId':{
      '.write':`${banking} && !data.exists() && newData.exists()`,
      '.validate':`newData.hasChildren(['id','importId','status','targetKind','targetId','label','category','costCenter','notes','actor','uid','createdAt']) && newData.child('id').val() == $eventId && root.child('erp/bankReconciliationImports/'+$bankCode+'/'+newData.child('importId').val()).exists() && (newData.child('status').val() == 'reconciled' || newData.child('status').val() == 'classified' || newData.child('status').val() == 'reversed') && (newData.child('targetKind').val() == 'bankEntry' || newData.child('targetKind').val() == 'payable' || newData.child('targetKind').val() == 'receivable' || newData.child('targetKind').val() == 'manual' || newData.child('targetKind').val() == 'none') && newData.child('targetId').isString() && newData.child('targetId').val().length <= 120 && newData.child('label').isString() && newData.child('label').val().length <= 240 && newData.child('category').isString() && newData.child('category').val().length <= 90 && newData.child('costCenter').isString() && newData.child('costCenter').val().length <= 90 && newData.child('notes').isString() && newData.child('notes').val().length <= 500 && newData.child('actor').isString() && newData.child('uid').isString() && ${eventActor} && ${timeWindow('createdAt')} && (newData.child('status').val() != 'classified' || newData.child('targetKind').val() != 'manual' || newData.child('category').val().length > 0)`
    }
  }
};

candidate.rules.erp.bankReconciliationState={
  '.read':banking,
  '.write':false
};

const legacyCore=fs.readFileSync(path.join(root,'public/legacy/app-core.js'),'utf8');
const legacyNames=[...new Set([...legacyCore.matchAll(/_criarSincroniaPorChave\(\s*['"]([^'"]+)/g)].map(m=>m[1]))];
for(const name of legacyNames){
  const reference=name==='alxNotas'?'coordNotas':name;
  const sourceRule=candidate.rules.erp[reference];
  if(!sourceRule)throw new Error(`Sincronizador legado sem domínio: ${name}`);
  for(const suffix of ['Deleted','DeletedV2']){
    const key=name+suffix;
    if(candidate.rules.erp[key])continue;
    candidate.rules.erp[key]={
      '.read':sourceRule['.read'],
      '.write':sourceRule['.write']
    };
  }
  if(!candidate.rules.erp[name]){
    candidate.rules.erp[name]={'.read':sourceRule['.read'],'.write':sourceRule['.write']};
  }
}
candidate.rules.erp.adiantamentos={
  '.read':`${auth} && (auth.token.canFinance == true || auth.token.canAdvances == true)`,
  '.write':false
};
candidate.rules.erp._appBuild={'.read':auth,'.write':`${auth} && auth.token.admin == true`};
candidate.rules.erpHelp={'.read':false,'.write':false};
candidate.rules.erpAgendaServices={'.read':false,'.write':false};
candidate.rules.erpTelemetryRate={'.read':false,'.write':false};
candidate.rules.erpAudit['.read']="auth != null && auth.token.erpAccess == true && auth.token.engineer == true && auth.token.erpUser == 'engadministrator'";
candidate.rules.erpAudit['.indexOn']=['ts','module','action'];
candidate.rules.erpAudit['$eventId']['.validate']="newData.hasChildren(['actorUid','actorLogin','action','module','entityType','entityId','scope','source','ts']) && newData.child('actorUid').isString() && newData.child('actorUid').val().length <= 128 && newData.child('actorLogin').isString() && newData.child('actorLogin').val().length <= 80 && newData.child('action').isString() && newData.child('action').val().length <= 64 && newData.child('module').isString() && newData.child('module').val().length <= 64 && newData.child('entityType').isString() && newData.child('entityType').val().length <= 64 && newData.child('entityId').isString() && newData.child('entityId').val().length <= 128 && newData.child('scope').isString() && newData.child('scope').val().length <= 240 && newData.child('source').val() == 'browser' && newData.child('ts').isNumber()";
candidate.rules.erpAudit['$eventId']['$other']={'.validate':false};
for(const key of ['actorUid','actorLogin','action','module','entityType','entityId','scope','source','ts'])candidate.rules.erpAudit['$eventId'][key]={'.validate':true};
const backupRule="auth != null && auth.token.erpAccess == true && auth.token.admin == true && (auth.token.erpUser == 'elaine' || (auth.token.engineer == true && auth.token.erpUser == 'engadministrator'))";
candidate.rules.erp_snapshots['.read']=backupRule;
candidate.rules.erp_snapshots['.write']=backupRule;
const purchaseRule=candidate.rules.erp.tickets;
const purchaseWrite=purchaseRule['.write'];
delete purchaseRule['.write'];
purchaseRule.$ticketId={'.write':purchaseWrite+" && ((newData.exists() && !root.child('erp/ticketsDeletedV2').child($ticketId).exists()) || (!newData.exists() && !data.exists() && root.child('erp/ticketsDeletedV2').child($ticketId).exists()) || (!newData.exists() && data.exists() && data.child('_consolidado').val() != true && !data.child('_purchaseOperationId').exists()))"};
candidate.rules.erp.ticketsDeletedV2['.write']=false;
purchaseRule['.indexOn']=['tipo'];
candidate.rules.erp.financeAdvanceDeleted['.write']=false;
candidate.rules.erp.purchaseDeleteOperations={'.read':false,'.write':false};
const out=path.join(root,'database.rules.json');
fs.writeFileSync(out,JSON.stringify(candidate,null,2)+'\n');
fs.writeFileSync(path.join(root,'docs','database.rules.candidate.json'),JSON.stringify(candidate,null,2)+'\n');
const canonicalJson=(value)=>Array.isArray(value)?'['+value.map(canonicalJson).join(',')+']':value&&typeof value==='object'?'{'+Object.keys(value).sort().map((key)=>JSON.stringify(key)+':'+canonicalJson(value[key])).join(',')+'}':JSON.stringify(value);
fs.writeFileSync(path.join(root,'server/shared/firebase/rules-fingerprint.ts'),`export const EXPECTED_RULES_SHA256 = '${crypto.createHash('sha256').update(canonicalJson(candidate)).digest('hex')}';\n`);
const policy={version:1,nodes:{}};
const special=(value)=>value===false?{mode:'none',claims:[]}:
  value===undefined?{mode:'none',claims:[]}:
  String(value).includes('auth.token.admin == true')?{mode:'admin',claims:[]}:
  [...String(value).matchAll(/auth\.token\.(can[A-Za-z]+)\s*==\s*true/g)].map(match=>match[1]);
for(const node of nodes){
  const rule=candidate.rules.erp[node]||{};
  const get=(side)=>{
    const v=special(node==='tickets'&&side==='.write'?rule.$ticketId?.['.write']:rule[side]);
    if(Array.isArray(v))return {mode:'claims',claims:v};
    if(v.mode==='none')return v;
    if(v.mode==='admin')return v;
    return {mode:'erp',claims:[]};
  };
  policy.nodes[node]={read:get('.read'),write:get('.write')};
  for(const side of ['read','write']){
    const value=rule['.'+side];
    if(typeof value==='string' && !String(value).includes('admin == true') && !String(value).includes('can') && value.includes('erpAccess == true'))
      policy.nodes[node][side]={mode:'erp',claims:[]};
  }
}
fs.writeFileSync(path.join(root,'public/app/rtdb-collection-policy.json'),JSON.stringify(policy,null,2)+'\n');
console.log(`Regras ativas e política de sincronização geradas: ${nodes.length} nós, sem wildcard.`);
