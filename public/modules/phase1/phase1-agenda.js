(function(global){
'use strict';
const original={open:global.agendaAbrirNovo,save:global.agendaNovo,whats:global.agendaWhats,render:global.agendaRender};
const defaultServices=[{id:'base_entrega',name:'ENTREGA DE MATERIAL'},{id:'base_retirada',name:'RETIRADA DE MATERIAL'},{id:'base_coleta',name:'COLETA DE MATERIAL'},{id:'base_atendimento',name:'ATENDIMENTO'}];
let serviceCatalog=defaultServices,serviceBusy=false;
const agendaRemoteParties={Cliente:[],Fornecedor:[]};
let agendaPartiesRequestId=0;
function agendaNorm(text){return String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();}
function agendaActive(row){return row&&row.nome&&row.ativo!==false&&row.inativo!==true&&!['inativo','excluido','excluído','desativado'].includes(agendaNorm(row.status));}
function agendaDeletedParty(type,row){
  if(type!=='Fornecedor')return false;
  try{return typeof FORN_DELETED!=='undefined'&&(FORN_DELETED.has(String(row?.cod||''))||FORN_DELETED.has(String(row?.id||'')));}catch(error){return false;}
}
function agendaRemoteActive(type){return agendaRemoteParties[type].filter(p=>agendaActive(p)&&!agendaDeletedParty(type,p));}
function agendaLocalNames(type){
  try{
    const list=type==='Cliente'?(CLIENTES||[]):(typeof getFornAtivos==='function'?getFornAtivos():(FORNECEDORES||[]));
    return list.filter(agendaActive).map(p=>String(p.nome).trim());
  }catch(error){console.warn('[agenda] lista local',error);return [];}
}
function agendaRenderPartyOptions(type,chosen){
  const select=document.getElementById('agd-novo-nome');if(!select)return;
  const all=[...agendaLocalNames(type),...agendaRemoteActive(type).map(p=>String(p.nome).trim())];
  const unique=new Map();for(const name of all){const k=agendaNorm(name);if(k&&!unique.has(k))unique.set(k,name);}
  const list=[...unique.values()].sort((a,b)=>a.localeCompare(b,'pt-BR',{sensitivity:'base'}));
  const selected=chosen ?? select.value;
  select.replaceChildren();
  const blank=document.createElement('option');blank.value='';blank.textContent='— Selecione '+(type==='Cliente'?'o cliente':'o fornecedor')+' —';select.append(blank);
  for(const name of list){const opt=document.createElement('option');opt.value=name;opt.textContent=name;select.append(opt);}
  const matched=list.find(name=>agendaNorm(name)===agendaNorm(selected));
  select.value=matched||'';
  global.ERPRefreshSearchableSelect?.('agd-novo-nome');
  const info=document.getElementById('phase1-agenda-party-status');
  if(info)info.textContent=list.length+' cadastro(s) disponíveis para busca';
}
function agendaReadsCustomersDirectly(){const claims=global.__ERP_RTD_CLAIMS__;return !claims||claims.canCustomers===true;}
async function agendaCustomersFromServer(){
  const user=global.firebase?.auth?.().currentUser;if(!user)throw new Error('Sessão expirada. Entre novamente.');
  const response=await fetch('/api/master-data/customers',{method:'GET',credentials:'same-origin',headers:{Authorization:'Bearer '+await user.getIdToken()}});
  const result=await response.json().catch(()=>({}));
  if(!response.ok||!Array.isArray(result.customers))throw new Error(result.message||'Lista de clientes indisponível.');
  return result.customers;
}
async function agendaRefreshParties(type){
  const select=document.getElementById('agd-novo-nome'),kind=type||document.getElementById('agd-novo-tipo')?.value||'Fornecedor';
  if(!select)return;
  agendaRenderPartyOptions(kind);
  const viaServer=kind==='Cliente'&&!agendaReadsCustomersDirectly();
  const repository=global.__businessRepository;
  if(!viaServer&&!repository?.read)return;
  const request=++agendaPartiesRequestId;
  const collection=kind==='Cliente'?'clientes':'fornecedores';
  try{
    const data=viaServer?await agendaCustomersFromServer():await repository.read(collection);
    if(request!==agendaPartiesRequestId)return;
    agendaRemoteParties[kind]=Array.isArray(data)?data:Object.values(data||{});
    if(document.getElementById('agd-novo-nome')!==select||document.getElementById('agd-novo-tipo')?.value!==kind)return;
    agendaRenderPartyOptions(kind);
  }catch(error){console.warn('[agenda] não foi possível buscar cadastros atuais:',error);
    const info=document.getElementById('phase1-agenda-party-status');if(info)info.textContent='Lista local disponível. Falha ao atualizar do Firebase.';}
}

function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function enhanceModal(){
  const card=document.querySelector('#agd-novo-ov>div');if(!card||card.dataset.phase1==='1')return;
  const who=document.getElementById('agd-novo-nome');if(!who)return;
  const type=document.getElementById('agd-novo-tipo');
  if(type){
    type.value='Fornecedor';
    type.parentElement?.classList.add('phase1-agenda-party-type');
    type.onchange=()=>{try{if(typeof _agdNovoAtualizaNomes==='function')_agdNovoAtualizaNomes();}catch(e){}agendaRefreshParties(type.value);};
    try{if(typeof _agdNovoAtualizaNomes==='function')_agdNovoAtualizaNomes();}catch(e){}
    const typeLabel=type.parentElement?.querySelector('label');if(typeLabel)typeLabel.textContent='TIPO DE CADASTRO';
  }
  const whoWrap=who.parentElement;
  if(typeof global.ERPEnhanceSearchableSelect==='function'){
    global.ERPEnhanceSearchableSelect(who,{placeholder:'Buscar pelo nome, digite para filtrar…',label:'Cliente ou fornecedor da entrega'});
  }
  if(whoWrap){const label=whoWrap.querySelector('label');if(label)label.textContent='CLIENTE / FORNECEDOR';const info=document.createElement('small');info.id='phase1-agenda-party-status';info.style.cssText='display:block;margin-top:4px;color:#64776d;font-size:.7rem';whoWrap.appendChild(info);whoWrap.addEventListener('focusin',ev=>{if(ev.target.classList?.contains('erp-search-select-input'))agendaRefreshParties(type?.value||'Fornecedor');});const quick=document.createElement('button');quick.type='button';quick.className='phase1-agenda-quick';quick.textContent='＋ Cadastro rápido de cliente';quick.onclick=global.phase1AgendaQuickClient;whoWrap.appendChild(quick);}
  const material=document.getElementById('agd-novo-material');const obs=document.getElementById('agd-novo-obs');const obsWrap=obs?.parentElement;
  if(obsWrap){
    const before=document.createElement('div');before.className='phase1-agenda-fields phase1-agenda-fields-before';before.innerHTML=`<label><span>SERVIÇO</span><select id="agd-novo-servico"><option value="ENTREGA DE MATERIAL">ENTREGA DE MATERIAL</option><option value="RETIRADA DE MATERIAL">RETIRADA DE MATERIAL</option><option value="COLETA DE MATERIAL">COLETA DE MATERIAL</option><option value="ATENDIMENTO">ATENDIMENTO</option></select></label><label><span>FORMA DE PAGAMENTO</span><select id="agd-novo-pagamento"><option value="">— Não informado —</option><option>PIX</option><option>Dinheiro</option><option>Cheque</option><option>Transferência</option><option>A prazo</option><option>Outro</option></select></label>`;obsWrap.insertAdjacentElement('beforebegin',before);
    const after=document.createElement('div');after.className='phase1-agenda-fields phase1-agenda-fields-after';after.innerHTML=`<label><span>STATUS</span><select id="agd-novo-status"><option>Agendado</option><option>Confirmado</option><option>Chegou</option><option>Concluído</option><option>Cancelado</option></select></label>`;obsWrap.insertAdjacentElement('afterend',after);
  }
  if(material){const materialWrap=material.parentElement;const details=document.createElement('details');details.className='phase1-agenda-optional';details.innerHTML='<summary>Mais detalhes do agendamento</summary>';materialWrap.insertAdjacentElement('beforebegin',details);details.appendChild(materialWrap);const label=materialWrap.querySelector('label');if(label)label.textContent='MATERIAL / DETALHE (OPCIONAL)';}
  const obsLabel=obsWrap?.querySelector('label');if(obsLabel)obsLabel.textContent='OBSERVAÇÃO';
  const serviceSelect=document.getElementById('agd-novo-servico');
  if(serviceSelect){
    serviceSelect.parentElement.classList.add('phase1-agenda-service-label');
    const manage=document.createElement('button');manage.type='button';manage.className='phase1-agenda-manage';manage.textContent='Gerenciar';
    manage.title='Adicionar ou excluir serviços disponíveis na Agenda';
    manage.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();openServiceManager();});
    serviceSelect.insertAdjacentElement('afterend',manage);
    setServiceOptions(serviceSelect.value);
    refreshServices().catch(e=>showServiceError('Serviços não sincronizados: '+e.message));
  }
  card.dataset.phase1='1';
  agendaRefreshParties(type?.value||'Fornecedor');
  setTimeout(()=>document.querySelector('#agd-novo-ov .erp-search-select-input')?.focus(),35);
}
if(typeof original.open==='function')global.agendaAbrirNovo=function(){const result=original.open.apply(this,arguments);enhanceModal();return result;};
document.addEventListener('erp:catalog-updated',()=>{
  const select=document.getElementById('agd-novo-nome');if(!select)return;
  const old=select.value;
  try{if(typeof _agdNovoAtualizaNomes==='function')_agdNovoAtualizaNomes();}catch(e){}
  if(old&&[...select.options].some(x=>x.value===old))select.value=old;
  global.ERPRefreshSearchableSelect?.('agd-novo-nome');
  agendaRefreshParties(document.getElementById('agd-novo-tipo')?.value||'Fornecedor');
});
if(typeof original.save==='function')global.agendaNovo=function(){
  let before=[];try{before=(AGENDA_DB||[]).map(x=>x&&x.id).filter(Boolean);}catch(e){}
  const service=String(document.getElementById('agd-novo-servico')?.value||'').trim();
  const payment=String(document.getElementById('agd-novo-pagamento')?.value||'').trim();
  const status=String(document.getElementById('agd-novo-status')?.value||'Agendado').trim();
  if(!service){showServiceError('Selecione ou cadastre um serviço antes de agendar.');return;}
  const result=original.save.apply(this,arguments);
  try{const beforeSet=new Set(before);(AGENDA_DB||[]).forEach(item=>{if(!item||beforeSet.has(item.id))return;item.servico=service||item.material||'';item.formaPagamento=payment;item.status=status||item.status||'Agendado';item._upd=Date.now();});if(typeof agendaPersist==='function')agendaPersist();if(typeof fbSalvar==='function')fbSalvar();if(typeof agendaRender==='function')agendaRender();}catch(e){console.warn('[phase1-agenda] salvar campos',e);}
  return result;
};
function showServiceError(message){
  try{if(typeof showToast==='function')showToast(message,'error');else console.warn('[Agenda Serviços]',message);}catch(_){console.warn('[Agenda Serviços]',message);}
}
async function agendaServiceRequest(action,body){
  const user=global.__fbRaw?.auth?.currentUser;
  if(!user)throw new Error('Faça login novamente para gerenciar os serviços.');
  const token=await user.getIdToken();
  const response=await fetch('/api/agenda/services',{
    method:action==='load'?'GET':'POST',credentials:'same-origin',cache:'no-store',
    headers:{Authorization:'Bearer '+token,...(action==='load'?{}:{'Content-Type':'application/json'})},
    ...(action==='load'?{}:{body:JSON.stringify(body)})
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.message||('Falha na sincronização dos serviços (HTTP '+response.status+').'));
  return data;
}
function setServiceOptions(preferred){
  const select=document.getElementById('agd-novo-servico');if(!select)return;
  const previous=preferred??select.value;
  select.replaceChildren();
  for(const service of serviceCatalog){
    const option=document.createElement('option');option.value=service.name;option.textContent=service.name;select.appendChild(option);
  }
  if(serviceCatalog.some(item=>item.name===previous))select.value=previous;
}
function servicesFromResponse(data){
  const services=Array.isArray(data?.services)?data.services:Array.isArray(data?.items)?data.items:null;
  if(!services||!services.every(item=>item&&typeof item.id==='string'&&typeof item.name==='string')){
    throw new Error('A API retornou uma lista de serviços inválida. Atualize a tela e tente novamente.');
  }
  return services;
}
async function refreshServices(){
  const result=await agendaServiceRequest('load');
  serviceCatalog=servicesFromResponse(result);setServiceOptions();renderServiceManager();
}
function renderServiceManager(){
  const list=document.getElementById('phase1-agenda-service-list');if(!list)return;
  const services=Array.isArray(serviceCatalog)?serviceCatalog:[];
  list.innerHTML=services.length?services.map(item=>`<div class="phase1-agenda-service-item"><span>${esc(item.name)}</span><button type="button" data-service-delete="${esc(item.id)}" ${serviceBusy?'disabled':''} aria-label="Excluir ${esc(item.name)}">Excluir</button></div>`).join(''):'<p class="phase1-agenda-service-empty">Sem serviços. Cadastre um para poder agendar.</p>';
  list.querySelectorAll('[data-service-delete]').forEach(button=>button.onclick=()=>deleteService(button.dataset.serviceDelete));
}
function serviceManagerStatus(message,error=false){
  const field=document.getElementById('phase1-agenda-service-message');if(field){field.textContent=message;field.classList.toggle('error',error);}
}
function openServiceManager(){
  document.getElementById('phase1-agenda-service-ov')?.remove();
  const ov=document.createElement('div');ov.id='phase1-agenda-service-ov';ov.className='phase1-agenda-service-ov';
  ov.innerHTML=`<section class="phase1-agenda-service-card" role="dialog" aria-modal="true" aria-labelledby="phase1-agenda-service-title"><div class="phase1-agenda-service-heading"><div><h3 id="phase1-agenda-service-title">Serviços da agenda</h3><p>Serviços disponíveis para todos os usuários com acesso à Agenda de Entregas.</p></div><button type="button" id="phase1-agenda-service-close" aria-label="Fechar">×</button></div><form id="phase1-agenda-service-form"><label for="phase1-agenda-service-name">Novo serviço</label><div class="phase1-agenda-service-new"><input id="phase1-agenda-service-name" minlength="3" maxlength="80" placeholder="Ex.: ENTREGA DE MATERIAL" required><button type="submit" id="phase1-agenda-service-add">Adicionar</button></div></form><p class="phase1-agenda-service-note">Excluir um serviço remove apenas esta opção da lista. Entregas antigas permanecem registradas.</p><div id="phase1-agenda-service-list" class="phase1-agenda-service-list"></div><p id="phase1-agenda-service-message" role="status"></p></section>`;
  document.body.appendChild(ov);
  ov.querySelector('#phase1-agenda-service-close').onclick=()=>{if(!serviceBusy)ov.remove();};
  ov.onclick=e=>{if(e.target===ov&&!serviceBusy)ov.remove();};
  ov.querySelector('#phase1-agenda-service-form').onsubmit=addService;
  renderServiceManager();refreshServices().catch(e=>serviceManagerStatus(e.message,true));
  ov.querySelector('#phase1-agenda-service-name').focus();
}
async function addService(event){
  event.preventDefault();if(serviceBusy)return;
  const input=document.getElementById('phase1-agenda-service-name');const name=input?.value?.trim();if(!name)return;
  if(name.length<3||name.length>80){serviceManagerStatus('Informe um serviço com 3 a 80 caracteres.',true);return;}
  serviceBusy=true;const button=document.getElementById('phase1-agenda-service-add');if(button){button.disabled=true;button.textContent='Salvando...';}
  try{
    const data=await agendaServiceRequest('update',{action:'add',name});
    serviceCatalog=servicesFromResponse(data);setServiceOptions(name.toLocaleUpperCase('pt-BR').replace(/\s+/g,' '));
    if(input)input.value='';renderServiceManager();serviceManagerStatus(data.changed?'Serviço cadastrado para os usuários da agenda.':'Este serviço já está cadastrado.');
  }catch(e){serviceManagerStatus(e.message,true);}
  finally{serviceBusy=false;if(button){button.disabled=false;button.textContent='Adicionar';}renderServiceManager();}
}
async function deleteService(id){
  if(serviceBusy)return;const item=serviceCatalog.find(s=>s.id===id);if(!item)return;
  if(!confirm(`Excluir "${item.name}" da lista de serviços? Agendamentos existentes não serão alterados.`))return;
  serviceBusy=true;renderServiceManager();serviceManagerStatus('Excluindo...');
  try{
    const data=await agendaServiceRequest('update',{action:'delete',id});
    serviceCatalog=servicesFromResponse(data);setServiceOptions();serviceManagerStatus('Serviço removido da lista.');
  }catch(e){serviceManagerStatus(e.message,true);}
  finally{serviceBusy=false;renderServiceManager();}
}
function partyWhats(p){return String(p?.wpp||p?.whatsapp||p?.tel||p?.telefone||p?.celular||'').replace(/\D/g,'');}
function phoneFor(name,type){
  const key=agendaNorm(name);if(!key)return '';
  const pick=list=>{for(const p of list){if(p&&agendaNorm(p.nome)===key){const digits=partyWhats(p);if(digits)return digits;}}return '';};
  const suppliers=()=>[...(typeof getFornAtivos==='function'?getFornAtivos():(FORNECEDORES||[])),...agendaRemoteActive('Fornecedor')];
  const clients=()=>[...(CLIENTES||[]),...agendaRemoteActive('Cliente')];
  try{for(const list of type==='Cliente'?[clients,suppliers]:[suppliers,clients]){const digits=pick(list());if(digits)return digits;}}catch(e){}
  let saved='',when=-1;
  try{(AGENDA_DB||[]).forEach(x=>{const digits=String(x?.whats||'').replace(/\D/g,'');if(digits&&agendaNorm(x.nome)===key&&Number(x._upd||0)>=when){saved=digits;when=Number(x._upd||0);}});}catch(e){}
  return saved;
}
function rememberPhone(item,digits){
  try{item.whats=digits;item._upd=Date.now();if(typeof agendaPersist==='function')agendaPersist();if(typeof fbSalvar==='function')fbSalvar();}catch(e){console.warn('[agenda] número não guardado',e);}
}
global.agendaWhats=function(id){
  let a=null;try{a=(AGENDA_DB||[]).find(x=>x&&x.id===id);}catch(e){}if(!a)return;
  let phone=phoneFor(a.nome,a.tipo);if(!phone){phone=String(prompt(`Informe o WhatsApp de ${a.nome}:\n(o número fica guardado na agenda para os próximos lembretes)`,'47')||'').replace(/\D/g,'');if(!phone)return;if(phone.length<10){try{showToast('Número incompleto: digite o DDD e o número do WhatsApp.','error',6000);}catch(e){}return;}rememberPhone(a,phone);}if(phone.length===10||phone.length===11)phone='55'+phone;
  const date=String(a.data||'').split('-').reverse().join('/');const service=a.servico||a.material||'—';
  const message=`Oi ${a.nome}, tudo bem?\nEste é um lembrete para o seu atendimento, dia ${date} às ${a.hora||'—'}.\nServiço: ${service}\nPODENDO HAVER ATRASOS DEVIDO A DEMANDA.\nObrigada    🤝`;
  global.open('https://wa.me/'+phone+'?text='+encodeURIComponent(message),'_blank');
};
global.phase1AgendaQuickClient=function(){
  document.getElementById('phase1-agenda-client-ov')?.remove();const ov=document.createElement('div');ov.id='phase1-agenda-client-ov';ov.className='phase1-agenda-client-ov';ov.innerHTML=`<div class="phase1-agenda-client-card"><h3>👤 Cadastro rápido de cliente</h3><label>Nome / Razão Social *<input id="phase1-agenda-cli-name"></label><label>WhatsApp / Telefone<input id="phase1-agenda-cli-phone" inputmode="tel"></label><details><summary>Mais campos</summary><div class="phase1-agenda-more"><label>CPF<input id="phase1-agenda-cli-cpf"></label><label>CNPJ<input id="phase1-agenda-cli-cnpj"></label><label>E-mail<input id="phase1-agenda-cli-email"></label><label>Cidade / UF<input id="phase1-agenda-cli-city"></label></div></details><div class="phase1-agenda-client-actions"><button onclick="document.getElementById('phase1-agenda-client-ov').remove()">Cancelar</button><button class="save" onclick="phase1AgendaSaveQuickClient()">Salvar e selecionar</button></div></div>`;document.body.appendChild(ov);ov.onclick=e=>{if(e.target===ov)ov.remove();};setTimeout(()=>document.getElementById('phase1-agenda-cli-name')?.focus(),20);
};
let agendaQuickSaving=false;
global.phase1AgendaSaveQuickClient=async function(){
  if(agendaQuickSaving)return;
  const name=String(document.getElementById('phase1-agenda-cli-name')?.value||'').trim();if(!name){try{showToast('Informe o nome do cliente.','error');}catch(e){}return;}
  const exists=[...(CLIENTES||[]),...agendaRemoteParties.Cliente].some(c=>String(c?.nome||'').trim().toUpperCase()===name.toUpperCase());
  if(!exists){
    const field=id=>String(document.getElementById(id)?.value||'').trim();
    const button=document.querySelector('#phase1-agenda-client-ov button[onclick*="phase1AgendaSaveQuickClient"]');
    agendaQuickSaving=true;if(button)button.disabled=true;
    try{
      const result=await global.erpCustomerRequest({action:'create',source:'agenda',customer:{nome:name,tel:field('phase1-agenda-cli-phone'),cpf:field('phase1-agenda-cli-cpf'),cnpj:field('phase1-agenda-cli-cnpj'),email:field('phase1-agenda-cli-email'),cidade:field('phase1-agenda-cli-city'),status:'Ativo'}});
      if(result?.customer)agendaRemoteParties.Cliente.push(result.customer);
    }
    catch(error){try{showToast('Cliente não cadastrado: '+error.message,'error',8000);}catch(e){}return;}
    finally{agendaQuickSaving=false;if(button)button.disabled=false;}
  }
  const type=document.getElementById('agd-novo-tipo');if(type)type.value='Cliente';try{if(typeof _agdNovoAtualizaNomes==='function')_agdNovoAtualizaNomes();}catch(e){}document.dispatchEvent(new CustomEvent('erp:catalog-updated',{detail:{type:'clientes'}}));const select=document.getElementById('agd-novo-nome');if(select)select.value=name.toUpperCase();global.ERPRefreshSearchableSelect?.('agd-novo-nome');document.getElementById('phase1-agenda-client-ov')?.remove();
};
})(window);
