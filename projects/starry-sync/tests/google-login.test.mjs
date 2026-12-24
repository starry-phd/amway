import test from 'node:test';
import assert from 'node:assert/strict';
import {DriveDisabled,driveAccount,enableUrl} from '../worker/googleDrive.ts';
import {forwardToCatcher,granted,loginUrl,settingsUrl} from '../worker/googleLogin.ts';

test('Drive login asks only for files made by this app, and lets the owner choose the account',()=>{
  const q=new URL(loginUrl('123-abc.apps.googleusercontent.com','state1','gdrive')).searchParams;
  assert.equal(q.get('scope'),'https://www.googleapis.com/auth/drive.file');
  assert.equal(q.get('redirect_uri'),'https://sync.starry.phd/api/auth/youtube/callback');
  assert.deepEqual([q.get('prompt'),q.get('access_type'),q.get('state')],['select_account consent','offline','state1']);
  assert.equal(q.has('include_granted_scopes'),false);
});
test('another YouTube channel can belong to another Google account, but needs every permission',()=>{
  const q=new URL(loginUrl('123-abc','s','youtube-channel')).searchParams;
  assert.match(q.get('prompt'),/select_account/);
  assert.equal(granted(q.get('scope'),'youtube-channel'),true);
  assert.equal(granted('https://www.googleapis.com/auth/youtube.readonly','youtube-channel'),false);
  assert.equal(granted(undefined,'gdrive'),false);
});
test('the login only ever returns to the settings page',()=>{
  assert.equal(settingsUrl('gdrive','new'),'https://download.starry.phd/settings?drive=new#platforms');
  assert.equal(settingsUrl('youtube-channel','UCx'),'https://download.starry.phd/settings?youtube=UCx#platforms');
});
test('the page for enabling the API belongs to the project of this client',()=>assert.match(enableUrl('123-abc.apps.googleusercontent.com'),/drive\.googleapis\.com\?project=123$/));
test('the remaining space is read; accounts without a limit have none',async()=>{
  let call;
  const answer=storageQuota=>async(url,init)=>{call={url,init};return Response.json({user:{displayName:'杜',emailAddress:'a@example.test'},storageQuota});};
  assert.deepEqual(await driveAccount('tok',answer({limit:'16106127360',usage:'6106127360'})),{name:'a@example.test',total:16106127360,free:10000000000});
  assert.equal(call.init.headers.Authorization,'Bearer tok');
  assert.deepEqual(await driveAccount('tok',answer({usage:'5'})),{name:'a@example.test',total:null,free:null});
  assert.equal((await driveAccount('tok',answer({limit:'5',usage:'9'}))).free,0);
});
test('a project without the Drive API is told apart from a lost authorization',async()=>{
  await assert.rejects(driveAccount('tok',async()=>Response.json({error:{errors:[{reason:'accessNotConfigured'}]}},{status:403})),DriveDisabled);
  await assert.rejects(driveAccount('tok',async()=>Response.json({error:{errors:[{reason:'authError'}]}},{status:401})),error=>!(error instanceof DriveDisabled)&&/401/.test(error.message));
});
test('only logins started by the catcher are passed on, unchanged',()=>{
  const url=new URL('https://sync.starry.phd/api/auth/youtube/callback?state=catcher.abc&code=4%2Fx');
  assert.equal(forwardToCatcher(url,'google'),'https://download.starry.phd/auth/google?state=catcher.abc&code=4%2Fx');
  assert.equal(forwardToCatcher(url,'gjw'),'https://download.starry.phd/auth/gjw?state=catcher.abc&code=4%2Fx');
  assert.equal(forwardToCatcher(new URL('https://sync.starry.phd/api/auth/gjw/callback?state=abc'),'gjw'),'');
});
