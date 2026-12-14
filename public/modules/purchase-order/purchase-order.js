(function(global){
'use strict';

const legacy={
  loadSupplier:global.csCarregarForn,
  confirmPurchase:global.csConfirmarEntrada,
  tab:global.csTab,
  openModal:global.om,
  print:global.phase1PurchasePrint,
  canhoto:global.imprimirCanhoto
};

let manualMode=false;
let rowSeed=0;
let saving=false;
let activeSourceTicketKey='';
let supplierChangeTimer=null;

function esc(value){
  return String(value==null?'':value).replace(/[&<>"']/g,function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
  });
}
function money(value){
  return Number(value||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
}
function qty(value){
  return Number(value||0).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:3});
}
function parseBR(value){
  let raw=String(value==null?'':value).trim().replace(/\s/g,'').replace(/R\$/gi,'').replace(/[^0-9,.-]/g,'');
  if(!raw)return 0;
  if(raw.includes(',')) raw=raw.replace(/\./g,'').replace(',','.');
  const parsed=Number(raw);
  return Number.isFinite(parsed)?parsed:0;
}
function today(){
  return new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
}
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
function nameKey(name){
  return String(name||'').replace(/\s+/g,' ').trim().toLocaleUpperCase('pt-BR');
}
function supplierByName(name){
  const target=nameKey(name);
  if(!target)return null;
  return suppliers().find(function(f){
    return nameKey(f.nome)===target;
  })||null;
}
function tablePrice(code,mat){
  const key=String(mat||'').trim();
  if(!code||!key)return 0;
  try{
    const prices=(PRECOS_FORN_DATA&&PRECOS_FORN_DATA[code])||{};
    const target=key.toLocaleUpperCase('pt-BR');
    const direct=Number(prices[target]??prices[key]);
    if(direct>0)return direct;
    const fold=function(name){return String(name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim().toLocaleUpperCase('pt-BR');};
    const wanted=fold(key);
    const found=Object.keys(prices).find(function(name){return name!=='_datas'&&fold(name)===wanted;});
    const value=found?Number(prices[found]):0;
    return value>0?value:0;
  }catch(e){return 0;}
}
function fillTablePrices(state){
  (state.items||[]).forEach(function(item){
    if(!item.mat||(Number(item.preco||0)>0&&!item.tablePrice))return;
    const price=tablePrice(state.supplierCode,item.mat);
    if(price>0){item.preco=price;item.tablePrice=true;}
  });
}
function supplierForTicket(ticket){
  const list=suppliers();
  const code=String(ticket?.fornecedorCod||ticket?.fornCod||'').trim();
  const byCode=code?list.find(function(f){return String(f.cod||'').trim()===code;}):null;
  if(byCode)return byCode;
  const target=nameKey(ticket?.fornecedor||ticket?.fornecedorNome||ticket?.forn);
  if(!target)return null;
  return list.find(function(f){return nameKey(f.nome)===target;})||
    list.find(function(f){return (Array.isArray(f.nomesAnteriores)?f.nomesAnteriores:[]).some(function(n){return nameKey(n)===target;});})||null;
}
function jsonDataset(body,key,fallback){
  try{
    const value=JSON.parse(body?.dataset?.[key]||'');
    return value==null?fallback:value;
  }catch(e){return fallback;}
}
function itemNet(item){
  return Number(item?.pesoLiq!=null?item.pesoLiq:(item?.lq!=null?item.lq:(item?.quantidade||0)))||0;
}
function itemGross(item){
  return Number(item?.pesoBruto!=null?item.pesoBruto:(item?.br!=null?item.br:itemNet(item)))||0;
}
function sourceItems(body){
  const items=jsonDataset(body,'itensData',[]);
  return items.map(function(item,index){
    const amount=itemNet(item);
    return {
      id:'PO-'+(++rowSeed),
      source:true,
      sourceIndex:index,
      mat:String(item.mat||item.matBase||'').trim(),
      descricao:String(item.descricaoDetalhada||item.descricao||item.obs||'').trim(),
      unidade:String(item.unidade||'kg'),
      quantidade:amount,
      pesoBruto:itemGross(item),
      preco:Number(item.preco||0)||0
    };
  });
}
function historicalAppliedAdvances(supplierCode){
  const used=new Map();
  const rows=Object.values(tickets()).filter(function(ticket){
    return String(ticket?.fornecedorCod||ticket?.fornCod||'')===String(supplierCode);
  });
  for(const ticket of rows){
    for(const item of ticket?.reciboFinanceiro?.adiantamentos||[]){
      const code=String(item?.cod||'').trim();
      const applied=Number(item?.valorAplicado||0);
      if(code&&applied>0)used.set(code,Math.round(((used.get(code)||0)+applied)*100)/100);
    }
  }
  return used;
}
function linkedPurchase(reference,supplierCode){
  const target=String(reference||'').trim();
  if(!target)return null;
  return Object.entries(tickets()).find(function(pair){
    const ticket=pair[1];
    return String(ticket?.fornecedorCod||ticket?.fornCod||'')===String(supplierCode)&&
      (String(pair[0])===target||String(ticket?.ticket||'')===target||String(ticket?.numeroPedido||'')===target);
  })?.[1]||null;
}
function financialData(body,supplierCode,sourceTicketKeys=[]){
  const code=String(supplierCode||'').trim();
  const bodyCode=String(body?.dataset?.fornCod||'').trim();
  const sameSupplier=code&&bodyCode===code;
  const sourceKeys=new Set([...(Array.isArray(sourceTicketKeys)?sourceTicketKeys:[]),...(sameSupplier?jsonDataset(body,'ticketKeys',[]):[])].map(String));
  const historical=Object.values(tickets()).filter(function(ticket){
    return String(ticket?.fornecedorCod||ticket?.fornCod||'')===code&&!ticket?._deleted;
  });
  const receiptById=new Map();
  historical.forEach(function(ticket){
    (ticket?.reciboFinanceiro?.adiantamentos||[]).forEach(function(row){
      const id=String(row?.cod||'').trim();
      if(!id)return;
      const entry=receiptById.get(id)||{applied:0,original:0};
      entry.applied+=Math.max(0,Number(row?.valorAplicado||0));
      entry.original=Math.max(entry.original,Number(row?.valorOriginal||0));
      receiptById.set(id,entry);
    });
  });
  const issues=[];
  const blockedIssues=[];
  let reservedNumber='';
  try{reservedNumber=String(body?.dataset?.purchaseReservedNumber||(typeof getNextTicketId==='function'?getNextTicketId():'')||'').trim();}catch(e){reservedNumber='';}
  const all=(ADT_POR_FORN[code]||[]).filter(function(a){return a&&String(a.status||'Pendente').trim().toLowerCase()==='pendente'&&Number(a.valor||0)>0;});
  const eligible=[];
  let trackedSource=false;
  all.forEach(function(a){
    const id=String(a.cod||'').trim();
    const amount=Math.max(0,Number(a.valor||0));
    const linked=String(a.ticketOrigem||a.ticket||'').trim();
    const origin=linked?linkedPurchase(linked,code):null;
    const receipt=receiptById.get(id);
    const original=Math.max(amount,Number(a.valorOriginal||0),Number(receipt?.original||0));
    const legacyApplied=origin&&['pago','quitado'].includes(String(origin.status||'').toLowerCase())
      ?Math.min(original,Math.max(0,Number(origin.adiantamento||0)),Math.max(0,Number(origin.totalGeral||0)))
      :0;
    const prior=Math.max(0,Number(a.valorCompensado||0),Number(receipt?.applied||0),legacyApplied);
    const later=historical.reduce(function(sum,ticket){
      return sum+(String(ticket?.creditoFornecedorOrigem||'')===id?Math.max(0,Number(ticket.creditoFornecedorAplicado||0)):0);
    },0);
    const remaining=Math.round(Math.max(0,original-prior-later)*100)/100;
    if(prior>0){
      trackedSource=true;
      if(remaining>0.005)eligible.push(Object.assign({},a,{valor:Math.min(amount,remaining),valorOriginal:original,valorCompensado:Math.round((prior+later)*100)/100}));
      return;
    }
    if(linked&&!origin&&!sourceKeys.has(linked)){
      if(reservedNumber&&linked===reservedNumber&&!a.ticketOrigem){eligible.push(a);return;}
      issues.push('O adiantamento '+(id||'sem código')+' está vinculado ao ticket '+linked+', que não está no histórico, e não será oferecido nesta compra. Se ele ainda não foi usado, edite o adiantamento e limpe o campo "Vinculado ao Ticket".');
      return;
    }
    if(linked&&!a.ticketOrigem&&!sourceKeys.has(linked))return;
    if(linked&&!a.ticketOrigem&&sourceKeys.has(linked)&&(!origin||origin.status!=='Aguard. Preço'||origin._balFinalizado!==true))return;
    eligible.push(a);
  });
  let adts=eligible.filter(function(a){return !String(a.forma||'').toLowerCase().includes('cheque');});
  const advanceCheques=eligible.filter(function(a){return String(a.forma||'').toLowerCase().includes('cheque');});
  const supplierCheques=(CHEQUES_POR_FORN[code]||[]).filter(function(c){return c&&!c._aplicadoTicket&&c.status!=='Quitado';});
  let cheques=supplierCheques.concat(advanceCheques);
  const raw=SALDO_DEVEDOR_FORN&&SALDO_DEVEDOR_FORN[code];
  const persisted=Math.max(0,Number(typeof raw==='object'?raw?.valor:raw)||0);
  let balance=0;
  let creditSource='';
  if(persisted>0){
    const persistedTicket=String(typeof raw==='object'?raw?.ticket||'':'');
    const recordedTicket=persistedTicket?linkedPurchase(persistedTicket,code):null;
    const linkedAdvance=recordedTicket&&(ADT_POR_FORN[code]||[]).some(function(a){
      const id=String(a?.cod||'');
      return id&&(String(recordedTicket?.creditoFornecedorOrigem||'')===id||
        (recordedTicket?.reciboFinanceiro?.adiantamentos||[]).some(function(row){return String(row?.cod||'')===id;}));
    });
    const legacyExcess=recordedTicket?Math.max(0,Number(recordedTicket.adiantamento||0)-Number(recordedTicket.totalGeral||0)):0;
    const legacyDuplicate=legacyExcess>0&&Math.abs(legacyExcess-persisted)<0.01;
    const sourceAdvances=(ADT_POR_FORN[code]||[]).filter(function(a){
      return a&&a.status==='Quitado'&&String(a.ticket||'')===persistedTicket&&
        !String(a.forma||'').toLowerCase().includes('cheque');
    });
    const laterUsed=historical.reduce(function(sum,ticket){
      return sum+(String(ticket?.creditoFornecedorOrigem||'')===persistedTicket?
        Math.max(0,Number(ticket.creditoFornecedorAplicado||0)):0);
    },0);
    const legacyVerified=!!(recordedTicket&&
      ['Pago','Quitado'].includes(String(recordedTicket.status||''))&&
      sourceAdvances.length===1&&
      Math.abs(Number(sourceAdvances[0].valor||0)-Number(recordedTicket.adiantamento||0))<0.01&&
      legacyExcess>0&&Math.abs(legacyExcess-laterUsed-persisted)<0.01);
    const sourceReceipts=recordedTicket?.reciboFinanceiro?.adiantamentos||[];
    const residualAlreadyInAdvance=eligible.some(function(a){
      return sourceReceipts.some(function(row){return String(row.cod||'')===String(a.cod||'')})&&
        Math.abs(Number(a.valor||0)-persisted)<0.01;
    });
    if(residualAlreadyInAdvance){
      balance=0;
    }else if(legacyVerified){
      balance=persisted;
      creditSource=persistedTicket;
    }else if(!all.length&&(linkedAdvance||legacyDuplicate)){
      issues.push('O saldo anterior pode ser duplicação de um adiantamento já utilizado. É necessário conferir o histórico financeiro.');
    }else if(all.length&&!trackedSource){
      issues.push('O saldo anterior deste fornecedor não tem conciliação comprovada e não será usado automaticamente.');
    }else if(persistedTicket&&!recordedTicket){
      issues.push('O saldo anterior aponta para um ticket excluído ou indisponível. Confira o histórico financeiro antes de aplicá-lo.');
    }else if(!all.length&&!persistedTicket){
      balance=persisted;
    }else{
      issues.push('Saldo residual sem origem financeira validada. Solicite conciliação.');
    }
  }
  return {adts,cheques,balance,creditSource,issues,blockedIssues};
}
function validatePurchaseCredits(state){
  if(state.editKey)return;
  const latest=financialData(null,state.supplierCode,state.sourceTicketKeys);
  const creditSelected=Boolean(document.getElementById('cssdv')?.checked&&Number(state.previousCredit||0)>0);
  if(latest.blockedIssues.length)throw new Error(latest.blockedIssues.join(' '));
  if(creditSelected&&latest.issues.length)throw new Error(latest.issues.join(' '));
  const available=new Map(latest.adts.concat(latest.cheques).map(function(a){return [String(a.cod||a.id||a.num||a.numero||''),Number(a.valor)];}));
  const otherSelected=state.adts.some(function(_,i){return document.getElementById('csadt-'+i)?.checked;})||
    state.cheques.some(function(_,i){return document.getElementById('cscheq-'+i)?.checked;});
  if(creditSelected&&otherSelected)
    throw new Error('Selecione somente o crédito residual OU outros adiantamentos/cheques. Não é seguro misturar as fontes na mesma compra.');
  const selected=state.adts.concat(state.cheques).filter(function(item,index){
    const prefix=index<state.adts.length?'csadt-':'cscheq-';
    const pos=index<state.adts.length?index:index-state.adts.length;
    return document.getElementById(prefix+pos)?.checked;
  });
  for(const item of selected){
    const code=String(item.cod||item.id||item.num||item.numero||'');
    if(!available.has(code)||Math.abs(available.get(code)-Number(item.valor))>0.005)
      throw new Error('O adiantamento ou cheque selecionado já foi utilizado ou alterado. Reabra a compra para atualizar os créditos.');
  }
  if(document.getElementById('cssdv')?.checked&&Math.abs(latest.balance-Number(state.previousCredit||0))>0.005)
    throw new Error('O crédito anterior do fornecedor foi alterado. Reabra a compra antes de salvar.');
}

function currentState(body){
  const stored=jsonDataset(body,'phase4Order',null);
  if(stored&&Array.isArray(stored.items))return stored;
  const selected=String(document.getElementById('cs-lanc-forn')?.value||'').trim();
  const supplier=supplierByName(selected);
  const fin=financialData(body,supplier?.cod||body?.dataset?.fornCod||'');
  let items=sourceItems(body);
  if(!items.length)items=[newItem()];
  let number='';
  try{number=typeof getNextTicketId==='function'?getNextTicketId():'';}catch(e){}
  return {
    supplierName:selected,
    supplierCode:supplier?.cod||body?.dataset?.fornCod||'',
    items,
    discount:0,
    freight:0,
    orderNumber:number,
    purchaseOrder:'',
    purchaseDate:today(),
    dueDate:today(),
    installments:[],
    paymentCondition:'',
    sourceTicketKeys:jsonDataset(body,'ticketKeys',[]),
    adts:fin.adts,
    cheques:fin.cheques,
    previousCredit:fin.balance,
    creditSource:fin.creditSource||'',
    creditIssues:fin.issues||[],
    notes:''
  };
}
function newItem(){
  return {
    id:'PO-'+(++rowSeed),
    source:false,
    mat:'',
    descricao:'',
    unidade:'kg',
    quantidade:0,
    pesoBruto:0,
    preco:0
  };
}
function storeState(body,state){
  if(body)body.dataset.phase4Order=JSON.stringify(state);
}
function selectedSupplierName(){
  return String(document.getElementById('phase4-po-supplier')?.value||document.getElementById('cs-lanc-forn')?.value||'').trim();
}
function setHiddenSupplier(name){
  const select=document.getElementById('cs-lanc-forn');
  if(!select)return false;
  const supplier=supplierByName(name);
  if(!supplier)return false;
  const option=Array.from(select.options).find(function(opt){
    return String(opt.textContent||opt.value||'').trim().toLocaleUpperCase('pt-BR')===String(supplier.nome||'').trim().toLocaleUpperCase('pt-BR');
  });
  if(option)select.value=option.value;
  else{
    const opt=document.createElement('option');
    opt.value=supplier.nome;
    opt.textContent=supplier.nome;
    select.appendChild(opt);
    select.value=supplier.nome;
  }
  return true;
}
function hideLegacySupplier(){
  const select=document.getElementById('cs-lanc-forn');
  if(!select)return;
  const host=select.closest('div[style*="flex:1"]')?.parentElement||select.parentElement;
  if(host)host.classList.add('phase4-po-legacy-supplier');
}
function supplierOptions(){
  return suppliers()
    .sort(function(a,b){return String(a.nome||'').localeCompare(String(b.nome||''),'pt-BR');})
    .map(function(f){return '<option value="'+esc(f.nome||'')+'"></option>';})
    .join('');
}
function refreshSupplierOptions(){
 const list=document.getElementById('phase4-po-suppliers');
 if(list)list.innerHTML=supplierOptions();
}
document.addEventListener('erp:catalog-updated',event=>{
 if(event.detail?.type==='fornecedores')refreshSupplierOptions();
});
function normalizedMaterial(value){
 return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toLocaleUpperCase('pt-BR');
}
function duplicateMaterials(items){
 const groups=new Map();
 (items||[]).forEach((item,index)=>{
   const key=normalizedMaterial(item?.mat);if(!key)return;
   if(!groups.has(key))groups.set(key,[]);groups.get(key).push(index+1);
 });
 return [...groups.entries()].filter(([,rows])=>rows.length>1);
}
function updateDuplicateWarnings(state){
 const warnings=document.getElementById('phase4-po-duplicate-warnings');
 const groups=duplicateMaterials(state?.items);
 if(warnings){
   warnings.hidden=!groups.length;
   warnings.textContent=groups.length?'Material repetido: '+groups.map(([name,rows])=>name+' (itens '+rows.join(' e ')+')').join('; ')+'. Confira se a repetição é intencional.':'';
 }
 const repeated=new Set(groups.flatMap(([,rows])=>rows));
 document.querySelectorAll('#phase4-po-items tr').forEach((row,index)=>{
   row.classList.toggle('phase4-po-duplicate-item',repeated.has(index+1));
   const input=row.querySelector('input[list="phase4-po-materials"]');
   if(input)input.setAttribute('aria-invalid',String(repeated.has(index+1)));
 });
}
function materialOptions(){
  return materials()
    .slice()
    .sort(function(a,b){return String(a||'').localeCompare(String(b||''),'pt-BR');})
    .map(function(m){return '<option value="'+esc(m)+'"></option>';})
    .join('');
}
function sourceTicketsHtml(state){
  if(!state.sourceTicketKeys?.length)return '';
  return '<div class="phase4-po-source"><span>Pesagens vinculadas</span>'+
    state.sourceTicketKeys.map(function(key){
      const t=tickets()[key]||{};
      const total=(t.itens||[]).reduce(function(sum,it){return sum+itemNet(it);},0)||
        (t.bags||[]).reduce(function(sum,it){return sum+Number(it.lq||it.br||0);},0)||
        Number(t.totalKg||0);
      return '<b>'+esc(t.ticket||key)+' · '+qty(total)+' kg</b>';
    }).join('')+
  '</div>';
}
function openPurchasePayables(key){
  try{
    const ticket=tickets()[key]||{};
    const number=String(ticket.ticket||key);
    return (CONTAS_PAGAR||[]).filter(function(cp){
      return cp&&String(cp.ticket||'')===number&&String(cp.status||'')!=='Pago'&&Number(cp.valor||0)>0.005;
    }).sort(function(a,b){return String(a.id||'').localeCompare(String(b.id||''),'pt-BR',{numeric:true});});
  }catch(e){return [];}
}
function freeSupplierAdvance(code,key){
  try{
    const number=String((tickets()[key]||{}).ticket||key);
    return (ADT_POR_FORN?.[code]||[]).filter(function(a){
      return a&&String(a.status||'')==='Pendente'&&(!String(a.ticket||'').trim()||String(a.ticket).trim()===number);
    }).reduce(function(sum,a){return sum+Math.max(0,Number(a.valor||0));},0);
  }catch(e){return 0;}
}
function isoDay(value){
  const raw=String(value||'').trim();
  let match=/^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if(match)return match[1]+'-'+match[2]+'-'+match[3];
  match=/^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(raw);
  return match?match[3]+'-'+match[2].padStart(2,'0')+'-'+match[1].padStart(2,'0'):'';
}
function cents(value){return Math.round(Number(value||0)*100);}
function supplierOpenPayables(code){
  try{
    const supplier=String(code||'').trim();
    if(!supplier)return [];
    const own={};
    Object.keys(tickets()).forEach(function(key){
      const t=tickets()[key];
      if(t&&String(t.fornecedorCod||'').trim()===supplier&&String(t.tipo||'').toLowerCase()!=='venda')own[String(t.ticket||key).trim()]=t;
    });
    return (CONTAS_PAGAR||[]).filter(function(cp){
      if(!cp||String(cp.status||'')==='Pago'||cents(cp.valor)<=0)return false;
      const number=String(cp.ticket||'').trim();
      if(number)return Boolean(own[number]);
      return String(cp.fornCod||'').trim()===supplier&&String(cp.origem||'')==='compra_antiga';
    }).map(function(cp){
      const number=String(cp.ticket||'').trim();
      const t=number?own[number]:null;
      return {cp:cp,ticket:number,date:isoDay(t&&(t.dataCompra||t.data))||isoDay(cp.data)||isoDay(cp.venc)||'9999-12-31',due:isoDay(cp.venc)};
    }).sort(function(a,b){
      return a.date.localeCompare(b.date)||a.ticket.localeCompare(b.ticket,'pt-BR',{numeric:true})||
        a.due.localeCompare(b.due)||String(a.cp.id||'').localeCompare(String(b.cp.id||''),'pt-BR',{numeric:true});
    });
  }catch(e){return [];}
}
function supplierAdvancePlan(code){
  let pool=[];
  try{
    pool=(ADT_POR_FORN?.[code]||[]).map(function(a,index){
      return a&&String(a.status||'')==='Pendente'&&cents(a.valor)>0
        ?{left:cents(a.valor),ticket:String(a.ticket||'').trim(),day:isoDay(a.data)||'9999-12-31',index:index}:null;
    }).filter(Boolean).sort(function(a,b){return a.day.localeCompare(b.day)||a.index-b.index;});
  }catch(e){pool=[];}
  const free=pool.reduce(function(sum,a){return sum+a.left;},0);
  const rows=supplierOpenPayables(code);
  const count={};
  rows.forEach(function(row){if(row.ticket)count[row.ticket]=(count[row.ticket]||0)+1;});
  const lines=rows.map(function(row){
    const open=cents(row.cp.valor);
    const tied=function(a){return Number(Boolean(row.ticket)&&a.ticket===row.ticket);};
    let used=0;
    pool.filter(function(a){return a.left>0&&(!a.ticket||a.ticket===row.ticket);})
      .sort(function(a,b){return tied(b)-tied(a);})
      .forEach(function(a){
        if(used>=open)return;
        const take=Math.min(a.left,open-used);
        a.left-=take;used+=take;
      });
    const label=row.ticket
      ?'Pedido '+row.ticket+(count[row.ticket]>1&&row.due?' (parcela de '+dateBR(row.due)+')':'')
      :'Saldo inicial';
    return {id:String(row.cp.id||''),ticket:row.ticket,label:label,date:row.date,open:open/100,use:used/100};
  });
  const used=lines.reduce(function(sum,line){return sum+cents(line.use);},0);
  return {free:free/100,used:used/100,lines:lines};
}
function olderOpenLines(plan,number){
  const first=plan.lines.findIndex(function(line){return line.ticket===String(number||'');});
  return first>0?plan.lines.slice(0,first).filter(function(line){return line.ticket!==String(number||'');}):[];
}
function oldestFirstMessage(name,plan){
  const steps=plan.lines.filter(function(line){return line.use>0.005;});
  const rest=plan.lines.filter(function(line){return line.use<=0.005;});
  return 'Usar o adiantamento de '+name+' nas compras em aberto, da mais antiga para a mais nova?\n\n'+
    steps.map(function(line){
      const left=Math.round((line.open-line.use)*100)/100;
      return '• '+line.label+' ('+dateBR(line.date)+'): abate R$ '+money(line.use)+(left>0.005?' e fica R$ '+money(left)+' a pagar.':' e fica quitado.');
    }).join('\n')+
    (rest.length?'\n'+rest.map(function(line){return '• '+line.label+': continua com R$ '+money(line.open)+' a pagar (o adiantamento acabou).';}).join('\n'):'')+
    '\n\nAdiantamento livre: de R$ '+money(plan.free)+' para R$ '+money(Math.round((plan.free-plan.used)*100)/100)+'.\n'+
    'O banco não é mexido (o dinheiro do adiantamento já saiu). Para desfazer, use o botão Desfazer no quadro Pagamento da edição de cada pedido.';
}
global.erpSupplierAdvancePlan=supplierAdvancePlan;
global.erpSupplierCompensateOldestFirst=async function(code,name){
  const toast=function(message,kind,ms){try{showToast(message,kind,ms);}catch(e){}};
  if(typeof global.erpPayablesCompensateAdvance!=='function'){toast('Abra Contas a Pagar uma vez e tente de novo.','error');return false;}
  const plan=supplierAdvancePlan(code);
  const steps=plan.lines.filter(function(line){return line.use>0.005;});
  if(!steps.length){toast('Não há adiantamento livre de '+name+' para usar nas compras em aberto.','info',6000);return false;}
  if(!confirm(oldestFirstMessage(name,plan)))return false;
  const done=[];
  for(const step of steps){
    const outcome=await global.erpPayablesCompensateAdvance(step.id,step.use);
    if(!outcome||outcome.kind!=='done'){
      toast(((outcome&&outcome.message)||'Não foi possível usar o adiantamento.')+' Parou em '+step.label+'.'+(done.length?' Já feito: '+done.join(', ')+'.':''),'error',12000);
      return false;
    }
    done.push(step.label);
    try{if(typeof registrarHistorico==='function')registrarHistorico('Compra de Sucata','Adiantamento usado (mais antiga primeiro)',step.label+' — R$ '+money(step.use),null,{ticket:step.ticket});}catch(e){}
  }
  toast('Adiantamento usado: '+steps.map(function(step){return step.label+' R$ '+money(step.use);}).join(' · ')+'.','success',9000);
  return true;
};
function freeAdvanceHtml(state){
  if(!state.editKey||!tickets()[state.editKey]?._purchaseOperationId)return '';
  const open=openPurchasePayables(state.editKey).reduce(function(sum,cp){return sum+Number(cp.valor||0);},0);
  const free=freeSupplierAdvance(state.supplierCode,state.editKey);
  if(open<=0.005||free<=0.005)return '';
  const use=Math.min(open,free);
  const plan=supplierAdvancePlan(state.supplierCode);
  const older=olderOpenLines(plan,state.orderNumber);
  if(older.length){
    const here=plan.lines.filter(function(line){return line.ticket===String(state.orderNumber);}).reduce(function(sum,line){return sum+line.use;},0);
    const left=Math.round((open-here)*100)/100;
    return '<div class="phase4-po-free-advance phase4-po-free-advance--older"><span>Adiantamento livre deste fornecedor: <b>R$ '+money(free)+'</b>. '+
      (older.length===1?'Outra compra dele está em aberto e é mais antiga: ':'Outras compras dele estão em aberto e são mais antigas: ')+
      older.map(function(line){return '<b>'+esc(line.label)+'</b> ('+esc(dateBR(line.date))+', R$ '+money(line.open)+')';}).join(', ')+'. '+
      'Usando da mais antiga para a mais nova, '+(older.length===1?'ela':'elas')+' abate'+(older.length===1?'':'m')+' primeiro e este pedido '+
      (here>0.005?'abate R$ '+money(here)+(left>0.005?' e fica com R$ '+money(left)+' a pagar.':' e fica quitado.'):'continua com R$ '+money(open)+' a pagar.')+'</span>'+
      '<span class="phase4-po-free-advance-actions"><button type="button" class="btn-save" onclick="phase4PurchaseUseAdvanceOldestFirst()">Usar da mais antiga para a mais nova</button>'+
      '<button type="button" class="btn-edit" onclick="phase4PurchaseUseAdvance()">Usar só nesta compra</button></span></div>';
  }
  return '<div class="phase4-po-free-advance"><span>Adiantamento livre deste fornecedor: <b>R$ '+money(free)+'</b>. '+
    'Usar R$ '+money(use)+' quita '+(use>=open-0.005?'o saldo desta compra':'parte do saldo desta compra')+' e sobra R$ '+money(free-use)+' de adiantamento.</span>'+
    '<button type="button" class="btn-save" onclick="phase4PurchaseUseAdvance()">Usar adiantamento nesta compra</button></div>';
}
function purchaseLaterPayments(key){
  try{
    const number=String((tickets()[key]||{}).ticket||key);
    const out=[];
    (CONTAS_PAGAR||[]).filter(function(cp){return cp&&String(cp.ticket||'')===number;}).forEach(function(cp){
      (Array.isArray(cp.pagamentos)?cp.pagamentos:[]).forEach(function(payment,index){
        if(!payment)return;
        const cash=Math.max(0,Number(payment.valor||0)),advance=Math.max(0,Number(payment.adt||0));
        if(cash+advance<=0.005)return;
        const uses=(Array.isArray(payment.adtUsos)?payment.adtUsos:Object.values(payment.adtUsos||{}))
          .filter(function(use){return use&&Number(use.valor||0)>0.005;})
          .map(function(use){return {cod:String(use.cod||''),value:Number(use.valor||0)};});
        out.push({payableId:String(cp.id||''),index,date:String(payment.data||''),cash,advance,uses,bank:String(payment.banco||cp.bancoNome||''),barter:payment.permuta===true});
      });
    });
    return out;
  }catch(e){return [];}
}
function laterPaymentKind(payment){
  if(payment.advance>0.005&&payment.cash<=0.005)return 'Compensação de adiantamento';
  if(payment.barter)return payment.advance>0.005?'Permuta e adiantamento':'Pagamento em permuta';
  if(payment.advance>0.005)return 'Pagamento e adiantamento';
  return 'Pagamento';
}
function laterPaymentAdvancesHtml(payment,supplierCode){
  if(!payment.uses||!payment.uses.length)return '';
  const known=typeof ADT_POR_FORN!=='undefined'&&supplierCode?ADT_POR_FORN[supplierCode]:null;
  const advances=Array.isArray(known)?known:Object.values(known||{});
  return '<ul class="phase4-po-later-payment-uses">'+payment.uses.map(function(use){
    const advance=advances.find(function(a){return a&&use.cod&&String(a.cod||'')===use.cod;});
    const label=advance?'Adiantamento de '+dateBR(advance.data)+(advance.forma?' ('+String(advance.forma)+')':''):'Adiantamento '+(use.cod||'sem código');
    return '<li>'+esc(label)+': R$ '+money(use.value)+'</li>';
  }).join('')+'</ul>';
}
function laterPaymentsHtml(state){
  if(!tickets()[state.editKey]?._purchaseOperationId)return '';
  const rows=purchaseLaterPayments(state.editKey);
  if(!rows.length)return '';
  return '<div class="phase4-po-later-payments"><b>Pagamentos e compensações feitos depois do fechamento</b>'+
    '<small>Para baixar o total da compra abaixo do que já foi pago, desfaça aqui antes de salvar. As mudanças nos itens continuam na tela.</small>'+
    rows.map(function(payment){
      return '<div class="phase4-po-later-payment"><span>'+esc(payment.date?dateBR(payment.date):'—')+' · '+esc(laterPaymentKind(payment))+
        (payment.cash>0.005&&payment.bank&&!payment.barter?' · '+esc(payment.bank):'')+'</span><strong>R$ '+money(payment.cash+payment.advance)+'</strong>'+
        '<button type="button" class="btn-edit" onclick="phase4PurchaseUndoPayment(\''+esc(payment.payableId)+'\','+payment.index+')">Desfazer</button>'+
        laterPaymentAdvancesHtml(payment,state.supplierCode)+'</div>';
    }).join('')+'</div>';
}
function showAdvanceUse(state,total,credit){
  let left=Math.max(0,cents(total)-Math.min(cents(total),cents(credit)));
  (state.adts||[]).forEach(function(_,index){
    const note=document.getElementById('csadt-use-'+index);
    if(!note)return;
    const box=document.getElementById('csadt-'+index);
    if(!box?.checked){note.textContent='';note.className='phase4-po-adt-use';return;}
    const value=cents(box.value);
    const used=Math.min(value,left);
    left-=used;
    note.className='phase4-po-adt-use'+(used<=0?' unused':'');
    note.textContent=used<=0
      ?'Não entra: o pedido já fica pago com os de cima.'
      :used<value?'Usa R$ '+money(used/100)+' e sobram R$ '+money((value-used)/100)+'.':'Usa o valor todo.';
  });
}
async function compensatePurchaseFromAdvance(payables,amount){
  let remaining=Math.round(amount*100)/100;
  for(const cp of payables){
    if(remaining<=0.005)break;
    const portion=Math.round(Math.min(remaining,Number(cp.valor||0))*100)/100;
    const outcome=await global.erpPayablesCompensateAdvance(cp.id,portion);
    if(!outcome||outcome.kind!=='done'){
      try{showToast((outcome&&outcome.message)||'Não foi possível usar o adiantamento.','error',9000);}catch(e){}
      return false;
    }
    remaining=Math.round((remaining-portion)*100)/100;
  }
  return true;
}
function advanceUseMessage(name,number,open,free,amount,question){
  return question+'\n\n'+
    '• Saldo a pagar do pedido '+number+': de R$ '+money(open)+' para R$ '+money(open-amount)+'.\n'+
    '• Adiantamento livre de '+name+': de R$ '+money(free)+' para R$ '+money(free-amount)+'.\n\n'+
    'O banco não é mexido (o dinheiro do adiantamento já saiu). Para desfazer, use o botão Desfazer no quadro Pagamento da edição.';
}
global.phase4PurchaseUseAdvance=async function(){
  const body=document.getElementById('cs-lanc-body');
  const state=body?currentState(body):null;
  if(!state?.editKey)return;
  if(typeof global.erpPayablesCompensateAdvance!=='function'){try{showToast('Abra Contas a Pagar uma vez e tente de novo.','error');}catch(e){}return;}
  const key=String(state.editKey),code=state.supplierCode,name=state.supplierName;
  const before=await saveBeforeFinanceAction(body,'usar o adiantamento');
  if(!before.ok)return;
  const number=String(tickets()[key]?.ticket||state.orderNumber||key);
  const payables=openPurchasePayables(key);
  const open=payables.reduce(function(sum,cp){return sum+Number(cp.valor||0);},0);
  const free=freeSupplierAdvance(code,key);
  const amount=Math.round(Math.min(open,free)*100)/100;
  if(amount<=0){
    if(before.saved){
      try{showToast('Mudanças salvas. Não sobrou saldo a pagar ou adiantamento livre para usar neste pedido.','info',8000);}catch(e){}
      await global.phase4PurchaseEditTicket(key);
    }
    return;
  }
  if(!confirm(advanceUseMessage(name,number,open,free,amount,'Usar R$ '+money(amount)+' do adiantamento de '+name+' no pedido '+number+'?'))){
    if(before.saved)await global.phase4PurchaseEditTicket(key);
    return;
  }
  if(!await compensatePurchaseFromAdvance(payables,amount)){if(before.saved)await global.phase4PurchaseEditTicket(key);return;}
  try{showToast((before.saved?'Mudanças salvas e adiantamento usado':'Adiantamento usado')+' no pedido '+number+'. Saldo e adiantamento atualizados.','success',8000);}catch(e){}
  try{if(typeof registrarHistorico==='function')registrarHistorico('Compra de Sucata','Adiantamento usado após o fechamento',number,null,{ticket:number});}catch(e){}
  await global.phase4PurchaseEditTicket(key);
};
global.phase4PurchaseUseAdvanceOldestFirst=async function(){
  const body=document.getElementById('cs-lanc-body');
  const state=body?currentState(body):null;
  if(!state?.editKey)return;
  const key=String(state.editKey),code=state.supplierCode,name=state.supplierName;
  const before=await saveBeforeFinanceAction(body,'usar o adiantamento');
  if(!before.ok)return;
  const done=await global.erpSupplierCompensateOldestFirst(code,name);
  if(done||before.saved)await global.phase4PurchaseEditTicket(key);
};
global.phase4PurchaseUndoPayment=async function(payableId,index){
  const body=document.getElementById('cs-lanc-body');
  try{global.phase4PurchaseRecalc();}catch(e){}
  const state=body?currentState(body):null;
  if(!state?.editKey)return;
  if(typeof global.erpPayablesReverse!=='function'){try{showToast('Abra Contas a Pagar uma vez e tente de novo.','error');}catch(e){}return;}
  const payment=purchaseLaterPayments(state.editKey).find(function(row){return row.payableId===String(payableId)&&row.index===Number(index);});
  if(!payment){try{showToast('Pagamento não encontrado. Reabra o pedido.','error');}catch(e){}return;}
  const total=payment.cash+payment.advance;
  const onlyAdvance=payment.advance>0.005&&payment.cash<=0.005;
  const message=(onlyAdvance
    ?'Desfazer a compensação de adiantamento de R$ '+money(total)+' no pedido '+state.orderNumber+'?\n\n'+
      '• O valor volta para o adiantamento de '+state.supplierName+'.\n'+
      '• O pedido volta a ter R$ '+money(total)+' a pagar.\n'+
      '• O banco não é mexido.\n\n'+
      'Depois de salvar a edição, o sistema oferece usar o adiantamento de novo.'
    :'Desfazer o pagamento de R$ '+money(total)+' ('+(payment.date?dateBR(payment.date):'sem data')+') no pedido '+state.orderNumber+'?\n\n'+
      '• O valor volta a ser devido.\n'+
      (payment.cash>0.005?(payment.barter?'• Os R$ '+money(payment.cash)+' foram em permuta: o banco não é mexido.\n':'• A saída de R$ '+money(payment.cash)+' sai do extrato do banco.\n'):'')+
      (payment.advance>0.005?'• Os R$ '+money(payment.advance)+' de adiantamento voltam para o adiantamento.\n':'')+
      '\nDepois de salvar a edição, pague de novo em Contas a Pagar.')+
    '\n\nAs mudanças nos itens que você já fez continuam na tela.';
  if(!confirm(message))return;
  const keep={
    items:JSON.parse(JSON.stringify(state.items||[])),discount:state.discount,freight:state.freight,notes:state.notes,
    purchaseOrder:state.purchaseOrder,purchaseDate:state.purchaseDate,
    reapplyAdvance:Math.round((Number(state.reapplyAdvance||0)+(onlyAdvance?payment.advance:0))*100)/100
  };
  const failure=await global.erpPayablesReverse(payment.payableId,payment.index);
  if(failure){try{showToast(failure,'error',9000);}catch(e){}return;}
  try{if(typeof registrarHistorico==='function')registrarHistorico('Compra de Sucata',onlyAdvance?'Compensação de adiantamento desfeita na edição':'Pagamento desfeito na edição',state.orderNumber+' — R$ '+money(total),null,{ticket:state.orderNumber});}catch(e){}
  await global.phase4PurchaseEditTicket(state.editKey);
  await new Promise(function(resolve){setTimeout(resolve,30);});
  const again=currentState(body);
  if(again?.editKey===state.editKey){
    Object.assign(again,keep);
    storeState(body,again);
    render(body);
  }
  try{showToast(onlyAdvance?'Compensação desfeita: o valor voltou para o adiantamento. Agora salve a edição.':'Pagamento desfeito. Agora salve a edição.','success',8000);}catch(e){}
};
async function reopenPurchaseKeepingEdits(state){
  const body=document.getElementById('cs-lanc-body');
  if(!body||!state?.editKey)return;
  const keep={
    items:JSON.parse(JSON.stringify(state.items||[])),discount:state.discount,freight:state.freight,notes:state.notes,
    purchaseOrder:state.purchaseOrder,purchaseDate:state.purchaseDate,reapplyAdvance:state.reapplyAdvance
  };
  await global.phase4PurchaseEditTicket(state.editKey);
  await new Promise(function(resolve){setTimeout(resolve,30);});
  const again=currentState(body);
  if(again?.editKey===state.editKey){
    Object.assign(again,keep);
    storeState(body,again);
    render(body);
  }
}
async function offerAdvanceAgain(key,info){
  if(typeof global.erpPayablesCompensateAdvance!=='function')return;
  if(olderOpenLines(supplierAdvancePlan(info.supplierCode),info.orderNumber).length){
    await global.erpSupplierCompensateOldestFirst(info.supplierCode,info.supplierName);
    return;
  }
  const payables=openPurchasePayables(key);
  const open=payables.reduce(function(sum,cp){return sum+Number(cp.valor||0);},0);
  const free=freeSupplierAdvance(info.supplierCode,key);
  const amount=Math.round(Math.min(open,free)*100)/100;
  if(amount<=0.005)return;
  if(!confirm(advanceUseMessage(info.supplierName,info.orderNumber,open,free,amount,'Usar de novo o adiantamento de '+info.supplierName+' no pedido '+info.orderNumber+'? (R$ '+money(amount)+')')))return;
  if(!await compensatePurchaseFromAdvance(payables,amount))return;
  try{showToast('Adiantamento usado de novo no pedido '+info.orderNumber+'.','success',8000);}catch(e){}
  try{if(typeof registrarHistorico==='function')registrarHistorico('Compra de Sucata','Adiantamento usado após o fechamento',info.orderNumber,null,{ticket:info.orderNumber});}catch(e){}
}
function paymentHtml(state){
  if(state.editKey){
    const advances=Math.max(0,Number(state.appliedAdvance||0));
    const total=Number(state.originalTotal||0);
    const balance=Number(state.originalBalance||0);
    const previouslySettled=Math.max(0,Math.round((total-balance-advances)*100)/100);
    const settled=Math.max(0,Math.round((total-balance)*100)/100);
    return '<div class="phase4-po-empty-pay" role="status">'+
      '<b>Esta notinha já está lançada.</b> '+
      (settled>0.005?'Já descontado ou pago: R$ '+money(settled)+
        (advances>0.005&&previouslySettled>0.005?' (R$ '+money(advances)+' no fechamento e R$ '+money(previouslySettled)+' depois)'
          :previouslySettled>0.005?' (depois do fechamento)':' (no fechamento)')+'. ':'')+
      (balance< -0.005?'Pago a mais: R$ '+money(Math.abs(balance))+'. ':'Falta pagar: R$ '+money(Math.max(0,balance))+'. ')+
      'Se você mudar os itens, só a diferença do total vai para Contas a Pagar: nada é pago ou descontado de novo sozinho.</div>'+
      freeAdvanceHtml(state)+
      laterPaymentsHtml(state)+
      ((state.appliedAdvances||[]).length?'<div class="phase4-po-applied-advances"><b>Adiantamentos abatidos nesta compra</b>'+
        state.appliedAdvances.map(function(a){
          return '<div class="phase4-po-applied-advance"><span>'+esc(a.cod)+(a.data?' · '+esc(a.data):'')+(a.forma?' · '+esc(a.forma):'')+'</span><strong>R$ '+money(a.valor)+'</strong>'+
            '<button type="button" class="btn-edit" onclick="phase4PurchaseDetachAdvance(\''+esc(a.cod)+'\')" title="O valor volta para o adiantamento e o saldo a pagar desta compra aumenta">Tirar desta compra</button></div>';
        }).join('')+'</div>':'');
  }
  const adts=(state.adts||[]).map(function(a,index){
    return '<label class="phase4-po-pay-row"><input type="checkbox" id="csadt-'+index+'" value="'+Number(a.valor||0)+'" onchange="phase4PurchaseRecalc()"><span><b>'+esc(a.cod||'Adiantamento')+'</b><small>'+esc(a.data||'')+' · '+esc(a.forma||a.bancoNome||'')+'</small><em class="phase4-po-adt-use" id="csadt-use-'+index+'"></em></span><strong>R$ '+money(a.valor)+'</strong></label>';
  }).join('')+((state.adts||[]).length>1?'<small class="phase4-po-adt-order">Os marcados são usados de cima para baixo, até pagar o pedido.</small>':'');
  const cheques=(state.cheques||[]).map(function(c,index){
    return '<label class="phase4-po-pay-row"><input type="checkbox" id="cscheq-'+index+'" value="'+Number(c.valor||0)+'" onchange="phase4PurchaseRecalc()"><span><b>Cheque '+esc(c.num||c.cod||'')+'</b><small>'+esc(c.bomPara||c.data||'')+' · '+esc(c.banco||c.bancoNome||c.forma||'')+'</small></span><strong>R$ '+money(c.valor)+'</strong></label>';
  }).join('');
  const credit=state.previousCredit>0
    ? '<label class="phase4-po-pay-row credit"><input type="checkbox" id="cssdv" value="'+Number(state.previousCredit||0)+'" onchange="phase4PurchaseRecalc()"><span><b>Crédito restante do fornecedor</b><small>Saldo disponível após compensações anteriores</small></span><strong>R$ '+money(state.previousCredit)+'</strong></label>'
    : '';
  const issues=(state.creditIssues||[]).length?'<div class="phase4-po-empty-pay" role="alert">Conciliação financeira necessária: '+(state.creditIssues||[]).map(esc).join(' ')+'</div>':'';
  if(!adts&&!cheques&&!credit&&!issues)return '<div class="phase4-po-empty-pay">Nenhum adiantamento, cheque ou crédito pendente para este fornecedor.</div>';
  return issues+adts+cheques+credit;
}
const INSTALLMENT_FORMS=['PIX','TED','Boleto','Dinheiro','Cheque','Depósito','Transferência','Permuta'];
const MAX_INSTALLMENTS=36;
function toCents(value){
  const amount=Number(value||0);
  return Number.isFinite(amount)?Math.round(amount*100):0;
}
function addDaysISO(iso,days){
  const base=new Date(String(iso||today())+'T12:00:00');
  if(Number.isNaN(+base))return today();
  base.setDate(base.getDate()+Number(days||0));
  return base.getFullYear()+'-'+String(base.getMonth()+1).padStart(2,'0')+'-'+String(base.getDate()).padStart(2,'0');
}
function parsePaymentCondition(text){
  const raw=String(text||'').trim().toLocaleLowerCase('pt-BR');
  if(!raw)return null;
  if(/^(a|à)\s*vista$|^avista$/.test(raw))return {days:[0]};
  const times=/^(\d{1,2})\s*(x|vezes|parcelas?)$/.exec(raw);
  if(times){
    const count=Number(times[1]);
    if(count<1||count>MAX_INSTALLMENTS)return null;
    return {count};
  }
  const parts=raw.replace(/\s*dias?$/,'').split(/[\s,;/+]+/).filter(Boolean);
  if(!parts.length||parts.length>MAX_INSTALLMENTS||parts.some(function(part){return !/^\d{1,4}$/.test(part);}))return null;
  return {days:parts.map(Number)};
}
function generateInstallments(plan,balance,purchaseDate,previous,baseDate){
  const totalCents=Math.max(0,toCents(balance));
  const dates=plan.count
    ?Array.from({length:plan.count},function(){return baseDate||purchaseDate;})
    :plan.days.map(function(day){return addDaysISO(purchaseDate,day);});
  const count=dates.length;
  const share=Math.floor(totalCents/count);
  return dates.map(function(date,index){
    const old=(previous||[])[index]||{};
    return {date,value:(index===count-1?totalCents-share*(count-1):share)/100,
      form:String(old.form||(previous||[])[0]?.form||''),obs:String(old.obs||'')};
  });
}
function balanceInstallments(rows,balance){
  if(!rows.length)return rows;
  const others=rows.slice(0,-1).reduce(function(sum,row){return sum+toCents(row.value);},0);
  rows[rows.length-1].value=(toCents(balance)-others)/100;
  return rows;
}
function installmentPayload(rows){
  return (rows||[]).map(function(row){
    return {vencimento:String(row.date||''),valor:toCents(row.value)/100,forma:String(row.form||''),obs:String(row.obs||'').replace(/\s+/g,' ').trim().slice(0,200)};
  });
}
function installmentKey(rows){
  return JSON.stringify(installmentPayload(rows).map(function(row){return [row.vencimento,toCents(row.valor),row.forma,row.obs];}));
}
function validateInstallments(state,balance){
  if(toCents(balance)<=0)return [];
  const rows=state.installments||[];
  if(!rows.length)throw new Error('Informe as parcelas do saldo a pagar.');
  if(rows.length>MAX_INSTALLMENTS)throw new Error('Máximo de '+MAX_INSTALLMENTS+' parcelas.');
  rows.forEach(function(row,index){
    const line=index+1;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(row.date||'')))throw new Error('Informe a data de vencimento da parcela '+line+'.');
    if(toCents(row.value)<=0)throw new Error(index===rows.length-1&&rows.length>1
      ?'A soma das parcelas passa do saldo a pagar. Ajuste os valores.'
      :'Informe o valor da parcela '+line+'.');
    if(row.form&&!INSTALLMENT_FORMS.includes(row.form))throw new Error('Forma de pagamento da parcela '+line+' inválida.');
  });
  const sum=rows.reduce(function(total,row){return total+toCents(row.value);},0);
  if(sum!==toCents(balance))throw new Error('A soma das parcelas (R$ '+money(sum/100)+') precisa ser igual ao saldo a pagar (R$ '+money(balance)+').');
  return installmentPayload(rows);
}
function syncInstallments(state,balance){
  if(!Array.isArray(state.installments))state.installments=[];
  if(!state.installmentsLocked&&toCents(balance)>0){
    if(!state.installments.length)state.installments=[{date:state.dueDate||today(),value:balance,form:'',obs:''}];
    balanceInstallments(state.installments,balance);
  }
  if(state.installments.length&&toCents(balance)>0)state.dueDate=state.installments[0].date||state.dueDate||today();
  const hidden=document.getElementById('cs-lanc-venc');
  if(hidden)hidden.value=state.dueDate||today();
}
function installmentFormOptions(selected){
  return '<option value="">—</option>'+INSTALLMENT_FORMS.map(function(form){
    return '<option value="'+esc(form)+'"'+(form===selected?' selected':'')+'>'+esc(form)+'</option>';
  }).join('');
}
function installmentsHtml(state){
  return '<div class="phase4-po-installments" id="phase4-po-installments">'+
    '<div class="phase4-po-installments-head"><h4>Parcelas</h4>'+
    '<div class="phase4-po-installments-tools" id="phase4-po-installments-tools">'+
    '<label class="phase4-po-field"><span>Condição de pagamento</span><input id="phase4-po-condition" autocomplete="off" placeholder="Ex.: 3x (mesmo dia) ou 0 30 60" value="'+esc(state.paymentCondition||'')+'" oninput="phase4PurchaseCondition(this.value)" onkeydown="if(event.key===\'Enter\'){event.preventDefault();phase4PurchaseGenerateInstallments();}"></label>'+
    '<button type="button" class="phase4-po-outline" onclick="phase4PurchaseGenerateInstallments()">Gerar parcelas</button></div></div>'+
    '<div id="phase4-po-barter" class="erp-permuta-aviso" hidden></div>'+
    '<div id="phase4-po-installments-body"></div>'+
    '<input id="cs-lanc-venc" type="hidden" value="'+esc(state.dueDate||today())+'">'+
  '</div>';
}
function installmentRowHtml(state,row,index,count){
  const last=index===count-1;
  const locked=state.installmentsLocked===true;
  const auto=last&&!locked;
  return '<tr data-installment="'+index+'">'+
    '<td class="idx">'+(index+1)+'</td>'+
    '<td class="days"><input type="number" min="0" max="9999" inputmode="numeric" data-field="days" value="'+daysBetween(state.purchaseDate||today(),row.date)+'"'+(locked?' readonly':' oninput="phase4PurchaseInstallment('+index+',\'days\',this.value)"')+'></td>'+
    '<td class="date"><input type="date" data-field="date" value="'+esc(row.date||'')+'"'+(locked?' readonly':' onchange="phase4PurchaseInstallment('+index+',\'date\',this.value)"')+'></td>'+
    '<td class="value"><input inputmode="decimal" data-field="value" value="'+esc(money(row.value))+'"'+(locked||auto?' readonly':' oninput="phase4PurchaseInstallment('+index+',\'value\',this.value)" onblur="phase4PurchaseInstallmentBlur(this,'+index+')"')+
      (auto&&count>1?' title="Calculada automaticamente: saldo a pagar menos as outras parcelas"':'')+'></td>'+
    '<td class="form"><select data-field="form"'+(locked?' disabled':' onchange="phase4PurchaseInstallment('+index+',\'form\',this.value)"')+'>'+installmentFormOptions(row.form||'')+'</select></td>'+
    '<td class="obs"><input maxlength="200" data-field="obs" placeholder="Ex.: NF 1234" value="'+esc(row.obs||'')+'"'+(locked?' readonly':' oninput="phase4PurchaseInstallment('+index+',\'obs\',this.value)"')+'></td>'+
    '<td class="action">'+(!locked&&count>1?'<button type="button" title="Remover parcela" onclick="phase4PurchaseRemoveInstallment('+index+')">×</button>':'')+'</td>'+
  '</tr>';
}
function renderInstallments(state,balance){
  const container=document.getElementById('phase4-po-installments-body');
  if(!container)return;
  renderBarterHint(state,balance);
  const tools=document.getElementById('phase4-po-installments-tools');
  const rows=state.installments||[];
  const locked=state.installmentsLocked===true;
  const hasBalance=toCents(balance)>0;
  if(tools)tools.hidden=locked||!hasBalance;
  const mode=(locked?'locked':hasBalance?'open':'empty')+':'+rows.length;
  const active=document.activeElement;
  if(container.dataset.mode===mode&&mode.startsWith('open')&&active&&container.contains(active)){
    container.querySelectorAll('tr[data-installment]').forEach(function(tr){
      const row=rows[Number(tr.dataset.installment)];if(!row)return;
      tr.querySelectorAll('[data-field]').forEach(function(input){
        if(input===active)return;
        const field=input.dataset.field;
        input.value=field==='days'?String(daysBetween(state.purchaseDate||today(),row.date))
          :field==='value'?money(row.value):String(row[field]||'');
      });
    });
    updateInstallmentSummary(state);
    return;
  }
  container.dataset.mode=mode;
  if(!hasBalance&&!locked){
    container.innerHTML='<div class="phase4-po-empty-pay">Sem saldo a pagar: não há parcelas para lançar em Contas a Pagar.</div>';
    return;
  }
  const note=locked
    ?'<div class="phase4-po-empty-pay" role="status">'+(Number(state.originalBalance||0)>0.005
      ?'Já existe pagamento registrado nesta compra. As parcelas não mudam aqui. Se o valor da compra mudar, a diferença vai para a última parcela em aberto em Contas a Pagar.'
      :'Compra já quitada. Se o total aumentar, a diferença vira uma conta única em Contas a Pagar.')+'</div>'
    :'';
  container.innerHTML=note+(rows.length?'<div class="phase4-po-table-wrap"><table class="phase4-po-table phase4-po-installments-table"><thead><tr><th>#</th><th>Dias</th><th>Data</th><th>Valor</th><th>Forma</th><th>Observação</th><th></th></tr></thead><tbody>'+
    rows.map(function(row,index){return installmentRowHtml(state,row,index,rows.length);}).join('')+
    '</tbody></table></div>':'')+
    (locked?'':'<div class="phase4-po-installments-foot"><button type="button" class="phase4-po-add-item" onclick="phase4PurchaseAddInstallment()">＋ Adicionar outra parcela</button><span id="phase4-po-installments-summary"></span></div>');
  updateInstallmentSummary(state);
}
let barterInfo={key:'',data:null};
function barterTicket(state){return state.editKey?String(state.orderNumber||state.editKey||''):'';}
function renderBarterHint(state,balance){
  const box=document.getElementById('phase4-po-barter');
  if(!box)return;
  const name=String(state.supplierName||'').trim();
  if(!name||state.installmentsLocked||toCents(balance)<=0||typeof global._permutaSaldo!=='function'){box.hidden=true;box.innerHTML='';return;}
  const key=name+'|'+barterTicket(state);
  if(barterInfo.key!==key){
    barterInfo={key,data:null};
    global._permutaSaldo(name,{ticket:barterTicket(state)}).then(function(data){
      if(barterInfo.key!==key)return;
      barterInfo.data=data;
      try{global.phase4PurchaseRecalc();}catch(e){}
    }).catch(function(){});
  }
  const data=barterInfo.data;
  const inForm=(state.installments||[]).reduce(function(total,row){return total+(row.form==='Permuta'?toCents(row.value):0);},0);
  const left=data?Math.max(0,Number(data.forPurchaseCents||0)-inForm):0;
  const usable=Math.min(left,Math.max(0,toCents(balance)-inForm));
  if(!usable){box.hidden=true;box.innerHTML='';return;}
  box.innerHTML='<span><b>'+esc(name)+'</b> deve <b>R$ '+money(left/100)+'</b> em permuta'+(data.sales&&data.sales.length?' (venda '+esc(data.sales.join(', '))+')':'')+': material que ficou de trazer.</span> '+
    '<button type="button" class="phase4-po-outline" onclick="phase4PurchaseUseBarter()">Usar R$ '+money(usable/100)+' em permuta</button>';
  box.hidden=false;
}
global.phase4PurchaseUseBarter=function(){
  const totals=global.phase4PurchaseRecalc();
  const tuple=getState(),body=tuple[0],state=tuple[1];
  const data=barterInfo.data;
  if(!body||!totals||state.installmentsLocked||!data)return;
  const balanceCents=toCents(totals.balance);
  const rows=(Array.isArray(state.installments)?state.installments:[]).map(function(row){return Object.assign({},row);});
  const inForm=rows.reduce(function(total,row){return total+(row.form==='Permuta'?toCents(row.value):0);},0);
  const use=Math.min(Math.max(0,Number(data.forPurchaseCents||0)-inForm),Math.max(0,balanceCents-inForm));
  if(use<=0)return;
  let excess=use;
  for(let index=rows.length-1;index>=0&&excess>0;index--){
    if(rows[index].form==='Permuta')continue;
    const cents=toCents(rows[index].value),cut=Math.min(cents,excess);
    rows[index].value=(cents-cut)/100;excess-=cut;
  }
  const rest=rows.filter(function(row){return row.form==='Permuta'||toCents(row.value)>0;});
  const covered=rest.reduce(function(total,row){return total+toCents(row.value);},0)+use;
  if(covered<balanceCents)rest.push({date:state.dueDate||state.purchaseDate||today(),value:0,form:'',obs:''});
  const barter={date:state.purchaseDate||today(),value:use/100,form:'Permuta',obs:('Permuta da venda '+(data.sales||[]).join(', ')).trim().slice(0,200)};
  state.installments=[barter].concat(rest);
  const last=state.installments[state.installments.length-1];
  if(state.installments.length>1&&last.form!=='Permuta')balanceInstallments(state.installments,totals.balance);
  storeState(body,state);
  global.phase4PurchaseRecalc();
};
function updateInstallmentSummary(state){
  const summary=document.getElementById('phase4-po-installments-summary');
  if(!summary)return;
  const rows=state.installments||[];
  const sum=rows.reduce(function(total,row){return total+toCents(row.value);},0);
  const overflow=rows.length>1&&toCents(rows[rows.length-1].value)<=0;
  summary.className=overflow?'phase4-po-installments-alert':'';
  summary.setAttribute('role',overflow?'alert':'status');
  const barter=rows.reduce(function(total,row){return total+(row.form==='Permuta'?toCents(row.value):0);},0);
  summary.textContent=overflow
    ?'A soma das parcelas passa do saldo a pagar. Ajuste os valores.'
    :rows.length+(rows.length===1?' parcela':' parcelas')+' · total R$ '+money(sum/100)+(rows.length>1?' · a última é calculada automaticamente':'')+
      (barter>0?' · R$ '+money(barter/100)+' em permuta: já ficam quitados ao salvar, sem banco':'');
}
global.phase4PurchaseCondition=function(value){
  const tuple=getState(),body=tuple[0],state=tuple[1];
  if(!body)return;
  state.paymentCondition=String(value||'').slice(0,80);
  storeState(body,state);
};
global.phase4PurchaseGenerateInstallments=function(){
  const totals=global.phase4PurchaseRecalc();
  const tuple=getState(),body=tuple[0],state=tuple[1];
  if(!body||!totals||state.installmentsLocked)return;
  if(toCents(totals.balance)<=0){try{showToast('Não há saldo a pagar para dividir em parcelas.','info');}catch(e){}return;}
  const text=document.getElementById('phase4-po-condition')?.value??state.paymentCondition;
  const plan=parsePaymentCondition(text);
  if(!plan){
    try{showToast('Condição inválida. Informe a quantidade de parcelas (ex.: 3x, todas no mesmo dia) ou os dias separados por espaço (ex.: 0 30 60).','error',7000);}catch(e){}
    return;
  }
  if(toCents(totals.balance)<(plan.count||plan.days.length)){try{showToast('O saldo é pequeno demais para essa quantidade de parcelas.','error');}catch(e){}return;}
  state.paymentCondition=String(text||'').trim().slice(0,80);
  const baseDate=state.installments?.[0]?.date||state.dueDate||state.purchaseDate||today();
  state.installments=generateInstallments(plan,totals.balance,state.purchaseDate||today(),state.installments,baseDate);
  storeState(body,state);
  global.phase4PurchaseRecalc();
};
global.phase4PurchaseInstallment=function(index,field,value){
  const tuple=getState(),body=tuple[0],state=tuple[1];
  const row=state.installments?.[index];
  if(!body||!row||state.installmentsLocked)return;
  if(field==='days'){
    const days=Math.max(0,Math.min(9999,parseInt(value,10)||0));
    row.date=addDaysISO(state.purchaseDate||today(),days);
  }else if(field==='date'){
    if(/^\d{4}-\d{2}-\d{2}$/.test(String(value||'')))row.date=String(value);
  }else if(field==='value'){
    row.value=Math.max(0,parseBR(value));
  }else if(field==='form'){
    row.form=INSTALLMENT_FORMS.includes(value)?value:'';
  }else if(field==='obs'){
    row.obs=String(value||'').slice(0,200);
  }
  storeState(body,state);
  global.phase4PurchaseRecalc();
};
global.phase4PurchaseInstallmentBlur=function(input,index){
  const state=getState()[1];
  const row=state.installments?.[index];
  if(input&&row)input.value=money(row.value);
};
global.phase4PurchaseAddInstallment=function(){
  const tuple=getState(),body=tuple[0],state=tuple[1];
  if(!body||state.installmentsLocked)return;
  const rows=state.installments=Array.isArray(state.installments)?state.installments:[];
  if(rows.length>=MAX_INSTALLMENTS){try{showToast('Máximo de '+MAX_INSTALLMENTS+' parcelas.','error');}catch(e){}return;}
  const last=rows[rows.length-1];
  if(last){
    last.value=Math.floor(Math.max(0,toCents(last.value))/2)/100;
    rows.push({date:last.date||state.purchaseDate||today(),value:0,form:String(last.form||''),obs:''});
  }else{
    rows.push({date:state.dueDate||state.purchaseDate||today(),value:0,form:'',obs:''});
  }
  storeState(body,state);
  global.phase4PurchaseRecalc();
};
global.phase4PurchaseRemoveInstallment=function(index){
  const tuple=getState(),body=tuple[0],state=tuple[1];
  if(!body||state.installmentsLocked||!Array.isArray(state.installments)||state.installments.length<=1)return;
  state.installments.splice(index,1);
  storeState(body,state);
  global.phase4PurchaseRecalc();
};
function render(body){
  if(!body)return;
  hideLegacySupplier();
  const state=currentState(body);
  const selected=state.supplierName||String(document.getElementById('cs-lanc-forn')?.value||'');
  state.supplierName=selected;
  body.dataset.itensCount=String(state.items.length);
  body.dataset.adtCount=String((state.adts||[]).length);
  body.dataset.cheqsCount=String((state.cheques||[]).length);
  body.dataset.saldoAnterior=String(Number(state.previousCredit||0));
  body.dataset.adtsData=JSON.stringify(state.adts||[]);
  body.dataset.cheqsData=JSON.stringify(state.cheques||[]);
  body.dataset.ticketKeys=JSON.stringify(state.sourceTicketKeys||[]);
  body.dataset.fornCod=state.supplierCode||body.dataset.fornCod||'';
  storeState(body,state);

  body.innerHTML='<div class="phase4-po">'+
    '<div class="phase4-po-title"><div><h2>'+(state.editKey?'Editar pedido de compra':'Pedido de compra')+'</h2><p>Compra de sucata</p></div><div class="phase4-po-title-actions"><button type="button" class="phase4-po-outline" onclick="phase4PurchaseCancel()">Cancelar</button><button type="button" class="phase4-po-save" onclick="phase4PurchaseSave()">Salvar</button></div></div>'+
    '<section class="phase4-po-card"><h3>Fornecedor</h3><label class="phase4-po-field full"><span>Fornecedor *</span><input id="phase4-po-supplier" list="phase4-po-suppliers" autocomplete="off" value="'+esc(selected)+'" placeholder="Digite ou selecione o fornecedor" onchange="phase4PurchaseSupplierChanged()" onfocus="phase4PurchaseRefreshSuppliers()" oninput="phase4PurchaseRefreshSuppliers()"><datalist id="phase4-po-suppliers">'+supplierOptions()+'</datalist></label>'+sourceTicketsHtml(state)+'</section>'+
    '<section class="phase4-po-card"><h3>Itens do pedido de compra</h3><div class="phase4-po-table-wrap"><table class="phase4-po-table"><thead><tr><th>#</th><th>Item / Material</th><th>Observação</th><th>Un.</th><th>Quantidade</th><th>Preço unitário</th><th>Preço total</th><th></th></tr></thead><tbody id="phase4-po-items"></tbody></table></div><datalist id="phase4-po-materials">'+materialOptions()+'</datalist><div id="phase4-po-duplicate-warnings" class="phase4-po-duplicate-warnings" role="status" aria-live="polite" hidden></div><button type="button" class="phase4-po-add-item" onclick="phase4PurchaseAddItem()" title="Adicionar material (Alt+Z)" aria-keyshortcuts="Alt+Z">＋ Adicionar outro item</button></section>'+
    '<section class="phase4-po-card phase4-po-notes-card" aria-labelledby="phase4-po-notes-title"><h3 id="phase4-po-notes-title">Observações</h3><label class="phase4-po-field phase4-po-order-notes" for="phase4-po-notes"><span>Observações do pedido</span><textarea id="phase4-po-notes" name="observacoesPedido" rows="4" placeholder="Digite as observações" oninput="phase4PurchaseSyncMeta()">'+esc(state.notes||'')+'</textarea></label></section>'+
    '<div class="phase4-po-columns">'+
      '<section class="phase4-po-card"><h3>Totais da compra</h3><div class="phase4-po-summary"><div><span>Nº de itens</span><b id="phase4-po-item-count">0</b></div><div><span>Soma das quantidades</span><b id="phase4-po-qty-total">0 kg</b></div><div><span>Total dos produtos</span><b id="phase4-po-products-total">R$ 0,00</b></div><div class="grand"><span>Total do pedido</span><b id="phase4-po-grand-total">R$ 0,00</b></div></div><div class="phase4-po-form-grid two"><label class="phase4-po-field"><span>Desconto R$</span><input id="phase4-po-discount" inputmode="decimal" value="'+esc(state.discount?money(state.discount):'0,00')+'" oninput="phase4PurchaseRecalc()"></label><label class="phase4-po-field"><span>Frete R$</span><input id="phase4-po-freight" inputmode="decimal" value="'+esc(state.freight?money(state.freight):'0,00')+'" oninput="phase4PurchaseRecalc()"></label></div></section>'+
      '<section class="phase4-po-card"><h3>Detalhes da compra</h3><div class="phase4-po-form-grid"><label class="phase4-po-field"><span>Número do pedido</span><input id="phase4-po-number" value="'+esc(state.orderNumber||'')+'" readonly title="Número atribuído automaticamente pelo cadastro de compras"></label><label class="phase4-po-field"><span>Ordem de compra</span><input id="phase4-po-order" value="'+esc(state.purchaseOrder||'')+'" oninput="phase4PurchaseSyncMeta()"></label><label class="phase4-po-field"><span>Data da compra</span><input id="phase4-po-date" type="date" value="'+esc(state.purchaseDate||today())+'" onchange="phase4PurchaseSyncMeta()"></label></div></section>'+
    '</div>'+
    '<section class="phase4-po-card"><h3>Pagamento</h3><div class="phase4-po-payment-head"><div class="phase4-po-payment-total"><span>'+(state.editKey?'Já descontado ou pago':'Adiantamentos / abatimentos')+'</span><b id="phase4-po-advance-total">R$ 0,00</b></div><div class="phase4-po-payment-total main"><span>Saldo a pagar</span><b id="phase4-po-balance">R$ 0,00</b></div></div><div class="phase4-po-pay-list">'+paymentHtml(state)+'</div>'+installmentsHtml(state)+'</section>'+
    '<div class="phase4-po-footer"><button type="button" class="phase4-po-outline" onclick="phase4PurchaseCancel()">Cancelar</button><button type="button" class="phase4-po-save" onclick="phase4PurchaseSave()">Salvar pedido de compra</button></div>'+
  '</div>';
  renderItems(body,state);
  global.phase4PurchaseRecalc();
}
function renderItems(body,state){
  const tbody=document.getElementById('phase4-po-items');
  if(!tbody)return;
  tbody.innerHTML=(state.items||[]).map(function(item,index){
    const total=Number(item.quantidade||0)*Number(item.preco||0);
    return '<tr data-row="'+esc(item.id)+'">'+
      '<td class="idx">'+(index+1)+'</td>'+
      '<td><input list="phase4-po-materials" value="'+esc(item.mat)+'" placeholder="Material" oninput="phase4PurchaseItem('+index+',\'mat\',this.value)"></td>'+
      '<td class="description"><button type="button" class="phase4-po-detail-button '+(String(item.descricao||'').trim()?'active':'')+'" onclick="phase4PurchaseOpenDescription('+index+')" title="'+(String(item.descricao||'').trim()?'Descrição detalhada preenchida':'Adicionar descrição detalhada')+'"><span class="phase4-po-detail-icon">📄</span><span class="phase4-po-detail-label">'+(String(item.descricao||'').trim()?'Preenchida':'Adicionar')+'</span></button></td>'+
      '<td><span class="phase4-po-unit">'+esc(item.unidade||'kg')+'</span></td>'+
      '<td><input inputmode="decimal" value="'+esc(item.quantidade?String(item.quantidade).replace('.',','):'')+'" placeholder="0" '+(item.source&&!state.editKey?'readonly title="Quantidade originada da pesagem"':'')+' oninput="phase4PurchaseItem('+index+',\'quantidade\',this.value)"></td>'+
      '<td><input inputmode="decimal" value="'+esc(item.preco?money(item.preco):'')+'" placeholder="0,00" oninput="phase4PurchaseItem('+index+',\'preco\',this.value)"></td>'+
      '<td class="total"><input class="phase4-po-row-total" id="phase4-po-row-total-'+index+'" type="text" readonly tabindex="-1" aria-label="Preço total do item '+(index+1)+'" value="R$ '+money(total)+'"></td>'+
      '<td class="action">'+(item.source&&!state.editKey?'<span class="phase4-po-locked" title="Item vindo da pesagem">🔒</span>':'<button type="button" title="Remover item" onclick="phase4PurchaseRemoveItem('+index+')">✕</button>')+'</td>'+
    '</tr>';
  }).join('');
  updateDuplicateWarnings(state);
}
function getState(){
  const body=document.getElementById('cs-lanc-body');
  return [body,currentState(body)];
}
global.phase4PurchaseItem=function(index,field,value){
  const tuple=getState(),body=tuple[0],state=tuple[1];
  const item=state.items?.[index];if(!item)return;
  if(field==='quantidade'||field==='preco')item[field]=Math.max(0,parseBR(value));
  else item[field]=String(value||'');
  if(field==='preco')item.tablePrice=false;
  const total=document.getElementById('phase4-po-row-total-'+index);
  if(field==='mat'&&(!(Number(item.preco||0)>0)||item.tablePrice)){
    const price=tablePrice(state.supplierCode,item.mat);
    if(price>0||item.tablePrice){
      item.preco=price;item.tablePrice=price>0;
      const input=total?.closest('tr')?.querySelector('input[oninput*="\'preco\'"]');
      if(input&&document.activeElement!==input)input.value=price>0?money(price):'';
    }
  }
  storeState(body,state);
  if(total)total.value='R$ '+money(Number(item.quantidade||0)*Number(item.preco||0));
  global.phase4PurchaseRecalc();
  updateDuplicateWarnings(state);
};
global.phase4PurchaseAddItem=function(){
  const tuple=getState(),body=tuple[0],state=tuple[1];
  state.items.push(newItem());
  storeState(body,state);
  renderItems(body,state);
  global.phase4PurchaseRecalc();
  setTimeout(function(){
    const row=document.querySelector('#phase4-po-items tr:last-child input');
    if(row)row.focus();
  },0);
};

