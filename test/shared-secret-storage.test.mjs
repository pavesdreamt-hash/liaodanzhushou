import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {asyncSecretStorage} from '../src/core/async-secret-storage.mjs';
import {DesktopOAuth} from '../src/google/oauth.mjs';
import {ShopPlusConnection} from '../src/orders/shopplus-api.mjs';

async function fixture(t){
  const base=await mkdtemp(path.join(os.tmpdir(),'shared-keychain-'));t.after(()=>rm(base,{recursive:true,force:true}));
  await mkdir(path.join(base,'state'));await mkdir(path.join(base,'config'));
  await writeFile(path.join(base,'google-oauth.json'),JSON.stringify({installed:{client_id:'fictional.apps.googleusercontent.com',client_secret:'fictional'}}));
  const token=path.join(base,'state/google-refresh-token.enc');await writeFile(token,Buffer.from('fictional-refresh-token').toString('base64'));
  const shop=path.join(base,'config/shopplus-api.enc');await writeFile(shop,JSON.stringify({version:1,appKey:'fictional-app-key',secret:'fictional-secret',test:null}));
  return {base,token,shop};
}
const oauth=(base,storage)=>new DesktopOAuth({paths:{base,state:path.join(base,'state')},safeStorage:storage,oauthClientFactory:()=>({credentials:{},setCredentials(v){this.credentials=v;},on(){}})});

test('Google and ShopPlus share one pending native authorization without overwriting files',async t=>{
  const f=await fixture(t);let calls=0;const store=asyncSecretStorage({isAsyncEncryptionAvailable:()=>{calls++;return new Promise(()=>{});}},{timeoutMs:15});
  const before=await Promise.all([readFile(f.token),readFile(f.shop)]),google=oauth(f.base,store),shop=new ShopPlusConnection({userDataPath:f.base,safeStorage:store,promptCredential:async()=>null});
  await Promise.all([assert.rejects(google.authClient(),e=>e.code==='AI_SECURE_STORAGE_PENDING'),assert.rejects(shop.status(),e=>e.code==='SHOPPLUS_SECURE_STORAGE_PENDING'&&!e.message.includes('损坏'))]);
  await assert.rejects(shop.status(),e=>e.code==='SHOPPLUS_SECURE_STORAGE_PENDING');assert.equal(calls,1);assert.equal(store.hasPending(),true);
  assert.deepEqual(await Promise.all([readFile(f.token),readFile(f.shop)]),before);
});

test('a timed-out decrypt is reused and recovers after authorization succeeds',async t=>{
  const f=await fixture(t);let resolve,calls=0;const store=asyncSecretStorage({isAsyncEncryptionAvailable:async()=>true,decryptStringAsync:bytes=>{calls++;return new Promise(r=>{resolve=()=>r({result:bytes.toString()});});}},{timeoutMs:15});
  const shop=new ShopPlusConnection({userDataPath:f.base,safeStorage:store,promptCredential:async()=>null});const before=await readFile(f.shop);
  await assert.rejects(shop.status(),e=>e.code==='SHOPPLUS_SECURE_STORAGE_PENDING');await assert.rejects(shop.status(),e=>e.code==='SHOPPLUS_SECURE_STORAGE_PENDING');assert.equal(calls,1);
  resolve();await new Promise(r=>setImmediate(r));assert.equal(store.hasPending(),false);assert.equal((await shop.status()).configured,true);assert.equal(calls,1);assert.deepEqual(await readFile(f.shop),before);
});

test('Google awaits async decrypt and encryption, preserving the saved token on failure',async t=>{
  const f=await fixture(t),store=asyncSecretStorage({isAsyncEncryptionAvailable:async()=>true,decryptStringAsync:async b=>({result:b.toString()}),encryptStringAsync:async s=>Buffer.from(s)}),google=oauth(f.base,store);
  assert.equal((await google.authClient()).credentials.refresh_token,'fictional-refresh-token');await google.saveRefreshToken('fictional-new-refresh');assert.equal(Buffer.from(await readFile(f.token,'utf8'),'base64').toString(),'fictional-new-refresh');
  const before=await readFile(f.token);google.safeStorage={isEncryptionAvailable:async()=>true,encryptString:async()=>{throw Error('denied');}};await assert.rejects(google.saveRefreshToken('do-not-write'));assert.deepEqual(await readFile(f.token),before);
});

test('denial clears the pending request and permits an explicit retry',async()=>{
  let calls=0;const store=asyncSecretStorage({isAsyncEncryptionAvailable:async()=>{if(++calls===1)throw Error('denied');return true;}});
  await assert.rejects(store.isEncryptionAvailable());assert.equal(store.hasPending(),false);assert.equal(await store.isEncryptionAvailable(),true);assert.equal(calls,2);
});
