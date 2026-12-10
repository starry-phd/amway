import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canAppearInHomeForViewer } from '../src/trackVisibilityPolicy';
import { canGuestPlayPublicShare, isVisibleOnGuestHome } from '../src/visitorTrackPolicy';
import { missingProfileFields } from '../shared/profileCompletion';

const restricted = { requiredRank: '白金', authorizedOnlyVisible: true, stickerUnlockCost: 0 };

test('只對有權限者顯示：訪客與無權限會員完全隱藏', () => {
  assert.equal(canAppearInHomeForViewer(restricted, false, false), false);
  assert.equal(canAppearInHomeForViewer(restricted, true, false), false);
  assert.equal(canAppearInHomeForViewer(restricted, true, true), true);
  assert.equal(isVisibleOnGuestHome({ requiredRank: '無', authorizedOnlyVisible: true, stickerUnlockCost: 0 }), false);
  assert.equal(canGuestPlayPublicShare({ requiredRank: '無', authorizedOnlyVisible: true }, true, true), false);
});

test('個人資料完善：phone 與 email 都不是獎勵必要欄位', () => {
  const profile = {
    name: '測試會員', avatar: 'x', amwayId: '123', residence: '臺北', center: '無', rank: '3%',
    joinReason: '事業', stayReason: '事業', sponsor: 'A', platinumUpline: 'B', diamondUpline: 'C', birthday: '1990-01-01',
    phone: '', email: ''
  };
  assert.deepEqual(missingProfileFields(profile), []);
});

test('舊音檔未設定新旗標時維持原本顯示行為', () => {
  assert.equal(canAppearInHomeForViewer({}, false, false), true);
});

test('Preview storage 綁定依環境分流：一般 PR 隔離、固定 Preview 共用正式資料', () => {
  const wrangler = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  const isFixedPreview = /\[previews\.vars\]/.test(wrangler);
  const productionDbCount = (wrangler.match(/database_id = "1348a77d-8c20-41e2-aa18-692847e18b1f"/g) || []).length;
  const productionR2Count = (wrangler.match(/bucket_name = "echo-starry"/g) || []).length;
  const productionKvCount = (wrangler.match(/id = "0e2af992ed6e4f338f744407625e38af"/g) || []).length;

  if (isFixedPreview) {
    assert.match(wrangler, /\[previews\.vars\][\s\S]*ENVIRONMENT\s*=\s*"preview"/);
    assert.equal(productionDbCount, 2);
    assert.equal(productionR2Count, 2);
    assert.equal(productionKvCount, 2);
  } else {
    assert.match(wrangler, /previews\s*=\s*\{\s*\}/);
    assert.equal(productionDbCount, 1);
    assert.equal(productionR2Count, 1);
    assert.equal(productionKvCount, 1);
  }
});
