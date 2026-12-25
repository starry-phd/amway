import { ChevronDown, Save, Trash2, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useParams } from 'wouter';
import { formatBatteries } from '../../../shared/battery';
import { MAX_KEYWORDS } from '../../../shared/catalog';
import { SOCIAL_PLATFORMS } from '../../../shared/options';
import { GAR_RANKS, isPublicRank, SPEAKER_RANKS } from '../../../shared/ranks';
import { audienceText, EMPTY_TRACK, MAX_CATEGORIES, MAX_COMMENT_REWARD, MAX_SPEAKERS, MAX_UNLOCK, MAX_VIP_TRACKS, REQUIRED_RANKS, speakerNames, splitSpeakerRank, type EditableTrack, type NewAudio, type StudioOptions, type TrackInput } from '../../../shared/studio';
import { LANGUAGES, transcribeCostUsd, type LanguageHint } from '../../../shared/transcripts';
import type { LinkItem } from '../../../shared/types';
import { api, RequestError, url } from '../../core/api';
import { to } from '../../core/links';
import { refreshSession, useMe } from '../../core/query';
import { Button, Card, Chip, ErrorNote, Field, Input, Page, Select, Spinner, Switch, Textarea, cx, Tip } from '../../ui';
import { confirm, toast } from '../../ui/feedback';
import { StickyBar } from '../me/StickyBar';
import { AudioCard } from './AudioCard';
import { CoverPicker, coverFrom, saveNewCover, type NewCover } from './CoverPicker';
import { drafts, rankLabel, refreshStudio, useCategories, useEditable, useLanguage, useStudioOptions, useSuggestions } from './data';
import { DeleteTrack } from './DeleteTrack';
import { DateInput, LinkInput, NameInput } from './inputs';
import { guessFromName, readDuration, readTags } from './tags';
import { choose, forget, ready, restore, start } from './upload';
import { FormUpload } from './UploadProgress';
import { UploadersOnly } from './UploadersOnly';
import { upload } from './uploadState';

const same = (a: TrackInput, b: TrackInput) => JSON.stringify(a) === JSON.stringify(b);

