import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
const out=path.resolve('artifacts/in-app-update-4.2.4'),base='/Users/apple/Library/Application Support/Liaodan Assistant Live',origin='http://127.0.0.1:43877',token=(await readFile(path.join(base,'local-web-token'),'utf8')).trim();
const api=async(channel,timeoutMs=26000)=>{const r=await fetch(origin+'/api/'+encodeURIComponent(channel),{method:'POST',headers:{'content-type':'application/json',origin,referer:origin+'/?token='+token,'x-app-token':token},body:'null',signal:AbortSignal.timeout(timeoutMs)});return r.json();};
let update;for(let i=0;i<100;i++){try{update=await api('app:update-status',1000);if(update.ok)break;}catch{}await new Promise(r=>setTimeout(r,200));}assert.equal(update?.data?.installedPath,'/Applications/聊单助手.app');assert.equal(update.data.currentVersion,'4.2.4');
const credentials=Promise.all([api('assistant-settings:get'),api('orders:shopplus-status')]),local=[];
for(let round=1;round<=3;round++){const started=Date.now(),orders=await api('orders:summary',2000);assert.equal(orders.ok,true);assert.ok(Number.isSafeInteger(orders.data.total));local.push({round,totalOrders:orders.data.total,elapsedMs:Date.now()-started});await new Promise(r=>setTimeout(r,250));}
const [ai,shop]=await credentials;const result={localStartupAndResponsiveness:'PASS',installedPath:update.data.installedPath,version:update.data.currentVersion,pid:update.data.pid,localChecks:local,credentials:{ai:{readable:ai.ok,code:ai.error?.code},shopPlus:{readable:shop.ok,configured:shop.ok?shop.data.configured:undefined,code:shop.error?.code}},externalConnectionAudit:ai.ok&&shop.ok?'credentials readable; remote calls not performed':'BLOCKED: macOS authorization not completed',remoteBusinessWrites:0};
await writeFile(path.join(out,'installed-keychain-fix.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
