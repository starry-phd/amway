import {media,routes} from './media-map.mjs';
const security={'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'strict-origin-when-cross-origin'};
// 2026-12-09: 搬到 starry.phd 帳號後，網站檔案改放 R2（bucket: amway-hglobal-restored）。
// assets() 提供與原本 Workers Static Assets (env.ASSETS) 相同的 fetch 介面，其餘邏輯不變。
const assetHeaders={...security,'Permissions-Policy':'camera=(), microphone=(), geolocation=()','Strict-Transport-Security':'max-age=86400','Cache-Control':'public, max-age=0, must-revalidate','Accept-Ranges':'bytes'};
function assets(env){return {async fetch(request){
  const u=new URL(request.url);let key;try{key=decodeURIComponent(u.pathname).replace(/^\/+/,'');}catch{return new Response(null,{status:404});}
  if(!key)return new Response(null,{status:404});
  let range;const rh=request.headers.get('Range');
  if(rh){const m=/^bytes=(\d*)-(\d*)$/.exec(rh);if(m&&(m[1]||m[2])){if(!m[1])range={suffix:Number(m[2])};else if(m[2])range={offset:Number(m[1]),length:Number(m[2])-Number(m[1])+1};else range={offset:Number(m[1])};}}
  const inm=request.headers.get('If-None-Match');
  if(inm||request.method==='HEAD'){const head=await env.SITE.head(key);if(!head)return new Response(null,{status:404});
    const h=new Headers(assetHeaders);h.set('Content-Type',head.httpMetadata?.contentType||'application/octet-stream');h.set('ETag',head.httpEtag);
    if(inm&&inm===head.httpEtag)return new Response(null,{status:304,headers:h});
    if(request.method==='HEAD'){h.set('Content-Length',String(head.size));return new Response(null,{status:200,headers:h});}}
  let obj;try{obj=await env.SITE.get(key,range?{range}:undefined);}catch{return new Response(null,{status:416,headers:security});}
  if(!obj)return new Response(null,{status:404});
  const headers=new Headers(assetHeaders);headers.set('Content-Type',obj.httpMetadata?.contentType||'application/octet-stream');headers.set('ETag',obj.httpEtag);
  if(range&&obj.range){const off=obj.range.offset??(obj.size-obj.range.suffix);const len=obj.range.length??(obj.size-off);headers.set('Content-Range','bytes '+off+'-'+(off+len-1)+'/'+obj.size);headers.set('Content-Length',String(len));return new Response(obj.body,{status:206,headers});}
  headers.set('Content-Length',String(obj.size));return new Response(obj.body,{status:200,headers});
}};}
function notFound(){return new Response('<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>找不到頁面 · H-Global</title><body><h1>找不到這個頁面</h1><a href="/">返回首頁</a>　<a href="/catalog.html">瀏覽網站內容</a></body></html>',{status:404,headers:{...security,'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});}
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(!['GET','HEAD'].includes(request.method))return new Response('Method Not Allowed',{status:405,headers:{Allow:'GET, HEAD',...security}});
  let pathname;try{pathname=decodeURIComponent(url.pathname);}catch{return notFound();}
  if(/\.(?:sql|php|env|toml|py|cjs|mjs|map)$/i.test(pathname)||pathname.startsWith('/wp-admin')||pathname.startsWith('/.'))return notFound();
  const legacyId=url.searchParams.get('p')||url.searchParams.get('page_id');
  const target=legacyId?routes['id:'+legacyId]:routes[pathname.replace(/\/$/,'')];
  if(target&&target!==url.pathname){const next=new URL(target,url);return Response.redirect(next.href,301);}
  if(legacyId&&!target)return notFound();
  const item=media[pathname];
  if(item){
   const etag='"'+item.hash+'"';const headers=new Headers({...security,'Content-Type':item.type,'Accept-Ranges':'bytes','ETag':etag,'Cache-Control':'public, max-age=86400'});
   if(request.headers.get('If-None-Match')===etag)return new Response(null,{status:304,headers});
   let start=0,end=item.size-1,status=200;let range=request.headers.get('Range');
   if(request.headers.has('If-Range')&&request.headers.get('If-Range')!==etag)range=null;
   if(range){
    const match=/^bytes=(\d*)-(\d*)$/.exec(range);
    if(!match||(!match[1]&&!match[2]))return new Response(null,{status:416,headers:{...security,'Content-Range':'bytes */'+item.size}});
    if(!match[1]){const suffix=Number(match[2]);if(!Number.isSafeInteger(suffix)||suffix<=0)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+item.size}});start=Math.max(0,item.size-suffix);}
    else {start=Number(match[1]);if(match[2])end=Math.min(Number(match[2]),end);}
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=item.size)return new Response(null,{status:416,headers:{...security,'Content-Range':'bytes */'+item.size}});
    status=206;headers.set('Content-Range',`bytes ${start}-${end}/${item.size}`);
   }
   headers.set('Content-Length',String(end-start+1));
   if(request.method==='HEAD')return new Response(null,{status,headers});
   let index=Math.floor(start/item.chunkSize),reader=null,skip=0,chunkRemaining=0,remaining=end-start+1,cancelled=false;
   const stream=new ReadableStream({
    async pull(controller){
     try{
      while(!cancelled&&remaining>0){
       if(!reader){
        const localStart=index===Math.floor(start/item.chunkSize)?start%item.chunkSize:0;
        const localEnd=Math.min(end-index*item.chunkSize,item.chunkSize-1);
        const chunkURL=new URL(item.parts[index],url);
        const response=await assets(env).fetch(new Request(chunkURL,{headers:{Range:`bytes=${localStart}-${localEnd}`}}));
        if(!response.ok||!response.body)throw new Error('Asset stream unavailable');
        reader=response.body.getReader();skip=response.status===206?0:localStart;chunkRemaining=localEnd-localStart+1;index++;
       }
       const next=await reader.read();
       if(next.done){reader=null;if(chunkRemaining>0)throw new Error('Incomplete asset stream');continue;}
       let chunk=next.value;
       if(skip){const count=Math.min(skip,chunk.byteLength);skip-=count;chunk=chunk.subarray(count);}
       if(!chunk.byteLength)continue;
       const count=Math.min(chunkRemaining,remaining,chunk.byteLength);const output=chunk.subarray(0,count);chunkRemaining-=count;remaining-=count;
       if(chunkRemaining===0){await reader.cancel();reader=null;}
       controller.enqueue(output);
       if(remaining===0)controller.close();
       return;
      }
      if(!cancelled)controller.close();
     }catch(error){if(reader)await reader.cancel().catch(()=>{});controller.error(error);}
    },
    async cancel(){cancelled=true;if(reader)await reader.cancel();}
   });
   return new Response(stream,{status,headers});
  }
  const assetURL=new URL(url);if(pathname==='/')assetURL.pathname='/index.html';
  const response=await assets(env).fetch(new Request(assetURL,request));
  if(response.status===404)return notFound();
  return response;
 }
};
