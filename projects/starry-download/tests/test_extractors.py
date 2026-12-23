from pathlib import Path


def test_ganjing_extractor_uses_official_public_api():
    source = Path('yt_dlp_plugins/extractor/ganjingworld.py').read_text(encoding='utf-8')
    assert 'https://gw.ganjingworld.com/v1.1/content/query' in source
    assert 'video_url' in source
    assert "item.get('media')" in source
    assert 'third-party' not in source.lower()


def test_ganjing_short_link_stays_on_official_domains():
    source = Path('yt_dlp_plugins/extractor/savevideo_redirects.py').read_text(encoding='utf-8')
    assert "'gjw.us': ('ganjingworld.com', 'ganjing.com')" in source
