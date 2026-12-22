from datetime import datetime

from server.titles import TAIPEI, clean_title, download_filename

NOW = datetime(2026, 12, 22, 9, 30, tzinfo=TAIPEI)


def test_titles_become_taiwan_traditional():
    assert clean_title('这个软件的视频') == '這個軟體的影片'


def test_facebook_counts_are_removed_only_for_facebook():
    raw = '1.2K views · 35 reactions | 山上的日出'
    assert clean_title(raw, 'Facebook') == '山上的日出'
    assert clean_title(raw, 'YouTube') == raw


def test_filename_has_date_source_title_and_site():
    assert download_filename('WeChat', '山上的日出', 'video', '.mp4', NOW) == '20261222_微信_山上的日出_download.starry.phd.mp4'
    assert download_filename('YouTube', 'a/b:c*?', 'subtitle', '.srt', NOW) == '20261222_YouTube_abc_字幕_download.starry.phd.srt'


def test_long_or_missing_titles_stay_usable():
    name = download_filename('X', '長' * 80, 'video', '.mp4', NOW)
    assert name.count('長') == 20
    assert download_filename('X', '', 'audio', '.mp3', NOW) == '20261222_X_音檔_download.starry.phd.mp3'
