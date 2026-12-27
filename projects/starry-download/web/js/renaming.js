/** 改影片的名稱（擁有者 2026-12-28 指定）：雲端硬碟的檔案一起改，已經上傳的平台可以選。先列出「原本 → 改成」，確認了才改。 */
import {api} from './api.js';
import {agreeToSpend, costBox, EACH} from './cost.js';
import {busy, button, dialog, h, toast} from './dom.js';
import {fileTitle} from './fields.js';

const LABELS = {youtube: 'YouTube', gjw: '乾淨世界', odysee: 'Odysee'};

/** 改好以後回傳新的名稱；取消是空字串。 */
export async function renameVideo(source, id) {
  const {title, file, stamp, platforms} = await api(`/api/sync/${source}/rename?video=${id}`);
  const name = h('textarea', {rows: 3, maxLength: 100, 'aria-label': '新的名稱'}), next = h('strong', {}), costs = h('div', {});
  name.value = title;
  const also = h('input', {type: 'checkbox', checked: platforms.length > 0});
  const wanted = () => also.checked ? platforms : [];
  const costOf = () => ({youtube: wanted().includes('youtube') ? EACH.youtube.info : 0, odysee: wanted().includes('odysee') ? EACH.odysee.update : 0});
  const typed = () => name.value.replace(/\s+/g, ' ').trim(), kind = file?.match(/\.[a-z0-9]+$/i)?.[0] || '.mp4';
  return new Promise(resolve => {
    let answer = '';
    const yes = button('確認修改', () => busy(yes, async () => {
      if (!await agreeToSpend(costOf())) return;
      ({title: answer} = await api(`/api/sync/${source}/rename`, {video: id, title: typed(), platforms: wanted()}));
      node.close();
      toast(file === '' ? '名稱改好了' : '名稱改好了，雲端硬碟會自動跟著改');
    }), 'btn sun');
    let shown = null;
    function say() {
      next.textContent = `${stamp}${fileTitle(typed())}${kind}`;
      yes.disabled = !fileTitle(typed()) || typed() === title;
      if (shown !== also.checked) { shown = also.checked; costs.replaceChildren(...[costBox(costOf())].filter(Boolean)); }
    }
    const node = dialog('改名稱', h('div', {className: 'asking'}, h('label', {className: 'field'}, h('span', {}, '名稱'), name)),
      h('dl', {className: 'renames'}, h('dt', {}, '原本的檔名'), h('dd', {}, file || (file === null ? '現在讀不到' : '還沒存到雲端硬碟')), h('dt', {}, '改成'), h('dd', {}, next)),
      h('ul', {className: 'effects'}, h('li', {}, '雲端硬碟的影片、封面、.json 一起改名。'), h('li', {}, '前面的發布日期會留著，檔案才會照時間排。'), platforms.length > 0 && h('li', {}, '平台的說明和標籤，也會換成現在的設定。')),
      platforms.length > 0 && h('label', {className: 'check'}, also, `${platforms.map(one => LABELS[one]).join('、')} 的標題也一起改`), costs, h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
    node.addEventListener('close', () => resolve(answer));
    name.oninput = say;
    also.onchange = say;
    say();
    name.focus();
    name.select();
  });
}
