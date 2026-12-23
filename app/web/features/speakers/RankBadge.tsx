import { useState } from 'react';
import { part } from '../../skins/runtime';
import { cx } from '../../ui';
import { plainRank } from './speakers';
import './badge.css';

const FILES: Record<string, string> = {
  銅章: '01銅章', 銀章: '02銀章', 金章: '03金章', 白金: '04白金', 紅寶石: '05紅寶石', 創辦人白金: '06創辦人白金', 創辦人紅寶石: '07創辦人紅寶石', 明珠: '08明珠',
  藍寶石: '09藍寶石', 創辦人藍寶石: '10創辦人藍寶石', 翡翠: '11翡翠', 創辦人翡翠: '12創辦人翡翠', 鑽石: '13鑽石', 創辦人鑽石: '14創辦人鑽石', 執行專才鑽石: '15 EDC',
  創辦人執行專才鑽石: '16創辦人EDC', 雙鑽石: '17雙鑽石', 創辦人雙鑽石: '18創辦人雙鑽石', 參鑽石: '19參鑽石', 創辦人參鑽石: '20創辦人參鑽石', 皇冠: '21皇冠', 創辦人皇冠: '22創辦人皇冠',
  皇冠大使: '23皇冠大使', 創辦人皇冠大使: '24創辦人皇冠大使'
};

/** 全部 24 個獎銜，由低到高。 */
export const BADGES = Object.keys(FILES);
/** 獎章圖的網址；沒有對應獎章是 undefined。 */
export const badgeUrl = (rank: string) => { const file = FILES[plainRank(rank)]; return file && `/media/badge/${encodeURIComponent(`${file}.png`)}`; };

/** 講師的獎章。沒有對應獎章的獎銜不顯示。48px 以上會發光，小圖保持安靜。 */
export const RankBadge = part('RankBadge', function FlatRankBadge({ rank, size = 48, className }) {
  const [broken, setBroken] = useState(false);
  const src = badgeUrl(rank);
  if (!src || broken) return null;
  return (
    <span className={cx('rank-badge', size >= 48 && 'rank-badge-glow', className)} style={{ width: size, height: size, '--badge': `url("${src}")` } as React.CSSProperties}>
      <img src={src} alt={`${plainRank(rank)}獎章`} width={size} height={size} loading="lazy" decoding="async" onError={() => setBroken(true)} />
    </span>
  );
});
