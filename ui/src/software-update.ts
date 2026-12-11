type Update={id:string;version:string;notes:string;size:number};
type State={currentVersion:string;update?:Update|null;message?:string;outcome?:{status:string;message:string}};
type Result={ok:boolean;data?:State;error?:{message?:string}};
export function installSoftwareUpdate(doc:Document){
  const api=window.inventoryApp?.softwareUpdate;if(!api)return()=>{};
  const side=doc.querySelector('aside');if(!side)return()=>{};
  const style=doc.createElement('style');style.textContent=`.software-update-entry{display:block;margin:8px 12px;padding:8px 10px;border:1px solid #ded9e8;border-radius:8px;background:#fff;color:#514268;font:400 12px -apple-system,BlinkMacSystemFont,sans-serif;cursor:pointer;max-width:calc(100% - 24px);text-align:left}.software-update-dialog{box-sizing:border-box;width:min(500px,calc(100vw - 32px));max-height:calc(100vh - 40px);padding:24px;border:1px solid #ded9e8;border-radius:14px;color:#30283d;background:#fff;font:14px -apple-system,BlinkMacSystemFont,sans-serif;overflow:auto}.software-update-dialog::backdrop{background:#231b3c66}.software-update-dialog h2{font-size:18px;margin:0 0 14px}.software-update-dialog p{line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}.software-update-dialog footer{display:flex;gap:10px;justify-content:flex-end;margin-top:20px}.software-update-dialog button{padding:8px 14px;border:1px solid #d6cfe2;border-radius:8px;background:#fff;color:#514268;cursor:pointer}.software-update-dialog button.primary{background:#6c4da7;color:#fff}.software-update-dialog button:disabled{opacity:.5;cursor:wait}`;
  doc.head.append(style);const button=doc.createElement('button');button.type='button';button.className='software-update-entry';button.textContent='检查软件更新';button.setAttribute('aria-label','检查软件更新');side.append(button);
  const box=doc.createElement('dialog');box.className='software-update-dialog';box.setAttribute('aria-labelledby','software-update-title');box.innerHTML='<h2 id="software-update-title">软件更新</h2><p data-update-version></p><p data-update-notes></p><p data-update-status role="status" aria-live="polite"></p><footer><button data-update-close>关闭</button><button data-update-check>检查更新</button><button class="primary" data-update-install hidden>更新并重启</button></footer>';doc.body.append(box);
  const version=box.querySelector<HTMLElement>('[data-update-version]')!,notes=box.querySelector<HTMLElement>('[data-update-notes]')!,status=box.querySelector<HTMLElement>('[data-update-status]')!,check=box.querySelector<HTMLButtonElement>('[data-update-check]')!,install=box.querySelector<HTMLButtonElement>('[data-update-install]')!,close=box.querySelector<HTMLButtonElement>('[data-update-close]')!;
  let candidate:Update|null=null,closed=false,busy=false;
  const unwrap=(r:Result)=>{if(!r.ok)throw Error(r.error?.message||'更新操作未完成');return r.data!;};
  const paint=(s:State)=>{version.textContent=`当前版本 ${s.currentVersion}`;button.textContent=`v${s.currentVersion} · 检查更新`;candidate=s.update||null;install.hidden=!candidate;install.textContent=candidate?`更新到 ${candidate.version} 并重启`:'更新并重启';notes.textContent=candidate?candidate.notes:'保留现有商品、订单和登录资料。';status.textContent=candidate?`发现新版本 ${candidate.version}，确认后将保存工作并重启。`:s.message||s.outcome?.message||'点击检查更新，读取已发布的正式版本。';};
  const toggle=(v:boolean)=>{busy=v;check.disabled=v;install.disabled=v;close.disabled=v;};
  button.onclick=async()=>{box.showModal();status.textContent='正在读取版本…';try{paint(unwrap(await api.status()));}catch(e){status.textContent=(e as Error).message;}};
  close.onclick=()=>box.close();box.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  check.onclick=async()=>{toggle(true);status.textContent='正在检查更新…';try{paint(unwrap(await api.check()));}catch(e){candidate=null;install.hidden=true;status.textContent=(e as Error).message;}finally{toggle(false);}};
  install.onclick=async()=>{if(!candidate)return;toggle(true);status.textContent='正在校验并准备更新，请稍候…';try{unwrap(await api.install(candidate.id));status.textContent='校验完成，正在保存工作并重启；请勿重复打开软件。';}catch(e){status.textContent=(e as Error).message;toggle(false);}};
  void api.status().then(r=>{if(!closed&&r.ok&&r.data)button.textContent=`v${r.data.currentVersion} · 检查更新`;}).catch(()=>{});
  void api.ready().catch(()=>{});
  return()=>{closed=true;box.remove();button.remove();style.remove();};
}
