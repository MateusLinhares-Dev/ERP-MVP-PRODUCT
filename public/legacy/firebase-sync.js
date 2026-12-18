const _FB_CONFIG = (window.__APP_CONFIG__ && window.__APP_CONFIG__.firebase) || {};
  window.__erpServerNow = function(){
    const offset = Number(window.__ERP_SERVER_TIME_OFFSET__);
    return Math.round(Date.now() + (Number.isFinite(offset) ? offset : 0));
  };
  window.__erpRunTransaction = async function(ref, update, options){
    const attempts = Math.max(1, Number(options && options.attempts) || 3);
    const transient = function(error){
      const msg = String((error && error.message) || error || '').trim().toLowerCase();
      return msg === 'disconnect' || msg === 'set' || msg === 'maxretry';
    };
    const prime = function(){
      if(!ref || typeof ref.on !== 'function' || typeof ref.off !== 'function') return Promise.resolve(function(){});
      return new Promise(function(resolve, reject){
        let done = false;
        const onValue = function(){ if(done) return; done = true; clearTimeout(timer); resolve(detach); };
        const onCancel = function(error){ if(done) return; done = true; clearTimeout(timer); detach(); reject(error || new Error('Leitura cancelada pelo Firebase.')); };
        const detach = function(){ try{ ref.off('value', onValue); }catch(_e){} };
        const timer = setTimeout(function(){ if(done) return; done = true; detach(); reject(new Error('Tempo esgotado ao consultar o Firebase. Verifique a conexão.')); }, 20000);
        ref.on('value', onValue, onCancel);
      });
    };
    let lastError = null;
    for(let attempt = 1; attempt <= attempts; attempt++){
      let detach = null;
      try{
        detach = await prime();
        return await ref.transaction(update, undefined, false);
      }catch(error){
        lastError = error;
        if(attempt >= attempts || !transient(error)) throw error;
        await new Promise(function(r){ setTimeout(r, 200 * attempt); });
      }finally{ if(detach) detach(); }
    }
    throw lastError;
  };
  const _APP_BUILD = '2026-12-18-1130-v355-conciliacao-linha-marcada';
  let _versaoChecagemAtiva=false;
  function _iniciarChecagemVersao(){
    if(location.protocol==='file:'){
      try{
        if(!document.getElementById('aviso-arquivo-local') && document.body){
          const av=document.createElement('div');
          av.id='aviso-arquivo-local';
          av.style.cssText='position:fixed;top:0;left:0;right:0;z-index:99998;background:#b45309;color:#fff;padding:8px 14px;font-size:.85rem;font-weight:700;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.25)';
          av.innerHTML='📁 Você abriu o ERP pelo ARQUIVO do computador. O certo é usar o site: '
            +'<a href="https://erp-2gcj.vercel.app" style="color:#fff;text-decoration:underline;font-weight:800">erp-2gcj.vercel.app</a>';
          document.body.appendChild(av);
        }
      }catch(e){}
      return;
    }
    if(_versaoChecagemAtiva || !window._fbDB) return;
    _versaoChecagemAtiva=true;
    try{
      const ref = window._fbDB.ref('erp/_appBuild');
      _rtdbClaimsAtuais().then(function(claims){
        if(claims.admin!==true)return;
        _checarRegrasPublicadas();
        return ref.transaction(function(atual){
          if(!atual || String(_APP_BUILD) > String(atual)) return _APP_BUILD;
          return;
        });
      }).catch(function(){});
      ref.on('value', function(snap){
        const v = snap && snap.val ? snap.val() : null;
        if(v && String(v) > String(_APP_BUILD)) _avisarVersaoDesatualizada();
      });
    }catch(e){ console.warn('_iniciarChecagemVersao erro:', e); }
  }
  let _versaoPublicadaTimer=null, _ultimoUsoDaTela=Date.now(), _versaoNovaPublicada=false;
  function _telaParadaParaRecarregar(){
    if(Date.now()-_ultimoUsoDaTela<60000) return false;
    if(_fbPendente || _fbSalvamentoEmAndamento) return false;
    try{ if(localStorage.getItem('mm_fb_pendente')==='1') return false; }catch(e){}
    if(document.querySelector('#modal-ov.open')) return false;
    const aberto=[...document.querySelectorAll('[id$="-ov"]')].some(function(el){ return el.id!=='modal-ov' && getComputedStyle(el).display!=='none' && getComputedStyle(el).position==='fixed'; });
    if(aberto) return false;
    const foco=document.activeElement;
    if(foco && /^(INPUT|TEXTAREA|SELECT)$/.test(foco.tagName)) return false;
    if([...document.querySelectorAll('[aria-modal="true"],[role="dialog"]')].some(function(el){ return el.offsetParent!==null || getComputedStyle(el).position==='fixed'; })) return false;
    let campoMexido=false;
    _camposMexidos.forEach(function(el){
      if(!el.isConnected){ _camposMexidos.delete(el); return; }
      if(el.offsetParent!==null) campoMexido=true;
    });
    if(campoMexido) return false;
    return true;
  }
  const _camposMexidos=new Set();
  function _anotarCampoMexido(ev){
    const el=ev&&ev.target;
    if(!ev.isTrusted || !el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    if(el.type==='search' || /busca|filtro|search|pesq|fil-/i.test(String(el.id||'')+' '+String(el.className||''))) return;
    _camposMexidos.add(el);
  }
  function _checarVersaoPublicada(){
    if(_versaoNovaPublicada){ if(_telaParadaParaRecarregar()) location.reload(); return; }
    fetch('/version.json?t='+Date.now(),{cache:'no-store'}).then(function(r){ return r.ok?r.json():null; }).then(function(v){
      if(!v || !v.build || !(String(v.build) > String(_APP_BUILD))) return;
      _versaoNovaPublicada=true;
      _avisarVersaoDesatualizada();
      if(_telaParadaParaRecarregar()) location.reload();
    }).catch(function(){});
  }
  function _iniciarChecagemVersaoPublicada(){
    if(_versaoPublicadaTimer || location.protocol==='file:') return;
    ['keydown','mousedown','touchstart','input','wheel'].forEach(function(ev){ document.addEventListener(ev,function(){ _ultimoUsoDaTela=Date.now(); },{capture:true,passive:true}); });
    ['input','change'].forEach(function(ev){ document.addEventListener(ev,_anotarCampoMexido,{capture:true,passive:true}); });
    document.addEventListener('visibilitychange',function(){ if(document.visibilityState==='visible') _checarVersaoPublicada(); });
    _versaoPublicadaTimer=setInterval(_checarVersaoPublicada,180000);
    setTimeout(_checarVersaoPublicada,20000);
  }
  let _regrasChecadas=false;
  function _checarRegrasPublicadas(){
    if(_regrasChecadas) return;
    _regrasChecadas=true;
    (async function(){
      const user=firebase.auth&&firebase.auth().currentUser;
      if(!user) return;
      const resposta=await fetch('/api/admin/rules-status',{method:'GET',credentials:'same-origin',headers:{Authorization:'Bearer '+await user.getIdToken()}});
      if(!resposta.ok) return;
      const corpo=await resposta.json();
      if(corpo&&corpo.upToDate===false) _avisarRegrasDesatualizadas();
    })().catch(function(e){ console.warn('Regras publicadas:', e); });
  }
  function _avisarRegrasDesatualizadas(){
    if(document.getElementById('aviso-regras-banco') || !document.body) return;
    const b=document.createElement('div');
    b.id='aviso-regras-banco';
    b.style.cssText='position:fixed;top:0;left:0;right:0;z-index:99997;background:#b45309;color:#fff;padding:8px 14px;font-size:.85rem;font-weight:700;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.25)';
    b.textContent='Atualização incompleta: as permissões do banco de dados desta versão ainda não foram publicadas. Algumas telas podem recusar gravações. Avise o responsável pelo sistema. ';
    const fechar=document.createElement('button');
    fechar.type='button';
    fechar.textContent='Fechar';
    fechar.style.cssText='margin-left:8px;background:#fff;color:#b45309;border:none;border-radius:5px;padding:3px 12px;font-weight:800;cursor:pointer';
    fechar.onclick=function(){ b.remove(); };
    b.appendChild(fechar);
    document.body.appendChild(b);
  }
  function _avisarVersaoDesatualizada(){
    if(document.getElementById('aviso-versao-nova') || !document.body) return;
    const b=document.createElement('div');
    b.id='aviso-versao-nova';
    b.style.cssText='position:fixed;bottom:0;left:0;right:0;z-index:99999;background:#c0392b;color:#fff;padding:10px 16px;font-size:.85rem;font-weight:700;text-align:center;box-shadow:0 -2px 10px rgba(0,0,0,.3)';
    b.innerHTML='⚠️ Essa aba está com uma versão desatualizada do sistema e pode reverter dados salvos por outra pessoa. '
      +'<button onclick="location.reload()" style="margin-left:8px;background:#fff;color:#c0392b;border:none;border-radius:5px;padding:4px 14px;font-weight:800;cursor:pointer">🔄 Atualizar agora</button>';
    document.body.appendChild(b);
  }

  function _rtdbPodeAcessar(no, acao, claims){
    const policy=window.__ERP_RTD_COLLECTION_POLICY__;
    if(!policy || policy.version!==1 || !policy.nodes) throw new Error('Política RTDB ausente ou inválida.');
    const regra=policy.nodes[no] && policy.nodes[no][acao];
    if(!regra || !claims || claims.erpAccess!==true) return false;
    if(regra.mode==='none')return false;
    if(regra.mode==='admin')return claims.admin===true;
    if(regra.mode==='erp')return true;
    if(regra.mode==='claims')return Array.isArray(regra.claims) && regra.claims.some(function(claim){return claims[claim]===true;});
    return false;
  }
  async function _rtdbClaimsAtuais(){
    const current=firebase.auth && firebase.auth().currentUser;
    if(!current)throw new Error('Sessão Firebase ausente.');
    const token=await current.getIdTokenResult();
    const claims=(token && token.claims)||{};
    if(claims.erpAccess!==true)throw new Error('Sessão não autorizada para RTDB.');
    return claims;
  }
  async function _rtdbFiltrarGravacao(dados){
    const claims=await _rtdbClaimsAtuais();
    const aceitos={};
    let gravaveis=0;
    Object.keys(dados||{}).forEach(function(k){
      const no=String(k).split('/')[0];
      if(no==='_ts'||no==='_user')return;
      if(!_rtdbPodeAcessar(no,'write',claims))return;
      aceitos[k]=dados[k];
      gravaveis++;
    });
    if(gravaveis){
      if(dados._ts!==undefined)aceitos._ts=dados._ts;
      aceitos._user=String(claims.erpUser||'');
    }
    return aceitos;
  }

  function _fbTentarInit(){
    if(typeof firebase==='undefined' || !firebase.database) return false;
    try{
      if(!firebase.apps || !firebase.apps.length) firebase.initializeApp(_FB_CONFIG);
      window._fbRawDB = firebase.database();
       window._fbDB = window.__legacyDbAdapter ? window.__legacyDbAdapter(window._fbRawDB) : window._fbRawDB;
      try{
        if(!window.__ERP_SERVER_OFFSET_LISTENER__){
          window.__ERP_SERVER_OFFSET_LISTENER__=true;
          window._fbRawDB.ref('.info/serverTimeOffset').on('value',function(snap){
            const offset=Number(snap&&snap.val&&snap.val());
            window.__ERP_SERVER_TIME_OFFSET__=Number.isFinite(offset)?offset:0;
          });
        }
      }catch(e){}
      try{ if(typeof _fbSetStatus==='function') _fbSetStatus('saving','Aguardando autenticação e sincronização'); }catch(e){}
      var banner=document.getElementById('fb-offline-banner'); if(banner) banner.remove();
      try{ if(firebase.auth && firebase.auth().currentUser) _iniciarChecagemVersao(); }catch(e){}

      try{ if(typeof cu!=='undefined' && cu && typeof fbCarregar==='function'){ var _goFb=function(){ fbCarregar(function(){ try{ if(typeof fbIniciarListener==='function') fbIniciarListener(); }catch(e){} }); }; var _unFb=''; try{ _unFb=sessionStorage.getItem('mm_sessao')||''; }catch(e){} if(_unFb && firebase.auth && !firebase.auth().currentUser){ _fbAuthLogin(_unFb, _goFb, _goFb); } else { _goFb(); } } }catch(e){}
      return true;
    }catch(e){ console.warn('Firebase init (retry):', e&&e.message); return false; }
  }
  function _fbInjetarScripts(cb){
    if(typeof firebase!=='undefined'){ cb&&cb(); return; }
    var urls=[
      'https://www.gstatic.com/firebasejs/9.23.0/firebase-app-compat.js',
      'https://www.gstatic.com/firebasejs/9.23.0/firebase-database-compat.js',
      'https://www.gstatic.com/firebasejs/9.23.0/firebase-auth-compat.js'
    ];
    var i=0;
    (function next(){
      if(i>=urls.length){ cb&&cb(); return; }
      var s=document.createElement('script'); s.src=urls[i]; s.async=false;
      s.onload=function(){ i++; next(); };
      s.onerror=function(){ i++; next(); };
      document.head.appendChild(s);
    })();
  }
  function _fbAvisoOffline(){
    if(document.getElementById('fb-offline-banner') || !document.body) return;
    var b=document.createElement('div');
    b.id='fb-offline-banner';
    b.style.cssText='position:fixed;top:0;left:0;right:0;z-index:99999;background:#c0392b;color:#fff;padding:8px 14px;font-size:.85rem;font-weight:600;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.25)';
    b.innerHTML='⚠️ Sem conexão com a nuvem — os dados estão sendo salvos só neste computador. '
      +'<button onclick="location.reload()" style="margin-left:8px;background:#fff;color:#c0392b;border:none;border-radius:5px;padding:3px 12px;font-weight:800;cursor:pointer">🔄 Recarregar</button>';
    document.body.appendChild(b);
  }
  function _fbEnsureLoaded(attempt){
    attempt = attempt||0;
    if(_fbTentarInit()) return;
    if(attempt >= 8){ _fbAvisoOffline(); return; }
    _fbInjetarScripts(function(){ setTimeout(function(){ _fbEnsureLoaded(attempt+1); }, 1500); });
  }
  _fbEnsureLoaded(0);
  try{ _iniciarChecagemVersaoPublicada(); }catch(e){}

  const _FB_AUTH_MAP = {}; 

  function _fbAuthLogin(erpUser, onSuccess, onError){
    try{
      if(!window.secureAuth || typeof window.secureAuth.restore !== 'function'){
        onError && onError(new Error('Camada segura de autenticação indisponível.'));
        return;
      }
      window.secureAuth.restore(erpUser)
        .then(function(ok){
          if(ok){
            try{ const b=document.getElementById('fb-auth-banner'); if(b) b.remove(); }catch(e){}
            try{ _versaoChecagemAtiva=false; _iniciarChecagemVersao(); }catch(e){}
            onSuccess && onSuccess();
          } else {
            onError && onError(new Error('Sessão Firebase não encontrada ou expirada.'));
          }
        })
        .catch(function(err){ onError && onError(err); });
    }catch(err){ onError && onError(err); }
  }

  function _fbAuthLogout(){
    try{ firebase.auth().signOut(); }catch(e){}
  }

  function _fbTemUsuarioAuth(){
    try{ return !!(typeof firebase!=='undefined' && firebase.auth && firebase.auth().currentUser); }catch(e){ return false; }
  }

  function _fbRestaurarAuthEExecutar(fn, atrasoErro){
    if(_fbTemUsuarioAuth()){ fn&&fn(); return true; }
    if(window.__ERP_LOGOUT_IN_PROGRESS__) return false;
    let un=''; try{ un=sessionStorage.getItem('mm_sessao')||''; }catch(e){}
    if(!un) return false;
    _fbAuthLogin(un, function(){ setTimeout(function(){ try{ fn&&fn(); }catch(e){} },50); }, function(){
      if(atrasoErro) setTimeout(function(){ try{ fn&&fn(); }catch(e){} }, atrasoErro);
    });
    return false;
  }

  function _estoqueAplicarDaNuvem(remoto, confiavel, shallowKeys){
    try{
      if(typeof ESTOQUE_DB==='undefined') return false;
      const cloudTinha=Array.isArray(shallowKeys) && shallowKeys.indexOf('estoque')>=0;
      const leituraOk=remoto && typeof remoto==='object' && !Array.isArray(remoto);
      if(confiavel){

        if(cloudTinha && !leituraOk) return false;
        Object.keys(ESTOQUE_DB).forEach(function(k){ delete ESTOQUE_DB[k]; });
        if(leituraOk) Object.assign(ESTOQUE_DB, remoto);
      } else if(leituraOk){
        
        Object.assign(ESTOQUE_DB, remoto);
      } else return false;
      try{ localStorage.setItem('mm_estoque', JSON.stringify(ESTOQUE_DB)); }catch(e){}
      try{ if(typeof refreshMetaisGlobals==='function') refreshMetaisGlobals(); }catch(e){}
      return true;
    }catch(e){ console.warn('_estoqueAplicarDaNuvem:',e); return false; }
  }

  function _tanqueTemPendenteLocal(){
    try{ return localStorage.getItem('mm_tanque_pendente')==='1'; }catch(e){ return false; }
  }

  function _tanquePersistirCache(){
    try{ localStorage.setItem('mm_tanque',JSON.stringify(TANQUE_DB||[])); }catch(e){}
  }

  function _tanqueRenderizarSeAberto(){
    try{
      const aba=document.getElementById('tab-combustivel_rudnick');
      if(aba&&aba.classList.contains('active')){
        if(typeof renderTanque==='function') renderTanque();
        if(typeof renderSaidasTanque==='function') renderSaidasTanque();
        if(typeof renderHistoricoEntradasTanque==='function') renderHistoricoEntradasTanque();
      }
    }catch(e){}
  }

  function _tanqueAplicarNuvem(remoto,confiavel,remotoDeleted){
    try{
      if(typeof TANQUE_DB==='undefined' || typeof _syncTanque==='undefined') return false;
      _syncTanque.aplicarTombstonesRemotos(remotoDeleted);
      const preservarLocal=_tanqueTemPendenteLocal();
      _syncTanque.carregarDeRemoto(remoto,!!confiavel&&!preservarLocal);
      _syncTanque.aplicarTombstonesRemotos(remotoDeleted);
      _tanquePersistirCache();
      _tanqueRenderizarSeAberto();
      return true;
    }catch(e){ console.warn('tanque sync:',e); return false; }
  }

  function _saldosDaNuvem(d){
    const legado=d&&d.saldoDevedor, espelho=d&&d.saldos;
    const ok=function(v){ return v&&typeof v==='object'&&!Array.isArray(v); };
    if(!ok(legado)&&!ok(espelho)) return false;
    Object.keys(SALDO_DEVEDOR_FORN).forEach(function(k){ delete SALDO_DEVEDOR_FORN[k]; });
    const valor=function(v){ return v&&typeof v==='object'?Number(v.valor||0):Number(v||0); };
    const a=ok(legado)?legado:{}, b=ok(espelho)?espelho:{};
    new Set(Object.keys(a).concat(Object.keys(b))).forEach(function(k){
      const escolhido=valor(a[k])>0?a[k]:(valor(b[k])>0?b[k]:null);
      if(escolhido!=null) SALDO_DEVEDOR_FORN[k]=escolhido;
    });
    return true;
  }

  function _fcAplicarNuvem(d){
    if(!d || !Array.isArray(d._shallowKeys)) return false;
    const refs=[
      ['adtCli', ADT_CLI], ['chequesCli', CHEQUES_CLI],
      ['fcLanc', FC_LANC], ['fcSaldoIni', FC_SALDO_INI]
    ];
    for(const [key,target] of refs){
      const presente=d._shallowKeys.includes(key);
      const valor=d[key];
      if(presente && (valor===undefined || valor===null)){
        console.warn('Ficha financeira: leitura parcial de '+key+'; mantendo dados até nova leitura.');
        return false;
      }
      if(valor!==undefined && valor!==null && (typeof valor!=='object' || Array.isArray(valor))){
        console.warn('Ficha financeira: formato inesperado em '+key+'; não aplicar snapshot.');
        return false;
      }
    }
    for(const [key,target] of refs){
      Object.keys(target).forEach(k=>delete target[k]);
      Object.assign(target,d[key]||{});
    }
    window.__ERP_FINANCE_CLOUD_READY__=true;

    return true;
  }

  function _fcRedesenharSeAberta(){
    if(!window.__ERP_FINANCE_CLOUD_READY__) return;
    try{
      const aba=document.getElementById('tab-fin_clientes');
      if(aba && aba.classList.contains('active')){
        if(typeof renderFichaCliente==='function') renderFichaCliente();
        if(typeof fcRenderResumo==='function' && typeof _fcAba!=='undefined' && _fcAba==='resumo') fcRenderResumo();
      }
    }catch(e){console.warn('Atualização da ficha financeira:',e);}
  }

  function _aplicarConfigNegocio(d){
    try{
      var cfg=d&&d.config;
      if(!cfg || typeof cfg!=='object') return;
      const currentDirectory=window.__ERP_COMPANY_DIRECTORY_STATE__;
      const publicDirectory=window.__PUBLIC_BUSINESS_CONFIG__;
      const source=currentDirectory&&Array.isArray(currentDirectory.companies)?{
        companies:currentDirectory.companies,
        inactiveCompanies:currentDirectory.inactiveCompanies,
        deletedCompanies:currentDirectory.deletedCompanies,
        revision:currentDirectory.revision
      }:publicDirectory&&Array.isArray(publicDirectory.employeeCompanies)?{
        companies:publicDirectory.employeeCompanies,
        inactiveCompanies:publicDirectory.inactiveCompanies,
        deletedCompanies:publicDirectory.deletedCompanies,
        revision:publicDirectory.companyDirectoryRevision
      }:null;
      if(source){
        cfg={...cfg,employeeCompanies:source.companies.slice(),inactiveCompanies:(source.inactiveCompanies||[]).slice(),deletedCompanies:(source.deletedCompanies||[]).slice(),companyDirectoryRevision:Number(source.revision)||0};
      }
      if(typeof ERP_BUSINESS_CONFIG!=='undefined'){ Object.keys(ERP_BUSINESS_CONFIG).forEach(function(k){delete ERP_BUSINESS_CONFIG[k];}); Object.assign(ERP_BUSINESS_CONFIG,cfg); }
      if(typeof EMPRESAS_INFO!=='undefined' && cfg.companies && typeof cfg.companies==='object'){
        Object.keys(EMPRESAS_INFO).forEach(function(k){ delete EMPRESAS_INFO[k]; });
        Object.assign(EMPRESAS_INFO, cfg.companies);
      }
      if(typeof EMPRESAS!=='undefined' && Array.isArray(cfg.expenseGroups)){
        EMPRESAS.length=0; cfg.expenseGroups.forEach(function(x){ if(x!=null) EMPRESAS.push(String(x)); });
      }
      if(typeof EMP_COLORS!=='undefined' && cfg.expenseGroupColors && typeof cfg.expenseGroupColors==='object'){
        Object.keys(EMP_COLORS).forEach(function(k){ delete EMP_COLORS[k]; });
        Object.assign(EMP_COLORS, cfg.expenseGroupColors);
      }
      try{ if(typeof _popularEmpresasDespesa==='function') _popularEmpresasDespesa(); }catch(_e){}
      try{ if(typeof window.__erpRefreshCompanySources==='function') window.__erpRefreshCompanySources(); }catch(_e){}
      try{ if(Array.isArray(cfg.financeCompanies) && typeof window.renderContasPagar==='function') window.renderContasPagar(); }catch(_e){}
      try{
        var nf=document.getElementById('nfu-emp');
        if(nf && typeof _cfgEmployeeCompanyOptionsHtml==='function') nf.innerHTML=_cfgEmployeeCompanyOptionsHtml(nf.value||'');
        var ef=document.getElementById('efn-emp');
        if(ef && typeof _cfgEmployeeCompanyOptionsHtml==='function') ef.innerHTML=_cfgEmployeeCompanyOptionsHtml(ef.value||'');
      }catch(_e){}
      try{
        var dlEmp=document.getElementById('dlist-empresas');
        if(dlEmp && typeof window.__erpRefreshCompanySources==='function')window.__erpRefreshCompanySources();
        var fcfg=cfg.fiscalCompanies&&typeof cfg.fiscalCompanies==='object'?cfg.fiscalCompanies:{};
        try{ if(typeof _fiscalEnsureEmpresa==='function') _fiscalEnsureEmpresa(); if(typeof _fiscalRenderEmpresaBotoes==='function') _fiscalRenderEmpresaBotoes(); }catch(_e3){}
        var fkey=(typeof _fiscalEmpresa!=='undefined'?_fiscalEmpresa:''); var fv=fcfg[fkey]||{};
        var fbadge=document.getElementById('fiscal-emp-badge'); if(fbadge){ var fl=String(fv.label||''); fbadge.textContent=(fv.icon?String(fv.icon)+' ':'')+fl+(fl?' selecionada':''); }
        var fest=document.getElementById('est-emp-label'); if(fest) fest.textContent=String(fv.shortLabel||fv.label||'');
        var mods=cfg.dashboardModules&&typeof cfg.dashboardModules==='object'?cfg.dashboardModules:{};
        document.querySelectorAll('[data-dashboard-description]').forEach(function(el){ var m=mods[el.getAttribute('data-dashboard-description')]||{}; el.textContent=String(m.description||''); });
        document.querySelectorAll('[data-dashboard-responsible]').forEach(function(el){ var m=mods[el.getAttribute('data-dashboard-responsible')]||{}; el.textContent=String(m.responsible||''); });
      }catch(_e){}
      if(Array.isArray(cfg.chequeBanks)){
        try{
          if(typeof _ADT_CHQ_BANCOS!=='undefined'){ _ADT_CHQ_BANCOS.length=0; cfg.chequeBanks.forEach(function(x){if(x&&x.name)_ADT_CHQ_BANCOS.push(String(x.name));}); }
          if(typeof _CHQ_BANCO_COD!=='undefined'){ Object.keys(_CHQ_BANCO_COD).forEach(function(k){delete _CHQ_BANCO_COD[k];}); cfg.chequeBanks.forEach(function(x){if(x&&x.name&&x.code)_CHQ_BANCO_COD[x.name]=x.code;}); }
          if(typeof _CHQ_BANCO_COR!=='undefined'){ Object.keys(_CHQ_BANCO_COR).forEach(function(k){delete _CHQ_BANCO_COR[k];}); cfg.chequeBanks.forEach(function(x){if(x&&x.name&&x.color)_CHQ_BANCO_COR[x.name]=x.color;}); }
        }catch(_e){}
      }
      
      if(cfg.fiscalData && typeof cfg.fiscalData==='object'){
        try{
          if(typeof FISCAL_LANC_SEED_2026!=='undefined') FISCAL_LANC_SEED_2026=cfg.fiscalData.lancSeed2026||{};
          if(typeof FISCAL_KG_PATCH_2026!=='undefined') FISCAL_KG_PATCH_2026=cfg.fiscalData.kgPatch2026||{};
          if(typeof FISCAL_KG_PATCH_2026_V6!=='undefined') FISCAL_KG_PATCH_2026_V6=cfg.fiscalData.kgPatch2026v6||{};
          if(typeof FISCAL_ENTRADA_PATCH_NF4954!=='undefined') FISCAL_ENTRADA_PATCH_NF4954=cfg.fiscalData.entradaPatchNF4954||{};
          if(typeof FISCAL_DEVOLUCAO_PATCHES_2026!=='undefined') FISCAL_DEVOLUCAO_PATCHES_2026=cfg.fiscalData.devolucaoPatches2026||[];
          if(typeof FISCAL_DOCS_JUL2026_PATCHES!=='undefined') FISCAL_DOCS_JUL2026_PATCHES=cfg.fiscalData.docsJul2026Patches||[];
          if(typeof FISCAL_DATA_REAL_2026!=='undefined') FISCAL_DATA_REAL_2026=cfg.fiscalData.dataReal2026||{};
          if(typeof FISCAL_SALDO_INICIAL_2026!=='undefined') FISCAL_SALDO_INICIAL_2026=cfg.fiscalData.saldoInicial2026||[];
          if(typeof FISCAL_SALDO_INICIAL_DATA!=='undefined') FISCAL_SALDO_INICIAL_DATA=cfg.fiscalData.saldoInicialData||'';
          if(typeof FISCAL_AJUSTE_ESTOQUE_2026!=='undefined') FISCAL_AJUSTE_ESTOQUE_2026=cfg.fiscalData.ajusteEstoque2026||[];
          if(typeof FISCAL_AJUSTE_ESTOQUE_DATA!=='undefined') FISCAL_AJUSTE_ESTOQUE_DATA=cfg.fiscalData.ajusteEstoqueData||'';
          if(typeof FISCAL_NCM_OVERRIDE_2026!=='undefined') FISCAL_NCM_OVERRIDE_2026=cfg.fiscalData.ncmOverride2026||{};
        }catch(_e){}
      }
    }catch(e){ console.warn('config negócio:', e); }
  }

  function _verificarReset(d){
    try{
      if(!d || !d._reset) return false;
      let visto=null; try{ visto=localStorage.getItem('mm_reset_visto'); }catch(e){}
      if(String(visto)===String(d._reset)) return false;
      console.warn('RECOMEÇO detectado — limpando dados locais deste computador.');
      const chaves=[];
      for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); if(k&&k.indexOf('mm_')===0) chaves.push(k); }
      chaves.forEach(function(k){ try{ localStorage.removeItem(k); }catch(e){} });
      try{ localStorage.setItem('mm_reset_visto', String(d._reset)); }catch(e){}
      location.reload();
      return true;
    }catch(e){ console.warn('_verificarReset erro:', e); return false; }
  }

  function _aplicarUntomb(u){
    try{
      if(u && u.tickets && typeof TICKETS_DELETED!=='undefined'){
        let mudou=false;
        Object.keys(u.tickets).forEach(function(id){ if(TICKETS_DELETED.has(id)){ TICKETS_DELETED.delete(id); mudou=true; } });
        if(mudou){ try{ localStorage.setItem('mm_tickets_deletados', JSON.stringify([...TICKETS_DELETED])); }catch(e){} }
      }
      if(u && u.contasPagar && typeof CONTAS_PAGAR_DELETED!=='undefined'){
        let mudou2=false;
        Object.keys(u.contasPagar).forEach(function(id){ if(CONTAS_PAGAR_DELETED.has(id)){ CONTAS_PAGAR_DELETED.delete(id); mudou2=true; } });
        if(mudou2){ try{ localStorage.setItem('mm_cp_deletados', JSON.stringify([...CONTAS_PAGAR_DELETED])); }catch(e){} }
      }
    }catch(e){ console.warn('_aplicarUntomb erro:', e); }
  }

  function _fbAvisoAuthFalhou(codigo){
    try{
      if(document.getElementById('fb-auth-banner') || !document.body) return;
      const b=document.createElement('div');
      b.id='fb-auth-banner';
      b.style.cssText='position:fixed;top:0;left:0;right:0;z-index:99999;background:#c0392b;color:#fff;padding:8px 14px;font-size:.85rem;font-weight:600;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.25)';
      b.innerHTML='⚠️ Não foi possível entrar na nuvem ('+(codigo||'erro')+') — os dados NÃO vão sincronizar neste computador. '
        +'<button onclick="location.reload()" style="margin-left:8px;background:#fff;color:#c0392b;border:none;border-radius:5px;padding:3px 12px;font-weight:800;cursor:pointer">🔄 Tentar de novo</button>';
      document.body.appendChild(b);
    }catch(e){}
  }

  let _fbSyncPendente = false;
  let _fbAtualizando = false;
  let _fbPronto = false; 
  let _fbPendente = false; 
  let _fbDadosCarregados = false; 
  let CUSTO_CASA = {};
  let VEICPESS_DB = [];   
  let MANUTPESS_DB = [];  
  let _fbTimer = null;
  let _fbOnline = true;
  let _fbSaveRetries = 0;
  let _fbUltimoErroNotificado='';
  let _fbUltimoErroNotificadoEm=0;
  let _fbChangeVersion = 0;
  let _fbAtualizandoTimer = null;
  let _fbVerificarDepoisDeSalvar=null;
  const _fbSaveReceipt = {
    requested:0, confirmed:0, pending:false, error:null
  };
  window.__ERP_CLOUD_SAVE_STATE__ = _fbSaveReceipt;
  const _FB_PENDENTE_ANTERIOR='Alterações locais ainda não confirmadas na nuvem.';
  try{ if(localStorage.getItem('mm_fb_pendente')==='1'){_fbSaveReceipt.pending=true;_fbSaveReceipt.error=_FB_PENDENTE_ANTERIOR;} }catch(_e){}
  function _fbDescartarPendenteAnterior(){
    try{ localStorage.setItem('mm_fb_pendente','0'); }catch(e){}
    if(_fbSaveReceipt.error===_FB_PENDENTE_ANTERIOR&&!_fbSaveReceipt.requested) _fbPublicarRecibo({pending:false,error:null});
  }
  function _fbPublicarRecibo(patch){
    Object.assign(_fbSaveReceipt,patch);
    try{ document.dispatchEvent(new CustomEvent('erp:cloud-save-state',{
      detail:{..._fbSaveReceipt}
    })); }catch(_e){}
  }
  function _filtrarAdiantamentosExcluidos(target,tombstones){
    Object.entries(tombstones||{}).forEach(function([fornCod,removed]){
      if(!Array.isArray(target?.[fornCod]))return;
      const ids=new Set(Object.keys(removed||{}));
      target[fornCod]=target[fornCod].filter(a=>a&&!ids.has(String(a.cod)));
    });
  }
  const _fbAdiantamentosBase=Object.create(null);
  function _fbAdiantamentoConfirmado(fornCod,items){
    if(!fornCod)return;
    _fbAdiantamentosBase[fornCod]=JSON.stringify(items||[]);
  }
  function _fbAdiantamentosRecebidos(remote){
    Object.entries(remote||{}).forEach(function([fornCod,items]){
      _fbAdiantamentoConfirmado(fornCod,Array.isArray(items)?items:Object.values(items||{}).filter(Boolean));
    });
  }
  function _fbAdiantamentosAlterados(target){
    const captured={};
    Object.entries(target||{}).forEach(function([fornCod,items]){
      const json=JSON.stringify(items);
      if(json!==_fbAdiantamentosBase[fornCod])captured[fornCod]={items,json};
    });
    return captured;
  }
  function _fbConfirmarAdiantamentosLote(captured){
    Object.entries(captured||{}).forEach(function([fornCod,info]){
      if(JSON.stringify(ADT_POR_FORN[fornCod])===info.json)_fbAdiantamentosBase[fornCod]=info.json;
    });
  }
  let _fbSalvamentoEmAndamento=null;
  let _fbSalvarOutraVez=false;
  function _fbPreservarComprasConfirmadas(remotos, locaisAntes){
    const recent=window.__ERP_PURCHASE_RECENT_CONFIRMED__;
    if(!(recent instanceof Map))return;
    const now=Date.now();
    for(const [id,entry] of recent.entries()){
      if(!entry || now-Number(entry.ts)>30000 || !entry.ticket?._purchaseOperationId){
        recent.delete(id);continue;
      }
      if(typeof TICKETS_DELETED!=='undefined' && TICKETS_DELETED.has(id)){
        recent.delete(id);continue;
      }
      if(remotos && Object.prototype.hasOwnProperty.call(remotos,id)
          && remotos[id]!=null){recent.delete(id);continue;}
      const local=locaisAntes?.[id];
      const restored=local?._purchaseOperationId===entry.ticket._purchaseOperationId
        ?local:entry.ticket;
      TICKETS_DB[id]=JSON.parse(JSON.stringify(restored));
    }
  }
  function _fbTicketSnapshotConfirmado(remotos,confiavel){
    if(remotos && typeof remotos==='object')Object.keys(remotos).forEach(function(k){
      delete _fbEnviadoOk['tickets/'+k];
    });
    if(confiavel){ _ticketsAtualizarSnapshot(); return; }
    if(!remotos || typeof remotos!=='object' || Array.isArray(remotos))return;
    Object.keys(TICKETS_DB||{}).forEach(function(k){
      const local=JSON.stringify(TICKETS_DB[k]);
      const remoto=remotos[k]===undefined?undefined:JSON.stringify(remotos[k]);
      if(remoto!==undefined && remoto===local)_ticketsSnapJSON[k]=local;
      else delete _ticketsSnapJSON[k];
    });
  }
  function _fbTicketConfirmarLote(enviados,removidos){
    Object.entries(enviados||{}).forEach(function(par){
      const [key,json]=par;
      if(Object.prototype.hasOwnProperty.call(TICKETS_DB,key) && JSON.stringify(TICKETS_DB[key])===json){
        _ticketsSnapJSON[key]=json;
      }
    });
    for(const key of removidos||[]){ if(!(key in TICKETS_DB))delete _ticketsSnapJSON[key]; }
  }

  function _fbSetStatus(status, detalhe){ 
    const el=document.getElementById('fb-status-dot');
    if(!el) return;
    const map={ok:'🟢',saving:'🟡',error:'🔴',offline:'⚫'};
    const tip={ok:'Firebase OK',saving:'Salvando...',error:'Erro ao salvar — tentando novamente',offline:'Sem conexão — dados salvos localmente'};
    el.textContent=map[status]||'🟡';
    el.title=(tip[status]||'')+(detalhe?(' | Detalhe do erro: '+detalhe):'');
  }

  function _comTimeoutFirebase(promise, ms){
    return new Promise(function(resolve, reject){
      const t=setTimeout(function(){ reject(new Error('Tempo esgotado ao salvar no Firebase (rede lenta ou instável)')); }, ms);
      promise.then(function(v){ clearTimeout(t); resolve(v); }, function(e){ clearTimeout(t); reject(e); });
    });
  }

  function _expandirEntradaGrande(chave, valor, limiteBytes){
    let tamanho;
    try{ tamanho=JSON.stringify(valor).length+chave.length+4; }catch(e){ tamanho=0; }
    if(tamanho<=limiteBytes) return [[chave, valor]];
    if(valor && typeof valor==='object' && !Array.isArray(valor)){
      const subchaves=Object.keys(valor);
      if(subchaves.length>1){
        let resultado=[];
        subchaves.forEach(function(sk){
          resultado=resultado.concat(_expandirEntradaGrande(chave+'/'+sk, valor[sk], limiteBytes));
        });
        return resultado;
      }
    }

    return [[chave, valor]];
  }

  const MAX_ITENS_POR_LOTE = 3000;

  function _prioridadeChave(k){
    const raiz = String(k).split('/')[0];
    const alta = ['tickets','contasPagar','contasPagarDeleted','contasReceber','vendas','vales','adiantamentos','cheques','saldos','estoque','lancBanco','fcLanc','fcSaldoIni','adtCli','chequesCli','clientes','fornecedores','fornDeleted','bancos','metais','custosCasa','tanque','tanqueDeleted','tanqueDeletedV2','precosForn','precosCli','saldoDevedor','bags','bagsMov','users','agendaEntregas','viagem','combustivel','fornDespesa','ponto','folha','frota','manutencao','frotaDeleted','manutencaoDeleted','afazeres','afazeresDeleted'];
    const baixa = ['docsEmpresas','contratos','coordNotas','epi','reunioes','advertencias','historico','funcEdit','fornVeiculos','coordFuncObs','fiscal','fiscalApur','almoxa','almoxaMov','despGrupo'];
    if(alta.indexOf(raiz)>=0) return 0;
    if(baixa.indexOf(raiz)>=0) return 2;
    return 1;
  }

  const _fbEnviadoOk = {};
  function _fbFiltrarJaEnviado(dados){
    const filtrado={};
    let pulados=0;
    Object.keys(dados).forEach(function(k){
      if(k==='_ts'||k==='_user'){ filtrado[k]=dados[k]; return; }
      if(dados[k]===null){ if(_fbRejeitadoIgual(k,'null')||_fbEnviadoOk[k]==='null'){ pulados++; return; } filtrado[k]=null; return; }
      let str; try{ str=JSON.stringify(dados[k]); }catch(e){ str=undefined; }
      if(str!==undefined && (_fbEnviadoOk[k]===str||_fbRejeitadoIgual(k,str))){ pulados++; return; }
      filtrado[k]=dados[k];
    });
    if(pulados>0&&window.__ERP_DEBUG_SYNC__===true)console.info('fbSalvar: '+pulados+' itens inalterados pulados (já estão na nuvem).');
    return filtrado;
  }
  window.__erpSalvarAgora=function(){ return _fbSalvarAgora(); };
  window.__erpConfirmarNaNuvem=function(caminho,valor){ try{ _fbEnviadoOk[caminho]=valor==null?'null':JSON.stringify(valor); }catch(e){} };
  function _fbMarcarEnviado(objLote){
    Object.keys(objLote).forEach(function(k){
      if(k==='_ts'||k==='_user') return;
      try{ _fbEnviadoOk[k]=JSON.stringify(objLote[k]); }catch(e){}
    });
  }
  function _fbReabrirApagadosQueVoltaram(d){
    if(!d||typeof d!=='object')return;
    Object.keys(_fbEnviadoOk).forEach(function(k){
      if(_fbEnviadoOk[k]!=='null')return;
      const i=k.indexOf('/'); if(i<1)return;
      const registros=d[k.slice(0,i)], id=k.slice(i+1);
      if(registros&&typeof registros==='object'&&!Array.isArray(registros)&&Object.prototype.hasOwnProperty.call(registros,id)&&registros[id]!=null) delete _fbEnviadoOk[k];
    });
  }
  function _fbMesclarPorChave(no,remoto,alvo){
    if(!alvo||typeof alvo!=='object'||Array.isArray(alvo)) return false;
    const rem=(remoto&&typeof remoto==='object'&&!Array.isArray(remoto))?remoto:{};
    let mudou=false;
    new Set(Object.keys(rem).concat(Object.keys(alvo))).forEach(function(k){
      let local,novo;
      try{ local=JSON.stringify(alvo[k]); novo=JSON.stringify(rem[k]); }catch(e){ return; }
      if(local===novo) return;
      const base=_fbEnviadoOk[no+'/'+k];
      const localVazio=alvo[k]===undefined||alvo[k]===null;
      if(!localVazio&&local!==base) return;
      if(rem[k]===undefined||rem[k]===null){
        if(base===undefined) return;
        delete alvo[k];
      } else alvo[k]=rem[k];
      mudou=true;
    });
    return mudou;
  }
  function _fbLocalSemEdicao(no,valor){
    if(valor===undefined||valor===null||valor===''||(Array.isArray(valor)&&!valor.length)) return true;
    try{ return JSON.stringify(valor)===_fbEnviadoOk[no]; }catch(e){ return false; }
  }
  function _fbMesclarSemDonoNoServidor(d){
    if(_fbNoLido(d,'custosCasa') && _fbMesclarPorChave('custosCasa',d.custosCasa,CUSTO_CASA)){
      try{ localStorage.setItem('mm_custo_casa',JSON.stringify(CUSTO_CASA)); }catch(e){}
    }
    if(_fbNoLido(d,'fornVeiculos')){
      let fv={};
      try{ fv=JSON.parse(localStorage.getItem('mm_forn_veiculos')||'{}')||{}; }catch(e){ fv={}; }
      if(_fbMesclarPorChave('fornVeiculos',d.fornVeiculos,fv)){
        try{ localStorage.setItem('mm_forn_veiculos',JSON.stringify(fv)); }catch(e){}
      }
    }
    const lista=function(v){ return Array.isArray(v)?v.filter(Boolean):(v&&typeof v==='object'?Object.values(v).filter(Boolean):[]); };
    if(_fbNoLido(d,'veicPess') && _fbLocalSemEdicao('veicPess',VEICPESS_DB)){
      VEICPESS_DB=lista(d.veicPess);
      try{ localStorage.setItem('mm_veicpess',JSON.stringify(VEICPESS_DB)); }catch(e){}
    }
    if(_fbNoLido(d,'manutPess') && _fbLocalSemEdicao('manutPess',MANUTPESS_DB)){
      MANUTPESS_DB=lista(d.manutPess);
      try{ localStorage.setItem('mm_manutpess',JSON.stringify(MANUTPESS_DB)); }catch(e){}
    }
    if(_fbNoLido(d,'viagemLimite')){
      let atual='';
      try{ atual=localStorage.getItem('mm_viagem_limite')||''; }catch(e){}
      if(_fbLocalSemEdicao('viagemLimite',atual)){
        try{
          if(d.viagemLimite) localStorage.setItem('mm_viagem_limite',String(d.viagemLimite));
          else localStorage.removeItem('mm_viagem_limite');
        }catch(e){}
      }
    }
  }
  function _fbPrecosFornDaNuvem(remoto){
    if(typeof PRECOS_FORN_DATA==='undefined'||!remoto||typeof remoto!=='object'||Array.isArray(remoto))return;
    Object.keys(PRECOS_FORN_DATA).forEach(function(k){ if(!Object.prototype.hasOwnProperty.call(remoto,k)) PRECOS_FORN_DATA[k]={}; });
    Object.keys(remoto).forEach(function(k){ const v=remoto[k]; PRECOS_FORN_DATA[k]=v&&typeof v==='object'&&!Array.isArray(v)?v:{}; });
    try{ localStorage.setItem('mm_precos_forn',JSON.stringify(PRECOS_FORN_DATA)); }catch(e){}
  }
  function _fbRegistrarBaseConfirmada(d){
    if(!d||typeof d!=='object')return;
    Object.entries(d).forEach(function([no,registros]){
      if(no.startsWith('_'))return;
      if(Array.isArray(registros)||(registros!=null&&typeof registros!=='object')){
        try{ _fbEnviadoOk[no]=JSON.stringify(registros); }catch(e){}
        return;
      }
      if(!registros || typeof registros!=='object')return;
      Object.entries(registros).forEach(function([id,valor]){
        try{ _fbEnviadoOk[no+'/'+id]=JSON.stringify(valor); }catch(e){}
      });
    });
  }
  function _dividirEmLotes(dados, limiteBytes, maxItens){
    maxItens = maxItens || MAX_ITENS_POR_LOTE;
    let entradas=[];
    Object.entries(dados).forEach(function(par){
      entradas=entradas.concat(_expandirEntradaGrande(par[0], par[1], limiteBytes));
    });
    entradas.sort(function(a,b){ return _prioridadeChave(a[0])-_prioridadeChave(b[0]); });
    const lotes=[];
    let loteAtual={};
    let tamanhoAtual=2; 
    let itensAtual=0;
    entradas.forEach(function(par){
      const k=par[0], v=par[1];
      let tamanhoItem;
      try{ tamanhoItem=JSON.stringify(v).length+k.length+4; }catch(e){ tamanhoItem=0; }
      if((tamanhoAtual+tamanhoItem>limiteBytes || itensAtual>=maxItens) && itensAtual>0){
        lotes.push(loteAtual);
        loteAtual={};
        tamanhoAtual=2;
        itensAtual=0;
      }
      loteAtual[k]=v;
      tamanhoAtual+=tamanhoItem;
      itensAtual++;
    });
    if(itensAtual>0) lotes.push(loteAtual);
    return lotes;
  }

  function _fbLimparUndefined(o){
    if(Array.isArray(o)) return o.map(_fbLimparUndefined);
    if(o && typeof o==='object'){
      const r={};
      for(const k in o){ if(!Object.prototype.hasOwnProperty.call(o,k)) continue; const v=_fbLimparUndefined(o[k]); if(v!==undefined) r[k]=v; }
      return r;
    }
    if(o===undefined) return undefined;
    if(typeof o==='number' && !isFinite(o)) return undefined; 
    return o;
  }
  function _agruparAtualizacoesErp(dados){
    const grupos={};
    Object.keys(dados||{}).forEach(function(chave){
      const partes=String(chave).split('/');
      const raiz=partes.shift();
      if(!raiz) return;
      if(!grupos[raiz]) grupos[raiz]={temValor:false,valor:undefined,patch:{}};
      if(!partes.length){
        grupos[raiz].temValor=true;
        grupos[raiz].valor=dados[chave];
      }else{
        grupos[raiz].patch[partes.join('/')]=dados[chave];
      }
    });
    return grupos;
  }

  async function _enviarMapaErp(dados){
    const grupos=_agruparAtualizacoesErp(dados);
    const patch={};
    Object.entries(grupos).forEach(function([raiz,grupo]){
      if(grupo.temValor){
        const value=grupo.valor;
        const filhos=Object.entries(grupo.patch);
        if(!filhos.length){ patch[raiz]=value; return; }
        const sobreposto=new Error('Lote com caminhos sobrepostos em erp/'+raiz);
        sobreposto.code='SYNC_OVERLAP';
        throw sobreposto;
      }
      Object.entries(grupo.patch).forEach(function([sub,val]){patch[raiz+'/'+sub]=val;});
    });
    if(!Object.keys(patch).length)return;
    try{
      await _comTimeoutFirebase(window._fbDB.ref('erp').update(patch),75000);
    }catch(error){
      const falha=new Error('Atualizacao atomica RTDB recusada para '+Object.keys(grupos).join(', ')+': '+String(error?.message||error));
      falha.code=error&&error.code;
      throw falha;
    }
  }

  const _FB_REJEITADOS_LS='mm_fb_rejeitados';
  const _FB_REJEICAO_VALIDADE={dado:12*3600*1000,ausente:30*24*3600*1000};
  const _fbRejeitados=(function(){
    const vivos={};
    try{
      const salvo=JSON.parse(localStorage.getItem(_FB_REJEITADOS_LS)||'{}');
      const agora=Date.now();
      Object.keys(salvo&&typeof salvo==='object'&&!Array.isArray(salvo)?salvo:{}).forEach(function(k){
        const item=salvo[k];
        if(!item||typeof item.s!=='string'||typeof item.t!=='number')return;
        const validade=item.s==='null'?_FB_REJEICAO_VALIDADE.ausente:_FB_REJEICAO_VALIDADE.dado;
        if(agora-item.t<validade)vivos[k]=item;
      });
    }catch(e){}
    return vivos;
  })();
  function _fbRejeitadoIgual(k, assinatura){ const item=_fbRejeitados[k]; return Boolean(item&&item.s===assinatura); }
  const _FB_NOMES_NOS={tickets:'Compras',contasPagar:'Contas a Pagar',contasPagarDeleted:'Contas a Pagar',lancBanco:'Extrato bancário',
    chequesCli:'Cheques de clientes',adtCli:'Adiantamentos de clientes',cheques:'Cheques de fornecedores',saldos:'Saldos de fornecedores',
    estoque:'Estoque',historico:'Histórico',vales:'Vales',ponto:'Ponto',folha:'Folha',combustivel:'Combustível',tanque:'Tanque',
    precosForn:'Preços de fornecedores',precosCli:'Preços de clientes',contratos:'Contratos',despGrupo:'Despesas do grupo'};
  function _fbErroDeRegra(e){
    const t=(String(e&&e.code||'')+' '+String(e&&e.message||'')).toLowerCase();
    return t.indexOf('permission')>=0||t.indexOf('invalid')>=0||t.indexOf('sync_overlap')>=0||t.indexOf('first argument')>=0;
  }
  function _fbChaveInvalida(k){
    return String(k).split('/').some(function(parte){ return !parte||/[.#$\[\]]/.test(parte); });
  }
  function _fbAssinatura(v){ try{ return JSON.stringify(v===undefined?null:v); }catch(e){ return '?'; } }
  function _fbSepararChavesInvalidas(dados){
    const validos={}, invalidas=[];
    Object.keys(dados||{}).forEach(function(k){
      if(k!=='_ts'&&k!=='_user'&&_fbChaveInvalida(k)) invalidas.push({chave:k,valor:dados[k],motivo:'INVALID_KEY'});
      else validos[k]=dados[k];
    });
    return {validos,invalidas};
  }
  async function _fbSessaoGrava(meta){
    if(meta._user===undefined) return true;
    try{ await _enviarMapaErp({_user:meta._user}); return true; }
    catch(e){ if(_fbErroDeRegra(e)) return false; throw e; }
  }
  async function _fbEnviarIsolando(lote, orcamento){
    const chaves=Object.keys(lote||{}).filter(function(k){ return k!=='_ts'&&k!=='_user'; });
    const rejeitadas=[], pendentes=[];
    let gravadas=0;
    async function tentar(lista){
      if(!lista.length) return;
      if(orcamento.restante<=0){ lista.forEach(function(k){ pendentes.push(k); }); return; }
      orcamento.restante--;
      const parte={}; lista.forEach(function(k){ parte[k]=lote[k]; });
      try{ await _enviarMapaErp(parte); _fbMarcarEnviado(parte); gravadas+=lista.length; return; }
      catch(e){
        if(!_fbErroDeRegra(e)) throw e;
        if(lista.length===1){ rejeitadas.push({chave:lista[0],valor:lote[lista[0]],motivo:String(e&&e.code||'PERMISSION_DENIED')}); return; }
        const meio=Math.ceil(lista.length/2);
        await tentar(lista.slice(0,meio));
        await tentar(lista.slice(meio));
      }
    }
    const porNo={};
    chaves.forEach(function(k){ const no=k.split('/')[0]; (porNo[no]=porNo[no]||[]).push(k); });
    for(const no of Object.keys(porNo)) await tentar(porNo[no]);
    return {rejeitadas,pendentes,gravadas};
  }
  function _fbReportarRejeicao(item){
    try{
      const user=firebase.auth&&firebase.auth().currentUser;
      if(!user) return;
      const partes=String(item.chave).split('/');
      const corpo=JSON.stringify({kind:'sync_rejected',module:partes[0].slice(0,40),code:partes.slice(1).join('/').slice(0,50)||'(nó inteiro)',path:String(item.motivo||'').slice(0,100)});
      user.getIdToken().then(function(token){
        return fetch('/api/engineering/telemetry',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:corpo});
      }).catch(function(){});
    }catch(e){}
  }
  let _fbUltimaFalhaReportada={msg:'',t:0};
  function _fbReportarFalhaSalvar(e){
    try{
      const msg=String((e&&e.message)||e||'erro').replace(/\s+/g,' ').slice(0,100);
      const code=String((e&&e.code)||'salvar').slice(0,50);
      if(_fbUltimaFalhaReportada.msg===msg && Date.now()-_fbUltimaFalhaReportada.t<600000) return;
      _fbUltimaFalhaReportada={msg:msg,t:Date.now()};
      const user=firebase.auth&&firebase.auth().currentUser;
      if(!user) return;
      const corpo=JSON.stringify({kind:'sync_rejected',module:'salvar',code:code,path:msg});
      user.getIdToken().then(function(token){
        return fetch('/api/engineering/telemetry',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:corpo});
      }).catch(function(){});
    }catch(_e){}
  }
  async function _fbTratarRejeitadas(rejeitadas){
    if(!rejeitadas.length) return;
    const reais=[];
    for(const item of rejeitadas){
      if(item.valor===null&&item.motivo!=='INVALID_KEY'){
        let remoto;
        try{ remoto=(await _comTimeoutFirebase(window._fbDB.ref('erp/'+item.chave).once('value'),15000)).val(); }catch(e){ remoto=undefined; }
        if(remoto===null){ _fbRejeitados[item.chave]={s:'null',t:Date.now()}; continue; }
      }
      _fbRejeitados[item.chave]={s:_fbAssinatura(item.valor),t:Date.now()};
      reais.push(item);
    }
    try{
      const chaves=Object.keys(_fbRejeitados);
      if(chaves.length>500) chaves.slice(0,chaves.length-500).forEach(function(k){ delete _fbRejeitados[k]; });
      localStorage.setItem(_FB_REJEITADOS_LS,JSON.stringify(_fbRejeitados));
    }catch(e){}
    if(!reais.length) return;
    console.warn('[Firebase] Itens recusados pelo servidor e mantidos só neste computador:',reais.map(function(r){ return r.chave+' ('+r.motivo+')'; }));
    reais.slice(0,5).forEach(_fbReportarRejeicao);
    const nomes=[...new Set(reais.map(function(r){ const no=String(r.chave).split('/')[0]; return _FB_NOMES_NOS[no]||no; }))];
    try{
      showToast('⚠️ '+reais.length+' alteração(ões) não foram aceitas pelo Firebase e ficaram só neste computador ('+nomes.slice(0,4).join(', ')+
        '). O restante foi salvo normalmente. O erro ficou registrado para correção.','warning',12000);
    }catch(e){}
  }

  async function _enviarDadosEmLotes(dados, limiteBytes, avisarOutros){
    const _tsAviso=dados&&dados._ts;
    dados = _fbFiltrarJaEnviado(dados);
    dados = _fbLimparUndefined(await _rtdbFiltrarGravacao(dados));
    const separados=_fbSepararChavesInvalidas(dados);
    dados=separados.validos;
    const rejeitadas=separados.invalidas.slice();
    if(Object.keys(dados).every(function(key){return key==='_ts'||key==='_user';})){
      if(avisarOutros===true && _tsAviso!==undefined){
        const claimsAviso=await _rtdbClaimsAtuais();
        await _enviarMapaErp({_ts:_tsAviso,_user:String(claimsAviso.erpUser||'')});
      } else if(window._fbTsPendentesProprios)window._fbTsPendentesProprios.delete(dados._ts);
      await _fbTratarRejeitadas(rejeitadas);
      return;
    }
    let tamanhoTotal;
    try{ tamanhoTotal=JSON.stringify(dados).length; }catch(e){ tamanhoTotal=0; }
    const _ts=dados._ts, _user=dados._user;
    const meta={};
    if(_ts!==undefined) meta._ts=_ts;
    if(_user!==undefined) meta._user=_user;
    if(tamanhoTotal<=limiteBytes && Object.keys(dados).length<=MAX_ITENS_POR_LOTE && !rejeitadas.length){
      try{
        const _r = await _enviarMapaErp(dados);
        _fbMarcarEnviado(dados);
        return _r;
      }catch(e){
        if(!_fbErroDeRegra(e)){
          e.message = (e&&e.message?e.message:'Erro desconhecido')+' [lote único, '+Object.keys(dados).length+' itens, ~'+Math.round(tamanhoTotal/1024)+'KB]';
          throw e;
        }
        if(!(await _fbSessaoGrava(meta))) throw e;
        const isolado=await _fbEnviarIsolando(dados,{restante:200});
        await _fbConfirmarSessaoEAplicar(meta, isolado, e);
        return;
      }
    }
    const resto={}; Object.keys(dados).forEach(function(k){ if(k!=='_ts'&&k!=='_user') resto[k]=dados[k]; });
    const lotes=_dividirEmLotes(resto, limiteBytes);
    let primeiroErro=null, sessaoOk=null;
    const orcamento={restante:200}, pendentes=[];
    for(let i=0;i<lotes.length;i++){
      try{
        await _enviarMapaErp(lotes[i]);
        _fbMarcarEnviado(lotes[i]);
        try{ _fbSetStatus('saving', 'Enviando '+(i+1)+' de '+lotes.length+' pacotes...'); }catch(_){ }
      }catch(e){
        if(_fbErroDeRegra(e)){
          primeiroErro=primeiroErro||e;
          if(sessaoOk===null) sessaoOk=await _fbSessaoGrava(meta);
          if(!sessaoOk) throw e;
          const isolado=await _fbEnviarIsolando(lotes[i],orcamento);
          isolado.rejeitadas.forEach(function(item){ rejeitadas.push(item); });
          isolado.pendentes.forEach(function(k){ pendentes.push(k); });
          continue;
        }
        let _tamLote; try{ _tamLote=JSON.stringify(lotes[i]).length; }catch(_){ _tamLote=0; }
        e.message = (e&&e.message?e.message:'Erro desconhecido')+' [lote '+(i+1)+' de '+lotes.length+', '+Object.keys(lotes[i]).length+' itens, ~'+Math.round(_tamLote/1024)+'KB, chaves: '+Object.keys(lotes[i]).slice(0,3).join(', ')+(Object.keys(lotes[i]).length>3?'...':'')+']';
        throw e;
      }
    }
    await _fbConfirmarSessaoEAplicar(meta, {rejeitadas,pendentes}, primeiroErro);
  }
  async function _fbConfirmarSessaoEAplicar(meta, resultado, erroOriginal){
    if(Object.keys(meta).length){
      try{ await _enviarMapaErp(meta); _fbMarcarEnviado(meta); }
      catch(e){ throw erroOriginal||e; }
    }
    await _fbTratarRejeitadas(resultado.rejeitadas);
    if(resultado.pendentes&&resultado.pendentes.length){
      const resto=erroOriginal||new Error('Gravação parcial');
      resto.message=String(resto.message||'')+' ['+resultado.pendentes.length+' item(ns) ficam para a próxima tentativa]';
      throw resto;
    }
  }

  window.__erpAvisarOutrosComputadores=async function(){
    if(!window._fbDB||!_fbTemUsuarioAuth()) return false;
    const ts=(typeof window.__erpServerNow==='function'?window.__erpServerNow():Date.now());
    if(!window._fbTsPendentesProprios) window._fbTsPendentesProprios=new Set();
    window._fbTsPendentesProprios.add(ts);
    window._fbUltimoTs=ts;
    try{
      const claims=await _rtdbClaimsAtuais();
      await _enviarMapaErp({_ts:ts,_user:String(claims.erpUser||'')});
      return true;
    }catch(e){
      window._fbTsPendentesProprios.delete(ts);
      console.warn('Aviso aos outros computadores não enviado:',e&&e.message);
      return false;
    }
  };

  function fbSalvar() {
    _fbChangeVersion++;
    _fbPublicarRecibo({requested:_fbChangeVersion,pending:true,error:null});
    try{ _fbPendente=true; localStorage.setItem('mm_fb_pendente','1'); }catch(e){}
    clearTimeout(_fbTimer);
    _fbTimer = setTimeout(_fbSalvarAgora, 800);
  }
  function fbSalvarImediato(){ clearTimeout(_fbTimer); _fbSalvarAgora(); }

  async function _funcEditGravarNaNuvem(locais){
    if(typeof _funcEditAplicar!=='function') return;
    const marcas=_funcEditExcluidosLocais();
    if(!Array.isArray(locais) && !Object.keys(marcas).length) return;
    const claims=await _rtdbClaimsAtuais();
    if(!_rtdbPodeAcessar('funcEdit','write',claims)) return;
    if(!Array.isArray(locais)){ try{ locais=JSON.parse(localStorage.getItem('mm_funcionarios_edit')||'[]'); }catch(e){ locais=[]; } }
    const base=_funcEditBase;
    const ref=window._fbDB.ref('erp/funcEdit');
    let resultado;
    if(typeof window.__erpRunTransaction==='function'){
      resultado=await window.__erpRunTransaction(ref, function(atual){ return _funcEditAplicar(atual, locais, base, marcas); });
      if(!resultado || !resultado.committed) throw new Error('O cadastro de funcionários não foi gravado. Tente de novo.');
    } else {
      await ref.set(_funcEditAplicar(null, locais, null, marcas));
    }
    try{
      const gravado=resultado && resultado.snapshot && typeof resultado.snapshot.val==='function' ? resultado.snapshot.val() : null;
      if(gravado) _funcEditBase=_funcEditMapa(gravado);
    }catch(e){}
    const tombstones={};
    Object.keys(marcas).forEach(function(k){ if(!/[.#$\/\[\]]/.test(k)) tombstones[k]=marcas[k]; });
    if(Object.keys(tombstones).length && _rtdbPodeAcessar('funcEditDel','write',claims)){
      await window._fbDB.ref('erp/funcEditDel').update(tombstones);
    }
    _funcEditLimparExcluidos(marcas);
    return true;
  }

  async function _fbSalvarAgora(){
    if(_fbSalvamentoEmAndamento){
      _fbSalvarOutraVez=true;
      return _fbSalvamentoEmAndamento;
    }
    const flight=_fbSalvarAgoraInterno();
    _fbSalvamentoEmAndamento=flight;
    try { return await flight; }
    finally{
      _fbSalvamentoEmAndamento=null;
      if(_fbSalvarOutraVez){
        _fbSalvarOutraVez=false;
        clearTimeout(_fbTimer);
        _fbTimer=setTimeout(_fbSalvarAgora,120);
      }
    }
  }

  async function _fbSalvarAgoraInterno() {
    if(!_fbTemUsuarioAuth()){
      try{ localStorage.setItem('mm_fb_pendente','1'); }catch(e){}
      return;
    }
    if(window.__ERP_PURCHASE_IN_PROGRESS__===true){
      window.__ERP_PURCHASE_DEFERRED_SAVE__=true;
      return;
    }
    const _versaoSalvar=_fbChangeVersion;
    if(window.__ERP_RESTORING__){console.warn('Salvamento suspenso durante restauração.');return;}

    if(_fbAtualizando){
      if(!_fbAtualizandoTimer) _fbAtualizandoTimer=setTimeout(()=>{ _fbAtualizando=false; _fbAtualizandoTimer=null; },8000);

      clearTimeout(_fbTimer);
      _fbTimer = setTimeout(_fbSalvarAgora, 300);
      return;
    }
    if(!_fbPronto) return;
    if(!_fbDadosCarregados){
      _fbSetStatus('saving','Aguardando leitura confirmada do Firebase');
      return;
    }
    if(!window._fbDB){ _fbSetStatus('offline'); return; }
    if(!_fbTemUsuarioAuth()){
      _fbSetStatus('saving','Restaurando sessão...');
      _fbRestaurarAuthEExecutar(_fbSalvarAgora,1500);
      return;
    }

    const _agoraPre=Date.now();
    const _pularChecagens = window._fbUltimaChecagemRemota && (_agoraPre - window._fbUltimaChecagemRemota) < 20000;
    if(!_pularChecagens) window._fbUltimaChecagemRemota=_agoraPre;

    if(!_pularChecagens) try{
      await Promise.all([
        _syncContasReceber.buscarTombstonesRemotosEAplicar(),
        _syncAfazeres.buscarTombstonesRemotosEAplicar(),
        _syncVendas.buscarTombstonesRemotosEAplicar(),
        _syncVales.buscarTombstonesRemotosEAplicar(),
        _syncLancBanco.buscarTombstonesRemotosEAplicar(),
        _syncViagem.buscarTombstonesRemotosEAplicar(),
        _syncCombustivel.buscarTombstonesRemotosEAplicar(),
        _syncTanque.buscarTombstonesRemotosEAplicar(),
        _syncFrota.buscarTombstonesRemotosEAplicar(),
        _syncManutencao.buscarTombstonesRemotosEAplicar(),
        _syncAlxItens.buscarTombstonesRemotosEAplicar(),
        _syncAlxMov.buscarTombstonesRemotosEAplicar(),
        _syncClientes.buscarTombstonesRemotosEAplicar(),
        _syncFornecedores.buscarTombstonesRemotosEAplicar(),
        _syncBancos.buscarTombstonesRemotosEAplicar(),
        _syncDespGrupo.buscarTombstonesRemotosEAplicar(),
        _syncAlxNotas.buscarTombstonesRemotosEAplicar(),
        _syncContratos.buscarTombstonesRemotosEAplicar(),
        _syncDocsEmpresas.buscarTombstonesRemotosEAplicar(),
        _syncEpi.buscarTombstonesRemotosEAplicar(),
        _syncReunioes.buscarTombstonesRemotosEAplicar(),
        _syncAgenda.buscarTombstonesRemotosEAplicar(),
        _syncAdvertencias.buscarTombstonesRemotosEAplicar(),
        _syncBagsMov.buscarTombstonesRemotosEAplicar(),
        _syncHistorico.buscarTombstonesRemotosEAplicar(),
        _syncPonto.buscarTombstonesRemotosEAplicar(),
        _syncPontoBatidas.buscarTombstonesRemotosEAplicar(),
        _syncFornDespesa.buscarTombstonesRemotosEAplicar()
      ]);
    }catch(e){}
    _fbSetStatus('saving');
    try {
      const dados = {

        metais: METAIS||[],

        custosCasa: CUSTO_CASA||{},
        veicPess: VEICPESS_DB||[],
        manutPess: MANUTPESS_DB||[],

        precosCli: PRECOS_CLI_DATA||{},

        users: JSON.parse(localStorage.getItem('mm_users')||'{}'),
        usersDeleted: _USERS_DEL||[],
        funcEdit: JSON.parse(localStorage.getItem('mm_funcionarios_edit')||'[]'),
        fornVeiculos: JSON.parse(localStorage.getItem('mm_forn_veiculos')||'{}'),

        viagemLimite: localStorage.getItem('mm_viagem_limite')||'',
        fiscal: (typeof FISCAL_DB !== 'undefined' ? FISCAL_DB : {}),
        fiscalApur: (typeof FISCAL_APUR !== 'undefined' ? FISCAL_APUR : {}),
        bags: { novos: BAGS_DB.novos||0, usados: BAGS_DB.usados||0 }, 
        ticketsDeleted: (typeof TICKETS_DELETED !== 'undefined' ? [...TICKETS_DELETED] : []),
        adtPorFornDeleted: [..._DEL_SETS.adtPorForn],
        chequesPorFornDeleted: [..._DEL_SETS.chequesPorForn],
        saldoDevedorDeleted: [..._DEL_SETS.saldoDevedor],
        fcSaldoIniDeleted: [..._DEL_SETS.fcSaldoIni],
        adtItensDeleted: [..._DEL_SETS.adtItens],
        chequeItensDeleted: [..._DEL_SETS.chequeItens],

        afazeresDeleted: [..._syncAfazeres.deletedSet],
        valesDeleted: [..._syncVales.deletedSet],
        viagemDeleted: [..._syncViagem.deletedSet],
        combustivelDeleted: [..._syncCombustivel.deletedSet],
        tanqueDeleted: [..._syncTanque.deletedSet],
        frotaDeleted: [..._syncFrota.deletedSet],
        manutencaoDeleted: [..._syncManutencao.deletedSet],
        almoxaDeleted: [..._syncAlxItens.deletedSet],
        almoxaMovDeleted: [..._syncAlxMov.deletedSet],
        despGrupoDeleted: [..._syncDespGrupo.deletedSet],
        coordNotasDeleted: [..._syncAlxNotas.deletedSet],
        contratosDeleted: [..._syncContratos.deletedSet],
        docsEmpresasDeleted: [..._syncDocsEmpresas.deletedSet],
        epiDeleted: [..._syncEpi.deletedSet],
        reunioesDeleted: [..._syncReunioes.deletedSet],
        agendaEntregasDeleted: [..._syncAgenda.deletedSet],
        advertenciasDeleted: [..._syncAdvertencias.deletedSet],
        bagsMovDeleted: [..._syncBagsMov.deletedSet],
        historicoDeleted: [..._syncHistorico.deletedSet],
        pontoDeleted: [..._syncPonto.deletedSet],
        pontoBatidasDeleted: [..._syncPontoBatidas.deletedSet],
        fornDespesaDeleted: [..._syncFornDespesa.deletedSet],
        _ts: (typeof window.__erpServerNow === 'function' ? window.__erpServerNow() : Date.now()),
        _user: (typeof cu !== 'undefined' && cu) ? cu.name : '?'
      };

      try{

        if(Array.isArray(dados.funcEdit) && dados.funcEdit.length===0){ delete dados.funcEdit; }
        else {
          const _funcEditAtual = JSON.stringify(dados.funcEdit);
          if(_funcEditAtual === _funcEditSnapJSON){ delete dados.funcEdit; }
        }

        if(dados.users && Object.keys(dados.users).length===0){ delete dados.users; }

        if(dados.custosCasa && Object.keys(dados.custosCasa).length===0){ delete dados.custosCasa; }
        if(Array.isArray(dados.veicPess) && dados.veicPess.length===0){ delete dados.veicPess; }
        if(Array.isArray(dados.manutPess) && dados.manutPess.length===0){ delete dados.manutPess; }
      }catch(e){}

      delete dados.users;
      delete dados.usersDeleted;
      let _funcEditParaEnviar=null;
      if('funcEdit' in dados){ _funcEditParaEnviar=dados.funcEdit; delete dados.funcEdit; }

      if(!window.__ERP_BANKS_CLOUD_READY__) delete dados.bancosDeleted;
      delete dados.fcSaldoIniDeleted;
      const _valoresDelArrAtual = _deletedArrPularSeIgual(dados);
      delete dados.precosForn;
      [['precosCli',PRECOS_CLI_DATA,null],
       ['custosCasa',CUSTO_CASA,null],
       ['fiscal',(typeof FISCAL_DB!=='undefined'?FISCAL_DB:null),null],
       ['fiscalApur',(typeof FISCAL_APUR!=='undefined'?FISCAL_APUR:null),null],
       ['fornVeiculos',dados.fornVeiculos,null]].forEach(function(par){
        const no=par[0],mapa=par[1],removidos=par[2];
        if(!(no in dados))return;
        delete dados[no];
        if(!mapa||typeof mapa!=='object'||Array.isArray(mapa))return;
        const valido={};
        Object.keys(mapa).forEach(function(k){ if(k && !/[.#$\/\[\]]/.test(k)) valido[k]=mapa[k]; });
        _patchIncremental(dados, no, valido, removidos);
      });

      const _ticketsParaSalvar = {};
      Object.keys(TICKETS_DB).forEach(function(k){
        if(window.__ERP_PURCHASE_PENDING_KEYS__?.has(String(k)))return;
        if(TICKETS_DB[k]?._purchaseOperationId)return;
        if(!Object.prototype.hasOwnProperty.call(_ticketsSnapJSON,k)
           && TICKETS_DB[k]?._consolidado===true)return;
        if(JSON.stringify(TICKETS_DB[k]) !== _ticketsSnapJSON[k]) _ticketsParaSalvar[k] = TICKETS_DB[k];
      });
      const _ticketsEnviadosJson={};
      Object.keys(_ticketsParaSalvar).forEach(function(k){ _ticketsEnviadosJson[k]=JSON.stringify(_ticketsParaSalvar[k]); });
      const _ticketsRemovidosNoLote=[...(typeof TICKETS_DELETED!=='undefined'?TICKETS_DELETED:[])];
      _patchIncremental(dados, 'tickets', _ticketsParaSalvar, TICKETS_DELETED);
      _patchIncremental(dados, 'historico', _syncHistorico.paraObjeto(), _syncHistorico.deletedSet);
      _patchIncremental(dados, 'ponto', _syncPonto.paraObjeto(), _syncPonto.deletedSet);
      _patchIncremental(dados, 'pontoBatidas', _syncPontoBatidas.paraObjeto(), _syncPontoBatidas.deletedSet);
      _patchIncremental(dados, 'folha', FOLHA_DB, null);
      _patchIncremental(dados, 'fornDespesa', _syncFornDespesa.paraObjeto(), _syncFornDespesa.deletedSet);
      _patchIncremental(dados, 'afazeres', _syncAfazeres.paraObjeto(), _syncAfazeres.deletedSet);
      delete dados.valesDeleted;
      _patchIncremental(dados, 'viagem', _syncViagem.paraObjeto(), _syncViagem.deletedSet);
      _patchIncremental(dados, 'combustivel', _syncCombustivel.paraObjeto(), _syncCombustivel.deletedSet);
      _patchIncremental(dados, 'tanque', _syncTanque.paraObjeto(), _syncTanque.deletedSet);
      _patchIncremental(dados, 'frota', _syncFrota.paraObjeto(), _syncFrota.deletedSet);
      _patchIncremental(dados, 'manutencao', _syncManutencao.paraObjeto(), _syncManutencao.deletedSet);
      _patchIncremental(dados, 'almoxa', _syncAlxItens.paraObjeto(), _syncAlxItens.deletedSet);
      _patchIncremental(dados, 'almoxaMov', _syncAlxMov.paraObjeto(), _syncAlxMov.deletedSet);
      _patchIncremental(dados, 'despGrupo', _syncDespGrupo.paraObjeto(), _syncDespGrupo.deletedSet);
      _patchIncremental(dados, 'coordNotas', _syncAlxNotas.paraObjeto(), _syncAlxNotas.deletedSet);
      _patchIncremental(dados, 'contratos', _syncContratos.paraObjeto(), _syncContratos.deletedSet);
      _patchIncremental(dados, 'docsEmpresas', _syncDocsEmpresas.paraObjeto(), _syncDocsEmpresas.deletedSet);
      _patchIncremental(dados, 'epi', _syncEpi.paraObjeto(), _syncEpi.deletedSet);
      _patchIncremental(dados, 'reunioes', _syncReunioes.paraObjeto(), _syncReunioes.deletedSet);
      _patchIncremental(dados, 'agendaEntregas', _syncAgenda.paraObjeto(), _syncAgenda.deletedSet);
      _patchIncremental(dados, 'advertencias', _syncAdvertencias.paraObjeto(), _syncAdvertencias.deletedSet);

      _patchIncremental(dados, 'bagsMov', _syncBagsMov.paraObjeto(), _syncBagsMov.deletedSet);
      _patchIncremental(dados, 'coordFuncObs', COORD_FUNC_OBS, null);

      const _adtAlteradosNoLote={};
      delete dados.chequesPorFornDeleted;
      delete dados.chequeItensDeleted;
      delete dados.saldoDevedorDeleted;
      try{ _limparMateriaisInvalidos(); }catch(e){}
      try{ _arredondarDinheiro2Casas(); }catch(e){}
      _patchIncremental(dados, 'estoque', ESTOQUE_DB, _DEL_SETS.estoque);

      window._fbTsAntesDoEnvio = window._fbUltimoTs;
      window._fbUltimoTs = dados._ts;
      if(!window._fbTsPendentesProprios) window._fbTsPendentesProprios = new Set();
      window._fbTsPendentesProprios.add(dados._ts);
      return _funcEditGravarNaNuvem(_funcEditParaEnviar)
        .then((gravouFunc)=>_enviarDadosEmLotes(dados, 150*1024, gravouFunc===true), (erroFunc)=>_enviarDadosEmLotes(dados, 150*1024).then(()=>{ throw erroFunc; }))
        .then(()=>{
          _fbSetStatus('ok'); _fbSaveRetries=0;
          const _semMudancaNova=_fbChangeVersion===_versaoSalvar;
          try{
            _fbPendente=!_semMudancaNova;
            localStorage.setItem('mm_fb_pendente',_semMudancaNova?'0':'1');
            if(_semMudancaNova)localStorage.setItem('mm_tanque_pendente','0');
          }catch(e){}
          _fbTicketConfirmarLote(_ticketsEnviadosJson,_ticketsRemovidosNoLote);
          _fbConfirmarAdiantamentosLote(_adtAlteradosNoLote);
          if(_semMudancaNova)_funcEditAtualizarSnapshot();
          _deletedArrConfirmarSnapshots(_valoresDelArrAtual);
          _fbPublicarRecibo({confirmed:Math.max(_fbSaveReceipt.confirmed,_versaoSalvar),pending:!_semMudancaNova,error:null});
          if(!_semMudancaNova){clearTimeout(_fbTimer);_fbTimer=setTimeout(_fbSalvarAgora,150);}
          else if(typeof _fbVerificarDepoisDeSalvar==='function') _fbVerificarDepoisDeSalvar();
        })
        .catch(e=>{
          console.warn('Firebase write error:',e);
          const _msgErro=(e&&e.message)?e.message:'Erro desconhecido (sem mensagem)';
          _fbPublicarRecibo({pending:true,error:_msgErro});
          _fbReportarFalhaSalvar(e);
          if(window._fbTsPendentesProprios) window._fbTsPendentesProprios.delete(dados._ts);

          try{
            const _ehPerm = (String((e&&e.code)||'')+' '+String(_msgErro)).toUpperCase().indexOf('PERMISSION')>=0;
            if(_ehPerm && _fbSaveRetries<3){
              _fbSaveRetries++;
              _fbSetStatus('error', _msgErro);
              let _un=''; try{ _un=sessionStorage.getItem('mm_sessao')||''; }catch(_e2){}
              if(_un){ _fbAuthLogin(_un, function(){ setTimeout(_fbSalvarAgora, 800); }, function(){ setTimeout(_fbSalvarAgora, 3000); }); return; }
            }
          }catch(_e){}
          _fbSaveRetries++;
          if(_fbSaveRetries<=3){
            _fbSetStatus('error', _msgErro);
            try{
              const agora=Date.now();
              if(_fbUltimoErroNotificado!==_msgErro||agora-_fbUltimoErroNotificadoEm>30000){
                _fbUltimoErroNotificado=_msgErro;
                _fbUltimoErroNotificadoEm=agora;
                showToast('⚠️ Erro ao salvar no Firebase: '+_msgErro,'error',9000);
              }
            }catch(_){}
            setTimeout(_fbSalvarAgora, 3000*_fbSaveRetries); 
          } else {
            _fbSetStatus('offline', _msgErro);
            _fbSaveRetries=0;
          }
        });
    } catch(e) {
      console.warn('fbSalvar error:',e);
      _fbPublicarRecibo({pending:true,error:String(e&&e.message||'Falha na preparação do salvamento')});
      _fbReportarFalhaSalvar(e);
      _fbSetStatus('error');
    }
  }

  function fbCarregar(callback) {
    if(!window._fbDB) { if(callback) callback(); return; }

    let _seguiu=false;
    const _seguir=()=>{ if(_seguiu) return; _seguiu=true; _fbCarregarComProtecoes(callback); };
    try{
      const _tGuard=setTimeout(_seguir, 4000);
      window._fbDB.ref('erp/_reset').once('value', function(snap){
        clearTimeout(_tGuard);
        try{ if(snap && snap.val()!=null && _verificarReset({_reset: snap.val()})) return; }catch(e){}
        _seguir();
      }, function(){ clearTimeout(_tGuard); _seguir(); });
    }catch(e){ _seguir(); }
  }
  let _fbPendenteAvisado=false;
  function _fbCarregarComProtecoes(callback) {
    if(!window._fbDB) { if(callback) callback(); return; }
    try{if(localStorage.getItem('mm_fb_pendente')!=='1')_fbPendenteAvisado=false;}catch(error){}

    try{
      if(localStorage.getItem('mm_fb_pendente')==='1'){
        if(!_fbPendenteAvisado){console.warn('fbCarregar: alterações locais pendentes — mesclando a nuvem antes de salvar.');_fbPendenteAvisado=true;}
        _fbPronto=true;
        let temLocal=false;
        try{
          temLocal = Object.keys(TICKETS_DB||{}).length>0 || (CONTAS_PAGAR||[]).length>0 ||
                     Object.keys(ADT_POR_FORN||{}).length>0 || (CLIENTES||[]).length>0 ||
                     (typeof TANQUE_DB!=='undefined' && (TANQUE_DB||[]).length>0);
        }catch(e){}
        if(!temLocal){ _fbDescartarPendenteAnterior(); _fbCarregarDaNuvem(callback); return; }
        clearTimeout(_fbTimer);
        _fbTimer=null;
        _fbCarregarDaNuvem(callback,true);
        return;
      }
    }catch(e){}
    _fbCarregarDaNuvem(callback);
  }

  const _ERP_NOS_PESADOS = { frotaDocs:1, funcDocs:1, empresaDocs:1 };
  const _ERP_NOS_SINCRONIZADOS = [
    '_ts',
    '_user',
    '_untomb',
    'config',
    'metais',
    'custosCasa',
    'veicPess',
    'manutPess',
    'tanque',
    'tanqueDeleted',
    'tanqueDeletedV2',
    'precosForn',
    'precosCli',
    'saldoDevedor',
    'users',
    'usersDeleted',
    'funcEdit',
    'funcEditDel',
    'fornVeiculos',
    'viagemLimite',
    'fiscal',
    'fiscalApur',
    'bags',
    'ticketsDeleted',
    'adtPorFornDeleted',
    'chequesPorFornDeleted',
    'saldoDevedorDeleted',
    'estoqueDeleted',
    'fcSaldoIniDeleted',
    'adtItensDeleted',
    'chequeItensDeleted',
    'contasReceberDeleted',
    'afazeresDeleted',
    'vendasDeleted',
    'valesDeleted',
    'lancBancoDeleted',
    'viagemDeleted',
    'combustivelDeleted',
    'frotaDeleted',
    'manutencaoDeleted',
    'almoxaDeleted',
    'almoxaMovDeleted',
    'clientesDeleted',
    'fornecedoresDeleted',
    'bancosDeleted',
    'despGrupoDeleted',
    'coordNotasDeleted',
    'contratosDeleted',
    'docsEmpresasDeleted',
    'epiDeleted',
    'reunioesDeleted',
    'agendaEntregasDeleted',
    'advertenciasDeleted',
    'bagsMovDeleted',
    'historicoDeleted',
    'pontoDeleted',
    'pontoBatidasDeleted',
    'fornDespesaDeleted',
    'tickets',
    'historico',
    'ponto',
    'pontoBatidas',
    'folha',
    'fornDespesa',
    'contasPagar',
    'contasPagarDeleted',
    'contasReceber',
    'afazeres',
    'vendas',
    'vales',
    'lancBanco',
    'viagem',
    'combustivel',
    'frota',
    'manutencao',
    'almoxa',
    'almoxaMov',
    'clientes',
    'fornecedores',
    'fornDeleted',
    'bancos',
    'despGrupo',
    'coordNotas',
    'contratos',
    'docsEmpresas',
    'epi',
    'reunioes',
    'agendaEntregas',
    'advertencias',
    'bagsMov',
    'coordFuncObs',
    'adiantamentos',
    'financeAdvanceDeleted',
    'cheques',
    'saldos',
    'estoque',
    'fcSaldoIni',
    'adtCli',
    'chequesCli',
    'fcLanc'
  ];
  const _fbNosOuvidos=new Map();
  let _fbUltimaChegadaDeDados=0;
  function _fbEsperarDadosAssentarem(cb){
    if(!_fbNosOuvidos.size){ cb(); return; }
    const inicio=Date.now();
    setTimeout(function espera(){
      if(Date.now()-_fbUltimaChegadaDeDados>=150 || Date.now()-inicio>1500){ cb(); return; }
      setTimeout(espera,60);
    },200);
  }
  function _fbGarantirOuvinte(no){
    if(_fbNosOuvidos.has(no)||!window._fbDB) return;
    try{
      const ref=window._fbDB.ref('erp/'+no);
      const fn=function(){ _fbUltimaChegadaDeDados=Date.now(); };
      _fbNosOuvidos.set(no,{ref:ref,fn:fn});
      ref.on('value',fn,function(){ _fbNosOuvidos.delete(no); });
    }catch(e){ _fbNosOuvidos.delete(no); }
  }
  function _fbSoltarOuvintes(){
    _fbNosOuvidos.forEach(function(item){ try{ item.ref.off('value',item.fn); }catch(e){} });
    _fbNosOuvidos.clear();
  }
  window.__erpSoltarOuvintesDeDados=_fbSoltarOuvintes;
  function _fbNoLido(d,no){
    if(!d) return false;
    if(Object.prototype.hasOwnProperty.call(d,no)) return true;
    return Array.isArray(d._lidos)&&d._lidos.indexOf(no)>=0;
  }
  function _fbEpiDoAlmoxarifado(d){
    try{
      if(!_fbNoLido(d,'epi') || !_fbNoLido(d,'almoxaMov')) return;
      if(typeof window._epiCompletarDoAlmoxarifado==='function') window._epiCompletarDoAlmoxarifado();
    }catch(e){ console.warn('EPI do almoxarifado:', e); }
  }
  let _fbFuncServidor={uid:'',pedido:null};
  function _fbFuncionariosDoServidor(){
    try{
      const aplicar=window._erpAplicarFuncionariosDoServidor;
      const user=firebase.auth&&firebase.auth().currentUser;
      if(typeof aplicar!=='function'||!user) return;
      if(_fbFuncServidor.uid!==user.uid) _fbFuncServidor={uid:user.uid,pedido:null};
      if(_fbFuncServidor.pedido){ _fbFuncServidor.pedido.then(function(){ aplicar(); }); return; }
      const atual=_fbFuncServidor;
      atual.pedido=(async function(){
        const claims=await _rtdbClaimsAtuais();
        if(_rtdbPodeAcessar('funcEdit','read',claims)) return;
        if(claims.canCoordination!==true && claims.canSafetyGear!==true && claims.canFleet!==true) return;
        const resposta=await fetch('/api/master-data/employees',{method:'GET',credentials:'same-origin',headers:{Authorization:'Bearer '+await user.getIdToken()}});
        if(!resposta.ok){ console.warn('Funcionários do servidor: HTTP '+resposta.status); return; }
        const corpo=await resposta.json();
        aplicar(Array.isArray(corpo&&corpo.employees)?corpo.employees:[]);
      })().catch(function(e){ atual.pedido=null; console.warn('Funcionários do servidor:', e); });
    }catch(e){ console.warn('Funcionários do servidor:', e); }
  }
  function _lerErpSemPesados(onOk, onErr){
    (async function(){
      try{
        var u=(firebase.auth && firebase.auth().currentUser)||null;
        if(!u) throw new Error('Sessão Firebase não autenticada.');
        var tokenResult=await u.getIdTokenResult();
        var claims=(tokenResult&&tokenResult.claims)||{};
        if(claims.erpAccess!==true) throw new Error('Sessão sem acesso ao ERP.');
        window.__ERP_RTD_CLAIMS__=claims;
        if(claims.canBanking!==true){
          try{if(typeof BANCOS_DB!=='undefined'&&Array.isArray(BANCOS_DB))BANCOS_DB.splice(0);}catch(e){}
          try{if(typeof LANC_BANCO_DB!=='undefined'&&Array.isArray(LANC_BANCO_DB))LANC_BANCO_DB.splice(0);}catch(e){}
          try{
            for(let i=localStorage.length-1;i>=0;i--){
              const key=localStorage.key(i);
              if(key&&/^mm_(bancos|lanc_banco)/.test(key))localStorage.removeItem(key);
            }
          }catch(e){}
        }
        var keys=_ERP_NOS_SINCRONIZADOS.filter(function(no){
          return _rtdbPodeAcessar(no,'read',claims);
        });
        keys.forEach(_fbGarantirOuvinte);
        var partes=await Promise.all(keys.map(async function(k){
          try{
            var snap=await window._fbDB.ref('erp/'+k).once('value');
            return [k,snap.val(),true];
          }catch(error){
            var code=String((error&&error.code)||'').toUpperCase();
            if(code.indexOf('PERMISSION')>=0) return [k,undefined,false];
            throw error;
          }
        }));
        var d={};
        var shallowKeys=[];
        var lidos=[];
        partes.forEach(function(p){
          if(!p[2]) return;
          lidos.push(p[0]);
          if(p[1]!==undefined && p[1]!==null){ d[p[0]]=p[1]; shallowKeys.push(p[0]); }
        });
        try{ Object.defineProperty(d,'_shallowKeys',{value:shallowKeys,enumerable:false,configurable:true}); }
        catch(e){ try{ d._shallowKeys=shallowKeys; }catch(_e){} }
        try{ Object.defineProperty(d,'_lidos',{value:lidos,enumerable:false,configurable:true}); }
        catch(e){ try{ d._lidos=lidos; }catch(_e){} }
        onOk(d);
      }catch(e){ if(onErr) onErr(e); else onOk(null); }
    })();
  }
  function _fbCarregarDaNuvem(callback,preservarLocalPendente) {
    if(!window._fbDB) { if(callback) callback(); return; }
    const loadingEl = document.getElementById('fb-loading');
    if(loadingEl) loadingEl.style.display='flex';
    
    let _fbCallbackChamado = false;
    const _fbTimeout = setTimeout(function(){
      if(_fbCallbackChamado) return;
      _fbCallbackChamado = true;
      console.warn('fbCarregar: timeout — usando dados locais');
      if(loadingEl) loadingEl.style.display='none';
      if(callback) callback(false);
    }, 8000);
    _lerErpSemPesados((d) => {
      const _chegouTarde = _fbCallbackChamado; 
      clearTimeout(_fbTimeout);
      _fbCallbackChamado = true;
      if(loadingEl) loadingEl.style.display='none';
      if(d && _verificarReset(d)) return;
      if(d) {
        const _fbConfiavel = Boolean(d._ts) && !preservarLocalPendente;
        _fbAtualizando = true;
        try {

          _normalizarDeletedV2EmD(d);
          _aplicarConfigNegocio(d);
          
          function _fbArr(arr){ return Array.isArray(arr) && (_fbConfiavel || arr.length > 0); }

          const _adtLocal   = JSON.parse(JSON.stringify(ADT_POR_FORN));
          const _cheqLocal  = JSON.parse(JSON.stringify(CHEQUES_POR_FORN));
          const _saldLocal  = JSON.parse(JSON.stringify(SALDO_DEVEDOR_FORN));

          function _safeMerge(local, remote, target){
            if(_fbConfiavel){
              Object.keys(target).forEach(k=>delete target[k]);
              if(remote) Object.assign(target, remote);
              return;
            }
            if(remote && Object.keys(remote).length>0){
              Object.assign(target, remote);
              Object.entries(local).forEach(([k,v])=>{ if(!remote[k] && v&&(Array.isArray(v)?v.length:true)) target[k]=v; });
            }
          }

          { const _tkLocal=JSON.parse(JSON.stringify(TICKETS_DB)); _safeMerge(_tkLocal, d.tickets||{}, TICKETS_DB); _fbPreservarComprasConfirmadas(d.tickets,_tkLocal); }

          if(d.ticketsDeleted && Array.isArray(d.ticketsDeleted) && typeof TICKETS_DELETED!=='undefined'){
            d.ticketsDeleted.forEach(function(tid){ TICKETS_DELETED.add(tid); });
            try{ localStorage.setItem('mm_tickets_deletados', JSON.stringify([...TICKETS_DELETED])); }catch(e){}
          }
          if(d._untomb){ _aplicarUntomb(d._untomb); }

          try{
            let _tkRemovidos=false;
            TICKETS_DELETED.forEach(function(tid){ if(TICKETS_DB[tid]!==undefined){ delete TICKETS_DB[tid]; _tkRemovidos=true; } });
          }catch(e){}
          if(typeof TICKETS_DELETED!=='undefined'){ TICKETS_DELETED.forEach(function(tid){ delete TICKETS_DB[tid]; }); }
          _fbTicketSnapshotConfirmado(d.tickets||{},_fbConfiavel);

          window.__ERP_ADVANCES_CLOUD_AUTHORITATIVE__=!!_fbConfiavel;
          _fbAdiantamentosRecebidos(d.adiantamentos);
          _mergeAdtCloudManda(_adtLocal, d.adiantamentos, ADT_POR_FORN, _fbConfiavel, (d._shallowKeys && d._shallowKeys.indexOf('adiantamentos')>=0));
          _filtrarAdiantamentosExcluidos(ADT_POR_FORN,d.financeAdvanceDeleted);
          _mergeObjDeArraysPorId(_cheqLocal, d.cheques||{},       CHEQUES_POR_FORN, 'id', _fbConfiavel||Boolean(d.cheques&&typeof d.cheques==='object'));
          if(!_saldosDaNuvem(d)) _safeMerge(_saldLocal, d.saldos||{},        SALDO_DEVEDOR_FORN);

          _syncHistorico.carregarDeRemoto(d.historico, _fbConfiavel);
          HISTORICO_DB.sort((a,b)=>(a&&a.ts||0)-(b&&b.ts||0));
          if(HISTORICO_DB.length>1000) HISTORICO_DB.splice(0,HISTORICO_DB.length-1000);
          _fcAplicarNuvem(d);
          _estoqueAplicarDaNuvem(d.estoque, _fbConfiavel, d._shallowKeys);

          _aplicarTombstonesRemotos('adtPorForn', ADT_POR_FORN, d.adtPorFornDeleted);
          _aplicarTombstonesRemotos('chequesPorForn', CHEQUES_POR_FORN, d.chequesPorFornDeleted);
          _aplicarTombstonesRemotos('saldoDevedor', SALDO_DEVEDOR_FORN, d.saldoDevedorDeleted);
          if(_fbNoLido(d,'estoqueDeleted')) _estoqueTombstonesDaNuvem(d.estoqueDeleted);
          _aplicarTombstonesRemotos('fcSaldoIni', FC_SALDO_INI, d.fcSaldoIniDeleted);

          _aplicarTombstonesItensPorForn('adtItens', ADT_POR_FORN, 'cod', d.adtItensDeleted);
          _aplicarTombstonesItensPorForn('chequeItens', CHEQUES_POR_FORN, 'id', d.chequeItensDeleted);
          _mergeMetaisRemoto(d.metais, d.estoqueDeleted);
          try{ _recuperarMateriaisComMovimento(true); }catch(e){}

          _cpCarregarDeRemoto(d.contasPagar, _fbConfiavel);
          _cpDeletedCarregarDeRemoto(d.contasPagarDeleted);

          _syncContasReceber.carregarDeRemoto(d.contasReceber, _fbConfiavel);
          _syncContasReceber.aplicarTombstonesRemotos(d.contasReceberDeleted);
          _syncAfazeres.carregarDeRemoto(d.afazeres, _fbConfiavel);
          _syncAfazeres.aplicarTombstonesRemotos(d.afazeresDeleted);
          _syncVendas.carregarDeRemoto(d.vendas, _fbConfiavel);
          _syncVendas.aplicarTombstonesRemotos(d.vendasDeleted);
          if(d.custosCasa){

            try{ Object.keys(d.custosCasa).forEach(function(m){
              if(!CUSTO_CASA[m] || (Array.isArray(d.custosCasa[m]) && d.custosCasa[m].length>=((CUSTO_CASA[m]||[]).length))) CUSTO_CASA[m]=d.custosCasa[m];
            }); }catch(e){ CUSTO_CASA=d.custosCasa; }
          }
          if(d.veicPess) VEICPESS_DB = Array.isArray(d.veicPess)?d.veicPess:Object.values(d.veicPess);
          if(d.manutPess) MANUTPESS_DB = Array.isArray(d.manutPess)?d.manutPess:Object.values(d.manutPess);
          _syncVales.carregarDeRemoto(d.vales, _fbConfiavel);
          _syncVales.aplicarTombstonesRemotos(d.valesDeleted);
          _syncPonto.carregarDeRemoto(d.ponto, _fbConfiavel);
          _syncPonto.aplicarTombstonesRemotos(d.pontoDeleted);
          _syncPontoBatidas.carregarDeRemoto(d.pontoBatidas, _fbConfiavel);
          _syncPontoBatidas.aplicarTombstonesRemotos(d.pontoBatidasDeleted);

          if(d.folha && typeof d.folha==='object' && !Array.isArray(d.folha)){ Object.assign(FOLHA_DB, d.folha); }
          _syncViagem.carregarDeRemoto(d.viagem, _fbConfiavel);
          _syncViagem.aplicarTombstonesRemotos(d.viagemDeleted);
          _syncCombustivel.carregarDeRemoto(d.combustivel, _fbConfiavel);
          _syncCombustivel.aplicarTombstonesRemotos(d.combustivelDeleted);
          _tanqueAplicarNuvem(d.tanque, !!d._ts, d.tanqueDeleted);
          if(d.precosForn) _fbPrecosFornDaNuvem(d.precosForn);
          if(d.precosCli) Object.assign(PRECOS_CLI_DATA, d.precosCli);
          _syncClientes.carregarDeRemoto(d.clientes, _fbConfiavel);
          _syncClientes.aplicarTombstonesRemotos(d.clientesDeleted);
          _syncFornecedores.carregarDeRemoto(d.fornecedores, _fbConfiavel);
          _syncFornecedores.aplicarTombstonesRemotos(d.fornecedoresDeleted);
          try{ if(typeof rodPopularPessoaSelect==='function') rodPopularPessoaSelect(); }catch(e){}
          if(Array.isArray(d.usersDeleted)){
            d.usersDeleted.forEach(function(k){ if(k && _USERS_DEL.indexOf(k)<0) _USERS_DEL.push(k); });
            try{ localStorage.setItem('mm_users_del', JSON.stringify(_USERS_DEL)); }catch(e){}
          }
          if(d.users){
            const _rawUsers=d.users||{};
            const _uu={};
            Object.entries(_rawUsers).forEach(function(entry){
              const storageKey=entry[0];
              const profile=entry[1];
              if(!profile||typeof profile!=='object') return;
              const logicalLogin=String(profile.login||storageKey||'');
              if(!logicalLogin) return;
              const clean=Object.assign({},profile);
              delete clean.login;
              _uu[logicalLogin]=clean;
            });
            _USERS_DEL.forEach(function(k){ if(_uu[k]) delete _uu[k]; });
            localStorage.setItem('mm_users', JSON.stringify(_uu));
          }
          try{ loadUsers(); }catch(e){}

          {
            var _mrgFE = _mesclarFuncEdit(d.funcEdit, d.funcEditDel);
            if(_mrgFE && _mrgFE.length && typeof FUNCIONARIOS!=='undefined'){
              FUNCIONARIOS.length=0; _mrgFE.forEach(f=>FUNCIONARIOS.push(f));
              try{ localStorage.setItem('mm_funcionarios_edit', JSON.stringify(_mrgFE)); }catch(e){ console.warn('funcEdit localStorage cheio'); }
              try{ document.dispatchEvent(new CustomEvent('erp:alert-source-changed',{detail:{source:'funcionarios'}})); }catch(e){}
              try{ if(typeof renderTbFuncionarios==='function')renderTbFuncionarios(); }catch(e){console.warn('Falha ao atualizar RH',e);}
              try{ _funcEditBase=_funcEditMapa(d.funcEdit); }catch(e){}
              if(_funcEditLista(d.funcEdit).length && _funcEditDifere(_mrgFE, d.funcEdit)){
                try{ _funcEditSnapJSON=null; }catch(e){}
                try{ if(typeof fbSalvar==='function') fbSalvar(); }catch(e){}
              } else {
                try{ _funcEditAtualizarSnapshot(); }catch(e){}
              }
            } else {
              try{ _funcEditAtualizarSnapshot(); }catch(e){}
            }
          }
          if(d.fornVeiculos) localStorage.setItem('mm_forn_veiculos', JSON.stringify(d.fornVeiculos));
          _fornDeletedCarregarDeRemoto(d.fornDeleted);
          _syncFornDespesa.carregarDeRemoto(d.fornDespesa, _fbConfiavel);
          _syncFornDespesa.aplicarTombstonesRemotos(d.fornDespesaDeleted);

          _syncFrota.carregarDeRemoto(d.frota, _fbConfiavel);
          _syncFrota.aplicarTombstonesRemotos(d.frotaDeleted);
          _syncManutencao.carregarDeRemoto(d.manutencao, _fbConfiavel);
          _syncManutencao.aplicarTombstonesRemotos(d.manutencaoDeleted);
          if(!d._shallowKeys || !d._shallowKeys.includes('bancos') || d.bancos!=null){
            _bancosPrepararTombstonesCloud();
            _syncBancos.carregarDeRemoto(_normalizarBancosRemotos(d.bancos), _fbConfiavel);
            _syncBancos.aplicarTombstonesRemotos(d.bancosDeleted);
            window.__ERP_BANKS_CLOUD_READY__=true;
          } else console.warn('Bancos: snapshot parcial, cadastro remoto não foi carregado.');
          _syncLancBanco.carregarDeRemoto(d.lancBanco, _fbConfiavel);
          _syncLancBanco.aplicarTombstonesRemotos(d.lancBancoDeleted);
          _syncDespGrupo.carregarDeRemoto(d.despGrupo, _fbConfiavel);
          _syncDespGrupo.aplicarTombstonesRemotos(d.despGrupoDeleted);
          if(d.viagemLimite){ localStorage.setItem('mm_viagem_limite', d.viagemLimite); }
          _syncAlxItens.carregarDeRemoto(d.almoxa, _fbConfiavel);
          _syncAlxItens.aplicarTombstonesRemotos(d.almoxaDeleted);
          _syncAlxMov.carregarDeRemoto(d.almoxaMov, _fbConfiavel);
          _syncAlxMov.aplicarTombstonesRemotos(d.almoxaMovDeleted);
          _syncAlxNotas.carregarDeRemoto(d.coordNotas, _fbConfiavel);
          _syncAlxNotas.aplicarTombstonesRemotos(d.coordNotasDeleted);
          _syncContratos.carregarDeRemoto(d.contratos, _fbConfiavel);
          _syncContratos.aplicarTombstonesRemotos(d.contratosDeleted);
          _syncDocsEmpresas.carregarDeRemoto(d.docsEmpresas, _fbConfiavel);
          _syncDocsEmpresas.aplicarTombstonesRemotos(d.docsEmpresasDeleted);
          localStorage.setItem('mm_docs_empresas',JSON.stringify(DOCS_EMPRESAS));
          try{ document.dispatchEvent(new CustomEvent('erp:alert-source-changed',{detail:{source:'documentos_empresas'}})); }catch(e){}
          if(d.fiscal && typeof d.fiscal==='object' && typeof FISCAL_DB!=='undefined'){ Object.keys(FISCAL_DB).forEach(k=>delete FISCAL_DB[k]); Object.assign(FISCAL_DB, d.fiscal); localStorage.setItem('mm_fiscal',JSON.stringify(FISCAL_DB)); }
          if(d.fiscalApur && typeof d.fiscalApur==='object' && typeof FISCAL_APUR!=='undefined'){ Object.keys(FISCAL_APUR).forEach(k=>delete FISCAL_APUR[k]); Object.assign(FISCAL_APUR, d.fiscalApur); try{localStorage.setItem('mm_fiscal_apur',JSON.stringify(FISCAL_APUR));}catch(_){} }
          _syncEpi.carregarDeRemoto(d.epi, _fbConfiavel);
          _syncEpi.aplicarTombstonesRemotos(d.epiDeleted);
          localStorage.setItem('mm_epi',JSON.stringify(EPI_DB));
          _syncReunioes.carregarDeRemoto(d.reunioes, _fbConfiavel);
          _syncReunioes.aplicarTombstonesRemotos(d.reunioesDeleted);
          _syncAgenda.carregarDeRemoto(d.agendaEntregas, _fbConfiavel);
          _syncAgenda.aplicarTombstonesRemotos(d.agendaEntregasDeleted);
          try{ localStorage.setItem('mm_agenda', JSON.stringify(AGENDA_DB)); }catch(_e){}
          localStorage.setItem('mm_reunioes',JSON.stringify(REUNIOES_DB));
          _syncAdvertencias.carregarDeRemoto(d.advertencias, _fbConfiavel);
          _syncAdvertencias.aplicarTombstonesRemotos(d.advertenciasDeleted);
          localStorage.setItem('mm_advertencias',JSON.stringify(ADVERTENCIAS_DB));

          _syncBagsMov.carregarDeRemoto(('bagsMov' in d) ? d.bagsMov : (d.bags && d.bags.mov), _fbConfiavel);
          _syncBagsMov.aplicarTombstonesRemotos(d.bagsMovDeleted);
          _bagsRecalcularTotais();
          localStorage.setItem('mm_bags',JSON.stringify(BAGS_DB));

          if(d.coordFuncObs && typeof d.coordFuncObs==='object'){ Object.assign(COORD_FUNC_OBS, d.coordFuncObs); localStorage.setItem('mm_coord_fobs',JSON.stringify(COORD_FUNC_OBS)); }
        } catch(err){
          console.warn('fbCarregar parse error:',err);
        }
        _fbAtualizando = false;
        _fbEpiDoAlmoxarifado(d);
        _fbFuncionariosDoServidor();
        _fcRedesenharSeAberta();
        _fbDadosCarregados = Boolean(d._ts);
        window.__FB_DATA_READY__ = _fbDadosCarregados;
        _fbReabrirApagadosQueVoltaram(d);
        if(_fbConfiavel && _fbDadosCarregados) _fbRegistrarBaseConfirmada(d);
        _fbSetStatus(_fbDadosCarregados?'ok':'error');

        try{ if(typeof _supCarregarEExecutarPatches==='function') setTimeout(_supCarregarEExecutarPatches, 500); }catch(_){}

        try{
          localStorage.setItem('mm_adt',         JSON.stringify(ADT_POR_FORN));
          localStorage.setItem('mm_adt_cli',      JSON.stringify(ADT_CLI||{}));
          localStorage.setItem('mm_cheques',      JSON.stringify(CHEQUES_POR_FORN));
          localStorage.setItem('mm_cheques_cli',  JSON.stringify(CHEQUES_CLI||{}));
          localStorage.setItem('mm_fc_lanc',      JSON.stringify(FC_LANC||{}));
          localStorage.setItem('mm_fc_saldoini',  JSON.stringify(FC_SALDO_INI||{}));
          localStorage.setItem('mm_cp',           JSON.stringify(CONTAS_PAGAR));
          localStorage.setItem('mm_precos_forn',  JSON.stringify(PRECOS_FORN_DATA));
          localStorage.setItem('mm_precos_cli',   JSON.stringify(PRECOS_CLI_DATA));
          localStorage.setItem('mm_saldo_devedor',JSON.stringify(SALDO_DEVEDOR_FORN));
          localStorage.setItem('mm_bancos',       JSON.stringify(typeof BANCOS_DB!=='undefined'?BANCOS_DB:[]));
          localStorage.setItem('mm_lanc_banco',   JSON.stringify(typeof LANC_BANCO_DB!=='undefined'?LANC_BANCO_DB:[]));
          if(typeof ESTOQUE_DB!=='undefined') localStorage.setItem('mm_estoque', JSON.stringify(ESTOQUE_DB));
          if(typeof VIAGEM_DB!=='undefined')  localStorage.setItem('mm_viagem',  JSON.stringify(VIAGEM_DB));
          if(typeof COMBUSTIVEL_DB!=='undefined') localStorage.setItem('mm_comb_ru', JSON.stringify(COMBUSTIVEL_DB));
          if(typeof PONTO_DB!=='undefined')   localStorage.setItem('mm_ponto',   JSON.stringify(PONTO_DB));
          if(typeof FOLHA_DB!=='undefined')   localStorage.setItem('mm_folha_db',JSON.stringify(FOLHA_DB));
          if(typeof VALES_DB!=='undefined')   localStorage.setItem('mm_vales',   JSON.stringify(VALES_DB));
          if(typeof EPI_DB!=='undefined')     localStorage.setItem('mm_epi',     JSON.stringify(EPI_DB));
          if(typeof REUNIOES_DB!=='undefined') localStorage.setItem('mm_reunioes',JSON.stringify(REUNIOES_DB));
          if(typeof ADVERTENCIAS_DB!=='undefined') localStorage.setItem('mm_advertencias',JSON.stringify(ADVERTENCIAS_DB));
          if(typeof BAGS_DB!=='undefined')        localStorage.setItem('mm_bags',       JSON.stringify(BAGS_DB));
          if(typeof COORD_FUNC_OBS!=='undefined') localStorage.setItem('mm_coord_fobs', JSON.stringify(COORD_FUNC_OBS));
        }catch(lsErr){ console.warn('fbCarregar localStorage sync error:', lsErr); }
        
      } else {

        console.log('Firebase vazio ou sem dados — saves automáticos mantidos bloqueados até ação do usuário.');
        _fbPronto = true;
        
        _fbDadosCarregados = false;
        window.__FB_DATA_READY__ = false;
        _fbSetStatus('error');
      }
      _fbPronto = true;
      if(preservarLocalPendente){
        let pendente=false;
        try{ pendente=localStorage.getItem('mm_fb_pendente')==='1'; }catch(e){}
        if(pendente) setTimeout(function(){ try{ _fbSalvarAgora(); }catch(e){} },0);
      }
      if(!_chegouTarde){ if(callback) callback(true); }
      else {

        [ 'renderTbFuncionarios','renderVendas','renderContasReceber','renderContasPagar',
          'renderTabelaFornecedores','renderEstoque','renderAdiantamentos','renderFrota',
          'agendaRender','renderDashboard','renderCombustivel','renderBancos','renderEpi','renderRodBalanca'
        ].forEach(function(fn){ try{ if(typeof window[fn]==='function') window[fn](); }catch(e){} });
      }
    }, err => {
      if(loadingEl) loadingEl.style.display='none';
      console.warn('Firebase load error:', err);
      try{ if(String((err&&err.code)||err||'').toUpperCase().indexOf('PERMISSION')>=0) _fbAvisoAuthFalhou((err&&err.code)||'permission-denied'); }catch(e){}
      
      _fbPronto = true;
      if(callback) callback(false); 
    });
  }

  const _FB_RENDER_ABA={
    dashboard:'renderDashboard',
    contas_pagar:'renderContasPagar',
    contas_receber:'renderContasReceber',
    contas_banco:'renderBancos',
    estoque:'renderEstoque',
    adiantamentos:'renderAdiantamentos',
    funcionarios:'renderTbFuncionarios',
    caminhoes:'renderFrota',
    vendas:'renderVendas',
    fornecedores:'renderTabelaFornecedores',
    agenda_entregas:'agendaRender',
    afazeres:'renderAfazeres',
    cheques:'renderCheques',
    cheques_compensar:'renderChequesCompensar',
    clientes:'renderClientes',
    vales:'renderVales',
    epi:'renderEpi',
    ponto:'renderPontoTab',
    lista_compras:'renderListaCompras',
    viagem_motorista:'renderViagens',
    combustivel_rudnick:['renderCombustivel','renderTanque'],
    custo_casa:'renderCustoCasa',
    fluxo_caixa:'renderFluxo',
    folha_pagamento:'renderFolha',
    documentos_empresas:'renderDocsEmpresas',
    precos_fornecedores:'renderPrecosFornTab',
    precos_clientes:'renderPrecosCliTab',
    contratos:'renderContratos',
    despesas_grupo:'despAtualizar',
    fin_clientes:function(){
      const sub=typeof _fcAba!=='undefined'&&_fcAba?_fcAba:'extrato';
      _fbChamarDesenho('renderFichaCliente');
      if(sub==='resumo') _fbChamarDesenho('fcRenderResumo');
      if(sub==='antigo'){ _fbChamarDesenho('renderAdtCli'); _fbChamarDesenho('renderChequesCli'); }
    },
    almoxarifado:function(){
      const sub=typeof _alxSubTabAtiva!=='undefined'&&_alxSubTabAtiva?_alxSubTabAtiva:'itens';
      _fbChamarDesenho('alxRenderItens');
      if(sub==='faltas') _fbChamarDesenho('alxRenderFaltas');
      if(sub==='obs') _fbChamarDesenho('alxRenderObs');
      if(sub==='func') _fbChamarDesenho('alxRenderPorFunc');
    },
    coordenacao:function(){
      const sub=typeof _coordTabAtiva!=='undefined'&&_coordTabAtiva?_coordTabAtiva:'reunioes';
      if(sub==='reunioes') _fbChamarDesenho('reuRender');
      else if(sub==='advertencias') _fbChamarDesenho('advRender');
      else if(sub==='funcpanel') _fbChamarDesenho('coordFuncRender');
      else if(sub==='bags'){
        const campos=['bags-dev-forn','bags-dev-qtd'].map(function(id){ const el=document.getElementById(id); return [id,el?el.value:'']; });
        _fbChamarDesenho('bagsRender');
        campos.forEach(function(par){ const el=document.getElementById(par[0]); if(el&&par[1]) el.value=par[1]; });
      }
    }
  };
  function _fbChamarDesenho(nome){ if(typeof window[nome]==='function') window[nome](); }
  window.__erpRenderAbaSincronizada=_FB_RENDER_ABA;

  function _fbAtualizarAbaAtivaSilenciosamente(){
    try{
      const painel=document.querySelector('.tab-panel.active');
      const tab=painel&&typeof painel.id==='string'&&painel.id.startsWith('tab-')
        ? painel.id.slice(4) : '';
      if(!tab) return false;
      if(typeof window.erpCanAccessTab==='function' && !window.erpCanAccessTab(tab)) return false;
      const renders=_FB_RENDER_ABA;
      const fn=renders[tab];
      if(typeof fn==='function') fn();
      else [].concat(fn||[]).forEach(_fbChamarDesenho);
      if(typeof document.dispatchEvent==='function' && typeof CustomEvent==='function'){
        document.dispatchEvent(new CustomEvent('erp:remote-data-merged',{detail:{tab:tab}}));
      }
      return true;
    }catch(error){
      console.warn('[ERP] Nao foi possivel renderizar os dados sincronizados:',error);
      return false;
    }
  }

  let _fbListenerAtivo = false;
  function fbIniciarListener() {
    if(_fbListenerAtivo) return;
    if(!window._fbDB) return;
    if(!_fbTemUsuarioAuth()){
      _fbRestaurarAuthEExecutar(fbIniciarListener,1500);
      return;
    }
    if(!window.__ERP_RTD_CLAIMS__){
      _rtdbClaimsAtuais().then(function(claims){
        window.__ERP_RTD_CLAIMS__=claims;
        fbIniciarListener();
      }).catch(function(error){console.warn('RTDB: permissão dos listeners indisponível',error);});
      return;
    }
    _fbListenerAtivo = true;

    let lastCompaniesRefresh=0;
    let companyRefreshInProgress=false;
    function applyCompanySnapshot(snap){
      const cfg=snap?.val?.();
      if(cfg?.schemaVersion!==3||typeof window.__erpApplyCompanyDirectory!=='function')return;
      window.__erpApplyCompanyDirectory({employeeCompanies:cfg.companies,inactiveCompanies:cfg.inactiveCompanies,deletedCompanies:cfg.deletedCompanies,companyDirectoryRevision:cfg.revision});
    }
    function refreshCompaniesOnReturn(){
      if(!window._fbDB||!_fbTemUsuarioAuth()||companyRefreshInProgress||Date.now()-lastCompaniesRefresh<15000)return;
      lastCompaniesRefresh=Date.now();
      companyRefreshInProgress=true;
      window._fbDB.ref('erp/companyDirectory').once('value').then(applyCompanySnapshot).catch(error=>{
        console.warn('Cadastro central de empresas indisponível para esta sessão',error?.code||'falha de leitura');
      }).finally(()=>{companyRefreshInProgress=false;});
    }
    window._fbDB.ref('erp/companyDirectory').on('value',applyCompanySnapshot,error=>{
      console.warn('Cadastro de empresas: leitura em tempo real indisponível',error?.code||'erro');
    });
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refreshCompaniesOnReturn();});
    window.addEventListener('focus',refreshCompaniesOnReturn);

    window._fbDB.ref('.info/connected').on('value', snap => {
      _fbOnline = !!snap.val();
      _fbSetStatus(_fbOnline ? (_fbDadosCarregados ? 'ok' : 'saving') : 'offline',_fbOnline&&!_fbDadosCarregados?'Carregando dados autenticados...':'');
      if(_fbOnline && _fbDadosCarregados){
        let pendente=false;
        try{ pendente=_fbPendente||localStorage.getItem('mm_fb_pendente')==='1'; }catch(e){}
        if(pendente){
          clearTimeout(_fbTimer);
          _fbTimer=null;
          setTimeout(function(){ try{ fbCarregar(function(){}); }catch(e){} },250);
        }
      }
    });

    let _fbDeferredSyncTimer=null;
    _fbVerificarDepoisDeSalvar=function(){ _fbAgendarSyncCompletoDeferido(); };
    const _FB_MENUS_ABERTOS='.erp-bank-more-popover, details.erp-actions-dropdown[open], details.erp-rec-more-actions[open]';
    function _fbAgendarSyncCompletoDeferido(){
      window.__ERP_DEFERRED_FULL_SYNC__=true;
      clearTimeout(_fbDeferredSyncTimer);
      _fbDeferredSyncTimer=setTimeout(function tentar(){
        try{
          const painel=document.querySelector('.tab-panel.active');
          const tab=painel&&painel.id?painel.id.replace('tab-',''):'';
          const campo=document.activeElement;
          const digitando=campo&&['INPUT','TEXTAREA','SELECT'].includes(campo.tagName)&&campo.offsetParent!==null;
          const modal=document.querySelector('.modal-ov.open')||document.querySelector(_FB_MENUS_ABERTOS);
          if(tab==='chat'||digitando||modal){
            _fbDeferredSyncTimer=setTimeout(tentar,1200);
            return;
          }
          let pendenteAgora=false;
          try{ pendenteAgora=_fbPendente||!!_fbSalvamentoEmAndamento||localStorage.getItem('mm_fb_pendente')==='1'; }catch(e){ pendenteAgora=_fbPendente; }
          if(pendenteAgora){
            if(_fbTimer){ clearTimeout(_fbTimer); _fbTimer=null; }
            Promise.resolve().then(function(){ return _fbSalvarAgora(); }).catch(function(){}).then(function(){
              window.__ERP_DEFERRED_FULL_SYNC__=false;
              if(typeof fbCarregar==='function') fbCarregar(function(){ _fbAtualizarAbaAtivaSilenciosamente(); });
            });
            return;
          }
          window.__ERP_DEFERRED_FULL_SYNC__=false;
          if(typeof fbCarregar==='function'){
            fbCarregar(function(){
              _fbAtualizarAbaAtivaSilenciosamente();
            });
          }
        }catch(e){}
      },1200);
    }

    const _fbTsRef=window._fbDB.ref('erp/_ts');
    const _fbTsOnValue = snap => {
      if(_fbAtualizando) return;
      if(window.__ERP_LOGOUT_IN_PROGRESS__ || !_fbTemUsuarioAuth()) return;
      const ts = snap.val();
      if(!ts) return;

      if(window._fbTsPendentesProprios && window._fbTsPendentesProprios.has(ts)){
        window._fbTsPendentesProprios.delete(ts);
        window._fbUltimoTs = ts;
        return;
      }
      if(!window._fbUltimoTs) { window._fbUltimoTs = ts; return; }
      if(ts === window._fbUltimoTs) return;
      if(window._fbTsAntesDoEnvio != null && ts === window._fbTsAntesDoEnvio){ window._fbUltimoTs = ts; return; }
      window._fbUltimoTs = ts;

      try{
        const painelAtual=document.querySelector('.tab-panel.active');
        const tabAtual=painelAtual&&painelAtual.id?painelAtual.id.replace('tab-',''):'';
        const campoAtual=document.activeElement;
        const digitandoAtual=campoAtual&&['INPUT','TEXTAREA','SELECT'].includes(campoAtual.tagName)&&campoAtual.offsetParent!==null;
        const modalAtual=document.querySelector('.modal-ov.open')||document.querySelector(_FB_MENUS_ABERTOS);
        if(tabAtual==='chat'||digitandoAtual||modalAtual){
          _fbAgendarSyncCompletoDeferido();
          return;
        }
      }catch(e){}

      let _temPendenteLocal=false;
      try{ _temPendenteLocal=!!_fbTimer||_fbPendente||localStorage.getItem('mm_fb_pendente')==='1'; }catch(e){ _temPendenteLocal=!!_fbTimer||_fbPendente; }
      if(_fbTimer){ clearTimeout(_fbTimer); _fbTimer=null; }
      if(_temPendenteLocal){
        Promise.resolve().then(function(){ return _fbSalvarAgora(); }).catch(function(){}).then(function(){ _fbAgendarSyncCompletoDeferido(); });
        return;
      }
      const _versaoAntesDaLeitura=_fbChangeVersion;
      _fbEsperarDadosAssentarem(function(){ _lerErpSemPesados(function(d){
        if(!d) return;
        if(_verificarReset(d)) return;
        if(_fbChangeVersion!==_versaoAntesDaLeitura || _fbPendente){ _fbAgendarSyncCompletoDeferido(); return; }
        _fbAtualizando = true;
        try {

          _normalizarDeletedV2EmD(d);
          _aplicarConfigNegocio(d);
          
          const _fbConf2 = !!d._ts && !_temPendenteLocal;
          const _mergeObj=(local,remote,target)=>{
            Object.keys(target).forEach(k=>delete target[k]);
            if(remote) Object.assign(target,remote);
            if(!_fbConf2){
              Object.entries(local).forEach(([k,v])=>{if(!(remote&&remote[k])&&v&&(Array.isArray(v)?v.length:true))target[k]=v;});
            }
          };

          { const _tkLocal=JSON.parse(JSON.stringify(TICKETS_DB)); _mergeObj(_tkLocal, d.tickets||{}, TICKETS_DB); _fbPreservarComprasConfirmadas(d.tickets,_tkLocal); }

          if(d.ticketsDeleted && Array.isArray(d.ticketsDeleted) && typeof TICKETS_DELETED!=='undefined'){
            d.ticketsDeleted.forEach(function(tid){ TICKETS_DELETED.add(tid); });
            try{ localStorage.setItem('mm_tickets_deletados', JSON.stringify([...TICKETS_DELETED])); }catch(e){}
          }
          if(d._untomb){ _aplicarUntomb(d._untomb); }

          try{
            let _tkRemovidos=false;
            TICKETS_DELETED.forEach(function(tid){ if(TICKETS_DB[tid]!==undefined){ delete TICKETS_DB[tid]; _tkRemovidos=true; } });
          }catch(e){}
          if(typeof TICKETS_DELETED!=='undefined'){ TICKETS_DELETED.forEach(function(tid){ delete TICKETS_DB[tid]; }); }
          _fbTicketSnapshotConfirmado(d.tickets||{},_fbConf2);
          _syncHistorico.carregarDeRemoto(d.historico, _fbConf2);
          HISTORICO_DB.sort((a,b)=>(a&&a.ts||0)-(b&&b.ts||0));
          if(HISTORICO_DB.length>1000) HISTORICO_DB.splice(0,HISTORICO_DB.length-1000);

          _fbAdiantamentosRecebidos(d.adiantamentos);
          { const loc=JSON.parse(JSON.stringify(ADT_POR_FORN));
            window.__ERP_ADVANCES_CLOUD_AUTHORITATIVE__=!!_fbConf2;
            _mergeAdtCloudManda(loc, d.adiantamentos, ADT_POR_FORN, _fbConf2, (d._shallowKeys && d._shallowKeys.indexOf('adiantamentos')>=0));
            _filtrarAdiantamentosExcluidos(ADT_POR_FORN,d.financeAdvanceDeleted); }
          { const loc=JSON.parse(JSON.stringify(CHEQUES_POR_FORN)); _mergeObjDeArraysPorId(loc, d.cheques||{}, CHEQUES_POR_FORN, 'id', _fbConf2||Boolean(d.cheques&&typeof d.cheques==='object')); }
          if(!_saldosDaNuvem(d)){ const loc=JSON.parse(JSON.stringify(SALDO_DEVEDOR_FORN)); _mergeObj(loc, d.saldos||{}, SALDO_DEVEDOR_FORN); }
          _fcAplicarNuvem(d);
          _cpCarregarDeRemoto(d.contasPagar, _fbConf2);
          _cpDeletedCarregarDeRemoto(d.contasPagarDeleted);
          _syncVendas.carregarDeRemoto(d.vendas, _fbConf2);
          _syncVendas.aplicarTombstonesRemotos(d.vendasDeleted);
          _syncContasReceber.carregarDeRemoto(d.contasReceber, _fbConf2);
          _syncContasReceber.aplicarTombstonesRemotos(d.contasReceberDeleted);
          _syncAfazeres.carregarDeRemoto(d.afazeres, _fbConf2);
          _syncAfazeres.aplicarTombstonesRemotos(d.afazeresDeleted);
          _syncVales.carregarDeRemoto(d.vales, _fbConf2);
          _syncVales.aplicarTombstonesRemotos(d.valesDeleted);
          _estoqueAplicarDaNuvem(d.estoque, _fbConf2, d._shallowKeys);
          
          _aplicarTombstonesRemotos('adtPorForn', ADT_POR_FORN, d.adtPorFornDeleted);
          _aplicarTombstonesRemotos('chequesPorForn', CHEQUES_POR_FORN, d.chequesPorFornDeleted);
          _aplicarTombstonesRemotos('saldoDevedor', SALDO_DEVEDOR_FORN, d.saldoDevedorDeleted);
          if(_fbNoLido(d,'estoqueDeleted')) _estoqueTombstonesDaNuvem(d.estoqueDeleted);
          _aplicarTombstonesRemotos('fcSaldoIni', FC_SALDO_INI, d.fcSaldoIniDeleted);
          _aplicarTombstonesItensPorForn('adtItens', ADT_POR_FORN, 'cod', d.adtItensDeleted);
          _aplicarTombstonesItensPorForn('chequeItens', CHEQUES_POR_FORN, 'id', d.chequeItensDeleted);
          if(!d._shallowKeys || !d._shallowKeys.includes('bancos') || d.bancos!=null){
            _bancosPrepararTombstonesCloud();
            _syncBancos.carregarDeRemoto(_normalizarBancosRemotos(d.bancos), _fbConf2);
            _syncBancos.aplicarTombstonesRemotos(d.bancosDeleted);
            window.__ERP_BANKS_CLOUD_READY__=true;
            try{const aba=document.getElementById('tab-contas_banco');if(aba&&aba.classList.contains('active')&&typeof renderBancos==='function')renderBancos();}catch(e){}
          } else console.warn('Bancos: atualização parcial, não substituir cache por dados incompletos.');
          _syncLancBanco.carregarDeRemoto(d.lancBanco, _fbConf2);
          _syncLancBanco.aplicarTombstonesRemotos(d.lancBancoDeleted);
          _syncDespGrupo.carregarDeRemoto(d.despGrupo, _fbConf2);
          _syncDespGrupo.aplicarTombstonesRemotos(d.despGrupoDeleted);
          _syncAlxNotas.carregarDeRemoto(d.coordNotas, _fbConf2);
          _syncAlxNotas.aplicarTombstonesRemotos(d.coordNotasDeleted);
          _syncEpi.carregarDeRemoto(d.epi, _fbConf2);
          _syncEpi.aplicarTombstonesRemotos(d.epiDeleted);
          _syncReunioes.carregarDeRemoto(d.reunioes, _fbConf2);
          _syncReunioes.aplicarTombstonesRemotos(d.reunioesDeleted);
          _syncAgenda.carregarDeRemoto(d.agendaEntregas, _fbConf2);
          _syncAgenda.aplicarTombstonesRemotos(d.agendaEntregasDeleted);
          try{ localStorage.setItem('mm_agenda', JSON.stringify(AGENDA_DB)); }catch(_e){}
          _syncAdvertencias.carregarDeRemoto(d.advertencias, _fbConf2);
          _syncAdvertencias.aplicarTombstonesRemotos(d.advertenciasDeleted);
          _syncBagsMov.carregarDeRemoto(('bagsMov' in d) ? d.bagsMov : (d.bags && d.bags.mov), _fbConf2);
          _syncBagsMov.aplicarTombstonesRemotos(d.bagsMovDeleted);
          _bagsRecalcularTotais();
          if(d.coordFuncObs && typeof d.coordFuncObs==='object'){ Object.assign(COORD_FUNC_OBS, d.coordFuncObs); }
          _syncPonto.carregarDeRemoto(d.ponto, _fbConf2);
          _syncPonto.aplicarTombstonesRemotos(d.pontoDeleted);
          _syncPontoBatidas.carregarDeRemoto(d.pontoBatidas, _fbConf2);
          _syncPontoBatidas.aplicarTombstonesRemotos(d.pontoBatidasDeleted);
          if(d.folha && typeof d.folha==='object' && !Array.isArray(d.folha)){ Object.assign(FOLHA_DB, d.folha); }
          _syncFornDespesa.carregarDeRemoto(d.fornDespesa, _fbConf2);
          _syncFornDespesa.aplicarTombstonesRemotos(d.fornDespesaDeleted);
          _syncViagem.carregarDeRemoto(d.viagem, _fbConf2);
          _syncViagem.aplicarTombstonesRemotos(d.viagemDeleted);
          _syncCombustivel.carregarDeRemoto(d.combustivel, _fbConf2);
          _syncCombustivel.aplicarTombstonesRemotos(d.combustivelDeleted);
          _tanqueAplicarNuvem(d.tanque, !!d._ts, d.tanqueDeleted);

          {
            var _mrgFE2 = _mesclarFuncEdit(d.funcEdit, d.funcEditDel);
            if(_mrgFE2 && _mrgFE2.length && typeof FUNCIONARIOS!=='undefined'){
              var _funcAntes2=JSON.stringify(FUNCIONARIOS);
              FUNCIONARIOS.length=0; _mrgFE2.forEach(f=>FUNCIONARIOS.push(f));
              try{ localStorage.setItem('mm_funcionarios_edit', JSON.stringify(_mrgFE2)); }catch(e){}
              if(JSON.stringify(FUNCIONARIOS)!==_funcAntes2){
                try{ document.dispatchEvent(new CustomEvent('erp:alert-source-changed',{detail:{source:'funcionarios'}})); }catch(e){}
                try{ if(typeof renderTbFuncionarios==='function')renderTbFuncionarios(); }catch(e){console.warn('Falha ao atualizar RH',e);}
              }
              try{ _funcEditBase=_funcEditMapa(d.funcEdit); }catch(e){}
              if(_funcEditLista(d.funcEdit).length && _funcEditDifere(_mrgFE2, d.funcEdit)){
                try{ _funcEditSnapJSON=null; }catch(e){}
                try{ if(typeof fbSalvar==='function') fbSalvar(); }catch(e){}
              } else {
                try{ _funcEditAtualizarSnapshot(); }catch(e){}
              }
            } else {
              try{ _funcEditAtualizarSnapshot(); }catch(e){}
            }
          }
          _syncFrota.carregarDeRemoto(d.frota, _fbConf2);
          _syncFrota.aplicarTombstonesRemotos(d.frotaDeleted);
          _syncManutencao.carregarDeRemoto(d.manutencao, _fbConf2);
          _syncManutencao.aplicarTombstonesRemotos(d.manutencaoDeleted);
          _syncAlxItens.carregarDeRemoto(d.almoxa, _fbConf2);
          _syncAlxItens.aplicarTombstonesRemotos(d.almoxaDeleted);
          _syncAlxMov.carregarDeRemoto(d.almoxaMov, _fbConf2);
          _syncAlxMov.aplicarTombstonesRemotos(d.almoxaMovDeleted);
          if(d.metais && Array.isArray(d.metais) && d.metais.length){
            _mergeMetaisRemoto(d.metais, d.estoqueDeleted);
            try{ _recuperarMateriaisComMovimento(true); }catch(e){}

            try{ refreshMetaisGlobals(); }catch(e){}
          }
          _syncFornecedores.carregarDeRemoto(d.fornecedores, _fbConf2);
          _syncFornecedores.aplicarTombstonesRemotos(d.fornecedoresDeleted);
          _fornDeletedCarregarDeRemoto(d.fornDeleted);
          _syncClientes.carregarDeRemoto(d.clientes, _fbConf2);
          _syncClientes.aplicarTombstonesRemotos(d.clientesDeleted);
          try{ if(typeof rodPopularPessoaSelect==='function') rodPopularPessoaSelect(); }catch(e){}

          try{ populateFornSelects(); }catch(e){}
          _syncContratos.carregarDeRemoto(d.contratos, _fbConf2);
          _syncContratos.aplicarTombstonesRemotos(d.contratosDeleted);
          var _docsAntes2=JSON.stringify(DOCS_EMPRESAS);
          _syncDocsEmpresas.carregarDeRemoto(d.docsEmpresas, _fbConf2);
          _syncDocsEmpresas.aplicarTombstonesRemotos(d.docsEmpresasDeleted);
          if(JSON.stringify(DOCS_EMPRESAS)!==_docsAntes2){ try{ document.dispatchEvent(new CustomEvent('erp:alert-source-changed',{detail:{source:'documentos_empresas'}})); }catch(e){} }
          if(d.fiscal && typeof d.fiscal==='object' && typeof FISCAL_DB!=='undefined'){
            Object.keys(FISCAL_DB).forEach(k=>delete FISCAL_DB[k]);
            Object.assign(FISCAL_DB, d.fiscal);
            try{ localStorage.setItem('mm_fiscal',JSON.stringify(FISCAL_DB)); }catch(_){}
          }
          if(d.fiscalApur && typeof d.fiscalApur==='object' && typeof FISCAL_APUR!=='undefined'){
            Object.keys(FISCAL_APUR).forEach(k=>delete FISCAL_APUR[k]);
            Object.assign(FISCAL_APUR, d.fiscalApur);
            try{ localStorage.setItem('mm_fiscal_apur',JSON.stringify(FISCAL_APUR)); }catch(_){}
          }
          if(d.precosForn) _fbPrecosFornDaNuvem(d.precosForn);
          [['precosCli',PRECOS_CLI_DATA]].forEach(function(par){
            const no=par[0],alvo=par[1],remoto=d[no];
            if(!alvo||!remoto||typeof remoto!=='object'||Array.isArray(remoto))return;
            Object.keys(remoto).forEach(function(k){
              const base=_fbEnviadoOk[no+'/'+k];
              let local; try{ local=JSON.stringify(alvo[k]); }catch(e){ local=undefined; }
              const localVazio=alvo[k]===undefined||alvo[k]===null||(typeof alvo[k]==='object'&&!Object.keys(alvo[k]).length);
              if(localVazio||local===base)alvo[k]=remoto[k];
            });
            try{ localStorage.setItem(no==='precosForn'?'mm_precos_forn':'mm_precos_cli', JSON.stringify(alvo)); }catch(e){}
          });
          _fbMesclarSemDonoNoServidor(d);
          _fbReabrirApagadosQueVoltaram(d);
          if(_fbConf2) _fbRegistrarBaseConfirmada(d);
        } catch(e){}
        _fbAtualizando = false;
        _fbEpiDoAlmoxarifado(d);
        _fbFuncionariosDoServidor();

        const _modalAbertoAgora = document.querySelector('.modal-ov.open');
        const _campoAtivo = document.activeElement;
        const _digitandoAgora = _campoAtivo && ['INPUT','SELECT','TEXTAREA'].includes(_campoAtivo.tagName) && _campoAtivo.offsetParent!==null;
        if(!_modalAbertoAgora && !_digitandoAgora){
          _fbAtualizarAbaAtivaSilenciosamente();
        }
        if(_temPendenteLocal) setTimeout(function(){ try{ _fbSalvarAgora(); }catch(e){} },0);
      }); });
    };
    let _fbTsRetryTimer=null;
    function _fbTsOnCancel(errCancel){
      if(window.__ERP_LOGOUT_IN_PROGRESS__)return;
      console.warn('Listener erp/_ts cancelado:',errCancel&&errCancel.code);
      _fbSetStatus('error');
      try{_fbTsRef.off('value',_fbTsOnValue);}catch(e){}
      clearTimeout(_fbTsRetryTimer);
      _fbTsRetryTimer=setTimeout(function(){
        if(window.__ERP_LOGOUT_IN_PROGRESS__)return;
        if(!_fbTemUsuarioAuth()){
          _fbRestaurarAuthEExecutar(function(){_fbTsRef.on('value',_fbTsOnValue,_fbTsOnCancel);},1500);
        }else _fbTsRef.on('value',_fbTsOnValue,_fbTsOnCancel);
      },3000);
    }
    _fbTsRef.on('value',_fbTsOnValue,_fbTsOnCancel);

    let _ticketsListenerAtivo = false;
    if(!_ticketsListenerAtivo && _rtdbPodeAcessar('tickets','read',window.__ERP_RTD_CLAIMS__)){
      _ticketsListenerAtivo = true;
      const ticketsRef=window._fbDB.ref('erp/tickets');
      const conflictMessages=new Map();
      let ticketsUiTimer=null;
      function ticketsUi(){
        clearTimeout(ticketsUiTimer);
        ticketsUiTimer=setTimeout(function(){
          try{
            const painel=document.getElementById('tab-balanceiro');
            const ativo=painel&&painel.classList.contains('active');
            const campo=document.activeElement;
            const digitando=campo&&['INPUT','SELECT','TEXTAREA'].includes(campo.tagName)&&campo.offsetParent!==null;
            if(ativo&&!digitando){ renderBalanceiro(); try{balRenderHistorico();}catch(e){} }
          }catch(e){}
          try{
            const compras=document.getElementById('tab-compra_sucata');
            const active=compras&&compras.classList.contains('active');
            if(active){
              if(typeof _csSubTabAtiva!=='undefined'&&_csSubTabAtiva==='historico'&&typeof renderTickets==='function')renderTickets();
              if(typeof _csSubTabAtiva!=='undefined'&&_csSubTabAtiva==='pesagens'&&typeof csRenderPesagens==='function')csRenderPesagens();
            }
          }catch(e){}
          try{
            const rod=document.getElementById('tab-rod_balanca');
            const ativo=rod&&rod.classList.contains('active');
            const campo=document.activeElement;
            const digitando=campo&&['INPUT','SELECT','TEXTAREA'].includes(campo.tagName)&&campo.offsetParent!==null;
            if(ativo&&!digitando) renderRodBalanca();
          }catch(e){}
        },40);
      }
      function aplicarTicket(snap){
        if(typeof TICKETS_DB==='undefined') return;
        const tid=String(snap&&snap.key||'');
        if(!tid) return;
        if(window.__ERP_PURCHASE_PENDING_KEYS__?.has(tid))return;
        if(typeof TICKETS_DELETED!=='undefined'&&TICKETS_DELETED.has&&TICKETS_DELETED.has(tid)) return;
        const val=snap&&snap.val?snap.val():null;
        if(!val||typeof val!=='object') return;
        const currentLocal=TICKETS_DB[tid];
        if(currentLocal && Object.prototype.hasOwnProperty.call(_ticketsSnapJSON,tid)
          && JSON.stringify(currentLocal)!==_ticketsSnapJSON[tid]){
          const live=JSON.stringify(val);
          if(live!==JSON.stringify(currentLocal)){
            if(conflictMessages.get(tid)!==live){
              conflictMessages.set(tid,live);
              console.warn('[Persistência] Ticket '+tid+' recebeu alteração concorrente; preservando edição local pendente.');
              _fbPublicarRecibo({pending:true,error:'Conflito de sincronização em ticket '+tid+'. Verifique o histórico antes de continuar.'});
            }
            return;
          }
        }
        conflictMessages.delete(tid);
        TICKETS_DB[tid]=Object.assign({},TICKETS_DB[tid]||{},val);
        try{ if(typeof _normalizarTicketFinanceiro==='function') _normalizarTicketFinanceiro(TICKETS_DB[tid]); }catch(e){}
        try{_fbEnviadoOk['tickets/'+tid]=JSON.stringify(TICKETS_DB[tid]);}catch(e){}
        try{_ticketsSnapJSON[tid]=JSON.stringify(TICKETS_DB[tid]);}catch(e){}
        ticketsUi();
      }
      ticketsRef.on('child_added',aplicarTicket);
      ticketsRef.on('child_changed',aplicarTicket);
      ticketsRef.on('child_removed',function(snap){
        if(typeof TICKETS_DB==='undefined') return;
        const tid=String(snap&&snap.key||'');
        if(window.__ERP_PURCHASE_PENDING_KEYS__?.has(tid))return;
        if(tid&&TICKETS_DB[tid]!==undefined) delete TICKETS_DB[tid];
        try{window.__ERP_PURCHASE_RECENT_CONFIRMED__?.delete(tid);}catch(_error){}
        conflictMessages.delete(tid);
        ticketsUi();
      });
    }

    if(!window.__ERP_TANK_LISTENER_STARTED__ && _rtdbPodeAcessar('tanque','read',window.__ERP_RTD_CLAIMS__)){
      window.__ERP_TANK_LISTENER_STARTED__=true;
      const tanqueRef=window._fbDB.ref('erp/tanque');
      const tanqueDelRef=window._fbDB.ref('erp/tanqueDeleted');
      const tanqueDelV2Ref=window._fbDB.ref('erp/tanqueDeletedV2');
      let tanqueDeletedLegacy=null;
      let tanqueDeletedV2=null;
      function aplicarTanqueRemoto(snap){
        if(_fbAtualizando) return;
        _tanqueAplicarNuvem(snap&&snap.val?snap.val():null,true,_juntarDeletedV1eV2(tanqueDeletedLegacy,tanqueDeletedV2));
      }
      function aplicarTanqueDeleted(){
        if(_fbAtualizando) return;
        _syncTanque.aplicarTombstonesRemotos(_juntarDeletedV1eV2(tanqueDeletedLegacy,tanqueDeletedV2));
        _tanquePersistirCache();
        _tanqueRenderizarSeAberto();
      }
      tanqueDelRef.on('value',function(snap){ tanqueDeletedLegacy=snap&&snap.val?snap.val():null; aplicarTanqueDeleted(); });
      tanqueDelV2Ref.on('value',function(snap){ tanqueDeletedV2=snap&&snap.val?snap.val():null; aplicarTanqueDeleted(); });
      tanqueRef.on('value',aplicarTanqueRemoto);
    }

    let _fiscalListenerAtivo = false;
    if(!_fiscalListenerAtivo && _rtdbPodeAcessar('fiscal','read',window.__ERP_RTD_CLAIMS__)){
      _fiscalListenerAtivo = true;
      const fiscalRef=window._fbDB.ref('erp/fiscal');
      let fiscalUiTimer=null;
      function fiscalUi(){
        clearTimeout(fiscalUiTimer);
        fiscalUiTimer=setTimeout(function(){
          try{
            const fiscalPainel=document.getElementById('tab-fiscal');
            if(fiscalPainel&&fiscalPainel.classList.contains('active')&&typeof fiscalCarregarMes==='function') fiscalCarregarMes();
          }catch(_){}
        },50);
      }
      function aplicarFiscal(snap){
        if(typeof FISCAL_DB==='undefined') return;
        const key=String(snap&&snap.key||'');
        if(!key) return;
        const val=snap&&snap.val?snap.val():null;
        if(val==null) delete FISCAL_DB[key];
        else FISCAL_DB[key]=val;
        try{ if(val==null) delete _fbEnviadoOk['fiscal/'+key]; else _fbEnviadoOk['fiscal/'+key]=JSON.stringify(val); }catch(e){}
        fiscalUi();
      }
      fiscalRef.on('child_added',aplicarFiscal);
      fiscalRef.on('child_changed',aplicarFiscal);
      fiscalRef.on('child_removed',function(snap){
        if(typeof FISCAL_DB==='undefined') return;
        const key=String(snap&&snap.key||'');
        if(key) delete FISCAL_DB[key];
        fiscalUi();
      });
    }

    let _chatPermitido = false;
    try{
      _chatPermitido = typeof window.erpCanAccessTab==='function' ? !!window.erpCanAccessTab('chat') : !!(typeof cu!=='undefined' && cu && Array.isArray(cu.tabs) && cu.tabs.includes('chat'));
    }catch(e){ _chatPermitido=false; }

    if(!window.__CHAT_RECENT_MESSAGES__) window.__CHAT_RECENT_MESSAGES__=[];
    if(!window.__CHAT_RECENT_LISTENER_STARTED__ && _chatPermitido){
      window.__CHAT_RECENT_LISTENER_STARTED__=true;
      const recent=window.__CHAT_RECENT_MESSAGES__;
      const recentRef=window._fbDB.ref('erp/chat').limitToLast(120);
      let badgeTimer=null;
      function scheduleBadge(){
        clearTimeout(badgeTimer);
        badgeTimer=setTimeout(function(){
          try{ if(typeof window.__chatReadOnMessagesChanged==='function') window.__chatReadOnMessagesChanged(); else if(typeof hdrAtualizarBadge==='function') hdrAtualizarBadge(); }catch(e){}
        },80);
      }
      function upsertRecent(snap){
        const raw=snap&&snap.val?snap.val():null;
        if(!raw||typeof raw!=='object') return;
        const key=String(snap.key||'');
        const msg=Object.assign({_chatKey:key},raw);
        const idx=recent.findIndex(function(x){ return x&&String(x._chatKey||'')===key; });
        if(idx>=0) recent[idx]=msg; else recent.push(msg);
        recent.sort(function(a,b){
          const ka=String(a&&a._chatKey||''), kb=String(b&&b._chatKey||'');
          return ka<kb?-1:ka>kb?1:0;
        });
        if(recent.length>120) recent.splice(0,recent.length-120);
        scheduleBadge();
      }
      recentRef.on('child_added',upsertRecent);
      recentRef.on('child_changed',upsertRecent);
      recentRef.on('child_removed',function(snap){
        const key=String(snap&&snap.key||'');
        const idx=recent.findIndex(function(x){ return x&&String(x._chatKey||'')===key; });
        if(idx>=0) recent.splice(idx,1);
        scheduleBadge();
      });
    }

    if(_chatPermitido && !window.__CHAT_CONVERSATION_API_READY__){
      window.__CHAT_CONVERSATION_API_READY__=true;
      let activeRef=null;
      let activeHandlers=null;
      let activeConv='';
      let openToken=0;
      let uiTimer=null;

      function detachActive(){
        if(activeRef&&activeHandlers){
          try{ activeRef.off('child_added',activeHandlers.add); }catch(e){}
          try{ activeRef.off('child_changed',activeHandlers.change); }catch(e){}
          try{ activeRef.off('child_removed',activeHandlers.remove); }catch(e){}
        }
        activeRef=null;
        activeHandlers=null;
        activeConv='';
      }

      function scheduleUi(){
        clearTimeout(uiTimer);
        uiTimer=setTimeout(function(){
          try{
            const painel=document.getElementById('tab-chat');
            if(painel&&painel.classList.contains('active')&&typeof chatRenderMsgs==='function') chatRenderMsgs();
          }catch(e){}
        },32);
      }

      function upsertActive(snap){
        if(typeof CHAT_MSGS==='undefined') return;
        const raw=snap&&snap.val?snap.val():null;
        if(!raw||typeof raw!=='object') return;
        const msg=Object.assign({_chatKey:String(snap.key||'')},raw);
        if(typeof window.__chatUpsertMensagem==='function') window.__chatUpsertMensagem(msg);
        else{
          const idx=CHAT_MSGS.findIndex(function(x){ return x&&String(x._chatKey||'')===String(msg._chatKey||''); });
          if(idx>=0) CHAT_MSGS[idx]=msg; else CHAT_MSGS.push(msg);
        }
        scheduleUi();
      }

      window.__chatOpenConversationRealtime=async function(conv,limit){
        conv=String(conv||'geral');
        limit=Math.max(20,Math.min(Number(limit)||60,240));
        const token=++openToken;
        detachActive();
        if(typeof CHAT_MSGS!=='undefined') CHAT_MSGS.length=0;
        activeConv=conv;

        const base=window._fbDB.ref('erp/chat').orderByChild('conv').equalTo(conv).limitToLast(limit);
        try{
          const snap=await base.once('value');
          if(token!==openToken) return;
          const raw=snap&&snap.val?snap.val():null;
          if(typeof _chatMsgsFromRemote==='function'){
            const arr=_chatMsgsFromRemote(raw);
            arr.forEach(function(m){
              if(typeof window.__chatUpsertMensagem==='function') window.__chatUpsertMensagem(m);
            });
          }else if(raw&&typeof raw==='object'){
            Object.entries(raw).forEach(function(entry){
              const m=entry[1]&&typeof entry[1]==='object'?Object.assign({_chatKey:entry[0]},entry[1]):null;
              if(m) upsertActive({key:entry[0],val:function(){return entry[1];}});
            });
          }
          try{ if(typeof chatRenderMsgs==='function') chatRenderMsgs(); }catch(e){}
        }catch(e){
          console.warn('chat query conversa:',e);
        }

        if(token!==openToken) return;
        activeRef=window._fbDB.ref('erp/chat').orderByChild('conv').equalTo(conv).limitToLast(limit);
        activeHandlers={
          add:upsertActive,
          change:upsertActive,
          remove:function(snap){
            if(typeof CHAT_MSGS==='undefined') return;
            const key=String(snap&&snap.key||'');
            const idx=CHAT_MSGS.findIndex(function(x){ return x&&String(x._chatKey||'')===key; });
            if(idx>=0) CHAT_MSGS.splice(idx,1);
            scheduleUi();
          }
        };
        activeRef.on('child_added',activeHandlers.add);
        activeRef.on('child_changed',activeHandlers.change);
        activeRef.on('child_removed',activeHandlers.remove);
      };

      window.__chatLoadConversationHistory=async function(conv,limit){
        conv=String(conv||activeConv||'geral');
        limit=Math.max(60,Math.min(Number(limit)||180,2000));
        const snap=await window._fbDB.ref('erp/chat').orderByChild('conv').equalTo(conv).limitToLast(limit).once('value');
        const raw=snap&&snap.val?snap.val():null;
        let arr=[];
        if(typeof _chatMsgsFromRemote==='function') arr=_chatMsgsFromRemote(raw);
        else if(raw&&typeof raw==='object'){
          arr=Object.entries(raw).map(function(entry){ return entry[1]&&typeof entry[1]==='object'?Object.assign({_chatKey:entry[0]},entry[1]):null; }).filter(Boolean);
        }
        let novos=0;
        arr.forEach(function(m){
          if(typeof window.__chatUpsertMensagem==='function'&&window.__chatUpsertMensagem(m)) novos++;
        });
        return {count:arr.length,added:novos,hasMore:arr.length>=limit};
      };

      window.__chatCloseConversationRealtime=function(){
        ++openToken;
        detachActive();
      };
    }
  }

  window.addEventListener('beforeunload', function(e){
    try{ clearTimeout(_fbTimer); _fbSalvarAgora(); }catch(e2){}
    try{
      var pend = _fbPendente || localStorage.getItem('mm_fb_pendente')==='1';
      if(pend){
        var msg='Há alterações que ainda não foram salvas na nuvem. Se sair agora, elas podem se perder.';
        e.preventDefault(); e.returnValue=msg; return msg;
      }
    }catch(e2){}
  });
