import test from 'node:test';
import assert from 'node:assert/strict';
import {approved,authorizeUrl,reviewPage} from '../worker/gjwLogin.ts';

test('an app is only called refused or approved when the site clearly says so',async()=>{
  let init;
  const answer=status=>async(url,options)=>{init=options;return new Response(null,{status});};
  assert.equal(await approved('https://gjw.test',answer(400)),false);
  assert.equal(init.redirect,'manual');
  for(const status of [200,302])assert.equal(await approved('https://gjw.test',answer(status)),true);
  for(const status of [403,500])assert.equal(await approved('https://gjw.test',answer(status)),null);
  assert.equal(await approved('https://gjw.test',async()=>{throw new Error('offline');}),null);
});
test('the login names the chosen app and the registered callback',()=>{
  const q=Object.fromEntries(new URL(authorizeUrl('42','https://sync.starry.phd','s','c')).searchParams);
  assert.deepEqual(q,{client_id:'42',redirect_uri:'https://sync.starry.phd/api/auth/gjw/callback',response_type:'code',state:'s',code_challenge:'c',code_challenge_method:'S256'});
});
test('the page says what to do and never prints markup from its values',()=>{
  const page=reviewPage('123"><script>','https://sync.starry.phd');
  assert.match(page,/Submit for review/);
  assert.match(page,/https:\/\/sync\.starry\.phd\/api\/auth\/gjw\/callback/);
  assert.match(page,/playlist\.write/);
  assert.equal(page.includes('<script>'),false);
});
