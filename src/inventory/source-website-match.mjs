const text=(value,max=240)=>String(value??'').trim().slice(0,max);

export const normalizedWebsiteIdentifier=value=>text(value,160).normalize('NFKC').toLocaleUpperCase('en-US').replace(/[\s_-]+/gu,'');
export const normalizedWebsiteSourceName=value=>text(value,240).normalize('NFKC').replace(/\s+/gu,' ').toLocaleLowerCase('en-US');

const index=(rows,key)=>{
  const result=new Map();
  for(const row of rows||[]){
    const value=key(row);if(!value)continue;
    const values=result.get(value)||[];values.push(row);result.set(value,values);
  }
  return result;
};

// One resolver is shared by source integration and website automation so the
// same product cannot be "matched" in one screen and "missing" in another.
// Exact names are only a legacy bridge: both the source and website side must
// be unique, and an existing confirmed relation always owns the product.
export function createSourceProductMatcher({confirmedSources=[],currentSources=[],websiteProducts=[],allowNameFallback=true}={}){
  const confirmed=Array.isArray(confirmedSources)?confirmedSources.filter(row=>row&&typeof row==='object'):[];
  const current=(Array.isArray(currentSources)&&currentSources.length?currentSources:confirmed.filter(row=>!row.removed&&!row.identityUncertain)).filter(row=>row&&typeof row==='object');
  const websites=Array.isArray(websiteProducts)?websiteProducts.filter(row=>row&&typeof row==='object'):[];
  const byBusiness=index(confirmed,row=>normalizedWebsiteIdentifier(row.businessId));
  const currentByName=index(current,row=>normalizedWebsiteSourceName(row.sourceName));
  const confirmedByName=index(confirmed,row=>normalizedWebsiteSourceName(row.sourceName));
  const websitesByName=index(websites,row=>normalizedWebsiteSourceName(row.sourceName||row.name));
  const websiteIdentifiers=new Map();
  for(const website of websites)for(const value of [website?.productNumber,website?.sourceSpu,website?.remoteProductId]){
    const identifier=normalizedWebsiteIdentifier(value);if(!identifier)continue;
    const owners=websiteIdentifiers.get(identifier)||[];if(!owners.some(owner=>owner===website))owners.push(website);websiteIdentifiers.set(identifier,owners);
  }

  return product=>{
    const identifiers=[product?.productNumber,product?.sourceSpu,product?.remoteProductId].map(normalizedWebsiteIdentifier).filter(Boolean);
    if(identifiers.some(identifier=>(websiteIdentifiers.get(identifier)||[]).length>1))return {status:'ambiguous',source:null,method:null,reason:'网站商品编号对应多个商品'};
    for(const identifier of identifiers){
      const candidates=byBusiness.get(identifier)||[];
      if(candidates.length===1){
        return {status:'matched',source:candidates[0],method:'商品编号精确匹配'};
      }
      if(candidates.length>1)return {status:'ambiguous',source:null,method:null,reason:'同一网站编号对应多个来源商品'};
    }

    if(!allowNameFallback)return {status:'unmatched',source:null,method:null,reason:'唯一同名对应尚未保存为正式商品编号'};

    const name=normalizedWebsiteSourceName(product?.sourceName||product?.name);
    if(!name)return {status:'unmatched',source:null,method:null,reason:'网站商品缺少可核对的名称'};
    const sources=currentByName.get(name)||[],sameNameWebsites=websitesByName.get(name)||[];
    if(sources.length>1)return {status:'ambiguous',source:null,method:null,reason:'来源表存在多个完全同名商品'};
    if(sameNameWebsites.length>1)return {status:'ambiguous',source:null,method:null,reason:'网站存在多个完全同名商品'};
    if(sources.length!==1)return {status:'unmatched',source:null,method:null,reason:'来源表无唯一精确对应记录'};

    const occupied=(confirmedByName.get(name)||[]).filter(row=>{
      const businessId=normalizedWebsiteIdentifier(row.businessId),owners=websiteIdentifiers.get(businessId)||[];
      return Boolean(businessId&&owners.some(owner=>String(owner?.remoteProductId)!==String(product?.remoteProductId))&&!identifiers.includes(businessId));
    });
    if(occupied.length)return {status:'ambiguous',source:null,method:null,reason:'同名来源商品已确认对应其它网站商品'};
    return {status:'matched',source:sources[0],method:'商品名称唯一精确匹配'};
  };
}
