import {generateKeyPairSync,createPrivateKey,createPublicKey,sign} from 'node:crypto';
import {readFile,writeFile,mkdir,rm,stat,rename} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {hashFile,atomicJSON,inspectApp,UPDATE_APP_ID} from '../src/core/software-update.mjs';
import {CURRENT_ORDER_SCHEMA_VERSION} from '../src/orders/migrations/index.mjs';
const run=promisify(execFile);
export const defaultSigningFile=path.join(os.homedir(),'Library/Application Support/Liaodan Assistant Live/update-signing/release.pem');
export async function initializeUpdateKey(file=defaultSigningFile){
  await mkdir(path.dirname(file),{recursive:true,mode:0o700});
  let key;try{const info=await stat(file);if(info.mode&0o077)throw new Error('更新签名密钥权限必须为0600');key=createPrivateKey(await readFile(file));}catch(e){if(e.code!=='ENOENT')throw e;key=generateKeyPairSync('ed25519').privateKey;await writeFile(file,key.export({format:'pem',type:'pkcs8'}),{mode:0o600,flag:'wx'});}
  return key;
}
export async function publishUpdate({appPath,channelRoot,signingFile=defaultSigningFile,notes,minVersion='4.2.4',publicKeyFile=path.resolve('resources/update-public.pem')}){
  const info=await inspectApp(appPath),version=info.CFBundleShortVersionString,key=createPrivateKey(await readFile(signingFile)),publicKey=createPublicKey(key).export({format:'pem',type:'spki'});
  if(String(await readFile(publicKeyFile))!==String(publicKey))throw new Error('发布签名与应用内置公钥不一致');
  if(!notes?.trim())throw new Error('需要填写更新说明');await mkdir(channelRoot,{recursive:true,mode:0o700});
  const packageFile=`聊单助手-${version}.zip`,archive=path.join(channelRoot,packageFile),temp=archive+'.pending.zip';
  await rm(temp,{force:true});await run('/usr/bin/ditto',['-c','-k','--keepParent','--norsrc',appPath,temp],{timeout:180000});
  const release={protocol:1,appId:UPDATE_APP_ID,platform:'darwin',arch:'x64',version,minVersion,schemaVersion:CURRENT_ORDER_SCHEMA_VERSION,packageFile,size:(await stat(temp)).size,sha256:await hashFile(temp),notes:notes.trim()};
  await rename(temp,archive);await atomicJSON(path.join(channelRoot,'latest.json'),{release,signature:sign(null,Buffer.from(JSON.stringify(release)),key).toString('base64')});
  return {version,archive,channelRoot,sha256:release.sha256};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.argv.includes('--init')){const key=await initializeUpdateKey();await writeFile('resources/update-public.pem',createPublicKey(key).export({format:'pem',type:'spki'}));console.log('更新签名已初始化；公钥已保存，私钥未输出');}
  else{const result=await publishUpdate({appPath:path.resolve(process.argv[2]||'dist/聊单助手.app'),channelRoot:path.join(os.homedir(),'聊单更新'),notes:process.argv[3]||'软件内手动更新、固定安装位置与稳定启动。'});console.log(JSON.stringify(result));}
}
