/** 讀出錄音檔裡已經寫好的標題、演出者、封面，上傳的人就不用再打一次。支援 mp3 的 ID3v2 與 m4a 的標籤。 */
export type AudioTags = { title?: string; artist?: string; album?: string; date?: string; track?: string; cover?: Blob };

const ID3_FIELDS: Record<string, keyof AudioTags> = { TIT2: 'title', TPE1: 'artist', TALB: 'album', TDRC: 'date', TYER: 'date', TRCK: 'track' };
const MP4_FIELDS: Record<string, keyof AudioTags> = { '©nam': 'title', '©ART': 'artist', '©alb': 'album', '©day': 'date' };
/** 標籤在檔案開頭；封面再大也不會超過這個長度。 */
const MAX_TAGS = 16 * 1024 * 1024;

const latin = (bytes: Uint8Array) => [...bytes].map(byte => String.fromCharCode(byte)).join('');
const uint32 = (bytes: Uint8Array, at: number) => (bytes[at] << 24 | bytes[at + 1] << 16 | bytes[at + 2] << 8 | bytes[at + 3]) >>> 0;
/** ID3 的長度每個位元組只用 7 個位元。 */
const synchsafe = (bytes: Uint8Array, at: number) => bytes[at] << 21 | bytes[at + 1] << 14 | bytes[at + 2] << 7 | bytes[at + 3];

function decode(encoding: number, bytes: Uint8Array): string {
  if (encoding === 3) return new TextDecoder().decode(bytes);
  if (encoding === 1 || encoding === 2) return new TextDecoder(encoding === 2 || bytes[0] === 0xfe ? 'utf-16be' : 'utf-16le').decode(bytes);
  // 標示成西歐編碼的中文檔名，多半是台灣舊軟體寫的 Big5
  return bytes.some(byte => byte > 0x7f) ? new TextDecoder('big5').decode(bytes) : latin(bytes);
}
const clean = (value: string) => value.split('\0')[0].replace(/^\uFEFF/, '').trim();

function readId3(bytes: Uint8Array): AudioTags {
  const tags: AudioTags = {};
  const version = bytes[3];
  const end = Math.min(bytes.length, 10 + synchsafe(bytes, 6));
  let at = 10;
  if (bytes[5] & 0x40) at += version === 4 ? synchsafe(bytes, 10) : uint32(bytes, 10) + 4;
  while (at + 10 < end) {
    const id = latin(bytes.subarray(at, at + 4));
    const size = version === 4 ? synchsafe(bytes, at + 4) : uint32(bytes, at + 4);
    if (!/^[A-Z0-9]{4}$/.test(id) || size <= 0 || at + 10 + size > end) break;
    const body = bytes.subarray(at + 10, at + 10 + size);
    const field = ID3_FIELDS[id];
    if (field && field !== 'cover') tags[field] = clean(decode(body[0], body.subarray(1))) || undefined;
    if (id === 'APIC' && !tags.cover) tags.cover = id3Picture(body);
    at += 10 + size;
  }
  return tags;
}

/** 編碼、類型\0、圖片種類、說明\0、圖片內容。說明用 UTF-16 時，結尾是兩個 0。 */
function id3Picture(body: Uint8Array): Blob | undefined {
  const mimeEnd = body.indexOf(0, 1);
  if (mimeEnd < 0) return undefined;
  const wide = body[0] === 1 || body[0] === 2;
  let at = mimeEnd + 2;
  while (at < body.length && (body[at] || wide && body[at + 1])) at += wide ? 2 : 1;
  return picture(body.slice(at + (wide ? 2 : 1)));
}
function picture(bytes: Uint8Array): Blob | undefined {
  const type = bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : bytes[0] === 0x89 && bytes[1] === 0x50 ? 'image/png' : '';
  return type ? new Blob([bytes as BlobPart], { type }) : undefined;
}

const CONTAINERS = ['moov', 'udta', 'meta', 'ilst'];
function readMp4(bytes: Uint8Array, start = 0, end = bytes.length, tags: AudioTags = {}): AudioTags {
  for (let at = start; at + 8 <= end;) {
    const size = uint32(bytes, at);
    const type = latin(bytes.subarray(at + 4, at + 8));
    const next = size === 0 ? end : at + size;
    if (size !== 0 && size < 8 || next > end) break;
    if (CONTAINERS.includes(type)) readMp4(bytes, at + (type === 'meta' ? 12 : 8), next, tags);
    // 每個標籤裡面包著一個 data：長度、'data'、型別、語系，然後才是內容
    const value = bytes.subarray(at + 24, next);
    if (MP4_FIELDS[type]) tags[MP4_FIELDS[type] as 'title'] = clean(new TextDecoder().decode(value)) || undefined;
    else if (type === 'trkn' && value[3]) tags.track = String(value[3]);
    else if (type === 'covr') tags.cover = picture(value.slice());
    at = next;
  }
  return tags;
}

/** m4a 的標籤常常寫在檔案最後面，先沿著區塊找到 moov 再讀那一段。 */
async function mp4Tags(file: Blob): Promise<AudioTags> {
  for (let at = 0; at + 16 <= file.size;) {
    const head = new Uint8Array(await file.slice(at, at + 16).arrayBuffer());
    let size = uint32(head, 0);
    if (size === 1) size = uint32(head, 8) * 2 ** 32 + uint32(head, 12);
    if (latin(head.subarray(4, 8)) === 'moov') return readMp4(new Uint8Array(await file.slice(at, at + Math.min(size || file.size, MAX_TAGS)).arrayBuffer()));
    if (size < 8) break;
    at += size;
  }
  return {};
}

export async function readTags(file: Blob): Promise<AudioTags> {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (latin(head.subarray(0, 3)) === 'ID3') return readId3(new Uint8Array(await file.slice(0, Math.min(10 + synchsafe(head, 6), MAX_TAGS)).arrayBuffer()));
  return latin(head.subarray(4, 8)) === 'ftyp' ? mp4Tags(file) : {};
}

/** 從檔名猜「講者-標題」；認得既有講師的名字就以它為準，分得出哪一段是人名。 */
export function guessFromName(fileName: string, known: string[]): { title: string; speaker: string } {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/^ES\d+[-_ ]*/i, '').trim();
  const parts = base.split(/\s*[-_－–—｜|]+\s*/).map(part => part.trim()).filter(Boolean);
  const speaker = [...known].sort((a, b) => b.length - a.length).find(name => base.includes(name)) || (parts.length === 2 && /^[\u4e00-\u9fff]{2,4}$/.test(parts[0]) ? parts[0] : '');
  const titles = parts.filter(part => !speaker || !part.startsWith(speaker));
  return { speaker, title: /[\u4e00-\u9fffa-z]/i.test(titles.join('')) ? titles.join(' ') : '' };
}

/** 讀出長度（秒）；讀不到就是 0，播放時會再補正。 */
export function readDuration(file: Blob): Promise<number> {
  return new Promise(resolve => {
    const audio = new Audio();
    const source = URL.createObjectURL(file);
    const finish = (seconds: number) => { clearTimeout(timer); URL.revokeObjectURL(source); audio.removeAttribute('src'); resolve(Number.isFinite(seconds) ? seconds : 0); };
    const timer = setTimeout(() => finish(0), 15_000);
    audio.preload = 'metadata';
    audio.onerror = () => finish(0);
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration)) return finish(audio.duration);
      // 瀏覽器錄的 webm 沒寫長度，跳到最後面才量得出來
      audio.ondurationchange = () => { if (Number.isFinite(audio.duration)) finish(audio.duration); };
      audio.currentTime = 1e7;
    };
    audio.src = source;
  });
}
