import {lstat,mkdir,readlink,rm,rename,symlink} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {inspectApp,hashFile} from '../src/core/software-update.mjs';
const run=promisify(execFile),target='/Applications/聊单助手.app';
if(process.argv.includes('--shortcut')){
  await inspectApp(target);const link=path.join(os.homedir(),'Desktop/聊单助手.app'),old=await lstat(link).catch(()=>null);
  if(old){if(!old.isSymbolicLink()||await readlink(link)!==target)throw new Error('桌面已有不同的同名文件，未覆盖');}
  else await symlink(target,link);
  console.log(JSON.stringify({desktopShortcut:link,target}));
}else{
  const source=path.resolve(process.argv[2]||'dist/聊单助手.app'),info=await inspectApp(source),stage=path.join(path.dirname(target),'.liaodan-install-'+randomUUID()+'.app'),old=target+'.install-previous';
  const processList=(await run('/bin/ps',['-ax','-o','comm='])).stdout;if(processList.split('\n').some(c=>c.trim()===path.join(target,'Contents/MacOS/聊单助手')))throw new Error('正式软件仍在运行，未覆盖');
  await mkdir(path.dirname(target),{recursive:true});const exists=await lstat(target).catch(()=>null);if(exists)await inspectApp(target);if(await lstat(old).catch(()=>null))throw new Error('已有安装恢复副本，请先检查');
  try{await run('/usr/bin/ditto',[source,stage]);await inspectApp(stage,{version:info.CFBundleShortVersionString});if(await hashFile(path.join(source,'Contents/Resources/app.asar'))!==await hashFile(path.join(stage,'Contents/Resources/app.asar')))throw new Error('复制校验未通过');if(exists)await rename(target,old);await rename(stage,target);await inspectApp(target,{version:info.CFBundleShortVersionString});await rm(old,{recursive:true,force:true});console.log(JSON.stringify({installed:target,version:info.CFBundleShortVersionString}));}
  catch(error){await rm(stage,{recursive:true,force:true});if(await lstat(old).catch(()=>null)){await rm(target,{recursive:true,force:true});await rename(old,target);}throw error;}
}
