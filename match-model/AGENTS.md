# Match Model engine: instructions for the nightly agents

You run this engine every night on the SportyBet data you already collect. It turns league tables, fixtures and odds into one graded pick per match, skip tags, value verdicts and a website. Follow these steps exactly. Node 14 or newer is needed; nothing has to be installed.

## Every night, in this order

1. **Settle yesterday's games.** Build `results.json` (format below) from SportyBet's final scores for the fixtures already in `ledger.jsonl`, then run:
   `node run.js settle ledger.jsonl results.json`
2. **Collect from SportyBet** for every football league you cover:
   - all fixtures for the **next 7 days**, with each match's SportyBet event id and page URL;
   - the odds for the supported markets (list below);
   - the league's **current table with Home and Away splits** (SportyBet's statistics pages have Total / Home / Away tabs). Use the full-season table, not a single phase or group.
3. **Write `input.json`** in the format below.
4. **Run the engine:**
   `node run.js predict input.json --site site`
   This writes `out/<date>/predictions.json`, `picks.csv` and `summary.md`, refreshes the website files in `site/` (`index.json`, `leagues/*.json`, `engine.js`), and appends new picks to `ledger.jsonl`.
5. **Read the console line and the Skipped section of `summary.md`.** If a fixture says `TEAM_NOT_FOUND`, add an alias (see "Team names" below) and run step 4 again.
6. **Publish the site.** Commit and push the `site/` folder and `ledger.jsonl` to the website repository (GitHub Pages, "Deploy from a branch", the same way as Predict2u). The page reads `site/index.json` on its next load.

If `run.js` exits with code 1, do not publish anything. Report the error message to the owner.

## Every Monday

`node run.js report ledger.jsonl --out out/report`

Read `out/report/report.md`. It compares hits with what the model expected, for each league, market, tier and tag.
- Entries in `out/report/blocklist.suggested.json` with `"autoBlock": true` (50+ picks, clearly failing) may be copied into `config.json` → `blocklist`.
- Send every other suggestion, and the Failing and Watch tables, to the owner. Do not block those yourself.

## Rules

