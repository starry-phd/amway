"""Resolve public WeChat Channels shares using the owner's Yuanbao session."""
import json
import os
import re
from pathlib import Path
from urllib.parse import parse_qs, parse_qsl, urlencode, urlparse, urlunparse
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from . import wechat_quality
from .wechat_fields import SAVED, describe


class WeChatError(Exception):
    pass


_WECHAT_ENCRYPTED_PREFIX_BYTES = 128 * 1024
_U64 = (1 << 64) - 1


def share_id(url):
    try:
        p = urlparse(url.strip())
        if p.scheme != 'https' or p.hostname != 'weixin.qq.com' or p.username or p.password or p.port not in (None, 443):
            return None
        m = re.fullmatch(r'/sph/([A-Za-z0-9_-]{1,128})/?', p.path)
        return m.group(1) if m else None
    except (ValueError, AttributeError):
        return None


def post_json(url, payload, headers):
    req = Request(url, data=json.dumps(payload).encode(), headers={
        'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0', **headers,
    })
    try:
        with urlopen(req, timeout=35) as response:
            body = response.read(2 * 1024 * 1024 + 1)
        if len(body) > 2 * 1024 * 1024:
            raise ValueError('response too large')
        result = json.loads(body)
        if not isinstance(result, dict):
            raise ValueError('invalid response')
        return result
    except HTTPError as exc:
        if exc.code in (401, 403) and urlparse(url).hostname == 'yuanbao.tencent.com':
            raise WeChatError('微信解析用的騰訊元寶登入已過期，請管理員重新登入元寶並更新 YUANBAO_COOKIE') from None
        raise WeChatError('微信解析服務暫時無法連線，請稍後再試') from None
    except Exception:
        raise WeChatError('微信解析服務暫時無法連線，請稍後再試') from None


def _trusted_media_url(value, *, allow_wxapp=False):
    if not isinstance(value, str):
        return None
    raw = value.strip()
    if not raw:
        return None
    if raw.startswith('//'):
        raw = f'https:{raw}'
    try:
        p = urlparse(raw)
        host = (p.hostname or '').lower()
        if p.username or p.password or p.port not in (None, 443):
            return None
        if host == 'video.qq.com' or host.endswith('.video.qq.com'):
            return raw if p.scheme == 'https' else None
        if allow_wxapp and host == 'wxapp.tc.qq.com':
            if p.scheme == 'http':
                p = p._replace(scheme='https')
                return urlunparse(p)
            if p.scheme == 'https':
                return raw
    except ValueError:
        pass
    return None


def _original_image(url):
    """封面網址預設帶縮圖參數（picformat 等）；只留授權參數，CDN 就會給原圖。"""
    url = _trusted_media_url(url, allow_wxapp=True)
    return _ultra_hd_url(url) if url else None


def cover_urls(detail):
    """微信在不同欄位放了不同裁切與大小的封面。這裡全部列出，實際大小由下載端比較。"""
    detail = detail if isinstance(detail, dict) else {}
    feed = detail.get('feedInfo') if isinstance(detail.get('feedInfo'), dict) else {}
    item = _first_object_media(detail)[0] or {}
    urls = [feed.get('coverUrl')]
    for name in ('fullCoverUrl', 'coverUrl', 'fullThumbUrl', 'thumbUrl'):
        urls.append(_append_url_token(item.get(name), item.get(f'{name}Token') or ''))
    return list(dict.fromkeys(filter(None, map(_original_image, urls))))


def published_timestamp(detail):
    """原作者在視頻號發布的時間（Unix 秒）。微信官方預覽頁顯示的日期也是這個欄位。"""
    detail = detail if isinstance(detail, dict) else {}
    for root in (detail.get('feedInfo'), detail.get('object')):
        if isinstance(root, dict):
            value = _number(root.get('createtime') or root.get('createTime'))
            if value > 0:
                return value
    return None


def _append_url_token(url, token):
    if not isinstance(url, str) or not isinstance(token, str):
        return url
    url, token = url.strip(), token.strip()
    if not token:
        return url
    if token.startswith('&') and '?' not in url:
        token = '?' + token[1:]
    elif token.startswith('?') and '?' in url:
        token = '&' + token[1:]
    elif not token.startswith(('?', '&')):
        token = ('&' if '?' in url else '?') + token
    return url + token


