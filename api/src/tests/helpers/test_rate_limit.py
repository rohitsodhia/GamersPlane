import pytest

from app.helpers import rate_limit
from app.helpers.rate_limit import Limit


@pytest.fixture
def clock(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(rate_limit.time, "monotonic", lambda: now[0])
    return now


class TestHit:
    def test_blocks_after_max_and_expires_with_the_window(self, clock):
        for _ in range(3):
            assert rate_limit.hit("b", "k", 3, 60)
        assert not rate_limit.hit("b", "k", 3, 60)

        clock[0] += 61

        assert rate_limit.hit("b", "k", 3, 60)

    def test_refused_hits_are_not_counted(self, clock):
        for _ in range(3):
            rate_limit.hit("b", "k", 3, 60)
        clock[0] += 30
        assert not rate_limit.hit("b", "k", 3, 60)

        # Only the first three count, so the window ends 60s after them
        clock[0] += 31

        assert rate_limit.hit("b", "k", 3, 60)

    def test_buckets_and_keys_do_not_collide(self):
        assert rate_limit.hit("a", "k", 1, 60)
        assert not rate_limit.hit("a", "k", 1, 60)

        assert rate_limit.hit("b", "k", 1, 60)
        assert rate_limit.hit("a", "other", 1, 60)


class TestHitAll:
    def test_one_full_limit_refuses_without_counting_against_the_others(self):
        assert rate_limit.hit("by_email", "e", 1, 60)

        assert not rate_limit.hit_all(
            [Limit("by_ip", "ip", 5, 60), Limit("by_email", "e", 1, 60)]
        )

        assert not rate_limit.is_limited("by_ip", "ip", 1, 60)

    def test_counts_against_every_limit_when_all_have_room(self):
        assert rate_limit.hit_all(
            [Limit("by_ip", "ip", 1, 60), Limit("by_email", "e", 1, 60)]
        )

        assert rate_limit.is_limited("by_ip", "ip", 1, 60)
        assert rate_limit.is_limited("by_email", "e", 1, 60)


class TestFailureCounting:
    def test_is_limited_records_nothing(self):
        for _ in range(10):
            assert not rate_limit.is_limited("login", "k", 2, 60)

    def test_record_counts_until_limited_then_clear_resets(self):
        rate_limit.record("login", "k", 60)
        assert not rate_limit.is_limited("login", "k", 2, 60)
        rate_limit.record("login", "k", 60)
        assert rate_limit.is_limited("login", "k", 2, 60)

        rate_limit.clear("login", "k")

        assert not rate_limit.is_limited("login", "k", 2, 60)


class TestSweep:
    def test_idle_keys_are_dropped_without_being_touched_again(self, clock):
        rate_limit.hit("b", "idle", 1, 60)
        clock[0] += rate_limit.SWEEP_INTERVAL_SECONDS + 61

        rate_limit.hit("b", "other", 1, 60)

        assert ("b", "idle") not in rate_limit._entries
