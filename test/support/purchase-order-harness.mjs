import * as ReactModule from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createOrderController} from '../../web/modules/purchase-order/application/order-controller.ts';
import {PurchaseOrderPanel} from '../../web/modules/purchase-order/ui/PurchaseOrderForm.tsx';

globalThis.React??=ReactModule;
export const renderOrder=controller=>renderToStaticMarkup(ReactModule.createElement(PurchaseOrderPanel,{controller}));

const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));

export function purchaseHarness(options={}){
  const snap={tickets:{},payables:[],advances:{},cheques:{},supplierBalances:{},activeSuppliers:[],materials:[],prices:{},...clone(options.snapshot||{})};
  const calls=[];
  const toasts=[];
  const confirms=[];
  const requests=[];
  const replies=[...(options.replies||[])];
  const cloud=options.cloud||{};
  let reserveCount=0;
  const answer=options.confirm??true;
  const bridge={
    snapshot:()=>snap,
    nextNumber:()=>options.nextNumber||'T900',
    reserveNumber:async()=>{reserveCount++;calls.push(['reserve']);return options.reserved||'T900';},
    cloudTicket:async key=>clone(cloud[key]!==undefined?cloud[key]:snap.tickets[key]),
    confirmCloud:async(key,ticket,opts)=>{
      calls.push(['confirmCloud',key,clone(ticket),opts]);
      if(options.confirmCloudError)throw options.confirmCloudError;
      snap.tickets[key]=clone(ticket);
      return clone(ticket);
    },
    begin:()=>calls.push(['begin']),
    hold:key=>calls.push(['hold',key]),
    release:key=>calls.push(['release',key]),
    end:committed=>calls.push(['end',committed]),
    applyCreated:(key,result,code,sources)=>{calls.push(['applyCreated',key,clone(result),code,sources]);snap.tickets[key]=clone(result.ticket);},
    applyEdited:(key,result,code)=>{calls.push(['applyEdited',key,clone(result),code]);snap.tickets[key]=clone(result.ticket);},
    applyDetached:(key,result)=>{calls.push(['applyDetached',key,clone(result)]);snap.tickets[key]=clone(result.ticket);},
    syncPrices:(code,items,date)=>calls.push(['syncPrices',code,clone(items),date]),
    registerMaterials:ticket=>calls.push(['registerMaterials',clone(ticket)]),
    log:(action,detail,snapshot,extra)=>calls.push(['log',action,detail,extra]),
    render:names=>calls.push(['render',names]),
    showTab:tab=>calls.push(['showTab',tab]),
    barter:options.barter||null,
    compensate:options.compensate||null,
    reverse:options.reverse||null,
    user:()=>options.noUser?null:{getIdToken:async()=>'token'}
  };
  const ui={
    toast:(message,kind)=>toasts.push([message,kind]),
    confirm:message=>{confirms.push(message);return typeof answer==='function'?answer(message):answer;},
    scrollToForm:()=>{},
    wait:async()=>{},
    later:fn=>fn()
  };
  globalThis.fetch=async(url,init)=>{
    requests.push([url,JSON.parse(init.body)]);
    const reply=replies.shift()||{status:200,body:{}};
    if(reply.network)throw new Error('offline');
    const body=typeof reply.body==='function'?reply.body(JSON.parse(init.body)):reply.body;
    return {ok:reply.status>=200&&reply.status<300,status:reply.status,json:async()=>clone(body)};
  };
  const controller=createOrderController(bridge,ui);
  return {controller,bridge,ui,snap,calls,toasts,confirms,requests,reserveCount:()=>reserveCount,
    called:name=>calls.filter(call=>call[0]===name)};
}

export const supplier={cod:'F001',nome:'FERRO VELHO SILVA'};

export function fillNewOrder(controller,{name=supplier.nome,items=[['COBRE MEL','10','50,00']]}={}){
  controller.openBlank(true);
  controller.supplierChanged(name);
  items.forEach(([mat,quantity,price],index)=>{
    if(index>0)controller.addItem();
    controller.setItem(index,'mat',mat);
    controller.setItem(index,'quantidade',quantity);
    if(price!==undefined)controller.setItem(index,'preco',price);
  });
}
