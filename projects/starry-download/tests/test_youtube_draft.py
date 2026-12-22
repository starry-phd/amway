from server.wechat_fields import describe
from server.youtube_draft import draft

DETAIL = {
    'authorInfo': {'nickname': '安利', 'headImgUrl': 'https://wx.qlogo.cn/a?token=1'},
    'feedInfo': {'description': 'x', 'createtime': 1789617601, 'favCountFmt': '1592', 'likeCountFmt': '3129', 'mediaType': 4, 'picInfo': [],
                 'videoUrl': 'https://finder.video.qq.com/a?encfilekey=k', 'isHardAd': False, 'brandNew': {'note': '新欄位'}, 'urlToken': 'secret'},
    'sceneInfo': {'dynamicExportId': 'export/secret', 'expiredTime': 1798051862},
}


def test_every_field_is_listed_except_credentials():
    rows = {row['key']: row for row in describe(DETAIL)}
    assert rows['feedInfo.createtime']['value'] == '2026-09-17 12:00:01'
    assert (rows['feedInfo.favCountFmt']['label'], rows['feedInfo.likeCountFmt']['label']) == ('讚', '愛心')
    assert rows['feedInfo.mediaType']['value'] == '影片' and rows['feedInfo.isHardAd']['value'] == '否'
    assert rows['feedInfo.picInfo']['value'] == ''
    assert rows['feedInfo.brandNew.note'] == {'key': 'feedInfo.brandNew.note', 'label': 'feedInfo.brandNew.note', 'value': '新欄位', 'youtube': '說明備註', 'basic': False}
    assert 'secret' not in str(rows) and 'token=1' not in str(rows) and 'encfilekey' not in str(rows)
    assert describe(None) == []


def test_fields_are_placed_where_youtube_expects_them():
    info = {'platform': 'WeChat', 'title': '第一行 #營養', 'caption': '第一行 #營養\n第二行 <b> #農業，#營養', 'published_at': '2026-09-17T12:00:01+08:00', 'fields': describe(DETAIL)}
    result = draft(info, 'https://weixin.qq.com/sph/a')
    assert (result['title'], result['recording_date'], result['tags']) == ('第一行', '2026-09-17', ['營養', '農業'])
    assert result['caption'] == '第一行 #營養\n第二行 b #農業，#營養'
    for line in ('來源：微信視頻號', '原始連結：https://weixin.qq.com/sph/a', '原作者：安利', '原發布時間：2026-09-17 12:00:01', '讚：1592', '愛心：3129'):
        assert line in result['notes']
    assert 'feedInfo.brandNew.note：新欄位' in result['technical'] and '作者頭像：https://wx.qlogo.cn/a' in result['technical']
    assert '影片：' not in result['notes'] + result['technical'] and '圖片清單' not in result['technical']


def test_other_platforms_keep_their_own_title():
    info = {'platform': 'TikTok', 'title': '青蛙 #frog', 'caption': '說明', 'published_at': None, 'fields': []}
    assert draft(info, 'u') == {'title': '青蛙', 'caption': '說明', 'notes': '', 'technical': '', 'tags': ['frog'], 'recording_date': ''}
    assert draft({**info, 'title': '#只有標籤 #第二個'}, 'u')['title'] == '#只有標籤'
    assert len(draft({**info, 'title': '字' * 200}, 'u')['title']) == 100