def _number(value, default=0):
    try:
        return int(float(value))
    except (TypeError, ValueError, OverflowError):
        return default


def _ultra_hd_url(url):
    """Mirror res-downloader's WeChat Ultra HD URL rule.

    WeChat object media URLs can carry transcoding/quality query parameters.
    res-downloader's Ultra HD mode deliberately discards those parameters when
    both encfilekey and token are present, retaining only the two authorization
    values so the CDN can serve the highest source available for that media.
    """
    if not isinstance(url, str) or not url:
        return url
    try:
        parsed = urlparse(url)
        params = parse_qs(parsed.query, keep_blank_values=True)
        encfilekey = (params.get('encfilekey') or [''])[0]
        token = (params.get('token') or [''])[0]
        if not encfilekey or not token:
            return url
        query = urlencode((('encfilekey', encfilekey), ('token', token)))
        return urlunparse((parsed.scheme, parsed.netloc, parsed.path, '', query, ''))
    except (TypeError, ValueError):
        return url


def _spec_url(url, file_format):
    """Request one explicit WeChat Channels quality variant.

    ``objectDesc.media[].spec`` exposes fileFormat values such as xWT111.
    The official media CDN selects that variant through X-snsvideoflag.  Replace
    any lower-quality flag already present in the URL instead of appending a
    duplicate query parameter whose interpretation would be ambiguous.
    """
    if not isinstance(url, str) or not url or not isinstance(file_format, str):
        return url
    file_format = file_format.strip()
    if not file_format:
        return url
    try:
        parsed = urlparse(url)
        params = [
            (key, value)
            for key, value in parse_qsl(parsed.query, keep_blank_values=True)
            if key.lower() != 'x-snsvideoflag'
        ]
        params.append(('X-snsvideoflag', file_format))
        return urlunparse(parsed._replace(query=urlencode(params)))
    except (TypeError, ValueError):
        return url


def _first_object_media(detail):
    """Return the first usable official objectDesc video media and its full URL."""
    if not isinstance(detail, dict):
        return None, None
    roots = []
    obj = detail.get('object')
    if isinstance(obj, dict):
        roots.append(obj)
    feed = detail.get('feedInfo')
    if isinstance(feed, dict):
        roots.append(feed)

    for root in roots:
        desc = root.get('objectDesc') if isinstance(root.get('objectDesc'), dict) else root
        media_items = desc.get('media') if isinstance(desc, dict) else None
        if not isinstance(media_items, list):
            continue
        for item in media_items:
            if not isinstance(item, dict):
                continue
            media_type = _number(item.get('mediaType'), 0)
            if media_type not in (0, 4):
                continue
            raw_url = next(
                (
                    item.get(key)
                    for key in ('url', 'Url', 'mediaUrl', 'videoUrl', 'originalUrl')
                    if item.get(key)
                ),
                '',
            )
            token = next(
                (
                    item.get(key)
                    for key in ('urlToken', 'URLToken', 'url_token')
                    if item.get(key)
                ),
                '',
            )
            full_url = _trusted_media_url(
                _append_url_token(raw_url, token),
                allow_wxapp=True,
            )
            if full_url:
                return item, full_url
    return None, None


def _highest_spec(item):
    """Pick the spec with the largest declared resolution; keep server order on ties."""
    if not isinstance(item, dict):
        return None
    specs = item.get('spec')
    if not isinstance(specs, list):
        return None

    ranked = []
    for index, spec in enumerate(specs):
        if not isinstance(spec, dict):
            continue
        file_format = str(spec.get('fileFormat') or '').strip()
        if not file_format:
            continue
        width = _number(spec.get('width'))
        height = _number(spec.get('height'))
        ranked.append({
            'file_format': file_format,
            'width': width,
            'height': height,
            'pixels': width * height,
            'index': index,
        })
    if not ranked:
        return None
    return max(ranked, key=lambda spec: (spec['pixels'], -spec['index']))


