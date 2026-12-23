import time

from server import jobs
from server.jobs import JobError, JobStore


def until(check):
    end = time.time() + 3
    while not check() and time.time() < end:
        time.sleep(0.01)
    assert check()


def store():
    return JobStore(workers=1, max_active=1, ttl=60, idle_timeout=60)


def blocked_then_done(times):
    calls = []

    def work(job):
        calls.append(sorted(path.name for path in job.dir.iterdir()))
        (job.dir / 'partial.part').write_bytes(b'x')
        if len(calls) <= times:
            raise JobError('擋住', 'BLOCKED', 'bot_check')
        path = job.dir / 'a.mp3'
        path.write_bytes(b'sound')
        return path, 'a.mp3'
    return work, calls


def test_a_blocked_job_waits_and_continues_by_itself(monkeypatch):
    monkeypatch.setattr(jobs, 'RETRY_DELAYS', (0.05,))
    work, calls = blocked_then_done(2)
    job = store().start(('a',), work, wait=5)
    until(lambda: job.status == 'finished')
    assert calls == [[], [], []] and job.tries == 2 and job.snapshot()['retry_after'] == 0


def test_without_wait_it_fails_at_once_with_the_reason():
    job = store().start(('a',), blocked_then_done(9)[0])
    until(lambda: job.status == 'error')
    assert (job.code, job.reason, job.tries) == ('BLOCKED', 'bot_check', 0)


def test_waiting_jobs_leave_room_for_others_and_can_be_stopped(monkeypatch):
    monkeypatch.setattr(jobs, 'RETRY_DELAYS', (30,))
    queue = store()
    waiting = queue.start(('youtube',), blocked_then_done(9)[0], wait=600)
    until(lambda: waiting.retry_at)
    assert waiting.status == 'queued' and 28 <= waiting.snapshot()['retry_after'] <= 30 and '自動再試' in waiting.message
    other = queue.start(('wechat',), blocked_then_done(0)[0])
    until(lambda: other.status == 'finished')
    queue.cancel(waiting)
    assert waiting.status == 'cancelled' and not waiting.dir.exists()


def test_other_errors_are_not_retried(monkeypatch):
    monkeypatch.setattr(jobs, 'RETRY_DELAYS', (0.01,))

    def work(_job):
        raise JobError('私人', 'LOGIN')
    job = store().start(('a',), work, wait=5)
    until(lambda: job.status == 'error')
    assert job.tries == 0
