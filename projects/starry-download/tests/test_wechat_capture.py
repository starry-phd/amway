"""res-downloader「複製資料」：以真的加密影片檔與本機伺服器走完整個流程。"""
import base64
import re
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlparse

import pytest

from server import media, wechat, wechat_capture, wechat_quality
from server.jobs import JobError, JobStore
from server.platforms import platform_for

KEY = '2136343393'
MEDIA = 'https://finder.video.qq.com/251/20302/stodownload?encfilekey=K&token=T&X-snsvideoflag=xWT112'
LINK = f"{MEDIA}#key={KEY}&title={quote('《高畫質》#健康')}&formats=xWT111,xWT112&cover={quote('http://wxapp.tc.qq.com/251/c?encfilekey=C&token=A&idx=1', safe='')}"


def test_link_is_parsed_and_only_wechat_hosts_are_accepted():
    item = wechat_capture.parse(LINK)
    assert (item['url'], item['key'], item['title'], item['formats']) == (MEDIA, KEY, '《高畫質》#健康', ['xWT111', 'xWT112'])
    assert item['cover'] == 'https://wxapp.tc.qq.com/251/c?encfilekey=C&token=A'
    # 舊影片附好幾個封面網址：全部留著，下載時取實際最大的。
    several = wechat_capture.parse(f"{MEDIA}#key={KEY}&cover={quote('https://wxapp.tc.qq.com/251/c?encfilekey=C', safe='')}&cover={quote('https://wxapp.tc.qq.com/251/d?encfilekey=D', safe='')}&cover=https://evil.example/c")
    assert several['covers'] == ['https://wxapp.tc.qq.com/251/c?encfilekey=C', 'https://wxapp.tc.qq.com/251/d?encfilekey=D'] and several['cover'] == several['covers'][0]
    assert platform_for(LINK) == platform_for(MEDIA) == 'WeChat'
    for bad in ('https://evil.example/a?token=1#key=1', 'https://finder.video.qq.com.evil.example/a?t=1', 'http://finder.video.qq.com/a?t=1',
                'https://user@finder.video.qq.com/a?t=1', 'https://finder.video.qq.com/a', None):
        assert wechat_capture.parse(bad) is None
    assert wechat_capture.parse(f'{MEDIA}#key=abc&formats=a%26b,xWT1&cover=https://evil.example/c')['formats'] == ['xWT1']
    assert wechat_capture.parse(f'{MEDIA}#key=abc&cover=https://evil.example/c')['cover'] is None


def test_title_typed_by_the_creator_comes_first(monkeypatch):
    monkeypatch.setattr(wechat_quality, 'measure', lambda candidates, unlock, missed: [{'name': 'xWT111', 'url': MEDIA, 'size': 1, 'duration': 9, 'width': 1280, 'height': 720, 'codec': 'h264'}])
    monkeypatch.setattr(wechat_quality, 'label', lambda version: '1280×720')
    named = media.probe(f"{LINK}&name={quote('早餐这样吃才对')}")
    assert (named['youtube']['title'], named['youtube']['guessed_title'], named['youtube']['caption']) == ('早餐這樣吃才對', '高畫質', '《高畫質》#健康')
    assert {'feedInfo.shortTitle': '早餐这样吃才对'}.items() <= {field['key']: field['value'] for field in named['fields']}.items()
    plain = media.probe(LINK)
    assert plain['youtube']['title'] == '高畫質' and 'guessed_title' not in plain['youtube']


def test_original_version_is_tried_first():
    names = wechat_capture._candidates(wechat_capture.parse(LINK))
    assert names[0] == ('原始', 'https://finder.video.qq.com/251/20302/stodownload?encfilekey=K&token=T')
    assert [name for name, _ in names] == ['原始', 'xWT111', 'xWT112']


