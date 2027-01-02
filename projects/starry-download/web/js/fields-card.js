/** 欄位對應的視窗：每個欄位在各平台放到哪裡、要不要放，所有平台固定加上什麼，下面直接看得到上傳後的樣子。 */
import {api} from './api.js';
import {busy, button, dialog, h, icon, sign, tip, toast} from './dom.js';
import {cleanExtras, cleanFields, difference, FACTORY, FIELDS, fill, GROUPS, isOwn, must, needsShelf, NOTHING, placeOf, SHELF_TAGS, shelved, TARGETS, UNFIXED} from './fields.js';
import {fixedLines} from './fixed-card.js';
import {LOGOS} from './sync-card.js';

const NAMES = Object.keys(TARGETS), ORIGINAL = {fields: FACTORY, extras: NOTHING, fixed: UNFIXED};
const logo = name => h('img', {src: `/platforms/${LOGOS[name]}.svg`, alt: '', width: 22, height: 22});

/** 上傳後的樣子，一項一列。filled 是 fields.js 的 fill 算出來的內容，加上這個帳號的固定欄位 fixed；art 是有放封面時要寫的字。 */
export function outcome(target, {title, description, tags, cover, cut, published, recordingDate, containsSyntheticMedia, fixed = {}}, art = '放上去') {
  const rows = [['標題', title], ['封面', cover ? art : '不放，平台自己選一張畫面'], target !== 'gjw' && ['標籤', tags.map(tag => `#${tag}`).join(' ')], target === 'youtube' && ['拍攝日期', recordingDate], containsSyntheticMedia && ['AI 聲明', '有，YouTube 會在影片上標示'], target === 'odysee' && ['發布日期', published || '上傳的時間'], ...fixedLines(fixed, target), ['說明', description]];
  return rows.filter(Boolean).map(([name, text]) => h('div', {}, h('dt', {}, name), h('dd', {}, text || '空白', name === '說明' && cut && h('em', {}, '太長，說明文字會縮短'))));
}

/** 存成預設也要先看過「原本 → 改成」，按了確認才存。 */
function confirmDefault(before, after, run) {
  const changes = difference(before, after);
  if (!changes.length) return toast('和現在的預設相同');
  const yes = button('確認修改', () => busy(yes, async () => { await run(); node.close(); toast('已存成你的預設'); }), 'btn sun');
  const node = dialog('存成我的預設', h('p', {}, '之後新加入的帳號都會用這一份，已經加入的帳號不會變。'),
    h('ul', {className: 'changes'}, changes.map(([label, from, to]) => h('li', {}, h('b', {}, label), h('span', {}, h('s', {}, from), ' → ', h('em', {}, to))))),
    h('div', {className: 'row ends'}, button('取消', () => node.close()), yes));
  return null;
}

