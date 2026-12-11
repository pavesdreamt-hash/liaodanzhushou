/* Offline UI preview: spend rows are the only source of report costs. */
const demoGroups=['海湾地区 · 新客','新品兴趣人群','看过商品的人'];
const demoNames=['双色鞋款展示','橙色运动鞋细节','红色跑鞋主图'];
let assets=[],mediaFilter='all',spendMode='ads',activeGroup='';
const oldSeeds=['开箱短片 A','细节轮播 B','上身展示 C'];
const adKey=r=>r.accountId+'/'+r.adId,groupKey=r=>r.accountId+'/'+r.groupId,reportKey=r=>JSON.stringify([r.date,r.accountId,r.adId]);
const metric=(rows,k)=>rows.length&&rows.every(r=>r[k]!==null&&r[k]!==undefined)?sum(rows,k):null;
const count=n=>n==null?'—':n.toLocaleString('zh-CN'),cp=(a,n)=>n?usd(a/n):'—';
function aggregatePerformance(rows,getKey){const buckets=new Map();for(const row of rows){const id=getKey(row);if(!buckets.has(id))buckets.set(id,[]);buckets.get(id).push(row)}return [...buckets.values()].sort((a,b)=>sum(b)-sum(a))}
function performanceCells(rows){const messages=metric(rows,'messages');return [usd(sum(rows)),count(metric(rows,'impressions')),count(metric(rows,'clicks')),count(messages),cp(sum(rows),messages)]}
const performanceHeads=['花费','展示','链接点击','发起对话','每次对话成本'];
function adTable(rows,linkToGroup=true){
 const buckets=aggregatePerformance(rows,adKey);
 return table(['广告','广告组','广告账户',...performanceHeads,...(linkToGroup?['']:[])],buckets.map(list=>{
 const r=list[0];return ['<strong>'+esc(r.ad)+'</strong>',esc(r.group),esc(r.name||r.accountId),...performanceCells(list),...(linkToGroup?['<button class="fb-link" data-performance-group="'+esc(groupKey(r))+'">查看所属广告组 →</button>']:[])];}));
}
function groupPerformance(id){
 const rows=shown().filter(r=>r.k==='spend'&&r.groupId&&groupKey(r)===id);if(!rows.length)return;
 const r=rows[0],messages=metric(rows,'messages');fbDialog('广告组表现 · '+r.group,'<p class="hint">'+esc(r.name||r.accountId)+' · '+esc(rangeCaption())+'</p><div class="fb-metrics smallspace"><div><span>全组花费</span><b>'+usd(sum(rows))+'</b></div><div><span>全组发起对话</span><b>'+count(messages)+'</b></div><div><span>平均每次对话成本</span><b>'+cp(sum(rows),messages)+'</b></div></div><h3>组内广告表现</h3>'+adTable(rows,false),true);
}
function adCatalog(){const ads=new Map();for(const r of records)if(r.adId)ads.set(adKey(r),r);return ads}
function fbDialog(title,html,wide=false){const d=$('#modal');d.classList.toggle('fb-wide',wide);$('#modalTitle').textContent=title;$('#modalBody').innerHTML=html;if(!d.open)d.showModal();return d}
$('#modal').addEventListener('close',()=>{$('#modal').classList.remove('fb-wide');$('#modal').querySelectorAll('video').forEach(v=>v.pause())});
function spendTable(rows){
 return table(['日期','广告 / 素材','广告组','广告账号','来源','花费','发起对话','素材文件'],rows.map(r=>[esc(r.date),esc(r.ad||r.material),esc(r.group||'—'),esc(r.name||r.accountId||'—'),esc(r.origin||'手工登记'),usd(r.amount),count(r.messages),r.adId?'<button class="fb-link" data-ad-media="'+esc(adKey(r))+'">查看 / 关联</button>':'—']));
}
function spendPanel(all){
 const rows=all.filter(r=>r.k==='spend'),reports=rows.filter(r=>r.groupId),gs=aggregatePerformance(reports,groupKey),msgs=metric(reports,'messages');
 if(activeGroup&&!gs.some(g=>groupKey(g[0])===activeGroup))activeGroup='';
 const daily=activeGroup?reports.filter(r=>groupKey(r)===activeGroup):rows;
 const summary='<div class="fb-metrics"><div><span>广告消耗 · USD</span><b>'+usd(sum(reports))+'</b></div><div><span>发起消息对话数</span><b>'+count(msgs)+'</b></div><div><span>平均每次对话成本</span><b>'+cp(sum(reports),msgs)+'</b></div></div>';
 const switcher='<div class="fb-switch">'+[['ads','广告表现'],['groups','广告组表现'],['rows','每日明细']].map(([k,t])=>'<button data-spend-mode="'+k+'" class="'+(spendMode===k?'selected':'')+'">'+t+'</button>').join('')+'</div>';
 const grouping=table(['广告组','广告账号','花费','展示','链接点击','发起对话','每次对话',''],gs.map(rs=>{const r=rs[0],m=metric(rs,'messages');return ['<strong>'+esc(r.group)+'</strong>',esc(r.name||r.accountId),usd(sum(rs)),count(metric(rs,'impressions')),count(metric(rs,'clicks')),count(m),cp(sum(rs),m),'<button class="fb-link" data-performance-group="'+esc(groupKey(r))+'">查看组内表现 →</button>']}));
 const picker='<label class="fb-inline fb-note">广告组 <select id="fb-group"><option value="">全部广告组及手工记录</option>'+gs.map(g=>'<option '+(groupKey(g[0])===activeGroup?'selected ':'')+'value="'+esc(groupKey(g[0]))+'">'+esc(g[0].group)+' · '+esc(g[0].name)+'</option>').join('')+'</select></label>';
 const detail=spendTable(daily);
 return '<section class="card panel fb-panel"><div class="fb-head"><div><h2>FB 广告报表</h2><p class="hint">比较每条广告的花费与咨询效果，点击可查看所属广告组。</p></div><button class="btn primary" id="fb-import">↑ 导入 FB 广告报表</button></div>'+switcher+(spendMode==='rows'?picker+detail:summary+(spendMode==='ads'?adTable(reports):grouping))+(rows.length>reports.length&&spendMode!=='rows'?'<p class="fb-note">另有 '+(rows.length-reports.length)+' 条手工记录未关联广告组，可在每日明细查看。</p>':'')+'</section>';
}
function opts(ads,selected){return [...ads].map(([id,r])=>'<option value="'+esc(id)+'" '+(id===selected?'selected':'')+'>'+esc(r.ad)+' · '+esc(r.group)+' · '+esc(r.adId)+'</option>').join('')}
function gallery(items){return '<div class="fb-assets">'+items.map(a=>'<button class="fb-asset" data-asset="'+esc(a.id)+'"><div class="fb-thumb">'+(a.type==='video'&&!a.poster?'<video preload="metadata" muted src="'+esc(a.url)+'"></video>':'<img src="'+esc(a.poster||a.url)+'" alt="'+esc(a.title)+'">')+'<span class="fb-type">'+(a.type==='video'?'▶ 视频':'图片')+'</span></div><div class="fb-assetcopy"><b>'+esc(a.title)+'</b><small>'+esc(adCatalog().get(a.adKey)?.group||'未关联广告')+(a.id.startsWith('sample-')?' · 示例素材':'')+'</small></div></button>').join('')+'</div>'}
const groupOf=a=>a.collection||'未分组';
function assetGroups(list=assets){const buckets=new Map();for(const a of list){const n=groupOf(a);if(!buckets.has(n))buckets.set(n,[]);buckets.get(n).push(a)}return buckets}
const entryKey=a=>JSON.stringify([a.flightDay||'',a.adKey||'',groupOf(a)]);
let sortField='date',sortDirection=-1;
function mediaEntries(){
 const ads=adCatalog(),groups=new Map(),[start,end]=dateRange();
 for(const file of assets){
   const date=file.flightDay||'';
   if(date&&(date<start||date>end))continue;
   const key=entryKey(file),ad=ads.get(file.adKey);
   if(!groups.has(key))groups.set(key,{key,date,ad:ad?.ad||'未关联',group:ad?.group||'—',account:ad?.name||'—',name:groupOf(file),files:[]});
   groups.get(key).files.push(file);
 }
 const compare=(a,b)=>a.localeCompare(b,'zh-CN',{numeric:true});
 return [...groups.values()].filter(e=>mediaFilter==='all'||e.files.some(f=>f.type===mediaFilter)).sort((a,b)=>
   Number(!a.date)-Number(!b.date)||sortDirection*compare(a[sortField],b[sortField])||compare(b.date,a.date)||compare(a.ad,b.ad)||compare(a.name,b.name));
}
function mediaTable(entries){
 const headers=[['date','投放日期'],['ad','广告'],['group','广告组'],['account','广告账号'],['name','素材组']];
 const head=headers.map(([key,label])=>'<th aria-sort="'+(key===sortField?(sortDirection===1?'ascending':'descending'):'none')+'"><button data-media-sort="'+key+'">'+label+' <small>'+(key===sortField?(sortDirection===1?'↑':'↓'):'↕')+'</small></button></th>').join('');
 const rows=entries.map(e=>{
   const images=e.files.filter(f=>f.type==='image').length,videos=e.files.length-images;
   return '<tr data-entry="'+esc(e.key)+'"><td>'+esc(e.date||'待补日期')+'</td><td>'+esc(e.ad)+'</td><td>'+esc(e.group)+'</td><td>'+esc(e.account)+'</td><td><button class="fb-link" data-open-entry="'+esc(e.key)+'">'+esc(e.name)+'</button></td><td>'+[images&&images+' 张图片',videos&&videos+' 个视频'].filter(Boolean).join(' · ')+'</td></tr>';
 }).join('');
 return '<div class="tablebox media-index"><table><thead><tr>'+head+'<th>文件数</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
}
function openMediaEntry(key){
 const files=assets.filter(a=>entryKey(a)===key);if(!files.length)return;
 const first=files[0],name=groupOf(first),ad=adCatalog().get(first.adKey);
 const context=[first.flightDay||'待补日期',ad?.ad||'未关联广告',ad?.group].filter(Boolean).map(esc).join(' · ');
 fbDialog(name,'<div class="fb-head"><div><span class="hint">'+context+'</span><p>组内共 '+files.length+' 个文件</p></div><button class="btn" data-append-entry="'+esc(key)+'">＋ 添加到此组</button></div>'+gallery(files),true);
}
function mediaPanel(){
 const entries=mediaEntries();
 return '<section class="card panel fb-library fb-panel"><div class="fb-head"><h2>投放素材库</h2><div class="actions"><select id="media-filter" aria-label="素材类型">'+[['all','全部素材'],['image','含图片'],['video','含视频']].map(([k,v])=>'<option value="'+k+'" '+(mediaFilter===k?'selected':'')+'>'+v+'</option>').join('')+'</select><button id="media-add" class="btn">＋ 新建 / 添加素材组</button></div></div>'+(entries.length?mediaTable(entries):'<p class="empty">当前条件下没有素材组。</p>')+'</section>';
}
function displayAsset(id){const a=assets.find(x=>x.id===id);if(!a)return;const r=adCatalog().get(a.adKey);fbDialog(a.title,(a.type==='video'?'<video class="fb-player" controls playsinline preload="metadata" src="'+esc(a.url)+'"></video>':'<img class="fb-player" alt="'+esc(a.title)+'" src="'+esc(a.url)+'">')+'<p class="fb-note">'+(r?'关联广告：'+esc(r.ad)+' · '+esc(r.group)+' · ID '+esc(r.adId):'尚未关联广告')+'</p><div class="fb-head"><button class="fb-link" data-open-entry="'+esc(entryKey(a))+'">查看素材组 · '+esc(groupOf(a))+'</button>'+(!a.id.startsWith('sample-')?'<button class="btn" data-move-asset="'+esc(a.id)+'">编辑日期与分组</button>':'')+'</div>',true)}
function mediaForAd(id){const items=assets.filter(a=>a.adKey===id),r=adCatalog().get(id);fbDialog(r?.ad||'广告素材','<div class="fb-head"><span class="hint">'+esc(r?.group)+' · 广告 ID '+esc(r?.adId)+'</span><button class="btn" data-attach="'+esc(id)+'">关联本地图片 / 视频</button></div>'+(items.length?gallery(items):'<p class="empty">这条广告还没有素材文件。</p>'),true)}
const dbPromise=new Promise((resolve,reject)=>{const req=indexedDB.open('liaodan-traffic-media-preview-v1',1);req.onupgradeneeded=()=>req.result.createObjectStore('media',{keyPath:'id'});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
const hydrate=a=>({...a,url:URL.createObjectURL(a.blob)});
dbPromise.then(db=>{const q=db.transaction('media').objectStore('media').getAll();q.onsuccess=()=>{assets=q.result.map(hydrate);if(tab==='review')render()}}).catch(()=>{});
function collectionNames(){return [...assetGroups().keys()].filter(n=>n!=='未分组')}
function moveAsset(id){
 const a=assets.find(item=>item.id===id);if(!a||!a.blob)return;
 fbDialog('编辑素材记录','<form id="move-form" class="fb-filefields"><label class="field">投放日期<input type="date" name="flightDay" value="'+esc(a.flightDay||'')+'" max="'+today+'"></label><label class="field">选择已有组或输入新组名<input value="'+esc(groupOf(a)==='未分组'?'':groupOf(a))+'" name="target" list="existing-collections" maxlength="80" required></label><datalist id="existing-collections">'+collectionNames().map(n=>'<option value="'+esc(n)+'"></option>').join('')+'</datalist><p class="hint" role="status"></p><button class="btn primary">保存分组</button></form>');
 const f=$('#move-form');f.onsubmit=async e=>{e.preventDefault();const n=f.elements.target.value.trim(),hint=f.querySelector('p');if(!n||n==='未分组'){hint.textContent='请填写素材组名称。';return}try{const db=await dbPromise;await new Promise((resolve,reject)=>{const tx=db.transaction('media','readwrite');const {url,...stored}=a;tx.objectStore('media').put({...stored,collection:n,flightDay:f.elements.flightDay.value});tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});a.collection=n;a.flightDay=f.elements.flightDay.value;if(tab==='review')render();openMediaEntry(entryKey(a))}catch{hint.textContent='更改未保存，请重试。'}};
}
function addAsset(id='',selected='',flightDay=today){
 const names=collectionNames(),pick=selected&&names.includes(selected)?selected:'';
 const options=names.map(n=>'<option '+(n===pick?'selected ':'')+'value="'+esc(n)+'">'+esc(n)+'</option>').join('');
 fbDialog('添加到素材组','<form id="asset-form" class="fb-filefields"><label class="field">投放日期<input name="flightDay" type="date" value="'+esc(flightDay||today)+'" max="'+today+'" required></label><label class="field">素材组<select name="collection"><option value="">新建素材组</option>'+options+'</select></label><label class="field" id="collection-title">新组名称<input name="newGroup" maxlength="80" placeholder="例如：跑鞋春季轮播"></label><label class="field">图片或视频（可多选）<input name="file" type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" required></label><div id="selected-files" class="hint"></div><label class="field">这批文件关联的广告<select name="ad"><option value="">暂不关联</option>'+opts(adCatalog(),id)+'</select></label><div class="hint" role="status" id="asset-state"></div><div class="foot"><button class="btn primary">保存素材</button></div></form>');
 const form=$('#asset-form'),el=form.elements;
 function toggleName(){const show=!el.collection.value;$('#collection-title').style.display=show?'':'none';el.newGroup.required=show}
 toggleName();el.collection.onchange=toggleName;
 el.file.onchange=()=>{$('#selected-files').textContent=Array.from(el.file.files,f=>f.name).join('、')};
 form.onsubmit=async e=>{e.preventDefault();const files=Array.from(el.file.files),name=(el.collection.value||el.newGroup.value).trim(),state=$('#asset-state'),btn=form.querySelector('button');
 if(!name||name==='未分组'){state.textContent='请填写素材组名称。';return}
 if(files.some(f=>!(/^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|quicktime))$/.test(f.type))||(f.type.startsWith('video/')&&!document.createElement('video').canPlayType(f.type)))){state.textContent='请选择可显示的图片或浏览器支持的视频（如 MP4）。';return}
 btn.disabled=true;try{const db=await dbPromise,items=files.map(file=>({id:crypto.randomUUID(),type:file.type.startsWith('video/')?'video':'image',title:file.name,blob:file,adKey:el.ad.value,collection:name,flightDay:el.flightDay.value}));
 await new Promise((resolve,reject)=>{const tx=db.transaction('media','readwrite');const store=tx.objectStore('media');for(const a of items)store.put(a);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});
 assets.push(...items.map(hydrate));if(tab==='review')render();openMediaEntry(entryKey(items[0]));toast('已将 '+items.length+' 个文件保存到素材组');
 }catch{state.textContent='素材未保存，请检查浏览器存储空间。'}finally{btn.disabled=false}};
}
const fbColumns={
 date:['报告开始日期','报告开始时间','报告开始','报告日期','日期','Reporting starts','Day','Date'],end:['报告结束日期','报告结束时间','报告结束','Reporting ends'],
 accountId:['广告账户编号','广告账户ID','广告账号ID','帐户编号','账户编号','Account ID'],name:['广告账户名称','账户名称','帐户名称','Account name'],
 groupId:['广告组编号','广告组ID','广告组 ID','Ad set ID'],group:['广告组名称','Ad set name'],adId:['广告编号','广告 ID','Ad ID'],ad:['广告名称','Ad name'],
 amount:['花费金额 (USD)','已花费金额 (USD)','花费金额','已花费金额','广告消耗（USD）','Amount spent (USD)','Amount spent','Spend (USD)'],
 currency:['币种','货币','Currency','Account currency'],impressions:['展示次数','Impressions'],clicks:['链接点击量','链接点击次数','Link clicks'],
 messages:['发起消息对话次数','发起消息对话数','消息对话发起次数','Messaging conversations started'],orders:['购买次数','购物次数','Purchases','Website purchases']
};
const normalize=s=>String(s??'').normalize('NFKC').replace(/[\s_\uFEFF]+/g,'').toLowerCase();
const mandatory=['date','accountId','groupId','group','adId','ad','amount'];let batch=null,readSeq=0;
function parseSheet(matrix){
 if(!matrix.length)throw Error('表格为空。');const head=matrix[0].map(normalize),col={};
 for(const [k,alts] of Object.entries(fbColumns))col[k]=head.findIndex(h=>alts.some(a=>normalize(a)===h));
 const missing=mandatory.filter(k=>col[k]<0);if(missing.length)throw Error('缺少列：'+missing.map(k=>fbColumns[k][0]).join('、')+'。请导出按天的广告层级明细。');
 if(col.currency<0&&!head[col.amount].includes('usd'))throw Error('无法确认币种。请带上“币种”列，或使用“Amount spent (USD)”列。');
 const found=new Map();let i=1;
 for(const line of matrix.slice(1)){i++;if(!line.some(x=>String(x??'').trim()))continue;
 const err=m=>{throw Error('第 '+i+' 行：'+m)},val=k=>String(line[col[k]]??'').trim();
 const dateVal=k=>{const raw=line[col[k]];if(typeof raw==='number'){const p=XLSX.SSF.parse_date_code(raw);if(p)return [p.y,String(p.m).padStart(2,'0'),String(p.d).padStart(2,'0')].join('-')}const m=val(k).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);return m?[m[1],m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-'):''};
 const date=dateVal('date');if(!date||shift(date,0)!==date||date>today)err('日期须为有效的单日日期，且不得晚于今天。');if(col.end>=0&&val('end')&&dateVal('end')!==date)err('这条记录跨多天，请按天拆分导出。');
 if(col.currency>=0&&val('currency').toUpperCase()!=='USD')err('目前仅支持 USD 报表。');
 for(const k of ['accountId','groupId','adId']){const raw=line[col[k]];if(!val(k)||typeof raw==='number'&&(!Number.isSafeInteger(raw)||val(k).length>15)||/^\d+(?:\.\d+)?e[+-]?\d+$/i.test(val(k)))err('请用文本格式保留完整的账号、广告组和广告 ID。')}
 const num=(k,fraction=false)=>{const v=val(k);if((!v||v==='—'||v==='-')&&k!=='amount')return null;if(!/^(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(v))err('数值格式不正确：'+fbColumns[k][0]);const n=Number(v.replaceAll(',',''));if(!Number.isFinite(n)||!fraction&&!Number.isSafeInteger(n))err('数值无效。');return n};
 if(!val('ad')||!val('group'))err('广告及广告组名称不能为空。');
 const r={k:'spend',origin:'FB 报表',date,accountId:val('accountId'),name:val('name')||val('accountId'),groupId:val('groupId'),group:val('group'),adId:val('adId'),ad:val('ad'),material:val('ad'),amount:num('amount',true),orders:num('orders'),messages:num('messages'),impressions:num('impressions'),clicks:num('clicks')};
 const id=reportKey(r);if(found.has(id))err('同一天同一广告有多行，请去除版位等额外拆分后再导入。');
 if(records.some(x=>x.k==='spend'&&!x.adId&&x.date===r.date&&(x.name===r.name||x.name===r.accountId)))err('该账号当天已有手工消耗记录，请先核对，以免重复计费。');
 found.set(id,r);if(found.size>20000)err('请将报表分为 2 万行以内的文件。');
 }
 if(!found.size)throw Error('没有可导入的广告数据。');return [...found.values()];
}
function stage(matrix,filename){batch=parseSheet(matrix);const old=new Set(records.filter(r=>r.adId).map(reportKey)),updates=batch.filter(r=>old.has(reportKey(r))).length;
 $('#fb-check').innerHTML='<h3>'+esc(filename)+'</h3><p class="fb-note">'+batch.length+' 行 · 新增 '+(batch.length-updates)+' 行 · 同日同广告替换 '+updates+' 行 · 消耗 '+usd(sum(batch))+'</p><div class="fb-overflow">'+table(['日期','广告组','广告账号','广告','消耗'],batch.slice(0,5).map(r=>[esc(r.date),esc(r.group),esc(r.name),esc(r.ad),usd(r.amount)]))+'</div>';$('#fb-commit').disabled=false;
}
function openImport(){
 fbDialog('导入 FB 广告报表','<div class="fb-drop" id="fb-drop"><strong>将 FB 广告报表拖到这里</strong><span class="hint">CSV 或 Excel（.xlsx） · 广告层级 · 按天 · USD</span><label class="btn" style="cursor:pointer">选择文件<input type="file" id="fb-file" accept=".csv,.xlsx" style="width:1px;height:1px;opacity:0"></label></div><div class="line smallspace"><p class="hint">需包含日期、账号 ID、广告组 ID / 名称、广告 ID / 名称及花费。</p></div><div id="fb-check" class="fb-details" role="status"></div><div class="foot"><button class="btn" id="fb-cancel">取消</button><button class="btn primary" disabled id="fb-commit">确认导入</button></div>',true);
 batch=null;readSeq++;const reset=()=>{batch=null;$('#fb-check').textContent='';$('#fb-commit').disabled=true},fail=e=>{reset();$('#fb-check').innerHTML='<span class="fb-error">'+esc(e.message)+'</span>'};
 async function read(file){const seq=++readSeq;reset();try{if(!file||!(/\.(csv|xlsx)$/i.test(file.name)))throw Error('请选择 .csv 或 .xlsx 文件。');if(file.size>12*1024*1024)throw Error('文件超过 12 MB，请分批导出。');const bytes=new Uint8Array(await file.arrayBuffer());if(seq!==readSeq||!$('#fb-check'))return;const csv=/\.csv$/i.test(file.name);let input=bytes;if(csv){try{input=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{throw Error('请用 UTF-8 编码保存 CSV，或使用 Excel 格式。')}}const book=XLSX.read(input,{type:csv?'string':'array',raw:true,sheets:0,sheetRows:20003}),matrix=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1,defval:'',raw:true,blankrows:false});stage(matrix,file.name)}catch(e){if(seq===readSeq&&$('#fb-check'))fail(e)}}
 $('#fb-file').onchange=e=>read(e.target.files[0]);const drop=$('#fb-drop');drop.ondragover=e=>{e.preventDefault();drop.classList.add('drag')};drop.ondragleave=()=>drop.classList.remove('drag');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('drag');read(e.dataTransfer.files[0])};
 $('#fb-cancel').onclick=()=>$('#modal').close();
 $('#fb-commit').onclick=()=>{if(!batch)return;const ids=new Set(batch.map(reportKey)),next=records.filter(r=>!r.adId||!ids.has(reportKey(r))).concat(batch);try{localStorage.setItem(key,JSON.stringify(next))}catch{fail(Error('浏览器保存失败，尚未导入。'));return}records=next;batch=null;spendMode='ads';activeGroup='';if(!shown().some(r=>ids.has(reportKey(r))))period=0;$('#modal').close();render();toast('报表已导入')};
}
document.addEventListener('click',e=>{const row=e.target.closest('tr[data-entry]');if(row){openMediaEntry(row.dataset.entry);return}
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.openEntry)openMediaEntry(b.dataset.openEntry);
 if(b.dataset.appendEntry){const [day,ad,name]=JSON.parse(b.dataset.appendEntry);addAsset(ad,name,day)}
 if(b.dataset.mediaSort){const next=b.dataset.mediaSort;sortDirection=next===sortField?-sortDirection:next==='date'?-1:1;sortField=next;render();document.querySelector('[data-media-sort="'+next+'"]')?.focus()}
 if(b.dataset.performanceGroup)groupPerformance(b.dataset.performanceGroup);if(b.dataset.moveAsset)moveAsset(b.dataset.moveAsset);if(b.id==='fb-import')openImport();if(b.dataset.spendMode){spendMode=b.dataset.spendMode;activeGroup='';render()}if(b.dataset.group){spendMode='rows';activeGroup=b.dataset.group;render()}if(b.id==='media-add')addAsset();if(b.dataset.attach)addAsset(b.dataset.attach);if(b.dataset.adMedia)mediaForAd(b.dataset.adMedia);if(b.dataset.asset)displayAsset(b.dataset.asset)});
document.addEventListener('change',e=>{if(e.target.id==='fb-group'){activeGroup=e.target.value;render()}if(e.target.id==='media-filter'){mediaFilter=e.target.value;render()}});
navigate(location.hash==='#assets'?'review':location.hash==='#overview'?'over':'spend');