def test_signed_link_uses_the_list_of_versions_wechat_allows():
    # 真實資料的格式：預設 xWT113，開放 113、112、111，另外兩個只有聲音。
    allowed = 'CAMSBnhXVDExMyI2CgoKBnhXVDExMxAACgoKBnhXVDExMhABCgoKBnhXVDExMRAACgcKA3hBMBAACgcKA3hBMhAAOgQIAhAC'
    base = 'https://wxapp.tc.qq.com/251/20302/stodownload?encfilekey=K&token=T'
    names = wechat_capture._candidates(wechat_capture.parse(f'{base}&basedata={allowed}&sign=S#key={KEY}&formats=xWT111'))
    assert [name for name, _ in names] == ['xWT111', 'xWT113', 'xWT112', '預設']
    assert all('basedata=' in url and 'sign=S' in url for _, url in names)
    for broken in (f'&basedata={allowed}', '&basedata=%%%&sign=S', '&basedata=AAAA&sign=S'):
        assert wechat_capture._candidates(wechat_capture.parse(f'{base}{broken}#key={KEY}'))[0][0] == '原始'


def test_oversized_original_falls_back(monkeypatch):
    base = {'width': 3840, 'height': 2160, 'codec': 'h264', 'bitrate': 1, 'duration': 2.0}
    found = [{**base, 'name': '原始', 'url': 'big', 'size': wechat_capture.MAX_BYTES + 1}, {**base, 'width': 1920, 'height': 1080, 'name': 'xWT111', 'url': 'hd', 'size': 9}]
    monkeypatch.setattr(wechat_quality, 'measure', lambda *_: found)
    info = wechat_capture.resolve(LINK)
    assert info['url'] == 'hd' and info['_resolution'].startswith('1920×1080')
    assert [row['label'] for row in info['_fields'] if row['key'].startswith('versions')] == ['採用的畫質', '其他畫質 1']


def encrypt(path: Path) -> bytes:
    data = path.read_bytes()
    size = min(len(data), 128 * 1024)
    stream = wechat._isaac64_keystream(int(KEY), size)
    return bytes(a ^ b for a, b in zip(data[:size], stream)) + data[size:]


@pytest.fixture
def cdn(tmp_path, monkeypatch):
    files = {}
    for name, size in (('', '1920x1080'), ('xWT111', '1280x720'), ('xWT112', '640x360')):
        path = tmp_path / f'{size}.mp4'
        try:
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', f'testsrc2=size={size}:rate=10:duration=2', '-f', 'lavfi', '-i', 'sine=duration=2',
                            '-pix_fmt', 'yuv420p', '-shortest', '-movflags', '+faststart', str(path)], check=True)
        except FileNotFoundError:
            pytest.skip('ffmpeg is not installed')
        files[name] = (path.read_bytes(), encrypt(path))

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_HEAD(self):
            self.do_GET()

        def do_GET(self):
            query = parse_qs(urlparse(self.path).query)
            if query.get('token') != ['T']:
                return self.send_error(403)
            body = files[query.get('X-snsvideoflag', [''])[0]][1]
            wanted = re.match(r'bytes=(\d+)-(\d*)', self.headers.get('Range') or '')
            start, end = (int(wanted[1]), min(int(wanted[2] or len(body)), len(body) - 1)) if wanted else (0, len(body) - 1)
            self.send_response(206 if wanted else 200)
            self.send_header('Content-Type', 'video/mp4')
            self.send_header('Content-Length', str(end - start + 1))
            if wanted:
                self.send_header('Content-Range', f'bytes {start}-{end}/{len(body)}')
            self.end_headers()
            if self.command == 'GET':
                self.wfile.write(body[start:end + 1])

    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    trusted = wechat._trusted_media_url
    local = f'http://127.0.0.1:{server.server_port}'
    monkeypatch.setattr(wechat, '_trusted_media_url', lambda url, **kwargs: url if str(url).startswith(local) else trusted(url, **kwargs))
    media._resolved.clear()
    yield f'{local}/stodownload?encfilekey=K&token=T&X-snsvideoflag=xWT112', files
    server.shutdown()
    media._resolved.clear()


def test_highest_version_is_downloaded_and_decrypted(cdn, tmp_path):
    base, files = cdn
    link = f"{base}#key={KEY}&title={quote('《高畫質》#健康')}&formats=xWT111,xWT112"
    info = media.probe(link)
    assert info['resolution'].startswith('1920×1080・H.264') and info['duration'] == 2
    assert info['youtube']['title'] == '高畫質' and info['youtube']['tags'] == ['健康']
    assert '127.0.0.1' not in str(info), '授權網址不能外流到說明或欄位'
    store = JobStore(workers=1, max_active=2, ttl=60, idle_timeout=60)
    fetcher = media.Fetcher(store, 512 * 1024 * 1024)
    job = store.start((link, 'video'), lambda job: fetcher.fetch(job, link, 'video'))
    for _ in range(200):
        if job.snapshot()['status'] in ('finished', 'error'):
            break
        threading.Event().wait(0.1)
    assert job.snapshot()['status'] == 'finished', job.snapshot()
    assert job.path.read_bytes() == files[''][0]


