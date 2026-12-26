> **New here? Read [HANDOFF.md](HANDOFF.md)** — full hand-off note: what Predict2u is, repos, workflows, services, secrets (names only), rules and how to run/deploy.

# Predict2u Match Model site

The public homepage is the Match Model board: `index.html` reads `site/index.json`, lazy-loads `site/leagues/*.json`, shows booking codes from `site/bookings.json`, and lists proof rows from `ledger.jsonl`. GitHub Pages still serves the repo root, and `CNAME` stays `predict2u.com`.

Nightly engine run, from `match-model/` (do not edit `engine.js` or threshold settings in `config.json`):

```bash
node run.js predict input.json --site ../site --ledger ../ledger.jsonl
node test.js
```

# Predict2U Final Week-Fixture Replacement Pack v239

This pack contains only the final files required for the seven-day fixture pipeline.

## Replace at repository root

- `fetch-data.js`
- `write-config.js`
- `verify-week-data.js`
- `package.json`
- `queue-push-events.js`
- `config.example.txt`

## Replace inside `.github/workflows/`

- `future-fixtures.yml`
- `live-scores.yml`

## Required secret value

Set the existing `DAYS_FWD` repository secret value to `6`.

Do not upload a real `config.txt` containing API keys, and do not remove `data.js` or `community.js`.
