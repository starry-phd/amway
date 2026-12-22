/** 回報抓不到的連結，以及擁有者的處理清單。 */
import {enablePush, pushSupported, session} from './account.js';
import {api} from './api.js';
import {dialog, h, toast} from './dom.js';
import {findUrl} from './platforms.js';

const STATUS = {new: '新回報', in_progress: '處理中', resolved: '修好了'};

export function openReport(url = '') {
  const address = h('input', {type: 'text', inputMode: 'url', required: true, value: url, placeholder: 'https://'});
  const note = h('textarea', {rows: 3, placeholder: '例如：影片在手機上可以正常觀看'});
  const notifyMe = session.member && pushSupported() && h('input', {type: 'checkbox', checked: true});
  const submit = h('button', {className: 'btn sun big', type: 'submit'}, '送出回報');
  const form = h('form', {onsubmit: async event => {
    event.preventDefault();
    submit.disabled = true;
    try {
      if (notifyMe?.checked) await enablePush();
      await api('/api/reports', {url: findUrl(address.value) || address.value, note: note.value});
      node.close();
      toast('已收到回報，謝謝你');
    } catch (error) {
      toast(error.message, 'bad');
      submit.disabled = false;
    }
  }},
  h('label', {className: 'field'}, h('span', {}, '抓不到的網址'), address),
  h('label', {className: 'field'}, h('span', {}, '補充說明（選填）'), note),
  notifyMe && h('label', {className: 'check'}, notifyMe, '修好時通知我'),
  h('div', {className: 'row'}, submit));
  const node = dialog('回報抓不到的連結', form);
}

export async function openReportList(onOpen) {
  const body = h('div', {}, h('p', {className: 'hint'}, '讀取中…'));
  const node = dialog('處理回報', body);
  try {
    const {reports} = await api('/api/reports');
    body.replaceChildren(reports.length ? h('ul', {className: 'report-list'}, reports.map(report => {
      const select = h('select', {'aria-label': '處理狀態', onchange: async () => {
        try {
          await api(`/api/reports/${report.id}`, {status: select.value});
          report.status = select.value;
          toast(`已標示為「${STATUS[select.value]}」`);
        } catch (error) { select.value = report.status; toast(error.message, 'bad'); }
      }}, Object.entries(STATUS).map(([value, text]) => h('option', {value}, text)));
      select.value = report.status;
      return h('li', {},
        h('button', {className: 'link', type: 'button', onclick: () => { node.close(); onOpen(report.url); }}, report.url || '（沒有網址）'),
        report.note && h('p', {}, report.note),
        h('div', {className: 'row'}, h('small', {}, `${report.reporter}・${new Date(report.createdAt).toLocaleString('zh-TW')}`), select));
    })) : h('p', {}, '目前沒有任何回報。'));
  } catch (error) { body.replaceChildren(h('p', {className: 'notice'}, error.message)); }
}
