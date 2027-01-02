# Match Model engine

A football prediction engine for nightly runs on SportyBet data, plus the website that shows its picks.

## What's in the folder

| File | What it is |
|---|---|
| `engine.js` | The model. Plain Node.js, no installs. |
| `run.js` | The commands your agents run: `predict`, `settle`, `report`, `test`. |
| `config.json` | Settings. Agents may add team-name aliases and blocklist entries; the rest is yours to approve. |
| `AGENTS.md` | Step-by-step instructions for your agents. Give them this file. |
| `site/` | The website: `index.html` plus the data files the engine writes each night. It holds a demo slate until the first real run. |
| `sample/` | Demo inputs (the Eredivisie table from your screenshots, with made-up fixtures and odds). |
| `test.js` | Tests, including a calibration check on simulated leagues. |

## How it works each night

1. Your agents collect the next 7 days of fixtures, the odds and the home/away tables from SportyBet.
2. They run `node run.js predict input.json --site site`.
3. They push `site/` to your website repo. You open the site, choose a league, and see every match of the week with the pick, its tier, BET / LEAN / NO BET, the minimum odds, xG, every market and an "Open on SportyBet" button.
4. Each night they settle yesterday's results; each Monday they run the report that shows which leagues, markets and tags are failing, and turn proven failures into no-bet zones.

## Putting the site online

Use the same setup as Predict2u: a GitHub repository with GitHub Pages set to "Deploy from a branch", serving the `site/` folder (or copy `site/` into an existing Pages repo). Nothing else is needed: the page reads `index.json` from its own folder.

## The model in one paragraph

Each team gets attack and defence ratings from the table, split by home and away, pulled toward the league average by an amount set from each league's own data, so a hot start doesn't overstate a team. The home edge blends this season's home/away goal share with a normal long-run home edge, trusting the season more as it grows. A Poisson score grid with a low-score correction and a per-league draw calibration gives every market. Calibration was checked on simulated leagues: when the engine says 70%, about 70% happen.

## Limits

The tables can't see injuries, suspensions, rotation or transfers. When the model and SportyBet's price disagree by 15 points or more, it says no bet rather than trusting itself. Early-season matches (teams with fewer than 6 games) are tagged and never bet. Cup ties and friendlies are skipped because they have no shared table. The real test is the settled ledger: the weekly report shows where the engine wins and where it fails.
