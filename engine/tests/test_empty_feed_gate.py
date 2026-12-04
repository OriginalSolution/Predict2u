"""A strategy run that sees 0 fixtures must not count as success (HANDOFF 5.14)."""
import datetime as dt
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "engine" / "vendor"), str(ROOT / "engine"), str(ROOT)]

import strategy_lib as lib  # noqa: E402
import sure80_reverse as sure80  # noqa: E402


DAY = dt.date(2030, 1, 2)


def test_require_fixtures_passes_when_the_feed_has_rows():
    lib.require_fixtures(3, DAY, "sure80")
    lib.require_fixtures(0, DAY, "sure80", dry_run=True)  # dry / health check stays green


def test_require_fixtures_exits_nonzero_on_an_empty_feed():
    with pytest.raises(SystemExit) as err:
        lib.require_fixtures(0, DAY, "sure80")
    assert err.value.code == lib.EMPTY_FEED == 2


def test_sure80_main_fails_when_the_upcoming_feed_is_empty(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(lib, "fetch_upcoming", lambda *_a, **_k: [])
    monkeypatch.setattr(lib, "book_confirmed", lambda *_a, **_k: (_ for _ in ()).throw(AssertionError("must not book")))
    with pytest.raises(SystemExit) as err:
        sure80.main(["--date", DAY.isoformat(), "--repo", str(tmp_path)])
    assert err.value.code == 2
    # the run still prints the usual seen: 0 summary before exiting
    out = capsys.readouterr().out
    assert '"seen": 0' in out


def test_dry_run_does_not_fail_the_job_on_an_empty_feed(monkeypatch, tmp_path):
    monkeypatch.setattr(lib, "fetch_upcoming", lambda *_a, **_k: [])
    assert sure80.main(["--date", DAY.isoformat(), "--dry-run", "--repo", str(tmp_path)]) == 0


def test_failed_empty_feed_run_does_not_block_the_gate():
    """The gate already ignores failed runs; this locks the contract the watchdog relies on."""
    src = (ROOT / ".github" / "scripts" / "p2u_gate.py").read_text()
    assert 'j.get("conclusion") == "success"' in src
    assert "failed run never blocks" in src.lower() or "A failed" in (ROOT / "HANDOFF.md").read_text()


def test_gated_strategy_mains_call_require_fixtures():
    mapping = {
        "sure80_reverse.py": "sure80",
        "gg_strategy.py": "gg",
        "nysm_v2.py": "nysm",
        "nt_tomorrow.py": "nt",
        "hs_goals.py": "hs15",
        "master_pipeline.py": "pipeline",
    }
    for name, job in mapping.items():
        text = (ROOT / "engine" / "vendor" / name).read_text()
        assert "require_fixtures(" in text, f"{name} must fail the job when seen is 0"
        assert f'"{job}"' in text.split("require_fixtures")[1][:400]
