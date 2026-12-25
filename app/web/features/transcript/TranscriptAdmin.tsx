import { useState } from 'react';
import { ErrorNote, Spinner, Tabs } from '../../ui';
import { Corrections } from './admin/Corrections';
import { useTranscriptAdmin } from './admin/data';
import { Partners } from './admin/Partners';
import { Recordings } from './admin/Recordings';
import { Rules } from './admin/Rules';

/** 後台的「逐字稿」：轉錄狀態、修正審核、一起修改的人、獎勵與清理規則。由 features/manage 載入。 */
export default function TranscriptAdmin() {
  const [tab, setTab] = useState<'recordings' | 'partners' | 'corrections' | 'rules'>('recordings');
  const { data, error, refetch } = useTranscriptAdmin();
  if (!data) return error ? <ErrorNote error={error} onRetry={refetch} /> : <Spinner />;
  return (
    <div className="grid grid-cols-1 gap-4">
      <Tabs value={tab} onChange={setTab} label="逐字稿管理" options={[{ value: 'recordings', label: '錄音' }, { value: 'corrections', label: `修正審核${data.pendingCorrections ? ` ${data.pendingCorrections}` : ''}` }, { value: 'partners', label: '一起修改的人' }, { value: 'rules', label: '獎勵與規則' }]} />
      {tab === 'recordings' ? <Recordings data={data} /> : tab === 'corrections' ? <Corrections /> : tab === 'partners' ? <Partners /> : <Rules prices={data.prices} />}
    </div>
  );
}
