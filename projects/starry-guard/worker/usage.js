/**
 * 向 Cloudflare 查整個帳號的用量，換算成錢。
 * 額度與單價：https://developers.cloudflare.com/workers/platform/pricing/ （2026-12-24 核對，R2 用 2027 年的新價格）
 */
const MILLION = 1e6, GB = 1e9, GIB = 2 ** 30, HOUR = 3600000;

/** included 是月費裡每期附的量，price 是超過後每一單位的美元。沒有 hour 的項目是「現在放了多少」，不是累計。 */
export const ITEMS = [
  {id: 'd1Read', name: '資料庫讀取', included: 25e9, price: 0.001 / MILLION, hour: true},
  {id: 'd1Write', name: '資料庫寫入', included: 50 * MILLION, price: 1 / MILLION, hour: true},
  {id: 'd1Size', name: '資料庫空間', included: 5 * GB, price: 0.75 / GB},
  {id: 'requests', name: '網站請求', included: 10 * MILLION, price: 0.3 / MILLION, hour: true},
  {id: 'cpu', name: '網站運算', included: 30 * MILLION, price: 0.02 / MILLION, hour: true},
  {id: 'boxMemory', name: '影片處理（記憶體）', included: 25 * 3600, price: 0.0000025, hour: true},
  {id: 'boxDisk', name: '影片處理（磁碟）', included: 200 * 3600, price: 0.00000007, hour: true},
  {id: 'boxCpu', name: '影片處理（運算）', included: 375 * 60, price: 0.00002, hour: true},
  {id: 'boxOut', name: '影片處理（傳出）', included: 500 * GB, price: 0.05 / GB, hour: true},
  {id: 'objectRequests', name: '持久物件請求', included: MILLION, price: 0.15 / MILLION, hour: true},
  {id: 'objectTime', name: '持久物件時間', included: 400000, price: 12.5 / MILLION, hour: true},
  {id: 'objectRead', name: '持久物件讀取', included: 25e9, price: 0.001 / MILLION, hour: true},
  {id: 'objectWrite', name: '持久物件寫入', included: 50 * MILLION, price: 1 / MILLION, hour: true},
  {id: 'objectSize', name: '持久物件空間', included: 5 * GB, price: 0.2 / GB},
  {id: 'r2Size', name: '檔案空間（R2）', included: 10 * GB, price: 0.0185 / GB},
  {id: 'r2Write', name: '檔案寫入（R2）', included: MILLION, price: 4.5 / MILLION, hour: true},
  {id: 'r2Read', name: '檔案讀取（R2）', included: 10 * MILLION, price: 0.36 / MILLION, hour: true},
  {id: 'kvRead', name: 'KV 讀取', included: 10 * MILLION, price: 0.5 / MILLION, hour: true},
  {id: 'kvWrite', name: 'KV 寫入', included: MILLION, price: 5 / MILLION, hour: true},
  {id: 'kvSize', name: 'KV 空間', included: GB, price: 0.5 / GB},
  {id: 'queue', name: '佇列', included: MILLION, price: 0.4 / MILLION, hour: true},
  {id: 'ai', name: 'AI 運算（今天）', included: 10000, price: 0.011 / 1000, hour: true},
  {id: 'build', name: '部署時間', included: 6000, price: 0.005},
];

