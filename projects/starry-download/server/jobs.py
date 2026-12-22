"""下載工作的排隊、進度、取消與暫存檔清理。

工作只存在記憶體，因此 gunicorn 必須維持單一 worker。
"""
from __future__ import annotations

import logging
import shutil
import tempfile
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from threading import Event, Lock
from typing import Callable

log = logging.getLogger('catcher.jobs')

ACTIVE = {'queued', 'downloading', 'processing'}


class JobCancelled(Exception):
    pass


class JobError(Exception):
    """訊息可以直接顯示給使用者的錯誤；code 供程式與除錯辨識原因。"""

    def __init__(self, message: str, code: str = ''):
        super().__init__(message)
        self.code = code


class QueueFull(Exception):
    pass


@dataclass
class Job:
    key: tuple
    id: str = field(default_factory=lambda: uuid.uuid4().hex)
    dir: Path = field(default_factory=lambda: Path(tempfile.mkdtemp(prefix='catcher_')))
    status: str = 'queued'
    progress: float = 0
    message: str = '排隊中，馬上開始'
    downloaded: int = 0
    total: int = 0
    speed: float | None = None
    eta: float | None = None
    error: str | None = None
    code: str = ''
    path: Path | None = None
    filename: str | None = None
    cancel: Event = field(default_factory=Event)
    seen_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)

    def update(self, **changes) -> None:
        for name, value in changes.items():
            setattr(self, name, value)
        self.updated_at = time.time()

    def snapshot(self) -> dict:
        return {name: getattr(self, name) for name in (
            'id', 'status', 'progress', 'message', 'downloaded', 'total', 'speed', 'eta', 'error', 'code', 'filename',
        )}


class JobStore:
    def __init__(self, *, workers: int, max_active: int, ttl: float, idle_timeout: float, min_free: int = 0):
        self.max_active = max_active
        self.ttl = ttl
        self.idle_timeout = idle_timeout
        self.min_free = min_free
        self._jobs: dict[str, Job] = {}
        self._lock = Lock()
        self._pool = ThreadPoolExecutor(max_workers=workers, thread_name_prefix='job')

    def get(self, job_id: str) -> Job | None:
        with self._lock:
            job = self._jobs.get(job_id)
            if job:
                job.seen_at = time.time()
            return job

    def finished(self, key: tuple) -> Job | None:
        """找出仍保留檔案的相同工作，讓重複下載或接著上傳時不必重抓。"""
        with self._lock:
            return self._find(key, {'finished'})

    def _find(self, key: tuple, statuses: set[str]) -> Job | None:
        for job in self._jobs.values():
            if job.key == key and job.status in statuses and not job.cancel.is_set():
                if job.status != 'finished' or (job.path and job.path.is_file()):
                    return job
        return None

    def start(self, key: tuple, work: Callable[[Job], tuple[Path, str]]) -> Job:
        self.sweep()
        with self._lock:
            existing = self._find(key, ACTIVE | {'finished'})
            if existing:
                existing.seen_at = existing.updated_at = time.time()
                return existing
            if sum(job.status in ACTIVE for job in self._jobs.values()) >= self.max_active:
                raise QueueFull
            job = Job(key)
            self._jobs[job.id] = job
        self._pool.submit(self._run, job, work)
        return job

    def _run(self, job: Job, work) -> None:
        try:
            self.check(job)
            path, filename = work(job)
            self.check(job)
            size = path.stat().st_size
            job.update(path=path, filename=filename, downloaded=size, total=size, speed=None, eta=None,
                       progress=100, message='完成', status='finished')
        except JobCancelled:
            shutil.rmtree(job.dir, ignore_errors=True)
            job.update(status='cancelled', message='已停止', speed=None, eta=None)
        except Exception as exc:
            if not isinstance(exc, JobError):
                log.exception('job %s failed: %s', job.id, job.key)
            message = str(exc) if isinstance(exc, JobError) else '下載失敗。請確認內容可公開瀏覽且不需要登入，或稍後再試'
            shutil.rmtree(job.dir, ignore_errors=True)
            job.update(status='error', message=message, error=message, code=getattr(exc, 'code', '') if isinstance(exc, JobError) else 'INTERNAL', speed=None, eta=None)

    def check(self, job: Job) -> None:
        """使用者按停止，或已離開一段時間，就中止工作。"""
        if job.cancel.is_set() or time.time() - job.seen_at > self.idle_timeout:
            job.cancel.set()
            raise JobCancelled

    def cancel(self, job: Job) -> None:
        if job.status in ACTIVE:
            job.cancel.set()
            job.update(message='正在停止…')

    def _remove(self, job: Job) -> None:
        self._jobs.pop(job.id, None)
        shutil.rmtree(job.dir, ignore_errors=True)

    def sweep(self) -> None:
        """清掉過期工作；磁碟空間不足時，從最舊的完成檔開始清。"""
        cutoff = time.time() - self.ttl
        with self._lock:
            done = sorted((job for job in self._jobs.values() if job.status not in ACTIVE), key=lambda job: job.updated_at)
            for job in done:
                if job.updated_at < cutoff or (
                    self.min_free and shutil.disk_usage(tempfile.gettempdir()).free < self.min_free
                ):
                    self._remove(job)
