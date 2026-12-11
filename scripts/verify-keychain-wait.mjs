import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,cp,rm,mkdtemp} from 'node:fs/promises';
import {once} from 'node:events';
import os from 'node:os';
import path from 'node:path';
import {_electron as electron,chromium} from 'playwright-core';
import {taskActionsFixture} from '../test/fixtures/task-actions.mjs';
import {hashFile} from '../src/core/software-update.mjs';
const out=path.resolve('artifacts/in-app-update-4.2.4'),dir=await mkdtemp(path.join(os.tmpdir(),'liaodan-keychain-wait-')),data=path.join(dir,'data'),urlFile=path.join(dir,'url'),fixtureFile=path.join(dir,'fixture.json'),fixture=await taskActionsFixture(),rounds=[];
let application,browser;const logs=[];
const api=async(url,channel)=>{const u=new URL(url),r=await fetch(u.origin+'/api/'+encodeURIComponent(channel),{method:'POST',headers:{'content-type':'application/json',origin:u.origin,referer:url,'x-app-token':u.searchParams.get('token')},body:'null',signal:AbortSignal.timeout(4000)});return r.json();};
try{
  await mkdir(out,{recursive:true});await cp(fixture.dir,data,{recursive:true});await mkdir(path.join(data,'config'),{recursive:true});const shop=path.join(data,'config/shopplus-api.enc');await writeFile(shop,JSON.stringify({version:1,appKey:'fictional-app-key',secret:'fictional-secret',test:null}));const shopHash=await hashFile(shop),inventoryHash=await hashFile(path.join(data,'state/local-inventory.json'));
  browser=await chromium.launch({headless:true});
  for(let round=1;round<=3;round++){
    const pending=round<3;await writeFile(fixtureFile,JSON.stringify({key:null,nativeWait:pending}));await rm(urlFile,{force:true});
    application=await electron.launch({executablePath:path.resolve(process.env.LIAODAN_TEST_APP||'dist/聊单助手.app','Contents/MacOS/聊单助手'),args:[`--orders-test-user-data=${data}`,`--isolated-user-data=${data}`,'--orders-test-browser-workspace',`--orders-test-browser-url-file=${urlFile}`,`--orders-test-settings=${fixtureFile}`],env:{...process.env,NODE_ENV:'test'},timeout:30000});
    const child=application.process();child.stderr.on('data',b=>logs.push(String(b)));let url='';for(let i=0;i<200&&!url;i++){url=await readFile(urlFile,'utf8').catch(()=>'');if(!url)await new Promise(r=>setTimeout(r,100));}assert.ok(url);
    const recheck=await api(url,'assistant-settings:recheck'),shopState=await api(url,'orders:shopplus-status');
    if(pending){assert.equal(recheck.error?.code,'AI_SECURE_STORAGE_PENDING');assert.equal(shopState.error?.code,'SHOPPLUS_SECURE_STORAGE_PENDING');assert.doesNotMatch(shopState.error.message,/损坏/);}else{assert.equal(recheck.ok,true);assert.equal(shopState.data.configured,true);}
    const started=Date.now(),summary=await api(url,'orders:summary');assert.equal(summary.ok,true);assert.ok(Date.now()-started<2000,'local order API blocked by native authorization');
    const page=await browser.newPage({viewport:{width:1280,height:850}});await page.route('**/*',route=>['127.0.0.1','localhost'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort());const view=new URL(url);view.searchParams.set('page','settings');await page.goto(view.href);const frame=page.frameLocator('iframe');const button=frame.getByRole('button',{name:'重新检查安全存储',exact:true});await button.waitFor();await button.click();await frame.locator('#u36-ai-recheck:not([disabled])').waitFor();assert.equal(await button.isEnabled(),true);await page.screenshot({path:path.join(out,`keychain-round${round}.png`)});await page.close();
    const closed=once(child,'exit'),quitStarted=Date.now();await application.evaluate(({app})=>app.quit()).catch(error=>{if(!/closed|destroyed/i.test(error.message))throw error;});const [code]=await Promise.race([closed,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('safe quit hung')),8000);timer.unref();})]);assert.equal(code,0);application=null;assert.ok(Date.now()-quitStarted<8000);
    assert.equal(await hashFile(shop),shopHash);assert.equal(await hashFile(path.join(data,'state/local-inventory.json')),inventoryHash);rounds.push({round,result:'PASS',scenario:pending?'native authorization remains pending':'reopened with authorized fictional backend',localOrdersResponsive:true,settingsRetryEnabled:true,safeQuit:true,filesPreserved:true,realKeychainAccess:false});console.log(`KEYCHAIN ROUND ${round} PASS`);
  }
  await writeFile(path.join(out,'keychain-three-rounds.json'),JSON.stringify({result:'PASS',rounds,productionDataTouched:false},null,2));
}finally{
  await browser?.close();if(application)application.process().kill('SIGKILL');await writeFile(path.join(out,'keychain-three-rounds-startup.log'),logs.join(''));await fixture.cleanup();await rm(dir,{recursive:true,force:true});
}