- Never edit `engine.js`, or any threshold, tier, stake or shrink setting in `config.json`, without the owner's approval. You may add `aliases`, and `blocklist` entries as described above.
- Never present a `NO_BET`, `NO_PRICE` or `NO_EDGE` result as a tip, never upgrade a tier or verdict, and never pad a list of picks. "No bet" is a valid answer.
- Never invent, round or adjust odds. Pass SportyBet's decimal prices exactly as shown.
- Keep fixture `id`s stable from night to night (use SportyBet's event id). Settling depends on it.
- Never delete or rewrite lines in `ledger.jsonl`. Only `settle` adds results to it. The first published pick for a fixture stands; re-running the same night does not overwrite it.
- Odds and tables must come from the same night's collection. Don't mix in old tables.

## input.json

```json
{
  "date": "2026-12-21",
  "source": "sportybet",
  "leagues": [
    {
      "id": "nl-eredivisie",
      "name": "Eredivisie",
      "country": "Netherlands",
      "table": [
        { "team": "PSV",
          "home": { "p": 8, "w": 6, "d": 2, "l": 0, "goals": "29:6" },
          "away": { "p": 8, "w": 6, "d": 0, "l": 2, "goals": "25:12" } }
      ]
    }
  ],
  "fixtures": [
    {
      "id": "sr:match:61234567",
      "league": "nl-eredivisie",
      "kickoff": "2026-12-22T17:45:00Z",
      "home": "PSV Eindhoven",
      "away": "PEC Zwolle",
      "url": "https://www.sportybet.com/gh/...",
      "odds": {
        "1X2": { "Home": 1.23, "Draw": 6.2, "Away": 11.5 },
        "Double Chance": { "Home or Draw": 1.04, "Home or Away": 1.12, "Draw or Away": 4.1 },
        "Draw No Bet": { "Home": 1.06, "Away": 8.9 },
        "Over/Under": { "1.5": { "Over": 1.1, "Under": 6.4 }, "2.5": { "Over": 1.32, "Under": 3.1 }, "3.5": { "Over": 1.92, "Under": 1.82 } },
        "GG/NG": { "GG": 1.85, "NG": 1.85 },
        "Home Team Over/Under": { "1.5": { "Over": 1.3, "Under": 3.2 } },
        "Away Team Over/Under": { "0.5": { "Over": 1.75, "Under": 1.95 } },
        "Handicap": { "0:1": { "Home": 1.75, "Draw": 3.9, "Away": 3.6 } }
      }
    }
  ]
}
```

### Tables
- One row per team. Give `home` and `away` objects with `p` (played), `w`, `d`, `l` and goals as `"for:against"` (or `gf` and `ga`). W + D + L must equal P.
- A total-only table also works (`{ "team": "X", "p": 16, "w": 9, "d": 4, "l": 3, "goals": "30:18" }`), but the home/away checks are switched off for that league.
- `league.id` can be any stable text. Fixtures point to it.

### Fixtures
- `id`: SportyBet's event id. `league`: the league `id` above. `kickoff`: ISO time with a timezone (UTC preferred).
- `home` and `away`: names exactly as SportyBet shows them. The engine matches them to the table (it handles "PSV Eindhoven" → "PSV", "Go Ahead Eagles" → "GA Eagles", "Man Utd" → "Manchester United"), and refuses anything ambiguous.
- `url`: the match's SportyBet page. The website shows an "Open on SportyBet" button when it is given.
- Optional `"neutral": true` for neutral-venue games.
- Cup ties, friendlies and any fixture whose league has no table are skipped as `NO_TABLE`. That is expected.

### Odds markets the engine reads
`1X2`, `Double Chance`, `Draw No Bet`, `Over/Under` (whole and half lines), `GG/NG`, `Home Team Over/Under`, `Away Team Over/Under`, `Handicap` (three-way, written `"0:1"` for home −1 or `"1:0"` for home +1). Selection names such as `Home/Draw/Away`, `1/X/2`, `Over/Under`, `GG/NG`, `Yes/No` are all accepted. Anything else (half-time markets, correct score, quarter lines) is ignored. Pass decimal odds only.

### Team names
If `summary.md` shows `TEAM_NOT_FOUND`, add the SportyBet name and the table name to `config.json`:
```json
"aliases": { "SportyBet name": "Table name" }
```
Never alias two different clubs together. Reserve, youth and women's sides never match the senior team.

## results.json (for settle)

```json
{ "results": [
  { "id": "sr:match:61234567", "score": "2-0" },
  { "id": "sr:match:61234568", "score": "1-1", "closing": { "1X2": { "Home": 2.05, "Draw": 3.4, "Away": 3.6 } } },
  { "id": "sr:match:61234569", "status": "postponed" }
] }
```
`closing` is optional: the last SportyBet odds before kick-off, same format as input odds. When given, the report also shows closing-line value. Postponed, abandoned or cancelled matches settle as void.

## What the outputs mean

| Field | Meaning |
|---|---|
| `pick.tier` | A+ (favourite ≥75%), A (≥65%), B+ (≥58%, or favourite-or-draw ≥86%), B (favourite-or-draw ≥80%, or goals/BTTS ≥62%). Each soft tag drops one tier, two at most. `NO_EDGE` and `CONFLICT` mean no pick. |
| `pick.verdict` | `BET` (odds beat the minimum odds, 5% value, no hard tag), `LEAN` (small edge or capped), `NO_BET`, `NO_PRICE` (no odds given for the pick). |
| `pick.minOdds` | The smallest price worth taking. |
| `pick.stake` | Fraction of bankroll: quarter Kelly, capped at 2%, halved when a soft tag applies. |
| `value[]` | Every priced selection with model and market chance, value, verdict and tags. |
| `tags` | Hard tags (no bet): EARLY, DATA, BLOCKED, CONFLICT, COINFLIP, LONGSHOT, GAP (model and market differ by 15+ points), NOVALUE. Soft tags: THIN, SPLIT, HASENS, HIGHTOTAL, THINEDGE. |

## Skip reasons

`NO_TABLE` (no table for that league: cups, friendlies), `TEAM_NOT_FOUND` (add an alias), `AMBIGUOUS_LEAGUE` (no league id given and both teams appear in two tables: give `league`), `SAME_TEAM`, `BAD_FIXTURE` (missing names), `LEAGUE_DISABLED`, `TOO_FEW_TEAMS`, `NO_GAMES`, `LEAGUE_ERROR`, `ENGINE_ERROR`. A skipped fixture never stops the run.

## Checking the engine

`node test.js` runs the test suite: the Eredivisie reference numbers, market maths, name matching, odds parsing, settling, the failure-zone report, a calibration check on 300 simulated leagues, and a 1,000-league speed test. Run it after any change the owner approves.