const both = (name, set, fields) => [[name, `${set}(limit: 1000, filter: {date_geq: $day}) {${fields}}`], [`${name}Hour`, `${set}(limit: 1000, filter: {datetime_geq: $hour}) {${fields}}`]];
const size = (name, set, fields) => [[name, `${set}(limit: 1000, filter: {date_geq: $recent}) {${fields}}`]];
const PARTS = new Map([
  ...both('d1', 'd1AnalyticsAdaptiveGroups', 'sum {rowsRead rowsWritten} dimensions {databaseId}'),
  ...size('d1Size', 'd1StorageAdaptiveGroups', 'max {databaseSizeBytes} dimensions {databaseId}'),
  ['queries', 'd1QueriesAdaptiveGroups(limit: 50, filter: {datetime_geq: $since}, orderBy: [sum_rowsRead_DESC]) {sum {rowsRead} dimensions {query}}'],
  ...both('worker', 'workersInvocationsAdaptive', 'sum {requests cpuTimeUs}'),
  ...both('object', 'durableObjectsInvocationsAdaptiveGroups', 'sum {requests}'),
  ...both('objectTime', 'durableObjectsPeriodicGroups', 'sum {duration rowsRead rowsWritten inboundWebsocketMsgCount}'),
  ...size('objectSize', 'durableObjectsSqlStorageGroups', 'max {storedBytes} dimensions {namespaceId}'),
  ...both('box', 'containersUsageAdaptiveGroups', 'sum {allocatedMemory allocatedDisk cpuTimeSec txBytes} dimensions {applicationId}'),
  ...both('kv', 'kvOperationsAdaptiveGroups', 'sum {requests} dimensions {actionType}'),
  ...size('kvSize', 'kvStorageAdaptiveGroups', 'max {byteCount} dimensions {namespaceId}'),
  ...both('r2', 'r2OperationsAdaptiveGroups', 'sum {requests} dimensions {actionType}'),
  ...size('r2Size', 'r2StorageAdaptiveGroups', 'max {payloadSize metadataSize} dimensions {bucketName storageClass}'),
  ['ai', 'aiInferenceAdaptiveGroups(limit: 100, filter: {date_geq: $day}) {sum {totalNeurons} dimensions {date}}'],
  ['aiHour', 'aiInferenceAdaptiveGroups(limit: 1, filter: {datetime_geq: $hour}) {sum {totalNeurons}}'],
  ...both('queue', 'queueMessageOperationsAdaptiveGroups', 'sum {billableOperations}'),
  ['build', 'workersBuildsBuildMinutesAdaptiveGroups(limit: 100, filter: {date_geq: $day}) {sum {buildMinutes}}'],
]);
/** 沒有這兩項就認不出這次的事故，所以一定要查得到；其他的查不到就略過，畫面上標示出來。 */
const NEEDED = ['d1', 'd1Hour', 'queries'];
/** 每一項用量來自哪一段查詢，沒寫的和 id 同名。 */
const SOURCE = {d1Read: 'd1', d1Write: 'd1', requests: 'worker', cpu: 'worker', boxMemory: 'box', boxDisk: 'box', boxCpu: 'box', boxOut: 'box', objectRequests: 'object', objectRead: 'objectTime', objectWrite: 'objectTime', r2Write: 'r2', r2Read: 'r2', kvRead: 'kv', kvWrite: 'kv'};
export const query = names => `query ($account: String!, $day: Date!, $hour: Time!, $since: Time!, $recent: Date!) {viewer {accounts(filter: {accountTag: $account}) {
${names.map(name => `  ${name}: ${PARTS.get(name)}`).join('\n')}
}}}`;
export const ALL = [...PARTS.keys()];

const date = time => new Date(time).toISOString().slice(0, 10);

/** 這一期帳單從哪一天開始（UTC）。這個月沒有那一天時，從月底最後一天算起。 */
export function cycleStart(now, day = 1) {
  const today = new Date(now), at = back => {
    const year = today.getUTCFullYear(), month = today.getUTCMonth() - back;
    return Date.UTC(year, month, Math.min(day, new Date(Date.UTC(year, month + 1, 0)).getUTCDate()));
  };
  return at(0) <= now ? at(0) : at(1);
}

/** denied 表示金鑰不能用。 */
export class ReadError extends Error {
  constructor(message, denied = false) { super(message); this.denied = denied; }
}

/** since 之後的查詢才算在繁星捕手頭上：剛恢復或剛暫停時，不重複計算之前的用量。 */
export async function readUsage(account, token, {now = Date.now(), day = 1, since = 0} = {}) {
  const variables = {
    account, day: date(cycleStart(now, day)), recent: date(now - 48 * HOUR), hour: new Date(now - HOUR).toISOString(),
    since: new Date(Math.min(now - 60000, Math.max(now - HOUR, since))).toISOString(),
  };
  const ask = async names => {
    const response = await fetch('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST', signal: AbortSignal.timeout(20000), headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'}, body: JSON.stringify({query: query(names), variables}),
    });
    const body = await response.json().catch(() => null), errors = body?.errors || [], problem = errors[0]?.message || '', data = body?.data?.viewer?.accounts?.[0];
    if (response.ok && !errors.length && data) return {data};
    // 錯誤指名是哪幾段查詢時，只有那幾段不能看。
    const refused = errors.map(({path = []}) => names.find(name => path.includes(name)));
    if (refused.length && refused.every(name => name && !NEEDED.includes(name))) return {refused};
    const denied = [400, 401, 403].includes(response.status) || /auth|does not have access/i.test(problem);
    throw new ReadError(`${denied ? 'Cloudflare 不接受這把金鑰' : '查不到用量'}（${response.status} ${problem.slice(0, 200)}）`, denied);
  };
  let names = ALL;
  for (let turn = 0; turn < 3; turn++) {
    const {data, refused} = await ask(names);
    if (data) return measure(data, now, ALL.filter(name => !names.includes(name)));
    console.error('not allowed to read', refused.join(', '));
    names = names.filter(name => !refused.includes(name));
  }
  throw new ReadError('查不到用量');
}