def _decode_info(item):
    decode_key = str(item.get('decodeKey') or item.get('decryptKey') or '').strip()
    encrypted_bytes = _number(
        item.get('encryptedByteLength') or item.get('encrypted_byte_length'),
        _WECHAT_ENCRYPTED_PREFIX_BYTES,
    )
    if encrypted_bytes <= 0:
        encrypted_bytes = _WECHAT_ENCRYPTED_PREFIX_BYTES
    return decode_key, encrypted_bytes


def _best_video(detail):
    """Choose the highest explicit quality source available to the cloud downloader."""
    feed = detail.get('feedInfo') if isinstance(detail, dict) else None
    feed = feed if isinstance(feed, dict) else {}

    item, full_url = _first_object_media(detail)
    if item and full_url:
        decode_key, encrypted_bytes = _decode_info(item)
        highest = _highest_spec(item)
        if highest:
            # A concrete spec is more deterministic than labels such as "origin"
            # or codec names. Ask WeChat's CDN for the largest declared resolution
            # explicitly, replacing any low-quality X-snsvideoflag already present.
            return (
                _spec_url(full_url, highest['file_format']),
                decode_key,
                encrypted_bytes,
                'object-spec',
            )

        # Older responses may not expose spec[]. Keep the previous Ultra-HD rule
        # as a compatibility fallback rather than regressing to HEVC previews.
        return (
            _ultra_hd_url(full_url),
            decode_key,
            encrypted_bytes,
            'object',
        )

    # Preserve the known-good pre-regression fallback when objectDesc media is
    # unavailable. Do not mistake a smaller HEVC/origin preview for higher quality.
    h264 = _trusted_media_url(
        (feed.get('h264VideoInfo') or {}).get('videoUrl'),
        allow_wxapp=True,
    )
    if h264:
        return h264, '', 0, 'h264'

    fallback = _trusted_media_url(feed.get('videoUrl'), allow_wxapp=True)
    if fallback:
        return fallback, '', 0, 'default'

    origin = _trusted_media_url(feed.get('originVideoUrl'), allow_wxapp=True)
    if origin:
        return origin, '', 0, 'origin'

    h265 = _trusted_media_url(
        (feed.get('h265VideoInfo') or {}).get('videoUrl'),
        allow_wxapp=True,
    )
    if h265:
        return h265, '', 0, 'h265'

    return None, '', 0, ''


# 微信 CDN 用 X-snsvideoflag 選版本；這些是官方用戶端會用到的代號。
_QUALITY_FLAGS = ('xWT111', 'xWT112', 'xWT113', 'xWT128', 'xWT156', 'xWT157', 'xWT158')


def _feed_candidates(feed):
    """預覽頁給的每個影片網址，加上去掉轉檔參數與指定畫質代號的寫法。"""
    sources = [('原始', feed.get('originVideoUrl')), ('H.265', (feed.get('h265VideoInfo') or {}).get('videoUrl')),
               ('H.264', (feed.get('h264VideoInfo') or {}).get('videoUrl')), ('預設', feed.get('videoUrl'))]
    sources = [(name, url) for name, value in sources if (url := _trusted_media_url(value, allow_wxapp=True))]
    found = [*sources, *((f'{name}（去轉檔參數）', _ultra_hd_url(url)) for name, url in sources)]
    if sources:
        name, url = sources[-1]
        found += [(f'{name} {flag}', _spec_url(url, flag)) for flag in _QUALITY_FLAGS]
    unique = {}
    for name, url in found:
        unique.setdefault(url, name)
    return [(name, url) for url, name in unique.items()]


def _mix(a, b, c, d, e, f, g, h):
    a = (a - e) & _U64
    f = (f ^ (h >> 9)) & _U64
    h = (h + a) & _U64
    b = (b - f) & _U64
    g = (g ^ ((a << 9) & _U64)) & _U64
    a = (a + b) & _U64
    c = (c - g) & _U64
    h = (h ^ (b >> 23)) & _U64
    b = (b + c) & _U64
    d = (d - h) & _U64
    a = (a ^ ((c << 15) & _U64)) & _U64
    c = (c + d) & _U64
    e = (e - a) & _U64
    b = (b ^ (d >> 14)) & _U64
    d = (d + e) & _U64
    f = (f - b) & _U64
    c = (c ^ ((e << 20) & _U64)) & _U64
    e = (e + f) & _U64
    g = (g - c) & _U64
    d = (d ^ (f >> 17)) & _U64
    f = (f + g) & _U64
    h = (h - d) & _U64
    e = (e ^ ((g << 14) & _U64)) & _U64
    g = (g + h) & _U64
    return a, b, c, d, e, f, g, h


