import subprocess
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import pytest

from server import wechat, wechat_quality

A = 'https://finder.video.qq.com/251/20302/stodownload?encfilekey=KEY&token=TOKEN&X-snsvideoflag=xWT111&web=1'


def test_candidates_cover_every_version_once():
    found = dict(wechat._feed_candidates({'h264VideoInfo': {'videoUrl': A}, 'videoUrl': A, 'h265VideoInfo': {'videoUrl': 'https://evil.example/a'}}))
    assert found['H.264'] == A and found['H.264（去轉檔參數）'].endswith('?encfilekey=KEY&token=TOKEN')
    assert sum('X-snsvideoflag=xWT112' in url for url in found.values()) == 1
    assert len(set(found.values())) == len(found) and all('finder.video.qq.com' in url for url in found.values())
    assert wechat._feed_candidates({}) == []


def test_the_sharpest_playable_version_wins(monkeypatch):
    files = {'sd': (10, True, 1024, 576, 'h264', 500), 'hd': (20, True, 1920, 1080, 'h264', 900), 'hevc': (30, True, 1920, 1080, 'hevc', 800),
             'locked': (99, False, 3840, 2160, 'h264', 9000), 'same': (10, True, 1024, 576, 'h264', 500), 'broken': (40, True)}
    probed = []

    def probe(url):
        probed.append(url)
        if url == 'broken':
            raise subprocess.CalledProcessError(1, 'ffprobe')
        _, _, width, height, codec, rate = files[url]
        return {'width': width, 'height': height, 'codec': codec, 'bitrate': rate * 1000, 'duration': 3.0}
    monkeypatch.setattr(wechat_quality, '_peek', lambda url: files[url][:2])
    monkeypatch.setattr(wechat_quality, '_probe', probe)
    found = wechat_quality.measure([(name, name) for name in files])
    assert [item['name'] for item in found] == ['hevc', 'hd', 'sd']
    assert sorted(probed) == ['broken', 'hd', 'hevc', 'sd']
    assert wechat_quality.label(found[1]).startswith('1920×1080・H.264・900 kbps')


def test_real_file_over_http(tmp_path):
    command = ['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=10:duration=1', '-pix_fmt', 'yuv420p', str(tmp_path / 'a.mp4')]
    try:
        subprocess.run(command, check=True)
    except FileNotFoundError:
        pytest.skip('ffmpeg is not installed')
    (tmp_path / 'locked.mp4').write_bytes(b'\x00' * 5000)

    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *_):
            pass
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(tmp_path)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{server.server_port}/'
    found = wechat_quality.measure([('a', base + 'a.mp4'), ('locked', base + 'locked.mp4'), ('missing', base + 'none.mp4')])
    server.shutdown()
    assert [(item['name'], item['width'], item['height'], round(item['duration'])) for item in found] == [('a', 1280, 720, 1)]
