"""雲端硬碟裡的影片：授權只放在標頭，下載、轉聲音與封面都讀同一個檔案。"""
import logging
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote

import pytest

from server import drive_copy, media
from server.jobs import JobError, JobStore
from server.platforms import platform_for

LINK = f"https://www.googleapis.com/drive/v3/files/File_1-a?alt=media#token=SECRET.1&title={quote('早餐這樣吃')}&cover=Cover1"


def test_only_file_links_with_a_token_are_accepted():
    item = drive_copy.parse(LINK)
    assert item == {'url': 'https://www.googleapis.com/drive/v3/files/File_1-a?alt=media', 'headers': {'Authorization': 'Bearer SECRET.1'}, 'title': '早餐這樣吃',
                    'cover': 'https://www.googleapis.com/drive/v3/files/Cover1?alt=media'}
    assert platform_for(LINK) == 'WeChat'
    base = 'https://www.googleapis.com/drive/v3/files/'
    for bad in (f'{base}F?alt=media', f'{base}F#token=T', f'{base}../about?alt=media#token=T', f'{base}F?alt=media&x=1#token=T', f'{base}F?alt=media#token=a%0d%0ab',
                'https://www.googleapis.com.evil.example/drive/v3/files/F?alt=media#token=T', 'http://www.googleapis.com/drive/v3/files/F?alt=media#token=T', None):
        assert drive_copy.parse(bad) is None
    assert drive_copy.parse(f'{base}F?alt=media#token=T&cover=../x')['cover'] is None


@pytest.fixture
def drive(monkeypatch, tmp_path):
    video, cover = tmp_path / 'v.mp4', tmp_path / 'c.jpg'
    subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=5:duration=1', '-f', 'lavfi', '-i', 'sine=duration=1', '-pix_fmt', 'yuv420p', '-shortest', str(video)], check=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360', '-frames:v', '1', str(cover)], check=True)
    files, seen = {'File_1-a': video.read_bytes(), 'Cover1': cover.read_bytes()}, []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            seen.append(self.headers.get('Authorization'))
            data = files.get(self.path.split('?')[0].rsplit('/', 1)[1]) if seen[-1] == 'Bearer SECRET.1' else None
            if data is None:
                return self.send_error(404)
            start, end = 0, len(data) - 1
            if 'Range' in self.headers:
                first, last = self.headers['Range'].removeprefix('bytes=').split('-')
                start, end = int(first), min(int(last or end), end)
                self.send_response(206)
                self.send_header('Content-Range', f'bytes {start}-{end}/{len(data)}')
            else:
                self.send_response(200)
            self.send_header('Content-Length', str(end - start + 1))
            self.end_headers()
            self.wfile.write(data[start:end + 1])

        def log_message(self, *_):
            pass

    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{server.server_port}/files/'
    monkeypatch.setattr(drive_copy, 'FILES', base)
    yield files, seen, LINK.replace('https://www.googleapis.com/drive/v3/files/', base)
    server.shutdown()


def run(store, key, work):
    job = store.start(key, work)
    for _ in range(300):
        if job.status in {'finished', 'error'}:
            return job
        threading.Event().wait(0.05)
    raise AssertionError(job.status)


def test_video_audio_and_cover_come_from_the_saved_file(drive, caplog):
    files, seen, link = drive
    caplog.set_level(logging.INFO)
    store = JobStore(workers=2, max_active=8, ttl=900, idle_timeout=240)
    fetcher = media.Fetcher(store, 512 * 1024 * 1024)
    job = run(store, (link, 'video', 'best', ''), lambda job: fetcher.fetch(job, link, 'video'))
    assert job.status == 'finished', job.message
    assert job.path.read_bytes() == files['File_1-a'] and '早餐這樣吃' in job.filename
    assert run(store, (link, 'audio'), lambda job: fetcher.fetch(job, link, 'audio')).path.suffix == '.mp3'
    assert run(store, (link, 'youtube-cover'), lambda job: fetcher.cover(job, link, youtube=True)).path.read_bytes() == files['Cover1']
    assert set(seen) == {'Bearer SECRET.1'}

    files.clear()
    media._resolved.clear()
    gone = run(store, (link, 'video', 'gone', ''), lambda job: fetcher.fetch(job, link, 'video'))
    assert gone.status == 'error' and '找不到' in gone.message

    def broken(_job):
        raise RuntimeError('unexpected')
    assert run(store, (link, 'broken'), broken).status == 'error'
    assert 'SECRET' not in caplog.text
    with pytest.raises(JobError):
        media.probe('https://www.googleapis.com/drive/v3/files/F?alt=media')
