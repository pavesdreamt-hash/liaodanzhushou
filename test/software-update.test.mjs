import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {verifyRelease,SoftwareUpdate,UPDATE_APP_ID,validateArchiveListing} from '../src/core/software-update.mjs';
const keys=generateKeyPairSync('ed25519'),context={version:'4.2.4',schemaVersion:26,arch:'x64'};
const release={protocol:1,appId:UPDATE_APP_ID,platform:'darwin',arch:'x64',version:'4.2.5',minVersion:'4.2.4',schemaVersion:26,packageFile:'聊单助手-4.2.5.zip',sha256:'a'.repeat(64),size:100,notes:'测试'};
const signed=r=>({release:r,signature:sign(null,Buffer.from(JSON.stringify(r)),keys.privateKey).toString('base64')});
test('macOS旧版unzip显示的中文乱码不影响路径防护',()=>{validateArchiveListing('�??�??.app/\n�??�??.app/Contents/Info.plist\n');assert.throws(()=>validateArchiveListing('app.app/\napp.app/../escape\n'));assert.throws(()=>validateArchiveListing('app.app/\nother.app/Contents/Info.plist\n'));assert.throws(()=>validateArchiveListing('/app.app/Contents/Info.plist\n'));});
test('可信更新接受版本和数据结构相容的包',()=>assert.equal(verifyRelease(signed(release),keys.publicKey,context).version,'4.2.5'));
test('签名说明任何字段篡改都拒绝',()=>{const m=signed(release);m.release={...release,notes:'被篡改'};assert.throws(()=>verifyRelease(m,keys.publicKey,context),/签名无效/);});
test('其它公钥签名不能成为更新来源',()=>assert.throws(()=>verifyRelease(signed(release),generateKeyPairSync('ed25519').publicKey,context),/签名无效/));
for(const [label,change] of Object.entries({路径穿越:{packageFile:'../app.zip'},其它应用:{appId:'other.app'},其它架构:{arch:'arm64'},数据库不兼容:{schemaVersion:27},旧版不支持:{minVersion:'4.2.5'},协议不兼容:{protocol:2},无效版本:{version:'4.2.11'}}))test(label+'被拒绝',()=>assert.throws(()=>verifyRelease(signed({...release,...change}),keys.publicKey,context)));
test('首次未发布显示真实空通道；同版不重复安装；陈旧确认被拒绝',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'liaodan-update-unit-'));try{
    const key=path.join(root,'public.pem');await writeFile(key,keys.publicKey.export({format:'pem',type:'spki'}));
    const updater=new SoftwareUpdate({...context,appPath:path.join(root,'聊单助手.app'),channelRoot:root,stateRoot:path.join(root,'state'),publicKeyFile:key});
    assert.equal((await updater.check()).update,null);await writeFile(path.join(root,'latest.json'),JSON.stringify(signed({...release,version:'4.2.4'})));assert.equal((await updater.check()).update,null);
    await assert.rejects(updater.install('unknown'),/确认已失效/);
    await writeFile(path.join(root,'latest.json'),JSON.stringify(signed(release)));const c=await updater.check();await writeFile(path.join(root,'latest.json'),JSON.stringify(signed({...release,notes:'new'})));await assert.rejects(updater.install(c.update.id),/内容已变化/);assert.equal(updater.busy,false);
  }finally{await rm(root,{recursive:true,force:true});}
});
test('包损坏和业务忙碌不关闭原软件、不改数据',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'liaodan-update-unit-'));try{
    const key=path.join(root,'public.pem');await writeFile(key,keys.publicKey.export({format:'pem',type:'spki'}));await writeFile(path.join(root,'latest.json'),JSON.stringify(signed(release)));await writeFile(path.join(root,release.packageFile),'bad');let quits=0;
    const updater=new SoftwareUpdate({...context,appPath:path.join(root,'聊单助手.app'),channelRoot:root,stateRoot:path.join(root,'state'),publicKeyFile:key,quit:()=>quits++});const c=await updater.check();await assert.rejects(updater.install(c.update.id),/校验失败/);assert.equal(quits,0);updater.canInstall=()=>false;await assert.rejects(updater.install(c.update.id),/同步或保存/);assert.equal(quits,0);assert.equal(await readFile(path.join(root,release.packageFile),'utf8'),'bad');
  }finally{await rm(root,{recursive:true,force:true});}
});
