(function (root) {
  'use strict';
  const ledger=root.erpBankLedger;
  if(!ledger)throw new Error('Motor monetário do extrato não inicializado');
  const MAX_IMPORT_BYTES=1024*1024;
  const MAX_IMPORT_ITEMS=2000;
  function unescapeOfx(s){
    return String(s||'').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(whole,entity)=>{
      const names={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
      if(names[entity.toLowerCase()])return names[entity.toLowerCase()];
      if(entity[0]==='#'){
        const n=entity[1].toLowerCase()==='x'?parseInt(entity.slice(2),16):parseInt(entity.slice(1),10);
        return Number.isInteger(n)&&n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):whole;
      }
      return whole;
    }).trim();
  }
  function field(block,name){
    const match=new RegExp('<'+name+'(?:\\s[^>]*)?>([^<\\r\\n]*)','i').exec(block);
    return match?unescapeOfx(match[1]):'';
  }
  function cents(raw){
    let value=String(raw||'').trim().replace(/\s/g,'');
    if(/^[+-]?\d{1,3}(?:\.\d{3})+,\d+$/.test(value))value=value.replace(/\./g,'').replace(',','.');
    else if(/^[+-]?\d{1,3}(?:,\d{3})+\.\d+$/.test(value))value=value.replace(/,/g,'');
    else value=value.replace(',','.');
    if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value))throw new Error('Valor OFX inválido: '+raw);
    const result=ledger.toCents(value.startsWith('.')||value.startsWith('-.')||value.startsWith('+.')?value.replace('.','0.'):value);
    if(result>999999999999999n||result< -999999999999999n)throw new Error('Valor OFX fora do limite');
    return result;
  }
  function date(raw){
    const match=/^(\d{4})(\d{2})(\d{2})/.exec(String(raw||''));
    const value=match?`${match[1]}-${match[2]}-${match[3]}`:'';
    if(!ledger.isoDate(value))throw new Error('Data OFX inválida');
    return value;
  }
  function bankAccountId(text){return field(String(text||''),'ACCTID').slice(0,80);}
  const BANKS=[
    [748,'Sicredi',/\bsicred/],[756,'Sicoob',/\bsicoob/],[85,'Ailos (Viacredi)',/\b(ailos|viacred)/],[341,'Itaú',/\bitau/],
    [33,'Santander',/\bsantander/],[237,'Bradesco',/\bbradesco/],[1,'Banco do Brasil',/\b(banco do brasil|bb)\b/],
    [104,'Caixa',/\b(caixa economica|cef)\b/],[260,'Nubank',/\bnu ?ban/],[77,'Inter',/\binter\b/],[336,'C6',/\bc6\b/],
    [41,'Banrisul',/\bbanrisul/],[208,'BTG',/\bbtg\b/],[422,'Safra',/\bsafra\b/],[212,'Original',/\boriginal\b/],
    [290,'PagBank',/\bpag ?(seguro|bank)/],[323,'Mercado Pago',/\bmercado ?pago/],[197,'Stone',/\bstone\b/],[403,'Cora',/\bcora\b/]
  ];
  const plain=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const digitsOf=v=>String(v||'').replace(/\D/g,'').replace(/^0+/,'');
  function bankNumberOfName(name){const text=plain(name);const hit=BANKS.find(b=>b[2].test(text));return hit?hit[0]:0;}
  function bankLabel(number){const hit=BANKS.find(b=>b[0]===number);return hit?hit[1]:'banco '+number;}
  function bankIdOf(text){return Number(digitsOf(field(String(text||''),'BANKID')))||0;}
  function sameAccount(a,b){
    const x=digitsOf(a),y=digitsOf(b);
    if(!x||!y)return null;
    if(x===y)return true;
    if(x.length<4||y.length<4)return false;
    if(x.endsWith(y)||y.endsWith(x))return true;
    const x1=x.slice(0,-1),y1=y.slice(0,-1);
    return x1===y||y1===x||(y1.length>=4&&x.endsWith(y1))||(x1.length>=4&&y.endsWith(x1));
  }
  function accountProblem(text,account,banks,previous){
    const current=account||{};
    const fileBank=bankIdOf(text),fileAccount=bankAccountId(text);
    const ownBank=bankNumberOfName(current.name);
    const name=b=>String(b.name||'conta')+' ('+String(b.cod||'')+')';
    const others=fileAccount?(banks||[]).filter(b=>b&&b.cod!==current.cod&&sameAccount(fileAccount,b.account)===true&&(!fileBank||!bankNumberOfName(b.name)||bankNumberOfName(b.name)===fileBank)):[];
    const hint=others.length===1?' Pelo número da conta, o arquivo é de '+name(others[0])+'.':'';
    if(fileBank&&ownBank&&fileBank!==ownBank){
      return {block:true,fileBank,fileAccount,message:'Este arquivo é do '+bankLabel(fileBank)+' e a conta aberta é '+name(current)+', do '+bankLabel(ownBank)+'.'+hint+' Feche esta tela e abra a conciliação da conta certa em Bancos para importar.'};
    }
    const own=fileAccount?sameAccount(fileAccount,current.account):null;
    if(own===false&&others.length===1){
      return {block:true,fileBank,fileAccount,message:'Este arquivo não é de '+name(current)+'.'+hint+' Feche esta tela e abra a conciliação da conta certa em Bancos para importar.'};
    }
    const earlier=[...new Set((previous||[]).map(r=>digitsOf(r&&r.ofxAccount)).filter(Boolean))];
    if(fileAccount&&earlier.length&&!earlier.some(n=>sameAccount(n,fileAccount))){
      return {block:true,fileBank,fileAccount,message:'Esta conta já tem extrato importado da conta nº '+earlier[0]+', e este arquivo é da conta nº '+digitsOf(fileAccount)+'. Confira em "Importações" e exclua a importação errada antes de importar outro arquivo.'};
    }
    if(own===false){
      return {block:false,fileBank,fileAccount,message:'O número da conta no arquivo ('+digitsOf(fileAccount)+') é diferente do cadastrado em '+name(current)+' ('+(digitsOf(current.account)||'sem número')+'). Importe só se tiver certeza de que o extrato é desta conta.'};
    }
    return {block:false,fileBank,fileAccount,message:''};
  }
  function parseOfx(text){
    if(typeof text!=='string'||text.length>MAX_IMPORT_BYTES*2)throw new Error('Arquivo OFX excede o limite de 1 MB');
    if(!/<OFX[\s>]/i.test(text)||!/<BANKTRANLIST\b/i.test(text))throw new Error('Arquivo OFX sem lista de movimentações');
    const entries=[];
    const blocks=[...text.matchAll(/<STMTTRN(?:\s[^>]*)?>([\s\S]*?)(?=<\/STMTTRN\s*>|<STMTTRN\b|<\/BANKTRANLIST\s*>|$)/gi)];
    if(blocks.length>MAX_IMPORT_ITEMS)throw new Error('Máximo de 2.000 lançamentos por importação');
    const repeats=new Map();
    for(const match of blocks){
      const block=match[1];
      const amount=cents(field(block,'TRNAMT'));
      if(amount===0n)continue;
      const posted=date(field(block,'DTPOSTED'));
      const description=(field(block,'MEMO')||field(block,'NAME')||'Movimentação bancária').slice(0,240);
      const fitid=field(block,'FITID').slice(0,128);
      const rawKey=fitid?'FITID:'+fitid:`SEMID:${posted}|${amount}|${description}`;
      const occurrence=repeats.get(rawKey)||0;
      repeats.set(rawKey,occurrence+1);
      entries.push({date:posted,amountCents:amount.toString(),description,fitid,
        fingerprint:fitid?rawKey:rawKey+'|'+occurrence});
    }
    if(!entries.length)throw new Error('Nenhuma movimentação OFX identificada');
    return entries;
  }
  function compareDate(a,b){
    const left=Date.parse(a+'T00:00:00Z'),right=Date.parse(b+'T00:00:00Z');
    return Number.isFinite(left)&&Number.isFinite(right)?Math.abs(left-right)/86400000:999;
  }
  function suggestions(imported,targets,{used=new Set()}={}){
    const amount=BigInt(imported.amountCents);
    const want=amount>0n?'receivable':'payable';
    return targets.filter(t=>t&&t.id&&!used.has(t.kind+':'+t.id))
      .filter(t=>t.kind==='bankEntry'||t.kind===want)
      .map(t=>{
        let value;
        try{value=ledger.toCents(t.amount);}catch(e){return null;}
        const magnitude=value<0n?-value:value;
        const relevant=amount<0n?-amount:amount;
        if(t.kind==='bankEntry'&&t.direction!==(amount>0n?'income':'expense'))return null;
        const delta=magnitude>relevant?magnitude-relevant:relevant-magnitude;
        if(delta!==0n)return null;
        const days=compareDate(imported.date,t.date);
        const score=(t.kind==='bankEntry'?110:75)-Math.min(days,60)*2 +
          (t.status==='Pago'||t.status==='Recebido'?3:0);
        return {...t,score,days};
      }).filter(Boolean).sort((a,b)=>b.score-a.score).slice(0,15);
  }
  function accountOf(target,own){
    if(target.kind==='bankEntry')return target.bankCode&&String(target.bankCode)!==own?String(target.bankCode):'';
    const banks=Array.isArray(target.paidBanks)?target.paidBanks.filter(Boolean).map(String):[];
    return banks.length&&!banks.includes(own)?banks[0]:'';
  }
  const GENERIC_WORDS=new Set(['PAGAMENTO','PAGTO','RECEBIMENTO','RECEBTO','DEBITO','CREDITO','TRANSF','TRANSFERENCIA','COMPRA','SUCATA','ADIANTAMENTO','VENDA','PARCELA','SALDO','INICIAL','LTDA','COMERCIO','METAIS','PEDIDO','DIFERENCA','APOS','CORRECAO','CONTA','TARIFA']);
  function nameWords(text){
    return new Set(String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().split(/[^A-Z]+/).filter(w=>w.length>=4&&!GENERIC_WORDS.has(w)));
  }
  function elsewhere(imported,targets,query){
    const own=String(imported&&imported.bankCode||'');
    if(!own)return {sameValue:[],byName:[]};
    const amount=BigInt(imported.amountCents),income=amount>0n,wanted=amount<0n?-amount:amount;
    const side=t=>t.kind==='bankEntry'?t.direction===(income?'income':'expense'):t.kind===(income?'receivable':'payable');
    const value=t=>{try{const v=ledger.toCents(t.amount);return v<0n?-v:v;}catch(e){return -1n;}};
    const list=(targets||[]).filter(t=>t&&t.id&&side(t));
    const near=t=>value(t)===wanted&&compareDate(imported.date,t.date)<=7;
    const tag=t=>({...t,account:accountOf(t,own)});
    const words=nameWords(imported.description);
    const named=t=>[...nameWords(t.description)].some(w=>words.has(w));
    const here=list.filter(t=>!accountOf(t,own)&&near(t)),there=list.filter(t=>accountOf(t,own)&&near(t));
    const show=there.length&&(!here.length||(there.some(named)&&!here.some(named)));
    const sameValue=show?there.sort((a,b)=>(named(b)?1:0)-(named(a)?1:0)||compareDate(imported.date,a.date)-compareDate(imported.date,b.date)).slice(0,3).map(tag):[];
    const q=String(query||'').toLowerCase().trim();
    const byName=q?list.filter(t=>accountOf(t,own)&&String(t.description||'').toLowerCase().includes(q)).sort((a,b)=>compareDate(imported.date,a.date)-compareDate(imported.date,b.date)).slice(0,3).map(tag):[];
    return {sameValue,byName};
  }
  function lastDecisions(events){
    const result=new Map();
    Object.values(events||{}).forEach(e=>{
      if(!e||!e.importId)return;
      const prior=result.get(e.importId);
      if(!prior||Number(e.createdAt)>Number(prior.createdAt)||
        (Number(e.createdAt)===Number(prior.createdAt)&&String(e.id)>String(prior.id)))result.set(e.importId,e);
    });
    return result;
  }
  root.erpBankReconciliationDomain=Object.freeze({parseOfx,bankAccountId,bankIdOf,bankNumberOfName,bankLabel,sameAccount,accountProblem,suggestions,elsewhere,lastDecisions,MAX_IMPORT_BYTES,MAX_IMPORT_ITEMS});
})(typeof window==='undefined'?globalThis:window);
