"""HTTP 介面。只有同帳號的 Cloudflare Worker 能帶著內部權杖呼叫。"""
from __future__ import annotations

import hmac
import logging
import math
import os
import re
from threading import Event, Thread

from flask import Flask, abort, jsonify, request, send_file

from .jobs import JobError, JobStore, QueueFull
from .media import Fetcher, direct, playlist, probe
from .platforms import ORIGINAL_ONLY, platform_for
from .titles import clean_title

KINDS = {'video', 'audio', 'image', 'subtitle', 'preview', 'trim', 'cover', 'youtube-cover'}
MB = 1024 * 1024


def create_app(token: str, *, max_bytes: int = 512 * MB, store: JobStore | None = None) -> Flask:
    if len(token) < 32:
        raise RuntimeError('CLOUD_BACKEND_TOKEN must be configured before serving traffic')
    app = Flask(__name__, static_folder=None)
    app.config['MAX_CONTENT_LENGTH'] = 48 * 1024
    app.json.ensure_ascii = False
    store = store or JobStore(workers=2, max_active=8, ttl=900, idle_timeout=240, min_free=2 * max_bytes)
    fetcher = Fetcher(store, max_bytes)
    app.extensions['jobs'] = store

    @app.before_request
    def authenticate():
        supplied = request.headers.get('X-Backend-Token', '')
        if not hmac.compare_digest(supplied.encode(), token.encode()):
            return jsonify(error='需要內部授權'), 401

    @app.errorhandler(JobError)
    def readable_error(error):
        return jsonify(error=str(error), code=error.code, reason=error.reason, retry_after=error.retry_after), 422

    @app.errorhandler(QueueFull)
    def busy(_error):
        return jsonify(error='現在使用的人比較多，請稍等一下再試'), 429

    @app.errorhandler(404)
    def missing(_error):
        return jsonify(error='找不到這個下載，可能已經過期', code='JOB_EXPIRED'), 404

    @app.errorhandler(400)
    def bad_request(error):
        return jsonify(error=error.description), 400

    def payload() -> dict:
        data = request.get_json(silent=True)
        if not isinstance(data, dict) or not isinstance(data.get('url'), str):
            abort(400, '網址格式無效')
        data['url'] = data['url'].strip()
        return data

    def find(job_id: str):
        return store.get(job_id) or abort(404)

    @app.get('/api/health')
    def health():
        return jsonify(ok=True)

    @app.post('/api/info')
    def info():
        return jsonify(probe(payload()['url']))

    @app.post('/api/playlist')
    def playlist_entries():
        return jsonify(playlist(payload()['url']))

    @app.post('/api/convert')
    def convert():
        """把合集名稱轉成台灣繁體。只給 Worker 內部使用，沒有對外開放。"""
        texts = (request.get_json(silent=True) or {}).get('texts')
        if not isinstance(texts, list) or len(texts) > 500:
            abort(400, '資料格式不正確')
        return jsonify(texts=[clean_title(str(text)[:200]) for text in texts])

    @app.post('/api/direct')
    def direct_source():
        """回應帶有微信的授權網址。只給 Worker 內部使用，沒有對外開放。"""
        return jsonify(direct(payload()['url']))

    @app.post('/api/jobs')
    def start_job():
        data = payload()
        url, kind = data['url'], str(data.get('kind') or 'video')
        quality, subtitle = str(data.get('quality') or 'best'), str(data.get('subtitle') or '')
        platform = platform_for(url)
        if not platform or kind not in KINDS:
            abort(400, '下載參數無效')
        if kind == 'image' and platform not in {'Instagram', 'Facebook'}:
            abort(400, '照片下載目前支援 Instagram 與 Facebook 公開內容')
        if quality != 'best' and (platform in ORIGINAL_ONLY or not (quality.isdigit() and 100 <= int(quality) <= 4320)):
            quality = 'best'
        if kind == 'subtitle' and not re.fullmatch(r'[A-Za-z0-9._@-]{1,64}', subtitle):
            abort(400, '請選擇字幕語言')

        try:
            wait = 60 * min(30, max(0, float(data.get('wait_minutes') or 0)))
        except (TypeError, ValueError):
            abort(400, '等候時間格式不正確')
        if kind == 'trim':
            try:
                start, end = float(data.get('start')), float(data.get('end'))
            except (TypeError, ValueError):
                abort(400, '裁切時間格式不正確')
            if not (math.isfinite(start) and math.isfinite(end)) or start < 0 or end - start < 0.5 or end - start > 6 * 3600:
                abort(400, '結束時間必須晚於開始時間')
            start, end = round(start, 2), round(end, 2)
            job = store.start((url, kind, quality, f'{start}-{end}'), lambda job: fetcher.trim(job, url, quality, start, end), wait=wait)
        elif kind in {'cover', 'youtube-cover'}:
            job = store.start((url, kind), lambda job: fetcher.cover(job, url, youtube=kind == 'youtube-cover'), wait=wait)
        else:
            if kind != 'subtitle':
                subtitle = ''
            job = store.start((url, kind, quality, subtitle), lambda job: fetcher.fetch(job, url, kind, quality, subtitle), wait=wait)
        return jsonify(job.snapshot()), 202

    @app.get('/api/jobs/<job_id>')
    def job_status(job_id: str):
        return jsonify(find(job_id).snapshot())

    @app.post('/api/jobs/<job_id>/cancel')
    def cancel_job(job_id: str):
        job = find(job_id)
        store.cancel(job)
        return jsonify(job.snapshot())

    @app.get('/api/jobs/<job_id>/file')
    def job_file(job_id: str):
        job = find(job_id)
        if job.status != 'finished' or not job.path or not job.path.is_file():
            abort(404)
        job.update()  # 還有人在讀就不算過期；上傳到多個平台可能超過保留時間
        # 工作過期時檔案會被刪除，但已開啟的傳輸仍能讀完（POSIX unlink 語意）。
        return send_file(job.path, as_attachment=request.args.get('inline') != '1', download_name=job.filename, max_age=0)

    return app


def main() -> Flask:
    """gunicorn 進入點：gunicorn 'server.app:main()'"""
    logging.basicConfig(level=logging.INFO, format='%(levelname)s %(name)s: %(message)s')
    app = create_app(os.environ.get('CLOUD_BACKEND_TOKEN', ''))

    def sweep_forever():
        timer = Event()
        while not timer.wait(30):
            app.extensions['jobs'].sweep()

    Thread(target=sweep_forever, name='sweep', daemon=True).start()
    return app
