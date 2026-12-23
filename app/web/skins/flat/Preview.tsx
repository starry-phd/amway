import './preview.css';

/** 平面版的縮小示意：上方列、一排分類、幾張錄音卡、底部選單。 */
export default function Preview() {
  return (
    <span className="flat-preview">
      <span className="flat-top"><i /><b>繁星回聲</b></span>
      <span className="flat-chips"><i /><i /><i /></span>
      {[0, 1, 2].map(i => <span key={i} className="flat-card"><i /><span><u /><u /><u /></span></span>)}
      <span className="flat-bar"><i /><i /><i className="flat-star" /><i /><i /></span>
    </span>
  );
}