def _isaac64_keystream(seed, length):
    randrsl = [0] * 256
    mm = [0] * 256
    randrsl[0] = seed & _U64
    golden = 0x9E3779B97F4A7C13
    a = b = c = d = e = f = g = h = golden
    for _ in range(4):
        a, b, c, d, e, f, g, h = _mix(a, b, c, d, e, f, g, h)
    for base in range(0, 256, 8):
        a = (a + randrsl[base]) & _U64
        b = (b + randrsl[base + 1]) & _U64
        c = (c + randrsl[base + 2]) & _U64
        d = (d + randrsl[base + 3]) & _U64
        e = (e + randrsl[base + 4]) & _U64
        f = (f + randrsl[base + 5]) & _U64
        g = (g + randrsl[base + 6]) & _U64
        h = (h + randrsl[base + 7]) & _U64
        a, b, c, d, e, f, g, h = _mix(a, b, c, d, e, f, g, h)
        mm[base:base + 8] = [a, b, c, d, e, f, g, h]
    for base in range(0, 256, 8):
        a = (a + mm[base]) & _U64
        b = (b + mm[base + 1]) & _U64
        c = (c + mm[base + 2]) & _U64
        d = (d + mm[base + 3]) & _U64
        e = (e + mm[base + 4]) & _U64
        f = (f + mm[base + 5]) & _U64
        g = (g + mm[base + 6]) & _U64
        h = (h + mm[base + 7]) & _U64
        a, b, c, d, e, f, g, h = _mix(a, b, c, d, e, f, g, h)
        mm[base:base + 8] = [a, b, c, d, e, f, g, h]

    aa = bb = cc = 0

    def isaac():
        nonlocal aa, bb, cc
        cc = (cc + 1) & _U64
        bb = (bb + cc) & _U64
        for index in range(256):
            x = mm[index]
            mode = index & 3
            if mode == 0:
                aa = (~(aa ^ ((aa << 21) & _U64))) & _U64
            elif mode == 1:
                aa = (aa ^ (aa >> 5)) & _U64
            elif mode == 2:
                aa = (aa ^ ((aa << 12) & _U64)) & _U64
            else:
                aa = (aa ^ (aa >> 33)) & _U64
            aa = (aa + mm[(index + 128) & 255]) & _U64
            y = (mm[(x >> 3) & 255] + aa + bb) & _U64
            mm[index] = y
            bb = (mm[(y >> 11) & 255] + x) & _U64
            randrsl[index] = bb

    isaac()
    randcnt = 256
    output = bytearray()
    while len(output) < length:
        if randcnt == 0:
            isaac()
            randcnt = 256
        randcnt -= 1
        output.extend(randrsl[randcnt].to_bytes(8, 'big'))
    return bytes(output[:length])


def decrypt_file(path, decode_key, encrypted_bytes=_WECHAT_ENCRYPTED_PREFIX_BYTES):
    """Decrypt the encrypted prefix used by full-quality WeChat Channels media."""
    key_text = str(decode_key or '').strip()
    if not key_text or key_text == '0':
        return False
    try:
        seed = int(key_text, 10)
    except ValueError:
        raise WeChatError('微信高畫質影片解碼資訊無效，請重新取得分享連結') from None
    path = Path(path)
    try:
        with path.open('r+b') as handle:
            prefix = handle.read(max(1, int(encrypted_bytes or _WECHAT_ENCRYPTED_PREFIX_BYTES)))
            if not prefix:
                raise WeChatError('微信高畫質影片內容為空，請重新下載')
            if any(box in prefix[:64] for box in (b'ftyp', b'styp', b'moov', b'mdat')):
                return False
            key_stream = _isaac64_keystream(seed, len(prefix))
            decoded = bytes(a ^ b for a, b in zip(prefix, key_stream))
            # MP4 family files normally expose one of these boxes very close to
            # the start. Validate before overwriting so a stale key cannot corrupt
            # an otherwise usable download.
            header = decoded[:64]
            if not any(box in header for box in (b'ftyp', b'styp', b'moov', b'mdat')):
                raise WeChatError('微信高畫質影片解碼失敗，請重新整理分享連結後再試')
            handle.seek(0)
            handle.write(decoded)
        return True
    except OSError:
        raise WeChatError('微信高畫質影片暫存處理失敗，請稍後再試') from None


