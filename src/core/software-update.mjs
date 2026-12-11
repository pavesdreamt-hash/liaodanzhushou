import {createHash,randomUUID,verify} from 'node:crypto';
import {access,readFile,writeFile,mkdir,rm,rename,lstat,stat} from 'node:fs/promises';
import path from 'node:path';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {createReadStream} from 'node:fs';
const run=promisify(execFile);
export const UPDATE_APP_ID='com.liaodan.assistant.live';
export const versionNumber=v=>/^\d+\.\d\.\d$/.test(v)?v.split('.').reduce((n,x)=>n*10+Number(x),0):NaN;
export async function hashFile(file){const hash=createHash('sha256');for await(const chunk of createReadStream(file))hash.update(chunk);return hash.digest('hex');}
export async function atomicJSON(file,value){await mkdir(path.dirname(file),{recursive:true,mode:0o700});const temp=file+'.'+randomUUID()+'.tmp';await writeFile(temp,JSON.stringify(value,null,2)+'\n',{mode:0o600});await rename(temp,file);}
export function validateArchiveListing(listing){
  const names=listing.split('\n').filter(Boolean),root=names[0]?.split('/')[0];
  // macOS /usr/bin/unzip renders UTF-8 names using its legacy locale. Do not
  // compare that display text with Chinese source names. Enforce one app root,
  // no traversal, then inspect the exact real extracted bundle independently.
  if(!root||!root.endsWith('.app')||root.includes('\\'))throw new Error('更新包必须只包含一个应用程序');
  for(const name of names)if(name.startsWith('/')||name.includes('\\')||name.split('/').includes('..')||(name!==root&&!name.startsWith(root+'/')))throw new Error('更新包包含非法路径');
}
export function verifyRelease(manifest,key,{version,schemaVersion,arch='x64'}){
  const r=manifest?.release;
  if(!r||!verify(null,Buffer.from(JSON.stringify(r)),key,Buffer.from(manifest.signature||'','base64')))throw new Error('更新说明签名无效，未安装');
  if(!Number.isFinite(versionNumber(r.version))||r.platform!=='darwin'||r.arch!==arch||r.appId!==UPDATE_APP_ID||r.protocol!==1)throw new Error('更新包不适用于本软件或当前电脑');
  if(r.schemaVersion!==schemaVersion)throw new Error('此版本涉及不兼容的数据升级，需要专用迁移包，当前资料未修改');
  if(!Number.isFinite(versionNumber(r.minVersion))||versionNumber(version)<versionNumber(r.minVersion))throw new Error('当前版本不支持直接升级到此版本');
  if(!/^聊单助手-\d+\.\d\.\d\.zip$/.test(r.packageFile)||!/^\w{64}$/.test(r.sha256)||!Number.isSafeInteger(r.size)||r.size<=0||r.size>2_000_000_000||typeof r.notes!=='string'||r.notes.length>5000)throw new Error('更新包说明格式不完整');
  return r;
}
export async function inspectApp(appPath,{version}={}){
  const plist=path.join(appPath,'Contents/Info.plist');
  const {stdout}=await run('/usr/bin/plutil',['-convert','json','-o','-',plist]);const info=JSON.parse(stdout);
  if(info.CFBundleIdentifier!==UPDATE_APP_ID||info.CFBundleExecutable!=='聊单助手'||(version&&info.CFBundleShortVersionString!==version))throw new Error('候选软件的身份或版本不匹配');
  await run('/usr/bin/codesign',['--verify','--deep','--strict',appPath],{timeout:60000});
  await access(path.join(appPath,'Contents/MacOS/聊单助手'));
  return info;
}
export class SoftwareUpdate{
  constructor({version,schemaVersion,appPath,channelRoot,stateRoot,publicKeyFile,quit,canInstall=()=>true,launchArgs=[],testMode=false,healthTimeout=75}){
    Object.assign(this,{version,schemaVersion,appPath,channelRoot,stateRoot,publicKeyFile,quit,canInstall,launchArgs,testMode,healthTimeout});this.busy=false;this.candidate=null;
  }
  async status(){const outcome=await readFile(path.join(this.stateRoot,'last-result.json'),'utf8').then(JSON.parse).catch(()=>null);return {currentVersion:this.version,channelRoot:this.channelRoot,installedPath:this.appPath,busy:this.busy,outcome,pid:process.pid};}
  async check(){
    if(this.busy)throw new Error('正在准备更新，请稍候');this.candidate=null;
    let raw;try{raw=await readFile(path.join(this.channelRoot,'latest.json'),'utf8');}catch(e){if(e.code==='ENOENT')return {...await this.status(),update:null,message:'暂无已发布的更新'};throw e;}
    if(raw.length>20000)throw new Error('更新说明文件过大');
    const key=await readFile(this.publicKeyFile),r=verifyRelease(JSON.parse(raw),key,this);
    if(versionNumber(r.version)<=versionNumber(this.version))return {...await this.status(),update:null,message:'当前已是最新正式版'};
    const id=createHash('sha256').update(raw).digest('hex');this.candidate={id,r,raw};return {...await this.status(),update:{id,version:r.version,notes:r.notes,size:r.size}};
  }
  async install(id){
    if(this.busy)throw new Error('已有更新任务');
    if(!this.candidate||id!==this.candidate.id)throw new Error('更新确认已失效，请重新检查更新');
    if(!this.canInstall())throw new Error('正在同步或保存业务资料，请完成后再更新');
    this.busy=true;let stage;
    try{
      const candidate=this.candidate,raw=await readFile(path.join(this.channelRoot,'latest.json'),'utf8');if(raw!==candidate.raw)throw new Error('更新内容已变化，请重新检查');
      const r=verifyRelease(JSON.parse(raw),await readFile(this.publicKeyFile),this);
      const source=path.join(this.channelRoot,r.packageFile),sourceStat=await lstat(source);if(!sourceStat.isFile()||sourceStat.size!==r.size||await hashFile(source)!==r.sha256)throw new Error('更新包校验失败，原软件保持不变');
      if(!(await lstat(this.appPath)).isDirectory()||path.basename(this.appPath)!=='聊单助手.app')throw new Error('请从固定安装位置的聊单助手运行更新');
      await inspectApp(this.appPath,{version:this.version});
      // Stage on the same filesystem as the installed bundle: activation uses rename.
      const token=randomUUID();stage=path.join(path.dirname(this.appPath),'.liaodan-update-'+token);await mkdir(stage,{mode:0o700});
      const archive=path.join(stage,'package.zip');await run('/bin/cp',[source,archive]);if(await hashFile(archive)!==r.sha256)throw new Error('复制更新包时校验失败');
      const {stdout:entries}=await run('/usr/bin/unzip',['-Z1',archive],{maxBuffer:8*1024*1024,timeout:30000});
      validateArchiveListing(entries);
      await run('/usr/bin/ditto',['-x','-k',archive,stage],{timeout:120000});await rm(archive);const next=path.join(stage,'聊单助手.app');await inspectApp(next,{version:r.version});
      await mkdir(this.stateRoot,{recursive:true,mode:0o700});
      const helper=path.join(this.stateRoot,'install-'+token+'.sh'),receipt=path.join(this.stateRoot,'health-'+token),previous=path.join(path.dirname(this.appPath),'.liaodan-previous.app');
      if(await stat(previous).catch(()=>null))throw new Error('上次更新的恢复副本尚未处理，请先重新打开软件核对');
      const q=value=>"'"+String(value).replaceAll("'","'\\''")+"'";
      const report=(status,message)=>JSON.stringify({status,message,from:this.version,to:r.version,at:new Date().toISOString()});
      const args=[...this.launchArgs,`--software-update-health=${receipt}`,`--software-update-token=${token}`];
      const script=`#!/bin/bash\nset -eu\numask 077\nAPP=${q(this.appPath)}\nNEXT=${q(next)}\nOLD=${q(previous)}\nSTAGE=${q(stage)}\nHEALTH=${q(receipt)}\nRESULT=${q(path.join(this.stateRoot,'last-result.json'))}\nTOKEN=${q(token)}\nWAIT_PID=${process.pid}\nfor ((i=0;i<90;i++)); do if ! kill -0 "$WAIT_PID" 2>/dev/null; then break; fi; sleep 1; done\nif kill -0 "$WAIT_PID" 2>/dev/null; then printf '%s' ${q(report('canceled','原软件未完成安全退出，更新已取消'))} > "$RESULT"; rm -rf "$STAGE"; exit 0; fi\n/usr/bin/codesign --verify --deep --strict "$NEXT"\n/bin/mv "$APP" "$OLD"\nif ! /bin/mv "$NEXT" "$APP"; then /bin/mv "$OLD" "$APP"; exit 1; fi\nCHILD=''\nrollback(){\n  if [ -n "$CHILD" ]; then kill "$CHILD" 2>/dev/null || true; for ((j=0;j<15;j++)); do kill -0 "$CHILD" 2>/dev/null || break; sleep 1; done; if kill -0 "$CHILD" 2>/dev/null; then printf '%s' ${q(report('recovery-required','新版仍在退出，已保留恢复副本；请退出软件后重新打开'))} > "$RESULT"; exit 1; fi; fi\n  /bin/mv "$APP" "$STAGE/failed.app"\n  /bin/mv "$OLD" "$APP"\n  printf '%s' ${q(report('rolled-back','新版启动核验未通过，已恢复上一版本，业务资料保留'))} > "$RESULT"\n  ${this.testMode?`${q(path.join(this.appPath,'Contents/MacOS/聊单助手'))} ${this.launchArgs.map(q).join(' ')} >/dev/null 2>&1 &`:'/usr/bin/open -n "$APP"'}\n  rm -rf "$STAGE"\n}\ntrap rollback HUP INT TERM\n${q(path.join(this.appPath,'Contents/MacOS/聊单助手'))} ${args.map(q).join(' ')} >> ${q(path.join(this.stateRoot,'startup.log'))} 2>&1 &\nCHILD=$!\nfor ((i=0;i<${this.healthTimeout};i++)); do\n  if [ -f "$HEALTH" ] && [ "$(cat "$HEALTH")" = "$TOKEN" ] && kill -0 "$CHILD" 2>/dev/null; then\n    printf '%s' ${q(report('installed','更新完成，新版启动和本机资料连接已通过'))} > "$RESULT"\n    rm -rf "$OLD" "$STAGE"; rm -f "$HEALTH" "$0"; exit 0\n  fi\n  if ! kill -0 "$CHILD" 2>/dev/null; then break; fi\n  sleep 1\ndone\nrollback\n`;
      await writeFile(helper,script,{mode:0o700});
      const child=spawn('/bin/bash',[helper],{detached:true,stdio:'ignore',env:{...process.env,...(this.testMode?{}:{NODE_ENV:'production'})}});await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});child.unref();
      // Return before quitting so the UI can display that unsaved work is being flushed.
      setTimeout(()=>this.quit(),400);return {installing:true,version:r.version};
    }catch(e){this.busy=false;if(stage)await rm(stage,{recursive:true,force:true});throw e;}
  }
}