def test_worker_can_read_the_best_version_itself(cdn, monkeypatch):
    base, files = cdn
    plain, locked = files['']
    link = f'{base}#key={KEY}&formats=xWT111,xWT112'
    media.probe(link)
    monkeypatch.setattr(wechat_capture, 'resolve', lambda _: pytest.fail('剛解析過，不必再量一次'))
    found = media.direct(link)
    head = base64.b64decode(found['head'])
    assert (found['size'], len(head), found['headers']['Referer']) == (len(plain), min(len(plain), 256 * 1024), 'https://channels.weixin.qq.com/')
    assert head + locked[len(head):] == plain, '開頭解開後接上其餘內容，和容器下載的一模一樣'
    media._resolved.clear()
    broken = {'url': found['url'], 'http_headers': found['headers'], '_size': found['size']}
    for key in ('12345', ''):
        with pytest.raises(wechat.WeChatError):
            wechat_capture.opening({**broken, '_wechat_decode_key': key})


def test_expired_or_incomplete_data_is_explained(cdn):
    base, _ = cdn
    with pytest.raises(JobError, match='已經過期'):
        media.probe(f"{base.replace('token=T', 'token=OLD')}#key={KEY}")
    for wrong in ('', '#key=12345'):
        with pytest.raises(JobError, match='不是「复制链接」'):
            media.probe(base + wrong)


def test_synced_videos_keep_their_date_and_author(monkeypatch):
    best = {'width': 1920, 'height': 1080, 'codec': 'h264', 'bitrate': 1, 'duration': 2.0, 'name': '原始', 'url': 'hd', 'size': 9}
    monkeypatch.setattr(wechat_quality, 'measure', lambda *_: [best])
    info = media.probe(f"{LINK}&time=1786575601&author={quote('安利')}")
    assert (info['published_at'], info['channel']) == ('2026-08-13T07:00:01+08:00', '安利')
    made = info['youtube']
    # worker/sync.js 用這一行認出已經上傳過的影片，格式不能變。
    assert '原發布時間：2026-08-13 07:00:01' in made['notes'] and '安利' in made['notes'] and made['recording_date'] == '2026-08-13'
    assert wechat_capture.parse(f'{LINK}&time=abc')['time'] is None


def test_expired_cloud_addresses_do_not_mention_the_pc_tool(monkeypatch):
    monkeypatch.setattr(wechat_quality, 'measure', lambda *_: [])
    for why, words in (('HTTP 404 X-ErrNo=-1', r'過期.*HTTP 404 X-ErrNo=-1'), ('', '解不開'), ('TimeoutError', '暫時連不上')):
        monkeypatch.setattr(wechat_quality, 'refusal', lambda _url, answer=why: answer)
        with pytest.raises(wechat.WeChatError, match=words) as raised:
            wechat_capture.resolve(f'{LINK}&time=1786575601')
        assert 'res-downloader' not in str(raised.value)
        assert ('過期' in str(raised.value)) is why.startswith('HTTP'), '連不上不是過期，不可以因此再付費'


def test_a_refusal_says_why_without_the_address(cdn):
    base, _ = cdn
    assert wechat_quality.refusal(base) == ''
    why = wechat_quality.refusal(base.replace('token=T', 'token=OLD'))
    assert why.startswith('HTTP 4') and 'token' not in why


def test_slow_videos_are_measured_again(monkeypatch):
    best = {'width': 1920, 'height': 1080, 'codec': 'h264', 'bitrate': 1, 'duration': 2.0, 'name': '原始', 'url': 'hd', 'size': 9}
    answers = [[], [best]]
    monkeypatch.setattr(wechat_quality, 'measure', lambda *_: answers.pop(0))
    monkeypatch.setattr(wechat_quality, 'refusal', lambda _url: '')
    assert wechat_capture.resolve(f'{LINK}&time=1786575601')['url'] == 'hd'


