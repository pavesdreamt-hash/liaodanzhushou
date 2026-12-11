function reviewTargets(type){
 if(type==='账号停用')return accountList().map(a=>({key:JSON.stringify(['account',a.id]),name:a.name,section:a.type==='ad'?'广告账户':'FB 登录账号',label:a.name+' · '+(a.code||a.date)+' · '+a.current,account:a}));
 const catalog=adCatalog(),entries=new Map();
 for(const file of assets){const key=entryKey(file);if(!entries.has(key))entries.set(key,[]);entries.get(key).push(file)}
 const targets=[];
 for(const [key,files] of entries){
  const first=files[0],ad=catalog.get(first.adKey),group=groupOf(first),context=[first.flightDay||'待补日期',ad?.ad||'未关联广告',ad?.name].filter(Boolean).join(' · ');
  targets.push({key:JSON.stringify(['group',key]),name:group,section:'素材组',label:group+' · '+context,files,context});
  for(const f of files)targets.push({key:JSON.stringify(['file',f.id]),name:f.title,section:'单个素材',label:f.title+' · '+group+' · '+context,files:[f],context});
 }
 return targets;
}
function reviewObjectInfo(t){
 if(!t)return '<p class="hint">当前预览中找不到这个对象。</p>';
 if(t.account){const a=t.account,log=[...a.history].reverse();
 return '<p><strong>'+esc(t.section)+' · '+esc(a.name)+'</strong>　'+accountBadge(a.current)+'</p><p class="hint">最后变更：'+esc(a.last||'尚未登记')+(a.code?' · ID '+esc(a.code):'')+'</p>'+ (log.length?'<ol class="account-log">'+log.map(e=>'<li><time>'+esc(e.day)+'</time><div>'+esc(e.status)+(e.note?' · '+esc(e.note):'')+'</div></li>').join('')+'</ol>':'');}
 return '<p class="hint">'+esc(t.context)+' · '+t.files.length+' 个文件</p><div class="review-files">'+t.files.map(f=>'<figure>'+(f.type==='video'?'<video controls playsinline preload="metadata" src="'+esc(f.url)+'"></video>':'<a href="'+esc(f.url)+'" target="_blank" rel="noopener"><img src="'+esc(f.url)+'" alt="'+esc(f.title)+'"></a>')+'<figcaption>'+esc(f.title)+'</figcaption></figure>').join('')+'</div>';
}
function reviewObjectField(){return '<div class="field full"><label for="review-target" id="review-object-label"></label><select required name="reviewTarget" id="review-target"></select><div id="review-object-peek"></div></div>'}
function bindReviewFields(form){
 const select=form.elements.reviewTarget,type=form.elements.type;
 function updateOptions(){const account=type.value==='账号停用',targets=reviewTargets(type.value),sections=new Map();
 for(const t of targets){if(!sections.has(t.section))sections.set(t.section,[]);sections.get(t.section).push(t)}
 $('#review-object-label').textContent=account?'关联账号':'关联素材组 / 素材';
 select.innerHTML='<option value="">'+(account?'请选择登录账号或广告账户':'请选择素材组或单个素材')+'</option>'+[...sections].map(([name,opts])=>'<optgroup label="'+esc(name)+'">'+opts.map(t=>'<option value="'+esc(t.key)+'">'+esc(t.label)+'</option>').join('')+'</optgroup>').join('');
 $('#review-object-peek').innerHTML=targets.length?'':'<span class="hint">请先在'+(account?' FB 账号页登记账号或导入广告报表':'素材库添加素材')+'。</span>';
 }
 select.onchange=()=>{const t=reviewTargets(type.value).find(x=>x.key===select.value);$('#review-object-peek').innerHTML=t?reviewDisclosure(t):''};
 type.onchange=updateOptions;updateOptions();
}
function reviewDisclosure(t){return '<details class="review-peek"><summary>'+ (t.account?'查看账号状态与记录':'查看关联素材（'+t.files.length+' 个文件）')+'</summary><div>'+reviewObjectInfo(t)+'</div></details>'}
function savedReviewInfo(r){
 if(!r.reviewTarget){
  const matches=reviewTargets(r.type).filter(t=>t.name===r.name);
  return matches.length?'<p class="hint smallspace">旧记录按名称登记，可核对以下同名对象。</p>'+matches.map(t=>'<div>'+esc(t.section)+' · '+esc(t.label)+reviewDisclosure(t)+'</div>').join(''):'';
 }
 const t=reviewTargets(r.type).find(x=>x.key===r.reviewTarget);
 return t?reviewDisclosure(t):'<p class="hint">原关联对象已变更，保存时的名称为 '+esc(r.name)+'。</p>';
}
