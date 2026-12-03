"""Busy-day match-cap relief and fair 22:00 order (HANDOFF 5.12)."""
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
VENDOR = ROOT / "engine" / "vendor"
sys.path.insert(0, str(VENDOR))
import busy_day as bd  # noqa: E402
import night_trio as t  # noqa: E402
import strategy_lib as lib  # noqa: E402
import sure80_reverse as sr  # noqa: E402
import ah1_fav as ah  # noqa: E402

# Reuse fixture helpers from the existing strategy tests.
from test_night_trio import odds as trio_odds, g  # noqa: E402
from test_ah1_fav import odds as ah_odds, rows_for, BASE, STRONG_2P, MIDDLE  # noqa: E402


@pytest.fixture(autouse=True)
def _isolate(tmp_path, monkeypatch):
    monkeypatch.setenv("P2U_BUSY_LOG_DIR", str(tmp_path / "busy-day"))
    monkeypatch.delenv("P2U_BUSY_THRESHOLD", raising=False)
    monkeypatch.delenv("P2U_BUSY_FILTER", raising=False)
    monkeypatch.delenv("P2U_BUSY_CAP_RELIEF", raising=False)
    monkeypatch.delenv("P2U_BUSY_MATCH_CAP", raising=False)
    monkeypatch.setattr(bd, "_CFG", None)
    yield


def test_all_kinds_fair_order():
    assert sr.ALL_KINDS == ("sure80", "form80", "mo25", "ah1", "ttw", "rev-u45", "rev-u45-draw")
    assert set(sr.ALL_KINDS) == set(sr.KINDS + t.KINDS + ah.KINDS)
    assert sr.ALL_KINDS[0] == "sure80"
    assert sr.ALL_KINDS.index("form80") < sr.ALL_KINDS.index("ttw")
    assert sr.ALL_KINDS.index("mo25") < sr.ALL_KINDS.index("rev-u45")
    assert sr.ALL_KINDS.index("ah1") < sr.ALL_KINDS.index("rev-u45-draw")
    wf = (ROOT / ".github/workflows/engine-sure80.yml").read_text()
    assert "HANDOFF 5.12" in wf
    handoff = (ROOT / "HANDOFF.md").read_text()
    assert "### 5.12 Fair 22:00 order and busy-day match-cap relief" in handoff


def test_match_cap_busy_day_is_3_for_scarce_strategies():
    for kind in ("form80", "mo25", "ah1"):
        assert bd.match_cap(kind, busy=True) == 3
        assert lib.event_cap(kind, busy=True) == 3


def test_match_cap_normal_day_is_2():
    for kind in ("form80", "mo25", "ah1", "sure80", "ttw", "rev-u45", "rev-u45-draw"):
        assert bd.match_cap(kind, busy=False) == 2
        assert lib.event_cap(kind, busy=False) == 2
    # no day and no busy flag -> default 2 even for the scarce three
    assert bd.match_cap("form80") == 2


def test_match_cap_other_strategies_stay_at_2_on_busy_day():
    for kind in ("sure80", "ttw", "rev-u45", "rev-u45-draw", "gg", "hs15", None):
        assert bd.match_cap(kind, busy=True) == 2


def test_relief_disabled_by_env(monkeypatch):
    monkeypatch.setenv("P2U_BUSY_CAP_RELIEF", "0")
    monkeypatch.setattr(bd, "_CFG", None)
    assert bd.cap_relief_enabled() is False
    assert bd.match_cap("form80", busy=True) == 2
    assert lib.event_cap("mo25", busy=True) == 2


def test_match_cap_env_override(monkeypatch):
    monkeypatch.setenv("P2U_BUSY_MATCH_CAP", "4")
    monkeypatch.setattr(bd, "_CFG", None)
    assert bd.match_cap("ah1", busy=True) == 4
    assert bd.match_cap("ttw", busy=True) == 2


def test_claimable_busy_relief_vs_normal_and_other_kinds():
    usage = {"e1": ["hs15", "sure80"]}
    legs = [{"eventId": "e1", "odds": 1.3}]
    kept, capped, limit = lib.claimable(usage, legs, "form80", busy=True)
    assert limit == 3 and kept == legs and capped == 0
    kept, capped, limit = lib.claimable(usage, legs, "form80", busy=False)
    assert limit == 2 and kept == [] and capped == 1
    kept, capped, limit = lib.claimable(usage, legs, "ttw", busy=True)
    assert limit == 2 and kept == [] and capped == 1


