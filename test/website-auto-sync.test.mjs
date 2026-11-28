import test from 'node:test';
import assert from 'node:assert/strict';
import {runWebsiteAutomation} from '../src/inventory/website-auto-sync.mjs';

const raw=(product)=>({id:product.remoteProductId,title:product.sourceName,publishStatus:product.publishStatus,productVariantDTOs:product.variants.map(row=>({id:row.id,productVariantInventoryDTO:{availableStockQuantity:row.stockQuantity}}))});
const product=(id,number,status,quantities)=>({remoteProductId:id,productNumber:number,sourceName:`商品 ${number}`,publishStatus:status,stockKnown:true,stockQuantity:quantities.reduce((a,b)=>a+b,0),variants:quantities.map((stockQuantity,index)=>({id:`${id}-${index+1}`,stockQuantity}))});

test('一键自动化按安全顺序把每个规格调为10件，并按来源状态上下架',async()=>{
  const products=[product('1','A',0,[0,3]),product('2','B',1,[2]),product('3','C',1,[10])],web=new Map(products.map(row=>[row.remoteProductId,structuredClone(row)])),writes=[],progress=[];
  const connection={
    updateProductPublishStatus:async({productId,publishStatus})=>{writes.push([productId,'listing',publishStatus]);const row=web.get(productId);row.publishStatus=publishStatus;return raw(row);},
    updateVariantInventories:async({productId,variants})=>{writes.push([productId,'stock',variants.map(row=>[row.id,row.stockQuantity])]);const row=web.get(productId);for(const change of variants)row.variants.find(item=>item.id===change.id).stockQuantity=change.stockQuantity;return raw(row);}
  };
  const run=await runWebsiteAutomation({products,sourceProducts:[{businessId:'A',stock:'有货'},{businessId:'B',stock:'无货'}],connection,progress:value=>progress.push(value),concurrency:1});
  assert.equal(run.status,'complete');
  assert.deepEqual(writes,[['1','stock',[['1-1',10],['1-2',10]]],['1','listing',1],['2','listing',0],['2','stock',[['2-1',10]]],['3','listing',0]]);
  assert.deepEqual(run.summary,{products:3,processed:3,succeeded:3,failed:0,matched:2,unmatched:1,ambiguous:0,sourceAvailable:1,sourceUnavailableOrUnknown:2,inventoryProductsUpdated:2,variantsUpdated:3,published:1,unpublished:2,unchanged:0});
  assert.deepEqual(run.results.map(row=>({id:row.remoteProductId,status:row.publishStatus,stock:row.variants.map(item=>item.stockQuantity)})),[{id:'1',status:1,stock:[10,10]},{id:'2',status:0,stock:[10]},{id:'3',status:0,stock:[10]}]);
  assert.match(progress.at(-1).message,/均已达到目标状态/);

  writes.length=0;
  const second=await runWebsiteAutomation({products:run.results.map((row,index)=>({...products[index],publishStatus:row.publishStatus,variants:row.variants})),sourceProducts:[{businessId:'A',stock:'有货'},{businessId:'B',stock:'无货'}],connection,concurrency:1});
  assert.equal(second.status,'complete');assert.equal(second.summary.unchanged,3);assert.deepEqual(writes,[],'第二次同步对已达标商品不重复写网站');
});

test('网站编号尚未写入对应表时，只允许来源和网站都唯一的完全同名商品自动上架',async()=>{
  const products=[{...product('1','SP-1',0,[10]),sourceName:'YB03'}],writes=[];
  const connection={
    updateProductPublishStatus:async({productId,publishStatus})=>{writes.push([productId,'listing',publishStatus]);products[0].publishStatus=publishStatus;return raw(products[0]);},
    updateVariantInventories:async()=>{throw Error('库存已达标，不应重复写入');}
  };
  const run=await runWebsiteAutomation({products,sourceProducts:[],currentSourceProducts:[{sourceName:'YB03',stock:'有货'}],connection});
  assert.equal(run.status,'complete');assert.equal(run.results[0].matchStatus,'matched');assert.equal(run.results[0].matchMethod,'商品名称唯一精确匹配');
  assert.equal(run.results[0].publishStatus,1);assert.deepEqual(writes,[['1','listing',1]]);assert.equal(run.summary.matched,1);
});

