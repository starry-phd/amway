/** 會真的記住檔案、資料夾與收到內容的 Google 雲端硬碟。只認得 drive.js 用到的查詢。 */
export function fakeDrive({fail = {}} = {}) {
  const drive = {files: [], calls: [], puts: 0, tokens: new Set(), free: null, connected: true, problem: ''};
  const refuse = (status, reason) => Response.json({error: {code: status, errors: [{reason}]}}, {status});
  const matches = (file, q) => q.split(' and ').every((_, index, parts) => {
    // key 與 value 的條件本身也有 and，先合併回來。
    const text = parts[index];
    if (text.startsWith('value=')) return true;
    const mark = text.match(/^appProperties has { key='(.+)'$/);
    if (mark) return file.appProperties?.[mark[1]] === parts[index + 1].match(/^value='(.+)' }$/)[1];
    if (text === 'trashed = false') return !file.trashed && !file.deleted;
    const [, value, operator] = text.match(/'(.+)' (in parents)$/) || [];
    if (operator) return file.parents?.includes(value);
    const [, wanted] = text.match(/^mimeType = '(.+)'$/); // 正式環境不接受 shortcutDetails.targetId
    return file.mimeType === wanted;
  });
  const add = file => {
    const made = {id: `f${drive.files.length + 1}`, webViewLink: `https://drive.google.com/file/d/f${drive.files.length + 1}/view`, parents: ['root'], ...file};
    drive.files.push(made);
    return made;
  };
  drive.add = add;
  drive.path = file => {
    const parent = drive.files.find(({id}) => id === file.parents[0]);
    return `${parent ? `${drive.path(parent)}/` : ''}${file.name}`;
  };
  /** 存成功的影片，不含封面與資料夾。 */
  drive.videos = () => drive.files.filter(({mimeType}) => mimeType?.startsWith('video/'));
  drive.tree = () => drive.files.map(file => `${drive.path(file)}${file.shortcutDetails ? ' →' : ''}`);
  drive.platform = {
    driveStatus: async () => ({connected: drive.connected, name: 'a@example.test', free: drive.free, total: null, problem: drive.problem, enable: 'https://console'}),
    driveToken: async () => 'DRIVE', driveLogin: async () => 'https://accounts.google.com/x', disconnectDrive: async () => { drive.connected = false; },
  };
  const uploads = [];
  drive.handle = async (url, init = {}) => {
    drive.tokens.add(new Headers(init.headers).get('Authorization'));
    const id = url.pathname.split('/files/')[1], pending = uploads[url.searchParams.get('upload_id')];
    const type = url.searchParams.get('uploadType');
    if (type === 'media') {
      const file = drive.files.find(item => item.id === id);
      if (!file || file.deleted) return refuse(404, 'notFound');
      file.bytes = Buffer.from(init.body);
      return Response.json({id});
    }
    if (type === 'multipart') {
      const edge = init.headers['Content-Type'].match(/boundary=(.+)$/)[1], [about, body] = init.body.split(`--${edge}`).slice(1, 3).map(part => part.replace(/^\r\n[^\r]+\r\n\r\n/, '').replace(/\r\n$/, ''));
      return Response.json(add({...JSON.parse(about), bytes: Buffer.from(body)}));
    }
    if (url.pathname.startsWith('/upload/') && !init.method?.startsWith('PUT')) {
      drive.calls.push('upload');
      if (drive.full) return refuse(403, 'storageQuotaExceeded');
      if (drive.slow) return refuse(403, 'userRateLimitExceeded');
      const number = uploads.push({id, file: JSON.parse(init.body), size: Number(init.headers['X-Upload-Content-Length']), bytes: Buffer.alloc(0)}) - 1;
      return new Response(null, {headers: {Location: `https://www.googleapis.com/upload/drive/v3/files?upload_id=${number}`}});
    }
    if (init.method === 'PUT') {
      const [, range] = init.headers['Content-Range'].match(/^bytes (.+)\/\d+$/);
      const answer = () => pending.bytes.length < pending.size
        ? new Response(null, {status: 308, headers: pending.bytes.length ? {Range: `bytes=0-${pending.bytes.length - 1}`} : {}})
        : Response.json(pending.id ? Object.assign(drive.files.find(file => file.id === pending.id), pending.file, {bytes: pending.bytes}) : add({...pending.file, bytes: pending.bytes}));
      if (range === '*') return answer();
      if (Number(range.split('-')[0]) !== pending.bytes.length) return new Response('wrong offset', {status: 400});
      const body = Buffer.from(await new Response(init.body).arrayBuffer());
      const broken = fail[++drive.puts];
      pending.bytes = Buffer.concat([pending.bytes, broken ? body.subarray(0, broken.kept) : body]);
      if (broken) throw new TypeError('connection reset');
      return answer();
    }
    if (init.method === 'POST') {
      drive.calls.push('create');
      return Response.json(add(JSON.parse(init.body)));
    }
    if (init.method === 'PATCH') {
      if (drive.frozen) return refuse(500, 'backendError');
      drive.calls.push('move');
      const file = drive.files.find(item => item.id === id), to = url.searchParams.get('addParents');
      if (!file || file.deleted) return refuse(404, 'notFound');
      Object.assign(file, JSON.parse(init.body), to && {parents: [to]});
      return Response.json({id, name: file.name, parents: file.parents});
    }
    const file = drive.files.find(item => item.id === id);
    if (init.method === 'DELETE') {
      if (drive.stuck) return refuse(500, 'backendError');
      if (!file || file.deleted) return refuse(404, 'notFound');
      drive.files = drive.files.filter(item => item !== file);
      return new Response(null, {status: 204});
    }
    if (id && (!file || file.deleted)) return refuse(404, 'notFound'); // 在垃圾桶裡的還讀得到
    if (url.searchParams.get('alt') === 'media') {
      const [, from, to] = new Headers(init.headers).get('Range')?.match(/^bytes=(\d+)-(\d+)$/) || [];
      drive.calls.push('read');
      return new Response(from ? file.bytes.subarray(Number(from), Number(to) + 1) : file.bytes, {status: from ? 206 : 200, headers: {'Content-Type': file.mimeType}});
    }
    if (id) return Response.json({...file, size: String(file.bytes?.length ?? 0)});
    return Response.json({files: drive.files.filter(file => matches(file, url.searchParams.get('q'))).map(file => ({...file, size: String(file.bytes?.length ?? 0)}))});
  };
  return drive;
}
