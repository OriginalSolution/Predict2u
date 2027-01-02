# Predict2u — hand-off note

Last updated: 14 Nov 2026 (Africa/Accra, UTC+0 — every time in this file is GMT/Accra = UTC).
Written so a person or bot who knows nothing about the project can pick it up.

> **This repository is PUBLIC.** Never commit a password, API key, token, card number, bank detail or
> company registration/tax number. Secrets are listed below by **name** and **where they live** only.
> Personal details that are not here are in **the owner's vault** (Grok Bot vault of the owner, Riddim Boss).

---

## 1. What Predict2u is

- **predict2u.com** — a football tips site: daily bankers, picks, high-odds slips, Hot Picks, favourites by
  league, results/record. Visitors copy **booking codes** (shared bet slips) for SportyBet, Football.com,
  MSport, Betika and BetPawa (Ghana). It is a **tips site, not a gaming/betting operator**: it never takes bets.
- Hosted on **GitHub Pages** from `main` of `OriginalSolution/Predict2u` (root `/`, custom domain via `CNAME`
  = `predict2u.com`). Every commit to `main` deploys (`pages-build-deployment`).
- Content is produced by the **engine** (`engine/`, Python) running in **GitHub Actions** on a fixed daily
  schedule. It collects fixtures, applies the rules (`engine/RULES.md`), books codes on the bookmakers' public
  no-login share endpoints, publishes JSON files the site reads, and settles results.
- Owner: **Riddim Boss** (time zone Africa/Accra).

