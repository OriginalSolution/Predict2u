"""Strategy records are committed (HANDOFF 5.13), the run-once gate, and master / Code of the Day sources."""
import datetime as dt
import importlib.util
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "engine" / "vendor"))
import master_pipeline as mp  # noqa: E402
import strategy_lib as lib  # noqa: E402
import strategy_master as sm  # noqa: E402
import sure80_reverse as sr  # noqa: E402

DAY = "2026-12-04"


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


# ------------------------------------------------------------------ records are tracked
needs_git = pytest.mark.skipif(shutil.which("git") is None or not (ROOT / ".git").exists(), reason="needs a git checkout")


@needs_git
def test_strategy_records_and_usage_are_not_gitignored():
    paths = [f"engine/data/strategy-codes/{k}/{DAY}.json" for k in (*sr.ALL_KINDS, "gg", "nysm", "nt", "hs15", "master", "pipeline")]
    paths.append(f"engine/data/strategy-usage/{DAY}.json")
    out = subprocess.run(["git", "-C", str(ROOT), "check-ignore", *paths], capture_output=True, text=True)
    assert out.stdout.strip() == "", f"still ignored:\n{out.stdout}"   # check-ignore prints only ignored paths
    # the other date-named files stay ignored
    stray = subprocess.run(["git", "-C", str(ROOT), "check-ignore", "-q", f"engine/data/{DAY}.json"])
    assert stray.returncode == 0


def test_stage_helper_adds_each_existing_path_and_never_fails(tmp_path):
    repo = tmp_path / "r"
    (repo / "engine/data/strategy-codes/ttw").mkdir(parents=True)
    (repo / "engine/data/strategy-usage").mkdir(parents=True)
    shutil.copy(ROOT / "engine/data/.gitignore", repo / "engine/data/.gitignore")
    (repo / "engine/data/strategy-codes/ttw" / f"{DAY}.json").write_text("{}")
    (repo / "engine/data/strategy-usage" / f"{DAY}.json").write_text("{}")
    (repo / "high_odds.json").write_text("{}")
    subprocess.run(["git", "init", "-q"], cwd=repo, check=True)
    helper = ROOT / ".github/scripts/p2u_stage.sh"
    run = subprocess.run(["bash", str(helper), "high_odds.json", "engine/data/strategy-codes/ah1",
                          "engine/data/strategy-codes/ttw", "engine/data/strategy-usage"], cwd=repo, capture_output=True, text=True)
    assert run.returncode == 0
    staged = subprocess.run(["git", "diff", "--cached", "--name-only"], cwd=repo, capture_output=True, text=True).stdout.split()
    # a missing path (ah1 wrote no record) no longer aborts the others
    assert sorted(staged) == sorted(["high_odds.json", f"engine/data/strategy-codes/ttw/{DAY}.json",
                                     f"engine/data/strategy-usage/{DAY}.json"])


STRATEGY_WORKFLOWS = {
    "engine-sure80.yml": [f"engine/data/strategy-codes/{k}" for k in sr.ALL_KINDS],
    "engine-gg.yml": ["engine/data/strategy-codes/gg"],
    "engine-nysm.yml": ["engine/data/strategy-codes/nysm"],
    "engine-nt-tomorrow.yml": ["engine/data/strategy-codes/nt"],
    "engine-hs-goals.yml": ["engine/data/strategy-codes/hs15"],
    "engine-strategy-master.yml": ["engine/data/strategy-codes/master"],
    "engine-master-pipeline.yml": ["engine/data/strategy-codes/pipeline"],
}


def test_every_strategy_workflow_stages_its_records_with_the_helper():
    assert (ROOT / ".github/scripts/p2u_stage.sh").exists()
    for name, wanted in STRATEGY_WORKFLOWS.items():
        text = (ROOT / ".github/workflows" / name).read_text()
        line = next((ln for ln in text.splitlines() if "p2u_stage.sh" in ln), None)
        assert line, f"{name} must stage with p2u_stage.sh"
        for path in wanted:
            assert path in line, f"{name} does not stage {path}"
        if name != "engine-master-pipeline.yml":
            assert "engine/data/strategy-usage" in line, f"{name} must also stage strategy-usage"
        assert not re.search(r"git add -- [^\n]*engine/data/strategy-(codes|usage)[^\n]*\|\| true", text), \
            f"{name} still uses the all-or-nothing `git add -- ... || true`"
        assert "p2u_push.sh" in text


def test_push_retries_and_check_rules_guard_exists():
    push = (ROOT / ".github/scripts/p2u_push.sh").read_text()
    assert "for i in 1 2 3 4 5" in push and "rebase" in push
    rules = (ROOT / "engine/check_rules.py").read_text()
    assert "p2u_stage.sh" in rules and "strategy-usage" in rules


