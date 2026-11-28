import {runWebsiteAutomation} from './website-auto-sync.mjs';

export async function runDailyInventorySync({orchestrator,catalog,connection,progress=()=>{},refreshInventory=async()=>{},closeSource=async()=>{},recordAutomation=async()=>null}){
  const source=await orchestrator.syncSourceLocal();await refreshInventory();
  const mapping=source.mapping||{},needsConfirmation=Number(mapping.needsConfirmation||0),pendingNumber=Number(mapping.pendingNumber||0);
  try{
    progress({stage:'一键同步',message:'来源快照已保存，正在读取完整网站商品目录…',phase:'website-catalog'});
    const mappingCatalog=await catalog.syncMappingCatalog({listPage:request=>connection.listProductsPage(request)});
    if(typeof orchestrator.reconcileSourceRelations==='function'){
      progress({stage:'一键同步',message:'正在用最新网站目录刷新商品对应关系…',phase:'source-relations'});
      await orchestrator.reconcileSourceRelations();
    }
    if(typeof orchestrator.reconcileAutomaticWebsiteRelations==='function'){
      progress({stage:'一键同步',message:'正在保存唯一且完全同名的商品对应关系…',phase:'source-relations'});
      await orchestrator.reconcileAutomaticWebsiteRelations(mappingCatalog.mappingCatalog||[]);
    }
    const confirmed=await orchestrator.confirmedSourceProducts();
    const localBeforeAutomation=typeof orchestrator.localInventory==='function'?await orchestrator.localInventory():null,currentSourceProducts=typeof orchestrator.automationSourceProducts==='function'?await orchestrator.automationSourceProducts():localBeforeAutomation?.latestCollection?.products||[];
    const automation=await runWebsiteAutomation({products:mappingCatalog.mappingCatalog||[],sourceProducts:confirmed,currentSourceProducts,connection,progress,allowNameFallback:false});
    await catalog.applyAutomationRun(automation);
    let view;
    const normalize=value=>String(value||'').normalize('NFKC').toUpperCase().replace(/[\s_-]+/g,'');
    const websiteNumbers=new Set((mappingCatalog.mappingCatalog||[]).map(product=>normalize(product.productNumber)));
    if(confirmed.some(row=>websiteNumbers.has(normalize(row.businessId)))){
      progress({stage:'一键同步',message:'正在核对已确认商品；新品与疑似替换单独保留待办…',phase:'reconcile'});
      const local=await orchestrator.localInventory();
      await catalog.reconcileSourceAndWebsite({sourceProducts:confirmed,sourceSnapshotProducts:local.latestCollection?.products||[],sourceUpdatedAt:local.latestCollection?.capturedAt,listPage:request=>connection.listProductsPage(request)});
      view=await catalog.applyReconciliation();
    }else view=await catalog.getView();
    const automationReadback=await recordAutomation(automation),sourceChanges=await orchestrator.sourceChanges(view,'verified',{applyReviewed:true,...(automationReadback?{verifiedReads:automationReadback.verifiedReads,priceCompletions:automationReadback.priceCompletions}: {})}),pending=view.dailyPending||[],pendingSummary={replenish:pending.filter(item=>item.kind==='replenish').length,publish:pending.filter(item=>item.kind==='publish').length,unpublish:pending.filter(item=>item.kind==='unpublish').length};
    await connection.markProductVerified('已通过来源与网站一键核对验证');
    await closeSource();
    const failed=automation.failures.length,reason=failed?`${failed} 款商品自动处理失败；${automation.failures[0].name}：${automation.failures[0].step} · ${automation.failures[0].message}`:null;
    const relationSummary=`已匹配 ${automation.summary.matched} 款，未对应安全下架 ${automation.summary.unmatched} 款，关系不明确 ${automation.summary.ambiguous} 款`;
    progress({stage:'完成',message:failed?`来源与网站核对完成；自动处理成功 ${automation.summary.succeeded} 款，失败 ${failed} 款；${relationSummary}。`:`来源与网站核对及自动处理完成；${automation.summary.products} 款商品均已核对；${relationSummary}。`,phase:'complete'});
    return {outcome:failed?'automation_partial':'complete',reason,catalog:view,automation,sourceChanges,status:await connection.status(),mappingCatalogCaptured:mappingCatalog.mappingCatalogRun?.captured||0,pendingSummary,needsConfirmation,pendingNumber};
  }catch(error){
    const view=await catalog.getView(),sourceChanges=await orchestrator.sourceChanges(view,'failed',{applyReviewed:true});
    return {outcome:'website_failed',catalog:view,sourceChanges,status:await connection.status(),reason:error.message,needsConfirmation,pendingNumber};
  }
}
