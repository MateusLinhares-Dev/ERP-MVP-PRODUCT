function agendaPersist(){ try{ localStorage.setItem('mm_agenda', JSON.stringify(AGENDA_DB)); }catch(e){} }
function agendaCriar(lista){
  const quem=(typeof cu!=='undefined'&&cu)?cu.name:'';
  const ids=[];
  (Array.isArray(lista)?lista:[]).forEach(function(item){
    if(!item||!item.data||!String(item.nome||'').trim()) return;
    const id=_syncAgenda.novoId();
    ids.push(id);
    AGENDA_DB.push({ id:id, data:String(item.data), hora:String(item.hora||''), tipo:item.tipo==='Cliente'?'Cliente':'Fornecedor', nome:String(item.nome).trim(), material:String(item.material||''), obs:String(item.obs||''), status:String(item.status||'Agendado'), servico:String(item.servico||''), formaPagamento:String(item.formaPagamento||''), criadoPor:quem, _upd:Date.now() });
  });
  if(!ids.length) return ids;
  agendaPersist(); try{ fbSalvar(); }catch(e){}
  agendaRender();
  return ids;
}
function agendaStatus(id, novo){
  const it=AGENDA_DB.find(a=>a&&a.id===id); if(!it) return;
  const antes={status:it.status,_upd:it._upd};
  const agora=(typeof window.__erpServerNow==='function'?window.__erpServerNow():Date.now());
  it.status=novo; it._upd=agora;
  agendaPersist();
  agendaRender();
  const db=window._fbDB;
  const usuario=String((window.__ERP_RTD_CLAIMS__&&window.__ERP_RTD_CLAIMS__.erpUser)||'');
  if(!db||typeof db.ref!=='function'||!usuario){ try{ fbSalvar(); }catch(e){} return; }
  const mudanca={};
  mudanca['agendaEntregas/'+id+'/status']=novo;
  mudanca['agendaEntregas/'+id+'/_upd']=agora;
  mudanca._ts=agora;
  mudanca._user=usuario;
  db.ref('erp').update(mudanca).then(function(){ try{ fbSalvar(); }catch(e){} }).catch(function(e){
    const atual=AGENDA_DB.find(a=>a&&a.id===id);
    if(atual&&atual.status===novo&&atual._upd===agora){ atual.status=antes.status; atual._upd=antes._upd; agendaPersist(); agendaRender(); }
    try{ showToast('A situação de '+(it.nome||'')+' não foi gravada na nuvem ('+((e&&e.message)||e)+'). Confira a internet e tente de novo.','error',9000); }catch(_e){}
  });
}
function agendaExcluir(id){
  const it=AGENDA_DB.find(a=>a&&a.id===id); if(!it) return;
  const _pos=AGENDA_DB.indexOf(it);
  try{ _syncAgenda.remover(_pos); }catch(e){ if(_pos>=0) AGENDA_DB.splice(_pos,1); }
  agendaPersist(); try{ fbSalvar(); }catch(e){}
  agendaRender();
}
function agendaGuardarWhats(id, numero){
  const it=AGENDA_DB.find(a=>a&&a.id===id); if(!it) return;
  const antes={whats:it.whats,_upd:it._upd};
  const agora=(typeof window.__erpServerNow==='function'?window.__erpServerNow():Date.now());
  it.whats=numero; it._upd=agora;
  agendaPersist();
  const db=window._fbDB;
  const usuario=String((window.__ERP_RTD_CLAIMS__&&window.__ERP_RTD_CLAIMS__.erpUser)||'');
  if(!db||typeof db.ref!=='function'||!usuario){ try{ fbSalvar(); }catch(e){} return; }
  const mudanca={};
  mudanca['agendaEntregas/'+id+'/whats']=numero;
  mudanca['agendaEntregas/'+id+'/_upd']=agora;
  mudanca._ts=agora;
  mudanca._user=usuario;
  db.ref('erp').update(mudanca).then(function(){ try{ fbSalvar(); }catch(e){} }).catch(function(e){
    const atual=AGENDA_DB.find(a=>a&&a.id===id);
    if(atual&&atual.whats===numero&&atual._upd===agora){ atual.whats=antes.whats; atual._upd=antes._upd; agendaPersist(); }
    try{ showToast('O WhatsApp de '+(it.nome||'')+' não foi guardado na nuvem ('+((e&&e.message)||e)+').','error',9000); }catch(_e){}
  });
}
window.erpAgendaBridge={
  snapshot:function(){
    let fornecedores=[];
    try{ fornecedores=typeof getFornAtivos==='function'?getFornAtivos():(typeof FORNECEDORES!=='undefined'?FORNECEDORES:[]); }catch(e){ fornecedores=[]; }
    let excluidos=[];
    try{ excluidos=typeof FORN_DELETED!=='undefined'&&FORN_DELETED?[...FORN_DELETED]:[]; }catch(e){ excluidos=[]; }
    return {
      items:(typeof AGENDA_DB!=='undefined'?AGENDA_DB:[]).filter(Boolean),
      suppliers:fornecedores,
      customers:typeof CLIENTES!=='undefined'&&Array.isArray(CLIENTES)?CLIENTES:[],
      deletedSuppliers:excluidos
    };
  },
  create:agendaCriar,
  setStatus:agendaStatus,
  remove:agendaExcluir,
  rememberPhone:agendaGuardarWhats
};
function agendaRender(){ const v=window.erpAgendaView; if(v&&typeof v.render==='function') v.render(); }