# ------------------------------------------------------------------ usage merge after a push race
def test_usage_union_merge_keeps_other_jobs_codes():
    m = load(".github/scripts/p2u_merge_live.py", "p2u_merge_live_usage")
    ours = {"date": DAY, "events": {"a": ["S1"], "b": ["S1", "S2"]}}
    theirs = {"date": DAY, "events": {"a": ["G1"], "c": ["G1"]}}
    out = m.merge_usage(ours, theirs)
    assert out["events"] == {"a": ["G1", "S1"], "c": ["G1"], "b": ["S1", "S2"]}
    assert m.merge_usage(ours, ours)["events"] == ours["events"]


# ------------------------------------------------------------------ the run-once gate
def fake_gate(monkeypatch, runs, jobs, event="workflow_dispatch"):
    g = load(".github/scripts/p2u_gate.py", "p2u_gate_t")
    monkeypatch.setenv("GITHUB_REPOSITORY", "o/r")
    monkeypatch.setenv("GITHUB_RUN_ID", "1000")
    monkeypatch.setenv("GITHUB_EVENT_NAME", event)
    seen = {}

    def gh(path):
        if path.endswith("/actions/runs/1000"):
            return {"workflow_id": 7}
        if "/workflows/7/runs" in path:
            seen["query"] = path
            since = re.search(r"created=%3E%3D([^&]+)", path).group(1)
            return {"workflow_runs": [r for r in runs if r["created_at"] >= since]}   # the API filters on created
        m = re.search(r"/runs/(\d+)/jobs", path)
        return {"jobs": jobs[int(m.group(1))]}
    monkeypatch.setattr(g, "gh", gh)
    return g, seen


def run_row(rid, created):
    return {"id": rid, "status": "completed", "display_title": "x", "html_url": f"u{rid}", "created_at": created}


def test_early_cron_run_no_longer_blocks_the_on_time_22_slot(monkeypatch):
    # 3 Dec: the cron run at 21:19 succeeded (it saw no fixtures) and the 22:00 run was skipped.
    now = dt.datetime(2026, 12, 3, 22, 0, 5, tzinfo=dt.timezone.utc)
    g, seen = fake_gate(monkeypatch, [run_row(900, "2026-12-03T21:19:41Z")], {900: [{"name": "sure80", "conclusion": "success"}]})
    ok, why = g.decide("22:00", "sure80", None, now=now)
    assert ok, why
    assert "created=%3E%3D2026-12-03T21:45:00Z" in seen["query"]


def test_same_slot_success_still_skips_the_duplicate(monkeypatch):
    now = dt.datetime(2026, 12, 4, 2, 40, tzinfo=dt.timezone.utc)   # a late cron duplicate
    g, _ = fake_gate(monkeypatch, [run_row(900, "2026-12-03T22:00:04Z")], {900: [{"name": "sure80", "conclusion": "success"}]}, event="schedule")
    ok, why = g.decide("22:00", "sure80", None, now=now)
    assert not ok and "already done" in why


def test_cron_run_far_before_the_slot_is_skipped_but_dispatch_is_not(monkeypatch):
    now = dt.datetime(2026, 12, 3, 21, 19, tzinfo=dt.timezone.utc)
    g, _ = fake_gate(monkeypatch, [], {}, event="schedule")
    ok, why = g.decide("22:00", "sure80", None, now=now)
    assert not ok and "too early" in why
    g, _ = fake_gate(monkeypatch, [], {}, event="workflow_dispatch")
    assert g.decide("22:00", "sure80", None, now=now)[0]


def test_explicit_window_keeps_the_old_behaviour(monkeypatch):
    now = dt.datetime(2026, 12, 3, 23, 20, tzinfo=dt.timezone.utc)
    g, _ = fake_gate(monkeypatch, [], {}, event="schedule")
    assert g.decide("23:15", "health", 1, now=now)[0]


# ------------------------------------------------------------------ Code of the Day sources
def leg(eid, sel="Over 1.5", market="18", odds=1.30, kickoff=f"{DAY}T15:00:00Z"):
    return {"eventId": eid, "marketId": market, "selection": sel, "odds": odds, "match": f"H{eid} v A{eid}", "kickoff": kickoff}


def write(repo, kind, payload):
    path = repo / "engine/data/strategy-codes" / kind / f"{DAY}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload))


def test_code_of_the_day_sources_follow_the_master_priority(tmp_path):
    assert sm.SOURCES == ("nt", "nysm", "gg", "form80", "mo25", "ah1", "hs15")
    assert mp.STRENGTH.index("form80") < mp.STRENGTH.index("mo25") < mp.STRENGTH.index("ah1") < mp.STRENGTH.index("hs15")
    assert sm.SOURCES.index("nt") < sm.SOURCES.index("nysm") < sm.SOURCES.index("gg") < sm.SOURCES.index("form80")
    assert sm.SOURCES.index("form80") < sm.SOURCES.index("mo25") < sm.SOURCES.index("ah1") < sm.SOURCES.index("hs15")


