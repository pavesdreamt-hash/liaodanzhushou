import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openOrderDatabase} from '../src/orders/database.mjs';
import {OrderAppService} from '../src/orders/order-app-service.mjs';
import {OrderRepository} from '../src/orders/order-repository.mjs';
import {OrderService} from '../src/orders/order-service.mjs';
import {CustomerRisk,CUSTOMER_RISK_KEY,phoneCore} from '../src/orders/customer-risk.mjs';
import {createVerifiedBackup,validateOrderDatabaseFile} from '../src/orders/order-data-protection.mjs';

async function fixture(t){
  const dir=await mkdtemp(path.join(os.tmpdir(),'customer-risk-warning-'));
  const db=await openOrderDatabase({userDataPath:dir});
  const app=new OrderAppService({database:db,userDataPath:dir});
  const service=new OrderService(new OrderRepository(db));
  t.after(async()=>{db.close();await rm(dir,{recursive:true,force:true});});
  const order=(phone='+971500000001',country='United Arab Emirates')=>service.createOrder({source:'manual',shopplus_order_no:'FICTIONAL-'+Math.random(),currency:'AED',customer_full_name:'Fictional Risk Test',customer_phone:phone,country,city:'Dubai',street:'Fictional Street',residence:'Fictional Building',order_total:'100.00',product_total:'100.00',discount_amount:'0',items:[{sku_code:'YB01',product_name_snapshot:'Fictional',quantity:1,unit_list_price:'100.00',unit_actual_price:'100.00',unit_cost_snapshot:'10.00',cost_source:'fictional'}]});
  const add=phones=>app.customerRisk.add({phones,country:'AE',reason:'虚构测试名单',confirmed:true});
  return {dir,db,app,order,add};
}

test('compares the entire core number across UAE country and trunk formats',()=>{
  for(const value of ['+971 50 000 0001','971500000001','00971500000001','+9710500000001','9710500000001','0500000001','500000001','+٩٧١٥٠٠٠٠٠٠٠١'])assert.equal(phoneCore(value,'AE'),'500000001');
  assert.equal(phoneCore('0500000001'),'500000001');
  assert.equal(phoneCore('+92 333 0000001'),'3330000001');
  assert.equal(phoneCore('+962790000001'),'790000001');
  assert.equal(phoneCore('962790000001'),'790000001');
  assert.equal(phoneCore('+7 9000000001'),'9000000001');
  assert.equal(phoneCore('79000000001'),'9000000001');
  assert.equal(phoneCore('12345678901'),'12345678901');
  assert.notEqual(phoneCore('12345678901'),phoneCore('+1 2345678901'));
  for(const value of ['50000001','5000000019','9715000000019','not-a-phone'])assert.notEqual(phoneCore(value,'AE'),'500000001');
});

test('invalid batches remain atomic and duplicate cores merge',async t=>{
  const f=await fixture(t);assert.throws(()=>f.add('500000001\ninvalid'),/未保存/);
  assert.throws(()=>f.add('+972501234567'),/未保存/);
  assert.equal(f.app.customerRisk.view().entries.length,0);
  assert.throws(()=>f.app.customerRisk.add({phones:'500000001',reason:'x'}),/人工确认/);
  const result=f.add('500000001\n+971500000001\n00971500000001');
  assert.equal(result.added,1);assert.equal(result.duplicates,2);assert.equal(result.entries.length,1);
  assert.equal(f.add('0500000001').duplicates,1);
  assert.equal(f.add('9710500000001').duplicates,1);
});

test('an explicitly prefixed non-UAE number matches the same full national core',async t=>{
  const f=await fixture(t),one=f.order('3330000001','Pakistan');
  f.add('+92 333 0000001');
  assert.equal(f.app.detail({id:one.id}).customerRisk.flagged,true);
  assert.equal(f.app.customerRisk.view().matchedOrders,1);
});

test('Jordan and Russia country prefixes import and match',async t=>{
  const f=await fixture(t),jordan=f.order('+962790000001','Jordan'),russia=f.order('+79000000001','Russia');
  assert.equal(f.add('+962790000001\n+7 9000000001').added,2);
  assert.equal(f.app.detail({id:jordan.id}).customerRisk.flagged,true);
  assert.equal(f.app.detail({id:russia.id}).customerRisk.flagged,true);
});

test('a flagged order stays visible and can be confirmed and shipped',async t=>{
  const f=await fixture(t),one=f.order(),other=f.order('+971500000002');f.add('500000001');
  assert.equal(f.app.detail({id:one.id}).customerRisk.flagged,true);
  assert.equal(f.app.list({}).find(r=>r.id===one.id).needsReview,true);
  assert.equal(f.app.customerRisk.view().matchedOrders,1);
  assert.equal(f.app.detail({id:other.id}).customerRisk.flagged,false);
  assert.equal(f.app.confirmOrder({orderId:one.id,note:'虚构客户确认'}).confirmed,true);
  const parcel=new OrderRepository(f.db).getOrder(one.id).packages[0];
  const updated=f.app.updatePackageStatus({packageId:parcel.id,status:'outbound_processing',note:'虚构测试'});
  assert.equal(updated.packages[0].status,'outbound_processing');
  assert.equal(updated.customerRisk.flagged,true);
});

