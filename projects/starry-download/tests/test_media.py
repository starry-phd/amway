import subprocess
import zipfile

import pytest
from yt_dlp.utils import DownloadError

from server import media
from server.jobs import Job, JobCancelled, JobError, JobStore

VIDEO = {'title': '海边', 'formats': [{'url': 'https://v', 'vcodec': 'h264', 'height': 1080}, {'url': 'https://a', 'vcodec': 'none'}]}


@pytest.fixture
def fetcher():
    return media.Fetcher(JobStore(workers=1, max_active=4, ttl=60, idle_timeout=60), 1024 * 1024)


@pytest.fixture
def job():
    return Job(('test',))


def fake_ytdl(monkeypatch, result, calls=None):
    class Fake:
        def __init__(self, options):
            self.options = options

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def extract_info(self, url, download=False):
            if calls is not None:
                calls.append((url, download, self.options))
            value = result(self.options, download) if callable(result) else result
            if isinstance(value, Exception):
                raise value
            return value

        def process_ie_result(self, info, download=True):
            return self.extract_info(info['webpage_url'], download)
    monkeypatch.setattr(media, 'YoutubeDL', Fake)


def test_probe_reports_height_titles_and_subtitles(monkeypatch):
    fake_ytdl(monkeypatch, {**VIDEO, 'duration': 61, 'subtitles': {'zh-TW': [{'name': '中文（台灣）'}]},
                            'automatic_captions': {'en': [{'name': 'English'}], 'zh-TW': []}})
    info = media.probe('https://www.youtube.com/watch?v=abc&list=PL1234567890')
    assert (info['title'], info['height'], info['media'], info['has_playlist']) == ('海邊', 1080, 'video', True)
    assert [(track['code'], track['automatic']) for track in info['subtitles']] == [('zh-TW', False), ('en', True)]


def test_original_only_platforms_do_not_offer_heights(monkeypatch):
    fake_ytdl(monkeypatch, VIDEO)
    assert media.probe('https://odysee.com/@demo:1/video:2')['height'] is None


def test_instagram_image_posts_are_detected_but_videos_are_not_replaced(monkeypatch):
    photo = {'thumbnails': [{'url': 'https://i/small', 'width': 10, 'height': 10}, {'url': 'https://i/big', 'width': 99, 'height': 99}]}
    fake_ytdl(monkeypatch, {'title': '', 'entries': [photo, photo]})
    info = media.probe('https://www.instagram.com/p/abc/')
    assert (info['media'], info['image_count'], info['thumbnail']) == ('image', 2, 'https://i/big')
    fake_ytdl(monkeypatch, {'title': 'x', 'entries': [photo, VIDEO]})
    assert media.probe('https://www.instagram.com/p/abc/')['media'] == 'video'


def test_facebook_photo_posts_use_the_gallery(monkeypatch):
    monkeypatch.setattr(media.facebook_gallery, 'probe', lambda url: {
        'title': 'Facebook 相簿', 'thumbnail': 'https://i/1', 'image_count': 3, 'image_count_truncated': False})
    info = media.probe('https://www.facebook.com/media/set/?set=a.123456&type=3')
    assert (info['media'], info['image_count']) == ('image', 3)


def test_unreadable_and_unsupported_links_explain_themselves(monkeypatch):
    fake_ytdl(monkeypatch, DownloadError('private raw details'))
    with pytest.raises(JobError) as error:
        media.probe('https://vimeo.com/1')
    assert 'raw details' not in str(error.value)
    with pytest.raises(JobError, match='支援平台'):
        media.probe('https://example.com/video')


def test_quality_and_kind_choose_the_right_format():
    options = media._format_options
    assert '[height<=720]' in options('video', 'YouTube', '720', '')['format']
    assert options('video', 'WeChat', 'best', '')['format'] == 'best'
    assert options('audio', 'YouTube', 'best', '')['postprocessors'][0]['preferredcodec'] == 'mp3'
    assert options('subtitle', 'YouTube', 'best', 'zh-TW')['subtitleslangs'] == ['zh-TW']


def test_facebook_video_is_reextracted_once(monkeypatch, fetcher, job):
    monkeypatch.setattr(media.time, 'sleep', lambda _: None)
    attempts = []

    def result(_options, _download):
        attempts.append(1)
        if len(attempts) == 1:
            return DownloadError('RemoteDisconnected')
        (job.dir / 'source_1.mp4').write_bytes(b'video')
        return {'title': '影片'}
    fake_ytdl(monkeypatch, result)
    path, name = fetcher.fetch(job, 'https://www.facebook.com/reel/1', 'video')
    assert len(attempts) == 2 and path.read_bytes() == b'video' and name.endswith('.mp4')