@pytest.mark.parametrize('where', ['start', 'end'])
def test_original_file_is_measured_wherever_its_index_is(tmp_path, monkeypatch, where):
    """作者上傳的原始檔常把影片資訊放在最後面；以前量不到，就會改用微信壓縮過的版本。"""
    source = tmp_path / 'a.mp4'
    subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=25:duration=2', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '4M',
                    *(['-movflags', '+faststart'] if where == 'start' else []), str(source)], check=True)
    data = bytearray(source.read_bytes())
    prefix = wechat._WECHAT_ENCRYPTED_PREFIX_BYTES
    assert len(data) > prefix * 3 and (data.find(b'moov') < 200) is (where == 'start')
    data[:prefix] = bytes(a ^ b for a, b in zip(data[:prefix], wechat._isaac64_keystream(123, prefix)))
    asked = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if 'denied' in self.path:
                return self.send_error(403)
            first, last = (int(value) for value in self.headers['Range'][6:].split('-'))
            body = bytes(data[first:last + 1])
            asked.append(len(body))
            self.send_response(206)
            self.send_header('Content-Range', f'bytes {first}-{first + len(body) - 1}/{len(data)}')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_):
            pass

    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setattr(wechat_quality, 'HEAD_BYTES', prefix * 2)
    monkeypatch.setenv('no_proxy', '127.0.0.1')
    missed = {}
    try:
        base = f'http://127.0.0.1:{server.server_port}'
        found = wechat_quality.measure([('原始', f'{base}/a'), ('xWT111', f'{base}/denied')], lambda path: wechat.decrypt_file(path, '123'), missed)
    finally:
        server.shutdown()
    assert [(item['name'], item['width'], item['height'], item['size'], round(item['duration'])) for item in found] == [('原始', 1920, 1080, len(data), 2)]
    assert missed == {'xWT111': 'HTTP 403'}
    assert sum(asked) < len(data)  # 只讀頭尾，不下載整支影片


@pytest.mark.parametrize('why, accepted', [('TimeoutError', False), ('CalledProcessError', False), ('NoSize', False), ('HTTP 503', False), ('HTTP 429', False), ('HTTP 400', True)])
def test_a_lower_version_is_never_taken_silently(monkeypatch, why, accepted):
    lower = {'width': 1024, 'height': 576, 'codec': 'h264', 'bitrate': 1, 'duration': 2.0, 'name': 'xWT112', 'url': 'sd', 'size': 9}

    def measure(_candidates, _unlock, missed):
        missed['xWT111'] = why
        return [lower]
    monkeypatch.setattr(wechat_quality, 'measure', measure)
    if accepted:  # 微信明確不開放的版本，再試也沒有用
        assert wechat_capture.resolve(f'{LINK}&time=1786575601')['url'] == 'sd'
    else:
        with pytest.raises(wechat.WeChatError, match='最高畫質'):
            wechat_capture.resolve(f'{LINK}&time=1786575601')


def test_quality_and_bitrate_of_the_real_file_are_in_the_description(monkeypatch):
    monkeypatch.setattr(wechat_quality, 'measure', lambda *_: [{'name': 'xWR111', 'url': MEDIA, 'size': 31588208, 'duration': 211.7, 'width': 720, 'height': 1280, 'codec': 'h264', 'bitrate': 1193696}])
    notes = media.probe(f"{LINK}&time=1786575601&author={quote('安利')}")['youtube']['notes']
    assert notes == '【原始資料】\n來源：微信視頻號\n原作者：安利\n原發布時間：2026-08-13 07:00:01\n畫質：720×1280（H.264）\n位元率：1,194 kbps'


def test_a_shaky_connection_is_tried_twice(monkeypatch):
    calls = []

    def peek(url):
        calls.append(url)
        if len(calls) == 1:
            raise TimeoutError
        return 9, True
    monkeypatch.setattr(wechat_quality, '_peek', peek)
    monkeypatch.setattr(wechat_quality, '_probe', lambda url: {'width': 1280, 'height': 720, 'codec': 'h264', 'bitrate': 1, 'duration': 2.0})
    missed = {}
    assert [item['name'] for item in wechat_quality.measure([('xWT111', 'hd')], missed=missed)] == ['xWT111']
    assert (len(calls), missed) == (2, {})
