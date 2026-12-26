#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const root = __dirname;
const errors = [];
const need = [
  'index.html', 'CNAME', 'assets/remodel.css', 'assets/remodel.js',
  'site/index.json', 'site/bookings.json', 'ledger.jsonl',
  'match-model/engine.js', 'match-model/run.js', 'match-model/config.json',
  'match-model/test.js', 'match-model/AGENTS.md'
];
for (const f of need) if (!fs.existsSync(path.join(root, f))) errors.push('Missing ' + f);
if (fs.readFileSync(path.join(root, 'CNAME'), 'utf8').trim() !== 'predict2u.com') errors.push('CNAME must stay predict2u.com');
const idx = JSON.parse(fs.readFileSync(path.join(root, 'site/index.json'), 'utf8'));
if (!Array.isArray(idx.leagues) || idx.leagues.length !== 53) errors.push('Expected 53 leagues in site/index.json');
if ((idx.summary && idx.summary.fixtures) !== 241) errors.push('Expected 241 fixtures');
const leagues = fs.readdirSync(path.join(root, 'site/leagues')).filter((f) => f.endsWith('.json'));
if (leagues.length !== 53) errors.push('Expected 53 league files, found ' + leagues.length);
const bookings = JSON.parse(fs.readFileSync(path.join(root, 'site/bookings.json'), 'utf8'));
const sporty = (bookings.bookies || []).find((b) => b.id === 'sportybet');
const codes = ((sporty && sporty.slips) || []).map((s) => s.code);
if (!codes.includes('D2RMKS') || !codes.includes('EYXQRT')) errors.push('Verified SportyBet codes missing');
for (const b of bookings.bookies || []) {
  for (const s of b.slips || []) {
    if (s.code && s.status !== 'verified') errors.push('Unverified code published for ' + b.id);
  }
}
const ledgerLines = fs.readFileSync(path.join(root, 'ledger.jsonl'), 'utf8').trim().split(/\n/).filter(Boolean);
if (ledgerLines.length < 1438) errors.push('Ledger shorter than published 1438 lines');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
if (!/site\/index\.json/.test(fs.readFileSync(path.join(root, 'assets/remodel.js'), 'utf8'))) errors.push('Frontend must read site/index.json');
if (!/manifest\.webmanifest/.test(html)) errors.push('Homepage missing manifest');
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log('Remodel check passed: 53 leagues, bookings, ledger, CNAME.');
