import pytest

from app.maintenance import JobFailed
from app.maintenance import __main__ as entrypoint


def _lines(capsys):
    """The printed summary lines, without their timestamps."""
    return [line.split(" UTC ")[1] for line in capsys.readouterr().out.splitlines()]


@pytest.fixture
def jobs(monkeypatch):
    """Replace the jobs with ``first``, ``second``, and ``third``, which record
    their runs. Put an exception in ``errors`` to make one raise it."""
    ran = []
    errors = {}

    def job(name):
        async def run(session_scope):
            ran.append(name)
            if name in errors:
                raise errors[name]
            return "done"

        return run

    monkeypatch.setattr(
        entrypoint, "JOBS", {name: job(name) for name in ("first", "second", "third")}
    )
    return ran, errors


class TestRun:
    @pytest.mark.parametrize(
        "error, line, logged",
        [
            (RuntimeError("boom"), "first: FAILED", True),
            # The job has logged the cause itself.
            (JobFailed("half done"), "first: half done", False),
        ],
        ids=["unexpected", "partial"],
    )
    async def test_a_failed_job_leaves_the_others_running(
        self, jobs, capsys, maintenance_log, error, line, logged
    ):
        ran, errors = jobs
        errors["first"] = error

        status = await entrypoint.run(None, entrypoint.parse_args([]))

        assert status == 1
        assert ran == ["first", "second", "third"]
        assert _lines(capsys) == [line, "second: done", "third: done"]
        assert ("first failed" in maintenance_log.text) == logged

    async def test_runs_only_the_named_jobs_in_registry_order(self, jobs, capsys):
        ran, _ = jobs

        status = await entrypoint.run(None, entrypoint.parse_args(["third", "second"]))

        assert status == 0
        assert ran == ["second", "third"]

    async def test_runs_every_real_job(self, session_scope, capsys):
        status = await entrypoint.run(session_scope)

        assert status == 0
        assert _lines(capsys) == [
            "forum_recount: thread post counts: 0 corrected, forum counts: 0 corrected",
            "autocomplete_recount: 0 corrected, 0 added, 0 removed",
        ]


def test_an_unknown_job_name_is_refused(capsys):
    with pytest.raises(SystemExit) as exit:
        entrypoint.parse_args(["forum_recount", "nope"])

    assert exit.value.code == 2
    error = capsys.readouterr().err
    assert "nope" in error
    assert "autocomplete_recount" in error