test('original, billing and effective recipient phone can trigger warning without a hold',async t=>{
  const f=await fixture(t),one=f.order(),two=f.order('+971500000002');f.add('500000001');
  f.app.updateRecipient({orderId:one.id,field:'phone',value:'+971500000009',reason:'虚构更正'});
  assert.equal(f.app.detail({id:one.id}).customerRisk.flagged,true);
  f.db.prepare('UPDATE orders SET billing_phone=?,billing_country=? WHERE id=?').run('0500000001','AE',two.id);
  assert.equal(f.app.detail({id:two.id}).customerRisk.flagged,true);
  assert.equal(f.app.customerRisk.read().holds.length,0);
  f.db.prepare('UPDATE orders SET customer_phone=?,billing_phone=NULL WHERE id=?').run('+971500000009',two.id);
  assert.equal(f.app.detail({id:two.id}).customerRisk.flagged,false);
});

test('manual removal needs reason and stops future warnings',async t=>{
  const f=await fixture(t),one=f.order();f.add('500000001');const entry=f.app.customerRisk.view().entries[0];
  assert.throws(()=>f.app.customerRisk.unblock({entryId:entry.id,revision:entry.revision,confirmed:true}),/填写/);
  assert.throws(()=>f.app.customerRisk.unblock({entryId:entry.id,revision:999,reason:'虚构核对',confirmed:true}),/刷新/);
  f.app.customerRisk.unblock({entryId:entry.id,revision:entry.revision,reason:'虚构人工核实',confirmed:true});
  assert.equal(f.app.detail({id:one.id}).customerRisk.flagged,false);
  assert.equal(f.app.customerRisk.view().matchedOrders,0);
  assert.ok(f.app.customerRisk.view().events.some(e=>e.type==='customer_unblocked'));
});

test('older persistent holds are ignored after upgrading to warning only',async t=>{
  const f=await fixture(t),one=f.order();f.add('500000001');
  const state=f.app.customerRisk.read(),entry=state.entries[0];state.holds.push({orderId:one.id,entryId:entry.id,entryRevision:entry.revision,phone:entry.phone,reason:'旧版记录',createdAt:new Date().toISOString(),releasedAt:null});
  f.db.prepare('UPDATE app_preferences SET value=? WHERE key=?').run(JSON.stringify(state),CUSTOMER_RISK_KEY);
  assert.equal(f.app.detail({id:one.id}).customerRisk.flagged,true);
  assert.equal(f.app.confirmOrder({orderId:one.id,note:'虚构旧记录'}).confirmed,true);
  f.db.prepare('UPDATE orders SET customer_phone=? WHERE id=?').run('+971500000009',one.id);
  assert.equal(f.app.detail({id:one.id}).customerRisk.flagged,false);
});

test('new service and verified order backup retain the risk list',async t=>{
  const f=await fixture(t),one=f.order();f.add('500000001');
  assert.equal(new CustomerRisk(f.db).inspect(one.id).flagged,true);
  const file=path.join(f.dir,'risk-backup.sqlite');await createVerifiedBackup(f.db,file);
  assert.equal(validateOrderDatabaseFile(file).valid,true);
  const backup=new DatabaseSync(file);try{assert.equal(new CustomerRisk(backup).inspect(one.id).flagged,true);}finally{backup.close();}
});

test('unreadable list shows unavailable warning without stopping normal order work',async t=>{
  const f=await fixture(t),one=f.order();f.db.prepare('INSERT INTO app_preferences(key,value,updated_at) VALUES(?,?,?)').run(CUSTOMER_RISK_KEY,'not-json',new Date().toISOString());
  assert.equal(f.app.detail({id:one.id}).customerRisk.unavailable,true);
  assert.equal(f.app.confirmOrder({orderId:one.id,note:'虚构正常确认'}).confirmed,true);
  assert.equal(f.db.prepare('SELECT value FROM app_preferences WHERE key=?').get(CUSTOMER_RISK_KEY).value,'not-json');
});

test('ShopPlus imported orders are flagged without rejecting the sync batch',async t=>{
  const f=await fixture(t);f.add('500000001');
  const raw={id:'fictional-api-id',orderNo:'FICTIONAL-RISK-API',currency:'AED',createTime:'2026-12-11 10:00:00',phone:'0500000001',payTotalAmount:'100.00',payItemAmount:'100.00',itemsAmount:'100.00',discountsAmount:'0.00',orderShipping:{payShipAmount:'0.00'},shippingAddress:{firstName:'Fictional',lastName:'Risk',phone:'0500000001',country:'United Arab Emirates',city:'Dubai',address1:'Fictional Street',address2:'Fictional Residence'},orderItems:[{id:'fictional-item-id',title:'YB01 Fictional',quantity:1,skuCode:'YB01',saleAmount:'100.00',payAmount:'100.00',variantPrice:'100.00'}]};
  assert.equal((await f.app.syncShopPlusApiOrders({orders:[raw]})).imported,1);
  const row=f.app.list({})[0];assert.equal(row.customerRisk.flagged,true);
  assert.equal((await f.app.syncShopPlusApiOrders({orders:[raw]})).existing,1);
});
