import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const code = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');

test('legacy EchoStars browser Google login never contacts v2 Starry ID', () => {
  const login = code('../src/googleCredentialExchange.ts');
  assert.match(login, /fetcher\('\/api\/users\/google-sync'/);
  assert.match(login, /credentials: 'same-origin'/);
  assert.doesNotMatch(login, /https:\/\/id\.starry\.phd/);
  const sso = code('../src/ecosystemSsoClient.ts');
  assert.match(sso, /legacyStandaloneHost/);
  assert.match(sso, /&& !legacyStandaloneHost/);
});

test('verified Google identities keep the existing Echo and legacy central memberships', () => {
  const auth = code('../worker/authRouter.ts');
  const central = code('../worker/echoCentralProfileGateway.ts');
  assert.match(auth, /verifyGoogleCredential\(String\(body\.credential \|\| ''\)\)/);
  assert.match(auth, /syncVerifiedMember\(env\.DB, identity\)/);
  assert.match(auth, /centralUserId = await ensureCentralEchoMember\(env,/);
  assert.match(auth, /starryUserId: centralUserId/);
  assert.match(central, /INSERT INTO legacy_links/);
  assert.match(central, /INSERT INTO app_memberships/);
});

test('iOS on the workers.dev legacy host creates only first-party secure session', () => {
  const redirect = code('../worker/iosGoogleRedirectRouter.ts');
  assert.match(redirect, /legacyStandaloneHost && !\(env as any\)\.STARRY_ID_DB/);
  assert.match(redirect, /const cookie = response\.headers\.get\('Set-Cookie'\)/);
  assert.match(redirect, /'Set-Cookie': cookie/);
  assert.match(redirect, /status: 303/);
  const firstParty = code('../worker/sessionCookieRouter.ts');
  assert.match(firstParty, /HttpOnly; Secure; SameSite=Lax/);
});

test('every host of the migrated legacy Worker stays on first-party login', async () => {
  const { isLegacyStandaloneHost } = await import('../shared/legacyStandaloneHosts.ts');
  assert.equal(isLegacyStandaloneHost('amway-echostars.starry-phd.workers.dev'), true);
  assert.equal(isLegacyStandaloneHost('echo.starry.phd'), true);
  assert.equal(isLegacyStandaloneHost('ECHO.STARRY.PHD'), true);
  assert.equal(isLegacyStandaloneHost('echostars.yukidu.workers.dev'), true);
  assert.equal(isLegacyStandaloneHost('id.starry.phd'), false);
  assert.equal(isLegacyStandaloneHost('abc123-amway-echostars.starry-phd.workers.dev'), false);
  assert.match(code('../src/ecosystemSsoClient.ts'), /isLegacyStandaloneHost\(window\.location\.hostname\)/);
  assert.match(code('../worker/iosGoogleRedirectRouter.ts'), /isLegacyStandaloneHost\(new URL\(request\.url\)\.hostname\)/);
});

test('production bindings point at the starry.phd account resources', () => {
  const wrangler = code('../wrangler.toml');
  assert.match(wrangler, /database_name = "echoes_db"\ndatabase_id = "1348a77d-8c20-41e2-aa18-692847e18b1f"/);
  assert.match(wrangler, /database_name = "starry_id_db"\ndatabase_id = "85d09ab9-a3bc-4d03-ba44-ea111e7a8b01"/);
  assert.match(wrangler, /bucket_name = "echo-starry"/);
  assert.doesNotMatch(wrangler, /e0a696a9-0233-4186-be4d-229435b19a27|01195c92-555e-4816-bddc-5b8cb2e795db|echoes-audio-bucket/);
  assert.doesNotMatch(wrangler, /^\[\[routes\]\]/m);
});
