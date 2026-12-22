'use strict';
// 管理員專用：把解析好的微信影片直接從伺服器傳到自己的 YouTube 頻道。
(() => {
  if (window.DownloadStarryYouTubeUpload) return;
  const api = window.SaveVideoAPI;
  const actions = document.getElementById('video-download-actions');
  const source = document.getElementById('download-url');
  const titleNode = document.getElementById('title');
  const videoButton = document.getElementById('download-video-button');
  const result = document.getElementById('result');
  if (!api || !actions || !source || !titleNode || !videoButton || !result) return;

  const isWeChat = value => {
    try { return new URL(value).hostname === 'weixin.qq.com'; } catch (_) { return false; }
  };
  const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

  const style = document.createElement('style');
  style.textContent = `
.yt-upload{margin-top:12px;padding:14px;border:1px solid var(--line);border-radius:18px;background:var(--card);color:var(--ink);text-align:left}
.yt-upload[hidden],.yt-upload [hidden]{display:none!important}
.yt-upload h3{margin:0 0 10px;font-size:16px}
.yt-upload label{display:block;margin:0 0 10px;font-size:13px;font-weight:700}
.yt-upload input,.yt-upload textarea,.yt-upload select{box-sizing:border-box;display:block;width:100%!important;max-width:none!important;margin-top:4px;padding:10px;border:1px solid var(--line);border-radius:10px;background:transparent;color:inherit;font:inherit;font-size:16px;font-weight:400}
.yt-upload option{color:#111}
.yt-upload textarea{min-height:88px;resize:vertical}
.yt-upload button,.yt-upload .yt-link{box-sizing:border-box;display:block;width:100%;min-height:46px;padding:12px;border:0;border-radius:12px;background:#c4001a;color:#fff;font:inherit;font-weight:800;text-align:center;text-decoration:none;cursor:pointer}
.yt-upload button:disabled{opacity:.6;cursor:default}
.yt-upload p{margin:8px 0 0;font-size:13px;line-height:1.5}
.yt-upload progress{width:100%;margin-top:10px}`;
  document.head.append(style);

  const panel = document.createElement('section');
  panel.className = 'yt-upload';
  panel.hidden = true;
  panel.setAttribute('aria-label', '上傳到 YouTube');
  panel.innerHTML = `
<h3>上傳到 YouTube<span data-channel></span></h3>
<form>
  <label>標題<input name="title" maxlength="100" required></label>
  <label>說明<textarea name="description" maxlength="5000"></textarea></label>
  <label>誰可以看<select name="privacy"><option value="private">私人（只有自己）</option><option value="unlisted">不公開（有連結才能看）</option><option value="public">公開</option></select></label>
  <button type="submit">一鍵上傳到 YouTube</button>
  <p>請只上傳自己的影片，或已取得授權的影片。</p>
</form>
<a class="yt-link" data-connect href="https://sync.starry.phd/" target="_blank" rel="noopener" hidden>YouTube 尚未連接，前往繁星共振授權</a>
<progress max="100" value="0" hidden></progress>
<p data-status role="status" hidden></p>
<a class="yt-link" data-result target="_blank" rel="noopener" hidden>在 YouTube Studio 查看影片</a>`;
  actions.append(panel);

  const form = panel.querySelector('form');
  const submit = form.querySelector('button');
  const bar = panel.querySelector('progress');
  const status = panel.querySelector('[data-status]');
  const connect = panel.querySelector('[data-connect]');
  const link = panel.querySelector('[data-result]');
  let uploading = false;
  let currentUrl = '';

  const show = (text, percent) => {
    status.hidden = !text;
    status.textContent = text;
    bar.hidden = percent === undefined;
    if (percent !== undefined) bar.value = percent;
  };

  /** 微信只有一段文字：第一句當標題，全文放說明。 */
  const splitCaption = caption => {
    const text = caption.trim();
    const first = text.match(/^.+?[。！？!?]/u)?.[0] || text;
    return {title: Array.from(first.replace(/#\S+/g, '').trim() || text).slice(0, 100).join(''), description: text};
  };

  const fillConnection = data => {
    form.hidden = !data.connected;
    connect.hidden = data.connected;
    panel.querySelector('[data-channel]').textContent = data.connected && data.channelName ? `｜${data.channelName}` : '';
  };

  const refresh = async () => {
    if (uploading) return;
    const url = source.value.trim();
    if (result.hidden || !isWeChat(url)) {
      panel.hidden = true;
      currentUrl = '';
      return;
    }
    if (url === currentUrl) return;
    currentUrl = url;
    panel.hidden = true;
    const response = await fetch(api.endpoint('/api/youtube/status'), {cache: 'no-store'}).catch(() => null);
    // 一般會員會收到 403，直接不顯示這個功能。
    if (!response?.ok || currentUrl !== url) return;
    fillConnection(await response.json());
    const caption = splitCaption(titleNode.textContent || '');
    form.elements.title.value = caption.title;
    form.elements.description.value = caption.description;
    form.elements.privacy.value = 'private';
    submit.disabled = false;
    submit.textContent = '一鍵上傳到 YouTube';
    link.hidden = true;
    show('');
    panel.hidden = false;
  };

  const downloadOnServer = async url => {
    const {job_id: jobId} = await api.startDownload({url, type: 'video', quality: document.getElementById('quality')?.value || 'best'});
    while (true) {
      await wait(750);
      const data = await api.progress(jobId);
      if (data.status === 'finished') return jobId;
      if (data.status === 'error') throw new Error(data.error || '微信影片下載失敗');
      if (data.status === 'cancelled') throw new Error('下載已停止');
      show(`1/2 取得微信影片 ${Math.round(Number(data.progress) || 0)}%`, (Number(data.progress) || 0) / 2);
    }
  };

  const sendToYouTube = async (jobId, fields) => {
    const response = await fetch(api.endpoint('/api/youtube/upload'), {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({jobId, ...fields}),
    });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'YouTube 上傳失敗');
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines.filter(Boolean)) {
        const event = JSON.parse(line);
        if (event.type === 'done') return event;
        if (event.type === 'error') throw new Error(event.error);
        const percent = event.sent / event.total * 100;
        show(percent >= 100 ? '2/2 已送出，等待 YouTube 確認…' : `2/2 上傳到 YouTube ${Math.round(percent)}%`, 50 + percent / 2);
      }
    }
    throw new Error('上傳中斷，請先到 YouTube Studio 確認影片是否已出現，再決定是否重傳');
  };

  const warnBeforeLeaving = event => { event.preventDefault(); };

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (uploading) return;
    if (videoButton.disabled) {
      show('目前正在下載，完成後再上傳');
      return;
    }
    uploading = true;
    submit.disabled = true;
    submit.textContent = '上傳中，請不要關閉頁面…';
    link.hidden = true;
    window.addEventListener('beforeunload', warnBeforeLeaving);
    const fields = {
      title: form.elements.title.value,
      description: form.elements.description.value,
      privacy: form.elements.privacy.value,
    };
    try {
      show('1/2 取得微信影片…', 0);
      const jobId = await downloadOnServer(currentUrl);
      show('2/2 上傳到 YouTube…', 50);
      const video = await sendToYouTube(jobId, fields);
      const label = {private: '私人', unlisted: '不公開', public: '公開'}[video.privacy] || video.privacy;
      show(`上傳完成，目前是「${label}」。YouTube 可能還要幾分鐘處理畫質。`);
      link.href = `https://studio.youtube.com/video/${encodeURIComponent(video.videoId)}/edit`;
      link.hidden = false;
      submit.textContent = '已上傳';
    } catch (error) {
      show(error?.message || 'YouTube 上傳失敗');
      submit.disabled = false;
      submit.textContent = '重新上傳';
    } finally {
      uploading = false;
      window.removeEventListener('beforeunload', warnBeforeLeaving);
      void refresh();
    }
  });

  new MutationObserver(() => void refresh()).observe(result, {attributes: true, attributeFilter: ['hidden']});
  window.DownloadStarryYouTubeUpload = Object.freeze({refresh, splitCaption});
  void refresh();
})();
