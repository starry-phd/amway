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
    for line in ('來源：微信視頻號', '原始連結：https://weixin.qq.com/sph/a', '原作者：安利', '原發布時間：2026-09-17 12:00:01'):
        assert line in result['notes']
    for label in ('讚：', '愛心：', '內容類型：', '廣告：'):
        assert label not in result['notes'] + result['technical']
    assert 'feedInfo.brandNew.note：新欄位' in result['technical'] and '作者頭像：https://wx.qlogo.cn/a' in result['technical']
    assert '影片：' not in result['notes'] + result['technical'] and '圖片清單' not in result['technical']


def test_other_platforms_keep_their_own_title():
    info = {'platform': 'TikTok', 'title': '青蛙 #frog', 'caption': '說明', 'published_at': None, 'fields': []}
    assert draft(info, 'u') == {'title': '青蛙', 'caption': '說明', 'notes': '', 'technical': '', 'tags': ['frog'], 'recording_date': ''}
    assert draft({**info, 'title': '#只有標籤 #第二個'}, 'u')['title'] == '#只有標籤'
    assert len(draft({**info, 'title': '字' * 200}, 'u')['title']) == 100


def test_wechat_title_prefers_the_named_work():
    def title(caption, platform='WeChat'):
        return draft({'platform': platform, 'title': caption, 'caption': caption, 'published_at': None, 'fields': []}, 'u')['title']
    assert title('2.5億重磅投入，\n一起來看，安利（中國）首個自有有機農場吧！\n《安利（中國）農場首次公開》\n#安利 #有機農場') == '安利（中國）農場首次公開'
    assert title('讀完《本草綱目》才懂\n《種三年，歇三年》\n#安利') == '種三年，歇三年'
    assert title('用橫渡長江給自己慶生！《游過長江的浪裡白條》#安利 #年輕態') == '游過長江的浪裡白條'
    # 句子裡提到的節目或書名不是標題，否則幾十支影片都叫同一個名字。
    assert title('央視《健康公開課》專家強調：少油少鹽！#安利') == '央視《健康公開課》專家強調：少油少鹽！'
    assert title('總裁做客《對話》#安利') == '總裁做客《對話》'
    assert title('第一行《》\n第二行') == '第一行《》'
    assert title('看《電影》預告', 'TikTok') == '看《電影》預告'


def test_wechat_title_keeps_whole_sentences_around_hashtags():
    def title(caption):
        return draft({'platform': 'WeChat', 'title': caption, 'caption': caption, 'published_at': None, 'fields': []}, 'u')['title']
    assert title('張旭老師科普：補充#蛋白質 ，要記住因人而異！#安利 #紐崔萊') == '張旭老師科普：補充蛋白質，要記住因人而異！'
    assert title('#世界腦健康日 ，關注你的“指揮官”。#安利') == '世界腦健康日，關注你的“指揮官”'
    assert title('適逢#重陽 佳節，一起行動起來！') == '適逢重陽佳節，一起行動起來！'
    assert title('單次補鈣別貪心～#一分鐘小課堂##補鈣#') == '單次補鈣別貪心～'
    assert title('#安利 #紐崔萊\n真正的第一行 #健康') == '真正的第一行'
    assert title('#安利 #紐崔萊') == '安利 紐崔萊'
    assert title('PM2.5是什麼？' + '說明' * 20 + '！' + '其他' * 20 + '！') == 'PM2.5是什麼？' + '說明' * 20 + '！'
    assert len(title('字' * 200)) == 100
