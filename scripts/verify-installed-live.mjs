import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {_electron as electron} from 'playwright-core';
const installed='/Applications/聊单助手.app',out=path.resolve('artifacts/in-app-update-4.2.4');await mkdir(out,{recursive:true});const rounds=[];
for(let round=1;round<=3;round++){
  let application;try{
    application=await electron.launch({executablePath:path.join(installed,'Contents/MacOS/聊单助手'),env:{...process.env,NODE_ENV:'production'}});
    const page=await application.firstWindow({timeout:45000});await page.waitForLoadState('domcontentloaded');const frame=page.frameLocator('iframe.confirmed-frame');await frame.getByRole('button',{name:'检查软件更新',exact:true}).waitFor({timeout:30000});
    const result=await page.evaluate(async()=>{
      const api=window.inventoryApp;const [update,orders,shopplus,settings]=await Promise.all([api.softwareUpdate.status(),api.orders.summary(),api.orders.shopPlusStatus(),api.assistantSettings.get()]);
      return {update:update.ok?{version:update.data.currentVersion,path:update.data.installedPath}:update,orders:orders.ok?orders.data:orders,shopplus:shopplus.ok?{configured:shopplus.data.configured,testStatus:shopplus.data.test?.status}:shopplus,settingsReadable:settings.ok};
    });
    assert.equal(result.update.version,'4.2.4');assert.equal(result.update.path,installed);assert.ok(Number.isSafeInteger(result.orders.total));assert.equal(result.shopplus.configured,true);assert.equal(result.settingsReadable,true);
    // Use the installed module and macOS secure storage; only return counts/status, never credentials.
    const remote=await application.evaluate(async({app,safeStorage})=>{
      const require=process.getBuiltinModule('module').createRequire(app.getAppPath()+'/package.json');
      const {ShopPlusConnection}=require('./src/orders/shopplus-api.mjs'),{asyncSecretStorage}=require('./src/core/async-secret-storage.mjs');
      const connection=new ShopPlusConnection({userDataPath:app.getPath('userData'),safeStorage:asyncSecretStorage(safeStorage),promptCredential:async()=>null});
      const response=await connection.request('Order.list',{limit:1,page:1,orderStatus:-2},{timeoutMs:25000});return {readOnly:true,success:true,returnedOrders:Array.isArray(response.orders)?response.orders.length:0};
    });
    assert.equal(remote.success,true);await frame.getByRole('button',{name:'检查软件更新',exact:true}).click();await frame.locator('[data-update-check]').click();await frame.locator('[data-update-status]').filter({hasText:'最新正式版'}).waitFor({timeout:15000});
    if(round===3){await page.screenshot({path:path.join(out,'installed-live-update.png')});await page.setViewportSize({width:820,height:640});await page.screenshot({path:path.join(out,'installed-live-narrow.png')});}
    rounds.push({round,result:'PASS',...result,remote});console.log(JSON.stringify({round,result:'PASS',orders:result.orders.total,shopplusRead:remote.success}));
  }catch(error){rounds.push({round,result:'FAIL',error:error.message});throw error;}
  finally{await application?.close();await writeFile(path.join(out,'installed-live-three-rounds.json'),JSON.stringify({rounds,mutatingRemoteCalls:0},null,2));}
}
assert.equal(new Set(rounds.map(r=>r.orders.total)).size,1,'三轮重开后订单数量不一致');
