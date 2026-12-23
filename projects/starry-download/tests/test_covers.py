import subprocess

import pytest

from server import covers, media, wechat
from server.jobs import Job, JobError, JobStore

needs_ffmpeg = pytest.mark.skipif(subprocess.run(['which', 'ffmpeg'], capture_output=True).returncode != 0, reason='需要 ffmpeg')
WX = 'https://finder.video.qq.com/251/20304/stodownload'


def picture(path, size, source='testsrc2'):
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', f'{source}=s={size}', '-frames:v', '1', str(path)], check=True)
    return path


def test_wechat_covers_drop_the_shrinking_parameters():
    detail = {'feedInfo': {'coverUrl': f'{WX}?encfilekey=a&token=t&picformat=200&wxampicformat=503'},
              'object': {'objectDesc': {'media': [{'mediaType': 4, 'url': f'{WX}?encfilekey=v', 'urlToken': '&token=v',
                                                   'fullCoverUrl': f'{WX}?encfilekey=b', 'fullCoverUrlToken': '&token=u', 'coverUrl': 'https://evil.test/x'}]}}}
    assert wechat.cover_urls(detail) == [f'{WX}?encfilekey=a&token=t', f'{WX}?encfilekey=b&token=u']
    assert wechat.cover_urls(None) == []


@needs_ffmpeg
def test_the_largest_real_image_is_kept_untouched(monkeypatch, tmp_path):
    files = {'small': picture(tmp_path / 's.jpg', '90x120').read_bytes(), 'big': picture(tmp_path / 'b.jpg', '810x1080').read_bytes(), 'html': b'<html>'}
    out = tmp_path / 'out'
    out.mkdir()

    def get(url, _headers=None):
        if url == 'gone':
            raise OSError
        return files[url]
    monkeypatch.setattr(covers, '_get', get)
    best = covers.largest(['small', 'gone', 'html', 'big', 'small'], out)
    assert best.read_bytes() == files['big'] and list(out.iterdir()) == [best]
    assert covers.largest(['gone'], out) is None


@needs_ffmpeg
def test_youtube_version(tmp_path):
    cover = picture(tmp_path / 'c.jpg', '810x1080')
    wide, tall = picture(tmp_path / 'w.mp4', '1280x720'), picture(tmp_path / 't.mp4', '720x1280')
    assert covers.for_youtube(cover, tall) == cover
    assert covers.for_youtube(cover, None) == cover
    padded = covers.for_youtube(cover, wide)
    assert covers.dimensions(padded) == (1920, 1080) and padded.stat().st_size <= covers.MAX_YOUTUBE
    # 雜訊圖極難壓縮，用來確認一定會降到 2 MB 以內。
    noisy = tmp_path / 'n.png'
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=gray:s=2560x1440,noise=alls=100:allf=t', '-frames:v', '1', str(noisy)], check=True)
    assert noisy.stat().st_size > covers.MAX_YOUTUBE
    assert covers.for_youtube(noisy, wide).stat().st_size <= covers.MAX_YOUTUBE
    webp = picture(tmp_path / 'x.webp', '640x360')
    assert covers.for_youtube(webp, wide).suffix == '.jpg'


@needs_ffmpeg
def test_cover_job(monkeypatch, tmp_path):
    url = 'https://weixin.qq.com/sph/AAes3OFGNS'
    media._resolved.clear()
    monkeypatch.setattr(media.wechat, 'resolve', lambda _: {'title': '土地', 'url': 'x', 'thumbnail': 'a', '_covers': ['a']})
    data = picture(tmp_path / 'a.jpg', '810x1080').read_bytes()
    monkeypatch.setattr(covers, '_get', lambda *_: data)
    fetcher = media.Fetcher(JobStore(workers=1, max_active=4, ttl=60, idle_timeout=60), 1024)
    path, name = fetcher.cover(Job(('t',)), url)
    assert path.read_bytes() == data and name.endswith('_微信_土地_封面_download.starry.phd.jpg')
    media._resolved.clear()
    monkeypatch.setattr(media.wechat, 'resolve', lambda _: {'title': '土地', 'url': 'x', '_covers': []})
    with pytest.raises(JobError, match='封面'):
        fetcher.cover(Job(('t',)), url)


def test_other_platforms_try_the_best_thumbnails_first():
    info = {'thumbnail': 'http://i/1', 'thumbnails': [{'url': 'https://i/small'}, {'url': 'https://i/1'}, {'url': 'https://i/max'}]}
    assert media._cover_urls(info) == ['https://i/1', 'https://i/max', 'https://i/small']
