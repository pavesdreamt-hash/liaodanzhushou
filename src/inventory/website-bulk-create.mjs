import {sameSourceIdentity} from '../sync/source-changes.mjs';
import {sourceModel} from '../mapping/source-key.mjs';

const text=(value,max=240)=>String(value??'').trim().slice(0,max);
const fullName=value=>text(value,300).normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
const model=value=>sourceModel(text(value,300));
const exactWebsiteCandidates=(source,products)=>{
  const name=fullName(source?.sourceName),sourceCode=model(source?.sourceName);
  return (products||[]).filter(product=>fullName(product?.sourceName||product?.name)===name||(sourceCode&&text(product?.sourceSpu,160).normalize('NFKC').toUpperCase()===sourceCode));
};
const result=(source,status,values={})=>({sourceKey:source.sourceKey,sourceName:source.sourceName,name:source.sourceName,status,ok:status!=='failed',...values});

export async function createAvailableWebsiteProducts({orchestrator,catalog,unified,bridge,websiteProducts=[],progress=()=>{},previewOnly=false}={}){
  if(!orchestrator?.automationSourceProducts||!orchestrator?.saveCreatedWebsiteRelation)throw new Error('网站新商品对应服务暂不可用');
  if(!catalog?.batchRecords||!unified?.view||!bridge?.plan||!bridge?.execute||!bridge?.recover)throw new Error('网站新商品创建服务暂不可用');
  const [sources,inventory]=await Promise.all([orchestrator.automationSourceProducts(),unified.view()]),known=[...(websiteProducts||[])],rows=[],held=[];
  for(const source of sources){
    if(source.stock!=='有货')continue;
    const matches=inventory.rows.filter(row=>row.source&&sameSourceIdentity(row.source,source));
    if(matches.length!==1){held.push(result(source,'held',{step:'核对来源身份',message:'来源商品无法唯一定位到本机商品'}));continue;}
    const row=matches[0];
    if(source.automationBlockReason){held.push(result(source,'held',{step:'核对来源身份',message:source.automationBlockReason}));continue;}
    if(row.remoteProductId){
      if(row.local?.remoteProductId===row.remoteProductId)rows.push({source,row,mode:'relation'});
      continue;
    }
    if(!row.local||row.imageCount<1){held.push(result(source,'held',{step:'等待商品图片',message:'本机尚无可上传图片，按本次确认暂不创建'}));continue;}
    const existing=exactWebsiteCandidates(source,known);
    if(existing.length){held.push(result(source,'held',{step:'网站商品查重',message:existing.length===1?'网站已有同名或同型号候选，未重复创建':'网站有多个同名或同型号候选，未重复创建'}));continue;}
    rows.push({source,row,mode:row.local.websiteImport?'recover':'create'});
  }
  const summary={eligible:rows.length,created:0,recovered:0,relationsSaved:0,heldNoImage:held.filter(row=>row.step==='等待商品图片').length,heldReview:held.filter(row=>row.step!=='等待商品图片').length,failed:0},results=[];
  if(previewOnly)return {schemaVersion:1,status:'preview',summary,eligible:rows.map(({source,row,mode})=>({sourceKey:source.sourceKey,sourceName:source.sourceName,key:row.key,mode,imageCount:row.imageCount})),results,failures:[],held};
  progress({stage:'批量创建网站商品',phase:'start',current:0,total:rows.length,message:`已核对可创建 ${rows.length} 款，正在逐款创建为未上架商品…`});
  let consecutiveFailures=0,stoppedEarly=false;
  for(let index=0;index<rows.length;index++){
    const item=rows[index],{source}=item;let stage=item.mode==='relation'?'保存正式对应':item.mode==='recover'?'核对上次创建结果':'创建未上架商品';
    try{
      let remoteProductId=item.row.remoteProductId;
      if(item.mode==='recover'){
        const info=await bridge.info({key:item.row.key}),created=await bridge.recover({key:item.row.key,fingerprint:info.fingerprint},{catalogProducts:known});remoteProductId=created.remoteProductId;summary.recovered++;
      }else if(item.mode==='create'){
        const plan=await bridge.plan({key:item.row.key}),created=await bridge.execute({token:plan.token,confirmed:true},{catalogProducts:known});remoteProductId=created.remoteProductId;summary.created++;
      }
      stage='保存正式对应';
      const records=await catalog.batchRecords(),record=records.find(product=>String(product.remoteProductId)===String(remoteProductId));
      if(!record?.productNumber)throw new Error('网站已返回商品 ID，但本机尚未读到可保存的网站商品编号');
      await orchestrator.saveCreatedWebsiteRelation({sourceKey:source.sourceKey,businessId:record.productNumber,remoteProductId:record.remoteProductId});summary.relationsSaved++;
      if(!known.some(product=>String(product.remoteProductId)===String(record.remoteProductId)))known.push(record);
      results.push(result(source,item.mode==='relation'?'linked':item.mode==='recover'?'recovered':'created',{step:'创建并保存对应',message:'已创建为未上架商品并回读保存网站 ID',remoteProductId:record.remoteProductId,productNumber:record.productNumber}));consecutiveFailures=0;
    }catch(error){const message=text(error?.message||error,480);summary.failed++;consecutiveFailures++;results.push(result(source,'failed',{step:stage,message}));await orchestrator.log?.('批量创建网站商品失败',`${source.sourceName}：${stage} · ${message}`,{sourceName:source.sourceName,step:stage});}
    const latest=results.at(-1),suffix=latest?.ok?'':` · 原因：${latest?.message||'未知失败'}`;
    progress({stage:'批量创建网站商品',phase:'product',current:index+1,total:rows.length,name:source.sourceName,message:`正在创建 ${index+1}/${rows.length}：${source.sourceName} · 成功 ${results.filter(row=>row.ok).length} · 失败 ${summary.failed}${suffix}`});
    if(consecutiveFailures>=3&&results.every(row=>!row.ok)){stoppedEarly=true;held.push(...rows.slice(index+1).map(({source:next})=>result(next,'held',{step:'批次安全停止',message:'连续三款均创建失败，已停止后续提交；修复后可安全重试'})));break;}
  }
  const failures=results.filter(row=>!row.ok),completedAt=new Date().toISOString();
  progress({stage:'批量创建网站商品',phase:'complete',current:results.length,total:rows.length,message:stoppedEarly?`连续三款创建失败，已安全停止后续 ${rows.length-results.length} 款；请查看失败原因，修复后重试。`:failures.length?`创建阶段完成：成功 ${results.length-failures.length} 款，失败 ${failures.length} 款；无图商品继续保留。`:`创建阶段完成：${rows.length} 款均已创建并保存对应；无图商品继续保留。`});
  return {schemaVersion:1,status:failures.length?'partial':'complete',completedAt,stoppedEarly,summary,results,failures,held};
}
