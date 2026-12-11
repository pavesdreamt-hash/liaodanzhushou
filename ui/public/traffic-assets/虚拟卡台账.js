// Numbers identify individual entries even if their time, card and amounts coincide.
function assignCardNumbers(){
 const cards=records.filter(r=>r.k==='card');
 let next=Math.max(0,...cards.map(r=>r.cardNumber||0))+1;
 for(const r of cards)if(!r.cardNumber)r.cardNumber=next++;
}
assignCardNumbers();
const cardRef=n=>'VC-'+String(n).padStart(4,'0');
function cardLedger(rows){
 const sorted=[...rows].sort((a,b)=>b.date.localeCompare(a.date)||b.cardNumber-a.cardNumber);
 const live=rows.filter(r=>!r.voided);
 const items=sorted.map(r=>[esc(r.date),cardRef(r.cardNumber),esc(r.name),badge(r.action),r.action==='开卡'?'—':usd(r.amount),usd(r.fee),r.voided?'已撤销':r.corrected?'已更正':'已登记',r.voided?'—':'<button class="fb-link" data-card-edit="'+r.cardNumber+'">修改</button>　<button class="fb-link" data-card-void="'+r.cardNumber+'">撤销</button>']);
 return '<section class="card panel"><div class="panelhead"><h2>开卡与充值记录</h2><span class="hint">'+live.length+' 笔有效记录</span></div><p class="fb-note">本期充值本金 '+usd(sum(live))+' · 开卡费及手续费 '+usd(sum(live,'fee'))+'</p>'+table(['发生日期','流水号','卡片别名','类型','充值本金','开卡费 / 手续费','状态','操作'],items)+'</section>';
}
function setupCardFields(form,row){
 const f=form.elements;
 if(row){for(const name of ['date','name','action','amount','fee'])f[name].value=row[name]??''}
 const toggle=()=>{const opening=f.action.value==='开卡';form.querySelector('#principal').hidden=opening;f.amount.disabled=opening};
 f.action.onchange=toggle;toggle();
}
function writeCardRecords(next,form){
 try{localStorage.setItem(key,JSON.stringify(next));records=next;return true}
 catch{let msg=form.querySelector('[role=status]');if(!msg){msg=document.createElement('p');msg.setAttribute('role','status');form.append(msg)}msg.textContent='本次更改未保存，请检查浏览器存储空间。';return false}
}
function saveCardForm(form,original=null){
 const f=form.elements,name=f.name.value.trim();
 if(!name){f.name.setCustomValidity('请填写卡片别名');f.name.oninput=()=>f.name.setCustomValidity('');f.name.reportValidity();return}
 const changes={k:'card',date:f.date.value,name,action:f.action.value,amount:f.action.value==='充值'?f.amount.valueAsNumber:0,fee:f.fee.valueAsNumber};
 const row=original?{...original,...changes,corrected:true}:{...changes,cardNumber:1+Math.max(0,...records.filter(r=>r.k==='card').map(r=>r.cardNumber))};
 const next=original?records.map(r=>r===original?row:r):[...records,row];if(!writeCardRecords(next,form))return;
 $('#modal').close();navigate('card');if(!shown().includes(row)){period=0;render()}toast(cardRef(row.cardNumber)+(original?' 已更正':' 已登记'));
}
document.addEventListener('click',event=>{
 const b=event.target.closest('[data-card-edit],[data-card-void]');if(!b)return;
 const row=records.find(r=>r.k==='card'&&r.cardNumber===Number(b.dataset.cardEdit||b.dataset.cardVoid));if(!row||row.voided)return;
 if(b.dataset.cardEdit){fbDialog('修改记录 · '+cardRef(row.cardNumber),'<form id="card-edit"><div class="formgrid">'+fields('card')+'</div><div class="foot"><button type="button" class="btn" data-close-card>取消</button><button class="btn primary">保存修改</button></div></form>');
 const form=$('#card-edit');setupCardFields(form,row);form.onsubmit=e=>{e.preventDefault();saveCardForm(form,row)};
 }else{fbDialog('撤销这笔记录？','<form id="card-void"><strong>'+cardRef(row.cardNumber)+' · '+esc(row.name)+' · '+esc(row.action)+'</strong><p class="fb-note">'+esc(row.date)+' · 充值本金 '+usd(row.amount)+' · 费用 '+usd(row.fee)+'</p><p>确认后，这笔记录标记为已撤销，费用将从本期成本中扣除。</p><div class="foot"><button type="button" class="btn" data-close-card>返回</button><button class="btn primary">确认撤销</button></div></form>');
 const form=$('#card-void');form.onsubmit=e=>{e.preventDefault();const next=records.map(r=>r===row?{...r,voided:true}:r);if(!writeCardRecords(next,form))return;$('#modal').close();render();toast(cardRef(row.cardNumber)+' 已撤销')};
 }
 $('#modalBody [data-close-card]').onclick=()=>$('#modal').close();
});
