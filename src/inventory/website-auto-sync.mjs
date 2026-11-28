import {createSourceProductMatcher} from './source-website-match.mjs';

const text=(value,max=240)=>String(value??'').trim().slice(0,max);
const sourceStock=value=>['有货','无货'].includes(text(value,40))?text(value,40):null;
const quantity=value=>value===null||value===undefined||value===''||typeof value==='boolean'?NaN:Number(value);
const publishStatus=raw=>{
  const value=raw?.productVO?.publishStatus??raw?.product?.publishStatus??raw?.publishStatus;
  if(value===null||value===undefined||value===''||typeof value==='boolean')return null;
  const parsed=Number(value);
  return [0,1].includes(parsed)?parsed:null;
};
const variants=raw=>{
  const product=raw?.productVO||raw?.product||raw;
  const rows=Array.isArray(product?.productVariantDTOs)?product.productVariantDTOs:Array.isArray(product?.variants)?product.variants:[];
  return rows.map(row=>({
    id:text(row?.id??row?.variantId,160)||null,
    stockQuantity:quantity(row?.productVariantInventoryDTO?.availableStockQuantity??row?.availableStockQuantity??row?.inventory?.availableStockQuantity)
  })).filter(row=>row.id);
};
const resultName=product=>text(product?.sourceName||product?.name||product?.productNumber||product?.remoteProductId,240)||'未命名商品';
const resultState=(product,status,rows)=>({
  publishStatus:status,
  variants:rows,
  stockKnown:rows.length>0&&rows.every(row=>Number.isFinite(row.stockQuantity)),
  stockQuantity:rows.reduce((total,row)=>total+(Number.isFinite(row.stockQuantity)?Math.max(0,Math.floor(row.stockQuantity)):0),0)
});
const concurrent=async(rows,limit,worker)=>{
  let cursor=0;
  const run=async()=>{while(cursor<rows.length){const index=cursor++;await worker(rows[index],index);}};
  await Promise.all(Array.from({length:Math.min(limit,rows.length)},run));
};