/** settings 是這個帳號現在的設定，onsave 收到改好的 {fields, extras, fixed}。 */
export function fieldDialog(source, settings, onsave) {
  let chosen = {fields: settings.fields, extras: settings.extras, fixed: settings.fixed}, mine = null, sample = null, have = {}, shown = settings.targets[0] || NAMES[0];
  const value = field => ({標題: sample?.title, 說明文字: sample?.caption, 標籤: sample?.tags.map(tag => `#${tag}`).join(' '), 封面圖: sample && '影片旁邊的 -cover 圖檔'}[field.name] ?? sample?.fields[field.name]);
  // 不是每支都有的欄位，標出大約多少影片有；整理好的影片太少時不標。
  const share = ({name}) => {
    if (['標題', '說明文字', '標籤', '封面圖'].includes(name)) return ''; // 這幾項另外存，不在統計裡
    const all = have['來源'] || 0, some = have[name] || 0, part = Math.round(some / all * 100);
    if (all < 20 || part >= 95) return '';
    return some ? `${part ? `${part}%` : '不到 1%'} 的影片有` : '目前都沒有';
  };
  const cells = [], values = [];
  // 內容太長時只顯示一行，點一下看完整的。
  const reveal = (one, on) => { one.toggleAttribute('data-open', on); one.setAttribute('aria-expanded', String(on)); };
  const opened = () => values.some(([text]) => text.hasAttribute('data-open'));
  const measure = () => {
    for (const [text] of values) {
      const cut = text.hasAttribute('data-open') || text.scrollWidth > text.clientWidth;
      text.toggleAttribute('data-cut', cut);
      text.disabled = !cut;
    }
    full.hidden = !values.some(([text]) => text.hasAttribute('data-cut'));
    full.textContent = opened() ? '收起內容' : '看完整內容';
  };
  const full = button('看完整內容', () => { const on = !opened(); for (const [text] of values) reveal(text, on && text.hasAttribute('data-cut')); measure(); }, 'btn small');

  const set = (target, field, on) => { const {fields} = chosen; chosen = {...chosen, fields: cleanFields({[target]: on ? [...fields[target], field.id] : fields[target].filter(id => id !== field.id)}, fields)}; };
  const row = field => {
    const text = h('button', {className: 'value', type: 'button', 'aria-expanded': 'false', onclick: () => { reveal(text, !text.hasAttribute('data-open')); measure(); }}), often = h('i', {}), free = NAMES.filter(target => !must(field, target));
    values.push([text, often, field]);
    const label = h('strong', {}, field.name, often);
    return h('li', {}, h('div', {className: 'what'},
      free.length ? h('button', {type: 'button', title: `「${field.name}」所有平台一起勾選或拿掉`, onclick: () => {
        const on = !free.every(target => chosen.fields[target].includes(field.id));
        for (const target of free) set(target, field, on);
        draw();
      }}, label) : label, text),
      NAMES.map(target => {
        const input = h('input', {type: 'checkbox', disabled: Boolean(must(field, target)), 'aria-label': `${field.name}放進 ${TARGETS[target]}的${placeOf(field, target)}`, onchange: () => { set(target, field, input.checked); draw(); }});
        cells.push([input, target, field]);
        return h('label', {className: 'cell', dataset: {place: isOwn(field, target) ? 'own' : 'note', target}, onclick: must(field, target) ? () => toast(must(field, target)) : null}, input, h('span', {}, icon(must(field, target) ? 'lock' : 'check'), placeOf(field, target)));
      }));
  };
  // 播放清單由別的設定決定，這裡只顯示放在哪裡，點了就說明。
  const shelf = target => needsShelf(target, settings.privacy);
  const why = target => toast(shelf(target) ? 'Odysee 的播放清單只收公開的影片，所以把播放清單名稱寫在標題最前面，用「|」隔開' : '影片一定要有分類才會傳，固定照分類放進播放清單');
  const lists = h('li', {}, h('div', {className: 'what'}, h('strong', {}, '分類'), h('span', {className: 'value'}, '照影片的分類放進播放清單')),
    NAMES.map(target => h('label', {className: 'cell', dataset: {place: 'own', target}, onclick: () => why(target)}, h('input', {type: 'checkbox', disabled: true, checked: true, 'aria-label': `分類放進 ${TARGETS[target]}的${shelf(target) ? '標題最前面' : '播放清單'}`}), h('span', {}, icon('check'), shelf(target) ? '標題前面' : '播放清單'))));

  const heads = h('div', {className: 'heads'}, h('span', {}, '欄位'), NAMES.map(target => h('span', {}, logo(target), TARGETS[target])));
  const table = h('div', {className: 'mapping'}, heads, Object.entries(GROUPS).map(([group, name]) => h('section', {'aria-label': name}, h('h3', {}, name),
    h('ul', {}, FIELDS.filter(field => field.group === group).map(row), group === 'main' && lists))));

  // 固定加上的內容，所有平台共用：打字時預覽跟著變，離開欄位才整理格式。
  const type = extras => { chosen = {...chosen, extras: cleanExtras(extras, chosen.extras)}; draw(); };
  const ending = h('textarea', {rows: 3, maxLength: 500, placeholder: '例如：喜歡這支影片，歡迎訂閱頻道', oninput: () => type({ending: ending.value}), onblur: () => draw()});
  const tags = h('input', {type: 'text', maxLength: 300, placeholder: '例如：安利 健康生活', oninput: () => type({tags: tags.value}), onblur: () => draw()});

  const shelving = h('select', {onchange: () => type({shelf: shelving.value})}, Object.entries(SHELF_TAGS).map(([value, label]) => h('option', {value}, label)));

  const about = h('div', {className: 'sample'}), result = h('dl', {className: 'outcome'});
  const tabs = NAMES.map(target => h('button', {type: 'button', role: 'tab', value: target, onclick: () => { shown = target; draw(); }}, logo(target), TARGETS[target]));
  const other = button('換一支', event => busy(event.currentTarget, () => load(1 + Math.floor(Math.random() * (source.backup.done - 1)))), 'btn small');
  const mineButton = button('套用我的預設', () => { chosen = mine; draw(); }, 'btn small');
  const presets = h('div', {className: 'row'}, mineButton, button('恢復原廠設定', () => { chosen = ORIGINAL; draw(); }, 'btn small'));
  const keep = button('存成預設', () => confirmDefault(mine || ORIGINAL, chosen, async () => { ({mine} = await api('/api/sync/fields', chosen)); draw(); }));

  function draw() {
    for (const [input, target, field] of cells) input.checked = chosen.fields[target].includes(field.id);
    for (const [text, often, field] of values) { text.textContent = value(field) || (sample ? '這支沒有' : ''); often.textContent = share(field); }
    measure();
    mineButton.hidden = !mine;
    for (const tab of tabs) tab.setAttribute('aria-selected', String(tab.value === shown));
    if (document.activeElement !== ending) ending.value = chosen.extras.ending;
    if (document.activeElement !== tags) tags.value = chosen.extras.tags.join(' ');
    shelving.value = chosen.extras.shelf;
    result.hidden = !sample;
    if (!sample) return;
    about.replaceChildren(h('p', {}, '範例：', h('strong', {}, sample.title)), h('div', {className: 'row'}, full, source.backup.done > 1 && other));
    result.replaceChildren(...outcome(shown, {...fill(shown, chosen.fields[shown], sample, chosen.extras), ...(shelf(shown) && {title: shelved(sample.title, sample.shelves)}), fixed: chosen.fixed}));
  }

  const load = async skip => {
    const found = await api(`/api/sync/${source.id}/fields?skip=${skip}`);
    ({mine, sample} = found);
    have = found.have || have;
    if (!sample) about.replaceChildren(h('p', {}, '存好第一支影片後，這裡會顯示範例。'));
    draw();
  };
  const node = dialog('欄位對應', about, presets, table,
    h('section', {className: 'preview', 'aria-label': '所有平台固定加上的內容'}, h('h3', {}, '每支影片固定加上', tip('每支影片固定加上', '這裡填的內容，每一支影片傳到每一個平台都會加上，以後新增的平台也一樣。', '標籤會在說明裡寫成「#標籤」，平台自己的標籤欄位也放一份（那裡不用 #）。要一次改全部視頻號，到「設定 → # 標籤」。')),
      h('label', {className: 'field'}, h('span', {}, '說明最後加一段文字'), ending), h('label', {className: 'field'}, h('span', {}, '標籤（用空格分開）'), tags), h('label', {className: 'field'}, h('span', {}, '播放清單自動變成標籤'), shelving),
      h('h3', {}, '上傳後的樣子'), h('div', {className: 'tabs', role: 'tablist', 'aria-label': '看哪個平台'}, tabs), result),
    h('footer', {className: 'row ends'}, keep, button('取消', () => node.close()), button('確定', () => { onsave(chosen); node.close(); }, 'btn sun')));
  node.classList.add('wide');
  node.querySelector('h2').append(tip('欄位對應',
    sign(NAMES, '有顏色', '放進平台自己的欄位。三種顏色只是分辨平台：紅色 YouTube、藍色 乾淨世界、橘色 Odysee，沒有好壞之分。'),
    sign('note', '灰色', '平台沒有這個欄位，寫在影片的說明裡。'), sign('off', '空心', '不放。'), sign(icon('lock'), '鎖頭', '平台規定一定要放，拿不掉。'),
    '點格子就能勾選或拿掉；點欄位名稱，所有平台一起改；點後面的內容，看完整的文字。'));
  new ResizeObserver(measure).observe(table);
  node.addEventListener('click', event => { if (event.target === node) event.stopImmediatePropagation(); }, true); // 點到旁邊不關閉，免得選到一半的不見
  draw();
  load(0).catch(error => { about.replaceChildren(h('p', {className: 'bad'}, error.message)); });
  return node;
}

/** 卡片上的入口：每個平台現在放幾項。 */
export function fieldsRow(onclick) {
  const counts = NAMES.map(target => h('b', {title: `${TARGETS[target]} 放幾項`}));
  return {node: h('button', {className: 'fields-row', type: 'button', onclick}, h('strong', {}, '欄位對應'), icon('next'), h('span', {}, NAMES.map((target, index) => h('span', {}, logo(target), counts[index])))),
    update: fields => NAMES.forEach((target, index) => { counts[index].textContent = fields[target].length; })};
}
