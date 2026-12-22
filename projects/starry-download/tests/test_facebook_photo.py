from types import SimpleNamespace

from server import facebook_gallery


def test_facebook_photo_url_detection_is_bounded():
    assert facebook_gallery.looks_like_photo_or_album_url(
        'https://www.facebook.com/photo/?fbid=123456789'
    )
    assert facebook_gallery.looks_like_photo_or_album_url(
        'https://www.facebook.com/media/set/?set=a.123456&type=3'
    )
    assert facebook_gallery.looks_like_photo_or_album_url(
        'https://www.facebook.com/demo/posts/123456789'
    )
    assert facebook_gallery.may_contain_photos_url(
        'https://www.facebook.com/share/p/AbCdEfGh/'
    )
    assert not facebook_gallery.may_contain_photos_url(
        'https://www.facebook.com/reel/123456789'
    )
    assert not facebook_gallery.may_contain_photos_url(
        'https://www.facebook.com/demo'
    )
    assert not facebook_gallery.may_contain_photos_url(
        'https://facebook.com.evil.example/photo/?fbid=123'
    )


def test_facebook_probe_reads_public_image_urls(monkeypatch):
    captured = {}

    def fake_run(command, **kwargs):
        captured['command'] = command
        assert kwargs['timeout'] == 45
        return SimpleNamespace(
            returncode=0,
            stdout=(
                'https://scontent.example/photo-one.jpg\n'
                'https://scontent.example/photo-two.webp\n'
            ),
            stderr='',
        )

    monkeypatch.setattr(facebook_gallery.subprocess, 'run', fake_run)
    info = facebook_gallery.probe(
        'https://www.facebook.com/media/set/?set=a.123456&type=3'
    )
    assert info['title'] == 'Facebook 相簿'
    assert info['image_count'] == 2
    assert info['thumbnail'].endswith('photo-one.jpg')
    assert '--get-urls' in captured['command']
    assert '--range' in captured['command']
    assert 'extractor.facebook.include=photos' in captured['command']