export async function runWebsiteAutomation({products,sourceProducts,currentSourceProducts=[],connection,progress=()=>{},targetStock=10,concurrency=3,allowNameFallback=true}={}){
  if(!Array.isArray(products))throw new Error('网站完整商品目录尚未读取');
  if(!Array.isArray(sourceProducts))throw new Error('来源商品对应关系尚未读取');
  if(!connection?.updateProductPublishStatus||!connection?.updateVariantInventories)throw new Error('网站库存或上下架接口暂不可用');
  const resolveSource=createSourceProductMatcher({confirmedSources:sourceProducts,currentSources:currentSourceProducts,websiteProducts:products,allowNameFallback});
  const startedAt=new Date().toISOString(),results=Array(products.length),summary={products:products.length,processed:0,succeeded:0,failed:0,matched:0,unmatched:0,ambiguous:0,sourceAvailable:0,sourceUnavailableOrUnknown:0,inventoryProductsUpdated:0,variantsUpdated:0,published:0,unpublished:0,unchanged:0};
  progress({stage:'自动库存与上下架',phase:'start',current:0,total:products.length,message:`准备自动核对 ${products.length} 款网站商品…`});
  await concurrent(products,concurrency,async(product,index)=>{
    const id=text(product?.remoteProductId,160),name=resultName(product),match=resolveSource(product),source=match.source,stock=sourceStock(source?.stock??source?.sourceStock),sourceBlocked=source?.automationBlockReason||(source?.removed?'来源已移除':source?.identityUncertain?'来源身份待核对':source?.incomplete||source?.hasConflictingBusinessFields?'来源资料不完整或存在冲突':null),targetPublishStatus=match.status==='matched'&&source&&!sourceBlocked&&stock==='有货'?1:0;
    summary[match.status]++;if(targetPublishStatus===1)summary.sourceAvailable++;else summary.sourceUnavailableOrUnknown++;
    let currentPublishStatus=[0,1].includes(quantity(product?.publishStatus))?quantity(product.publishStatus):null,currentVariants=(Array.isArray(product?.variants)?product.variants:[]).map(row=>({id:text(row?.id,160)||null,stockQuantity:quantity(row?.stockQuantity)})).filter(row=>row.id),step='核对',inventoryUpdated=false,listingUpdated=false;
    const failure=(error)=>{
      summary.failed++;
      return {remoteProductId:id,productNumber:product?.productNumber||null,name,ok:false,step,message:text(error?.message||error,360),matchStatus:match.status,matchMethod:match.method||null,matchReason:match.reason||null,targetPublishStatus,...resultState(product,currentPublishStatus,currentVariants)};
    };
    try{
      if(!id)throw new Error('网站商品缺少商品 ID');
      const setListing=async target=>{
        if(currentPublishStatus===target)return;
        step=target===0?'自动下架':'自动上架';
        const raw=await connection.updateProductPublishStatus({productId:id,publishStatus:target});
        if(publishStatus(raw)!==target)throw new Error(`网站回读未确认${target===0?'下架':'上架'}状态`);
        currentPublishStatus=target;listingUpdated=true;
        if(target===0)summary.unpublished++;else summary.published++;
      };
      const setInventory=async()=>{
        step='调整规格库存';
        if(!currentVariants.length)throw new Error('网站未返回任何可调整的商品规格');
        if(currentVariants.some(row=>!Number.isFinite(row.stockQuantity)))throw new Error('网站有规格库存未返回，无法确认调整结果');
        const changed=currentVariants.filter(row=>row.stockQuantity!==targetStock);
        if(!changed.length)return;
        const raw=await connection.updateVariantInventories({productId:id,variants:changed.map(row=>({id:row.id,stockQuantity:targetStock}))});
        const readback=variants(raw),byId=new Map(readback.map(row=>[row.id,row]));
        for(const row of changed)if(byId.get(row.id)?.stockQuantity!==targetStock)throw new Error(`规格 ${row.id} 的库存回读不是 ${targetStock} 件`);
        currentVariants=currentVariants.map(row=>changed.some(item=>item.id===row.id)?{...row,stockQuantity:targetStock}:row);
        inventoryUpdated=true;summary.inventoryProductsUpdated++;summary.variantsUpdated+=changed.length;
      };
      if(targetPublishStatus===0){await setListing(0);await setInventory();}
      else {await setInventory();await setListing(1);}
      if(!inventoryUpdated&&!listingUpdated)summary.unchanged++;
      summary.succeeded++;
      results[index]={remoteProductId:id,productNumber:product?.productNumber||null,name,ok:true,step:'完成',message:match.status==='matched'?(sourceBlocked?`${sourceBlocked}，已安全保持下架`:`来源${stock||'状态未知'}，已达到自动化目标`):match.status==='ambiguous'?`${match.reason||'对应关系不唯一'}，已安全保持下架`:`${match.reason||'来源表无对应记录'}，已安全保持下架`,matchStatus:match.status,matchMethod:match.method||null,matchReason:sourceBlocked||match.reason||null,targetPublishStatus,inventoryUpdated,listingUpdated,...resultState(product,currentPublishStatus,currentVariants)};
    }catch(error){
      let finalError=error;
      if(targetPublishStatus===1&&step==='调整规格库存'&&currentPublishStatus!==0){
        try{
          step='库存失败后保护下架';
          const raw=await connection.updateProductPublishStatus({productId:id,publishStatus:0});
          if(publishStatus(raw)!==0)throw new Error('网站回读未确认保护下架状态');
          currentPublishStatus=0;listingUpdated=true;summary.unpublished++;
          step='调整规格库存';
        }catch(safetyError){
          step='调整规格库存及保护下架';
          finalError=new Error(`${text(error?.message||error,240)}；自动保护下架也失败：${text(safetyError?.message||safetyError,240)}`);
        }
      }
      results[index]=failure(finalError);
    }
    finally{
      summary.processed++;
      progress({stage:'自动库存与上下架',phase:'product',current:summary.processed,total:products.length,product:id,name,message:`正在自动处理 ${summary.processed}/${products.length}：${name} · 成功 ${summary.succeeded} · 失败 ${summary.failed}`});
    }
  });
  const completedAt=new Date().toISOString(),failures=results.filter(row=>!row.ok),relationship=`已匹配 ${summary.matched} 款，安全下架未对应 ${summary.unmatched} 款、关系不明确 ${summary.ambiguous} 款`,message=failures.length?`自动处理完成：成功 ${summary.succeeded} 款，失败 ${summary.failed} 款；${relationship}`:`自动处理完成：${summary.succeeded} 款商品均已达到目标状态；${relationship}`;
  progress({stage:'自动库存与上下架',phase:'complete',current:products.length,total:products.length,message});
  return {schemaVersion:1,status:failures.length?'partial':'complete',startedAt,completedAt,targetStock,summary,results,failures};
}
