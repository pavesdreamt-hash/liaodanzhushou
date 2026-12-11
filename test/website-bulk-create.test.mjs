import test from 'node:test';
import assert from 'node:assert/strict';
import {createAvailableWebsiteProducts} from '../src/inventory/website-bulk-create.mjs';

const source=(sourceKey,sourceName,sourceRow)=>({sourceKey,sourceName,sourceRow,sourceRows:[{sourceRow}],stock:'有货'});
const row=(source,imageCount=1)=>({key:'source:'+source.sourceKey,source,sourceName:source.sourceName,code:source.sourceName,remoteProductId:null,imageCount,local:{id:'local-'+source.sourceKey,name:source.sourceName,websiteImport:null}});

test('批量创建只处理有图未对应商品，无图保留且逐款保存正式关系',async()=>{
  const ready=source('ready','READY',2),noImage=source('no-image','NOIMAGE',3),rows=[row(ready),row(noImage,0)],saved=[];
  const orchestrator={automationSourceProducts:async()=>[ready,noImage],saveCreatedWebsiteRelation:async relation=>saved.push(relation)};
  const catalog={batchRecords:async()=>[{remoteProductId:'remote-ready',productNumber:'SP-READY',sourceName:'READY',sourceSpu:'LDA-local-ready'}]};
  const bridge={plan:async({key})=>({token:key}),execute:async()=>({remoteProductId:'remote-ready'}),recover:async()=>{throw Error('不应恢复')}};
  const result=await createAvailableWebsiteProducts({orchestrator,catalog,unified:{view:async()=>({rows})},bridge,websiteProducts:[]});
  assert.deepEqual(result.summary,{eligible:1,created:1,recovered:0,relationsSaved:1,heldNoImage:1,heldReview:0,failed:0});
  assert.deepEqual(saved,[{sourceKey:'ready',businessId:'SP-READY',remoteProductId:'remote-ready'}]);
  assert.equal(result.held[0].step,'等待商品图片');
});

test('单款创建失败不阻断后续商品，网站同名候选不重复创建',async()=>{
  const failed=source('failed','FAILED',2),later=source('later','LATER',3),existing=source('existing','EXISTING',4),rows=[row(failed),row(later),row(existing)],saved=[];
  const orchestrator={automationSourceProducts:async()=>[failed,later,existing],saveCreatedWebsiteRelation:async relation=>saved.push(relation)};
  const catalog={batchRecords:async()=>[{remoteProductId:'remote-later',productNumber:'SP-LATER',sourceName:'LATER',sourceSpu:'LDA-local-later'}]};
  const bridge={plan:async({key})=>({token:key}),execute:async({token})=>{if(token.includes('failed'))throw Error('虚构创建失败');return {remoteProductId:'remote-later'};},recover:async()=>{throw Error('不应恢复')}};
  const result=await createAvailableWebsiteProducts({orchestrator,catalog,unified:{view:async()=>({rows})},bridge,websiteProducts:[{remoteProductId:'existing-web',sourceName:'EXISTING',sourceSpu:'OLD'}]});
  assert.equal(result.status,'partial');assert.equal(result.summary.eligible,2);assert.equal(result.summary.created,1);assert.equal(result.summary.failed,1);assert.equal(result.summary.heldReview,1);
  assert.equal(result.results.find(item=>item.sourceKey==='failed').message,'虚构创建失败');assert.equal(saved[0].sourceKey,'later');
});

test('只读预检返回可创建清单且不调用网站创建',async()=>{
  const ready=source('ready','READY',2);let writes=0;
  const result=await createAvailableWebsiteProducts({orchestrator:{automationSourceProducts:async()=>[ready],saveCreatedWebsiteRelation:async()=>writes++},catalog:{batchRecords:async()=>[]},unified:{view:async()=>({rows:[row(ready)]})},bridge:{plan:async()=>{writes++;},execute:async()=>{writes++;},recover:async()=>{writes++;}},previewOnly:true});
  assert.equal(result.status,'preview');assert.equal(result.summary.eligible,1);assert.equal(result.eligible[0].sourceName,'READY');assert.equal(writes,0);
});

test('首批连续三款均失败时安全停止后续提交并记录原因',async()=>{
  const sources=[1,2,3,4].map(index=>source('s'+index,'S'+index,index+1)),logs=[];let creates=0;
  const result=await createAvailableWebsiteProducts({orchestrator:{automationSourceProducts:async()=>sources,saveCreatedWebsiteRelation:async()=>{},log:async(...args)=>logs.push(args)},catalog:{batchRecords:async()=>[]},unified:{view:async()=>({rows:sources.map(value=>row(value))})},bridge:{plan:async({key})=>({token:key}),execute:async()=>{creates++;throw Error('共同失败');},recover:async()=>{}}});
  assert.equal(creates,3);assert.equal(result.stoppedEarly,true);assert.equal(result.failures.length,3);assert.equal(result.held.filter(item=>item.step==='批次安全停止').length,1);assert.equal(logs.length,3);
});
