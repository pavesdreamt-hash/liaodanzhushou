import test from 'node:test';
import assert from 'node:assert/strict';
import {openOrderDatabase} from '../src/orders/database.mjs';
import {OrderAppService} from '../src/orders/order-app-service.mjs';

test('投流逐笔费用只计一次，重复批次更新与撤销回写利润',async t=>{
 const database=await openOrderDatabase({databaseFile:':memory:'});t.after(()=>database.close());
 const app=new OrderAppService({database,clock:()=>new Date('2026-12-11T10:00:00Z')});
 app.saveDailyCosts({day:'2026-12-11',adUsd:'5',usdCnyRate:'7',accountCostCny:'0'});
 let state=app.trafficState();
 state=app.saveTrafficState({revision:state.revision,records:[
   {k:'spend',date:'2026-12-11',accountId:'a1',adId:'ad1',amount:10},
   {k:'account',date:'2026-12-11',name:'测试账号',amount:5},
   {k:'card',date:'2026-12-11',cardNumber:1,amount:100,fee:2}
 ],accountEvents:[]});
 let row=app.profitDashboard({}).rows.find(r=>r.day==='2026-12-11');
 assert.equal(row.adUsdCents,1500);assert.equal(row.adCostCnyFen,10500);assert.equal(row.accountCostCnyFen,4900);assert.equal(row.realProfitCnyFen,-15400);
 assert.throws(()=>app.saveTrafficState({revision:0,records:[]}),/已更新/);
 state=app.saveTrafficState({revision:state.revision,records:[
   {k:'spend',date:'2026-12-11',accountId:'a1',adId:'ad1',amount:12},
   {k:'account',date:'2026-12-11',name:'测试账号',amount:5},
   {k:'card',date:'2026-12-11',cardNumber:1,amount:100,fee:2,voided:true}
 ],accountEvents:[]});
 row=app.profitDashboard({}).rows.find(r=>r.day==='2026-12-11');
 assert.equal(row.adUsdCents,1700);assert.equal(row.accountCostCnyFen,3500);assert.equal(row.realProfitCnyFen,-15400);
 assert.equal(new OrderAppService({database}).trafficState().revision,state.revision);
});

test('买号费用保留原币，人民币和已折算的外币金额只计入一次', async t => {
  const database = await openOrderDatabase({databaseFile: ':memory:'});
  t.after(() => database.close());
  const service = new OrderAppService({database});
  const day = '2026-12-11';
  const purchase = {k: 'account', date: day, amount: 10};
  assert.throws(() => service.saveTrafficState({revision: 0, records: [{...purchase, currency: 'AED'}]}), /折合人民币/);
  service.saveTrafficState({revision: 0, records: [
    purchase, {...purchase, currency: 'USD'}, {...purchase, currency: 'CNY'},
    {...purchase, currency: 'AED', paidCny: 19.35}
  ]});
  for (const rate of [7, 8]) {
    service.saveDailyCosts({day, adUsd: '0', usdCnyRate: String(rate), accountCostCny: '3'});
    const row = service.profitDashboard({}).rows[0];
    assert.equal(row.accountCostCnyFen, 2000 * rate + 1000 + 1935 + 300);
    assert.equal(row.manualAccountCnyFen, 300);
  }
});