/** 沒填網址的列不送；名稱空白就用網站名稱。 */
const tidyLinks = <T extends LinkItem>(links: T[]): T[] => links.filter(item => item.url).map(item => ({ ...item, name: item.name.trim() || item.url.replace(/^https?:\/\//, '').split('/')[0].slice(0, 80) }));

function Form({ id, original, options }: { id: string; original: EditableTrack | null; options: StudioOptions }) {
  const me = useMe()!;
  const [, navigate] = useLocation();
  const draftKey = drafts.key(me.id, id);
  const server = original?.input || EMPTY_TRACK;
  const [draft] = useState(() => drafts.read(draftKey));
  const [operationId, setOperationId] = useState(() => draft?.operationId || crypto.randomUUID());
  const [input, setInput] = useState<TrackInput>(() => draft ? { ...server, ...draft.input } : server);
  const [restored, setRestored] = useState(Boolean(draft));
  const [fresh, setFresh] = useState<NewCover | null>(draft?.cover || null);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Partial<Record<'audio' | 'title' | 'speakers', string>>>({});
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [naming, setNaming] = useState(false);
  const [transcribe, setTranscribe] = useState(true);
  const savedLanguage = useLanguage(original ? id : '').data || 'auto';
  const [language, setLanguage] = useState<LanguageHint | null>(null);
  const mounted = useRef(true);
  // 讀檔案要幾秒，讀完要看「現在」填了什麼，不能蓋掉這幾秒內他自己打的
  const now = useRef({ input, fresh });
  now.current = { input, fresh };
  const categories = useCategories();
  const suggestions = useSuggestions();
  const uploading = upload.use(state => state.form === id ? state.status : 'idle');
  const duration = upload.use(state => state.duration);
  const set = (change: Partial<TrackInput>) => setInput(current => ({ ...current, ...change }));

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { void restore(id); }, [id]);
  useEffect(() => {
    const timer = setTimeout(() => drafts.write(draftKey, same(input, server) && !fresh ? null : { operationId, input, cover: fresh }), 400);
    return () => clearTimeout(timer);
  }, [input, fresh, operationId, draftKey, server]);
  // 檔名要用到標題和講師，所以等兩個都填好、手也離開欄位才開始傳
  const nameFor = { title: input.title, speakers: input.speakers, speakerRank: input.speakerRank };
  const resume = () => void start(nameFor).catch(() => undefined); // 失敗原因會顯示在錄音檔那張卡片
  useEffect(() => { if (uploading === 'ready' && input.title.trim() && input.speakers.length && !naming) resume(); });

  /** 加入認得的講師時，順便帶入他最近一場的獎銜和封面。 */
  const setSpeakers = (values: string[]) => {
    const { input, fresh } = now.current;
    const speakers = speakerNames(values).slice(0, MAX_SPEAKERS);
    const known = suggestions.latest.get(speakers[0]);
    setErrors(all => ({ ...all, speakers: undefined }));
    set({
      speakers,
      ...(known && input.speakerRank === '無' && known.speakerRank ? { speakerRank: known.speakerRank } : {}),
      ...(known && !input.cover && !fresh && known.cover.startsWith('/media/cover/') ? { cover: known.cover } : {})
    });
  };

  const pick = async (picked: File) => {
    setErrors(all => ({ ...all, audio: undefined }));
    setFile(picked);
    choose(id, picked);
    const [duration, tags] = await Promise.all([readDuration(picked), readTags(picked).catch(() => ({}) as Awaited<ReturnType<typeof readTags>>)]);
    if (!ready(picked, duration) || original) return; // 換檔案時不動已經填好的內容
    const { input, fresh } = now.current;
    const guess = guessFromName(picked.name, suggestions.speakers);
    const speakers = speakerNames([tags.artist || guess.speaker]).slice(0, MAX_SPEAKERS);
    const title = tags.title || guess.title;
    if (!input.speakers.length && speakers.length) setSpeakers(speakers);
    set({ ...(!input.title && title ? { title } : {}), ...(!input.series && tags.album ? { series: tags.album } : {}), ...(!input.seriesOrder && tags.track ? { seriesOrder: tags.track.split('/')[0] } : {}) });
    if (tags.cover && !input.cover && !fresh) await coverFrom(tags.cover).then(setFresh, () => undefined);
  };

  const chosen = uploading !== 'idle' && uploading !== 'waiting' && uploading !== 'reading';
  const replacing = Boolean(original) && chosen;
  // 讀不到新檔案的長度就算不出最高金額，伺服器會留給逐字稿後台處理，這裡不收費
  const canTranscribe = me.role === 'owner' && duration > 0 && (original ? replacing && original.redoTranscript : chosen);
  const paysTranscript = canTranscribe && (Boolean(original) || transcribe);
  const usd = transcribeCostUsd(duration);
  const price = `需付費，最高 US$${usd.toFixed(2)}`;
  const problems = () => ({
    ...(uploading === 'reading' ? { audio: '正在讀取錄音檔，請等幾秒再按一次' } : !original && !chosen ? { audio: '請先選擇錄音檔' } : {}),
    ...(!input.title.trim() ? { title: '請填寫標題' } : {}),
    ...(!input.speakers.length ? { speakers: '請填寫講師' } : {})
  });
  const chargesVip = input.isVip && !original?.vipPaid && options.vipCost > 0;

  /** 會花電池或花錢的，先說清楚金額再做；回傳 null 是他改變主意。 */
  async function agree(): Promise<{ pay?: boolean; usd?: number } | null> {
    if (chargesVip && !await confirm({ title: '設成私密錄音？', body: `會用掉你的 ${formatBatteries(options.vipCost)} 顆電池。存好之後，在錄音頁產生分享連結。`, confirm: `用 ${formatBatteries(options.vipCost)} 顆電池` })) return null;
    if (paysTranscript) {
      const question = original ? { title: '換成新的錄音檔？', body: `原本的逐字稿對不上新的錄音，要重新產生。\n${price}（Cloudflare AI 語音辨識）。`, confirm: '同意付費，換檔並儲存' }
        : { title: '上架並產生逐字稿？', body: `${price}（Cloudflare AI 語音辨識）。`, confirm: '同意付費，上架' };
      return await confirm(question) ? { pay: true, usd } : null;
    }
    if (replacing && original!.redoTranscript) return await confirm({ title: '換成新的錄音檔？', body: me.role === 'owner' ? '原本的逐字稿會先拿掉，要到後台的「逐字稿」重新產生。' : '原本的逐字稿會先拿掉，要等管理員重新產生。', confirm: '換檔並儲存' }) ? {} : null;
    return {};
  }

  async function save() {
    const found = problems();
    setErrors(found);
    if (Object.keys(found).length) {
      toast.error(Object.values(found)[0]);
      return document.getElementById(found.audio ? 'form-audio' : 'form-basic')?.scrollIntoView({ behavior: 'smooth' });
    }
    const payment = await agree();
    if (!payment) return;
    setSaving(true);
    try {
      let audio: NewAudio | undefined;
      if (!original || replacing) audio = await start(nameFor);
      const cover = fresh ? await saveNewCover(fresh, input.speakers.join('')) : input.cover;
      if (fresh && mounted.current) { set({ cover }); setFresh(null); } // 後面如果失敗要重存，不必再傳一次圖
      const body = { ...payment, audio, input: { ...input, cover, videos: tidyLinks(input.videos), slides: tidyLinks(input.slides), files: tidyLinks(input.files), socials: tidyLinks(input.socials) } };
      const result = original ? await api.put<{ id: string }>(url`/api/studio/tracks/${id}`, body) : await api.post<{ id: string }>('/api/studio/tracks', { ...body, operationId });
      if (language && language !== savedLanguage) await api.put(url`/api/transcripts/${result.id}/language`, { language }).catch(toast.error);
      drafts.write(draftKey, null);
      if (audio) forget();
      void refreshStudio();
      if (chargesVip) void refreshSession();
      toast.ok(original ? '存好了' : '新錄音上架了');
      if (mounted.current) navigate(to.track(result.id), { replace: true });
    } catch (error) {
      if ((error as Error).name === 'AbortError') return;
      // 傳好的檔案在伺服器上已經清掉：請他重選，其他填好的內容都還在
      if (error instanceof RequestError && error.code === 'UPLOAD_GONE') forget();
      toast.error(error);
    } finally { if (mounted.current) setSaving(false); }
  }
  const startOver = () => { setInput(server); setFresh(null); setOperationId(crypto.randomUUID()); setRestored(false); };

  const { rank, gar } = splitSpeakerRank(input.speakerRank);
  const garPossible = GAR_RANKS.includes(rank);
  const publicRank = isPublicRank(input.requiredRank);
  const category = (name: string) => {
    if (input.categories.includes(name)) return set({ categories: input.categories.filter(item => item !== name) });
    if (input.categories.length >= MAX_CATEGORIES) return toast.error(`分類最多選 ${MAX_CATEGORIES} 個`);
    set({ categories: [...input.categories, name] });
  };
  const amount = (label: string, value: number, max: number, change: (value: number) => void) => (
    <Field label={label}>{props => <span className="flex items-center gap-3"><Input {...props} type="number" inputMode="numeric" min={0} max={max} step={1} value={value || ''} placeholder="0" onChange={event => change(Math.max(0, Math.min(max, Math.trunc(Number(event.target.value) || 0))))} /><span className="text-muted">顆</span></span>}</Field>
  );

  return (
    <div className="grid grid-cols-1 gap-4">
      {restored && <div className="card flex flex-wrap items-center gap-3 bg-tint p-4"><p className="min-w-0 flex-1 font-medium">已經幫你接回上次沒存完的內容。</p><Button size="sm" variant="outline" icon={Undo2} className="min-h-11!" onClick={startOver}>{original ? '放棄這些修改' : '重新填寫'}</Button></div>}
      <div id="form-audio" className="scroll-mt-20"><AudioCard form={id} current={original ? original.duration : null} file={file} onFile={picked => void pick(picked)} onResume={resume} error={errors.audio} /></div>
      {!original && canTranscribe && <div className="card px-5 py-3"><Switch label="產生逐字稿" note={price} checked={transcribe} onChange={setTranscribe} /></div>}

      <div id="form-basic" className="scroll-mt-20"><Card title="基本資料"><div className="grid grid-cols-1 gap-5">
        <div className="grid grid-cols-1 gap-5" onFocus={() => setNaming(true)} onBlur={() => setNaming(false)}>
          <Field label="標題" required error={errors.title}>{props => <Input {...props} value={input.title} maxLength={200} onChange={event => { set({ title: event.target.value }); setErrors(all => ({ ...all, title: undefined })); }} />}</Field>
          <Field label="講師" required error={errors.speakers} hint={input.speakers.length > 1 ? '第一位是主講人' : ''}>
            {({ id: field, 'aria-invalid': invalid }) => <NameInput id={field} invalid={invalid} lead values={input.speakers} max={MAX_SPEAKERS} onChange={setSpeakers} suggestions={suggestions.speakers} placeholder={input.speakers.length ? '再加一位講師' : '輸入姓名'} />}
          </Field>
        </div>
        <div className="grid grid-cols-1 items-end gap-x-5 gap-y-2 sm:grid-cols-2">
          <Field label="講師獎銜">{props => <Select {...props} value={rank} onChange={event => set({ speakerRank: gar && GAR_RANKS.includes(event.target.value) ? `GAR${event.target.value}` : event.target.value })}>{SPEAKER_RANKS.map(name => <option key={name}>{name}</option>)}</Select>}</Field>
          {garPossible && <Switch label="GAR 全球獎銜" checked={gar} onChange={on => set({ speakerRank: on ? `GAR${rank}` : rank })} />}
        </div>
        <div className="grid gap-1.5"><span className="font-semibold">封面</span><CoverPicker cover={input.cover} fresh={fresh} speakers={input.speakers} onFresh={setFresh}
          onPick={item => { setFresh(null); if (!item) return set({ cover: '' }); set({ cover: item.cover }); if (!input.speakers.length && suggestions.latest.has(item.name)) setSpeakers([item.name]); }} /></div>
        <div className="grid gap-2" role="group" aria-label="分類"><span className="font-semibold">分類<Tip about="分類">最多選 {MAX_CATEGORIES} 個。</Tip></span>
          <div className="flex flex-wrap gap-2">{categories.data?.map(({ name }) => <Chip key={name} active={input.categories.includes(name)} className="min-h-11" onClick={() => category(name)}>{name}</Chip>)}</div></div>
      </div></Card></div>

      <Card title="誰可以聽"><div className="grid grid-cols-1 gap-5">
        <p className="rounded-2xl bg-tint px-4 py-3 font-semibold text-brand-ink" role="status">{audienceText(input, options.audience)}</p>
        <Field label="瀏覽權限">{props => <Select {...props} value={input.requiredRank} onChange={event => set({ requiredRank: event.target.value, guestVisible: isPublicRank(event.target.value) && !input.isHidden })}>
          {[...new Set([...REQUIRED_RANKS, input.requiredRank])].map(name => <option key={name} value={name}>{rankLabel(name)}</option>)}</Select>}</Field>
        <div className="grid grid-cols-2 gap-4">
          {amount('解鎖要用', input.unlockCost, MAX_UNLOCK, unlockCost => set({ unlockCost }))}
          {amount('寫心得送', input.commentReward, MAX_COMMENT_REWARD, commentReward => set({ commentReward }))}
        </div>
        <div className="grid divide-y divide-line *:py-2.5">
          <Switch label="顯示在訪客的首頁" hint={publicRank ? '關掉的，訪客首頁的清單不會列出來；上方的推薦和召喚繁星還是可能出現' : '看得到標題，要登入而且獎銜足夠才能聽'} checked={input.guestVisible} disabled={input.isHidden} onChange={guestVisible => set({ guestVisible })} />
          <Switch label="隱藏" hint="只有聽得到的會員看得到這場錄音" checked={input.isHidden} onChange={isHidden => set({ isHidden, guestVisible: isHidden ? false : publicRank, hiddenShare: false })} />
          {input.isHidden && <Switch label="隱藏但可以分享" hint="拿到分享連結的人打得開" checked={input.hiddenShare} onChange={hiddenShare => set({ hiddenShare })} />}
          <Switch label="私密錄音" checked={input.isVip} disabled={!input.isVip && !original?.input.isVip && options.vipLeft === 0} onChange={isVip => set({ isVip })}
            hint="只有拿到連結和密碼的人能聽。" note={!input.isVip && options.vipLeft === 0 ? `已經達到 ${MAX_VIP_TRACKS} 場的上限` : chargesVip ? `第一次設定要用 ${formatBatteries(options.vipCost)} 顆電池` : undefined} />
        </div>
      </div></Card>

      <details className="card group p-4 sm:p-5" open={Boolean(original)}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 text-lg font-bold [&::-webkit-details-marker]:hidden"><span className="flex-1">更多資料</span><ChevronDown className="size-6 text-muted transition group-open:rotate-180" aria-hidden /></summary>
        <div className="mt-3 grid grid-cols-1 gap-5">
          <Field label="錄音的語言" hint="選對語言，逐字稿會比較準">{props => <Select {...props} value={language || savedLanguage} onChange={event => setLanguage(event.target.value as LanguageHint)}>{LANGUAGES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</Select>}</Field>
          <Field label="關鍵字">{({ id: field }) => <NameInput id={field} values={input.keywords} max={Math.max(MAX_KEYWORDS, server.keywords.length)} onChange={keywords => set({ keywords })} suggestions={suggestions.keywords} placeholder="輸入後按 Enter" />}</Field>
          <div className="grid grid-cols-[1fr_6.5rem] gap-4">
            <Field label="系列">{props => <><Input {...props} list="series-names" value={input.series} maxLength={80} placeholder="例：安麗表揚大會" onChange={event => set({ series: event.target.value })} /><datalist id="series-names">{suggestions.series.map(name => <option key={name} value={name} />)}</datalist></>}</Field>
            <Field label="集數">{props => <Input {...props} value={input.seriesOrder} maxLength={20} inputMode="numeric" onChange={event => set({ seriesOrder: event.target.value })} />}</Field>
          </div>
          <div className="grid gap-1.5"><span className="font-semibold">演講日期</span><DateInput value={input.speechDate} onChange={speechDate => set({ speechDate })} /></div>
          <Field label="說明">{props => <Textarea {...props} rows={5} value={input.description} maxLength={20_000} onChange={event => set({ description: event.target.value })} />}</Field>
          <LinkInput label="影片" values={input.videos} blank={{ name: '', url: '' }} onChange={videos => set({ videos })} />
          <LinkInput label="簡報" values={input.slides} blank={{ name: '', url: '' }} onChange={slides => set({ slides })} />
          <LinkInput label="檔案" values={input.files} blank={{ name: '', url: '' }} onChange={files => set({ files })} />
          <LinkInput label="講師的社群" values={input.socials} blank={{ platform: 'FB', name: 'FB', url: '' }} onChange={socials => set({ socials })} choose={(item, change) => (
            <span className={cx('grid gap-2', item.platform === '自訂文字' && 'grid-cols-2 sm:grid-cols-1')}>
              <Select aria-label="平台" value={item.platform} onChange={event => change({ ...item, platform: event.target.value, name: event.target.value === '自訂文字' ? '' : event.target.value })}>{SOCIAL_PLATFORMS.map(name => <option key={name}>{name}</option>)}</Select>
              {item.platform === '自訂文字' && <Input aria-label="顯示文字" placeholder="顯示文字" value={item.name} maxLength={80} onChange={event => change({ ...item, name: event.target.value })} />}
            </span>)} />
        </div>
      </details>

      {original && <div className="flex justify-center"><Button variant="ghost" icon={Trash2} className="text-bad!" onClick={() => setDeleting(true)}>刪除這場錄音</Button></div>}
      <StickyBar>
        <FormUpload form={id} saving={saving}>{input.title || (original ? '編輯錄音' : '新增錄音')}</FormUpload>
        <Button icon={Save} busy={saving} onClick={() => void save()}>{original ? '儲存' : '上架'}{paysTranscript && !saving && '（需付費）'}</Button>
      </StickyBar>
      {deleting && <DeleteTrack track={{ id, title: input.title }} onClose={() => setDeleting(false)} onDeleted={() => { drafts.write(draftKey, null); navigate(to.studio, { replace: true }); }} />}
    </div>
  );
}

function Loader({ id }: { id: string }) {
  const editing = id !== 'new';
  const track = useEditable(editing ? id : '');
  const options = useStudioOptions();
  const error = track.error || options.error;
  if (error) return <ErrorNote error={error} onRetry={() => { void track.refetch(); void options.refetch(); }} />;
  if (!options.data || editing && !track.data) return <Spinner />;
  return <Form key={id} id={id} original={track.data || null} options={options.data} />;
}

export default function TrackForm() {
  const { id = 'new' } = useParams<{ id: string }>();
  return <Page title={id === 'new' ? '新增錄音' : '編輯錄音'}><UploadersOnly><Loader id={id} /></UploadersOnly></Page>;
}
