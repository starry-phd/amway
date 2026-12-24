/** 抽到的標題。標題裡有空格的，換行就換在空格的地方，不會把一個詞拆成兩半。 */
export const Title = ({ children }: { children: string }) => <>{children.split(/\s+/).filter(Boolean).map((words, i) => <span key={i}>{i > 0 && ' '}<span className="inline-block">{words}</span></span>)}</>;
/**
 * 抽到的講師。兩個人的名字放不下一行時，換在兩個名字中間，不會把名字拆開。
 * 名字很長、卡片又窄的介面，在 CSS 用 --room 寫一行有多寬，字會自己縮到放得下。
 */
export function Names({ children }: { children: string[] }) {
  const parts = children.map((name, i) => i < children.length - 1 ? `${name}・` : name);
  return <span style={{ fontSize: `min(1em, calc(var(--room, 99rem) / ${Math.max(...parts.map(part => part.length))}))` }}>{parts.map(part => <span key={part} className="inline-block">{part}</span>)}</span>;
}
