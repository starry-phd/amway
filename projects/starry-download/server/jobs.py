"""下載工作的排隊、進度、取消與暫存檔清理。

工作只存在記憶體，因此 gunicorn 必須維持單一 worker。
"""
from __future__ import annotations

import logging
import re
import shutil
import tempfile
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from threading import Event, Lock, Timer
from typing import Callable

log = logging.getLogger('catcher.jobs')

ACTIVE = {'queued', 'downloading', 'processing'}
# 平台擋連線時，等候的工作隔多久再試（秒）。間隔逐次拉長，避免一直敲門讓平台擋更久。
RETRY_DELAYS = (30, 60, 120, 240, 300)
MAX_WAITING = 20


class JobCancelled(Exception):
    pass


class JobError(Exception):
    """訊息可以直接顯示給使用者的錯誤；code 供程式辨識，reason 是更細的原因，retry_after 是建議等待秒數。"""

    def __init__(self, message: str, code: str = '', reason: str = '', retry_after: int = 0):
        super().__init__(message)
        self.code = code
        self.reason = reason
        self.retry_after = retry_after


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
    reason: str = ''
    retry_at: float = 0
    tries: int = 0
    wait_until: float = 0
    cancel: Event = field(default_factory=Event)
    seen_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)

    def update(self, **changes) -> None:
        for name, value in changes.items():
            setattr(self, name, value)
        self.updated_at = time.time()

    def snapshot(self) -> dict:
        data = {name: getattr(self, name) for name in (
            'id', 'status', 'progress', 'message', 'downloaded', 'total', 'speed', 'eta', 'error', 'code', 'reason', 'tries', 'filename',
        )}
        data['retry_after'] = max(0, round(self.retry_at - time.time())) if self.retry_at else 0
        return data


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

    def start(self, key: tuple, work: Callable[[Job], tuple[Path, str]], *, wait: float = 0) -> Job:
        """wait：平台擋連線時，最多願意等幾秒讓工作自動重試。"""
        self.sweep()
        wait_until = time.time() + wait if wait else 0
        with self._lock:
            existing = self._find(key, ACTIVE | {'finished'})
            if existing:
                existing.seen_at = existing.updated_at = time.time()
                existing.wait_until = max(existing.wait_until, wait_until)
                return existing
            if sum(job.status in ACTIVE and not job.retry_at for job in self._jobs.values()) >= self.max_active:
                raise QueueFull
            job = Job(key, wait_until=wait_until)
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
            if isinstance(exc, JobError) and self._postpone(job, work, exc):
                return
            if not isinstance(exc, JobError):
                # 網址後半可能帶有授權，只記前半。
                log.exception('job %s failed: %s', job.id, [re.split('[?#]', str(part))[0] for part in job.key])
            message = str(exc) if isinstance(exc, JobError) else '下載失敗。請確認內容可公開瀏覽且不需要登入，或稍後再試'
            shutil.rmtree(job.dir, ignore_errors=True)
            job.update(status='error', message=message, error=message, code=getattr(exc, 'code', '') if isinstance(exc, JobError) else 'INTERNAL',
                       reason=getattr(exc, 'reason', ''), speed=None, eta=None)

    def _postpone(self, job: Job, work, exc: JobError) -> bool:
        """平台暫時擋住時改成稍後再試。等候期間不佔用下載名額，其他工作照常進行。"""
        delay = max(RETRY_DELAYS[min(job.tries, len(RETRY_DELAYS) - 1)], exc.retry_after)
        if exc.code != 'BLOCKED' or job.cancel.is_set() or time.time() + delay > job.wait_until:
            return False
        with self._lock:
            if sum(bool(other.retry_at) for other in self._jobs.values()) >= MAX_WAITING:
                return False
            job.retry_at = time.time() + delay
        for path in job.dir.iterdir():
            shutil.rmtree(path, ignore_errors=True) if path.is_dir() else path.unlink(missing_ok=True)
        job.tries += 1
        job.update(status='queued', progress=0, downloaded=0, total=0, speed=None, eta=None, reason=exc.reason,
                   message=f'平台暫時擋住連線，約 {delay} 秒後自動再試（第 {job.tries} 次）')
        timer = Timer(delay, self._resume, (job, work))
        timer.daemon = True
        timer.start()
        return True

    def _resume(self, job: Job, work) -> None:
        job.retry_at = 0
        if job.status == 'queued':
            self._pool.submit(self._run, job, work)

    def check(self, job: Job) -> None:
        """使用者按停止，或已離開一段時間，就中止工作。"""
        if job.cancel.is_set() or time.time() - job.seen_at > self.idle_timeout:
            job.cancel.set()
            raise JobCancelled

    def cancel(self, job: Job) -> None:
        if job.status in ACTIVE:
            job.cancel.set()
            if job.retry_at:
                shutil.rmtree(job.dir, ignore_errors=True)
                job.update(status='cancelled', message='已停止')
            else:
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
