import time
from threading import Event

import pytest

from server import app as app_module
from server import media
from server.jobs import JobCancelled, JobStore

TOKEN = 't' * 40
URL = 'https://www.youtube.com/watch?v=abc'


@pytest.fixture
def store():
    return JobStore(workers=2, max_active=2, ttl=60, idle_timeout=60)


@pytest.fixture
def client(store):
    client = app_module.create_app(TOKEN, store=store).test_client()
    client.environ_base['HTTP_X_BACKEND_TOKEN'] = TOKEN
    return client


def wait(client, job_id, *statuses):
    for _ in range(200):
        data = client.get(f'/api/jobs/{job_id}').get_json()
        if data['status'] in statuses:
            return data
        time.sleep(0.01)
    raise AssertionError(data)


def fake_fetch(monkeypatch, body=b'video', before=None):
    calls = []

    def fetch(self, job, url, kind, quality='best', subtitle='', *, ceiling=96):
        calls.append((url, kind, quality, subtitle))
        if before:
            before(self, job)
        path = job.dir / 'source.mp4'
        path.write_bytes(body)
        return path, '影片.mp4'
    monkeypatch.setattr(media.Fetcher, 'fetch', fetch)
    return calls


def test_only_the_worker_can_call(client):
    assert client.get('/api/health').status_code == 200
    for value in ('', 'wrong', '密碼'.encode().decode('latin-1')):
        assert client.get('/api/health', headers={'X-Backend-Token': value}).status_code == 401
    with pytest.raises(RuntimeError):
        app_module.create_app('short')


@pytest.mark.parametrize('body', [
    None, [], {}, {'url': 1}, {'url': 'https://example.com/v'}, {'url': 'file:///etc/passwd'}, {'url': URL, 'kind': 'exe'},
    {'url': URL, 'kind': 'image'}, {'url': URL, 'kind': 'subtitle', 'subtitle': '../x'},
    {'url': URL, 'kind': 'trim', 'start': 5, 'end': 5}, {'url': URL, 'kind': 'trim', 'start': 'nan', 'end': 9},
])
def test_invalid_jobs_are_rejected(client, body):
    response = client.post('/api/jobs', json=body)
    assert response.status_code == 400 and response.get_json()['error']


def test_download_lifecycle(client, monkeypatch):
    calls = fake_fetch(monkeypatch)
    job = client.post('/api/jobs', json={'url': URL, 'kind': 'video', 'quality': '720'})
    assert job.status_code == 202
    job_id = job.get_json()['id']
    assert wait(client, job_id, 'finished')['progress'] == 100
    response = client.get(f'/api/jobs/{job_id}/file')
    assert response.data == b'video' and 'attachment' in response.headers['Content-Disposition']
    assert client.get(f'/api/jobs/{job_id}/file?inline=1', headers={'Range': 'bytes=1-2'}).data == b'id'
    # 相同的下載直接沿用已完成的檔案
    assert client.post('/api/jobs', json={'url': URL, 'kind': 'video', 'quality': '720'}).get_json()['id'] == job_id
    assert calls == [(URL, 'video', '720', '')]


def test_unknown_jobs_are_reported_as_expired(client):
    response = client.get('/api/jobs/' + 'a' * 32)
    assert response.status_code == 404 and response.get_json()['code'] == 'JOB_EXPIRED'


def test_cancel_and_queue_limit(client, monkeypatch, store):
    started = Event()

    def before(fetcher, job):
        started.set()
        while True:
            store.check(job)
            time.sleep(0.01)
    fake_fetch(monkeypatch, before=before)
    ids = [client.post('/api/jobs', json={'url': f'{URL}{n}'}).get_json()['id'] for n in range(2)]
    started.wait(2)
    assert client.post('/api/jobs', json={'url': f'{URL}9'}).status_code == 429
    for job_id in ids:
        client.post(f'/api/jobs/{job_id}/cancel')
        assert wait(client, job_id, 'cancelled')['status'] == 'cancelled'
        assert not store.get(job_id).dir.exists()


def test_unexpected_errors_do_not_leak(client, monkeypatch):
    def before(*_):
        raise RuntimeError('secret path')
    fake_fetch(monkeypatch, before=before)
    job_id = client.post('/api/jobs', json={'url': URL}).get_json()['id']
    assert 'secret' not in wait(client, job_id, 'error')['error']


def test_trim_reuses_a_finished_download(client, monkeypatch):
    calls = fake_fetch(monkeypatch)
    trimmed = []

    def ffmpeg(self, job, source, output, start, duration, *, base):
        trimmed.append((source.read_bytes(), start, duration))
        output.write_bytes(b'clip')
    monkeypatch.setattr(media.Fetcher, '_ffmpeg_trim', ffmpeg)
    full = client.post('/api/jobs', json={'url': URL}).get_json()['id']
    wait(client, full, 'finished')
    clip = client.post('/api/jobs', json={'url': URL, 'kind': 'trim', 'start': 2, 'end': 7.5}).get_json()['id']
    wait(client, clip, 'finished')
    assert len(calls) == 1 and trimmed == [(b'video', 2, 5.5)]
    assert client.get(f'/api/jobs/{clip}/file').data == b'clip'
    assert client.get(f'/api/jobs/{full}/file').data == b'video'


def test_expired_and_abandoned_jobs_are_cleaned(client, monkeypatch, store):
    fake_fetch(monkeypatch)
    job_id = client.post('/api/jobs', json={'url': URL}).get_json()['id']
    wait(client, job_id, 'finished')
    job = store.get(job_id)
    job.updated_at -= 3600
    store.sweep()
    assert store.get(job_id) is None and not job.dir.exists()
    job.seen_at -= 3600
    with pytest.raises(JobCancelled):
        store.check(job)


def test_direct_reading_is_only_for_wechat(client):
    for url in (URL, 'https://weixin.qq.com/sph/ABC', 'https://www.googleapis.com/drive/v3/files/a?alt=media#token=t'):
        response = client.post('/api/direct', json={'url': url})
        assert response.status_code >= 400 and 'url' not in response.get_json()


def test_collection_names_become_traditional(client):
    assert client.post('/api/convert', json={'texts': ['纽崔莱', '健康说', '事业机会', '2025美好生活盛典']}).get_json() == {'texts': ['紐崔萊', '健康說', '事業機會', '2025美好生活盛典']}
    assert client.post('/api/convert', json={'texts': 'x'}).status_code == 400
