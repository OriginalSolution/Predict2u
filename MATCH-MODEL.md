# Match Model on Predict2u

The public site at the repository root reads live Match Model files:

- `site/index.json` and `site/leagues/*.json` — nightly slate
- `site/bookings.json` — verified booking codes only
- `ledger.jsonl` — append-only pick ledger

Engine source lives in `match-model/`. Do not edit `match-model/engine.js`, or any threshold, tier, stake, or shrink setting in `match-model/config.json`.

## Nightly predict

From the repository root:

```bash
cd match-model
node run.js predict input.json --site site
cp site/index.json site/engine.js ../site/
cp site/leagues/*.json ../site/leagues/
cp ledger.jsonl ../ledger.jsonl
```

`site/bookings.json` is maintained separately. Never invent booking codes. Copy a verified code into both `site/bookings.json` and `match-model/site/bookings.json`.

`--site site` from `match-model/` refreshes `match-model/site/`. The Pages homepage reads the root `site/` folder, so copy those JSON files after each successful run.

Settle and report stay inside `match-model/`:

```bash
cd match-model
node run.js settle ledger.jsonl results.json
node run.js report ledger.jsonl --out out/report
node test.js
```
