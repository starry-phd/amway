import './preview.css';

/** 至尊簡約的小預覽：一條線慢慢繞成一圈，中間是播放，下面是很大的字。 */
export default function Preview() {
  return (
    <span className="sip">
      <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" /><circle cx="60" cy="60" r="52" pathLength="100" className="sip-line" /><path d="M48 37V83L85 60Z" /></svg>
      <b>聽演講</b><i />
    </span>
  );
}
