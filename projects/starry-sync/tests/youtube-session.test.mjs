import test from 'node:test';
import assert from 'node:assert/strict';
import {buildUploadRequest, changePrivacy, inPlaylist, insertPlaylist, insertPlaylistItem, listPlaylists, listUploads, setThumbnail, startUploadSession} from '../worker/youtubeSession.ts';

test('uploads are private unless another privacy is chosen',()=>{
  assert.equal(buildUploadRequest({title:'a'}).body.status.privacyStatus,'private');
  assert.equal(buildUploadRequest({title:'a',privacy:'unlisted'}).body.status.privacyStatus,'unlisted');
  const scheduled=buildUploadRequest({title:'a',privacy:'public',publishAt:'2027-01-01T00:00:00Z'}).body.status;
  assert.equal(scheduled.privacyStatus,'private');
  assert.equal(scheduled.publishAt,'2027-01-01T00:00:00Z');
});
test('session request declares the file and only sends Origin for browser uploads',async()=>{
  const calls=[];
  const fetcher=async(url,init)=>{calls.push({url,init});return new Response(null,{headers:{location:'https://upload.example/1'}});};
  assert.deepEqual(await startUploadSession('tok',{title:'a',fileSize:9,mimeType:'video/mp4'},undefined,fetcher),{ok:true,uploadUrl:'https://upload.example/1'});
  await startUploadSession('tok',{title:'a',fileSize:9},'https://sync.starry.phd',fetcher);
  assert.equal(calls[0].init.headers['X-Upload-Content-Length'],'9');
  assert.equal('Origin' in calls[0].init.headers,false);
  assert.equal(calls[1].init.headers.Origin,'https://sync.starry.phd');
});
test('YouTube rejections keep their status and message',async()=>{
  const r=await startUploadSession('tok',{title:'a',fileSize:1},undefined,async()=>new Response('quotaExceeded',{status:403}));
  assert.equal(r.ok,false);assert.equal(r.status,403);assert.match(r.error,/quotaExceeded/);
});
test('recording date is sent with the matching part',()=>{
  const {body,query}=buildUploadRequest({title:'a',recordingDate:'2026-12-01'});
  assert.equal(body.recordingDetails.recordingDate,'2026-12-01T00:00:00Z');
  assert.match(query.get('part'),/recordingDetails/);
});
test('all playlist pages are read',async()=>{
  const urls=[];
  const pages=[{items:[{id:'PL1',snippet:{title:'旅行'},status:{privacyStatus:'public'}}],nextPageToken:'next'},{items:[{id:'PL2',snippet:{title:'家人'}}]}];
  const lists=await listPlaylists('tok',async url=>{urls.push(url);return Response.json(pages[urls.length-1]);});
  assert.deepEqual(lists,[{id:'PL1',title:'旅行',privacy:'public'},{id:'PL2',title:'家人',privacy:''}]);
  assert.match(urls[1],/pageToken=next/);
  await assert.rejects(listPlaylists('tok',async()=>new Response('no',{status:403})),/403/);
});
test('playlist insertion reports YouTube rejections',async()=>{
  let sent;
  assert.deepEqual(await insertPlaylistItem('tok','PL1','vid',false,async(_url,init)=>{sent=JSON.parse(init.body);return new Response('{}');}),{ok:true});
  assert.deepEqual(sent.snippet,{playlistId:'PL1',resourceId:{kind:'youtube#video',videoId:'vid'}});
  assert.equal((await insertPlaylistItem('tok','PL1','vid',false,async()=>new Response('playlistNotFound',{status:404}))).status,404);
});
test('a playlist can be created',async()=>{
  let sent;
  const r=await insertPlaylist('tok','健康','unlisted',async(_url,init)=>{sent=JSON.parse(init.body);return Response.json({id:'PL9',snippet:{title:'健康'}});});
  assert.deepEqual(sent,{snippet:{title:'健康'},status:{privacyStatus:'unlisted'}});
  assert.deepEqual(r,{ok:true,playlist:{id:'PL9',title:'健康',privacy:'unlisted'}});
  assert.equal((await insertPlaylist('tok','x','private',async()=>new Response('quotaExceeded',{status:403}))).status,403);
});
test('a custom thumbnail is sent as raw image bytes',async()=>{
  let call;
  const image=new Uint8Array([1,2,3]).buffer;
  assert.deepEqual(await setThumbnail('tok','vid',image,'image/jpeg',async(url,init)=>{call={url,init};return new Response('{}');}),{ok:true});
  assert.match(call.url,/thumbnails\/set\?videoId=vid&uploadType=media$/);
  assert.equal(call.init.headers['content-type'],'image/jpeg');
  assert.equal(call.init.body,image);
  assert.equal((await setThumbnail('tok','vid',image,'image/jpeg',async()=>new Response('forbidden',{status:403}))).status,403);
});
test('a video can go to the top of a playlist, or to the end when YouTube sorts it',async()=>{
  const sent=[];
  const sorted=async(_url,init)=>{sent.push(JSON.parse(init.body).snippet.position);return sent.length===1?new Response('{"error":{"errors":[{"reason":"manualSortRequired"}]}}',{status:400}):new Response('{}');};
  assert.deepEqual(await insertPlaylistItem('tok','PL1','vid',true,sorted),{ok:true});
  assert.deepEqual(sent,[0,undefined]);
});
test('earlier uploads are listed page by page',async()=>{
  let asked;
  const page={items:[{snippet:{title:'農場',description:'原發布時間：2026-08-13 07:00:01',resourceId:{videoId:'v1'}}}],nextPageToken:'n2'};
  assert.deepEqual(await listUploads('tok','UCabc','n1',async url=>{asked=new URL(url).searchParams;return Response.json(page);}),{items:[{id:'v1',title:'農場',description:'原發布時間：2026-08-13 07:00:01'}],next:'n2'});
  assert.equal(asked.get('playlistId'),'UUabc');assert.equal(asked.get('pageToken'),'n1');
  assert.deepEqual(await listUploads('tok','UCabc','',async()=>new Response('playlistNotFound',{status:404})),{items:[],next:''});
});
test('a video already in the playlist is recognised',async()=>{
  assert.equal(await inPlaylist('tok','PL1','v1',async url=>{assert.match(url,/playlistId=PL1&videoId=v1/);return Response.json({items:[{id:'x'}]});}),true);
  assert.equal(await inPlaylist('tok','PL1','v1',async()=>Response.json({items:[]})),false);
  assert.equal(await inPlaylist('tok','PL1','v1',async()=>new Response('no',{status:500})),false);
});
test('changing privacy keeps the other settings, drops a schedule and remembers the old state',async()=>{
  const sent=[];
  const items=[{id:'a',status:{privacyStatus:'unlisted',embeddable:false,license:'youtube',selfDeclaredMadeForKids:false,uploadStatus:'processed'}},{id:'b',status:{privacyStatus:'private'}},
    {id:'c',status:{privacyStatus:'private',publishAt:'2099-01-01T00:00:00Z'}},{id:'other',status:{privacyStatus:'public'}}];
  const fetcher=async(url,init)=>{if(init.method!=='PUT')return Response.json({items});const body=JSON.parse(init.body);sent.push(body);return body.id==='other'?new Response('{"error":{"errors":[{"reason":"forbidden"}]}}',{status:403}):Response.json({});};
  const result=await changePrivacy('tok',['a','b','c','other','gone'].map(id=>({id,privacy:'private'})),fetcher);
  assert.deepEqual(result.changed,{a:'unlisted',b:'private',c:'private'});
  assert.deepEqual(Object.keys(result.refused),['other','gone']);
  assert.deepEqual(sent.map(({id})=>id),['a','c','other']); // 本來就是私人的不花額度
  assert.deepEqual(sent[0].status,{privacyStatus:'private',embeddable:false,license:'youtube',selfDeclaredMadeForKids:false});
  assert.equal('publishAt' in sent[1].status,false);
});
test('changing privacy stops when the quota runs out, and reports what was already done',async()=>{
  let n=0;
  const fetcher=async(url,init)=>init.method!=='PUT'?Response.json({items:['a','b','c'].map(id=>({id,status:{privacyStatus:'unlisted'}}))}):++n===2?new Response('{"error":{"errors":[{"reason":"quotaExceeded"}]}}',{status:403}):Response.json({});
  const result=await changePrivacy('tok',['a','b','c'].map(id=>({id,privacy:'private'})),fetcher);
  assert.deepEqual([result.changed,result.refused,result.stopped.status],[{a:'unlisted'},{},403]);
  assert.match(result.stopped.error,/quotaExceeded/);
  assert.equal(n,2);
});
