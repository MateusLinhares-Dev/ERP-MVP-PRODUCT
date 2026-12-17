(function(global){
'use strict';

const legacy={
  canhoto:global.imprimirCanhoto
};

function tickets(){
  try{return TICKETS_DB||{};}catch(e){return {};}
}
function suppliers(){
  try{
    if(typeof getFornAtivos==='function')return getFornAtivos().slice();
    return (FORNECEDORES||[]).filter(function(f){return !f.inativo&&!f._deleted;});
  }catch(e){return [];}
}
function materials(){
  try{return (METAIS||[]).slice();}catch(e){return [];}
}
function hideLegacySupplier(){
  const select=document.getElementById('cs-lanc-forn');
  if(!select)return;
  const host=select.closest('div[style*="flex:1"]')?.parentElement||select.parentElement;
  if(host)host.classList.add('phase4-po-legacy-supplier');
}
const legacyFbSalvar=typeof global.fbSalvar==='function'?global.fbSalvar.bind(global):null;
const legacyFbSalvarImediato=typeof global.fbSalvarImediato==='function'?global.fbSalvarImediato.bind(global):null;
if(legacyFbSalvar)global.fbSalvar=function(){
  if(global.__ERP_PURCHASE_IN_PROGRESS__){global.__ERP_PURCHASE_DEFERRED_SAVE__=true;return;}
  return legacyFbSalvar(...arguments);
};
if(legacyFbSalvarImediato)global.fbSalvarImediato=function(){
  if(global.__ERP_PURCHASE_IN_PROGRESS__){global.__ERP_PURCHASE_DEFERRED_SAVE__=true;return;}
  return legacyFbSalvarImediato(...arguments);
};
function schedulePostPurchaseSave(){
  try{if(typeof global.fbSalvar==='function')setTimeout(function(){try{global.fbSalvar();}catch(_e){}},0);}catch(_e){}
}
function finishPurchaseDeferredSave(success){
  global.__ERP_PURCHASE_IN_PROGRESS__=false;
  const deferred=global.__ERP_PURCHASE_DEFERRED_SAVE__===true;
  global.__ERP_PURCHASE_DEFERRED_SAVE__=false;
  if(success&&deferred&&legacyFbSalvar)legacyFbSalvar();
}

const purchasePendingKeys=global.__ERP_PURCHASE_PENDING_KEYS__ instanceof Set
  ?global.__ERP_PURCHASE_PENDING_KEYS__:new Set();
global.__ERP_PURCHASE_PENDING_KEYS__=purchasePendingKeys;
function purchaseStableSnapshot(value){
  if(Array.isArray(value))return '['+value.map(purchaseStableSnapshot).join(',')+']';
  if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(function(key){return JSON.stringify(key)+':'+purchaseStableSnapshot(value[key]);}).join(',')+'}';
  return JSON.stringify(value);
}
const PURCHASE_MONEY_FIELDS=['totalGeral','totalProdutos','saldoPagar','status','adiantamento','descontoCompra','freteCompra','parcelas',
  'reciboFinanceiro','fornecedorCod','fornecedor','fornecedorNome','fornCod','_purchaseOperationId','saldoAnterior',
  'creditoFornecedorOrigem','creditoFornecedorAplicado','_consolidado','_ticketsOrigemIds','ticket'];
function purchaseSameValue(a,b){
  const na=typeof a==='number'||(typeof a==='string'&&a.trim()!==''&&Number.isFinite(Number(a)))?Number(a):NaN;
  const nb=typeof b==='number'||(typeof b==='string'&&b.trim()!==''&&Number.isFinite(Number(b)))?Number(b):NaN;
  if(Number.isFinite(na)&&Number.isFinite(nb))return Math.abs(na-nb)<=0.005;
  return purchaseStableSnapshot(a===undefined?null:a)===purchaseStableSnapshot(b===undefined?null:b);
}
function purchaseMergeEdit(base,payload,current){
  if(!base||!payload||!current||typeof current!=='object')return null;
  const merged=JSON.parse(JSON.stringify(current));
  const keys=new Set([...Object.keys(base),...Object.keys(payload)]);
  for(const key of keys){
    if(purchaseSameValue(payload[key],base[key]))continue;
    if(PURCHASE_MONEY_FIELDS.includes(key))return null;
    if(!purchaseSameValue(current[key],base[key]))return null;
    if(payload[key]===undefined)delete merged[key];
    else merged[key]=JSON.parse(JSON.stringify(payload[key]));
  }
  return merged;
}
function purchaseRememberServerAck(key, ticket){
  if(!ticket || !ticket._purchaseOperationId)return;
  const recent=global.__ERP_PURCHASE_RECENT_CONFIRMED__ instanceof Map
    ?global.__ERP_PURCHASE_RECENT_CONFIRMED__:new Map();
  global.__ERP_PURCHASE_RECENT_CONFIRMED__=recent;
  recent.set(String(key),{ticket:JSON.parse(JSON.stringify(ticket)),ts:Date.now()});
}
function purchaseCloudRef(key){
  if(!/^[A-Za-z0-9_-]{1,72}$/.test(String(key||'')))throw new Error('Identificador inválido do pedido.');
  if(!global._fbDB || typeof global._fbDB.ref!=='function')throw new Error('Firebase indisponível. Nenhum pedido foi confirmado.');
  if(!global.firebase?.auth?.()?.currentUser)throw new Error('Sessão Firebase expirada. Entre novamente antes de salvar.');
  return global._fbDB.ref('erp/tickets/'+key);
}
async function purchaseConfirmCloud(key,ticket,options={}){
  const id=String(key||'').trim();
  const ref=purchaseCloudRef(id);
  const create=options.create===true;
  if(!ticket || (create && String(ticket.ticket||id)!==id) || !Array.isArray(ticket.itens) || !ticket.itens.length)
    throw new Error('Pedido incompleto; não foi enviado ao Firebase.');
  const payload=JSON.parse(JSON.stringify(ticket));
  if(create){
    if(typeof TICKETS_DELETED!=='undefined' && TICKETS_DELETED.has(id))
      throw new Error('Este número está marcado como excluído. Não é seguro reutilizá-lo.');
    const removed=await global._fbDB.ref('erp/ticketsDeletedV2/'+id).once('value');
    if(removed?.val?.())throw new Error('Este número está excluído na nuvem. Use outro identificador.');
  }
  const expected=options.expected||null;
  const runTx=typeof global.__erpRunTransaction==='function'
    ?function(fn){return global.__erpRunTransaction(ref,fn);}
    :function(fn){return ref.transaction(fn,undefined,false);};
  const tx=await runTx(function(current){
    if(create){
      if(current!==null&&current!==undefined){
        if(payload._purchaseOperationId && current._purchaseOperationId===payload._purchaseOperationId
            && purchaseStableSnapshot(current)===purchaseStableSnapshot(payload))return current;
        return;
      }
      return payload;
    }
    if(!current || typeof current!=='object')return;
    if(options.info)options.info.merged=false;
    if(options.expectedSnapshot && purchaseStableSnapshot(current)!==options.expectedSnapshot){
      const merged=purchaseMergeEdit(options.base,payload,current);
      if(!merged)return;
      if(expected && Math.abs(Number(current.totalGeral||0)-Number(expected.totalGeral||0))>0.01)return;
      if(options.info)options.info.merged=true;
      return merged;
    }
    if(expected && (Math.abs(Number(current.totalGeral||0)-Number(expected.totalGeral||0))>0.01
      || Math.abs(Number(current.saldoPagar||0)-Number(expected.saldoPagar||0))>0.01))return;
    return payload;
  });
  if(!tx || tx.committed!==true){
    if(create)throw new Error('Número de pedido já existe no Firebase. Nenhum pedido existente foi substituído.');
    const changed=new Error('Este pedido mudou depois que você abriu a edição (por exemplo, um pagamento ou uma compensação de adiantamento).');
    changed.code='PURCHASE_CHANGED';
    throw changed;
  }
  const verified=await ref.once('value');
  const saved=verified?.val?.();
  if(!saved || String(saved.ticket||'')!==String(payload.ticket||id)
     || Math.abs(Number(saved.totalGeral||0)-Number(payload.totalGeral||0))>0.01
     || String(saved.fornecedorCod||'')!==String(payload.fornecedorCod||''))
     throw new Error('O Firebase ainda não confirmou o conteúdo do pedido. Verifique o número na nuvem antes de tentar novamente.');
  try{
    if(typeof TICKETS_DB!=='undefined')TICKETS_DB[id]=Object.assign({},saved);
    if(typeof _ticketsSnapJSON!=='undefined')_ticketsSnapJSON[id]=JSON.stringify(saved);
  }catch(e){}
  if(create)purchaseRememberServerAck(id,saved);
  return saved;
}
global.__ERP_PURCHASE_COMMIT_TICKET__=purchaseConfirmCloud;
async function checkAvailablePurchaseNumber(){
  if(!global._fbDB||!global.firebase?.auth?.()?.currentUser)throw new Error('Conexão com o cadastro de pedidos indisponível. Entre novamente.');
  let candidate=typeof getNextTicketId==='function'?String(getNextTicketId()):'';
  let match=/^T(\d+)$/i.exec(candidate);
  if(!match)throw new Error('Não foi possível gerar o número do pedido.');
  let number=Number(match[1]);
  for(let attempts=0;attempts<50;attempts++,number++){
    const key='T'+String(number).padStart(3,'0');
    const [ticket,deleted]=await Promise.all([
      global._fbDB.ref('erp/tickets/'+key).once('value'),
      global._fbDB.ref('erp/ticketsDeletedV2/'+key).once('value')
    ]);
    if(ticket.val()!=null||deleted.val()!=null)continue;
    if(typeof localStorage!=='undefined')localStorage.setItem('mm_ticket_hw',String(number-1));
    return key;
  }
  throw new Error('Não há numeração disponível para esta compra. Atualize o histórico e tente novamente.');
}
function registerPurchaseMaterials(ticket){
  if(typeof _garantirMetalCadastrado!=='function')return;
  let changed=false;
  (Array.isArray(ticket?.itens)?ticket.itens:[]).forEach(function(item){
    const name=String(item&&item.mat||'').trim();
    if(!name||(typeof _nomeAtualDoMaterial==='function'&&_nomeAtualDoMaterial(name)))return;
    const missing=typeof METAIS==='undefined'||!METAIS.includes(name);
    const deleted=typeof _estoqueMaterialExcluido==='function'&&_estoqueMaterialExcluido(name);
    if(!missing&&!deleted)return;
    _garantirMetalCadastrado(name);
    changed=true;
  });
  if(changed){try{if(typeof saveEstoque==='function')saveEstoque();}catch(e){}}
}
function companyName(){
  try{return typeof _empresaPrincipalLabel==='function'?_empresaPrincipalLabel():'Manuela Metais';}catch(e){return 'Manuela Metais';}
}
function companyLegal(){
  try{return typeof _empresaPrincipalRazao==='function'?_empresaPrincipalRazao():companyName();}catch(e){return companyName();}
}
function companyInfo(){
  try{return typeof _empresaPrincipalInfo==='function'?(_empresaPrincipalInfo()||{}):{};}catch(e){return {};}
}
function companyLogoSrc(){
  try{
    const base=typeof window!=='undefined'&&window.location&&window.location.href?window.location.href:'http://localhost/';
    return new URL('assets/branding/manuela-metais-logo.webp',base).href;
  }catch(e){
    return 'assets/branding/manuela-metais-logo.webp';
  }
}
function syncPrices(code,items,purchaseDate){
  if(!code)return;
  try{
    if(!PRECOS_FORN_DATA[code])PRECOS_FORN_DATA[code]={};
    if(!PRECOS_FORN_DATA[code]._datas)PRECOS_FORN_DATA[code]._datas={};
    const date=purchaseDate?String(purchaseDate).split('-').reverse().join('/'):'';
    (items||[]).forEach(function(item){
      if(item&&item.mat&&Number(item.preco)>0){
        PRECOS_FORN_DATA[code][String(item.mat).trim().toUpperCase()]=Number(item.preco);
        PRECOS_FORN_DATA[code]._datas[String(item.mat).trim().toUpperCase()]=date;
      }
    });
    localStorage.setItem('mm_precos_forn',JSON.stringify(PRECOS_FORN_DATA));
  }catch(e){console.warn('[purchase-order] preços',e);}
}
function applyCreatedPurchase(key,result,supplierCode,sources){
  const clone=function(v){return v==null?v:JSON.parse(JSON.stringify(v));};
  const arrayRows=function(v){return Array.isArray(v)?clone(v):Object.values(clone(v)||{});};
  TICKETS_DB[key]=clone(result.ticket);
  for(const source of sources||[]){
    if(TICKETS_DB[source]){TICKETS_DB[source]._consolidadoEm=key;TICKETS_DB[source].status='Consolidado';TICKETS_DB[source]._balFinalizado=false;}
  }
  ADT_POR_FORN[supplierCode]=arrayRows(result.advances);
  CHEQUES_POR_FORN[supplierCode]=arrayRows(result.cheques);
  if(result.saldo==null)delete SALDO_DEVEDOR_FORN[supplierCode];
  else{
    SALDO_DEVEDOR_FORN[supplierCode]=clone(result.saldo);
    try{
      if(typeof _DEL_SETS!=='undefined'&&_DEL_SETS.saldoDevedor?.delete(supplierCode)&&typeof _DEL_LS_KEY!=='undefined')
        localStorage.setItem(_DEL_LS_KEY.saldoDevedor,JSON.stringify([..._DEL_SETS.saldoDevedor]));
    }catch(_e){}
  }
  try{localStorage.setItem('mm_saldo_devedor',JSON.stringify(SALDO_DEVEDOR_FORN));}catch(_e){}
  if(Array.isArray(CONTAS_PAGAR)){
    for(let i=CONTAS_PAGAR.length-1;i>=0;i--)if(String(CONTAS_PAGAR[i]?.ticket||'')===key)CONTAS_PAGAR.splice(i,1);
    const createdPayables=Array.isArray(result.payables)?result.payables:(result.payable?[result.payable]:[]);
    createdPayables.forEach(function(row){if(row)CONTAS_PAGAR.push(clone(row));});
  }
  try{if(typeof _ticketsSnapJSON!=='undefined')_ticketsSnapJSON[key]=JSON.stringify(result.ticket);}catch(_e){}
  purchaseRememberServerAck(key,result.ticket);
  try{if(typeof saveDB==='function')saveDB();}catch(_e){}
  try{if(typeof saveContasPagar==='function')saveContasPagar();}catch(_e){}
}
function applyEditedPurchase(key,result,supplierCode){
  TICKETS_DB[key]=result.ticket;
  try{if(typeof _ticketsSnapJSON!=='undefined')_ticketsSnapJSON[key]=JSON.stringify(result.ticket);}catch(e){}
  if(result.advances&&typeof ADT_POR_FORN!=='undefined')ADT_POR_FORN[supplierCode]=result.advances;
  if(result.saldo&&typeof SALDO_DEVEDOR_FORN!=='undefined')SALDO_DEVEDOR_FORN[supplierCode]=result.saldo;
  if(result.creditLegacy&&!result.saldo&&typeof SALDO_DEVEDOR_FORN!=='undefined')SALDO_DEVEDOR_FORN[supplierCode]=result.creditLegacy;
  if(Array.isArray(result.payables)&&typeof CONTAS_PAGAR!=='undefined'){
    const replaced=new Set([...(result.removedPayableIds||[]),...result.payables.map(function(row){return row?.id;})].map(String));
    for(let i=CONTAS_PAGAR.length-1;i>=0;i--)if(replaced.has(String(CONTAS_PAGAR[i]?.id||'')))CONTAS_PAGAR.splice(i,1);
    result.payables.forEach(function(row){if(row)CONTAS_PAGAR.push(row);});
  }else if(result.payable&&typeof CONTAS_PAGAR!=='undefined'){const index=CONTAS_PAGAR.findIndex(c=>String(c?.id||'')===String(result.payable.id||''));if(index>=0)CONTAS_PAGAR[index]=result.payable;else CONTAS_PAGAR.push(result.payable);}
}
function applyDetachedPurchase(ticketNo,result){
  TICKETS_DB[ticketNo]=result.ticket;
  try{if(typeof _ticketsSnapJSON!=='undefined')_ticketsSnapJSON[ticketNo]=JSON.stringify(result.ticket);}catch(e){}
  if(result.advances&&result.fornCod&&typeof ADT_POR_FORN!=='undefined')ADT_POR_FORN[result.fornCod]=Array.isArray(result.advances)?result.advances:Object.values(result.advances);
  if(result.payable&&result.payable.id&&typeof CONTAS_PAGAR!=='undefined'){
    const index=CONTAS_PAGAR.findIndex(function(row){return String(row?.id||'')===String(result.payable.id);});
    if(index>=0)CONTAS_PAGAR[index]=result.payable;else CONTAS_PAGAR.push(result.payable);
  }
}
global.erpPurchaseOrderBridge={
  snapshot:function(){
    const read=function(get,fallback){try{const value=get();return value==null?fallback:value;}catch(e){return fallback;}};
    return {tickets:tickets(),payables:read(function(){return CONTAS_PAGAR;},[]),advances:read(function(){return ADT_POR_FORN;},{}),
      cheques:read(function(){return CHEQUES_POR_FORN;},{}),suppliers:read(function(){return FORNECEDORES;},[]),
      activeSuppliers:suppliers(),supplierBalances:read(function(){return SALDO_DEVEDOR_FORN;},{}),
      prices:read(function(){return PRECOS_FORN_DATA;},{}),materials:materials(),
      company:{name:companyName(),legal:companyLegal(),info:companyInfo()},logoSrc:companyLogoSrc()};
  },
  nextNumber:function(){return typeof getNextTicketId==='function'?String(getNextTicketId()||''):'';},
  reserveNumber:checkAvailablePurchaseNumber,
  cloudTicket:async function(key){const snapshot=await purchaseCloudRef(key).once('value');return snapshot?.val?.();},
  confirmCloud:purchaseConfirmCloud,
  begin:function(){global.__ERP_PURCHASE_IN_PROGRESS__=true;},
  hold:function(key){if(key)purchasePendingKeys.add(String(key));},
  release:function(key){purchasePendingKeys.delete(String(key));},
  end:function(committed){finishPurchaseDeferredSave(false);if(committed)schedulePostPurchaseSave();},
  applyCreated:applyCreatedPurchase,
  applyEdited:applyEditedPurchase,
  applyDetached:applyDetachedPurchase,
  syncPrices:syncPrices,
  registerMaterials:function(ticket){try{registerPurchaseMaterials(ticket);}catch(e){}},
  log:function(action,detail,snapshot,extra){try{if(typeof registrarHistorico==='function')registrarHistorico('Compra de Sucata',action,detail,snapshot||null,extra||{});}catch(e){}}
};
global.imprimirCanhoto=function(){
  const input=document.getElementById('ticket-input');
  const ref=String(input?.value||'').trim().toUpperCase();
  if(ref)return global.phase4PurchasePrint(ref);
  if(typeof legacy.canhoto==='function')return legacy.canhoto.apply(this,arguments);
};

document.addEventListener('erp:ready',hideLegacySupplier);
setTimeout(hideLegacySupplier,1000);

global.__PURCHASE_ORDER_LAYOUT_READY__=true;
})(window);
