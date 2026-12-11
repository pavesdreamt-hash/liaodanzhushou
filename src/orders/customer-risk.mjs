import {randomUUID} from 'node:crypto';
import {normalizeAssistantPhone} from './assistant-phone.mjs';
import {OrderRepository} from './order-repository.mjs';
import {effectiveRecipientOrder} from './order-recipient.mjs';

export const CUSTOMER_RISK_KEY='customer-risk-v1';
const fail=(message,code='CUSTOMER_RISK_INVALID')=>Object.assign(new Error(message),{code,stage:'客户黑名单'});
const clean=(v,max=500)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>max)throw fail('请填写有效的号码或原因');return v.trim();};
export function customerPhone(value,country=''){
  if(typeof value!=='string')return null;
  const raw=value.replace(/[٠-٩۰-۹]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)>=0?'٠١٢٣٤٥٦٧٨٩'.indexOf(c):'۰۱۲۳۴۵۶۷۸۹'.indexOf(c)));
  if(/^(?:\+|00)?\d[\d\s().-]*$/.test(raw.trim())){
    let digits=raw.replace(/\D/g,'');if(raw.trim().startsWith('00'))digits=digits.slice(2);
    if(/^9710[1-9]\d{8}$/.test(digits))return '971'+digits.slice(4);
  }
  return normalizeAssistantPhone(raw,country);
}
const prefixes=[['971',9,9],['966',9,9],['962',9,9],['968',8,8],['965',8,8],['974',8,8],['973',8,8],['880',10,10],['92',10,10],['91',10,10],['86',11,11],['63',10,10],['62',8,12],['44',10,10],['7',10,10],['1',10,10]];
export function phoneCore(value,country='',assumeInternational=false){
  if(typeof value!=='string')return null;
  const raw=value.normalize('NFKC').replace(/[٠-٩۰-۹]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)>=0?'٠١٢٣٤٥٦٧٨٩'.indexOf(c):'۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).trim();
  if(!/^(?:\+|00)?\d[\d\s().-]*$/.test(raw))return null;
  let digits=raw.replace(/\D/g,'');if(raw.startsWith('00'))digits=digits.slice(2);
  const trunkAfterCountry=/^9710[1-9]\d{8}$/.test(digits);if(trunkAfterCountry)digits='971'+digits.slice(4);
  const normalized=customerPhone(raw,country),barePrefix=prefixes.some(([code,min,max])=>code!=='1'&&code!=='86'&&code!=='62'&&digits.startsWith(code)&&digits.length-code.length>=min&&digits.length-code.length<=max);
  const hasPrefix=assumeInternational||raw.startsWith('+')||raw.startsWith('00')||Boolean(normalized)||trunkAfterCountry||barePrefix;
  if(normalized&&!trunkAfterCountry)digits=normalized;
  if(hasPrefix)for(const [code,min,max] of prefixes)if(digits.startsWith(code)){const core=digits.slice(code.length);if(core.length>=min&&core.length<=max)return core;}
  if(assumeInternational||raw.startsWith('+')||raw.startsWith('00'))return null;
  if(/^0[1-9]\d{7,10}$/.test(digits))digits=digits.slice(1);
  return /^[1-9]\d{7,11}$/.test(digits)?digits:null;
}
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
    }catch{throw fail('风险名单暂时无法读取，请检查或恢复有效的订单备份；原数据未清空','CUSTOMER_RISK_UNAVAILABLE');}
  }
  change(operation){
    const savepoint='risk_'+randomUUID().replaceAll('-','');this.database.exec('SAVEPOINT '+savepoint);
    try{const s=this.read(),value=operation(s);s.revision++;this.database.prepare('INSERT INTO app_preferences(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').run(CUSTOMER_RISK_KEY,JSON.stringify(s),this.clock().toISOString());this.database.exec('RELEASE '+savepoint);return value;}
    catch(e){this.database.exec('ROLLBACK TO '+savepoint);this.database.exec('RELEASE '+savepoint);throw e;}
  }
  event(s,type,values={}){s.events.push({id:randomUUID(),type,at:this.clock().toISOString(),...values});}
  phones(order){
    const repo=new OrderRepository(this.database),effective=effectiveRecipientOrder(order,repo.recipientOverrides(order.id));
    return [...new Set([[order.customer_phone,order.country],[order.billing_phone,order.billing_country||order.country],[effective.customer_phone,effective.country]].map(([p,c])=>phoneCore(p,c)).filter(Boolean))];
  }
  checkOrder(orderId){
    orderId=typeof orderId==='string'?orderId.trim():'';
    if(!orderId)return {flagged:false,matches:[]};
    const order=this.database.prepare('SELECT * FROM orders WHERE id=?').get(orderId);if(!order)return {flagged:false,matches:[]};
    const phones=this.phones(order),matches=this.read().entries.filter(e=>e.active&&phones.includes(phoneCore(e.phone,'',true))).map(e=>({entryId:e.id,phone:'+'+e.phone,reason:e.reason,hitAt:this.clock().toISOString()}));
    return {flagged:matches.length>0,matches,message:matches.length?'高风险提示：订单电话号码命中客户风险名单，请人工核对':null};
  }
  inspect(orderId){try{return this.checkOrder(orderId);}catch(error){return {flagged:false,matches:[],unavailable:true,message:error.message};}}
  scan(){return this.database.prepare('SELECT id FROM orders').all().map(({id})=>({id,risk:this.checkOrder(id)}));}
  view(){const s=this.read(),hits=this.scan();return {revision:s.revision,entries:s.entries.map(e=>({...e,phone:'+'+e.phone,matchedOrders:hits.filter(h=>h.risk.matches.some(m=>m.entryId===e.id)).length})),matchedOrders:hits.filter(h=>h.risk.flagged).length,events:s.events.slice(-100).reverse()};}
  add({phones,country='',reason,confirmed}={}){
    if(confirmed!==true)throw fail('请人工确认加入黑名单');reason=clean(reason);const lines=clean(phones,200000).split(/\r?\n|[,，;；\t]/).map(v=>v.trim()).filter(Boolean);if(lines.length>5000)throw fail('每次最多导入5000个号码');
    const numbers=lines.map(p=>customerPhone(p,country));const bad=numbers.flatMap((p,i)=>p&&phoneCore(p,'',true)?[]:[i+1]);if(bad.length)throw fail(`第 ${bad.slice(0,10).join('、')} 项号码无法确定国家区号或核心号码，请核对号码格式；本批未保存`);
    let added=0,duplicates=0;this.change(s=>{const seen=new Set();for(const phone of numbers){const core=phoneCore(phone,'',true);if(seen.has(core)){duplicates++;continue;}seen.add(core);let e=s.entries.find(v=>phoneCore(v.phone,'',true)===core);if(e?.active){duplicates++;continue;}if(e){e.active=true;e.phone=phone;e.reason=reason;e.revision++;e.updatedAt=this.clock().toISOString();}else{e={id:randomUUID(),phone,reason,active:true,revision:1,createdAt:this.clock().toISOString(),updatedAt:this.clock().toISOString()};s.entries.push(e);}added++;this.event(s,'customer_blocked',{entryId:e.id,phone,reason});}});
    return {...this.view(),added,duplicates};
  }
  unblock({entryId,revision,reason,confirmed}={}){
    if(confirmed!==true)throw fail('请人工确认解封');reason=clean(reason);
    this.change(s=>{const e=s.entries.find(v=>v.id===entryId);if(!e?.active||e.revision!==revision)throw fail('名单已改变，请刷新后重新核对');e.active=false;e.revision++;e.updatedAt=this.clock().toISOString();for(const h of s.holds)if(h.entryId===e.id&&!h.releasedAt){h.releasedAt=e.updatedAt;h.releaseReason=reason;}this.event(s,'customer_unblocked',{entryId:e.id,phone:e.phone,reason});});return this.view();
  }
}

export function installCustomerRisk(app){
  const risk=app.customerRisk=new CustomerRisk(app.database,()=>app.now());
  const detail=app.detail.bind(app);app.detail=p=>{const value=detail(p);if(value)value.customerRisk=risk.inspect(value.id);return value;};
  const list=app.list.bind(app);app.list=p=>list(p).map(row=>{const customerRisk=risk.inspect(row.id);return {...row,customerRisk,needsReview:row.needsReview||customerRisk.flagged};});
}
