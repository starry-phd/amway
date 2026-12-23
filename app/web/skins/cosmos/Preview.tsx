import './preview.css';

/** 3D 款的小預覽：銀河、星環、能量球，都在動。 */
export default function Preview() {
  return (
    <span className="cp">
      <span className="cp-planet" />
      <span className="cp-ring">{[0, 1, 2, 3, 4, 5].map(i => <i key={i} style={{ '--i': i } as React.CSSProperties} />)}</span>
      <span className="cp-rows"><i /><i /></span>
      <span className="cp-dock"><i /><i /><b /><i /><i /></span>
    </span>
  );
}