test('一键同步正式执行时，唯一同名关系未成功保存不得继续上架',async()=>{
  const products=[{...product('1','SP-1',0,[10]),sourceName:'YB03'}],writes=[];
  const connection={
    updateProductPublishStatus:async({productId,publishStatus})=>{writes.push([productId,'listing',publishStatus]);products[0].publishStatus=publishStatus;return raw(products[0]);},
    updateVariantInventories:async()=>{throw Error('库存已达标，不应重复写入');}
  };
  const run=await runWebsiteAutomation({products,sourceProducts:[],currentSourceProducts:[{sourceName:'YB03',stock:'有货'}],connection,allowNameFallback:false});
  assert.equal(run.status,'complete');assert.equal(run.results[0].matchStatus,'unmatched');assert.match(run.results[0].matchReason,/尚未保存/);
  assert.equal(run.results[0].publishStatus,0);assert.deepEqual(writes,[],'未保存正式编号时不得产生上架写入');
});

test('同名来源、同名网站或已有其它确认对应时不得靠名称误上架',async()=>{
  const duplicateSources=[{...product('1','SP-1',0,[10]),sourceName:'YB03'}],connection={updateProductPublishStatus:async()=>{throw Error('不得上架');},updateVariantInventories:async()=>{throw Error('库存已达标');}};
  let run=await runWebsiteAutomation({products:duplicateSources,sourceProducts:[],currentSourceProducts:[{sourceName:'YB03',stock:'有货'},{sourceName:'YB03',stock:'有货'}],connection});
  assert.equal(run.results[0].matchStatus,'ambiguous');assert.equal(run.results[0].publishStatus,0);

  const websites=[{...product('1','SP-1',0,[10]),sourceName:'YB03'},{...product('2','SP-2',0,[10]),sourceName:'YB03'}];
  run=await runWebsiteAutomation({products:websites,sourceProducts:[],currentSourceProducts:[{sourceName:'YB03',stock:'有货'}],connection});
  assert.deepEqual(run.results.map(row=>row.matchStatus),['ambiguous','ambiguous']);assert.equal(run.summary.ambiguous,2);

  const occupied=[{...product('1','SP-1',0,[10]),sourceName:'其它网站名称'},{...product('2','SP-2',0,[10]),sourceName:'YB03'}];
  run=await runWebsiteAutomation({products:occupied,sourceProducts:[{businessId:'SP-1',sourceName:'YB03',stock:'有货'}],currentSourceProducts:[{sourceName:'YB03',stock:'有货'}],connection});
  assert.equal(run.results[0].matchStatus,'matched');assert.equal(run.results[1].matchStatus,'ambiguous');assert.match(run.results[1].matchReason,/对应其它网站商品/);

  const duplicateNumber=[{...product('1','SP-DUP',0,[10]),sourceName:'商品甲'},{...product('2','SP-DUP',0,[10]),sourceName:'商品乙'}];
  run=await runWebsiteAutomation({products:duplicateNumber,sourceProducts:[{businessId:'SP-DUP',sourceName:'来源商品',stock:'有货'}],connection});
  assert.deepEqual(run.results.map(row=>row.matchStatus),['ambiguous','ambiguous']);assert.ok(run.results.every(row=>/编号对应多个/.test(row.matchReason)));

  run=await runWebsiteAutomation({products:duplicateNumber,sourceProducts:[],currentSourceProducts:[{sourceName:'商品甲',stock:'有货'},{sourceName:'商品乙',stock:'有货'}],connection});
  assert.deepEqual(run.results.map(row=>row.matchStatus),['ambiguous','ambiguous'],'编号重复时即使名称各自唯一也不得自动确认对应');
});

