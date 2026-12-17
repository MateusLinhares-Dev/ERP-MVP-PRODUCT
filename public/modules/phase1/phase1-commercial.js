(function(global){
'use strict';
const original={openFicha:global.abrirFichaCli,renderFicha:global.fcRenderFicha};
try{global._matEfetivoEstoque=function(material){return String(material||'').trim();};}catch(e){}
function removeForbiddenFichaActions(){document.querySelectorAll('#tab-fin_clientes button,[id*="fc-"] button').forEach(button=>{const code=button.getAttribute('onclick')||'';if(/fcQuitarSaldo|fcSaldoAnteriorModal|fcJuntarAbrir/.test(code))button.remove();});}
function enhanceFicha(){removeForbiddenFichaActions();}
if(typeof original.openFicha==='function')global.abrirFichaCli=function(){const result=original.openFicha.apply(this,arguments);setTimeout(enhanceFicha,0);return result;};
if(typeof original.renderFicha==='function')global.fcRenderFicha=function(){const result=original.renderFicha.apply(this,arguments);setTimeout(enhanceFicha,0);return result;};
function cleanOperationalClients(){
  let valid=new Set();try{(CLIENTES||[]).forEach(c=>{if(c&&c.nome&&c.status!=='Inativo'&&c.ativo!==false)valid.add(String(c.nome).trim());});}catch(e){}
  if(!valid.size)return;
  document.querySelectorAll('datalist[id*="cliente"],select[id*="cliente"],select[id$="-cli"],select[id$="-cli-sel"]').forEach(el=>{Array.from(el.options||[]).forEach(option=>{const v=String(option.value||option.textContent||'').trim();if(!v||v.startsWith('—'))return;if(!valid.has(v)&&!Array.from(valid).some(name=>v.includes(name)))option.remove();});});
}
function moveFichaNavigation(){const nav=document.querySelector('.nav-tab[data-tab="fin_clientes"]');const sales=document.querySelector('.nav-tab[data-tab="vendas"]');if(!nav||!sales)return;const group=sales.closest('.sb-group');if(group&&nav.closest('.sb-group')!==group){const body=group.querySelector('.sb-items,.sb-group-items')||group;body.appendChild(nav);}}
const applyCommercial=()=>{removeForbiddenFichaActions();cleanOperationalClients();moveFichaNavigation();};if(global.Phase1Dom)global.Phase1Dom.register(applyCommercial);else setTimeout(applyCommercial,150);
})(window);