def resolve(url):
    identifier = share_id(url)
    if not identifier:
        raise WeChatError('請貼上 https://weixin.qq.com/sph/ 開頭的視頻號分享連結')
    cookie = os.environ.get('YUANBAO_COOKIE', '')
    if not cookie:
        raise WeChatError('微信視頻號尚未連接騰訊登入，請聯絡管理員')
    parsed = post_json('https://yuanbao.tencent.com/api/weixin/get_parse_result', {
        'type': 'video_channel_url', 'url': f'https://weixin.qq.com/sph/{identifier}', 'scene': 1,
    }, {'Cookie': cookie, 'Origin': 'https://yuanbao.tencent.com',
        'Referer': 'https://yuanbao.tencent.com/', 'x-source': 'web',
        'x-requested-with': 'XMLHttpRequest'})
    data = parsed.get('data') or {}
    playable = data.get('playable_url', '')
    p = urlparse(playable)
    if p.scheme != 'https' or p.hostname != 'channels.weixin.qq.com':
        raise WeChatError('微信影片無法解析，可能需要管理員重新登入騰訊元寶，或該內容不支援下載')
    q = parse_qs(p.query)
    token, eid = q.get('token', [''])[0], q.get('eid', [''])[0]
    if not token or not eid:
        raise WeChatError('微信未提供影片播放資訊，請確認連結有效且內容可觀看')
    result = post_json('https://channels.weixin.qq.com/finder-preview/api/feed/get_feed_info', {
        'baseReq': {'generalToken': token}, 'exportId': eid,
    }, {'Referer': playable, 'Origin': 'https://channels.weixin.qq.com'})
    detail = result.get('data') or {}
    feed = detail.get('feedInfo') or {}
    video, decode_key, encrypted_bytes, source = _best_video(detail)
    versions = []
    if source != 'object-spec' and source != 'object':
        versions = wechat_quality.measure(_feed_candidates(feed))
        if versions:
            video, source = versions[0]['url'], versions[0]['name']
    if not video:
        raise WeChatError('微信未提供可下載的影片；圖片貼文、直播或受限內容可能不支援')
    covers = cover_urls(detail)
    fields = describe(detail) + [
        {'key': f'versions.{index}', 'label': '採用的畫質' if index == 1 else f'其他畫質 {index - 1}',
         'value': f"{wechat_quality.label(item)}（{item['name']}）", 'youtube': SAVED, 'basic': False}
        for index, item in enumerate(versions, start=1)
    ]
    return {
        'id': identifier, 'title': (feed.get('description') or '微信視頻號影片').strip(),
        'channel': (detail.get('authorInfo') or {}).get('nickname') or '微信視頻號',
        'thumbnail': next(iter(covers), None), '_covers': covers, '_fields': fields, 'duration': round(versions[0]['duration']) or None if versions else None,
        '_shape': {'feed': sorted(feed), 'share': sorted(data), 'detail': sorted(detail), 'look': wechat_quality.inspect(_feed_candidates(feed)), 'flags': {k: parse_qs(urlparse((feed.get(k) or {}).get('videoUrl') or '').query).get('X-snsvideoflag') for k in ('h264VideoInfo', 'h265VideoInfo')}, 'info': {k: sorted(feed.get(k) or {}) for k in ('h264VideoInfo', 'h265VideoInfo')}}, 'timestamp': published_timestamp(detail), 'ext': 'mp4', 'url': video,
        'http_headers': {'Referer': 'https://channels.weixin.qq.com/', 'User-Agent': 'Mozilla/5.0'},
        'extractor': 'wechat', 'webpage_url': f'https://weixin.qq.com/sph/{identifier}',
        '_wechat_decode_key': decode_key,
        '_wechat_encrypted_bytes': encrypted_bytes,
        '_wechat_quality_source': source,
    }
