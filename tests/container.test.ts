import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('切音檔的工具改過以後，要換成新的映像檔，不然線上還是舊的', () => {
  const config = read('wrangler.toml');
  if (/^dockerfile = /m.test(config)) return; // 正在部署新的那一次
  const sources = createHash('sha256').update(read('container/audio-segmenter/Dockerfile') + read('container/audio-segmenter/server.mjs')).digest('hex').slice(0, 16);
  assert.match(config, /^image = "registry\.cloudflare\.com\/\w+\/[\w-]+@sha256:[0-9a-f]{64}"$/m);
  assert.equal(config.match(/# sources: (\w+)/)?.[1], sources, '照 container/audio-segmenter/README.md 換映像檔');
});
