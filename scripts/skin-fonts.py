"""
幾款介面共用的標題字型：圓體（粉圓 Huninn）、明體（Noto Serif TC，最粗）、古典明體（Cactus Classical Serif），都是 SIL OFL 1.1 開放授權。
和 ink-fonts.py 一樣切成小塊，瀏覽器只下載畫面上用得到的那幾塊；沒有收到的字會自動用手機內建字型。

    pip install fonttools brotli
    python3 scripts/skin-fonts.py <放原始字型的資料夾> <公開錄音清單.json>

資料夾裡要有 round.ttf、song.ttf（900 的粗細）、cactus.ttf、各自的 *-OFL.txt，和 ink-fonts.py 用的 ranges.css。改了介面文字以後要重跑。
"""
import glob, importlib.util, json, os, shutil, sys
import sys as _sys
_sys.dont_write_bytecode = True

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('ink_fonts', os.path.join(HERE, 'ink-fonts.py'))
ink = importlib.util.module_from_spec(spec); spec.loader.exec_module(ink)
from concurrent.futures import ProcessPoolExecutor

# 代碼、頁面上的名稱、第一塊放哪些字：body 是整個網站的文字，heads 是標題
FONTS = [('round', 'Echo Round', 'body', 11), ('song', 'Echo Song', 'heads', 9), ('cactus', 'Echo Cactus', 'heads', 9)]

def run(job):
    folder, *rest = job
    ink.OUT = folder
    return ink.cut(rest)

def main():
    ui, heads, counts, rest, common = ink.words()
    code = ''.join(ink.strip(ink.read(path)) for path in glob.glob(f'{ink.ROOT}/app/web/skins/**/*.ts*', recursive=True))
    heads |= ink.cjk(code)
    jobs = []
    for font, _, first, most in FONTS:
        folder = f'{ink.ROOT}/app/web/skins/kit/fonts/{font}'
        shutil.rmtree(folder, ignore_errors=True); os.makedirs(folder)
        shutil.copy(f'{ink.HERE}/{font}-OFL.txt', f'{folder}/OFL.txt')
        start = (ui | rest if first == 'body' else heads) | ink.LATIN
        more = [*sorted(counts, key=counts.get, reverse=True), *common]
        jobs.append((folder, font, f'{font}-0', start))
        left = [c for c in dict.fromkeys(more) if c not in start]
        for i in range(0, min(len(left), 220 * most), 220): jobs.append((folder, font, f'{font}-{i // 220 + 1}', left[i:i + 220]))
    with ProcessPoolExecutor() as pool: done = list(pool.map(run, jobs))
    for font, family, *_ in FONTS:
        mine = [item for item in done if item[0].startswith(font + '-')]
        with open(f'{ink.ROOT}/app/web/skins/kit/fonts/{font}/{font}.css', 'w', encoding='utf8') as css:
            css.write('/* 由 scripts/skin-fonts.py 產生，不要手改。SIL Open Font License 1.1，見 OFL.txt。 */\n' + ''.join(f"@font-face {{ font-family: \"{family}\"; src: url('./{name}.woff2') format('woff2'); font-weight: 100 900; font-display: swap; unicode-range: {ranges}; }}\n" for name, ranges, *_ in mine))
        print(font, len(mine), '塊', sum(size for *_, size in mine) // 1024, 'KB，第一塊', mine[0][3] // 1024, 'KB', mine[0][2], '字')

if __name__ == '__main__': main()