def test_code_of_the_day_collects_form80_mo25_ah1_and_high_scoring_legs(tmp_path):
    write(tmp_path, "nt", {"booked": {"code": "NT1"}, "legs": [leg("e1")], "qualifying": []})
    write(tmp_path, "form80", {"booked": [{"code": "F1", "n": 1}], "legs": [leg("e2", "Home", "1")], "qualifying": 3})
    write(tmp_path, "mo25", {"booked": [{"code": None, "reason": "x"}], "legs": [leg("e3")], "qualifying": 2})   # nothing booked
    write(tmp_path, "ah1", {"booked": [{"code": "A1"}, {"code": "A2"}], "legs": [leg("e4"), leg("e5")], "qualifying": 7})
    write(tmp_path, "hs15", {"booked": [{"code": "H1", "legs": [leg("e6")]}, {"code": "H2", "legs": [leg("e6"), leg("e7", "Over 2.5")]},
                                        {"code": None, "legs": []}]})
    ids = [x["eventId"] for x in sm.completed_legs(tmp_path, DAY)]
    assert ids == ["e1", "e2", "e4", "e5", "e6", "e6", "e7"]          # mo25 booked nothing, so none of its legs
    # a count in `qualifying` must not break the thin-day pool
    assert all(isinstance(x, dict) for x in sm.qualifying_legs(tmp_path, DAY))


def test_code_of_the_day_rules_still_hold_for_the_new_sources(tmp_path):
    legs = [leg("e1", "Yes", "29", 1.45), leg("e1", "Over 1.5", "18", 1.25),      # earlier source wins the match
            leg("e2", "Home", "1", 1.30),
            leg("e3", "Over 1.5", "18", 1.25),                                    # already on 2 codes
            leg("e4", "No", "29", 1.30)]                                          # NG never kept
    legs[4]["outcomeId"] = "76"
    usage = {"e3": ["A", "B"]}
    chosen = sm.choose(legs, usage)
    assert [x["eventId"] for x in chosen] == ["e1", "e2"]
    assert chosen[0]["selection"] == "Yes"
    many = [leg(f"x{i}", "Over 1.5", "18", 1.25) for i in range(16)]
    packed, why = lib.pack_slip(sm.choose(many, {}))
    assert why is None and lib.product(x["odds"] for x in packed) >= 25
    short = [leg(f"y{i}", "Over 1.5", "18", 1.20) for i in range(5)]
    assert lib.pack_slip(sm.choose(short, {}))[0] == []                           # 25-odds floor, no padding


def test_code_of_the_day_leg_guard_runs_on_the_new_sources():
    # pack_slip / book_confirmed run leg_guard.enforce last, whatever strategy a leg came from
    src = (ROOT / "engine/vendor/strategy_lib.py").read_text()
    assert re.search(r"def pack_slip.*?leg_guard\(\)\.enforce", src, re.S)
    assert "leg_guard().enforce" in (ROOT / "engine/vendor/sure80_reverse.py").read_text()


# ------------------------------------------------------------------ master pipeline sources
def test_master_pool_reads_form80_mo25_ah1_and_high_scoring_records(tmp_path):
    (tmp_path / "high_odds.json").write_text(json.dumps({"slips": [
        {"code": "S80", "origin": "strategy-sure80", "book": "sportybet", "legs": [dict(leg("e1"), date=DAY)]}]}))
    write(tmp_path, "form80", {"booked": [{"code": "F1", "n": 1}], "legs": [dict(leg("e2"), date=DAY)]})
    write(tmp_path, "mo25", {"booked": [{"code": "M1", "n": 1}], "legs": [dict(leg("e3", "Over 2.5"), date=DAY)]})
    write(tmp_path, "ah1", {"booked": [{"code": "A1", "n": 1}], "legs": [dict(leg("e4"), date=DAY)]})
    write(tmp_path, "hs15", {"booked": [{"code": "H1", "legs": [dict(leg("e5"), date=DAY)]}]})
    write(tmp_path, "pipeline", {"booked": [{"code": "P1", "legs": [dict(leg("e9"), date=DAY)]}]})   # own output: skipped
    slips = mp.day_slips(tmp_path, DAY)
    assert {s["code"] for s in slips} == {"S80", "F1", "M1", "A1", "H1"}
    pool, log = mp.build_pool(slips, DAY)
    assert {x["eventId"] for x in pool} == {"e1", "e2", "e3", "e4", "e5"}


def test_master_pool_priority_on_a_clash_matches_the_documented_order():
    s = mp.STRENGTH
    assert s[:6] == ["sure80", "nt", "nysm-conservative", "nysm-main", "nysm-ts2", "gg"]
    assert s.index("gg") < s.index("rev-u45") < s.index("rev-u45-draw") < s.index("ttw") < s.index("form80")
    assert s.index("form80") < s.index("mo25") < s.index("ah1") < s.index("hs15")
    slips = [{"code": "H1", "origin": "strategy-hs15", "legs": [dict(leg("m1", "Over 2.5"), date=DAY)]},
             {"code": "A1", "origin": "strategy-ah1", "legs": [dict(leg("m1", "Home", "1"), date=DAY)]},
             {"code": "F1", "origin": "strategy-form80", "legs": [dict(leg("m1", "Home", "1", 1.2), date=DAY)]}]
    pool, log = mp.build_pool(slips, DAY)
    assert [x["sourceCode"] for x in pool] == ["F1"] and log["clashes"] == 1 and log["dupes"] == 1
