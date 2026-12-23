import { ExternalLink } from 'lucide-react';
import type { Sentence } from '../../../shared/transcripts';
import { Sheet } from '../../ui';

const LANGUAGES = [['en', '英文'], ['vi', '越南文'], ['id', '印尼文'], ['th', '泰文'], ['ja', '日文'], ['ko', '韓文'], ['zh-CN', '簡體中文']];
/** Google 翻譯的網址太長會打不開。 */
const MAX = 1200;

/** 翻譯交給 Google 翻譯：免費、語言最多，也不用另外維護一份譯文。從目前播放的地方開始帶過去。 */
export function TranslateSheet({ sentences, active, open, onClose }: { sentences: Sentence[]; active: number; open: boolean; onClose: () => void }) {
  let text = '';
  for (const sentence of sentences.slice(Math.max(0, active))) { if (text.length + sentence.text.length > MAX) break; text += `${sentence.text}\n`; }
  return (
    <Sheet open={open} onClose={onClose} title="翻譯成哪一種語言？">
      <p className="mb-4 text-muted">會打開 Google 翻譯，並帶入{active > 0 ? '目前播放位置之後' : '開頭'}的內容。</p>
      <ul className="grid grid-cols-2 gap-3">
        {LANGUAGES.map(([code, name]) => <li key={code}><a target="_blank" rel="noreferrer" href={`https://translate.google.com/?op=translate&sl=auto&tl=${code}&text=${encodeURIComponent(text)}`} onClick={onClose}
          className="flex min-h-14 items-center justify-between rounded-2xl border border-line px-4 font-semibold transition hover:border-brand">{name}<ExternalLink className="size-5 text-muted" aria-hidden /></a></li>)}
      </ul>
    </Sheet>
  );
}
