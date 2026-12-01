import time
from collections.abc import Sequence
from dataclasses import dataclass, field

from fastapi import Request, status
from fastapi.responses import JSONResponse

from app.helpers.functions import error_response
from app.schemas import ErrorItem

DEFAULT_RATE_LIMITED_MESSAGE = "Too many attempts. Please try again later."

# Seconds between full scans for keys nobody has touched since their window ended
SWEEP_INTERVAL_SECONDS = 60


@dataclass(frozen=True)
class Limit:
    bucket: str
    key: str
    max: int
    window: int


@dataclass
class _Entry:
    window: int
    times: list[float] = field(default_factory=list)


# Per-process and in-memory: a restart (or another worker) resets it.
_entries: dict[tuple[str, str], _Entry] = {}
_last_sweep = 0.0


def reset() -> None:
    global _last_sweep
    _entries.clear()
    _last_sweep = 0.0


def client_ip(request: Request) -> str:
    """The address the proxy (Caddy) saw. It sets the real client in X-Forwarded-For,
    so the rightmost entry is trustworthy; anything to its left is client-supplied."""
    forwarded = request.headers.get("x-forwarded-for", "")
    rightmost = forwarded.split(",")[-1].strip()
    if rightmost:
        return rightmost
    return request.client.host if request.client else "unknown"


def normalize_key(value: str) -> str:
    return value.strip().lower()


def rate_limited_response(detail: str = DEFAULT_RATE_LIMITED_MESSAGE) -> JSONResponse:
    return error_response(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        errors=[ErrorItem(code="rate_limited", detail=detail)],
    )


def _live_times(bucket: str, key: str, window: int, now: float) -> list[float]:
    """The unexpired timestamps for a key, dropping the expired ones."""
    entry = _entries.get((bucket, key))
    if entry is None:
        return []
    cutoff = now - window
    entry.times = [t for t in entry.times if t > cutoff]
    if not entry.times:
        del _entries[(bucket, key)]
    return entry.times


def _sweep(now: float) -> None:
    global _last_sweep
    if now - _last_sweep < SWEEP_INTERVAL_SECONDS:
        return
    _last_sweep = now
    for entry_key, entry in list(_entries.items()):
        if not entry.times or entry.times[-1] <= now - entry.window:
            del _entries[entry_key]


def _record(bucket: str, key: str, window: int, now: float) -> None:
    entry = _entries.setdefault((bucket, key), _Entry(window))
    entry.window = window
    entry.times.append(now)


def is_limited(bucket: str, key: str, max: int, window: int) -> bool:
    """Whether `key` has reached `max` events in `window` seconds. Records nothing."""
    now = time.monotonic()
    _sweep(now)
    return len(_live_times(bucket, key, window, now)) >= max


def record(bucket: str, key: str, window: int) -> None:
    """Count an event against `key` whether or not it is over the limit."""
    now = time.monotonic()
    _sweep(now)
    _record(bucket, key, window, now)


def clear(bucket: str, key: str) -> None:
    _entries.pop((bucket, key), None)


def hit(bucket: str, key: str, max: int, window: int) -> bool:
    """Count an event against `key` and return False if it is over the limit.
    Events refused for being over the limit are not counted."""
    return hit_all([Limit(bucket, key, max, window)])


def hit_all(limits: Sequence[Limit]) -> bool:
    """Count one event against every limit, or against none if any is already full,
    so a refused request doesn't use up the allowance of the limits it passed."""
    now = time.monotonic()
    _sweep(now)
    for limit in limits:
        if len(_live_times(limit.bucket, limit.key, limit.window, now)) >= limit.max:
            return False
    for limit in limits:
        _record(limit.bucket, limit.key, limit.window, now)
    return True
