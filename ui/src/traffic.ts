import preview from './traffic-preview.html?raw';

type TrafficState={revision:number;records:unknown[];accountEvents:unknown[];advertisers:unknown[]};
type Reply={ok:boolean;data?:TrafficState;error?:{message?:string}};

export function installTraffic(doc:Document){
  const host=doc.querySelector<HTMLElement>('#traffic-host');
  if(!host)return;
  const orders=window.inventoryApp?.orders as Record<string,((payload?:unknown)=>Promise<Reply>)>|undefined;
  if(!orders?.trafficState||!orders?.saveTrafficState){host.textContent='投流管理当前不可用，请重新打开桌面应用。';return}
  host.textContent='正在读取投流资料…';
  void orders.trafficState().then(result=>{
    if(!result.ok||!result.data)throw new Error(result.error?.message||'投流资料读取失败');
    let state=result.data;
    const frame=doc.createElement('iframe');
    frame.title='投流管理';
    frame.style.cssText='width:100%;height:100%;border:0;display:block;background:#f7f6fb';
    host.style.position='relative';
    const saveError=doc.createElement('div');
    saveError.style.cssText='display:none;position:absolute;z-index:10;top:8px;left:12px;right:12px;padding:10px 14px;border:1px solid #e7a4a4;border-radius:8px;background:#fff3f3;color:#9b2222;font-size:13px';
    const initial=JSON.stringify(state).replaceAll('<','\\u003c');
    const boot='<script>window.__TRAFFIC_INITIAL__='+initial+';'+
      "localStorage.setItem('liaodan-traffic-ui-prototype-v1',JSON.stringify(window.__TRAFFIC_INITIAL__.records));"+
      "localStorage.setItem('liaodan-preview-account-events-v1',JSON.stringify({events:window.__TRAFFIC_INITIAL__.accountEvents,advertisers:window.__TRAFFIC_INITIAL__.advertisers||[]}));"+
      "const originalSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){originalSet.call(this,k,v);if(k==='liaodan-traffic-ui-prototype-v1'||k==='liaodan-preview-account-events-v1'){const a=JSON.parse(localStorage.getItem('liaodan-preview-account-events-v1')||'{}');parent.postMessage({kind:'liaodan-traffic-save',records:JSON.parse(localStorage.getItem('liaodan-traffic-ui-prototype-v1')||'[]'),accountEvents:a.events||[],advertisers:a.advertisers||[]},'*')}};"+
      '</script>';
    frame.srcdoc=preview.replace('<script>',boot+'<script>').replace('</style><link','body:has(#preview) .up-top,body:has(#preview) .up-sidebar{display:none!important}body:has(#preview) .up-shell{display:block!important}body:has(#preview) .up-app{height:100vh!important}body:has(#preview) .up-main{height:100vh!important}</style><link').replaceAll("parent.postMessage({kind:'liaodan-traffic-open-profit'},location.origin)","parent.postMessage({kind:'liaodan-traffic-open-profit'},'*')");
    host.replaceChildren(frame,saveError);
    let queue=Promise.resolve();
    const listener=(event:MessageEvent)=>{
      if(event.source!==frame.contentWindow)return;
      if(event.data?.kind==='liaodan-traffic-open-profit'){doc.querySelector<HTMLButtonElement>('aside button[aria-label=\"利润核算\"]')?.click();return}
      if(event.data?.kind!=='liaodan-traffic-save')return;
      queue=queue.then(async()=>{
        const reply=await orders.saveTrafficState!({revision:state.revision,records:event.data.records,accountEvents:event.data.accountEvents,advertisers:event.data.advertisers});
        if(!reply.ok||!reply.data)throw new Error(reply.error?.message||'保存失败');
        state=reply.data;
        saveError.style.display='none';
      }).catch(error=>{host.dataset.saveError=(error as Error).message;saveError.textContent='投流资料未能保存：'+(error as Error).message+'。请刷新页面后重试。';saveError.style.display='block';frame.contentWindow?.postMessage({kind:'liaodan-traffic-error',message:(error as Error).message},'*')});
    };
    doc.defaultView?.addEventListener('message',listener);
  }).catch(error=>{host.textContent='投流资料读取失败：'+(error as Error).message});
}