def test_other_platforms_are_not_retried(monkeypatch, fetcher, job):
    calls = []
    fake_ytdl(monkeypatch, DownloadError('nope'), calls)
    with pytest.raises(JobError):
        fetcher.fetch(job, 'https://vimeo.com/1', 'video')
    assert len(calls) == 1


def test_oversized_downloads_stop_early(monkeypatch, fetcher, job):
    def result(options, _download):
        try:
            options['progress_hooks'][0]({'status': 'downloading', 'filename': 'a', 'total_bytes': 5 * 1024 * 1024})
        except DownloadError as error:
            return error
        return {}
    fake_ytdl(monkeypatch, result)
    with pytest.raises(JobError, match='512 MB'):
        fetcher.fetch(job, 'https://www.facebook.com/reel/1', 'video')


def test_progress_covers_video_and_audio_streams(monkeypatch, fetcher, job):
    seen = []

    def result(options, _download):
        hook = options['progress_hooks'][0]
        base = {'status': 'downloading', 'total_bytes': 100, 'info_dict': {'requested_formats': [1, 2]}}
        for name, done in (('v', 50), ('v', 100), ('a', 50), ('a', 100)):
            hook({**base, 'filename': name, 'downloaded_bytes': done})
            seen.append(job.progress)
        (job.dir / 'source_1.mp4').write_bytes(b'video')
        return {'title': 'x'}
    fake_ytdl(monkeypatch, result)
    fetcher.fetch(job, 'https://vimeo.com/1', 'video')
    assert seen == [24, 48, 72, 96]


def test_cancel_stops_the_download(monkeypatch, fetcher, job):
    def result(options, _download):
        job.cancel.set()
        options['progress_hooks'][0]({'status': 'downloading'})
    fake_ytdl(monkeypatch, result)
    with pytest.raises(JobCancelled):
        fetcher.fetch(job, 'https://vimeo.com/1', 'video')


def test_photo_sets_become_one_ordered_zip(monkeypatch, fetcher, job):
    def result(_options, _download):
        for index in range(3):
            (job.dir / f'source_{index}.jpg').write_bytes(b'photo')
        return {'title': '相簿'}
    fake_ytdl(monkeypatch, result)
    path, name = fetcher.fetch(job, 'https://www.instagram.com/p/abc/', 'image')
    assert name.endswith('.zip')
    assert zipfile.ZipFile(path).namelist() == ['1-source_0.jpg', '2-source_1.jpg', '3-source_2.jpg']


def test_wechat_download_reuses_the_probe_and_decrypts(monkeypatch, fetcher, job):
    url = 'https://weixin.qq.com/sph/AAes3OFGNS'
    resolved, decrypted = [], []

    def resolve(value):
        resolved.append(value)
        return {'title': '视频\n第二行', 'webpage_url': url, 'url': 'https://finder.video.qq.com/a', '_wechat_decode_key': '42'}
    monkeypatch.setattr(media.wechat, 'resolve', resolve)
    monkeypatch.setattr(media.wechat, 'decrypt_file', lambda path, key, size: decrypted.append((path.name, key)))
    media._wechat_cache.clear()

    def result(_options, download):
        if download:
            (job.dir / 'source_1.mp4').write_bytes(b'video')
        return {}
    fake_ytdl(monkeypatch, result)
    assert media.probe(url)['title'] == '影片 第二行'
    _, name = fetcher.fetch(job, url, 'video')
    assert len(resolved) == 1
    assert media.probe(url)['caption'] == '影片\n第二行'
    assert len(resolved) == 2 and decrypted == [('source_1.mp4', '42')] and '_微信_影片 第二行_' in name


@pytest.mark.skipif(subprocess.run(['which', 'ffmpeg'], capture_output=True).returncode != 0, reason='需要 ffmpeg')
def test_trim_produces_the_requested_length(fetcher, job, tmp_path):
    source, output = tmp_path / 'in.mp4', tmp_path / 'out.mp4'
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=d=4:s=160x120', '-f', 'lavfi', '-i', 'sine=d=4',
                    '-shortest', str(source)], check=True)
    fetcher._ffmpeg_trim(job, source, output, 1, 2, base=5)
    length = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(output)],
                            capture_output=True, text=True, check=True).stdout
    assert 1.8 <= float(length) <= 2.3
    assert job.progress > 5
