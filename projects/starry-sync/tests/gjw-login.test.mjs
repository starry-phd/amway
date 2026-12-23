import test from 'node:test';
import assert from 'node:assert/strict';
import {refused,reviewPage} from '../worker/gjwLogin.ts';

test('only a clear 400 counts as an app that is not approved',async()=>{
  let init;
  const answer=status=>async(url,options)=>{init=options;return new Response(null,{status});};
  assert.equal(await refused('https://gjw.test',answer(400)),true);
  assert.equal(init.redirect,'manual');
  for(const status of [200,302,403,500])assert.equal(await refused('https://gjw.test',answer(status)),false);
  assert.equal(await refused('https://gjw.test',async()=>{throw new Error('offline');}),false);
});
test('the page says what to do and never prints markup from its values',()=>{
  const page=reviewPage('123"><script>','https://sync.starry.phd');
  assert.match(page,/Submit for review/);
  assert.match(page,/https:\/\/sync\.starry\.phd\/api\/auth\/gjw\/callback/);
  assert.match(page,/playlist\.write/);
  assert.equal(page.includes('<script>'),false);
});
