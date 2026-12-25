"""In-memory sliding-window rate limiter.

Production path: replace the dict store with Redis (INCR + EXPIRE per
bucket key, or a Lua sliding-window script) so limits are shared across
replicas. The interface (check(bucket, key)) stays the same.
"""
import os, time
from collections import defaultdict, deque
from fastapi import HTTPException, Request

_store: dict[str, deque] = defaultdict(deque)

def _limit(bucket: str) -> int:
    if bucket == "auth":
        return int(os.getenv("RATE_LIMIT_AUTH_PER_MIN", "30"))
    return int(os.getenv("RATE_LIMIT_GENERATE_PER_MIN", "60"))

def check_rate_limit(bucket: str, request: Request):
    limit = _limit(bucket)
    if limit <= 0:
        return
    ip = request.client.host if request.client else "unknown"
    key = f"{bucket}:{ip}"
    now = time.monotonic()
    window = _store[key]
    while window and window[0] <= now - 60:
        window.popleft()
    if len(window) >= limit:
        raise HTTPException(status_code=429, detail=f"Rate limit exceeded for {bucket}. Try again in a minute.")
    window.append(now)

def clear_rate_limits():
    _store.clear()
