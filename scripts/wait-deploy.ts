/**
 * 上線後檢查的第一步：等正式站換成這次提交的版本。node scripts/wait-deploy.ts [網址]
 * 打包時會把 commit 代碼寫進 /version.json（vite.config.ts），這裡只讀那個檔案，不會查資料庫。
 * 不能改成比對 /assets/ 的檔名：只改伺服器程式時檔名不會變，會把舊版當成新版。
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** 每 30 秒看一次，最多 40 次（20 分鐘），和 Cloudflare 一次建置的時間上限相同。 */
const TRIES = 40;
const PAUSE = 30_000;
/** 換版要幾秒才會傳到每一台伺服器，認出新版後再等一下才開始檢查。 */
const SETTLE = 15_000;

type Live = { commit?: string; problem?: string };
type Options = { read: () => Promise<Live>; isCurrent: (commit: string) => boolean; sleep: (ms: number) => Promise<unknown>; log?: (line: string) => void };

/** 等到新版就回 null；等不到就回原因。 */
export async function waitForDeploy({ read, isCurrent, sleep, log = () => undefined }: Options): Promise<string | null> {
  let last = '';
  for (let attempt = 1; attempt <= TRIES; attempt += 1) {
    const { commit, problem } = await read();
    if (commit && isCurrent(commit)) {
      log(`✓ 正式站已經是這次提交的版本（${commit.slice(0, 7)}）`);
      await sleep(SETTLE);
      return null;
    }
    last = commit ? `還是舊版 ${commit.slice(0, 7)}` : problem || '讀不到版本';
    log(`等待新版上線 ${attempt}/${TRIES}：正式站${last}`);
    if (attempt < TRIES) await sleep(PAUSE);
  }
  return `等了 ${TRIES * PAUSE / 60_000} 分鐘，正式站${last}。Cloudflare 可能部署失敗或還沒完成，請到 Cloudflare 後台看 amway-echostars 的建置紀錄。新版沒有檢查到。`;
}

export async function readLive(site: string): Promise<Live> {
  try {
    const response = await fetch(`${site}/version.json`, { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
    if (response.status === 404) return { problem: '沒有版本標記' };
    if (response.status !== 200) return { problem: `回應 ${response.status}` };
    const { commit } = await response.json();
    return /^[0-9a-f]{40}$/.test(commit) ? { commit } : { problem: '的版本標記不是 commit 代碼' };
  } catch (error) {
    return { problem: `讀不到版本（${(error as Error).message}）` };
  }
}

/**
 * 兩個提交除了 projects/ 以外是不是完全相同。
 * 只改 projects/ 的提交不會重新部署這個網站（Cloudflare 的 Build watch paths 排除 projects/*），所以不能只比 commit 代碼。
 */
export function sameSite(live: string, target: string, cwd: string): boolean {
  return live === target || spawnSync('git', ['diff', '--quiet', live, target, '--', ':/', ':(top,exclude)projects'], { cwd }).status === 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const site = process.argv[2] || 'https://echo.starry.phd';
  const cwd = import.meta.dirname;
  const target = spawnSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).stdout.trim();
  console.log(`這次提交：${target}`);
  const failure = await waitForDeploy({
    read: () => readLive(site), isCurrent: commit => sameSite(commit, target, cwd),
    sleep: ms => new Promise(done => setTimeout(done, ms)), log: console.log
  });
  if (failure) {
    console.log(`${process.env.GITHUB_ACTIONS ? '::error title=新版沒有上線::' : '✗ '}${failure}`);
    process.exit(1);
  }
}
