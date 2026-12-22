import test from 'node:test';
import assert from 'node:assert/strict';
import {buildUploadRequest, startUploadSession} from '../worker/youtubeSession.ts';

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
