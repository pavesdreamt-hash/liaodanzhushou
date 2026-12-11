const accountStateKey='liaodan-preview-account-events-v1';
const accountStatuses=['待验证','正常','受限','已停用'];
let accountType='login';
function readAccountState(){
 const raw=localStorage.getItem(accountStateKey);
 return raw?JSON.parse(raw):{events:[],advertisers:[]};
}
function accountList(){
 const db=readAccountState(),items=[],duplicates=new Map(),advertisers=new Map();
 for(const r of records){
  if(r.k==='account'){
   const stamp=JSON.stringify([r.name,r.date,r.amount]),idx=duplicates.get(stamp)||0;duplicates.set(stamp,idx+1);
   items.push({id:'login:'+(r.loginId||JSON.stringify([stamp,idx])),type:'login',name:r.name,date:r.date,amount:r.amount,currency:r.currency||'USD',activity:[r.date],base:[{day:r.date,status:'待验证',note:'登记购买'},...(r.statusEvents||[])]});
  }else if(r.k==='spend'&&r.accountId){
   let a=advertisers.get(r.accountId);
   if(!a){a={id:'ad:'+r.accountId,type:'ad',code:r.accountId,name:r.name||r.accountId,date:r.date,activity:[],base:[]};advertisers.set(r.accountId,a)}
   a.activity.push(r.date);if(r.date>=a.date){a.date=r.date;a.name=r.name||a.name}
  }
 }
 for(const r of db.advertisers){
  const a=advertisers.get(r.code)||{id:'ad:'+r.code,type:'ad',code:r.code,name:r.name,date:r.day,activity:[],base:[]};
  a.base.push({day:r.day,status:'待验证',note:'首次登记广告账户'});a.activity.push(r.day);advertisers.set(r.code,a);
 }
 return items.concat([...advertisers.values()]).map(a=>{
  const history=a.base.concat(db.events.filter(e=>e.id===a.id)).sort((x,y)=>x.day.localeCompare(y.day));
  return {...a,history,current:history.at(-1)?.status||'待验证',last:history.at(-1)?.day||''};
 });
}
function accountBadge(status){return '<span class="account-badge" data-tone="'+({'正常':'ok','已停用':'off','受限':'warn'}[status]||'pending')+'">'+esc(status)+'</span>'}
function accountPanel(){
 const [start,end]=dateRange(),login=accountType==='login';
 const list=accountList().filter(a=>a.type===accountType&&[...a.activity,...a.history.map(e=>e.day)].some(d=>d>=start&&d<=end)).sort((a,b)=>(b.last||b.date).localeCompare(a.last||a.date));
 const tabs='<div class="fb-switch">'+[['login','FB 登录账号'],['ad','广告账户']].map(([k,v])=>'<button data-account-type="'+k+'" aria-pressed="'+(k===accountType)+'" class="'+(k===accountType?'selected':'')+'">'+v+'</button>').join('')+'</div>';
 const headers=login?['购买日期','登录账号','购买费用','当前状态','最后变更日期','操作']:['广告账户','广告账户 ID','当前状态','最后变更日期','操作'];
 const rows=list.map(a=>[...(login?[esc(a.date),esc(a.name),esc(a.currency)+' '+amount(a.amount)]:[esc(a.name),esc(a.code)]),accountBadge(a.current),esc(a.last||'尚未登记'),'<button class="fb-link" data-account-update="'+esc(a.id)+'">更新状态</button>']);
 return '<section class="card panel"><div class="fb-head"><h2>账号管理</h2><span class="hint">'+list.length+' 个'+(login?'登录账号':'广告账户')+'</span></div>'+tabs+table(headers,rows)+'</section>';
}
function openAccountStatus(id){
 const a=accountList().find(x=>x.id===id);if(!a)return;
 const type=a.type==='login'?'FB 登录账号':'广告账户',todayLabel=a.last||'尚未登记';
 const lines=a.history.map((e,i)=>{
  const prior=a.history[i-1]?.status;
  const recovery=e.status==='正常'&&['受限','已停用'].includes(prior);
  return '<li><time>'+esc(e.day)+'</time><div><strong>'+esc((prior?prior+' → ':'')+e.status)+(recovery?'（恢复）':'')+'</strong>'+(e.note?'<p>'+esc(e.note)+'</p>':'')+'</div></li>';
 }).reverse().join('');
 const untyped=records.filter(r=>r.k==='review'&&r.type==='账号停用'&&r.name===a.name&&!a.base.some(e=>e.day===r.date&&e.status==='已停用'));
 const previousNotes=untyped.length?'<details class="smallspace"><summary>同名停用复盘（账号类型待核对）</summary>'+untyped.map(r=>'<p class="fb-note">'+esc(r.date)+' · '+esc(r.finding)+'</p>').join('')+'</details>':'';
 fbDialog('更新状态 · '+a.name,'<div class="fb-head"><span>'+esc(type)+(a.code?' · '+esc(a.code):'')+'</span>'+accountBadge(a.current)+'</div><p class="fb-note">最后变更日期：'+esc(todayLabel)+'</p><form id="account-status-form"><div class="formgrid"><label class="field">新状态<select name="status" required><option value="">请选择</option>'+accountStatuses.map(s=>'<option>'+s+'</option>').join('')+'</select></label><label class="field">发生日期<input name="day" type="date" value="'+today+'" max="'+today+'" '+(a.type==='login'?'min="'+a.date+'"':'')+' required></label><label class="field full">备注（选填）<input name="note" maxlength="500" placeholder="例如：收到停用通知，或已确认恢复"></label></div><p class="fb-error" role="status"></p><div class="foot"><button class="btn primary">保存状态</button></div></form><h3 class="smallspace">状态变更记录</h3>'+(lines?'<ol class="account-log">'+lines+'</ol>':'<p class="hint">尚无登记记录。</p>')+previousNotes);
 const form=$('#account-status-form');form.onsubmit=e=>{
  e.preventDefault();const {day,status,note}=form.elements,msg=form.querySelector('[role=status]');
  try{const latest=accountList().find(x=>x.id===id),prior=latest.history.filter(evt=>evt.day<=day.value).at(-1);
   if(prior?.status===status.value){msg.textContent='该日期已经是此状态。';return}
   const db=readAccountState();db.events.push({id,day:day.value,status:status.value,note:note.value.trim()});localStorage.setItem(accountStateKey,JSON.stringify(db));render();openAccountStatus(id);toast('状态已保存');
  }catch{msg.textContent='浏览器未能保存，请重试。'}
 };
}
function addAdvertiser(){
 fbDialog('登记广告账户','<form id="advertiser-form"><div class="formgrid"><label class="field">广告账户名称<input name="name" required maxlength="100"></label><label class="field">广告账户 ID<input name="code" required inputmode="numeric" pattern="[0-9]+" maxlength="40"></label></div><p class="fb-error" role="status"></p><div class="foot"><button class="btn primary">保存账户</button></div></form>');
 const form=$('#advertiser-form');form.onsubmit=e=>{e.preventDefault();const name=form.elements.name.value.trim(),code=form.elements.code.value.trim(),msg=form.querySelector('[role=status]');if(!name){msg.textContent='请填写广告账户名称。';return}
 try{if(accountList().some(a=>a.id==='ad:'+code)){msg.textContent='这个广告账户 ID 已登记。';return}const db=readAccountState();db.advertisers.push({name,code,day:today});localStorage.setItem(accountStateKey,JSON.stringify(db));render();openAccountStatus('ad:'+code)}catch{msg.textContent='浏览器未能保存账户。'}};
}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.accountType){accountType=b.dataset.accountType;render()}if(b.dataset.accountUpdate)openAccountStatus(b.dataset.accountUpdate)});
