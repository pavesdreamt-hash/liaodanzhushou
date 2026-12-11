import {randomUUID} from 'node:crypto';
import {normalizeAssistantPhone} from './assistant-phone.mjs';
import {OrderRepository} from './order-repository.mjs';
import {effectiveRecipientOrder} from './order-recipient.mjs';

export const CUSTOMER_RISK_KEY='customer-risk-v1';
const fail=(message,code='CUSTOMER_RISK_INVALID')=>Object.assign(new Error(message),{code,stage:'客户黑名单'});
const clean=(v,max=500)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>max)throw fail('请填写有效的号码或原因');return v.trim();};
export const customerPhone=(value,country='')=>normalizeAssistantPhone(typeof value==='string'?value.replace(/[٠-٩۰-۹]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)>=0?'٠١٢٣٤٥٦٧٨٩'.indexOf(c):'۰۱۲۳۴۵۶۷۸۹'.indexOf(c))):value,country);
const empty=()=>({schemaVersion:1,revision:0,entries:[],holds:[],events:[]});

export class CustomerRisk {
  constructor(database,clock=()=>new Date()){this.database=database;this.clock=clock;}
  read(){
    const raw=this.database.prepare('SELECT value FROM app_preferences WHERE key=?').get(CUSTOMER_RISK_KEY)?.value;
    if(raw===undefined)return empty();
    try{
      const s=JSON.parse(raw);
      if(s.schemaVersion!==1||!Number.isSafeInteger(s.revision)||!Array.isArray(s.entries)||!Array.isArray(s.holds)||!Array.isArray(s.events))throw Error();
      const ids=new Set(),phones=new Set();
      for(const e of s.entries){if(!e.id||ids.has(e.id)||phones.has(e.phone)||!/^\d{7,15}$/.test(e.phone)||!e.reason||typeof e.active!=='boolean'||!Number.isSafeInteger(e.revision))throw Error();ids.add(e.id);phones.add(e.phone);}
      for(const h of s.holds)if(!h.orderId||!ids.has(h.entryId)||!Number.isSafeInteger(h.entryRevision)||!h.createdAt||!(h.releasedAt===null||typeof h.releasedAt==='string'))throw Error();
      return s;
    }catch{throw fail('黑名单记录无法读取；已暂停出单和发货，请恢复有效的订单备份，原数据未清空','CUSTOMER_RISK_UNAVAILABLE');}
  }
  change(operation){
    const savepoint='risk_'+randomUUID().replaceAll('-','');this.database.exec('SAVEPOINT '+savepoint);
    try{const s=this.read(),value=operation(s);s.revision++;this.database.prepare('INSERT INTO app_preferences(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').run(CUSTOMER_RISK_KEY,JSON.stringify(s),this.clock().toISOString());this.database.exec('RELEASE '+savepoint);return value;}
    catch(e){this.database.exec('ROLLBACK TO '+savepoint);this.database.exec('RELEASE '+savepoint);throw e;}
  }
  event(s,type,values={}){s.events.push({id:randomUUID(),type,at:this.clock().toISOString(),...values});}
  phones(order){
    const repo=new OrderRepository(this.database),effective=effectiveRecipientOrder(order,repo.recipientOverrides(order.id));
    return [...new Set([[order.customer_phone,order.country],[order.billing_phone,order.billing_country||order.country],[effective.customer_phone,effective.country]].map(([p,c])=>customerPhone(p,c)).filter(Boolean))];
  }
  checkOrder(orderId){
    orderId=typeof orderId==='string'?orderId.trim():'';
    if(!orderId)return {blocked:false,matches:[]};
    const order=this.database.prepare('SELECT * FROM orders WHERE id=?').get(orderId);if(!order)return {blocked:false,matches:[]};
    const s=this.read(),phones=this.phones(order),entries=s.entries.filter(e=>e.active&&phones.includes(e.phone)),missing=entries.filter(e=>!s.holds.some(h=>h.orderId===orderId&&h.entryId===e.id&&h.entryRevision===e.revision&&!h.releasedAt));
    if(missing.length)this.change(next=>{for(const e of missing){if(next.holds.some(h=>h.orderId===orderId&&h.entryId===e.id&&h.entryRevision===e.revision&&!h.releasedAt))continue;const h={orderId,entryId:e.id,entryRevision:e.revision,phone:e.phone,reason:e.reason,createdAt:this.clock().toISOString(),releasedAt:null};next.holds.push(h);this.event(next,'order_locked',{orderId,entryId:e.id,phone:e.phone,reason:e.reason});}});
    const holds=(missing.length?this.read():s).holds.filter(h=>h.orderId===orderId&&!h.releasedAt);
    return {blocked:holds.length>0,matches:holds.map(h=>({entryId:h.entryId,phone:'+'+h.phone,reason:h.reason,hitAt:h.createdAt})),message:holds.length?'命中客户黑名单：订单已锁定，人工解封前禁止出单和推进发货':null};
  }
  inspect(orderId){try{return this.checkOrder(orderId);}catch(error){return {blocked:true,matches:[],unavailable:true,message:error.message};}}
  scan(){for(const {id} of this.database.prepare('SELECT id FROM orders').all())this.checkOrder(id);}
  assertOrder(id){const risk=this.checkOrder(id);if(risk.blocked)throw fail(risk.message,'CUSTOMER_BLACKLIST_BLOCKED');}
  view(){this.scan();const s=this.read();return {revision:s.revision,entries:s.entries.map(e=>({...e,phone:'+'+e.phone,lockedOrders:new Set(s.holds.filter(h=>h.entryId===e.id&&!h.releasedAt).map(h=>h.orderId)).size})),lockedOrders:new Set(s.holds.filter(h=>!h.releasedAt).map(h=>h.orderId)).size,events:s.events.slice(-100).reverse()};}
  add({phones,country='',reason,confirmed}={}){
    if(confirmed!==true)throw fail('请人工确认加入黑名单');reason=clean(reason);const lines=clean(phones,200000).split(/\r?\n|[,，;；\t]/).map(v=>v.trim()).filter(Boolean);if(lines.length>5000)throw fail('每次最多导入5000个号码');
    const numbers=lines.map(p=>customerPhone(p,country));const bad=numbers.flatMap((p,i)=>p?[]:[i+1]);if(bad.length)throw fail(`第 ${bad.slice(0,10).join('、')} 项号码无法确定国家区号，请使用 +国家区号 的完整号码；本批未保存`);
    let added=0,duplicates=0;this.change(s=>{for(const phone of new Set(numbers)){let e=s.entries.find(v=>v.phone===phone);if(e?.active){duplicates++;continue;}if(e){e.active=true;e.reason=reason;e.revision++;e.updatedAt=this.clock().toISOString();}else{e={id:randomUUID(),phone,reason,active:true,revision:1,createdAt:this.clock().toISOString(),updatedAt:this.clock().toISOString()};s.entries.push(e);}added++;this.event(s,'customer_blocked',{entryId:e.id,phone,reason});for(const orderId of new Set(s.holds.filter(h=>h.entryId===e.id).map(h=>h.orderId))){if(!this.database.prepare('SELECT id FROM orders WHERE id=?').get(orderId))continue;s.holds.push({orderId,entryId:e.id,entryRevision:e.revision,phone:e.phone,reason,createdAt:this.clock().toISOString(),releasedAt:null});this.event(s,'order_locked',{orderId,entryId:e.id,phone:e.phone,reason});}}});

    this.scan();return {...this.view(),added,duplicates};
  }
  unblock({entryId,revision,reason,confirmed}={}){
    if(confirmed!==true)throw fail('请人工确认解封');reason=clean(reason);
    this.change(s=>{const e=s.entries.find(v=>v.id===entryId);if(!e?.active||e.revision!==revision)throw fail('名单已改变，请刷新后重新核对');e.active=false;e.revision++;e.updatedAt=this.clock().toISOString();for(const h of s.holds)if(h.entryId===e.id&&!h.releasedAt){h.releasedAt=e.updatedAt;h.releaseReason=reason;this.event(s,'order_unlocked',{entryId:e.id,orderId:h.orderId,phone:e.phone,reason});}this.event(s,'customer_unblocked',{entryId:e.id,phone:e.phone,reason});});return this.view();
  }
}

