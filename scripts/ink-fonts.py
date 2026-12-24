"""
水墨款用的字型：毛筆（Yuji Mai）寫標題，楷書（霞鶩文楷 LXGW WenKai TC）寫內文，都是 SIL OFL 1.1 開放授權。
整套字太大，所以切成小塊，瀏覽器只下載畫面上用得到的那幾塊（unicode-range）。

    pip install fonttools brotli
    python3 scripts/ink-fonts.py <放原始字型的資料夾> [公開錄音清單.json]

原始字型放成 body.ttf、brush.ttf；ranges.css 是 Google Fonts 給 LXGW WenKai TC 的樣式檔，用它的分塊當作常用程度。
"""
import glob, json, os, re, sys
from concurrent.futures import ProcessPoolExecutor
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'app/web/skins/ink/fonts')
HERE = sys.argv[1]
LATIN = set(map(chr, [*range(0x20, 0x7f), 0xa0, 0xb7, 0xd7, 0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2026, 0x2190, 0x2192]))

cjk = lambda text: {c for c in text if ord(c) >= 0x2e80}
strip = lambda code: re.sub(r'/\*.*?\*/|(?<!:)//[^\n]*', '', code, flags=re.S)  # 註解裡的字不會出現在畫面上
read = lambda path: open(path, encoding='utf8').read()

def words():
    code = {path: strip(read(path)) for path in glob.glob(f'{ROOT}/app/web/**/*.ts*', recursive=True) + glob.glob(f'{ROOT}/app/shared/**/*.ts', recursive=True)}
    ui = cjk(''.join(text for path, text in code.items() if not path.endswith('releases.ts')))
    heads = cjk(''.join(re.findall(r'(?:title|label)[=:]\s*["\'`{]+([^"\'`}]+)|<h[12][^>]*>([^<{]+)', text).__str__() for text in code.values())) | cjk(''.join(text for path, text in code.items() if '/skins/ink/' in path or path.endswith('ranks.ts')))
    tracks = json.loads(read(sys.argv[2]))['tracks'] if len(sys.argv) > 2 else []
    spoken = ''.join(track['title'] + ''.join(track['speakers']) + (track.get('speakerRank') or '') for track in tracks)
    counts = {c: spoken.count(c) for c in cjk(spoken)}
    rest = cjk(json.dumps(tracks, ensure_ascii=False))
    ranges = []
    for group in re.findall(r'unicode-range: ([^;]+);', read(f'{HERE}/ranges.css')):
        chars = []
        for part in group.split(','):
            first, _, last = part.strip()[2:].partition('-')
            chars += range(int(first, 16), int(last or first, 16) + 1)
        ranges.append(chars)
    known = ui | rest
    ranges.sort(key=lambda chars: -sum(chr(c) in known for c in chars) / len(chars))
    common = [chr(c) for chars in ranges[:17] for c in chars if c >= 0x3000]
    return ui, heads, counts, rest, common

def cut(job):
    font, name, chars = job
    options = subset.Options()
    options.hinting = False; options.layout_features = []; options.name_IDs = [0, 13, 14]
    face = TTFont(f'{HERE}/{font}.ttf')
    have = sorted(set(chars) & set(map(chr, face.getBestCmap())))
    cutter = subset.Subsetter(options); cutter.populate(text=''.join(have)); cutter.subset(face)
    face.flavor = 'woff2'; face.save(f'{OUT}/{name}.woff2')
    codes, runs = sorted(map(ord, have)), []
    for code in codes:
        if runs and code == runs[-1][1] + 1: runs[-1][1] = code
        else: runs.append([code, code])
    return name, ', '.join(f'U+{a:x}' if a == b else f'U+{a:x}-{b:x}' for a, b in runs), len(have), os.path.getsize(f'{OUT}/{name}.woff2')

def main():
    ui, heads, counts, rest, common = words()
    os.makedirs(OUT, exist_ok=True)
    for old in glob.glob(f'{OUT}/*.woff2'): os.remove(old)
    jobs = []
    def slices(font, first, more, size, most):
        used = set(first); jobs.append((font, f'{font}-0', first))
        left = [c for c in dict.fromkeys(more) if c not in used]
        for i in range(0, min(len(left), size * most), size): jobs.append((font, f'{font}-{i // size + 1}', left[i:i + size]))
    slices('body', ui | rest | LATIN, common, 220, 11)
    slices('brush', heads | LATIN, [*sorted(counts, key=counts.get, reverse=True), *common], 200, 9)
    with ProcessPoolExecutor() as pool: done = list(pool.map(cut, jobs))
    face = lambda name, ranges: f"@font-face {{ font-family: \"Ink {'Brush' if name.startswith('brush') else 'Kai'}\"; src: url('./{name}.woff2') format('woff2'); font-weight: 100 900; font-display: swap; unicode-range: {ranges}; }}"
    with open(f'{OUT}/fonts.css', 'w', encoding='utf8') as css:
        css.write('/* 由 scripts/ink-fonts.py 產生，不要手改。Yuji Mai、LXGW WenKai TC，SIL Open Font License 1.1，見 OFL.txt。 */\n' + '\n'.join(face(name, ranges) for name, ranges, *_ in done) + '\n')
    for name, _, count, size in done: print(f'{name}  {count} 字  {size // 1024} KB')
    print('合計', sum(size for *_, size in done) // 1024, 'KB')

if __name__ == '__main__': main()