def test_fair_order_gives_scarce_first_claim_on_busy_day():
    # One match already on a High-Scoring code. Walking ALL_KINDS, sure80 takes
    # the second slot and form80 the third; later strategies (including mo25/ah1
    # at cap 3, and ttw/Reverse at cap 2) are blocked.
    usage = {"A": ["hs15"]}
    wanted = {k: [{"eventId": "A", "odds": 1.3}] for k in sr.ALL_KINDS}
    taken = []
    for kind in sr.ALL_KINDS:
        kept, _, limit = lib.claimable(usage, wanted[kind], kind, busy=True)
        if kept:
            assert lib.take(usage, "A", f"dry-{kind}", limit)
            taken.append(kind)
    assert taken == ["sure80", "form80"]
    assert usage["A"] == ["hs15", "dry-sure80", "dry-form80"]


def test_quiet_day_booking_stays_at_cap_2():
    usage = {"A": ["hs15"]}
    taken = []
    for kind in sr.ALL_KINDS:
        kept, _, limit = lib.claimable(usage, [{"eventId": "A", "odds": 1.3}], kind, busy=False)
        if kept:
            assert lib.take(usage, "A", f"dry-{kind}", limit)
            taken.append(kind)
    assert taken == ["sure80"]
    assert usage["A"] == ["hs15", "dry-sure80"]


def _trio_rows():
    rows = []
    for eid, o in (
        ("1", trio_odds(home=1.40, draw=4.5, away=7.0, h_o25=1.9, o25=1.45)),
        ("2", trio_odds(home=1.30, draw=5.0, away=9.0, o25=1.40)),
        ("3", trio_odds(home=1.20, draw=6.0, away=12.0, o25=1.30)),
    ):
        o.update({sr.O["o25"]: o.get(t.K["o25"], [1.5, "x"])})
        ev = {
            "eventId": eid,
            "homeTeamName": "H" + eid,
            "awayTeamName": "A" + eid,
            "estimateStartTime": 2000000000000,
            "sport": {"category": {"name": "Germany", "tournament": {"name": "Oberliga"}}},
        }
        rows.append({"eventId": eid, "event": ev, "league": "Germany - Oberliga", "odds": o})
    return rows


def test_select_form80_and_mo25_take_third_slot_only_on_busy_day(monkeypatch):
    rows = _trio_rows()
    sig = t.form_signal(g(8, 1, 1))
    monkeypatch.setattr(t, "fetch", lambda r, c: {"form": (sig, None), "table": None, "level": 5, "sid": None})
    usage = {"3": ["A", "B"]}
    busy = t.select(rows, {}, usage, lambda *a: (None, 0), sr.make_leg, busy=True)
    assert {x["eventId"] for x in busy["form80"]["legs"]} == {"1", "2", "3"}
    assert "3" in {x["eventId"] for x in busy["mo25"]["legs"]}
    assert "3" not in {x["eventId"] for x in busy["ttw"]["legs"]}
    assert busy["ttw"]["removed"]["already on 2 codes"] == 1
    quiet = t.select(rows, {}, usage, lambda *a: (None, 0), sr.make_leg, busy=False)
    assert {x["eventId"] for x in quiet["form80"]["legs"]} == {"1", "2"}
    assert quiet["form80"]["removed"]["already on 2 codes"] == 1
    assert quiet["mo25"]["removed"]["already on 2 codes"] == 1


def test_select_ah1_takes_third_slot_only_on_busy_day(monkeypatch):
    rows = rows_for([
        (1, ah_odds(ah_h=1.4, **BASE)),
        (3, ah_odds(ah_h=1.3, **BASE)),
    ])
    monkeypatch.setattr(ah, "fetch", lambda row, cache: {"last": (STRONG_2P, MIDDLE), "gpg": (2.0, 1.0), "table": None})
    monkeypatch.setattr(ah, "with_ah", lambda row, cache: row["odds"])
    usage = {"sr:match:3": ["X", "Y"]}
    busy = ah.select(rows, {}, usage, sr.make_leg, busy=True)["ah1"]
    assert [leg["eventId"] for leg in busy["legs"]] == ["sr:match:3", "sr:match:1"]
    quiet = ah.select(rows, {}, usage, sr.make_leg, busy=False)["ah1"]
    assert [leg["eventId"] for leg in quiet["legs"]] == ["sr:match:1"]
    assert quiet["removed"]["already on 2 codes"] == 1