// Enforce at service boundaries as well as the UI. Old report tokens must also
// pass the current blacklist before their contents can be saved or downloaded.
export function installCustomerRisk(app){
  const risk=app.customerRisk=new CustomerRisk(app.database,()=>app.now());
  const id=value=>typeof value==='string'?value.trim():'';
  const packageOrder=p=>id(p?.packageId)?app.database.prepare('SELECT order_id FROM packages WHERE id=?').get(id(p.packageId))?.order_id:null;
  const orderFor=p=>id(p?.orderId);
  for(const name of ['confirmOrder','confirmCustomerInformation','confirmReportReview','confirmReportItem','previewPackageTxt','updatePackageStatus','correctPackageStatus','editOrder','correctOrderStatus']){
    const original=app[name].bind(app);app[name]=function(p={}){const cancel=['cancelled_before_outbound','cancelled_after_outbound','refused','unreachable'].includes(id(p.status)),packageOperation=['updatePackageStatus','correctPackageStatus'].includes(name),actualOrder=packageOperation?packageOrder(p):name==='previewPackageTxt'?(orderFor(p)||packageOrder(p)):orderFor(p);if(!cancel||!['updatePackageStatus','correctPackageStatus','editOrder','correctOrderStatus'].includes(name))risk.assertOrder(actualOrder);return original(p);};
  }
  for(const name of ['updateRecipient','restoreRecipient','applyChatSuggestion']){const original=app[name].bind(app);app[name]=function(p={}){risk.checkOrder(orderFor(p));return original(p);};}
  const report=app.reportForSave.bind(app);app.reportForSave=token=>{const value=report(token);risk.assertOrder(value.orderId);return value;};
  const detail=app.detail.bind(app);app.detail=p=>{const value=detail(p);if(value){value.customerRisk=risk.inspect(value.id);if(value.customerRisk.blocked&&value.report){value.report.ready=false;value.report.blockingReasons=[...(value.report.blockingReasons||[]),value.customerRisk.message];}}return value;};
  const list=app.list.bind(app);app.list=p=>list(p).map(row=>{const customerRisk=risk.inspect(row.id);return {...row,customerRisk,needsReview:row.needsReview||customerRisk.blocked};});
  for(const name of ['commit','syncShopPlusApiOrders']){const original=app[name].bind(app);app[name]=(...args)=>{const value=original(...args);if(value?.then)return value.then(result=>{risk.scan();return result;});risk.scan();return value;};}
}