test('唯一同名兼容匹配不得绕过人工忽略、待确认或来源冲突',async()=>{
  const products=[{...product('1','SP-1',1,[6]),sourceName:'YB03'}],writes=[],connection={
    updateProductPublishStatus:async({publishStatus})=>{writes.push(['listing',publishStatus]);products[0].publishStatus=publishStatus;return raw(products[0]);},
    updateVariantInventories:async({variants})=>{writes.push(['stock']);for(const change of variants)products[0].variants.find(v=>v.id===change.id).stockQuantity=change.stockQuantity;return raw(products[0]);}
  };
  const run=await runWebsiteAutomation({products,sourceProducts:[],currentSourceProducts:[{sourceName:'YB03',stock:'有货',identityUncertain:true,automationBlockReason:'来源商品已在本机明确忽略'}],connection});
  assert.equal(run.results[0].targetPublishStatus,0);assert.equal(run.results[0].publishStatus,0);assert.match(run.results[0].message,/明确忽略.*安全保持下架/);assert.deepEqual(writes,[['listing',0],['stock']]);
});

test('需要下架的商品必须先确认下架，失败后不再补库存，其它商品继续',async()=>{
  const products=[product('1','A',1,[0]),product('2','B',0,[5])],writes=[];
  const connection={
    updateProductPublishStatus:async({productId})=>{writes.push([productId,'listing']);throw Error('虚构下架失败');},
    updateVariantInventories:async({productId,variants})=>{writes.push([productId,'stock']);const row=products.find(item=>item.remoteProductId===productId);for(const change of variants)row.variants.find(item=>item.id===change.id).stockQuantity=change.stockQuantity;return raw(row);}
  };
  const run=await runWebsiteAutomation({products,sourceProducts:[],connection,concurrency:1});
  assert.equal(run.status,'partial');assert.equal(run.failures.length,1);assert.equal(run.failures[0].step,'自动下架');assert.match(run.failures[0].message,/虚构下架失败/);
  assert.deepEqual(writes,[['1','listing'],['2','stock']],'下架失败的商品不得继续补库存，后续商品仍继续处理');
  assert.equal(run.results[1].publishStatus,0);assert.deepEqual(run.results[1].variants.map(row=>row.stockQuantity),[10]);
});

test('库存回读不等于10件时保留失败原因且不自动上架',async()=>{
  const products=[product('1','A',0,[0])],writes=[];
  const connection={
    updateProductPublishStatus:async payload=>{writes.push(['listing',payload]);return raw(products[0]);},
    updateVariantInventories:async payload=>{writes.push(['stock',payload]);return raw(products[0]);}
  };
  const run=await runWebsiteAutomation({products,sourceProducts:[{businessId:'A',stock:'有货'}],connection});
  assert.equal(run.status,'partial');assert.equal(run.failures[0].step,'调整规格库存');assert.match(run.failures[0].message,/回读不是 10 件/);assert.equal(writes.some(row=>row[0]==='listing'),false);
});

test('网站未返回规格库存时记录失败，不能把空值当成0件写入',async()=>{
  const products=[product('1','A',1,[0])];products[0].variants[0].stockQuantity=null;const writes=[];
  const connection={updateProductPublishStatus:async({publishStatus})=>{writes.push(['listing',publishStatus]);products[0].publishStatus=publishStatus;return raw(products[0]);},updateVariantInventories:async()=>{writes.push(['stock']);}};
  const run=await runWebsiteAutomation({products,sourceProducts:[{businessId:'A',stock:'有货'}],connection});
  assert.equal(run.status,'partial');assert.match(run.failures[0].message,/规格库存未返回/);assert.deepEqual(writes,[['listing',0]],'库存无法确认时，原先上架的商品要保护下架');assert.equal(run.failures[0].publishStatus,0);
});

test('来源无对应且网站未返回规格时，仍先下架再显示库存失败',async()=>{
  const products=[product('1','A',1,[])],writes=[];
  const connection={updateProductPublishStatus:async({publishStatus})=>{writes.push(['listing',publishStatus]);products[0].publishStatus=publishStatus;return raw(products[0]);},updateVariantInventories:async()=>{writes.push(['stock']);}};
  const run=await runWebsiteAutomation({products,sourceProducts:[],connection});
  assert.equal(run.status,'partial');assert.match(run.failures[0].message,/未返回任何可调整/);assert.deepEqual(writes,[['listing',0]]);assert.equal(run.failures[0].publishStatus,0);
});