### Current state (14 Nov 2026)
- Site up, all data feeds fresh, **free mode ON** (every code free to visitors).
- Engine books and publishes on its own every day. A **booking watchdog** catches up missed or failed
  booking jobs, so no assistant or human is needed (PR #30).
- Payments: relay is live with **Paystack TEST keys** (Medit USA LTD). Paystack **activation for the Predict2u
  business (2091346) is pending review**. Paystack asked for "Registered Business" plus a Gaming Commission
  letter, and the owner replied on 14 Nov that Predict2u is a tips site, not gaming. The paywall stays off
  until Paystack is approved and on live keys.
- Open health items: see §9.

---

## 2. Standing rules from the owner (follow these)

1. **Codes stay free until Paystack is approved AND the relay is on live keys** ("Keep Predict2u codes free
   until Paystack is live"). Don't publish locked slips. Don't flip free mode off without the owner's yes.
2. **Booking is autonomous.** Booking jobs, reruns and catch-ups need **no approval**, but **never
   double-book** (check published data and gates first; the watchdog already does this).
3. **Merge Predict2u PRs without asking** ("Dont ask me again to merge something always merge").
4. **Payments need the owner's explicit yes in chat:** spending money, Paystack authorization, switching
   payments to live, turning off free mode. An agent's approval never counts, only the owner's own words.
5. `high_odds.json` must stay **compact one-line JSON**.
6. Never reveal secret values; give names and storage paths only.
7. Don't re-enable the hand-disabled workflows (§5.4) unless the owner says so.
8. Payment reports go **only** to `meditusa2023@gmail.com`.

---

## 3. Repositories (GitHub org/account `OriginalSolution`, formerly `riddimbossy-prog`)

| Repo | Visibility | Default branch | What it is | Deploy |
|---|---|---|---|---|
| [`Predict2u`](https://github.com/OriginalSolution/Predict2u) | **PUBLIC** | `main` | Site (static HTML/JS/JSON) + engine (`engine/`) + all workflows | GitHub Pages from `main` → https://predict2u.com |
| [`p2u-relay`](https://github.com/OriginalSolution/p2u-relay) | PUBLIC | `main` | Node payment/unlock relay (`server.js`, `persist.js`, `render.yaml`, admin page) | Render web service, auto-deploy on commit to `main` |
| [`Predict2u-live`](https://github.com/OriginalSolution/Predict2u-live) | PUBLIC | `main` | Live-scores redesign (Vite/TS app: purple match cards, board, bankers, public proof). Has no relay URL and no workflows | Not deployed by any workflow; no Pages site |

Other branches in `Predict2u` (`cursor/*`, `engine/*`, `feature/*`, `fix/*`, `nerdytips-strategies`,
`selfheal-watchdog`, `handoff-doc`) are old work branches; their PRs are merged except **PR #1**
("Add market profile intelligence to Team Intelligence", open since Aug 2026, never merged).

**PRs #9, #10, #11:** the owner's earlier rule said "don't merge #9/#10/#11 without his yes". On GitHub all
three already show as **MERGED** (#9 nightly clearing of unusable codes, #10 daily publish KeyError fix,
#11 rebase-autostash fix for the refresh workflows). Nothing to do; don't revert them without the owner's yes.

Recent PRs worth reading for context: #16 (paywall for >25 odds), #18 (on-time ticker and gates), #21 (health
check), #25 (free mode), #26 (new relay URL), #27 (favourites restore), #28 (night jobs and ticker reload),
#29 (Hot Picks fix), #30 (booking watchdog and monitor).

---

## 4. How the site gets its data

The site reads these files from the repo root (written only by the engine):

| File | Content | Written by |
|---|---|---|
| `home-picks.json` | Home page: picks, slips, `homeCode` (home code + `dayMasters` = favourites day-master codes for today/tomorrow), favourites by league | daily, shield, morning, fav-leagues, strategies, settle |
| `picks.json`, `picks-history.json`, `record.json` | Picks and track record | daily, settle |
| `high_odds.json` (**one line**) | High odds / Bets For The Day / master / GG / NYSM / NT slips | strategies, morning, GG, NYSM, NT, strategy-master |
| `hot-picks.json` | Hot Picks (SportyBet Code Hub scan), M1/M2, Safest | daily (Hot Picks), m1m2, Hot Picks catch-up |
| `fav-leagues.json` | Favourites-by-league backup used by `engine/fav_guard.py` | fav-leagues |
| `fixtures.js`, `sportybet-odds.js`, `current-data.js` | Fixtures and odds | sportybet-odds |

`current-data.js` is the public rolling bundle (board, engines, league DNA, scorecards). `build-public-data.js` must keep it **well under 9 MB** (`release-gate-v264.js`). The generator window is this week's Monday (or yesterday, if earlier — e.g. on Monday) through today+7. Past rows in that window are lean fixtures for the date strip; older stale dates are dropped. Null fields, duplicate `sportyEventId`, odds aliases and reconstructable peer-evidence `line` text are stripped (aliases are restored by a hydrator in the same file). The builder fails if the file would still exceed 9 MB.

| `news-hub.json`, `live-scores.json` | News hub and live scores snapshot | engine-refresh |
| `dead-codes.json`, `health.json` | Codes hidden because they no longer load; health status | health check |
| `locked.enc.json` | Encrypted store of premium codes (paid mode only) | engine (`engine/premium.py`) |

### Booking
- `engine/bookers.py` posts to the bookmakers' **public no-login share endpoints**: **SportyBet**, **Football.com**
  (same platform, reuses the SportyBet code), **MSport**, **Betika**, **BetPawa** (`engine/bp_book.py`).
  **Betway is skipped** (needs a logged-in account). No bookmaker passwords are used.
- Since PR #30 each call retries network failures with backoff, and a book that is down gets one try per call
  (circuit breaker).
- **NYSM** books SportyBet only and only slips with combined odds ≥ 25, so an NYSM run that books nothing is normal.
  GG and NT can also legitimately book nothing on a day with no qualifying games.

### Free / paid switch
- `p2u-free-mode.js`: `window.P2U_FREE_CODES = true;` = free mode (now). The engine reads the same line
  (`engine/premium.py free_mode()`). `false` = paywall (`p2u-paywall-v3xx.js` via the relay) and engine sealing
  of codes with odds > 25 come back. Keep the exact format `P2U_FREE_CODES = true;`.

---

## 5. GitHub Actions (all in `Predict2u/.github/workflows/`)

### 5.1 The on-time scheduler (ticker)
GitHub's own cron on this repo runs hours late or drops runs. So **`engine-ticker.yml`** runs
`.github/scripts/p2u_ticker.py`, which stays alive about 5h40m, checks the clock every minute, dispatches each
workflow at its slot (`SCHEDULE` list in that file, 15-minute grace), and then dispatches its own successor.
- It re-reads `SCHEDULE` from `main` whenever `main` moves, so a schedule edit takes effect within a minute.
- A ticker started on newer ticker code cancels the older one with no gap. Same-code tickers hand over within 4 min.
- Its own cron `7,37 * * * *` only restarts the chain if it breaks. The watchdog also restarts it.
- Each booking workflow still has its own GitHub cron as a late fallback.

**Run-once gates** — `.github/scripts/p2u_gate.py --at HH:MM --job <job>`: a run is skipped when, from 15 minutes
before the slot onward, an older run is still in flight or its real job already **succeeded**. A cron `schedule` run
that starts more than 15 minutes before the slot is skipped (the ticker owns the slot). A failed run never blocks a
retry. Manual `workflow_dispatch` with `force: true` (or `dry_run: true`) bypasses the gate. `--window-hours N`
(engine-health, several slots a day) keeps the old "N hours before to 18h after" window. Why: §5.13.

**Push** — `.github/scripts/p2u_push.sh main`: 5 attempts of fetch, `rebase --autostash` and push, with backoff.
After a rebase, `home-picks.json` is re-merged section by section (`p2u_merge_live.py`) so one job's stale copy
can't wipe sections another job published.

**fav_guard** — `engine/fav_guard.py` restores the favourites-by-league section from `fav-leagues.json` or git
history if any job emptied it. It runs after every engine job and never books.

### 5.2 Daily schedule (ticker slots, GMT = Accra)

| Time | Workflow | Books? | What |
|---|---|---|---|
| 06:00 | `engine-fav-leagues.yml` | yes | Favourites by league: stats and day-master codes for today and tomorrow |
| 06:00 | `engine-strategy-master.yml` | yes | Code of the Day from the night's strategy codes |
| 07:00 | `engine-morning.yml` | yes | SportyBet stats markets, one 1.20–1.60 pick per match, plus master slip |
| 07:30 | `engine-health.yml` | heal only | Post-run check of night/morning jobs |
| 18:00 | `engine-health.yml` | no | **Preflight**: compile/import every module, dry-run every strategy for tomorrow in a no-write sandbox, site checks |
| 21:00 | `engine-shield.yml` | yes | DC Shield Goals and AH −1 scan |
| 21:30 | `engine-hs-goals.yml` | yes | High-Scoring O1.5/O2.5 for the next day: Over 1.5 code, Over 2.5 code, master (Hot + Bankers tabs, §5.9) |
| 21:45 | `engine-m1m2.yml` | yes | M1/M2 and Safest market (Hot page) |
| 22:00 | `engine-sure80.yml` | yes | 80% Sure, then 80% Form, Match Over 2.5, AH -1 Favourite, then Team To Win, Reverse U4.5, Reverse U4.5 + Draw for the next day (SportyBet GH, §5.4, §5.6, §5.8, §5.12) |
| 22:00 | `engine-daily.yml` | yes | Daily collect, book, publish (home code, slips, **Hot Picks**, high odds, three strategies, Verzzify, daily master) |
| 22:30 | `engine-strategies.yml` | yes | Three-strategy High Odds and Verzzify Edge Banker |
| 22:45 | `engine-master-pipeline.yml` | yes | Master pipeline: next-day master codes rebuilt from the night's codes (§5.5) |
| 23:10 | `engine-gg.yml` | yes | GG / BTTS-Yes for the next Accra day (SportyBet) |
| 23:15 | `engine-health.yml` | heal only | Post-run check of the evening booking jobs |
| 23:30 | `engine-nysm.yml` | yes | NYSM decision tree v2 (SportyBet, odds ≥ 25 only) |
| 23:50 | `engine-nt-tomorrow.yml` | yes | NerdyTips Tomorrow (trust 5.0+, Agree only) |
| 01:45, every 2h at :15 | `engine-settle.yml` | no | Settle all codes, prune, rebuild record |
| every 3h at :19 | `sportybet-odds.yml` | no | SportyBet markets, odds, fixtures |
| hourly at :25 | `engine-refresh.yml` | no | News hub and live-scores snapshot |
| 06:15, 14:15, 22:15 | `engine-self-heal.yml` | no | Sync BUILD_VERSION/sw cache, share pages; reruns Site Quality checks; opens issue if still red |
| :10 and :40 hourly | `daymasters-guard.yml` | no | If today's favourites day-master codes are missing, dispatches the watchdog |
| :05 and :35 hourly | `engine-watchdog.yml` | catch-up | Booking watchdog (§5.3) |
| 01:17, 07:17, 13:17, 19:17 | `monitor.yml` | no | Self-healing monitor (§5.3) |
| 00:15 / 00:30 / 00:45 / 00:50 | `daily-picks-email`, `results-email`, `tracker-email`, `post-social` | no | Daily emails (`MAIL_*`) and Telegram post |
| Sun 18:00 | `weekly-digest.yml` | no | Weekly digest email (Resend + Supabase) |

Not scheduled: `engine-hot-picks.yml` (Hot Picks alone; dispatched by the watchdog), `engine-tests.yml` (unit tests
and pyflakes on PRs/pushes touching `engine/**`), `site-quality.yml` (PR/push site checks), `publish-image.yml`,
`odds-api-refresh.yml`.

### 5.3 Self-healing (runs with no assistant and no credits)
- **Booking watchdog** — `engine-watchdog.yml` + `.github/scripts/p2u_watchdog.py`
  ([workflow](https://github.com/OriginalSolution/Predict2u/actions/workflows/engine-watchdog.yml)).
  - **Triggers:** ticker at :05/:35, four GitHub crons, and the end of every booking workflow and of the ticker
    (`workflow_run`).
  - **What it checks:** for each product (favourites, Code of the Day, morning, shield, M1/M2, daily, Hot Picks,
    strategies, 80% Sure/Reverse U4.5, GG, NYSM, NT) it looks at the latest slot that is at least 20 min old and still bookable.
  - **What it does:** if a run is going, it waits. If the codes are published, it does nothing. Otherwise it
    re-dispatches the job, waiting 10/30/60 min between tries, max 3 tries per slot.
  - **No double booking:** if a run succeeded but its codes are missing, it is re-run with `force=true` at most
    once. Products that can legitimately book nothing (GG, NYSM, NT, shield, M1/M2, strategies, master) are only
    re-run when no run succeeded.
  - **Also:** restarts a dead ticker and re-enables engine workflows that GitHub disabled for 60-day inactivity
    (never hand-disabled ones). If it gives up, it opens one issue `[watchdog] Booking catch-up needs attention`
    (label `monitor`).
- **Monitor** — `monitor.yml` + `.github/monitor/` (`monitor.py`, `monitor_lib.py`, `checks.json`, `README.md`)
  ([workflow](https://github.com/OriginalSolution/Predict2u/actions/workflows/monitor.yml)).
  - **Checks:** predict2u.com, the high-odds page, the free-mode switch, the relay `/health`, feed freshness
    (`home-picks.json`, `hot-picks.json`, `high_odds.json`, `picks.json` ≤ 30h; `fixtures.js`,
    `sportybet-odds.js` ≤ 8h) and the HTTPS certificate.
  - **Issues:** one `monitor` issue per failing check, closed automatically when the check passes again.
  - **Safe fixes only:** a stale feed dispatches the watchdog. The relay redeploys only if the
    `RENDER_DEPLOY_HOOK` secret exists. Payment emails go to meditusa2023@gmail.com only if `GMAIL_APP_PASSWORD`
    exists.
  - **Never:** merges PRs, re-enables workflows, touches payments or free mode.
- **Health check** — `engine-health.yml` + `engine/health.py` (18:00 preflight; 23:15 and 07:30 post-run).
  It keeps one rolling issue (**#22**) and self-heals safe things: restarts the ticker, reruns refresh jobs,
  hides dead codes, restores favourites. Telegram alerts work only if `TELEGRAM_ALERT_CHAT_ID` is set (it is not).

### 5.4 Disabled workflows (disabled by hand — leave them off unless the owner says so)
`live-scores.yml` (Live Scores), `news-sync.yml` (Football News Sync), `future-fixtures.yml` (Fast All Games),
`fixture-snapshot.yml` (Fast Fixture Snapshot), plus `auto-picks-learning.yml`, `probe-markets.yml`, `probe-sot.yml`,
`settle-slips.yml`, `update-data.yml`, `update-scores.yml`. Their outside services are gone or replaced by the engine.

---


### 5.4 80% Sure + Reverse U4.5 (22:00, next day)
`engine-sure80.yml` → `engine/vendor/sure80_reverse.py` (tests: `engine/tests/test_sure80_reverse.py`). Strategy notes
from Betting Strategies (NerdyTips), 19 Nov 2026. Books SportyBet GH share codes for three strategies, for matches that kick
off the next GMT day; ticker slot 22:00, gate `--at 22:00 --job sure80`, watchdog key `sure80-reverse`, concurrency
`predict2u-strategy-night`. Dry run: dispatch with `dry_run=true` or `python engine/vendor/sure80_reverse.py --dry-run [--date D] [--only sure80]`.
- **Common:** no NG; ≤25 legs per code, ≥25 combined odds per code, ≤2 codes (50 legs) per strategy; never padded;
  a match on ≤2 codes overall (shared `engine/data/strategy-usage/`; on a busy day form80/mo25/ah1 may use a third slot, §5.12); no-login share + read-back (`strategy_lib.book_confirmed`).
  Records: `engine/data/strategy-codes/{sure80,rev-u45,rev-u45-draw}/<day>.json`; cards go to `high_odds.json`
  (free mode keeps them public).
- **80% Sure (`sure80`):** legs 1.20–1.45; team O0.5, O1.5/O2.5, U3.5/U4.5/U5.5, win, DNB; no DC/NG/GG. Data estimate
  >80% = mean of home-side, away-side and H2H (≥3 meetings) hit rates over each team's last 10 results, every source
  ≥70%. Win/DNB also need a shared table with the pick ranked higher and GF/GA in its favour. Drop top-5 v top-5 and
  bottom-3 v bottom-3. Unders: narrowest line with ≥85%, otherwise the wider line. **League-fit:** price ≤ 1.08 ×
  median of the same market in the same league that day (≥2 other fixtures); with fewer comparables the price must be ≤1.35.
- **Reverse U4.5 (`rev-u45`):** pool = U4.5 (or U4) > 1.20 and league ≥2.8 goals/game on current-season results
  (≥10 finished games, Sportradar `stats_season_fixtures2`); youth/lower leagues included. Over 1.5 if 1.20–1.25;
  else if Over 1.5 < 1.20, Over 2.5 if ≤1.50; else skip.
- **Reverse U4.5 + Draw (`rev-u45-draw`):** same pool. Clear favourite (≤1.75 and underdog ≥2.2× it) with draw >3.70
  → favourite win, else favourite team O1.5. Balanced (max/min price ≤1.6) → O2.5, else GG (GG only here). Legs 1.20–1.50.
- **Push merge:** `p2u_merge_live.py` now also slip-merges `high_odds.json` by code after a rebase, so this job
  and the 22:00 daily (different concurrency groups) cannot wipe each other's cards.


### 5.5 Master pipeline (22:45, next day)
`engine-master-pipeline.yml` → `engine/vendor/master_pipeline.py` (tests: `engine/tests/test_master_pipeline.py`).
Spec from Betting Strategies (NerdyTips), 19 Nov 2026 (hand-booked reference: master EF56AX, league-fit EJE4X9/8NN7CD,
U4.5 swaps 8YLN1H/FVNVRE, odds halves C2NAPA/8Q627K, 1.42 split 8K9NGE/FFPGB0, >1.45 swaps AEMP9Z/8HN6J7, markets
CJEL25/CKHKHQ). Ticker 22:45, gate `--at 22:45 --job pipeline`, watchdog `master-pipeline` (waits for
`engine-sure80.yml`; re-runs only when no run succeeded), concurrency `predict2u-strategy-night`.
Dry run: `python engine/vendor/master_pipeline.py --dry-run --date D`; `--simulate` builds the input from the
80% Sure / Reverse dry runs when the night's codes don't exist yet.
1. **Master pool:** every SportyBet code published for the target day (`high_odds.json` + `engine/data/strategy-codes/*/<day>.json`),
   minus the pipeline's own cards. One leg per match. **Stronger code** = higher in `STRENGTH`
   (sure80, nt, nysm-conservative, nysm-main, nysm-ts2, gg, rev-u45, rev-u45-draw, master, sb-morning-master,
   ho-master, code-hub, then anything else); ties go to the lower geometric-mean leg price. Started or unlisted
   games and vanished outcomes are dropped; prices are refreshed from SportyBet. No DC, no NG. No pool cap.
   Codes booked after 22:45 (GG 23:10, NYSM 23:30, NT 23:50) are not in the pool; they feed the 06:00 Code of the Day.
2. **League-fit:** the 8% rule from §5.4 (price ≤ 1.08 × league median of that market, ≥2 peers). Solo legs are kept.
3. **U4.5 → overs:** O2.5 when league ≥2.8 gpg, both teams ≥60% over 2.5 in last 10, O2.5 ≤1.50; else O1.5 when
   league ≥2.5 gpg, both teams ≥80% over 1.5, O1.5 ≥1.15; else keep U4.5.
4. **>1.45 swap:** first alternative in `ALTERNATIVES` (O2.5→O1.5, U3.5→U4.5→U5.5, team O0.5→O1.5, win→DNB→team O0.5,
   …) priced 1.15–1.45, league-fit, data estimate >80% (§5.4 estimator). No DC/NG/GG. Otherwise the leg is dropped.
5. **Outputs** (each ≥25 odds, never padded; skipped codes are logged in the record):
   Master Early / Master Late (kick-off halves, earliest 35 / latest 35); Low Odds (lowest half, ascending, 35 max) /
   High Odds (highest half, descending, 35 max); **Master ≤1.42 = THE Master** (`master: true`) and Above 1.42, dealt
   round-robin into ≤50-leg parts above 50 (engine 50-leg rule); market groups ≤25 legs per code. Oversized sets are dealt round-robin, or cut in order
   when that books more legs (e.g. 26 Over 1.5 legs at ~1.2 → 25 + 1, not 13 + 13).
   All cards are HIGH RISK, `origin: strategy-mp-*`. Record: `engine/data/strategy-codes/pipeline/<day>.json`.
   The pipeline's codes reuse matches from codes already booked, so they do not count toward the strategy jobs'
   2-codes-per-match usage file (the spec books each match on several derived codes).


### 5.6 Team To Win, 80% Form, Match Over 2.5 (22:00, same job as §5.4; booking order is §5.12)
`engine/vendor/night_trio.py`, called from `sure80_reverse.run` in the same 22:00 job, so the run-once
gate (`--job sure80`) and watchdog product `sure80-reverse` cover all seven strategies and nothing is double-booked.
Tests: `engine/tests/test_night_trio.py`. Spec from Betting Strategies (NerdyTips), 21 Nov 2026.
Dry run: `python engine/vendor/sure80_reverse.py --dry-run [--date D] [--only ttw,form80,mo25]`
(leave `--only` out to see the cap from the earlier three strategies: `cappedByUsage` per strategy).
- **Shared:** SportyBet GH, not-started legs, no NG/DC, ≤25 legs and ≥25 odds per code, never padded; big pools become
  several 25-leg codes that each reach 25 (round-robin, or rank-order cut when that books more legs); a match on ≤2
  codes (shared usage, booked in order sure80 → form80 → mo25 → ah1 → ttw → rev-u45 → rev-u45-draw; on a busy day
  form80/mo25/ah1 may use a third slot, §5.12); top-5 v top-5 and
  bottom-3 v bottom-3 dropped when both teams share a table (no table = not checked). Strong team = 1X2 favourite.
- **Team To Win (`ttw`):** favourite WIN with ≥2 of 7 checks (fav team O2.5 offered; win <1.45; dog O0.5 >1.65;
  draw >4.00; GG >1.70; U3.5 >1.60; fav O2.5 <2.00). Ranked by checks, then lower win price.
- **80% Form (`form80`):** last 10 competitive games per team from Sportradar `stats_team_lastx/<uid>/20`; tournaments
  flagged `friendly` are excluded; a team with <10 such games gives no signal. 8+ wins → that team WIN; 8+ losses →
  opponent WIN; unbeaten 8+ without 8 wins → that team DNB. Opposite-team signals = conflict → skip; WIN beats DNB.
- **Match Over 2.5 (`mo25`):** league must be youth (name regex: U15–U23, youth, junior, primavera, reserves, academy,
  Jong, II…), high-scoring (≥2.8 gpg, `season_gpg` from §5.4) or lower-tier (Sportradar `tournamentlevelorder` ≥3, or
  name regex: amateur, regional, Oberliga/Landesliga, Serie D, Tercera/RFEF, National League N/S, NPL, Division 3–5…).
  Over 2.5 with ≥2 of 8 checks (fav's ONLY team-goals market is team O2.5, i.e. no team O0.5/O1.5 offered
  for the favourite — Riddim Boss, 21 Nov; so (a) and (h) never pass together; fav win <1.45; dog O0.5 <1.50; draw >4.00; GG <1.60; U3.5 >1.60;
  fav O2.5 <2.00; fav O1.5 <1.50). Ranked by checks, then price.
- **Site:** `high-odds/index.html` renders each as its own section (`#sec-ttw`, `#sec-form80`, `#sec-mo25`) from
  `high_odds.json` cards with `origin: strategy-<id>`; strategy cards now show their public name.
- **Master pipeline:** these codes are pushed by the 22:00 job before the 22:45 pipeline (same concurrency group);
  in its `STRENGTH` list they rank after Reverse + Draw (ttw, form80, mo25).

### 5.7 Busy-day league filter (all strategies; Riddim Boss, 21 Nov 2026)
Rule: on a **busy** match day every booking strategy picks only from **known** and **capable** leagues; lower-tier,
amateur, regional, women's, youth (U17–U23, Primavera, Juvenil…) and reserve/II/B/Jong football is dropped.
**Quiet days keep the full pool unchanged.**
- **Code:** `engine/vendor/busy_day.py`. **Config:** `engine/busy_day.json` (documented in its `_doc` key).
- **Busy vs quiet:** count the **open senior fixtures** for that date (not started; youth/women/reserve/SRL/esoccer
  not counted) in the SportyBet GH upcoming feed. `fixtures >= busy_threshold` (default **300**) = busy. Each date is
  decided on its own count. `sticky_busy` (default on): if any earlier run logged a higher count for that date, the
  higher number is used, so a Saturday stays busy after its early games kick off.
- **Known** (`known` in the config, SportyBet country → tournament names, `*` = prefix): top two tiers of England,
  Spain, Germany, Italy, France, Netherlands, Portugal, Belgium, Scotland, Türkiye, Brazil, Argentina; MLS; Liga MX;
  their major domestic cups; UEFA/CONMEBOL/CAF/AFC/CONCACAF club cups; major national-team competitions.
- **Capable:** a senior men's top flight listed in `capable.top_flights` (curated list of top flights that SportyBet /
  Sportradar cover with full stats) **and** with a proven record in our own settled legs:
  `engine/data/code-ledger.json` legs + `picks-history.json` (won/lost only, deduped by match + odds), at least
  `capable.min_sample` (default 8) legs at `capable.min_hit_rate` (default 0.70). Log rows that carry only a league
  name count only when that name belongs to exactly one configured league ("Eliteserien" yes, "Super League" no).
  `capable.always` / `capable.never` (`"Country|League"`) override the record. Re-derived on every run, so a league
  earns (or loses) its place as the ledgers settle.
- **Where it runs (once per feed, not per strategy):** `strategy_lib.fetch_upcoming` (80% Sure, Reverse U4.5 (+Draw),
  Team To Win, 80% Form, Match Over 2.5, master pipeline, GG, NYSM, NerdyTips Tomorrow → Code of the Day uses their
  codes), `scan.py` (pipeline daily/morning/fav/hot → `run.py`, `book_home.py`, hot model slips, fav engine),
  `sb_common.upcoming_ids` (three strategies, M1/M2, Safe50), `sb_morning_markets.scan_upcoming`,
  `nerdytips_strategies`, `verzzify_banker`, `dc_shield`, `ah_minus_one`. The master pipeline drops pool legs whose
  match is no longer in the (filtered) feed. Not covered: High Odds / Hot Picks cards that mirror SportyBet *featured*
  community codes (not our own pool). If the filter itself errors, the pool passes through unchanged and a
  `busy-day: filter skipped` line is printed (a booking job never dies on it).
- **Match Over 2.5 note:** it deliberately targets youth / lower-tier / high-scoring leagues, so on busy days it can
  only use high-scoring known/capable leagues and will often book nothing. That is the rule as given.
- **Log:** every run prints `busy-day: {...}` lines (date, fixtures, threshold, busy, input, kept, dropped, known,
  capable, top dropped leagues) to the workflow output and the job summary, and appends the same JSON line to
  `engine/data/busy-day/<date>/<job>.jsonl` (one file per job, so concurrent jobs never conflict). The engine
  workflows commit `engine/data/busy-day`. Job name = `P2U_JOB` (pipeline sets `pipeline-<command>`) or the script.
- **Switches:** `P2U_BUSY_FILTER=0` disables the league filter; `P2U_BUSY_THRESHOLD=<n>` overrides the threshold; `P2U_BUSY_LOG_DIR`
  redirects the log (tests). Busy-day match-cap relief switches are in §5.12. Dry run (no log, no booking): `python engine/vendor/busy_day.py [YYYY-MM-DD ...]`.
- **Tests:** `engine/tests/test_busy_day.py`, `engine/tests/test_busy_day_cap.py`.

### 5.8 AH -1 Favourite (22:00, same job as §5.4; books after 80% Form / Match Over 2.5, before Team To Win / Reverse)
`engine/vendor/ah1_fav.py` (kind `ah1`, public name "AH -1 Favourite"), called from `sure80_reverse.run` after Match
Over 2.5 and before Team To Win (§5.12), so the `sure80` run-once gate, the `sure80-reverse` watchdog product and the shared usage cap
cover it. Spec: Riddim Boss via Betting Strategies (NerdyTips), 21 Nov 2026; tested by hand as SportyBet `8H3ZTC`
(12 legs; the module picks the same market on all 12). Tests: `engine/tests/test_ah1_fav.py`.
Dry run: `python engine/vendor/sure80_reverse.py --dry-run [--date D] --only ah1`.
- **Filter:** strong team = 1X2 favourite. Its SportyBet full-time Asian Handicap -1 (market 16: `hcp=-1` "Home (-1.0)"
  or `hcp=1` "Away (-1.0)") must be **strictly below 1.90**; no AH -1 listed → skip. SportyBet only. The upcoming feed
  (now fetched with market 16) lists only some AH lines, so when -1 is missing and the favourite's 1X2 is ≤ 2.20 the
  full event is read once (a fetch shortcut only; a 2.20 favourite is nowhere near AH -1 < 1.90).
- **Market by the weaker team** (Sportradar last 10 competitive games, friendlies excluded; season goals-for per game
  from the league table, or the last-10 average when the teams share no table):
  scores often (scored in 6+ of last 10, OR weak team Over 0.5 < 1.50, OR goals-for ≥ 1.2/game) → **match Over 2.5**;
  else rarely scores (scored in ≤ 4 of last 10 OR < 0.9/game) AND strong team scored 2+ in 6+ of its last 10 →
  **strong team Over 1.5**; otherwise → **strong team to win**.
- **Price floor 1.20:** a chosen market under 1.20 (or not offered) steps up the ladder win → team Over 1.5 → match
  Over 2.5; nothing at 1.20+ → match dropped. Over 2.5 is the top rung, so it never steps down.
- **Standing rules:** busy-day league filter (§5.7, at the feed), top-5 v top-5 / bottom-3 v bottom-3 dropped when both
  share a table, one pick per match, ≤25 legs and ≥25 odds per code (`night_trio.split_many`), never padded.
  Ranked by AH -1 price (strongest favourite first).
- **Site / master:** section `#sec-ah1` on `high-odds/index.html` (`origin: strategy-ah1`); in the master pipeline's
  `STRENGTH` list right after `mo25`. Records: `engine/data/strategy-codes/ah1/<date>.json` (committed by the job).

### 5.9 High-Scoring O1.5/O2.5 (21:30, next day; Riddim Boss, 21 Nov 2026)
`engine/vendor/hs_goals.py` (kind `hs15`), workflow `engine-hs-goals.yml` (ticker slot 21:30, gate `--job hs15`,
watchdog product `hs-goals`). Config: `engine/hs_goals.json`. Tests: `engine/tests/test_hs_goals.py`.
Owner's words: "Teams that concede and score a lot ... Avg goal scored and conceded should not be less than 1.5 ...
odds for over 1.5 not more than 1.30 ... less than 1.20 push to over 2.5 but below 1.55 ... reject teams outside".
Run by hand: Actions → engine-hs-goals → Run workflow (`date`, `dry_run`, `force`), or
`python engine/vendor/hs_goals.py --date D [--dry-run] [--force]`.
- **Teams (both):** average goals **scored ≥ 1.5** AND average goals **conceded ≥ 1.5** per game. Each average is the
  mean of two windows: the Sportradar season table (goalsFor/goalsAgainst ÷ games, needs ≥3 games and both teams in
  the same table) and the team's last 10 competitive games (friendlies out, needs ≥5). If only one window exists it is
  used alone. `combine` = `mean` (default) | `both` (each window must pass) | `season` | `last10`.
- **Market:** match Over 1.5 at **1.20–1.30** → Over 1.5. Over 1.5 **below 1.20** → match Over 2.5, only if Over 2.5 is
  **below 1.55**. Everything else is rejected (Over 1.5 above 1.30, or below 1.20 with no Over 2.5 under 1.55).
- **Standing rules:** busy-day league filter (§5.7, at the feed), one pick per match, the shared 2-codes-per-match
  usage, ≤25 legs per code (bigger pools split into parts), never padded, at least 2 legs per code.
- **Codes (SportyBet GH, each read back from the share endpoint before publishing):** an Over 1.5 code, an Over 2.5
  code and a **Master** of all qualifying legs. A match with only one free usage slot goes on the master only. These
  are low-odds banker codes, so the 25-odds floor does not apply (`floorExempt`).
- **Published:** Hot tab (`hot-picks.json` `modelSlips`, strategies `hs15-o15` / `hs15-o25` / `hs15-master`) and
  Bankers tab (`picks.json` slips with `hsId`; `build.py` re-adds them from `engine/data/strategy-codes/hs15/<day>.json`
  `bankersSlips` on every rebuild). The record's `booked` list feeds the master pipeline, where `hs15` ranks right after
  `ah1` in `STRENGTH`. A second run for a day that already has codes is a no-op unless `--force` (checks the record and the
  live `hot-picks.json` hs15 slips, because `engine/data` records are git-ignored and do not survive between runners; `build.py`
  likewise carries hs15 slips forward from the live `picks.json`).
- **Order:** 21:30 runs before M1/M2 (21:45) and the 22:00 daily/Hot publish and 22:00 strategies, so its matches
  take their usage slots first.

### 5.10 Over 1.5 <-> Under 3.5 hard rule (every booking; Riddim Boss, 22 Nov 2026 01:39 GMT)
Owner's words: "A hard rule always switch to u3.5 when over 1.5 is greater than 1.39 And vice versa".
`engine/leg_guard.py` (`enforce`), cap in `engine/leg_rules.json` (`o15_u35_cap` 1.39, `o15_u35_enabled`). Tests: `engine/tests/test_leg_guard.py`.
- Match **Over 1.5 above 1.39** -> match **Under 3.5** on the same match; match **Under 3.5 above 1.39** -> match **Over 1.5**.
- Swap only when SportyBet lists the replacement at **<= 1.39** (live price from factsCenter/event). Otherwise the leg is
  **dropped**, never booked at a breaking price. A swapped leg carries `ruleSwap` and is never swapped back.
- Legs already priced <= 1.39 are left alone with no extra request; bare selections without a price are priced live.
- Every swap/drop is printed as a `leg-guard: {...}` line in the job log (the master pipeline also keeps them in its log as
  `o15_u35_rule`).
- **Where it runs (always last, right before booking):** `strategy_lib.book_confirmed` / `book_sportybet` / `pack_slip` /
  `chunk_bookable` (sure80 family incl. AH -1, GG, NYSM, NerdyTips Tomorrow, strategy master), `sure80_reverse` per strategy
  before splitting into codes, `master_pipeline` after its U4.5 -> O2.5/O1.5 switch and 1.45 swap (a swapped leg moves to
  the matching group), `hs_goals.book_verified`, `engine/bookers.book_all` (daily/Hot/favourites/morning markets, all books
  get the same legs) and `sb_share_helper17.book` (the SportyBet POST used by bookers, DC shield, team codes).
- High-Scoring O1.5/O2.5 (5.9) books Over 1.5 only at 1.20-1.30, so it is never affected.

### 5.11 Empty sections are never published
A strategy section with zero valid codes is not written to the public feeds (High Odds, and the same rule on Hot / Bankers / Home / Code of the Day). No header, no placeholder card. If every section on a tab is empty, the site shows one short tab-level message; the engine publishes an empty list.
- Helper: `engine/empty_sections.py` (`has_valid_code`, `sections_to_publish`, `drop_empty_strategy_cards`, `preserve_origin`, `prepare_high_odds_doc`). Tests: `engine/tests/test_empty_sections.py`.
- Applied when writing `high_odds.json` (`strategy_lib.publish_high_odds`, `high_odds.py`, settle, `p2u_merge_live.py`) and when upserting Hot `modelSlips`. `high_odds.json` stays compact one-line JSON.
- History cards that have codes are kept. Only a card with no valid code is dropped.
- Each strategy keeps its own origin (`strategy-ttw`, `strategy-form80`, `strategy-mo25`, `strategy-ah1`, …). A generic `strategy` overwrite is forbidden, because the High tab groups codes by that origin.
- The High tab frontend (PR #51) also hides an empty section. That is a display fallback; this rule is what stops an empty section being published.

### 5.12 Fair 22:00 order and busy-day match-cap relief
On a busy day the 22:00 job's late strategies were booking nothing: the busy-day filter (§5.7) leaves a short pool, each match may sit on only 2 codes, and 80% Form, Match Over 2.5 and AH -1 Favourite ran after 80% Sure, the Reverse pair and Team To Win had already used those slots. Example: 22 Nov 2026 (78 of 555 fixtures kept) — 80% Form 13/17 capped (4 leftovers under the 25-odds floor), Match Over 2.5 17/21 capped, AH -1 Favourite 7/7 capped (GitHub Actions run 44954400035). Riddim Boss, 3 Dec 2026: fix it (move them earlier, or let them go past the cap on busy days). Both are on.

- **Fair run order** (`engine/vendor/sure80_reverse.py` `ALL_KINDS`): **80% Sure → 80% Form → Match Over 2.5 → AH -1 Favourite → Team To Win → Reverse U4.5 → Reverse U4.5 + Draw**. 80% Sure stays first. The three scarce strategies get first claim on what is left of the pool. The master pipeline `STRENGTH` list is unchanged (clash priority is not booking order).
- **Busy-day cap relief:** on a **busy** day only, `form80`, `mo25` and `ah1` may place a match on **3** codes. Other strategies, and every strategy on a quiet day, stay at 2. The 25-odds minimum, the O1.5/U3.5 1.39 rule (§5.10, `leg_guard.py` still runs last), empty-sections (§5.11) and free mode are unchanged.
- **Config:** `engine/busy_day.json` keys `busy_day_match_cap` (default 3) and `busy_day_cap_strategies` (`form80`, `mo25`, `ah1`). Helper: `busy_day.match_cap` / `strategy_lib.event_cap` / `strategy_lib.claimable`. Applied at selection (`night_trio.select`, `ah1.select`) and at booking (`sure80_reverse.run`). A day is busy via the same sticky count as §5.7.
- **Switches:** `P2U_BUSY_CAP_RELIEF=0` disables the relief (everyone stays at cap 2). `P2U_BUSY_MATCH_CAP=<n>` overrides the relieved cap. `P2U_BUSY_FILTER=0` still only disables the league filter; it does not turn off cap relief.
- **Tests:** `engine/tests/test_busy_day_cap.py` (busy cap 3 for the three, quiet cap 2, other strategies stay at 2, env disable, run order, select/booking first claim). Dry run: `python engine/vendor/sure80_reverse.py --dry-run [--date D]`.
- **Records:** each strategy record now also stores `candidates` (qualifying eventId/odds/selection, including legs later dropped by the cap) and `rules.matchCap`, so a later busy day can be replayed without relying on the job log alone.


### 5.13 Strategy records are committed; run-once gate; Code of the Day / master sources (4 Dec 2026)
Found while checking the first run after PR #70 (3 Dec 22:00 GMT): **nothing booked at all**, and `engine/data/strategy-codes/`
and `engine/data/strategy-usage/` had never existed on main. Three causes, all fixed:
1. **Records were gitignored.** `engine/data/.gitignore` has `????-??-??.json` (no slash, so it matches at any depth), which ignored every
   `strategy-codes/<kind>/<day>.json` and `strategy-usage/<day>.json`; `git add <dir>` skips ignored files without an error. Only `daily-master/`
   and `sb-morning/` had exceptions. Fix: `!strategy-codes/*/????-??-??.json` and `!strategy-usage/????-??-??.json` in that file.
   Effects of the old state: no records for the strategy master (06:00 Code of the Day reads them, so it had no sources and never published),
   the settle grader, the master pipeline's record source, High-Scoring's already-booked guard, or the shared 2-codes usage across jobs.
2. **`git add -- A B C || true` is all-or-nothing.** One missing path (a strategy that wrote no record) aborts the whole add with exit 128 and
   stages nothing, and `|| true` hid it. New `.github/scripts/p2u_stage.sh PATH...` adds each existing path on its own (`-f` for
   `strategy-codes` / `strategy-usage`) and never fails. All seven strategy workflows (sure80, gg, nysm, nt-tomorrow, hs-goals, strategy-master,
   master-pipeline) use it. The push is still `p2u_push.sh` (5 attempts: fetch, rebase `-X theirs`, push, back-off); after a rebase
   `p2u_merge_live.py` now also **union-merges** `engine/data/strategy-usage/<day>.json`, so two jobs racing cannot drop each other's codes.
3. **The run-once gate skipped the real slot.** The old window counted any successful run from 6h before the slot. GitHub cron runs that fired
   at 17:13 (2 Dec) and 21:19 / 21:50 (3 Dec) succeeded (the 21:19 one saw no fixtures, `seen: 0`) and the on-time 22:00 sure80 and 22:45 master
   runs were skipped as "slot already done". Fix: the 15-minute look-back and the early-cron skip described under "Run-once gates" above.
- **Guard:** `engine/check_rules.py` fails CI unless every strategy workflow stages its records with `p2u_stage.sh` (and `strategy-usage`), pushes with
  `p2u_push.sh`, and `engine/data/.gitignore` un-ignores the records. `engine/tests/test_records_and_master.py` checks the ignore rules with
  `git check-ignore`, the helper in a scratch repo, the workflows, the usage merge and the gate.
- **Code of the Day (06:00, `strategy_master.py`)** sources, in master priority order: NerdyTips, NYSM, GG, **80% Form, Match Over 2.5, AH -1 Favourite,
  High-Scoring (`hs15`)**. On a clash the earlier source wins (this changes the old gg, nysm, nt order to the documented priority). Unchanged:
  one selection per match, 2-codes-per-match cap, no NG / DC 12, 25-odds floor (nothing padded), Over 1.5 / Under 3.5 1.39 rule last (`leg_guard`).
  80% Sure, Team To Win and the Reverse pair are still not CotD sources.
- **Master pipeline (22:45, `master_pipeline.py`):** `STRENGTH` already ranked sure80, nt, nysm, gg, rev-u45, rev-u45-draw, ttw, form80, mo25, ah1, hs15.
  The pool now also reads sure80-family records (booked legs kept at the top level of the record) and High-Scoring records, which is where its codes live
  (they are published to Hot / Bankers, not `high_odds.json`). Rules unchanged (1.42 split, 1.45 swap, league-fit, U4.5 overs, leg_guard last).
- **Left:** GG (23:10), NYSM (23:30) and NerdyTips (23:50) still run after the 22:45 master, so they feed the 06:00 Code of the Day, not the master pipeline.
  Moving the master later is a schedule change (ticker, gate, watchdog) and was not done.


### 5.14 Empty feed is not a successful slot (4 Dec 2026)
A strategy run that sees no fixtures (`seen: 0`) now exits 2, so the run-once gate does not treat the slot as done and the watchdog can retry. That was the 21:19 cron on 3 Dec: the feed was empty, the job "succeeded", and the on-time 22:00 run was skipped (the look-back window is fixed in §5.13; this stops the same thing if the on-time run itself gets an empty feed).
Applies to sure80, GG, NYSM, NerdyTips, High-Scoring and the master pipeline. Dry runs and the health check do not fail. Code of the Day is unchanged (it reads booked records, not the fixture feed). `strategy_lib.require_fixtures` is the shared check. Tests: `engine/tests/test_empty_feed_gate.py`.


## 6. Services and accounts

> **Relay moved to the Hostinger VPS (2 Jan 2027).** The live relay is now `https://relay.predict2u.com` (Hostinger VPS 2174856 `vps.chaledeals.com`, Docker Compose project `/opt/p2u-relay`, containers `p2u-relay` + `p2u-redis`, restart unless-stopped, HTTPS by Coolify Traefik + Let's Encrypt). Code is `p2u-relay` main (bff5745); env vars copied from Render (file `/opt/p2u-relay/p2u-relay.env`, mode 600). `REDIS_URL` points at the local `p2u-redis`. The preview host `https://p2u.69-62-118-235.sslip.io` serves the same container. Health: `curl https://relay.predict2u.com/health`. Render `p2u-relay` services are no longer called by the site.


| Service | What | Account / login | Notes |
|---|---|---|---|
| GitHub | All repos, Pages, Actions | `OriginalSolution` (same account as old `riddimbossy-prog`) | Box `gh` CLI is logged in; token in `/home/box/.config/gh/hosts.yml` (box only) |
| GitHub Pages | predict2u.com hosting | same | Source `main` `/`; CNAME `predict2u.com` |
| Domain predict2u.com | DNS → GitHub Pages | Registrar/login: **unknown** (not in repo or memory) | Renewal date **unknown** |
| Render (previous host) | Relay web service `p2u-relay` | Render workspace `tea-dbr591uc6qcc73crvc2g`; login in **the owner's vault** | Service `srv-dbr5cqt9fdbs73db28k0`, URL https://p2u-relay-c0mn.onrender.com, Frankfurt, plan **Starter**, auto-deploy on commit to `p2u-relay` `main`, created 13 Nov 2026. `render.yaml` also defines Key Value `p2u-relay-kv` (free). **Old `p2u-relay.onrender.com` is retired** (site repointed in PR #26) **Replaced on 2 Jan 2027 by https://relay.predict2u.com on the Hostinger VPS (see note above).** |
| Paystack (Medit USA LTD) | Card/MoMo payments for unlocks | Medit USA LTD Paystack account; login in **the owner's vault** | Relay runs on its **TEST** keys (`pay:true` in `/health`) |
| Paystack (Predict2u, business 2091346) | Predict2u's own activation | account mail: `predict2u@gmail.com` | **Pending review**; see §1 |
| Supabase project `tjbkkhirnwfensqzuvzn` | Community features: profiles, slips, follows, tails, leaderboard, user ranks, reports, avatars (`community.js`, `slip.js`, `board.html`, `cloud-config.js`), the weekly digest and the disabled news sync | Org / owner login: **unknown** (not determinable from the repo) | Browser uses the public publishable key (in `cloud-config.js`); server key is the `SUPABASE_SECRET_KEY` repo secret. SQL migrations in `supabase/` |
| Bookmakers | SportyBet, Football.com, MSport, Betika, BetPawa | none (public no-login share endpoints) | Betway skipped |
| Gmail `predict2u@gmail.com` | Paystack account mail; relay `ADMIN_EMAIL` | password in **the owner's vault** | Watched daily for Paystack review emails |
| Gmail `meditusa2023@gmail.com` | **Back channel**: the owner emails with subject starting `Predict2u fix`; payment reports go here | password in **the owner's vault** | Daily routine reads it and replies in the thread |
| Telegram | Code posts (`post-social.yml`, engine publish) | bot token in repo secrets | |
| Resend | Weekly digest email | API key in repo secrets | |
| The Odds API / API-Football / stats API | Older data feeds (mostly the disabled workflows; `odds-api-refresh.yml`) | keys in repo secrets | |

### Costs and renewals (known)
- GitHub Actions/Pages: free (public repo).
- Render `p2u-relay` web service: **Starter** plan (Render's list price is about $7/month; billing date unknown).
  Key Value `p2u-relay-kv`: free plan.
- Supabase: plan and cost **unknown**.
- Domain predict2u.com: cost and renewal **unknown**.
- Paystack: no fixed fee known; per-transaction fees once live.
- Any purchase needs the owner's yes in chat (card details are in the owner's vault; never put them here).

---

## 7. Secrets and environment variable names (values are NEVER in this repo)

### GitHub repo secrets — `OriginalSolution/Predict2u` (Settings → Secrets and variables → Actions)
`P2U_LOCK_KEY` (AES key that seals premium codes; must match the relay's `LOCK_KEY`), `TELEGRAM_BOT_TOKEN`,
`TELEGRAM_CHAT_ID`, `MAIL_USERNAME`, `MAIL_PASSWORD` (daily emails), `RESEND_API_KEY`, `SUPABASE_URL`,
`SUPABASE_SECRET_KEY`, `NEWS_SYNC_SECRET`, `PUSH_DISPATCH_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
`VAPID_SUBJECT` (web push), `ODDS_API_KEY`, `API_FOOTBALL_KEY`, `STATS_API_KEY`, `API_KEY`,
`AUTO_LEARNING_POLICY_B64`, and tuning values `DAYS_BACK`, `DAYS_FWD`, `H2H`, `LEAGUES`, `MAX_LEAGUES`,
`MAX_PROBES`, `ODDS`, `REQUEST_BUDGET`, `SEASON`, `SLEEP_MS`.
**Not set yet (optional):** `TELEGRAM_ALERT_CHAT_ID` (health alerts), `TELEGRAM_CHANNEL`, `RENDER_DEPLOY_HOOK`
(monitor can redeploy the relay), `GMAIL_APP_PASSWORD` (monitor payment emails). As of 14 Nov the last two
did not appear in the repo's secret list, so those monitor fixes are inactive until they are added.
`p2u-relay` and `Predict2u-live` have no GitHub secrets.

### Relay environment (Render dashboard → p2u-relay → Environment)
`ADMIN_EMAIL` (= predict2u@gmail.com), `ADMIN_PASSWORD`, `ADMIN_PASSWORD_SHA256`, `LOCK_KEY`, `LOCKED_URL`,
`PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `REDIS_URL` (from `p2u-relay-kv`), `PORT`.
Backup copy of the relay env on the box: `/home/box/secrets/render-env-backup-2026-11-13/p2u-relay.env`.

### Files on the owner's box (shared Grok Bot machine; not in git)
- `/home/box/secrets/nsaabo-paystack/PAYSTACK_PUBLIC_KEY` and `PAYSTACK_SECRET_KEY`: the Medit USA LTD Paystack
  **test** keys the relay uses.
- `/home/box/secrets/medit-usa-ltd/`: Medit USA LTD company material.
- `/home/box/secrets/render-env-backup-2026-11-13/`: Render env backups.
- Logins (GitHub, Render, Paystack, Gmail, Supabase, card): **saved in the Grok Bot vault** of the owner.

---

## 8. The Grok routine (outside git)

**"Predict2u daily self-check"** — a Grok Bot routine, about **08:30 Accra daily** (after the 07:00 morning job and
07:30 health check). It:
- checks the site, Actions, relay, watchdog and monitor, and fixes breakages with a merged PR;
- reads `meditusa2023@gmail.com` for emails with a subject starting **`Predict2u fix`**, fixes the problem and
  replies in that thread;
- watches `predict2u@gmail.com` for Paystack review emails on the "Activation Request for Predict2u (2091346)"
  thread (read-only; never replies to Paystack);
- emails the owner **only about payments**, from and to `meditusa2023@gmail.com`;
- may rerun booking jobs (no approval needed, no double booking), but asks the owner in chat before any payment
  step (spending, Paystack authorization, going live, ending free mode).

The engine does **not** depend on this routine: booking and self-healing all run in GitHub Actions (§5.3).

---

## 9. Open issues, gaps and pending decisions

- **Issue #22**: rolling health-check issue. On 14 Nov 18:00 it listed: `/league/slovakia-2-liga.html` returns 503;
  dry runs of `engine.pipeline daily`, `shield` and `settle` hit `TypeError: 'int' object is not iterable` (they
  continue, but this should be traced); 6 dead codes hidden.
- **Issue #8**: old "Self-heal could not clear Site Quality (2026-11-09)", still open. Close it once Site Quality is
  green (the owner asked to close it only when he says so).
- **`monitor` issues**: none open as of 14 Nov (opened/closed automatically).
- **PR #1**: open since Aug 2026, unreviewed.
- **Known gaps:**
  - ESPN news feed is empty (news hub shows no ESPN items).
  - NerdyTips Tomorrow for 13 Nov failed and was never booked (too late now).
  - Two 8 Nov locked codes (`banker-20261108`, `medium-20261108`) were lost; no saved code exists, so they stay hidden.
  - Ad scripts (Adsterra / Monetag): the owner hasn't decided yet; don't add or remove without his yes.
  - `RENDER_DEPLOY_HOOK` and `GMAIL_APP_PASSWORD` secrets aren't set or verified.
  - `TELEGRAM_ALERT_CHAT_ID` isn't set (add only if the owner asks).
- **Pending decisions (owner):** switching to paid mode after Paystack approval and live keys; ad scripts.

---

## 10. How to…

### Run the tests locally
```bash
git clone https://github.com/OriginalSolution/Predict2u.git && cd Predict2u
python3 -m venv .venv && . .venv/bin/activate
pip install pytest pyflakes pyyaml pillow cryptography
python -m pytest engine/tests -q          # ~210 tests, no network
python -m engine.check_rules              # rule self-check
python -m pyflakes engine .github/scripts # no undefined names
```
Dry-run an engine job (no booking, no commit): `python -m engine.pipeline daily --dry-run` (also `shield`,
`morning`, `fav`, `hot`). Watchdog dry run: `P2U_WATCHDOG_DRY=1 GH_TOKEN=$(gh auth token) python3 .github/scripts/p2u_watchdog.py`.
Monitor locally: `cd .github/monitor && python3 monitor.py` (no token = no issues touched).

### Run / trigger workflows
- GitHub → Actions → pick the workflow → **Run workflow** (or `gh workflow run <file>.yml -R OriginalSolution/Predict2u --ref main`).
- Booking workflows accept `dry_run` and `force`. The gate skips a slot that already succeeded; use
  `-f force=true` only when you've checked the codes are **not** published (otherwise you double-book).
  Simplest safe path: `gh workflow run engine-watchdog.yml` — it decides what (if anything) to re-run.
- Hot Picks alone: `gh workflow run engine-hot-picks.yml`.
- Restart the scheduler: `gh workflow run engine-ticker.yml` (the watchdog does this automatically).
- Change a slot: edit `SCHEDULE` in `.github/scripts/p2u_ticker.py` and merge. The live ticker picks it up within a minute.
  Keep each booking workflow's gate `--at` time equal to its slot (a test checks this).

### Deploy
- **Site:** merge to `main` → GitHub Pages deploys automatically. When you change site JS/CSS, bump
  `BUILD_VERSION.txt`, `sw.js` and the `?v=` query strings (the self-heal job keeps them in sync). PR checks:
  `engine-tests.yml` (pytest, check_rules, pyflakes) and `site-quality.yml`.
- **Relay:** the live relay runs on the Hostinger VPS and does not auto-deploy. Copy the committed files from `OriginalSolution/p2u-relay` `main` into `/opt/p2u-relay/src` on VPS 2174856, then run `docker compose build relay && docker compose up -d --no-deps relay` in `/opt/p2u-relay`.
  Env vars are in `/opt/p2u-relay/p2u-relay.env` on the VPS (mode 600, never in git). Health: `curl https://relay.predict2u.com/health`
  should return `{"ok":true,...,"pay":true}`.

### Switch to paid mode (ONLY with the owner's yes, after Paystack approval and LIVE keys)
1. Put the **live** `PAYSTACK_SECRET_KEY` / `PAYSTACK_PUBLIC_KEY` on the Render relay (dashboard → Environment) and
   confirm `/health` shows `pay:true`. Do a real test payment with the owner.
2. Make sure the relay `LOCK_KEY` equals the repo secret `P2U_LOCK_KEY` (both set; values never shown).
3. In `p2u-free-mode.js` set `window.P2U_FREE_CODES = false;` (keep the format), bump the cache version, open a PR, merge.
4. The next engine runs flag and seal codes with odds > 25 (`engine/premium.py`, `lock_codes.py`), and the
   paywall (GHS 50 per product per day: banker / medium / hot) sells them via the relay.
5. To go back to free: set it to `true` again.

---

## 11. Quick health checklist for a new owner/bot
1. https://predict2u.com loads; feeds are fresh (run `monitor.yml` or look at its last run).
2. Actions: `engine-ticker.yml` has a run **in progress**; `engine-watchdog.yml` runs every ~30 min and is green.
3. Issue #22 (health) and any `monitor` / `[watchdog]` issues.
4. `curl https://relay.predict2u.com/health` → `ok:true`.
5. `p2u-free-mode.js` still `true` unless the owner switched to paid.