document.addEventListener('keydown',function(ev){
  if(!ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || String(ev.key||'').toLowerCase()!=='z')return;
  const panel=document.getElementById('cst-lancamento');
  if(!panel || panel.style.display==='none' || !panel.querySelector('.phase4-po'))return;
  ev.preventDefault();
  global.phase4PurchaseAddItem();
});

global.phase4PurchaseRemoveItem=function(index){
  const tuple=getState(),body=tuple[0],state=tuple[1];
  if(state.items?.[index]?.source&&!state.editKey)return;
  state.items.splice(index,1);
  if(!state.items.length)state.items.push(newItem());
  storeState(body,state);
  renderItems(body,state);
  global.phase4PurchaseRecalc();
};

global.phase4PurchaseOpenDescription=function(index){
  const tuple=getState(),body=tuple[0],state=tuple[1];
  const item=state.items?.[index];
  if(!body||!item)return;
  document.getElementById('phase4-po-description-overlay')?.remove();
  const ov=document.createElement('div');
  ov.id='phase4-po-description-overlay';
  ov.className='phase4-po-description-overlay';
  ov.innerHTML='<div class="phase4-po-description-modal"><header><div><h3>Descrição detalhada</h3><small>'+esc(item.mat||'Item '+(index+1))+'</small></div><button type="button" onclick="phase4PurchaseCloseDescription()" aria-label="Fechar">✕</button></header><textarea id="phase4-po-description-text" rows="8" placeholder="Detalhes do material, observações de qualidade, classificação ou instruções para o pedido...">'+esc(item.descricao||'')+'</textarea><footer><button type="button" class="phase4-po-outline" onclick="phase4PurchaseCloseDescription()">Cancelar</button><button type="button" class="phase4-po-save" onclick="phase4PurchaseSaveDescription('+index+')">Salvar descrição</button></footer></div>';
  document.body.appendChild(ov);
  setTimeout(function(){document.getElementById('phase4-po-description-text')?.focus();},0);
};
global.phase4PurchaseCloseDescription=function(){document.getElementById('phase4-po-description-overlay')?.remove();};
global.phase4PurchaseSaveDescription=function(index){
  const tuple=getState(),body=tuple[0],state=tuple[1];
  const item=state.items?.[index];if(!body||!item)return;
  item.descricao=String(document.getElementById('phase4-po-description-text')?.value||'').trim();
  storeState(body,state);
  renderItems(body,state);
  global.phase4PurchaseCloseDescription();
};
function readOrderNotes(state){
  const field=document.getElementById('phase4-po-notes');
  return String(field?field.value:(state?.notes||'')).trim();
}
global.phase4PurchaseSyncMeta=function(){
  const tuple=getState(),body=tuple[0],state=tuple[1];
  state.orderNumber=String(document.getElementById('phase4-po-number')?.value||state.orderNumber||'').trim();
  state.purchaseOrder=String(document.getElementById('phase4-po-order')?.value||state.purchaseOrder||'').trim();
  state.purchaseDate=document.getElementById('phase4-po-date')?.value||state.purchaseDate||today();
  state.dueDate=document.getElementById('cs-lanc-venc')?.value||state.dueDate||today();
  state.notes=readOrderNotes(state);
  storeState(body,state);
  global.phase4PurchaseRecalc();
};
global.phase4PurchaseRecalc=function(){
  const tuple=getState(),body=tuple[0],state=tuple[1];
  if(!body)return;
  state.discount=Math.max(0,parseBR(document.getElementById('phase4-po-discount')?.value||state.discount));
  state.freight=Math.max(0,parseBR(document.getElementById('phase4-po-freight')?.value||state.freight));
  state.supplierName=selectedSupplierName()||state.supplierName;
  state.orderNumber=String(document.getElementById('phase4-po-number')?.value||state.orderNumber||'').trim();
  state.purchaseOrder=String(document.getElementById('phase4-po-order')?.value||state.purchaseOrder||'').trim();
  state.purchaseDate=document.getElementById('phase4-po-date')?.value||state.purchaseDate||today();
  state.dueDate=document.getElementById('cs-lanc-venc')?.value||state.dueDate||today();

  const productTotal=(state.items||[]).reduce(function(sum,item){
    return sum+Math.round(Number(item.quantidade||0)*Number(item.preco||0)*100);
  },0)/100;
  const total=Math.max(0,Math.round((productTotal-state.discount+state.freight+Number(state.legacyExtra||0))*100)/100);
  let advances=0;
  (state.adts||[]).forEach(function(_,index){
    const checkbox=document.getElementById('csadt-'+index);
    if(checkbox?.checked)advances+=Number(checkbox.value||0);
  });
  (state.cheques||[]).forEach(function(_,index){
    const checkbox=document.getElementById('cscheq-'+index);
    if(checkbox?.checked)advances+=Number(checkbox.value||0);
  });
  const credit=document.getElementById('cssdv');
  if(credit?.checked)advances+=Number(credit.value||0);
  if(!state.editKey)showAdvanceUse(state,total,credit?.checked?Number(credit.value||0):0);
  if(state.editKey){
    advances=Math.max(0,Number(state.appliedAdvance||0));
  }
  if(!state.editKey)advances=Math.min(total,advances);
  const balance=state.editKey
    ? Math.round((Number(state.originalBalance||0)+(total-Number(state.originalTotal||0)))*100)/100
    : Math.round((total-advances)*100)/100;

  const set=function(id,text){const el=document.getElementById(id);if(el)el.textContent=text;};
  set('phase4-po-item-count',String((state.items||[]).filter(function(i){return i.mat||Number(i.quantidade)>0;}).length));
  set('phase4-po-qty-total',qty((state.items||[]).reduce(function(sum,item){return sum+Number(item.quantidade||0);},0))+' kg');
  set('phase4-po-products-total','R$ '+money(productTotal));
  set('phase4-po-grand-total','R$ '+money(total));
  set('phase4-po-advance-total','R$ '+money(state.editKey?Math.max(0,Math.round((Number(state.originalTotal||0)-Number(state.originalBalance||0))*100)/100):advances));
  const reducesSettled=Boolean(state.editKey&&balance<0&&Number(state.originalBalance||0)>=0);
  const refundsAdvance=reducesSettled&&state.advanceRefundable===true&&Math.abs(balance)<=Number(state.appliedAdvance||0)+0.005;
  const requiresReconciliation=reducesSettled&&!refundsAdvance;
  set('phase4-po-balance',refundsAdvance
    ? 'R$ 0,00 · volta ao adiantamento: R$ '+money(Math.abs(balance))
    : requiresReconciliation
      ? 'Pago a mais: R$ '+money(Math.abs(balance))
      : (balance<0?'Crédito R$ ':'R$ ')+money(Math.abs(balance)));
  const balanceEl=document.getElementById('phase4-po-balance');
  if(balanceEl){
    balanceEl.classList.toggle('credit',balance<0&&!requiresReconciliation);
    balanceEl.title=refundsAdvance?'Ao salvar, a diferença volta como saldo disponível do adiantamento usado nesta compra.'
      :requiresReconciliation?'O total ficou abaixo do que já foi pago. Desfaça o pagamento ou a compensação no quadro Pagamento antes de salvar.':'';
  }
  syncInstallments(state,balance);
  storeState(body,state);
  renderInstallments(state,balance);
  return {productTotal,total,advances,balance};
};
global.phase4PurchaseSupplierChanged=function(){
  const input=document.getElementById('phase4-po-supplier');
  const typed=String(input?.value||'').trim();
  const supplier=supplierByName(typed);
  if(supplierChangeTimer!==null)clearTimeout(supplierChangeTimer);
  if(!supplier){
    if(typed){try{showToast('Selecione um fornecedor cadastrado na lista.','error');}catch(e){}}
    return;
  }
  const body=document.getElementById('cs-lanc-body');
  const state=body?currentState(body):null;
  if(state?.editKey){
    if(String(supplier.cod||'')===String(state.supplierCode||''))return;
    if(state.supplierLocked){
      try{showToast('Esta compra já usou adiantamento, cheque ou pagamento do fornecedor atual. Para trocar o fornecedor, exclua o pedido (o valor volta para o adiantamento) e lance de novo no fornecedor certo.','error',9000);}catch(e){}
      if(input)input.value=state.supplierName;return;
    }
    state.supplierName=supplier.nome;state.supplierCode=supplier.cod||'';
    fillTablePrices(state);
    storeState(body,state);setHiddenSupplier(supplier.nome);render(body);
    try{showToast('Fornecedor trocado para '+supplier.nome+'. Clique em Salvar para confirmar; o número do pedido continua o mesmo.','info',7000);}catch(e){}
    return;
  }
  if(state&&String(state.supplierCode||'')===String(supplier.cod||'')&&state.supplierName===supplier.nome)return;
  supplierChangeTimer=setTimeout(function(){
    supplierChangeTimer=null;
    if(!document.getElementById('cs-lanc-body')||document.getElementById('phase4-po-supplier')!==input)return;
    if(document.activeElement===input)input.blur();
    if(!setHiddenSupplier(supplier.nome))return;
    if(manualMode){
      const target=document.getElementById('cs-lanc-body');if(!target)return;
      const next=currentState(target);
      const fin=financialData(null,supplier.cod);
      next.supplierName=supplier.nome;
      next.supplierCode=supplier.cod||'';
      next.adts=fin.adts;
      next.cheques=fin.cheques;
      next.previousCredit=fin.balance;
      next.creditSource=fin.creditSource||'';
      next.creditIssues=fin.issues||[];
      next.sourceTicketKeys=[];
      if(!next.items?.length)next.items=[newItem()];
      fillTablePrices(next);
      storeState(target,next);
      render(target);
      return;
    }
    global.csCarregarForn(supplier.nome);
  },0);
};
global.phase4PurchaseRefreshSuppliers=refreshSupplierOptions;
function prepareLegacy(body,state){
  const supplier=supplierByName(state.supplierName||selectedSupplierName());
  if(!supplier)throw new Error('Selecione um fornecedor cadastrado.');
  if(!setHiddenSupplier(supplier.nome))throw new Error('Fornecedor não encontrado no cadastro.');
  const valid=(state.items||[]).filter(function(item){
    return String(item.mat||'').trim()&&Number(item.quantidade||0)>0;
  });
  if(!valid.length)throw new Error('Adicione pelo menos um item com material e quantidade.');
  const legacyItems=valid.map(function(item){
    return {
      mat:String(item.mat||'').trim().toUpperCase(),
      matBase:String(item.mat||'').trim().toUpperCase(),
      ident:'',
      descricaoDetalhada:String(item.descricao||'').trim(),
      obs:String(item.descricao||'').trim(),
      pesoBruto:Number(item.pesoBruto||item.quantidade||0),
      pesoLiq:Number(item.quantidade||0),
      preco:Number(item.preco||0)
    };
  });
  body.dataset.itensData=JSON.stringify(legacyItems);
  body.dataset.itensCount=String(legacyItems.length);
  body.dataset.fornCod=supplier.cod||'';
  body.dataset.adtCount=String((state.adts||[]).length);
  body.dataset.cheqsCount=String((state.cheques||[]).length);
  body.dataset.adtsData=JSON.stringify(state.adts||[]);
  body.dataset.cheqsData=JSON.stringify(state.cheques||[]);
  body.dataset.ticketKeys=JSON.stringify(state.sourceTicketKeys||[]);
  body.querySelectorAll('.phase4-po-legacy-price').forEach(function(el){el.remove();});
  legacyItems.forEach(function(item,index){
    const input=document.createElement('input');
    input.type='hidden';
    input.id='cspr-'+index;
    input.className='phase4-po-legacy-price';
    input.value=String(Number(item.preco||0));
    body.appendChild(input);
  });
  state.items=valid;
  state.supplierName=supplier.nome;
  state.supplierCode=supplier.cod||'';
  storeState(body,state);
  return {supplier,legacyItems};
}
function syncPrices(state){
  if(!state.supplierCode)return;
  try{
    if(!PRECOS_FORN_DATA[state.supplierCode])PRECOS_FORN_DATA[state.supplierCode]={};
    if(!PRECOS_FORN_DATA[state.supplierCode]._datas)PRECOS_FORN_DATA[state.supplierCode]._datas={};
    const date=state.purchaseDate?state.purchaseDate.split('-').reverse().join('/'):'';
    state.items.forEach(function(item){
      if(item.mat&&Number(item.preco)>0){
        PRECOS_FORN_DATA[state.supplierCode][String(item.mat).trim().toUpperCase()]=Number(item.preco);
        PRECOS_FORN_DATA[state.supplierCode]._datas[String(item.mat).trim().toUpperCase()]=date;
      }
    });
    localStorage.setItem('mm_precos_forn',JSON.stringify(PRECOS_FORN_DATA));
  }catch(e){console.warn('[purchase-order] preços',e);}
}
function syncPayable(ticket,state,totals){
  try{
    const ticketNo=String(ticket.ticket||'');
    let cp=(CONTAS_PAGAR||[]).find(function(row){return String(row.ticket||'')===ticketNo&&row.status!=='Pago';});
    const due=state.dueDate?state.dueDate.split('-').reverse().join('/'):(ticket.data||'');
    if(totals.balance>0.005){
      if(!cp){
        cp={
          id:typeof _novoIdCP==='function'?_novoIdCP():'CP'+Date.now(),
          lancto:state.purchaseDate?state.purchaseDate.split('-').reverse().join('/'):(ticket.data||''),
          desc:'Compra de Sucata — '+state.supplierName+' — '+ticketNo,
          cred:state.supplierName,
          cat:'Compra de Sucata',
          bancoCod:'',
          bancoNome:'',
          tipoForn:'compra',
          venc:due,
          valor:totals.balance,
          status:'Pendente',
          dataPgto:'',
          obs:'Gerado automaticamente — Pedido '+(state.orderNumber||ticketNo),
          ticket:ticketNo,
          fornCod:state.supplierCode
        };
        CONTAS_PAGAR.push(cp);
      }else{
        cp.valor=totals.balance;
        cp.venc=due;
        cp.lancto=state.purchaseDate?state.purchaseDate.split('-').reverse().join('/'):(ticket.data||cp.lancto||'');
        cp.desc='Compra de Sucata — '+state.supplierName+' — '+ticketNo;
        cp.obs='Pedido '+(state.orderNumber||ticketNo)+(state.purchaseOrder?' · OC '+state.purchaseOrder:'')+(state.discount?' · Desconto R$ '+money(state.discount):'')+(state.freight?' · Frete R$ '+money(state.freight):'');
      }
    }else if(cp){
      const index=CONTAS_PAGAR.indexOf(cp);
      if(index>=0)CONTAS_PAGAR.splice(index,1);
    }
    if(!global.__ERP_PURCHASE_IN_PROGRESS__ && typeof saveContasPagar==='function')saveContasPagar();
    if(typeof renderContasPagar==='function')renderContasPagar();
  }catch(e){console.warn('[purchase-order] contas a pagar',e);}
}
function syncSupplierCredit(ticket,state,totals){
  if(!state.supplierCode)return;
  try{
    const selected=document.getElementById('cssdv');
    const used=!!selected?.checked&&Number(state.previousCredit||0)>0;
    const applied=Math.min(Math.max(0,Number(state.previousCredit||0)),Math.max(0,Number(totals.total||0)));
    ticket.creditoFornecedorAplicado=used?Math.round(applied*100)/100:0;
    ticket.creditoFornecedorOrigem=used?String(state.creditSource||''):'';
    const raw=SALDO_DEVEDOR_FORN[state.supplierCode];
    const sourceTicket=typeof linkedPurchase==='function'&&typeof raw==='object'&&raw?.ticket?linkedPurchase(raw.ticket,state.supplierCode):null;
    const duplicate=sourceTicket&&(state.adts||[]).some(function(a,index){
      if(!document.getElementById('csadt-'+index)?.checked)return false;
      return (sourceTicket?.reciboFinanceiro?.adiantamentos||[]).some(function(row){return String(row?.cod||'')===String(a.cod||'');})||
        String(sourceTicket?.creditoFornecedorOrigem||'')===String(a.cod||'');
    });
    if(duplicate){
      delete SALDO_DEVEDOR_FORN[state.supplierCode];
      localStorage.setItem('mm_saldo_devedor',JSON.stringify(SALDO_DEVEDOR_FORN));
    }
    if(used){
      const remaining=Math.round(Math.max(0,Number(state.previousCredit||0)-applied)*100)/100;
      if(remaining>0){
        SALDO_DEVEDOR_FORN[state.supplierCode]={valor:remaining,ticket:String(ticket.ticket||''),data:state.purchaseDate||today()};
      }else{
        delete SALDO_DEVEDOR_FORN[state.supplierCode];
      }
      localStorage.setItem('mm_saldo_devedor',JSON.stringify(SALDO_DEVEDOR_FORN));
    }
  }catch(e){console.warn('[purchase-order] saldo fornecedor',e);}
}
function patchCreatedTicket(key,state,legacyItems,totals){
  const ticket=tickets()[key];
  if(!ticket)return null;
  ticket.itens=(ticket.itens||[]).map(function(item,index){
    const source=legacyItems[index]||{};
    const amount=Number(source.pesoLiq||item.pesoLiq||0);
    const price=Number(source.preco||item.preco||0);
    return Object.assign({},item,{
      mat:String(source.mat||item.mat||'').trim().toUpperCase(),
      matBase:String(source.mat||item.matBase||item.mat||'').trim().toUpperCase(),
      ident:'',
      descricaoDetalhada:String(source.descricaoDetalhada||'').trim(),
      descricao:String(source.descricaoDetalhada||'').trim(),
      obs:String(source.descricaoDetalhada||'').trim(),
      unidade:'kg',
      quantidade:amount,
      pesoBruto:Number(source.pesoBruto||amount),
      pesoLiq:amount,
      preco:price,
      subtotal:Math.round(amount*price*100)/100,
      total:Math.round(amount*price*100)/100
    });
  });
  ticket.numeroPedido=String(ticket.ticket||key);
  ticket.ordemCompra=state.purchaseOrder||'';
  ticket.dataCompra=state.purchaseDate||today();
  ticket.data=ticket.dataCompra;
  ticket.vencimentoSaldo=state.dueDate||today();
  ticket.observacoesPedido=String(state.notes||'').trim();
  ticket.descontoCompra=Number(state.discount||0);
  ticket.freteCompra=Number(state.freight||0);
  ticket.acrescimo=0;
  ticket.acrescimos=[];
  ticket.totalProdutos=totals.productTotal;
  ticket.totalGeral=totals.total;
  ticket.totalKg=(ticket.itens||[]).reduce(function(sum,item){return sum+Number(item.quantidade||item.pesoLiq||0);},0);
  ticket.saldoPagar=Math.max(0,totals.balance);
  ticket.status=totals.balance<=0.005?'Pago':'Pendente';
  if(Array.isArray(state.installmentPlan)&&state.installmentPlan.length)ticket.parcelas=state.installmentPlan;
  else delete ticket.parcelas;
  ticket.pedidoCompra={
    versao:1,
    numero:ticket.numeroPedido,
    ordemCompra:ticket.ordemCompra,
    dataCompra:ticket.dataCompra,
    vencimentoSaldo:ticket.vencimentoSaldo,
    observacoes:ticket.observacoesPedido,
    desconto:ticket.descontoCompra,
    frete:ticket.freteCompra,
    totalProdutos:ticket.totalProdutos,
    totalPedido:ticket.totalGeral
  };
  syncPayable(ticket,state,totals);
  syncSupplierCredit(ticket,state,totals);
  syncPrices(state);
  if(!global.__ERP_PURCHASE_IN_PROGRESS__){
    try{saveDB();}catch(e){}
    try{if(typeof fbSalvarImediato==='function')fbSalvarImediato();}catch(e){}
  }
  try{if(typeof renderTickets==='function')renderTickets();}catch(e){}
  try{if(typeof renderDashboard==='function')renderDashboard();}catch(e){}
  return ticket;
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
async function purchaseCreateAtomic(key,ticket,state,body){
  const user=global.firebase?.auth?.()?.currentUser;
  if(!user?.getIdToken)throw new Error('Sessão Firebase inválida. Nenhuma compra foi registrada.');
  const advanceCodes=(state.adts||[]).filter(function(_,i){return document.getElementById('csadt-'+i)?.checked;}).map(function(a){return String(a.cod||'');});
  const chequeIds=(state.cheques||[]).filter(function(c,i){return document.getElementById('cscheq-'+i)?.checked&&!c.cod;}).map(function(c){return String(c.id||c.num||c.numero||'');});
  (state.cheques||[]).filter(function(c,i){return document.getElementById('cscheq-'+i)?.checked&&c.cod;}).forEach(function(c){advanceCodes.push(String(c.cod));});
  const useLegacyCredit=Boolean(document.getElementById('cssdv')?.checked&&state.previousCredit>0);
  if(useLegacyCredit&&(advanceCodes.length||chequeIds.length))throw new Error('Selecione somente o crédito residual OU outros adiantamentos/cheques nesta compra.');
  const operationId=body.dataset.purchaseOperationId;
  const payload=JSON.stringify({operationId,ticketNo:key,fornecedorCod:state.supplierCode,ticket,
    advanceCodes,chequeIds,useLegacyCredit,sourceTicketKeys:state.sourceTicketKeys||[]});
  let response=null,result={},networkError=null;
  for(let attempt=1;attempt<=3;attempt++){
    networkError=null;
    try{
      response=await fetch('/api/finance/purchase-order-create',{
        method:'POST',credentials:'same-origin',cache:'no-store',
        headers:{Authorization:'Bearer '+await user.getIdToken(),'Content-Type':'application/json'},
        body:payload
      });
      result=await response.json().catch(()=>({}));
    }catch(error){networkError=error;response=null;result={};}
    const transient=networkError||(response&&(response.status===503||response.status===502||response.status===504||
      (response.status===409&&result.code==='PURCHASE_IN_PROGRESS')));
    if(!transient||attempt===3)break;
    const wait=Math.min(6,Math.max(1,Number(result.retryAfterSeconds)||attempt*1.5));
    try{showToast('Conexão instável: confirmando o pedido novamente com segurança ('+(attempt+1)+'/3)...','info',Math.round(wait*1000)+1500);}catch(_e){}
    await new Promise(function(resolve){setTimeout(resolve,wait*1000);});
  }
  if(networkError){
    const error=new Error('Sem resposta do servidor. O pedido pode ter sido gravado: confira o Histórico antes de repetir.');
    error.code='NETWORK_ERROR';throw error;
  }
  if(!response.ok||!result.ticket){
    const error=new Error(result.message||'Não foi possível confirmar a compra e seus créditos no servidor. Verifique o histórico antes de repetir.');
    error.code=String(result.code||'');error.status=response.status;throw error;
  }
  if(result.ticket.ticket!==key)throw new Error('A confirmação do pedido retornou identificador divergente.');
  const clone=function(v){return v==null?v:JSON.parse(JSON.stringify(v));};
  const arrayRows=function(v){return Array.isArray(v)?clone(v):Object.values(clone(v)||{});};
  TICKETS_DB[key]=clone(result.ticket);
  for(const source of state.sourceTicketKeys||[]){
    if(TICKETS_DB[source]){TICKETS_DB[source]._consolidadoEm=key;TICKETS_DB[source].status='Consolidado';TICKETS_DB[source]._balFinalizado=false;}
  }
  ADT_POR_FORN[state.supplierCode]=arrayRows(result.advances);
  CHEQUES_POR_FORN[state.supplierCode]=arrayRows(result.cheques);
  if(result.saldo==null)delete SALDO_DEVEDOR_FORN[state.supplierCode];
  else{
    SALDO_DEVEDOR_FORN[state.supplierCode]=clone(result.saldo);
    try{
      if(typeof _DEL_SETS!=='undefined'&&_DEL_SETS.saldoDevedor?.delete(state.supplierCode)&&typeof _DEL_LS_KEY!=='undefined')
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
  return result.ticket;
}

function sourceSignature(keys){
  return (keys||[]).map(String).filter(Boolean).sort().join('|');
}
function existingPurchaseForSources(keys){
  const signature=sourceSignature(keys);if(!signature)return null;
  return Object.entries(tickets()).find(function(entry){
    const t=entry[1]||{};
    return t._consolidado===true&&sourceSignature(t._ticketsOrigemIds||[])===signature;
  })||null;
}
function validateSourceTickets(state){
  const keys=(state.sourceTicketKeys||[]).filter(Boolean);
  if(!keys.length)return;
  const duplicate=existingPurchaseForSources(keys);
  if(duplicate)throw new Error('Esta pesagem já foi fechada no pedido '+String(duplicate[1]?.ticket||duplicate[0])+'.');
  const invalid=keys.find(function(key){
    const t=tickets()[key];
    return !t||t.status!=='Aguard. Preço'||!t._balFinalizado||t._balSessao||t._rodEntrada;
  });
  if(invalid)throw new Error('A pesagem '+String(tickets()[invalid]?.ticket||invalid)+' não está mais aguardando fechamento. Atualize a fila.');
}
async function validateCloudSourceTickets(state){
  const ids=[...new Set((state.sourceTicketKeys||[]).map(String).filter(Boolean))];
  if(!ids.length)return;
  const entries=await Promise.all(ids.map(async id=>({id,value:(await purchaseCloudRef(id).once('value')).val()})));
  const invalid=entries.find(({value})=>!value||value.status!=='Aguard. Preço'
    ||!value._balFinalizado||value._consolidadoEm||value._balSessao||value._rodEntrada);
  if(invalid)throw new Error('A pesagem '+invalid.id+' já foi fechada ou mudou em outra sessão. Atualize a lista para não gerar um pedido duplicado.');
}
function setSaving(value){
  saving=!!value;
  document.querySelectorAll('.phase4-po-save').forEach(function(button){
    button.disabled=saving;
    button.classList.toggle('saving',saving);
    if(saving)button.dataset.originalText=button.textContent;
    button.textContent=saving?'Salvando...':(button.dataset.originalText||button.textContent);
  });
}
function resetOrderState(body){
  if(!body)return;
  ['phase4Order','itensData','ticketKeys','adtsData','cheqsData','saldoAnterior','fornCod','itensCount','adtCount','cheqsCount','phase1Extras','phase1Enhanced','purchaseOperationId','purchaseReservedNumber'].forEach(function(key){delete body.dataset[key];});
  body.querySelectorAll('.phase4-po-legacy-price').forEach(function(el){el.remove();});
  body.innerHTML='<div class="phase4-po-saved-empty">Pedido concluído. Selecione uma nova pesagem em <b>Pesagens a fechar</b> ou use <b>+ Nova Entrada</b>.</div>';
  const select=document.getElementById('cs-lanc-forn');if(select)select.value='';
  activeSourceTicketKey='';
}
function finishPurchaseSave(body,key,ticket,totals){
  manualMode=false;
  resetOrderState(body);
  try{registerPurchaseMaterials(ticket);}catch(e){}
  try{if(typeof registrarHistorico==='function')registrarHistorico('Compra de Sucata','Pedido lançado',String(ticket?.ticket||key)+' — '+String(ticket?.fornecedor||ticket?.fornecedorNome||'')+' — R$ '+money(totals.total),null,{ticket:String(ticket?.ticket||key)});}catch(e){}
  try{if(typeof csRenderPesagens==='function')csRenderPesagens();}catch(e){}
  try{if(typeof renderTickets==='function')renderTickets();}catch(e){}
  if(typeof global.csTab==='function')global.csTab('historico');
  try{showToast('Pedido '+String(ticket?.numeroPedido||ticket?.ticket||key)+' salvo e fechado. Total R$ '+money(totals.total)+'.','success',6000);}catch(e){}
}
function purchaseTakeLocalSnapshot(state){
  const code=String(state.supplierCode||'');
  const editKey=String(state.editKey||'');
  const keys=[...(state.sourceTicketKeys||[]).map(String),editKey].filter(Boolean);
  const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
  return {
    beforeKeys:new Set(Object.keys(tickets())),
    sources:Object.fromEntries(keys.filter(k=>tickets()[k]).map(k=>[k,clone(tickets()[k])])),
    code,advances:clone(ADT_POR_FORN[code]),cheques:clone(CHEQUES_POR_FORN[code]),
    balance:clone(SALDO_DEVEDOR_FORN[code]),
    balanceDeleted:typeof _DEL_SETS!=='undefined'&&_DEL_SETS.saldoDevedor?.has(code)===true,
    payableIds:new Set((CONTAS_PAGAR||[]).map(row=>String(row?.id||''))),
    editKey,editPayables:editKey?(CONTAS_PAGAR||[]).filter(row=>String(row?.ticket||'')===editKey).map(clone):[],
    selectedNumber:String(global.__ERP_PURCHASE_SELECTED_NUMBER__||editKey),
    prices:clone(PRECOS_FORN_DATA[code])
  };
}
function purchaseRollbackLocal(snapshot){
  if(!snapshot)return;
  const clone=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
  Object.keys(tickets()).forEach(k=>{if(!snapshot.beforeKeys.has(k))delete tickets()[k];});
  Object.entries(snapshot.sources).forEach(([k,v])=>{tickets()[k]=clone(v);});
  const restore=(obj,key,val)=>{if(val===undefined)delete obj[key];else obj[key]=clone(val);};
  restore(ADT_POR_FORN,snapshot.code,snapshot.advances);
  restore(CHEQUES_POR_FORN,snapshot.code,snapshot.cheques);
  restore(SALDO_DEVEDOR_FORN,snapshot.code,snapshot.balance);
  restore(PRECOS_FORN_DATA,snapshot.code,snapshot.prices);
  try{
    if(typeof _DEL_SETS!=='undefined'&&_DEL_SETS.saldoDevedor){
      if(snapshot.balanceDeleted)_DEL_SETS.saldoDevedor.add(snapshot.code);
      else _DEL_SETS.saldoDevedor.delete(snapshot.code);
      if(typeof _DEL_LS_KEY!=='undefined')
        localStorage.setItem(_DEL_LS_KEY.saldoDevedor,JSON.stringify([..._DEL_SETS.saldoDevedor]));
    }
  }catch(e){}
  if(Array.isArray(CONTAS_PAGAR)){
    for(let i=CONTAS_PAGAR.length-1;i>=0;i--){
      const row=CONTAS_PAGAR[i];
      if(String(row?.ticket||'')!==snapshot.selectedNumber)continue;
      if(snapshot.editKey||!snapshot.payableIds.has(String(row?.id||'')))CONTAS_PAGAR.splice(i,1);
    }
    if(snapshot.editKey)CONTAS_PAGAR.push(...snapshot.editPayables.map(clone));
  }
  try{localStorage.setItem('mm_saldo_devedor',JSON.stringify(SALDO_DEVEDOR_FORN));}catch(e){}
  try{localStorage.setItem('mm_precos_forn',JSON.stringify(PRECOS_FORN_DATA));}catch(e){}
  try{if(typeof saveDB==='function')saveDB();}catch(e){}
  try{if(typeof renderTickets==='function')renderTickets();}catch(e){}
}
function purchaseEditError(result,status){
  const code=String(result?.code||'');
  const messages={
    TICKET_CHANGED:'Este pedido foi atualizado em outra sessão. Abra novamente pelo Histórico para conferir os valores.',
    ADVANCE_RECONCILIATION_REQUIRED:'O vínculo do adiantamento antigo está incompleto. A compra não foi alterada; solicite a conferência do lançamento financeiro.',
    ADVANCE_CHANGED:'O adiantamento foi utilizado ou atualizado. Reabra o pedido para consultar o saldo disponível.',
    CREDIT_CHANGED:'O crédito deste fornecedor foi movimentado. Atualize o histórico antes de editar.',
    PAID_AND_ADVANCE_RECONCILIATION_REQUIRED:'Este pedido possui PIX e adiantamento já utilizados. A correção precisa ser conciliada pelo financeiro.',
    PAYABLE_CHANGED:'O pagamento ou saldo desta compra mudou. Reabra o histórico antes de tentar novamente.',
    FINANCE_RECONCILIATION_REQUIRED:'Esta correção exigiria reclassificar um saldo já liquidado. Solicite a conciliação financeira.',
    CHEQUE_RECONCILIATION_REQUIRED:'Este pedido possui cheques já utilizados. Solicite a conciliação financeira antes de alterar o total.',
    EDIT_IN_PROGRESS:'Há outra alteração financeira em andamento para este pedido. Aguarde alguns segundos e tente novamente.',
    DATABASE_UNAVAILABLE:'A conexão com o banco de dados oscilou e a edição não foi confirmada. Tente novamente em alguns segundos.',
    SESSION_EXPIRED:'Sua sessão expirou. Entre novamente no sistema.',
    TOTAL_MISMATCH:'O total do pedido não confere com os itens. Revise quantidades, preços, desconto e frete.',
    PAID_REFUND_REQUIRED:result?.message||'A redução passa do valor pago com adiantamento. A diferença foi paga pelo banco: faça o estorno no financeiro.',
    CREDIT_RECONCILIATION_REQUIRED:'Esta compra usou crédito residual do fornecedor. A redução precisa de conciliação no financeiro.',
    ADVANCE_RECEIPT_MISMATCH:result?.message||'O recibo de adiantamento desta compra não confere. A compra não foi alterada.'
  };
  const error=new Error(messages[code]||(status===409?'Não foi possível conciliar este pedido. Reabra o histórico para consultar o registro atualizado.':result?.message||'Não foi possível confirmar a edição.'));
  error.code=code;
  return error;
}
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
async function purchaseEditWithReconciliation(key,ticket,state){
  const current=global.firebase?.auth?.()?.currentUser;
  if(!current||typeof current.getIdToken!=='function')throw new Error('Sessão Firebase expirada. Entre novamente.');
  const operationId=state.editOperationId||(global.crypto?.randomUUID?.()||('00000000-0000-4000-8000-'+String(Date.now()).padStart(12,'0').slice(-12)));
  state.editOperationId=operationId;
  const sent=JSON.parse(JSON.stringify(ticket));
  if(!Array.isArray(state.installmentPlan))delete sent.parcelas;
  const payload=JSON.stringify({operationId,ticketNo:key,expectedTicket:JSON.parse(state.ticketSnapshot),ticket:sent});
  let response=null,result={},networkError=null;
  for(let attempt=1;attempt<=3;attempt++){
    networkError=null;
    try{
      const token=await current.getIdToken();
      response=await fetch('/api/finance/purchase-order-edit',{
        method:'POST',credentials:'same-origin',cache:'no-store',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:payload
      });
      result=await response.json().catch(()=>({}));
    }catch(error){networkError=error;response=null;result={};}
    const transient=networkError||(response&&([502,503,504].includes(response.status)||(response.status===409&&result.code==='EDIT_IN_PROGRESS')));
    if(!transient||attempt===3)break;
    await new Promise(function(resolve){setTimeout(resolve,Math.min(6,Math.max(1,Number(result.retryAfterSeconds)||attempt*1.5))*1000);});
  }
  if(networkError)throw new Error('Sem resposta do servidor. A edição pode ter sido gravada: reabra o Histórico para conferir.');
  if(!response.ok)throw purchaseEditError(result,response.status);
  if(!result.ticket||String(result.ticket.ticket||'')!==String(key))throw new Error('A resposta de conciliação do servidor não confirmou o pedido.');
  TICKETS_DB[key]=result.ticket;
  try{if(typeof _ticketsSnapJSON!=='undefined')_ticketsSnapJSON[key]=JSON.stringify(result.ticket);}catch(e){}
  if(result.advances&&typeof ADT_POR_FORN!=='undefined')ADT_POR_FORN[state.supplierCode]=result.advances;
  if(result.saldo&&typeof SALDO_DEVEDOR_FORN!=='undefined')SALDO_DEVEDOR_FORN[state.supplierCode]=result.saldo;
  if(result.creditLegacy&&!result.saldo&&typeof SALDO_DEVEDOR_FORN!=='undefined')SALDO_DEVEDOR_FORN[state.supplierCode]=result.creditLegacy;
  if(Array.isArray(result.payables)&&typeof CONTAS_PAGAR!=='undefined'){
    const replaced=new Set([...(result.removedPayableIds||[]),...result.payables.map(function(row){return row?.id;})].map(String));
    for(let i=CONTAS_PAGAR.length-1;i>=0;i--)if(replaced.has(String(CONTAS_PAGAR[i]?.id||'')))CONTAS_PAGAR.splice(i,1);
    result.payables.forEach(function(row){if(row)CONTAS_PAGAR.push(row);});
  }else if(result.payable&&typeof CONTAS_PAGAR!=='undefined'){const index=CONTAS_PAGAR.findIndex(c=>String(c?.id||'')===String(result.payable.id||''));if(index>=0)CONTAS_PAGAR[index]=result.payable;else CONTAS_PAGAR.push(result.payable);}
  if(result.advanceRefund&&Number(result.advanceRefund.valor)>0){
    const codes=(result.advanceRefund.adiantamentos||[]).map(function(row){return row.cod;}).join(', ');
    try{showToast('R$ '+money(result.advanceRefund.valor)+' voltou como saldo do adiantamento '+codes+'.','success',8000);}catch(e){}
  }
  return result.ticket;
}
function readEditForm(state){
  state.supplierName=selectedSupplierName()||state.supplierName;
  state.discount=Math.max(0,parseBR(document.getElementById('phase4-po-discount')?.value||state.discount));
  state.freight=Math.max(0,parseBR(document.getElementById('phase4-po-freight')?.value||state.freight));
  state.orderNumber=String(document.getElementById('phase4-po-number')?.value||state.orderNumber||'').trim();
  state.purchaseOrder=String(document.getElementById('phase4-po-order')?.value||state.purchaseOrder||'').trim();
  state.purchaseDate=document.getElementById('phase4-po-date')?.value||state.purchaseDate||today();
  state.dueDate=document.getElementById('cs-lanc-venc')?.value||state.dueDate||today();
  state.notes=readOrderNotes(state);
  return state;
}
function editFormSignature(state){
  return JSON.stringify({
    items:(state.items||[]).filter(function(item){return String(item.mat||'').trim()||Number(item.quantidade||0)>0;}).map(function(item){
      return [String(item.mat||'').trim().toUpperCase(),Math.round(Number(item.quantidade||0)*1000),Math.round(Number(item.preco||0)*10000),String(item.descricao||'').trim(),String(item.ident||'')];
    }),
    discount:Math.round(Number(state.discount||0)*100),freight:Math.round(Number(state.freight||0)*100),
    notes:String(state.notes||'').trim(),order:String(state.purchaseOrder||''),date:String(state.purchaseDate||''),
    due:String(state.dueDate||''),supplier:String(state.supplierName||'')
  });
}
function editFormDirty(body){
  try{global.phase4PurchaseRecalc();}catch(e){}
  const state=currentState(body);
  if(!state?.editKey||!state.openSignature)return false;
  return editFormSignature(readEditForm(state))!==state.openSignature;
}
async function saveBeforeFinanceAction(body,action){
  if(!editFormDirty(body))return {saved:false,ok:true};
  if(!confirm('Você mudou esta notinha e ainda não salvou.\n\nPara '+action+', o sistema primeiro salva as suas mudanças e depois continua.\n\nSalvar agora e continuar?'))return {saved:false,ok:false};
  const saved=await global.phase4PurchaseSave({skipAdvanceOffer:true});
  return {saved:saved===true,ok:saved===true};
}
global.phase4PurchaseSave=async function(options){
  if(saving)return;
  const body=document.getElementById('cs-lanc-body');if(!body)return;
  const state=readEditForm(currentState(body));
  if(state.editKey){
    setSaving(true);
    global.__ERP_PURCHASE_IN_PROGRESS__=true;
    let editCommitted=false;
    const editSnapshot=purchaseTakeLocalSnapshot(state);
    try{
      const totals=global.phase4PurchaseRecalc();
      const fresh=currentState(body);
      state.installments=fresh.installments;state.dueDate=fresh.dueDate;
      const totalChanged=Math.abs(Number(totals.total||0)-Number(state.originalTotal||0))>0.005;
      const supplierChanged=Boolean(state.originalSupplierCode)&&String(state.originalSupplierCode)!==String(state.supplierCode||'');
      const plan=state.installmentsLocked?null:validateInstallments(state,totals.balance);
      const planChanged=plan!==null&&(toCents(totals.balance)>0?installmentKey(state.installments):'[]')!==state.originalInstallmentKey;
      state.installmentPlan=planChanged||totalChanged?plan:null;
      const ticket=saveEditedTicket(state,totals);
      purchasePendingKeys.add(String(state.editKey));
      let confirmed;
      const saveInfo={merged:false};
      try{
        const financeChanged=totalChanged||planChanged||supplierChanged;
        confirmed=financeChanged
          ?await purchaseEditWithReconciliation(String(state.editKey),ticket,state)
          :await purchaseConfirmCloud(String(state.editKey),ticket,{
            expected:{totalGeral:state.originalTotal,saldoPagar:state.originalBalance},
            expectedSnapshot:state.cloudSnapshot,
            base:state.ticketSnapshot?JSON.parse(state.ticketSnapshot):null,
            info:saveInfo
          });
      }finally{purchasePendingKeys.delete(String(state.editKey));}
      afterConfirmedPurchaseEdit(confirmed,state,totals);
      editCommitted=true;
      if(Number(state.reapplyAdvance||0)>0.005&&!options?.skipAdvanceOffer){
        const info={supplierCode:state.supplierCode,supplierName:state.supplierName,orderNumber:String(ticket.ticket||state.orderNumber||state.editKey)};
        const key=String(state.editKey);
        setTimeout(function(){offerAdvanceAgain(key,info).catch(function(){});},600);
      }
      resetOrderState(body);
      manualMode=false;
      if(typeof global.csTab==='function')global.csTab('historico');
      try{showToast('Pedido '+String(ticket.ticket||state.editKey)+' atualizado e confirmado.'+
        (saveInfo.merged?' Ele tinha um pagamento ou compensação registrado depois que você abriu: o saldo atual foi mantido.':''),'success',saveInfo.merged?9000:4000);}catch(e){}
    }catch(error){
      purchaseRollbackLocal(editSnapshot);
      if(['PURCHASE_CHANGED','TICKET_CHANGED','PAYABLE_CHANGED','ADVANCE_CHANGED','CREDIT_CHANGED'].includes(String(error?.code||''))){
        await reopenPurchaseKeepingEdits(state);
        try{showToast('Este pedido mudou depois que você abriu a edição (um pagamento ou uma compensação de adiantamento foi registrado). Abri o pedido de novo com os valores atuais e mantive o que você digitou: confira e clique em Salvar de novo.','info',12000);}catch(e){}
      }else{
        try{showToast(error.message||'Não foi possível atualizar o pedido. Nenhuma alteração financeira foi confirmada.','error',7000);}catch(e){}
      }
    }
    finally{
      finishPurchaseDeferredSave(false);setSaving(false);
      if(editCommitted)schedulePostPurchaseSave();
    }
    return editCommitted;
  }
  let prepared;
  try{
    validateSourceTickets(state);
    validatePurchaseCredits(state);
    prepared=prepareLegacy(body,state);
  }catch(error){
    try{showToast(error.message,'error',6000);}catch(e){alert(error.message);}
    return;
  }
  const totals=global.phase4PurchaseRecalc();
  try{
    const fresh=currentState(body);
    state.installments=fresh.installments;state.dueDate=fresh.dueDate;
    state.installmentPlan=validateInstallments(state,totals.balance);
    storeState(body,state);
  }catch(error){
    try{showToast(error.message,'error',6500);}catch(e){alert(error.message);}
    return;
  }
  setSaving(true);
  global.__ERP_PURCHASE_IN_PROGRESS__=true;
  let purchaseCommitted=false;
  let snapshot=null;
  try{
    const availableNumber=body.dataset.purchaseReservedNumber||await checkAvailablePurchaseNumber();
    body.dataset.purchaseReservedNumber=availableNumber;
    state.orderNumber=availableNumber;
    global.__ERP_PURCHASE_SELECTED_NUMBER__=availableNumber;
    const numberInput=document.getElementById('phase4-po-number');
    if(numberInput)numberInput.value=availableNumber;
    if(!body.dataset.purchaseOperationId)
      body.dataset.purchaseOperationId=global.crypto?.randomUUID?.()||('po-'+Date.now()+'-'+Math.random().toString(36).slice(2));
    const advanceLimit={};
    state.adts.forEach(function(a,index){if(document.getElementById('csadt-'+index)?.checked)advanceLimit[String(a.cod||'')]=Number(a.valor||0);});
    state.cheques.forEach(function(a,index){if(document.getElementById('cscheq-'+index)?.checked&&a.cod)advanceLimit[String(a.cod)]=Number(a.valor||0);});
    const chequeLimit={};
    state.cheques.forEach(function(c,index){if(document.getElementById('cscheq-'+index)?.checked&&!c.cod)chequeLimit[String(c.id||c.num||c.numero||'')]=Number(c.valor||0);});
    global.__ERP_PURCHASE_APPROVED_ADVANCES__={supplierCode:state.supplierCode,amounts:advanceLimit,cheques:chequeLimit,originals:Object.fromEntries(state.adts.map(function(a){return [String(a.cod||''),Number(a.valorOriginal||a.valor||0)];})),spent:Object.fromEntries(state.adts.map(function(a){return [String(a.cod||''),Number(a.valorCompensado||0)];}))};
    await validateCloudSourceTickets(state);
    snapshot=purchaseTakeLocalSnapshot(state);
    const result=await legacy.confirmPurchase.call(global,prepared.supplier.nome);
    const key=availableNumber;
    if(!tickets()[key] || snapshot.beforeKeys.has(key))
      throw new Error('Falha na identificação da compra. Nenhuma gravação foi confirmada.');
    const ticket=patchCreatedTicket(key,state,prepared.legacyItems,totals);
    if(!ticket)throw new Error('A compra não pôde ser preparada para confirmação.');
    ticket._purchaseOperationId=body.dataset.purchaseOperationId;
    purchasePendingKeys.add(key);
    try{
      await purchaseCreateAtomic(key,ticket,state,body);
    }finally{purchasePendingKeys.delete(key);}
    purchaseCommitted=true;
    delete body.dataset.purchaseOperationId;
    finishPurchaseSave(body,key,TICKETS_DB[key],totals);
    return result;
  }catch(error){
    purchaseRollbackLocal(snapshot);
    console.error('[purchase-order] salvar',error);
    if(['TICKET_EXISTS','OPERATION_REUSED'].includes(String(error?.code||''))){
      delete body.dataset.purchaseReservedNumber;
      delete body.dataset.purchaseOperationId;
    }
    const serverMessage=String(error?.message||'').trim();
    const knownCode=/^[A-Z_]+$/.test(String(error?.code||''))&&Number(error?.status||0)>0;
    const presentation=/número de pedido já existe/i.test(serverMessage)||error?.code==='TICKET_EXISTS'
      ?'Outro pedido já utiliza este número. Seus dados permanecem na tela. Atualize o histórico antes de tentar novamente.'
      :(knownCode&&serverMessage
        ?serverMessage+' Os dados continuam na tela.'
        :'Não foi possível confirmar este pedido. Os dados continuam na tela. Confira o histórico antes de repetir a operação.');
    try{showToast(presentation,'error',9000);}catch(e){}
  }finally{
    delete global.__ERP_PURCHASE_SELECTED_NUMBER__;
    delete global.__ERP_PURCHASE_APPROVED_ADVANCES__;
    finishPurchaseDeferredSave(false);
    setSaving(false);
    if(purchaseCommitted)schedulePostPurchaseSave();
  }
};
global.phase4PurchaseCancel=function(){
  manualMode=false;
  const body=document.getElementById('cs-lanc-body');
  if(body)resetOrderState(body);
  if(typeof global.csTab==='function')global.csTab('pesagens');
  else if(typeof legacy.tab==='function')legacy.tab.call(global,'pesagens');
};
function ticketItemsForOrder(ticket){
  const raw=(ticket?.itens||[]).length?(ticket.itens||[]):((ticket?.bags||[]).map(function(b){return {mat:b.mat,pesoLiq:Number(b.lq||b.br||0),pesoBruto:Number(b.br||b.lq||0),obs:b.obs||''};}));
  return raw.map(function(item,index){
    const amount=itemNet(item);
    return {
      id:'PO-'+(++rowSeed),
      source:true,
      sourceIndex:index,
      mat:String(item.mat||item.matBase||item.material||'').trim(),
      descricao:String(item.descricaoDetalhada||item.descricao||item.obs||'').trim(),
      unidade:String(item.unidade||'kg'),
      quantidade:amount,
      pesoBruto:itemGross(item),
      preco:Number(item.preco||0)||0
    };
  }).filter(function(item){return item.mat||item.quantidade>0;});
}

function isoDate(value){
  const date=String(value||'').trim();
  if(/^\d{4}-\d{2}-\d{2}$/.test(date))return date;
  const match=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date);
  return match?match[3]+'-'+match[2]+'-'+match[1]:today();
}
async function purchaseDetachAdvance(ticketNo,adtCod,expected){
  const current=global.firebase?.auth?.()?.currentUser;
  if(!current||typeof current.getIdToken!=='function')throw new Error('Sessão expirada. Entre novamente.');
  const operationId=global.crypto?.randomUUID?.()||('00000000-0000-4000-8000-'+String(Date.now()).padStart(12,'0').slice(-12));
  const payload=JSON.stringify({operationId,ticketNo,adtCod,expected:expected||undefined});
  let response=null,result={},networkError=null;
  for(let attempt=1;attempt<=3;attempt++){
    networkError=null;
    try{
      const token=await current.getIdToken();
      response=await fetch('/api/finance/purchase-advance-detach',{method:'POST',credentials:'same-origin',cache:'no-store',
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:payload});
      result=await response.json().catch(()=>({}));
    }catch(error){networkError=error;response=null;result={};}
    const transient=networkError||(response&&([502,503,504].includes(response.status)||(response.status===409&&result.code==='EDIT_IN_PROGRESS')));
    if(!transient||attempt===3)break;
    await new Promise(function(resolve){setTimeout(resolve,attempt*1500);});
  }
  if(networkError)throw new Error('Sem resposta do servidor. Confira o pedido no Histórico antes de repetir.');
  if(!response.ok){const error=new Error(result.message||'O servidor não confirmou a retirada do adiantamento.');error.code=result.code;throw error;}
  if(!result.ticket||String(result.ticket.ticket||ticketNo)!==String(ticketNo))throw new Error('A resposta do servidor não confirmou o pedido.');
  TICKETS_DB[ticketNo]=result.ticket;
  try{if(typeof _ticketsSnapJSON!=='undefined')_ticketsSnapJSON[ticketNo]=JSON.stringify(result.ticket);}catch(e){}
  if(result.advances&&result.fornCod&&typeof ADT_POR_FORN!=='undefined')ADT_POR_FORN[result.fornCod]=Array.isArray(result.advances)?result.advances:Object.values(result.advances);
  if(result.payable&&result.payable.id&&typeof CONTAS_PAGAR!=='undefined'){
    const index=CONTAS_PAGAR.findIndex(function(row){return String(row?.id||'')===String(result.payable.id);});
    if(index>=0)CONTAS_PAGAR[index]=result.payable;else CONTAS_PAGAR.push(result.payable);
  }
  try{if(typeof registrarHistorico==='function')registrarHistorico('Compra de Sucata','Adiantamento retirado da compra',adtCod+' — R$ '+money(result.valor)+' voltou para o adiantamento; saldo a pagar do pedido '+ticketNo+' agora R$ '+money(result.ticket.saldoPagar),null,{ticket:ticketNo,adtCod:adtCod});}catch(e){}
  ['renderTickets','renderAdiantamentos','renderContasPagar','renderDashboard','renderFluxo'].forEach(function(name){try{if(typeof global[name]==='function')global[name]();}catch(e){}});
  return result;
}
global.erpPurchaseDetachAdvance=purchaseDetachAdvance;
global.phase4PurchaseDetachAdvance=async function(adtCod){
  const body=document.getElementById('cs-lanc-body');
  const state=body?currentState(body):null;
  if(!state?.editKey)return;
  const row=(state.appliedAdvances||[]).find(function(a){return a.cod===adtCod;});
  if(!row)return;
  const key=String(state.editKey);
  const before=await saveBeforeFinanceAction(body,'tirar o adiantamento');
  if(!before.ok)return;
  const ticket=before.saved?Object.assign({},tickets()[key]||{}):(state.ticketSnapshot?JSON.parse(state.ticketSnapshot):{});
  const message='Tirar o adiantamento '+adtCod+' do pedido '+state.orderNumber+'?\n\n'+
    '• R$ '+money(row.valor)+' voltam a ficar disponíveis no adiantamento (ele pode ser usado em outra compra ou excluído).\n'+
    '• O saldo a pagar deste pedido aumenta R$ '+money(row.valor)+' e a conta em Contas a Pagar acompanha.';
  if(!confirm(message)){if(before.saved)await global.phase4PurchaseEditTicket(key);return;}
  try{
    await purchaseDetachAdvance(key,adtCod,{adiantamento:ticket.adiantamento,saldoPagar:ticket.saldoPagar,totalGeral:ticket.totalGeral});
    try{showToast('R$ '+money(row.valor)+' voltou para o adiantamento '+adtCod+'. O saldo a pagar do pedido foi atualizado.','success',8000);}catch(e){}
    await global.phase4PurchaseEditTicket(key);
  }catch(error){
    try{showToast(error.message||'Não foi possível tirar o adiantamento.','error',9000);}catch(e){}
    if(before.saved)await global.phase4PurchaseEditTicket(key);
  }
};
function stateForExistingTicket(key,cloudTicket){
  const ticket=cloudTicket||tickets()[key];if(!ticket)return null;
  const supplier=supplierForTicket(ticket);
  if(!supplier)throw new Error('O fornecedor deste pedido ('+(String(ticket.fornecedor||ticket.fornecedorNome||ticket.forn||'').trim()||'sem nome')+') não está ativo no cadastro. Reative-o em Fornecedores para editar o pedido.');
  const po=ticket.pedidoCompra||{};
  const items=ticketItemsForOrder(ticket);
  items.forEach(function(item,index){
    item.source=false;item.originalIndex=index;
    item.ident=String(ticket.itens?.[index]?.ident||'');
    item.codigo=String(ticket.itens?.[index]?.codigo||'');
  });
  return {
    editKey:key,cloudSnapshot:cloudTicket?purchaseStableSnapshot(cloudTicket):'',
    ticketSnapshot:cloudTicket?JSON.stringify(cloudTicket):'',
    supplierName:supplier.nome,supplierCode:supplier.cod||'',
    items:items.length?items:[newItem()],
    discount:Number(ticket.descontoCompra??po.desconto??0)||0,
    freight:Number(ticket.freteCompra??po.frete??0)||0,
    orderNumber:String(ticket.ticket||key||ticket.numeroPedido||po.numero),
    purchaseOrder:String(ticket.ordemCompra||po.ordemCompra||''),
    purchaseDate:isoDate(ticket.dataCompra||po.dataCompra||ticket.data),
    dueDate:isoDate(ticket.vencimentoSaldo||po.vencimentoSaldo||ticket.data),
    sourceTicketKeys:[],adts:[],cheques:[],previousCredit:0,
    appliedAdvance:Number(ticket.adiantamento||0)||0,
    appliedAdvances:Number(ticket.reciboFinanceiro?.versao)===2?(ticket.reciboFinanceiro?.adiantamentos||[]).filter(function(row){return Number(row?.valorAplicado||0)>0;}).map(function(row){return {cod:String(row.cod||''),valor:Number(row.valorAplicado||0),data:String(row.data||''),forma:String(row.forma||'')};}):[],
    advanceRefundable:Number(ticket.reciboFinanceiro?.versao)===2&&
      (ticket.reciboFinanceiro?.adiantamentos||[]).some(function(row){return Number(row?.valorAplicado||0)>0;})&&
      !(ticket.reciboFinanceiro?.cheques||[]).some(function(row){return Number(row?.valorAplicado||0)>0;})&&
      !(Number(ticket.creditoFornecedorAplicado||0)>0),
    originalBalance:Number(ticket.saldoPagar||0),
    originalTotal:Number(ticket.totalGeral||0)||0,
    installments:(Array.isArray(ticket.parcelas)&&ticket.parcelas.length
      ?ticket.parcelas
      :(Number(ticket.saldoPagar||0)>0.005?[{vencimento:ticket.vencimentoSaldo||po.vencimentoSaldo||ticket.data,valor:Number(ticket.saldoPagar||0),forma:'',obs:''}]:[]))
      .map(function(row){return {date:isoDate(row?.vencimento),value:Math.round(Number(row?.valor||0)*100)/100,form:String(row?.forma||''),obs:String(row?.obs||'')};}),
    installmentsMulti:Array.isArray(ticket.parcelas)&&ticket.parcelas.length>1,
    installmentsLocked:Number(ticket.saldoPagar||0)<=0.005||(typeof CONTAS_PAGAR!=='undefined'&&Array.isArray(CONTAS_PAGAR)?CONTAS_PAGAR:[]).some(function(cp){
      return cp&&String(cp.ticket||'').trim()===String(ticket.ticket||key)&&(String(cp.status||'').toLowerCase()==='pago'||
        (Array.isArray(cp.pagamentos)&&cp.pagamentos.length>0)||Number(cp.valorPago||0)>0||Number(cp.adtCompensado||0)>0);
    }),
    paymentCondition:'',
    originalSupplierCode:supplier.cod||'',
    supplierLocked:Number(ticket.saldoPagar||0)<=0.005||Number(ticket.adiantamento||0)>0||Number(ticket.creditoFornecedorAplicado||0)>0||
      Boolean((ticket.reciboFinanceiro?.adiantamentos||[]).length||(ticket.reciboFinanceiro?.cheques||[]).length||(ticket.reciboFinanceiro?.creditos||[]).length)||
      (typeof CONTAS_PAGAR!=='undefined'&&Array.isArray(CONTAS_PAGAR)?CONTAS_PAGAR:[]).some(function(cp){
        return cp&&String(cp.ticket||'').trim()===String(ticket.ticket||key)&&(String(cp.status||'').toLowerCase()==='pago'||
          (Array.isArray(cp.pagamentos)&&cp.pagamentos.length>0)||Number(cp.valorPago||0)>0||Number(cp.adtCompensado||0)>0);
      }),
    legacyExtra:Math.round(((Number(ticket.totalGeral||0)||0)-
      ((ticket.itens||[]).reduce(function(sum,i){return sum+itemNet(i)*Number(i.preco||0);},0)-
      (Number(ticket.descontoCompra??po.desconto??0)||0)+(Number(ticket.freteCompra??po.frete??0)||0)))*100)/100,
    notes:String(ticket.observacoesPedido||po.observacoes||'')
  };
}
global.phase4PurchaseEditTicket=async function(ticketRef){
  const ref=String(ticketRef||'').trim();
  const entry=tickets()[ref]?[ref,tickets()[ref]]:Object.entries(tickets()).find(function(e){return String(e[1]?.ticket||'')===ref;});
  if(!entry){try{showToast('Pedido não encontrado.','error');}catch(e){}return;}
  if(entry[1].status==='Aguard. Preço'||entry[1]._balSessao||entry[1]._rodEntrada){
    try{showToast('Finalize primeiro a pesagem antes de editar o pedido.','error');}catch(e){}return;
  }
  let state;
  try{
    const local=entry[1]||{};
    const differs=function(value){
      return !value||['totalGeral','saldoPagar','status'].some(function(field){return !purchaseSameValue(value[field],local[field]);});
    };
    let remote=await purchaseCloudRef(entry[0]).once('value');
    for(let attempt=0;attempt<4&&differs(remote?.val?.());attempt++){
      await new Promise(function(resolve){setTimeout(resolve,350);});
      remote=await purchaseCloudRef(entry[0]).once('value');
    }
    const confirmed=remote?.val?.();
    if(!confirmed||typeof confirmed!=='object')throw new Error('Pedido não encontrado na nuvem. Nenhuma edição foi iniciada.');
    if(confirmed.status==='Aguard. Preço'||confirmed._balSessao||confirmed._rodEntrada)throw new Error('Finalize a pesagem antes de editar este pedido.');
    state=stateForExistingTicket(entry[0],confirmed);
    state.originalInstallmentKey=installmentKey(state.installments);
  }catch(e){try{showToast(e.message||'Não foi possível consultar o pedido no Firebase.','error',7500);}catch(_){}return;}
  manualMode=false;
  if(typeof global.csTab==='function')global.csTab('lancamento');
  setTimeout(function(){
    const body=document.getElementById('cs-lanc-body');if(!body)return;
    const select=document.getElementById('cs-lanc-forn');if(select)select.value=state.supplierName;
    body.dataset.fornCod=state.supplierCode;
    body.dataset.itensData=JSON.stringify([]);
    body.dataset.ticketKeys='[]';body.dataset.adtsData='[]';body.dataset.cheqsData='[]';
    body.dataset.saldoAnterior='0';
    storeState(body,state);
    render(body);
    try{const shown=readEditForm(currentState(body));shown.openSignature=editFormSignature(shown);storeState(body,shown);}catch(e){}
    const sup=document.getElementById('phase4-po-supplier');if(sup&&state.supplierLocked){sup.readOnly=true;sup.title='Compra com adiantamento, cheque ou pagamento: o fornecedor não pode ser trocado';}
    try{document.getElementById('cst-lancamento')?.scrollIntoView({block:'start',behavior:'smooth'});}catch(e){}
  },0);
};
function saveEditedTicket(state,totals){
  const ticket=state.ticketSnapshot?JSON.parse(state.ticketSnapshot):null;
  if(!ticket)throw new Error('O pedido não existe mais. Atualize o histórico.');
  const oldTotal=Number(ticket.totalGeral||0);
  if(Math.abs(oldTotal-Number(state.originalTotal||0))>0.01 || Math.abs(Number(ticket.saldoPagar||0)-Number(state.originalBalance||0))>0.01)
    throw new Error('O pedido foi alterado por outra operação. Reabra-o para editar os valores atuais.');
  if(totals.balance< -0.005 && Number(state.originalBalance||0)>=-0.005 && Number(state.appliedAdvance||0)<=0)
    throw new Error(purchaseLaterPayments(state.editKey).length&&tickets()[state.editKey]?._purchaseOperationId
      ?'O total editado ficou R$ '+money(Math.abs(totals.balance))+' abaixo do que já foi pago ou compensado. No quadro Pagamento, clique em "Desfazer" no pagamento ou compensação e salve de novo.'
      :'O total editado ficou abaixo de pagamento já registrado. Desfaça o pagamento no 🕒 Histórico de pagamentos da conta em Contas a Pagar (filtro "Quitadas") e salve de novo.');
  const supplier=supplierByName(state.supplierName);
  if(!supplier||String(supplier.cod||'')!==String(state.supplierCode||''))throw new Error('Fornecedor do pedido divergente.');
  if(state.originalSupplierCode&&String(state.originalSupplierCode)!==String(supplier.cod||'')){
    ticket.fornecedor=supplier.nome;ticket.fornecedorNome=supplier.nome;ticket.fornecedorCod=supplier.cod||'';
    if(ticket.fornCod!=null)ticket.fornCod=supplier.cod||'';
  }
  const items=(state.items||[]).filter(function(item){return String(item.mat||'').trim()&&Number(item.quantidade||0)>0;});
  if(!items.length)throw new Error('Inclua pelo menos um material com quantidade.');
  const oldItems=(ticket.itens||[]).slice();
  const oldPurchaseDay=isoDay(ticket.dataCompra||ticket.pedidoCompra?.dataCompra||ticket.data);
  ticket.itens=items.map(function(item){
    const original=Number.isInteger(item.originalIndex)?(oldItems[item.originalIndex]||{}):{};
    const quantity=Number(item.quantidade),price=Number(item.preco);
    return Object.assign({},original,{
      mat:String(item.mat).trim().toUpperCase(),matBase:String(item.mat).trim().toUpperCase(),
      ident:String(item.ident||original.ident||''),
      descricaoDetalhada:String(item.descricao||'').trim(),obs:String(item.descricao||'').trim(),
      unidade:'kg',quantidade:quantity,pesoBruto:Number(item.pesoBruto||quantity),pesoLiq:quantity,
      preco:price,subtotal:Math.round(quantity*price*100)/100,total:Math.round(quantity*price*100)/100
    });
  });
  ticket.totalProdutos=totals.productTotal;
  ticket.totalGeral=totals.total;
  ticket.totalKg=items.reduce(function(sum,item){return sum+Number(item.quantidade||0);},0);
  ticket.descontoCompra=state.discount;
  ticket.freteCompra=state.freight;
  ticket.numeroPedido=String(ticket.ticket||state.editKey);
  ticket.ordemCompra=state.purchaseOrder;
  ticket.dataCompra=state.purchaseDate;
  if(state.purchaseDate&&isoDay(state.purchaseDate)!==oldPurchaseDay)
    ticket.data=/^\d{2}\/\d{2}\/\d{4}$/.test(String(ticket.data||''))?dateBR(state.purchaseDate):state.purchaseDate;
  ticket.vencimentoSaldo=state.dueDate;
  ticket.observacoesPedido=String(state.notes||'').trim();
  ticket.saldoPagar=totals.balance;
  ticket.status=totals.balance<=0.005?'Pago':ticket.status==='Parcial'||purchaseLaterPayments(state.editKey).length?'Parcial':'Pendente';
  if(Array.isArray(state.installmentPlan)){
    if(state.installmentPlan.length)ticket.parcelas=state.installmentPlan;
    else delete ticket.parcelas;
  }
  ticket.pedidoCompra=Object.assign({},ticket.pedidoCompra||{}, {
    numero:ticket.numeroPedido,ordemCompra:state.purchaseOrder,dataCompra:state.purchaseDate,
    vencimentoSaldo:state.dueDate,observacoes:ticket.observacoesPedido,
    desconto:state.discount,frete:state.freight,totalProdutos:totals.productTotal,totalPedido:totals.total
  });
  return ticket;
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
function afterConfirmedPurchaseEdit(ticket,state,totals){
  try{registerPurchaseMaterials(ticket);}catch(e){}
  try{if(typeof registrarHistorico==='function')registrarHistorico('Compra de Sucata','Pedido editado',String(ticket.ticket||state.editKey),ticket,{ticket:ticket.ticket||state.editKey});}catch(e){}
  ['renderTickets','renderContasPagar','renderEstoque','renderDashboard','renderFluxo'].forEach(function(name){try{if(typeof global[name]==='function')global[name]();}catch(e){}});
}
function stateForSourceTicket(ticketKey){
  const t=tickets()[ticketKey];if(!t)return null;
  const supplier=supplierForTicket(t);
  if(!supplier)return null;
  const fin=financialData(null,supplier.cod||'',[ticketKey]);
  let items=ticketItemsForOrder(t);
  fillTablePrices({supplierCode:supplier.cod||'',items});
  if(!items.length)items=[newItem()];
  let number='';try{number=typeof getNextTicketId==='function'?getNextTicketId():'';}catch(e){}
  return {supplierName:supplier.nome,supplierCode:supplier.cod||'',items,discount:0,freight:0,orderNumber:number,purchaseOrder:'',purchaseDate:today(),dueDate:today(),sourceTicketKeys:[ticketKey],adts:fin.adts,cheques:fin.cheques,previousCredit:fin.balance,creditSource:fin.creditSource||'',creditIssues:fin.issues||[],notes:''};
}
global.phase4OpenTicketForPurchase=function(ticketKey){
  const key=String(ticketKey||'').trim();
  const t=tickets()[key];
  if(!t){try{showToast('Pesagem não encontrada.','error');}catch(e){}return;}
  const duplicate=existingPurchaseForSources([key]);
  if(duplicate){try{showToast('Esta pesagem já virou o pedido '+String(duplicate[1]?.ticket||duplicate[0])+'.','info',6000);}catch(e){}if(typeof global.csTab==='function')global.csTab('historico');return;}
  if(t.tipo==='venda'){try{showToast('Esta é uma pesagem de venda. Ela fecha na tela Vendas, em "Pesagens a fechar".','info',8000);}catch(e){}return;}
  if(t.status!=='Aguard. Preço'||!t._balFinalizado||t._balSessao||t._rodEntrada){try{showToast('Esta pesagem não está aguardando fechamento.','error',6000);}catch(e){}return;}
  const state=stateForSourceTicket(key);
  if(!state){try{showToast('Fornecedor da pesagem não foi encontrado no cadastro.','error',6000);}catch(e){}return;}
  manualMode=false;activeSourceTicketKey=key;
  if(typeof global.csTab==='function')global.csTab('lancamento');
  setTimeout(function(){
    const body=document.getElementById('cs-lanc-body');if(!body)return;
    const select=document.getElementById('cs-lanc-forn');if(select)select.value=state.supplierName;
    body.dataset.itensData=JSON.stringify(state.items.map(function(i){return {mat:i.mat,matBase:i.mat,ident:'',descricaoDetalhada:i.descricao,obs:i.descricao,pesoBruto:i.pesoBruto,pesoLiq:i.quantidade,preco:i.preco};}));
    body.dataset.ticketKeys=JSON.stringify([key]);
    body.dataset.fornCod=state.supplierCode;
    body.dataset.adtsData=JSON.stringify(state.adts||[]);
    body.dataset.cheqsData=JSON.stringify(state.cheques||[]);
    body.dataset.saldoAnterior=String(Number(state.previousCredit||0));
    storeState(body,state);
    render(body);
  },0);
};
function pendingPurchaseTickets(){
  return Object.entries(tickets()).filter(function(entry){const t=entry[1]||{};return t._balFinalizado&&t.status==='Aguard. Preço'&&!t._balSessao&&!t._rodEntrada&&t.tipo!=='venda';}).sort(function(a,b){return String(b[1]?.data||'').localeCompare(String(a[1]?.data||''))||String(b[1]?.ticket||b[0]).localeCompare(String(a[1]?.ticket||a[0]));});
}
function renderPendingQueue(){
  const host=document.getElementById('cs-pesagens-list');if(!host)return;
  const rows=pendingPurchaseTickets();
  if(!rows.length){host.innerHTML='<div class="phase4-pending-empty"><b>✅ Nenhuma pesagem aguardando fechamento.</b><span>Quando uma pesagem for concluída na Balança Rodoviária/Balanceiro, ela aparecerá aqui até virar um pedido de compra.</span></div>';return;}
  host.innerHTML='<div class="phase4-pending-intro"><b>Pesagens a fechar</b><span>Cada linha é uma pesagem concluída que ainda precisa de preço e fechamento financeiro.</span></div><div class="phase4-pending-grid">'+rows.map(function(entry){
    const key=entry[0],t=entry[1];
    const its=ticketItemsForOrder(t);
    const kgTotal=its.reduce(function(sum,item){return sum+Number(item.quantidade||0);},0)||Number(t.totalKg||0);
    const date=String(t.data||'').includes('-')?String(t.data).split('-').reverse().join('/'):String(t.data||'—');
    return '<article class="phase4-pending-card"><div class="phase4-pending-ticket"><b>'+esc(t.ticket||key)+'</b><span>'+esc(date)+'</span></div><div class="phase4-pending-main"><strong>'+esc(t.fornecedor||t.fornecedorNome||t.forn||'Fornecedor')+'</strong><span>'+esc(its.map(function(i){return i.mat;}).filter(Boolean).join(', ')||'Material não informado')+'</span></div><div class="phase4-pending-weight"><b>'+qty(kgTotal)+' kg</b><span>líquido</span></div><div class="phase4-pending-actions"><button type="button" class="phase4-po-outline" onclick="csAbrirImpureza(\''+esc(key)+'\')">✏️ Impureza</button><button type="button" class="phase4-po-save" onclick="phase4OpenTicketForPurchase(\''+esc(key)+'\')">Abrir pedido →</button></div></article>';
  }).join('')+'</div>';
}
const legacyRenderPending=global.csRenderPesagens;
global.csRenderPesagens=function(){
  try{return renderPendingQueue();}catch(error){console.warn('[purchase-order] fila de pesagens',error);if(typeof legacyRenderPending==='function')return legacyRenderPending.apply(this,arguments);}
};
function renderFromLegacy(forceName){
  const body=document.getElementById('cs-lanc-body');if(!body)return;
  let state=currentState(body);
  const name=String(forceName||document.getElementById('cs-lanc-forn')?.value||state.supplierName||'').trim();
  const supplier=supplierByName(name);
  if(supplier){
    const fin=financialData(body,supplier.cod);
    state.supplierName=supplier.nome;
    state.supplierCode=supplier.cod||'';
    state.adts=fin.adts;
    state.cheques=fin.cheques;
    state.previousCredit=fin.balance;
    const loaded=sourceItems(body);
    if(loaded.length)state.items=loaded;
    else if(!state.items?.length)state.items=[newItem()];
    fillTablePrices(state);
    state.sourceTicketKeys=jsonDataset(body,'ticketKeys',state.sourceTicketKeys||[]);
    state.notes=String(state.notes||'');
  }
  if(!state.items?.length)state.items=[newItem()];
  storeState(body,state);
  render(body);
}
if(typeof legacy.loadSupplier==='function'){
  global.csCarregarForn=function(forceName){
    const bodyBefore=document.getElementById('cs-lanc-body');
    if(bodyBefore){
      delete bodyBefore.dataset.phase4Order;
      delete bodyBefore.dataset.itensData;
      delete bodyBefore.dataset.ticketKeys;
      delete bodyBefore.dataset.adtsData;
      delete bodyBefore.dataset.cheqsData;
      delete bodyBefore.dataset.saldoAnterior;
      delete bodyBefore.dataset.fornCod;
      delete bodyBefore.dataset.itensCount;
      delete bodyBefore.dataset.adtCount;
      delete bodyBefore.dataset.cheqsCount;
    }
    const result=legacy.loadSupplier.apply(this,arguments);
    setTimeout(function(){
      const body=document.getElementById('cs-lanc-body');
      if(!body)return;
      delete body.dataset.phase4Order;
      renderFromLegacy(forceName);
    },1);
    return result;
  };
}
if(typeof legacy.tab==='function'){
  global.csTab=function(tab){
    const result=legacy.tab.apply(this,arguments);
    if(tab==='lancamento'){
      setTimeout(function(){
        const body=document.getElementById('cs-lanc-body');
        if(!body)return;
        if(!body.querySelector('.phase4-po')){
          if(!body.dataset.phase4Order){
            const state=currentState(body);
            state.items=sourceItems(body);
            if(!state.items.length)state.items=[newItem()];
            storeState(body,state);
          }
          render(body);
        }else{
          const state=currentState(body);
          if(!state.editKey&&state.supplierCode){
            const fresh=financialData(body,state.supplierCode);
            const signature=function(items){return JSON.stringify((items||[]).map(function(i){return [i.cod||i.id||i.num,i.valor,i.status];}));};
            if(signature(fresh.adts)!==signature(state.adts)||signature(fresh.cheques)!==signature(state.cheques)||Math.abs(fresh.balance-Number(state.previousCredit||0))>0.005||JSON.stringify(fresh.issues||[])!==JSON.stringify(state.creditIssues||[])){
              global.phase4PurchaseRecalc();
              global.phase4PurchaseSyncMeta();
              state.adts=fresh.adts;
              state.cheques=fresh.cheques;
              state.previousCredit=fresh.balance;
              state.creditSource=fresh.creditSource||'';
              state.creditIssues=fresh.issues||[];
              storeState(body,state);
              render(body);
            }
          }
        }
      },0);
    }
    return result;
  };
}
if(typeof legacy.openModal==='function'){
  global.om=function(type){
    if(type==='compra'){
      manualMode=true;
      if(typeof global.csTab==='function')global.csTab('lancamento');
      setTimeout(function(){
        const select=document.getElementById('cs-lanc-forn');
        if(select)select.value='';
        const body=document.getElementById('cs-lanc-body');
        if(!body)return;
        const state={
          supplierName:'',
          supplierCode:'',
          items:[newItem()],
          discount:0,
          freight:0,
          orderNumber:(function(){try{return typeof getNextTicketId==='function'?getNextTicketId():'';}catch(e){return '';}})(),
          purchaseOrder:'',
          purchaseDate:today(),
          dueDate:today(),
          sourceTicketKeys:[],
          adts:[],
          cheques:[],
          previousCredit:0,
          notes:''
        };
        storeState(body,state);
        render(body);
      },0);
      return;
    }
    return legacy.openModal.apply(this,arguments);
  };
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
function supplierInfo(ticket){
  try{
    return (FORNECEDORES||[]).find(function(f){
      return String(f.cod||'')===String(ticket.fornecedorCod||'')||String(f.nome||'').trim()===String(ticket.fornecedor||ticket.fornecedorNome||'').trim();
    })||{};
  }catch(e){return {};}
}
function dateBR(value){
  const raw=String(value||'').trim();if(!raw)return '—';
  if(/^\d{4}-\d{2}-\d{2}$/.test(raw))return raw.split('-').reverse().join('/');
  try{return typeof fmtDate==='function'?(fmtDate(raw)||raw):raw;}catch(e){return raw;}
}
function daysBetween(a,b){
  try{const da=new Date(String(a||'')+'T12:00:00'),db=new Date(String(b||'')+'T12:00:00');if(Number.isNaN(+da)||Number.isNaN(+db))return 0;return Math.max(0,Math.round((db-da)/86400000));}catch(e){return 0;}
}
function companyLogoSrc(){
  try{
    const base=typeof window!=='undefined'&&window.location&&window.location.href?window.location.href:'http://localhost/';
    return new URL('assets/branding/manuela-metais-logo.webp',base).href;
  }catch(e){
    return 'assets/branding/manuela-metais-logo.webp';
  }
}
function printPaymentForm(row){
  if(row.kind==='Cheque')return row.ref?'Cheque nº '+row.ref:'Cheque';
  return String(row.method||'').trim()||'—';
}
function printInstallmentAccount(ticketNo,index,count){
  const id=count>1?'CPPO_'+ticketNo+'-'+(index+1):'CPPO_'+ticketNo;
  try{
    return (Array.isArray(CONTAS_PAGAR)?CONTAS_PAGAR:[]).find(function(cp){return cp&&String(cp.id||'')===id;})||null;
  }catch(e){return null;}
}
function printInstallmentPaid(ticketNo,index,count){
  const account=printInstallmentAccount(ticketNo,index,count);
  return Boolean(account)&&String(account.status||'').toLowerCase()==='pago';
}
function printInstallmentStatus(ticketNo,index,count){
  const account=printInstallmentAccount(ticketNo,index,count);
  if(!account)return '';
  if(String(account.status||'').toLowerCase()==='pago')return 'Paga';
  const settled=toCents(account.valorPago)+toCents(account.adtCompensado);
  if(settled<=0)return '';
  return 'Abatido R$ '+money(settled/100)+' · resta R$ '+money(toCents(account.valor)/100);
}
function printAppliedAdvances(key,ticket,advance){
  const ticketNo=String(ticket.ticket||key||'').trim();
  const supplierCode=String(ticket.fornecedorCod||ticket.fornCod||'').trim();
  const appliedLimit=Math.max(0,Math.round(Number(advance||0)*100));
  const candidates=[];
  const unique=new Set();
  function take(kind,ref,date,method,amount,identity,original,pending){
    const cents=Math.round(Number(amount||0)*100);
    if(!Number.isSafeInteger(cents)||cents<=0)return;
    const id=identity||kind+':'+String(ref||'')+':'+String(date||'');
    if(unique.has(id))return;
    unique.add(id);
    const originalCents=Math.round(Number(original||0)*100);
    const pendingCents=pending==null||pending===''?null:Math.round(Number(pending)*100);
    candidates.push({kind,ref:String(ref||''),date:String(date||''),method:String(method||''),cents,
      originalCents:Number.isSafeInteger(originalCents)&&originalCents>=cents?originalCents:cents,
      pendingCents:Number.isSafeInteger(pendingCents)&&pendingCents>=0?pendingCents:null});
  }
  const snap=ticket.reciboFinanceiro;
  if(snap&&typeof snap==='object'){
    for(const a of (Array.isArray(snap.adiantamentos)?snap.adiantamentos:[])){
      if(!a)continue;
      take('Adiantamento',a.cod,a.data,String(a.forma||''),a.valorAplicado,
        a.cod?'ADT:'+String(a.cod):'SNAP-ADT:'+candidates.length,a.valorOriginal,a.valorPendente);
    }
    for(const c of (Array.isArray(snap.cheques)?snap.cheques:[])){
      if(!c)continue;
      take('Cheque',c.num||c.numero||'',c.bomPara,'',c.valorAplicado,
        c.id?'CHQ:'+String(c.id):'SNAP-CHQ:'+candidates.length,c.valorOriginal,c.valorPendente==null?0:c.valorPendente);
    }
  }
  try{
    const rows=typeof ADT_POR_FORN!=='undefined'&&supplierCode?(ADT_POR_FORN[supplierCode]||[]):[];
    for(const a of rows){
      if(!a||String(a.ticket||'').trim()!==ticketNo||String(a.status||'').trim().toLowerCase()!=='quitado')continue;
      take('Adiantamento',a.cod,a.data,String(a.forma||''),a.valor,
        a.cod?'ADT:'+String(a.cod):'LIVE-ADT:'+candidates.length,a.valorOriginal??a.valor);
    }
  }catch(e){}
  try{
    const rows=typeof CHEQUES_POR_FORN!=='undefined'&&supplierCode?(CHEQUES_POR_FORN[supplierCode]||[]):[];
    for(const c of rows){
      if(!c||![c._aplicadoTicket,c.vinculo,c.ticket].some(function(value){return String(value||'').trim()===ticketNo;}))continue;
      take('Cheque',c.num||c.numero||'',c.bomPara||c.data,'',c.valor,
        c.id?'CHQ:'+String(c.id):'LIVE-CHQ:'+candidates.length);
    }
  }catch(e){}
  let remaining=appliedLimit;
  const rows=[];
  for(const c of candidates){
    if(remaining<=0)break;
    const used=Math.min(remaining,c.cents);
    if(used>0)rows.push({...c,amount:used/100,original:c.originalCents/100,
      usedBeforeCents:c.pendingCents==null||used!==c.cents?null:Math.max(0,c.originalCents-c.cents-c.pendingCents)});
    remaining-=used;
  }
  if(remaining>0){
    rows.push({kind:'Outros abatimentos aplicados',ref:'',date:'',method:'',amount:remaining/100,original:null});
  }
  return rows;
}
function printAdvanceUsesDetailed(payment){
  if(!payment||!Array.isArray(payment.adtUsos)||!payment.adtUsos.length)return false;
  const used=payment.adtUsos.reduce(function(sum,use){return sum+Math.round(Number(use&&use.valor||0)*100);},0);
  return used>0&&Math.abs(used-Math.round(Number(payment.adt||0)*100))<=1;
}
function printAdvanceUsedElsewhereAmount(code,ticketNo,day){
  if(!code)return 0;
  let cents=0;
  const all=tickets();
  for(const k of Object.keys(all)){
    const t=all[k];
    const no=String(t&&t.ticket||k).trim();
    if(!t||no===ticketNo)continue;
    const tDay=isoDay(t.dataCompra||t.pedidoCompra?.dataCompra||t.data);
    if(day&&tDay&&tDay>day)continue;
    (t.reciboFinanceiro?.adiantamentos||[]).forEach(function(a){if(a&&String(a.cod||'')===code)cents+=Math.round(Number(a.valorAplicado||0)*100);});
  }
  try{
    for(const cp of (CONTAS_PAGAR||[])){
      if(!cp||String(cp.ticket||'').trim()===ticketNo)continue;
      for(const p of (Array.isArray(cp.pagamentos)?cp.pagamentos:[])){
        if(!p||!Array.isArray(p.adtUsos))continue;
        const pDay=isoDay(p.data);
        if(day&&pDay&&pDay>day)continue;
        p.adtUsos.forEach(function(use){if(use&&String(use.cod||'')===code)cents+=Math.round(Number(use.valor||0)*100);});
      }
    }
  }catch(e){}
  return cents/100;
}
function printAdvanceUsedElsewhere(code,ticketNo,day){
  if(!code)return false;
  const all=tickets();
  for(const k of Object.keys(all)){
    const t=all[k];
    const no=String(t&&t.ticket||k).trim();
    if(!t||no===ticketNo)continue;
    const tDay=isoDay(t.dataCompra||t.pedidoCompra?.dataCompra||t.data);
    if(day&&tDay&&tDay>day)continue;
    if((t.reciboFinanceiro?.adiantamentos||[]).some(function(a){return a&&String(a.cod||'')===code&&Number(a.valorAplicado||0)>0.005;}))return true;
  }
  try{
    for(const cp of (CONTAS_PAGAR||[])){
      if(!cp||String(cp.ticket||'').trim()===ticketNo)continue;
      for(const p of (Array.isArray(cp.pagamentos)?cp.pagamentos:[])){
        if(!p||!Array.isArray(p.adtUsos))continue;
        const pDay=isoDay(p.data);
        if(day&&pDay&&pDay>day)continue;
        if(p.adtUsos.some(function(use){return use&&String(use.cod||'')===code;}))return true;
      }
    }
  }catch(e){}
  return false;
}
function printLaterAdvanceRows(key,ticket){
  const ticketNo=String(ticket.ticket||key||'').trim();
  const supplier=String(ticket.fornecedorCod||ticket.fornCod||'').trim();
  let ledger=[],linked=[];
  try{ledger=(ADT_POR_FORN[supplier]||[]).filter(Boolean);}catch(e){}
  try{linked=(CONTAS_PAGAR||[]).filter(function(cp){return cp&&String(cp.ticket||'').trim()===ticketNo;});}catch(e){}
  const rows=[];
  linked.forEach(function(cp){
    (Array.isArray(cp.pagamentos)?cp.pagamentos:[]).forEach(function(payment){
      if(!printAdvanceUsesDetailed(payment))return;
      payment.adtUsos.forEach(function(use){
        const cents=Math.round(Number(use&&use.valor||0)*100);
        if(!(cents>0))return;
        const code=String(use.cod||'');
        const record=ledger.find(function(a){return String(a.cod||'')===code&&a.origem!=='compensacao_cp';})||{};
        const original=Math.max(Number(record.valorOriginal||0)||(Number(record.valor||0)+Number(record.valorCompensado||0)),cents/100);
        const before=Math.round((original-printAdvanceUsedElsewhereAmount(code,ticketNo,isoDay(payment.data)))*100)/100;
        rows.push({kind:'Adiantamento',ref:code,date:String(record.data||''),method:String(record.forma||''),
          amount:cents/100,original:original,available:Math.max(cents/100,before),later:true,usedOn:String(payment.data||''),
          usedElsewhere:printAdvanceUsedElsewhere(code,ticketNo,isoDay(payment.data))});
      });
    });
  });
  return rows;
}
function printCarriedCutoff(key,ticket){
  const supplier=String(ticket.fornecedorCod||ticket.fornCod||'').trim();
  const number=String(ticket.ticket||key||'').trim();
  const day=isoDay(ticket.dataCompra||ticket.pedidoCompra?.dataCompra||ticket.data);
  if(!supplier||!day)return '';
  let cut='';
  const consider=function(value){const d=isoDay(value);if(d&&d<=day&&d>cut)cut=d;};
  const all=tickets();
  Object.keys(all).forEach(function(k){
    const t=all[k];
    const no=String(t&&t.ticket||k).trim();
    if(!t||k===key||no===number||String(t.tipo||'').toLowerCase()==='venda')return;
    if(String(t.fornecedorCod||t.fornCod||'').trim()!==supplier)return;
    const tDay=isoDay(t.dataCompra||t.pedidoCompra?.dataCompra||t.data);
    if(!tDay||tDay>day||(tDay===day&&no.localeCompare(number,'pt-BR',{numeric:true})>=0))return;
    const snap=t.reciboFinanceiro||{};
    const usedAtClose=Number(t.adiantamento||0)>0.005||[].concat(snap.adiantamentos||[],snap.cheques||[]).some(function(a){return a&&Number(a.valorAplicado||0)>0.005;});
    if(usedAtClose)consider(tDay);
    try{
      (CONTAS_PAGAR||[]).forEach(function(cp){
        if(!cp||String(cp.ticket||'').trim()!==no)return;
        (Array.isArray(cp.pagamentos)?cp.pagamentos:[]).forEach(function(p){if(p&&Number(p.adt||0)>0.005)consider(p.data);});
      });
    }catch(e){}
  });
  return cut;
}
function printPaymentSnapshot(key,ticket,total){
  const safe=function(value){const n=Number(value);return Number.isFinite(n)?Math.max(0,n):0;};
  const ticketNo=String(ticket.ticket||key||'').trim();
  const priorDebt=safe(ticket.saldoAnterior);
  const amountDue=safe(total)+priorDebt;
  const advance=Math.min(amountDue,safe(ticket.adiantamento));
  const recordedBalance=ticket.saldoPagar!=null?safe(ticket.saldoPagar):Math.max(0,amountDue-advance);
  let linked=[];
  try{
    if(Array.isArray(CONTAS_PAGAR))linked=CONTAS_PAGAR.filter(function(cp){
      return cp&&String(cp.ticket||'').trim()===ticketNo;
    });
  }catch(e){}
  const payments=[];
  let barter=0;
  for(const account of linked){
    if(!Array.isArray(account.pagamentos))continue;
    for(const payment of account.pagamentos){
      if(!payment)continue;
      const cash=safe(payment.valor),applied=safe(payment.adt);
      if(cash+applied<=0)continue;
      if(payment.permuta===true&&cash>0){
        barter+=cash;
        payments.push({date:String(payment.data||''),amount:cash,description:'Permuta: abatido com mercadoria',details:String(payment.obs||'').trim()===`Parcela em permuta, quitada no lançamento da compra`?'':String(payment.obs||'').trim()});
        if(applied>0)payments.push({date:String(payment.data||''),amount:applied,description:'Compensação de adiantamento',details:''});
        continue;
      }
      if(printAdvanceUsesDetailed(payment)){
        if(cash>0)payments.push({date:String(payment.data||''),amount:cash,description:'Pagamento',
          details:String(payment.formaPagamento||payment.forma||payment.metodoPagamento||'').trim()});
        continue;
      }
      payments.push({date:String(payment.data||''),amount:cash+applied,
        description:applied>0&&cash>0?'Pagamento e adiantamento':(applied>0?'Compensação de adiantamento':'Pagamento'),
        details:String(payment.formaPagamento||payment.forma||payment.metodoPagamento||'').trim()});
    }
  }
  const hasPayableChanges=linked.some(function(cp){
    return String(cp.status||'').toLowerCase()==='pago'||
      (Array.isArray(cp.pagamentos)&&cp.pagamentos.length>0)||safe(cp.valorPago)>0||safe(cp.adtCompensado)>0;
  });
  const outstanding=hasPayableChanges
    ?linked.filter(function(cp){return String(cp.status||'').toLowerCase()!=='pago';})
      .reduce(function(sum,cp){return sum+safe(cp.valor);},0)
    :recordedBalance;
  const balance=Math.max(0,Math.min(amountDue,outstanding));
  const settled=Math.max(0,Math.min(amountDue,amountDue-balance));
  barter=Math.round(barter*100)/100;
  return {priorDebt,amountDue,advance,balance,settled,barter,
    sincePurchase:Math.max(0,settled-advance),payments};
}
function supplierUnappliedAdvance(ticket){
  const code=String(ticket.fornecedorCod||ticket.fornCod||'').trim();
  let ledger=[];
  try{
    const known=ADT_POR_FORN[code];
    ledger=(Array.isArray(known)?known:Object.values(known||{})).filter(a=>a&&String(a.status||'Pendente').toLowerCase()==='pendente');
  }catch(e){}
  const amount=ledger.reduce((sum,a)=>{
    const current=Math.max(0,Number(a.valor||0));
    const original=Math.max(current,Number(a.valorOriginal||0));
    const applied=Math.max(0,Number(a.valorCompensado||0));
    return sum+Math.min(current,Math.max(0,original-applied));
  },0);
  return Math.round(amount*100)/100;
}
function printOncePerAdvance(rows,pick){
  const perAdvance=new Map();
  let cents=0;
  rows.forEach(function(row){
    const value=Math.round(Number(pick(row)||0)*100);
    const code=row.kind==='Adiantamento'?String(row.ref||'').trim():'';
    if(!code){cents+=value;return;}
    perAdvance.set(code,Math.max(perAdvance.get(code)||0,value));
  });
  perAdvance.forEach(function(value){cents+=value;});
  return cents/100;
}
function printHtml(key,ticket){
  const info=companyInfo();
  const supplier=supplierInfo(ticket);
  const po=ticket.pedidoCompra||{};
  const orderNo=String(ticket.ticket||key||ticket.numeroPedido||po.numero||'');
  const purchaseDate=ticket.dataCompra||po.dataCompra||ticket.data||'';
  const expectedDate=ticket.dataPrevista||po.dataPrevista||'';
  const dueDate=ticket.vencimentoSaldo||po.vencimentoSaldo||purchaseDate;
  const items=Array.isArray(ticket.itens)?ticket.itens:[];
  const productTotal=Number(ticket.totalProdutos!=null?ticket.totalProdutos:items.reduce(function(sum,item){
    return sum+Number(item.total!=null?item.total:Number(item.pesoLiq||item.quantidade||0)*Number(item.preco||0));
  },0));
  const discount=Number(ticket.descontoCompra||po.desconto||0);
  const freight=Number(ticket.freteCompra||po.frete||0);
  const total=Number(ticket.totalGeral!=null?ticket.totalGeral:(po.totalPedido!=null?po.totalPedido:Math.max(0,productTotal-discount+freight)));
  const finance=printPaymentSnapshot(key,ticket,total);
  const advance=finance.advance;
  const balance=finance.balance;
  const supplierCredit=supplierUnappliedAdvance(ticket);
  const sumQty=items.reduce(function(sum,item){return sum+Number(item.quantidade||item.pesoLiq||0);},0);
  const orderNotes=String(ticket.observacoesPedido||po.observacoes||'').trim();
  const supplierAddress=[supplier.rua||supplier.logradouro||'',supplier.num||supplier.numero||'',supplier.bairro||'',supplier.cidade||'',supplier.uf||''].filter(Boolean).join(', ');
  const supplierDocuments=supplier.cnpj?'CNPJ: '+supplier.cnpj:(supplier.cpf?'CPF: '+supplier.cpf:'');
  const supplierContacts=[supplier.tel||supplier.telefone||supplier.wpp||'',supplier.email||''].filter(Boolean);
  const companyContacts=[info.financeiro,info.escritorio,info.compras].filter(Boolean).join(' · ');
  const purchaseOrder=String(ticket.ordemCompra||po.ordemCompra||'').trim();
  const issued=new Date().toLocaleString('pt-BR');
  const itemRows=items.map(function(item){
    const quantity=Number(item.quantidade||item.pesoLiq||0);
    const price=Number(item.preco||0);
    const description=String(item.descricaoDetalhada||item.descricao||item.obs||'').trim();
    return '<tr><td class="item-description"><strong>'+esc(item.mat||item.matBase||'—')+'</strong>'+
      (description?'<span>'+esc(description)+'</span>':'')+'</td>'+
      '<td class="numeric">'+qty(quantity)+'</td>'+
      '<td class="numeric">'+money(price)+'</td>'+
      '<td class="numeric">'+money(quantity*price)+'</td></tr>';
  }).join('');
  const totalRow=function(label,value,cssClass){
    return '<tr class="'+(cssClass||'')+'"><th>'+esc(label)+'</th><td>'+esc(value)+'</td></tr>';
  };
  const totals=totalRow('Nº de itens',String(items.length))+
    totalRow('Soma das Qtdes',qty(sumQty))+
    totalRow('Total de produtos','R$ '+money(productTotal))+
    (discount>0?totalRow('Desconto','- R$ '+money(discount)):'')+
    (freight>0?totalRow('Frete','R$ '+money(freight)):'')+
    totalRow('Total do pedido','R$ '+money(total),'grand');
  const laterAdvanceRows=printLaterAdvanceRows(key,ticket);
  const allAdvanceRows=printAppliedAdvances(key,ticket,advance).concat(laterAdvanceRows);
  const carriedCut=printCarriedCutoff(key,ticket);
  const isCarried=function(row){
    if(row.kind!=='Adiantamento')return false;
    if(row.usedElsewhere||(row.usedBeforeCents||0)>0)return true;
    if(/cr[eé]dito|saldo/i.test(row.method||''))return true;
    const d=isoDay(row.date);
    return Boolean(carriedCut&&d&&d<=carriedCut);
  };
  const carriedRows=allAdvanceRows.filter(isCarried);
  const carried=carriedRows.reduce(function(sum,row){return sum+Math.round(Number(row.amount||0)*100);},0)/100;
  const carriedBefore=printOncePerAdvance(carriedRows,function(row){
    const available=row.available!=null?Number(row.available):row.pendingCents!=null?Number(row.amount||0)+row.pendingCents/100:Number(row.amount||0);
    return Math.max(Number(row.amount||0),available);
  });
  const carriedPartial=carriedBefore-carried>0.005;
  const advanceRows=allAdvanceRows.filter(function(row){return !isCarried(row);});
  const knownAdvances=advanceRows.filter(function(row){return row.original!=null&&row.kind!=='Outros abatimentos aplicados';});
  const advanceOriginal=printOncePerAdvance(knownAdvances,function(row){return Number(row.original||0);});
  const usedBefore=knownAdvances.length&&knownAdvances.every(function(row){return row.usedBeforeCents!=null;})
    ?knownAdvances.reduce(function(sum,row){return sum+row.usedBeforeCents;},0)/100:0;
  const originalLabel=knownAdvances.some(function(row){return row.kind==='Cheque';})
    ?(carried>0?'Valor total dos adiantamentos e cheques novos':'Valor total dos adiantamentos e cheques usados')
    :knownAdvances.length>1?(carried>0?'Valor total dos adiantamentos novos':'Valor total dos adiantamentos usados')
    :(carried>0?'Valor total do adiantamento novo':'Valor total do adiantamento');
  const paymentSummary='<section class="print-section payment-summary"><h2>Situação financeira do pedido</h2>'+
    '<table class="payment-totals"><tbody>'+
    '<tr><th>Total do pedido</th><td>R$ '+money(total)+'</td></tr>'+
    (finance.priorDebt>0?'<tr><th>Saldo anterior incorporado</th><td>R$ '+money(finance.priorDebt)+'</td></tr>':'')+
    (carried>0&&carriedPartial?'<tr class="advance-carried"><th>Saldo devedor anterior</th><td>R$ '+money(carriedBefore)+'</td></tr>'+
      '<tr class="advance-carried"><th>Saldo devedor anterior descontado nesta compra</th><td>R$ '+money(carried)+'</td></tr>':'')+
    (carried>0&&!carriedPartial?'<tr class="advance-carried"><th>Saldo devedor anterior descontado</th><td>R$ '+money(carried)+'</td></tr>':'')+
    (knownAdvances.length?'<tr class="advance-original"><th>'+originalLabel+'</th><td>R$ '+money(advanceOriginal)+'</td></tr>':'')+
    (usedBefore>0.005?'<tr><th>Já usado em compras anteriores</th><td>R$ '+money(usedBefore)+'</td></tr>':'')+
    '<tr><th>Adiantamentos / abatimentos no fechamento</th><td>R$ '+money(advance)+'</td></tr>'+
    (finance.barter>0?'<tr class="barter"><th>Abatido em permuta (troca por mercadoria)</th><td>R$ '+money(finance.barter)+'</td></tr>':'')+
    '<tr><th>Pagamentos e abatimentos posteriores</th><td>R$ '+money(Math.max(0,finance.sincePurchase-finance.barter))+'</td></tr>'+
    '<tr class="paid"><th>Total pago / abatido</th><td>R$ '+money(finance.settled)+'</td></tr>'+
    '<tr class="due"><th>Saldo a pagar</th><td>R$ '+money(balance)+'</td></tr>'+ 
    (supplierCredit>0?'<tr class="supplier-credit"><th>Saldo devedor do fornecedor (adiantamento não utilizado, disponível para próximas compras)</th><td>R$ '+money(supplierCredit)+'</td></tr>':'')+
    '</tbody></table></section>';
  const advanceRowsTotal=Math.round(allAdvanceRows.reduce(function(sum,row){return sum+Math.round(Number(row.amount||0)*100);},0))/100;
  const advanceDetails=advance>0||laterAdvanceRows.length
    ?'<section class="print-section applied-advances"><h2>Adiantamentos e abatimentos desta compra</h2>'+
      '<table class="installments"><colgroup><col class="col-date"><col class="col-origin"><col class="col-form"><col class="col-money"><col class="col-money"></colgroup>'+
      '<thead><tr><th>Data</th><th>Origem</th><th>Forma</th><th>Valor total do adiantamento</th><th>Valor aplicado</th></tr></thead><tbody>'+
      (carried>0?'<tr><td>—</td><td>Saldo devedor anterior</td><td>Sobra das compras anteriores</td><td class="numeric">R$ '+money(carriedBefore)+'</td><td class="numeric">R$ '+money(carried)+'</td></tr>':'')+
      advanceRows.map(function(row){return '<tr><td>'+esc(row.date?dateBR(row.date):'—')+'</td>'+
        '<td>'+esc(row.kind)+(row.later&&row.usedOn?' (usado em '+esc(dateBR(row.usedOn))+')':'')+'</td><td>'+esc(printPaymentForm(row))+'</td>'+
        '<td class="numeric">'+(row.original==null?'—':'R$ '+money(row.original))+'</td>'+
        '<td class="numeric">R$ '+money(row.amount)+'</td></tr>';}).join('')+
      (laterAdvanceRows.length
        ?'<tr class="advance-total"><th colspan="4">Total de adiantamentos abatidos'+(advance>0?' (no fechamento e depois)':' (depois do fechamento)')+'</th><td class="numeric">R$ '+money(advanceRowsTotal)+'</td></tr>'
        :'<tr class="advance-total"><th colspan="4">Total abatido no fechamento</th><td class="numeric">R$ '+money(advance)+'</td></tr>')+
      '</tbody></table></section>':'';
  const laterPayments=finance.payments.length
    ?'<section class="print-section payment-history"><h2>'+(finance.barter>0?'Pagamentos e permutas registrados':'Pagamentos registrados após o pedido')+'</h2><table class="installments"><colgroup><col class="col-date"><col class="col-operation"><col class="col-money"></colgroup>'+
      '<thead><tr><th>Data</th><th>Operação</th><th>Valor</th></tr></thead><tbody>'+
      finance.payments.map(function(p){return '<tr><td>'+esc(dateBR(p.date))+'</td><td>'+esc(p.description)+
        (p.details?' · '+esc(p.details):'')+'</td><td class="numeric">R$ '+money(p.amount)+'</td></tr>';}).join('')+
      '</tbody></table></section>':'';
  const plan=Array.isArray(ticket.parcelas)?ticket.parcelas.filter(function(row){return row&&Number(row.valor||0)>0;}):[];
  const installments=plan.length>1
    ?plan.map(function(row,index){
      const situation=printInstallmentStatus(String(ticket.ticket||key||''),index,plan.length);
      return '<tr><td class="center">'+daysBetween(purchaseDate,row.vencimento)+'</td><td>'+esc(dateBR(row.vencimento))+'</td><td class="numeric">R$ '+money(row.valor)+'</td>'+
        '<td>'+esc(row.forma||'—')+'</td><td>'+esc([row.obs,situation].filter(Boolean).join(' · ')||'—')+'</td></tr>';
    }).join('')
    :balance>0
      ?'<tr><td class="center">'+daysBetween(purchaseDate,dueDate)+'</td><td>'+esc(dateBR(dueDate))+'</td><td class="numeric">R$ '+money(balance)+'</td><td>'+esc(plan[0]?.forma||'—')+'</td><td>'+esc(plan[0]?.obs||(advance>0?'Abatimentos/adiantamentos aplicados: R$ '+money(advance):'Saldo do pedido'))+'</td></tr>'
      :'<tr><td class="center">0</td><td>'+esc(dateBR(purchaseDate))+'</td><td class="numeric">R$ 0,00</td><td>—</td><td>Pedido quitado por abatimentos/adiantamentos</td></tr>';

  const logoSrc=esc(companyLogoSrc());

  return '<main class="phase4-print">'+
    '<div class="doc-topline"><span>'+esc(issued)+'</span><span>Pedido de Compra</span></div>'+
    '<header class="doc-header"><div class="brand"><div class="logo">'+
      '<img class="logo-image" src="'+logoSrc+'" alt="Logo Manuela Metais" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\'">'+
      '<div class="logo-fallback">'+esc(companyName())+'</div></div></div>'+
      '<div class="company"><strong>'+esc(companyLegal())+'</strong>'+
      (info.cnpj?'<span>CNPJ: '+esc(info.cnpj)+'</span>':'')+
      (info.endereco||info.enderecoCurto?'<span>'+esc(info.endereco||info.enderecoCurto)+'</span>':'')+
      (companyContacts?'<span>'+esc(companyContacts)+'</span>':'')+
      (info.email?'<span>'+esc(info.email)+'</span>':'')+'</div></header>'+
    '<h1>Pedido de compra Nº '+esc(orderNo)+'</h1>'+
    '<div class="phase4-print-top"><section class="supplier"><h2>Fornecedor</h2><strong>'+esc(ticket.fornecedor||ticket.fornecedorNome||'—')+'</strong>'+
      (supplierDocuments?'<span>'+esc(supplierDocuments)+'</span>':'')+
      (supplierAddress?'<span>'+esc(supplierAddress)+'</span>':'')+
      supplierContacts.map(function(contact){return '<span>'+esc(contact)+'</span>';}).join('')+'</section>'+
      '<table class="meta"><tbody><tr><th>Número do pedido</th><td>'+esc(orderNo)+'</td></tr>'+
      (purchaseOrder?'<tr><th>Ordem de compra</th><td>'+esc(purchaseOrder)+'</td></tr>':'')+
      '<tr><th>Data</th><td>'+esc(dateBR(purchaseDate))+'</td></tr>'+
      '<tr><th>Data prevista</th><td>'+esc(expectedDate?dateBR(expectedDate):'')+'</td></tr></tbody></table></div>'+
    '<section class="print-section"><h2>Itens do pedido de compra</h2>'+
      '<table class="items"><colgroup><col class="col-description"><col class="col-quantity"><col class="col-unit-price"><col class="col-total"></colgroup>'+
      '<thead><tr><th>Descrição do material</th><th>Quantidade (kg)</th><th>Valor unitário</th><th>Valor total</th></tr></thead><tbody>'+itemRows+'</tbody></table>'+
      '<table class="print-totals" aria-label="Totais da compra"><tbody>'+totals+'</tbody></table></section>'+paymentSummary+advanceDetails+laterPayments+
    '<section class="print-section installment-plan"><h2>Parcelas</h2><table class="installments"><colgroup><col class="col-days"><col class="col-date"><col class="col-money"><col class="col-form"><col class="col-notes"></colgroup><thead><tr><th>Dias</th><th>Data Vencimento</th><th>Valor</th><th>Forma</th><th>Observações</th></tr></thead><tbody>'+installments+'</tbody></table></section>'+
    '<section class="print-section order-notes"><h2>Observações</h2><div class="notes">'+esc(orderNotes)+'</div></section>'+
  '</main>';
}
function printCss(){
  return `
    @page{size:A4;margin:14mm}
    *{box-sizing:border-box}
    html,body{margin:0;padding:0}
    body{background:#e7e9ec;color:#151515;font-family:Arial,Helvetica,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .phase4-print{width:210mm;min-height:297mm;margin:16px auto;padding:12mm;background:#fff;box-shadow:0 3px 18px #0002;font-size:14px;line-height:1.5}
    .doc-topline{display:flex;justify-content:space-between;align-items:center;font-size:12px;margin-bottom:13px}
    .doc-header{display:flex;align-items:flex-start;justify-content:space-between;gap:20px;min-height:88px}
    .brand{width:150px;flex-shrink:0;display:flex;align-items:flex-start}
    .logo{width:118px;min-height:76px;border:1px solid #29453a;background:#fff;padding:7px;display:flex;align-items:center;justify-content:center;position:relative}
    .logo-image{display:block;max-width:100%;max-height:60px;object-fit:contain}
    .logo-fallback{display:none;width:100%;min-height:60px;align-items:center;justify-content:center;text-align:center;color:#1a3a2a;font-size:13px;line-height:1.1;font-weight:900;overflow-wrap:anywhere}
    .company{display:flex;flex-direction:column;text-align:right;gap:2px;max-width:64%;font-size:12px;line-height:1.3;overflow-wrap:anywhere}
    .company strong{font-size:14px}
    .phase4-print h1{text-align:center;font-size:22px;font-weight:700;margin:10px 0 22px}
    .phase4-print-top{display:grid;grid-template-columns:minmax(0,1fr) 38%;gap:7px;align-items:start}
    .supplier{min-height:49px;border:1px solid #555;padding:5px 7px;display:flex;flex-direction:column;gap:2px;overflow-wrap:anywhere}
    .supplier h2{font-size:14px;margin:0 0 3px;font-weight:700}
    .supplier strong{font-size:15px}
    .supplier span{font-size:13px}
    .meta{width:100%;border-collapse:collapse;table-layout:fixed;font-size:14px}
    .meta th,.meta td{border:1px solid #555;text-align:left;padding:4px 5px;overflow-wrap:anywhere}
    .meta th{width:53%;font-weight:700}
    .print-section{margin-top:24px;break-inside:avoid-page}
    .print-section h2{font-size:16px;margin:0 0 5px;font-weight:700}
    .items,.installments{width:100%;border-collapse:collapse;table-layout:fixed;font-size:14px}
    .items .col-description{width:52%}
    .items .col-quantity{width:16%}
    .items .col-unit-price{width:16%}
    .items .col-total{width:16%}
    .items th,.items td,.installments th,.installments td{border:1px solid #555;padding:4px 5px;vertical-align:top;overflow-wrap:anywhere}
    .items th,.installments th{font-weight:700;text-align:left}
    .items td.numeric,.installments td.numeric{text-align:right;white-space:nowrap}
    .items td.center,.installments td.center{text-align:center}
    .item-description strong,.item-description span{display:block}
    .item-description span{white-space:pre-wrap;font-size:12px;margin-top:2px}
    .items thead{display:table-header-group}
    .items tr,.installments tr{break-inside:avoid-page}
    .print-totals{width:49%;margin:1px 0 0 auto;border-collapse:collapse;font-size:13px}
    .print-totals th,.print-totals td{padding:1px 5px;text-align:right;vertical-align:top;white-space:nowrap}
    .print-totals th{font-weight:700}
    .print-totals td{min-width:75px}
    .print-totals .grand th,.print-totals .grand td{border-top:1px solid #555;font-weight:800}
    .installments col.col-days{width:8%}
    .installments col.col-date{width:16%}
    .installments col.col-money{width:19%}
    .installment-plan col.col-form{width:17%}
    .installment-plan col.col-notes{width:40%}
    .applied-advances col.col-origin{width:17%}
    .applied-advances col.col-form{width:29%}
    .payment-history col.col-operation{width:65%}
    .payment-totals{width:62%;margin-left:auto;border-collapse:collapse;font-size:13px}
    .payment-totals th,.payment-totals td{border-bottom:1px solid #dedede;padding:4px 6px}
    .payment-totals th{text-align:left;font-weight:500}
    .payment-totals td{text-align:right;white-space:nowrap}
    .payment-totals .paid{font-weight:700;background:#f4f8f5}
    .payment-totals .paid th{font-weight:700}
    .payment-totals .due{border-top:1px solid #555;font-weight:800}
    .payment-totals .due th{font-weight:800}
    .applied-advances{margin-top:14px}
    .applied-advances .advance-total{background:#f4f8f5;font-weight:700}
    .applied-advances .advance-total th{text-align:right}
    .payment-history{margin-top:14px}
    .payment-history .installments td:nth-child(2){overflow-wrap:anywhere}
    .notes{min-height:42px;border:1px solid #555;padding:7px;white-space:pre-wrap;overflow-wrap:anywhere}
    .print-actions{text-align:center;margin:18px 0 25px}
    .print-actions button{padding:11px 25px;border:0;border-radius:7px;background:#1a3a2a;color:#fff;font-size:13px;font-weight:700;cursor:pointer}
    @media screen and (max-width:850px){.phase4-print{width:100%;min-width:0;margin:0 auto;padding:16px;box-shadow:none}.phase4-print-top{grid-template-columns:1fr}.company{text-align:left;max-width:100%}.items th,.items td{padding:6px 4px}.items{font-size:14px}}
    @media print{
      html,body{background:#fff!important;margin:0!important;padding:0!important}
      .phase4-print{width:auto;min-height:0;margin:0;padding:0;box-shadow:none;font-size:14px}
      .print-actions{display:none!important}
      .print-section{break-inside:auto}
      .print-section h2{break-after:avoid-page}
    }
  `;
}
global.phase4PurchasePrint=function(ticketRef){
  let key=String(ticketRef||'').trim();
  let ticket=tickets()[key];
  if(!ticket){
    const pair=Object.entries(tickets()).find(function(entry){return String(entry[1]?.ticket||'')===key;});
    if(pair){key=pair[0];ticket=pair[1];}
  }
  if(!ticket){try{showToast('Compra não encontrada.','error');}catch(e){}return;}
  const win=window.open('','_blank','width=900,height=950');
  if(!win)return;
  win.document.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Pedido '+esc(ticket.ticket||key)+'</title><style>'+printCss()+'</style></head><body>'+printHtml(key,ticket)+'<div class="print-actions"><button onclick="window.print()">Imprimir / Salvar PDF</button></div></body></html>');
  win.document.close();
};
global.phase1PurchasePrint=global.phase4PurchasePrint;
global.imprimirCanhoto=function(){
  const input=document.getElementById('ticket-input');
  const ref=String(input?.value||'').trim().toUpperCase();
  if(ref)return global.phase4PurchasePrint(ref);
  if(typeof legacy.canhoto==='function')return legacy.canhoto.apply(this,arguments);
};

document.addEventListener('erp:ready',function(){
  hideLegacySupplier();
  try{renderPendingQueue();}catch(e){}
});
setTimeout(hideLegacySupplier,1000);

global.__PURCHASE_ORDER_LAYOUT_READY__=true;
})(window);