const total = (rows, pick) => rows.reduce((sum, row) => sum + (pick(row) || 0), 0);
/** 同一個東西這兩天有好幾筆大小，取最大的。 */
const largest = (rows, pick) => {
  const sizes = new Map();
  for (const row of rows) { const key = JSON.stringify(row.dimensions); sizes.set(key, Math.max(sizes.get(key) || 0, pick(row.max))); }
  return [...sizes.values()].reduce((sum, value) => sum + value, 0);
};

export function measure(data, now, missing = []) {
  for (const name of missing) data[name] = [];
  const counts = suffix => {
    const rows = name => data[name + suffix] || [];
    const r2 = pattern => total(rows('r2').filter(({dimensions: {actionType}}) => pattern.test(actionType)), row => row.sum.requests);
    const box = field => total(rows('box'), row => row.sum[field]);
    return {
      d1Read: total(rows('d1'), row => row.sum.rowsRead), d1Write: total(rows('d1'), row => row.sum.rowsWritten),
      requests: total(rows('worker'), row => row.sum.requests), cpu: total(rows('worker'), row => row.sum.cpuTimeUs) / 1000,
      boxMemory: box('allocatedMemory') / GIB, boxDisk: box('allocatedDisk') / GB, boxCpu: box('cpuTimeSec'), boxOut: box('txBytes'),
      objectRequests: total(rows('object'), row => row.sum.requests) + total(rows('objectTime'), row => row.sum.inboundWebsocketMsgCount) / 20,
      objectTime: total(rows('objectTime'), row => row.sum.duration), objectRead: total(rows('objectTime'), row => row.sum.rowsRead), objectWrite: total(rows('objectTime'), row => row.sum.rowsWritten),
      // 刪除不收費；讀取以外的都算寫入。
      r2Read: r2(/^(Get|Head)|UsageSummary$/), r2Write: r2(/^(?!Get|Head|Delete|Abort)(?!.*UsageSummary$)/),
      kvRead: total(rows('kv').filter(row => row.dimensions.actionType === 'read'), row => row.sum.requests), kvWrite: total(rows('kv').filter(row => row.dimensions.actionType !== 'read'), row => row.sum.requests),
      queue: total(rows('queue'), row => row.sum.billableOperations), ai: total(rows('ai'), row => row.sum.totalNeurons),
    };
  };
  const used = {
    ...counts(''), d1Size: largest(data.d1Size, max => max.databaseSizeBytes), objectSize: largest(data.objectSize, max => max.storedBytes),
    kvSize: largest(data.kvSize, max => max.byteCount), r2Size: largest(data.r2Size, max => max.payloadSize + max.metadataSize), build: total(data.build, row => row.sum.buildMinutes),
    ai: total(data.ai.filter(row => row.dimensions.date === date(now)), row => row.sum.totalNeurons),
  };
  const hour = counts('Hour');
  // daily 是照這小時的速度一天的美元，days 是免費額度還能用幾天。
  const items = ITEMS.map(item => {
    // AI 每天各有免費額度，所以一天一天算。
    const over = item.id === 'ai' ? total(data.ai, row => Math.max(0, row.sum.totalNeurons - item.included)) : Math.max(0, used[item.id] - item.included);
    return {id: item.id, name: item.name, used: used[item.id], included: item.included, share: used[item.id] / item.included, extra: over * item.price,
      daily: item.hour ? hour[item.id] * 24 * item.price : 0, days: item.hour && hour[item.id] > 0 ? Math.max(0, item.included - used[item.id]) / (hour[item.id] * 24) : null,
      ...(missing.includes(SOURCE[item.id] || item.id) && {unknown: true})};
  });
  return {items, extra: items.reduce((sum, item) => sum + item.extra, 0), apps: {download: downloadUse(data)}};
}

const PRICE = Object.fromEntries(ITEMS.map(({id, price}) => [id, price]));
const DOWNLOADER = 'a0396e0a-0dac-4976-a7ff-07f1c02abc26'; // 繁星捕手的容器

/** 繁星捕手自己用了多少：它的資料表名稱都以 downloadstarry_ 開頭。只比對名稱，不保存查詢內容。 */
function downloadUse(data) {
  const reads = total(data.queries.filter(row => /\bdownloadstarry_/.test(row.dimensions.query)), row => row.sum.rowsRead);
  const box = total(data.boxHour.filter(row => row.dimensions.applicationId === DOWNLOADER),
    ({sum}) => sum.allocatedMemory / GIB * PRICE.boxMemory + sum.allocatedDisk / GB * PRICE.boxDisk + sum.cpuTimeSec * PRICE.boxCpu);
  return {reads, dailyReads: reads * 24 * PRICE.d1Read, box};
}
