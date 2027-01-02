/** 設定頁的「# 標籤」：一次設定全部視頻號。先列出「原本 → 改成」，確認了才改。 */
import {api} from './api.js';
import {EACH, lbc} from './cost.js';
import {busy, button, dialog, h, say, section, tip, term, toast} from './dom.js';
import {cleanExtras, NOTHING, SHELF_TAGS, TARGETS} from './fields.js';

const count = number => number.toLocaleString(), hashed = tags => tags.map(tag => `#${tag}`).join(' ') || '沒有';

export function tagSection() {
  const shelf = h('select', {'aria-label': '播放清單要不要當標籤', onchange: () => check()}), tags = h('input', {type: 'text', maxLength: 300, 'aria-label': '每支都加的標籤', oninput: () => check()});
  const save = button('確認修改', () => confirm(), 'btn sun'), old = h('div', {}), body = h('div', {}, h('p', {}, '讀取中…'));
  let data = null;
  const same = name => data.sources.every(source => String(source[name]) === String(data.sources[0][name])), first = name => (data.sources[0] || data.mine)[name];
  const typed = () => cleanExtras({tags: tags.value}, NOTHING).tags;
  /** 只送有改的：各視頻號原本不一樣、又沒有動到的，維持各自的。 */
  const changes = () => ({...(shelf.value && !(same('shelf') && shelf.value === first('shelf')) && {shelf: shelf.value}), ...(tags.value !== tags.defaultValue && !(same('tags') && String(typed()) === String(first('tags'))) && {tags: typed()})});
  const check = () => { save.disabled = !Object.keys(changes()).length; };

  function confirm() {
    const change = changes(), rows = data.sources.flatMap(source => [
      change.shelf && change.shelf !== source.shelf && [`${source.name} 的播放清單標籤`, SHELF_TAGS[source.shelf], SHELF_TAGS[change.shelf]],
      change.tags && String(change.tags) !== String(source.tags) && [`${source.name} 的固定標籤`, hashed(source.tags), hashed(change.tags)],
    ].filter(Boolean));
    const yes = button('確認修改', () => busy(yes, async () => { data = await api('/api/sync/tags', change); node.close(); toast('改好了，雲端硬碟會自動跟著改'); draw(); }), 'btn sun');
    const node = dialog('改全部視頻號的 # 標籤', h('ul', {className: 'changes'}, rows.map(([label, from, to]) => h('li', {}, h('b', {}, label), h('span', {}, h('s', {}, from), ' → ', h('em', {}, to))))),
      h('ul', {className: 'effects'}, ['以後上傳的影片，和以後加入的視頻號，都用新的設定。', '雲端硬碟的說明和 .json 會自動重寫，不花錢。', '已經上傳到平台的不會自己變，要換的到「更新影片資訊」選。'].map(line => h('li', {}, line))),
      h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
  }

  function draw() {
    const mixed = !same('shelf'), waiting = data.sources.filter(source => !source.hidden && Object.values(source.old).some(Boolean));
    shelf.replaceChildren(...mixed ? [h('option', {value: ''}, '各視頻號不一樣，維持原本的')] : [], ...Object.entries(SHELF_TAGS).map(([value, label]) => h('option', {value}, label)));
    shelf.value = mixed ? '' : first('shelf');
    tags.value = tags.defaultValue = same('tags') ? first('tags').join(' ') : '';
    tags.placeholder = same('tags') ? '例如：安利 健康生活' : '各視頻號不一樣，維持原本的';
    old.replaceChildren(...waiting.length ? [h('h3', {}, '已經上傳、還是舊的', tip('已經上傳、還是舊的', '這些影片在平台上的標籤、說明還沒換成現在的設定。', `按「去更新」，選好影片再確認。YouTube 每支約 ${EACH.youtube.info} 點，Odysee 約 ${lbc(EACH.odysee.update)}，會先列出總共要用多少。`)),
      h('ul', {className: 'keys'}, waiting.map(source => h('li', {}, h('div', {}, h('strong', {}, source.name), h('span', {}, Object.entries(source.old).filter(([, total]) => total).map(([name, total]) => `${TARGETS[name]} ${count(total)} 支`).join('・'))),
        h('a', {className: 'btn small', href: `/rewrite?source=${source.id}`, 'aria-label': `更新「${source.name}」已經上傳的影片`}, '去更新'))))] : []);
    say(node, mixed ? '各視頻號不一樣' : SHELF_TAGS[first('shelf')]);
    body.replaceChildren(h('label', {className: 'field'}, h('span', {}, '播放清單自動變成標籤'), shelf), h('label', {className: 'field'}, h('span', {}, '每支都加的標籤（用空格分開）'), tags), h('div', {className: 'row ends'}, save), old);
    check();
  }
  const load = () => api('/api/sync/tags').then(found => { data = found; draw(); }, error => body.replaceChildren(h('p', {}, error.message)));
  const node = section('tags', '# 標籤', ['一次設定全部視頻號，以後加入的也一樣。',
    term('放在哪裡', '影片說明裡寫成「#標籤」；YouTube 和 Odysee 自己的標籤欄位也放一份。雲端硬碟的說明和 .json 也有。'),
    term('標籤欄位為什麼沒有 #', '平台的標籤欄位本來就只放標籤，加上 # 反而搜尋不到，所以送出時會拿掉。'),
    term('播放清單', '「AI小板凳微課」會變成「#AI小板凳微課」。空格和符號會拿掉，標籤才不會斷掉。')], false, body);
  node.addEventListener('toggle', () => { if (node.open && !data) void load(); }); // 打開才讀
  return node;
}
