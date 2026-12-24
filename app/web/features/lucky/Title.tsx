/** 抽到的標題。標題裡有空格的，換行就換在空格的地方，不會把一個詞拆成兩半。 */
export const Title = ({ children }: { children: string }) => <>{children.split(/\s+/).filter(Boolean).map((words, i) => <span key={i}>{i > 0 && ' '}<span className="inline-block">{words}</span></span>)}</>;
