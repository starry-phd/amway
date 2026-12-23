import { useState } from 'react';
import { Tabs } from '../../ui';
import { Qa } from './admin/Qa';
import { Speakers } from './admin/Speakers';
import { Stories } from './admin/Stories';

/** 後台的「AI」：問答設定、講師介紹、多人演講的故事歸屬。由 features/manage 載入。 */
export default function AiAdmin() {
  const [tab, setTab] = useState<'qa' | 'speakers' | 'stories'>('qa');
  return (
    <div className="grid grid-cols-1 gap-4">
      <Tabs value={tab} onChange={setTab} label="AI 管理" options={[{ value: 'qa', label: '問答' }, { value: 'speakers', label: '講師介紹' }, { value: 'stories', label: '多人故事' }]} />
      {tab === 'qa' ? <Qa /> : tab === 'speakers' ? <Speakers /> : <Stories />}
    </div>
  );
}
