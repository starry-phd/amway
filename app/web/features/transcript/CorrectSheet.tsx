import { useEffect, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { formatBatteries } from '../../../shared/battery';
import { replaceSentence, type Segment, type Sentence } from '../../../shared/transcripts';
import type { TrackDetail } from '../../../shared/types';
import { api, RequestError, url } from '../../core/api';
import { play } from '../../player/engine';
import { Button, Field, Sheet, Textarea } from '../../ui';
import { toast } from '../../ui/feedback';
import { refreshBatteries } from '../battery/data';
import { refreshTranscript } from './data';

/** 修正一句。送出馬上生效，第一次修正這一段會拿到電池；超級管理員之後會看過。 */
export function CorrectSheet({ track, segments, sentence, reward, onClose }: { track: TrackDetail; segments: Segment[]; sentence: Sentence | null; reward: number; onClose: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (sentence) setText(sentence.text); }, [sentence]);
  const save = async () => {
    if (!sentence) return;
    const before = segments.find(segment => segment.id === sentence.segmentId)!.text;
    setBusy(true);
    try {
      const { reward: given } = await api.put<{ reward: number }>(url`/api/transcripts/${track.id}/segments/${sentence.segmentId}`, { before, text: replaceSentence(before, sentence, text) });
      await refreshTranscript(track.id);
      if (given) { toast.reward(`改好了，獲得 ${formatBatteries(given)} 顆電池`); void refreshBatteries(); } else toast.ok('改好了，謝謝你');
      onClose();
    } catch (error) {
      toast.error(error);
      if (error instanceof RequestError && error.code === 'CHANGED') { await refreshTranscript(track.id); onClose(); }
    } finally { setBusy(false); }
  };
  return (
    <Sheet open={Boolean(sentence)} onClose={onClose} title="修正這一句" footer={<Button block busy={busy} disabled={!text.trim() || text.trim() === sentence?.text} onClick={save}>儲存修正</Button>}>
      <div className="grid gap-4">
        <Button variant="soft" icon={Volume2} onClick={() => sentence && void play(track, Math.max(0, sentence.start - 1))}>聽這一句</Button>
        <Field label="正確的內容" hint={reward > 0 ? `每一段第一次修正可以拿到 ${formatBatteries(reward)} 顆電池；亂改會被收回。` : undefined}>
          {props => <Textarea {...props} rows={4} maxLength={300} className="text-lg" value={text} onChange={event => setText(event.target.value)} />}
        </Field>
      </div>
    </Sheet>
  );
}
