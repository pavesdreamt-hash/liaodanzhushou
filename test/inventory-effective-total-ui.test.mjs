import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {chromium} from 'playwright-core';
import {taskActionsFixture} from './fixtures/task-actions.mjs';
import {LocalProducts} from '../src/inventory/local-products.mjs';
import {UnifiedInventory} from '../src/inventory/unified-inventory.mjs';
import {createInventoryPageView} from '../src/inventory/page-view.mjs';
import {LocalWebServer} from '../src/local-web-server.mjs';

test('实际browser 当前有效商品总数排除仅网站历史归档，全部记录仍可查看',{timeout:60000},async()=>{
  const f=await taskActionsFixture(),local=new LocalProducts({directory:path.join(f.dir,'orders/local-products'),sourceRows:async()=>(await f.store.read()).latestCollection.products,encodeImage:async bytes=>({bytes,width:1,height:1})});
  const archived={remoteProductId:'9900',productNumber:'ARCHIVE-9900',sourceName:'历史归档商品',name:'历史归档商品',publishStatus:0,stockKnown:true,stockQuantity:10,variants:[]},baseSnapshot=f.service.snapshot.bind(f.service);
  f.service.snapshot=async()=>{const data=await baseSnapshot();data.records.push(archived);return data;};
  const catalogView=await f.catalog.getView({includeImages:false});catalogView.archivedProducts=[...(catalogView.archivedProducts||[]),archived];
  f.catalog.getView=async()=>structuredClone(catalogView);
  let server,browser;
  try{
    const unified=new UnifiedInventory({batch:f.service,catalog:f.catalog,localProducts:local}),view=createInventoryPageView({catalog:f.catalog,batch:f.service,store:f.store,pendingFile:f.orchestrator.pendingFile,sourceChanges:(...args)=>f.orchestrator.sourceChanges(...args),workflow:{view:async()=>({})},connection:{status:async()=>({})},unified});
    server=new LocalWebServer({rendererDirectory:path.resolve('renderer'),sourceDirectory:path.resolve('src'),localProductMediaDirectory:local.mediaDirectory,dispatch:async(channel,payload)=>{try{let data;if(channel==='orders:shopplus-product-catalog')data=await view(payload);else if(channel==='app:status')data={google:{connected:false},source:{},target:{}};else throw Error('未提供 '+channel);return {ok:true,data};}catch(error){return {ok:false,error:{message:error.message}};}}});
    const url=new URL(await server.start());url.searchParams.set('page','inventory');browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:1280,height:820},serviceWorkers:'block'});await context.route('**/*',route=>new URL(route.request().url()).origin===url.origin?route.continue():route.abort());const page=await context.newPage();page.setDefaultTimeout(10000);await page.goto(url.href);const frame=page.frameLocator('iframe.confirmed-frame');await frame.locator('#ui011-inventory[data-inventory-phase=ready]').waitFor();
    assert.match(await frame.locator('.stat-label').first().textContent(),/当前有效商品总数/);assert.equal(await frame.locator('#ui011-total').textContent(),'6');assert.equal(await frame.locator('#ui011-status').inputValue(),'active');assert.match(await frame.locator('#ui011-stat-total').textContent(),/来源 6 · 本机 0 · 网站当前 1 · 历史归档 2 不计/);assert.match(await frame.locator('#ui011-result-count').textContent(),/共 6 件 · 全部 7 件/);
    await frame.locator('#ui011-status').selectOption('all');await frame.locator('#ui011-search').fill('历史归档商品');assert.equal(await frame.locator('#ui011-rows tr').count(),1);assert.match(await frame.locator('#ui011-rows tr').textContent(),/历史归档商品/);
  }finally{await browser?.close();server?.close();await f.cleanup();}
});
