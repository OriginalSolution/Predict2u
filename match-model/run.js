#!/usr/bin/env node
'use strict';
/**
 * Command line for the Match Model engine.
 *
 *   node run.js predict <input.json> [--config config.json] [--out out/DATE] [--site site] [--ledger ledger.jsonl | --no-ledger]
 *   node run.js settle  <ledger.jsonl> <results.json>
 *   node run.js report  <ledger.jsonl> [--out out/report]
 *   node run.js test
 *
 * Exit code 0 = finished (skipped fixtures are normal), 1 = could not run (bad file, bad JSON).
 */
const fs = require('fs');
const path = require('path');
const E = require('./engine.js');

function args(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x.startsWith('--')) {
      const k = x.slice(2), nxt = argv[i + 1];
      if (nxt === undefined || nxt.startsWith('--')) a[k] = true; else { a[k] = nxt; i++; }
    } else a._.push(x);
  }
  return a;
}
function readJson(p) {
  let s;
  try { s = fs.readFileSync(p, 'utf8'); } catch (e) { throw new Error(`Cannot read ${p}: ${e.message}`); }
  try { return JSON.parse(s.replace(/^\uFEFF/, '')); } catch (e) { throw new Error(`${p} is not valid JSON: ${e.message}`); }
}
function readJsonl(p) {
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l, i) => {
    try { return JSON.parse(l); } catch (e) { throw new Error(`${p} line ${i + 1} is not valid JSON: ${e.message}`); }
  });
}
function writeAtomic(p, s) {
  fs.mkdirSync(path.dirname(path.resolve(p)), { recursive: true });
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, s);
  fs.renameSync(tmp, p);
}
function loadConfig(a) {
  if (a.config) return readJson(a.config);
  for (const p of [path.join(process.cwd(), 'config.json'), path.join(__dirname, 'config.json')]) if (fs.existsSync(p)) return readJson(p);
  return {};
}
const today = () => new Date().toISOString().slice(0, 10);

function predict(a) {
  const inp = a._[1];
  if (!inp) throw new Error('Usage: node run.js predict <input.json> [--config config.json] [--out dir] [--ledger ledger.jsonl | --no-ledger]');
  const input = readJson(inp);
  const out = E.runSlate(input, loadConfig(a));
  const dir = a.out && a.out !== true ? a.out : path.join('out', out.date || today());
  const ledgerOut = out.ledger;
  delete out.ledger;
  writeAtomic(path.join(dir, 'predictions.json'), JSON.stringify(out, null, 2));
  writeAtomic(path.join(dir, 'picks.csv'), E.renderCsv(out));
  writeAtomic(path.join(dir, 'summary.md'), E.renderSummaryMd(out));
  if (a.site) {
    const sd = a.site === true ? 'site' : a.site;
    const site = E.buildSite(out);
    const lg = path.join(sd, 'leagues');
    if (fs.existsSync(lg)) for (const f of fs.readdirSync(lg)) if (f.endsWith('.json')) fs.unlinkSync(path.join(lg, f)); // drop last night's leagues
    for (const [name, data] of Object.entries(site.files)) writeAtomic(path.join(sd, name), JSON.stringify(data));
    writeAtomic(path.join(sd, 'index.json'), JSON.stringify(site.index));
    fs.copyFileSync(path.join(__dirname, 'engine.js'), path.join(sd, 'engine.js'));
    const page = path.join(__dirname, 'site', 'index.html');
    if (path.resolve(sd) !== path.resolve(path.dirname(page)) && fs.existsSync(page)) fs.copyFileSync(page, path.join(sd, 'index.html'));
    console.log(`Website files: ${Object.keys(site.files).length} leagues in ${sd}`);
  }
  let added = 0;
  if (!a['no-ledger']) {
    const lp = a.ledger && a.ledger !== true ? a.ledger : 'ledger.jsonl';
    const have = new Set(readJsonl(lp).map((e) => e.key));
    const fresh = ledgerOut.filter((e) => !have.has(e.key)); // the first published pick stands
    if (fresh.length) {
      fs.mkdirSync(path.dirname(path.resolve(lp)), { recursive: true });
      fs.appendFileSync(lp, fresh.map((e) => JSON.stringify({ ...e, loggedAt: out.generatedAt })).join('\n') + '\n');
    }
    added = fresh.length;
  }
  const s = out.summary, v = s.principalVerdicts;
  console.log(`Predicted ${s.predicted}/${s.fixtures} fixtures: ${v.BET || 0} BET, ${v.LEAN || 0} LEAN, ${v.NO_PRICE || 0} without odds, ${s.skipped} skipped. ` +
    `${added} ledger entries added. Files in ${dir}`);
  if (s.skipped) console.log('Skipped: ' + Object.entries(s.skippedByReason).map(([k, n]) => `${k} ${n}`).join(', '));
}

function settle(a) {
  const lp = a._[1], rp = a._[2];
  if (!lp || !rp) throw new Error('Usage: node run.js settle <ledger.jsonl> <results.json>');
  const entries = readJsonl(lp);
  const res = E.settleLedger(entries, readJson(rp));
  if (fs.existsSync(lp)) fs.copyFileSync(lp, lp + '.bak');
  writeAtomic(lp, entries.map((e) => JSON.stringify(e)).join('\n') + (entries.length ? '\n' : ''));
  console.log(`Settled ${res.settled}, void ${res.voided}, still pending ${res.pending}. Backup: ${lp}.bak`);
}

function report(a) {
  const lp = a._[1];
  if (!lp) throw new Error('Usage: node run.js report <ledger.jsonl> [--out dir]');
  const rep = E.buildReport(readJsonl(lp));
  const dir = a.out && a.out !== true ? a.out : path.join('out', 'report');
  writeAtomic(path.join(dir, 'report.json'), JSON.stringify(rep, null, 2));
  writeAtomic(path.join(dir, 'report.md'), E.renderReportMd(rep));
  writeAtomic(path.join(dir, 'blocklist.suggested.json'), JSON.stringify(rep.suggestions, null, 2));
  const f = rep.segments.filter((s) => s.status === 'FAILING').length, w = rep.segments.filter((s) => s.status === 'WATCH').length;
  console.log(`${rep.totals.settled} settled picks. ${f} failing segments, ${w} on watch, ${rep.suggestions.filter((s) => s.autoBlock).length} auto-block suggestions. Files in ${dir}`);
}

function main() {
  const a = args(process.argv.slice(2));
  const cmd = a._[0];
  try {
    if (cmd === 'predict') predict(a);
    else if (cmd === 'settle') settle(a);
    else if (cmd === 'report') report(a);
    else if (cmd === 'test') require('./test.js');
    else {
      console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(3, 11).map((l) => l.replace(/^ \* ?/, '')).join('\n'));
      process.exitCode = cmd ? 1 : 0;
    }
  } catch (e) {
    console.error('Error: ' + e.message);
    process.exitCode = 1;
  }
}
main();
