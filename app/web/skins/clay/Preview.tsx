import { Buddy, Clay } from './art';
import './preview.css';

/** 黏土樂園的小預覽：星星夥伴戴著耳機，在山丘上搖擺。 */
export default function Preview() {
  return (
    <span className="clp">
      <Clay shape="sun" className="clp-sun" /><Clay shape="cloud" className="clp-cloud" /><Clay shape="cloud" className="clp-cloud clp-cloud-2" />
      <span className="clp-name">{[...'繁星回聲'].map(letter => <i key={letter}>{letter}</i>)}</span>
      <span className="clp-hill clp-hill-back" /><Clay shape="tree" className="clp-tree" /><Clay shape="house" className="clp-house" /><span className="clp-hill" />
      <Buddy singing className="clp-buddy" />
      <Clay shape="flower" className="clp-flower" /><Clay shape="mushroom" className="clp-mushroom" />
      <span className="clp-slab"><i /><i /><b /></span>
      <span className="clp-balls"><Clay shape="ball0" /><Clay shape="ball5" /><Clay shape="lucky" /><Clay shape="ball1" /><Clay shape="ball4" /></span>
    </span>
  );
}
