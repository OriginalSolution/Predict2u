'use strict';
// Tests for the Match Model engine. Run: node test.js   (or: node run.js test)
const assert = require('assert');
const E = require('./engine.js');
const I = E._internal;
const input = require('./sample/input.json');

let passed = 0;
function t(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
}
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what || ''} ${a} vs ${b} (tol ${tol})`);

// deterministic random numbers
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function poisson(r, l) { let k = 0, p = Math.exp(-l), c = p; const u = r(); while (u > c && k < 20) { k++; p *= l / k; c += p; } return k; }
// a league where every team has a true attack/defence strength; plays one round robin
function synthLeague(r, id, nTeams, opts = {}) {
  const homeShare = opts.homeShare || 0.56, goals = opts.goals || 2.7, sd = opts.sd || 0.25;
  const teams = [];
  for (let i = 0; i < nTeams; i++) {
    const g = () => { let x = 0; for (let k = 0; k < 6; k++) x += r(); return (x - 3) * Math.SQRT2 * sd; };
    teams.push({ name: `${id} Team ${String.fromCharCode(65 + (i % 26))}${Math.floor(i / 26) || ''}`, att: Math.exp(g()), de: Math.exp(g()),
      home: { p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 }, away: { p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 } });
  }
  const rate = (h, a) => [goals * homeShare * h.att * a.de, goals * (1 - homeShare) * a.att * h.de];
  const later = [];
  for (let i = 0; i < nTeams; i++) for (let j = i + 1; j < nTeams; j++) {
    const [h, a] = r() < 0.5 ? [teams[i], teams[j]] : [teams[j], teams[i]];
    const [lh, la] = rate(h, a), hg = poisson(r, lh), ag = poisson(r, la);
    h.home.p++; a.away.p++; h.home.gf += hg; h.home.ga += ag; a.away.gf += ag; a.away.ga += hg;
    if (hg > ag) { h.home.w++; a.away.l++; } else if (hg < ag) { h.home.l++; a.away.w++; } else { h.home.d++; a.away.d++; }
    later.push([a, h]); // return fixture
  }
  return {
    league: { id, name: id, table: teams.map((x) => ({ team: x.name, home: { ...x.home }, away: { ...x.away } })) },
    returns: later.map(([h, a]) => ({ h, a, rate: rate(h, a) }))
  };
}

console.log('Match Model engine ' + E.VERSION + ' tests');

t('reproduces the Eredivisie model page', () => {
  const PAGE = { shrink: { auto: false, inflate: 1 } }; // the page used fixed pseudo-games
  const out = E.runSlate(input, PAGE);
  const g = out.leagues[0];
  near(g.homeShare.trust, 0.5, 0.001, 'trust');
  near(g.draws.model, 0.234, 0.002, 'draw rate');
  near(g.draws.boost, 0.165, 0.005, 'draw boost');
  const ref = { // from the page at its defaults: [xG home, xG away, home, draw, away]
    'PSV|PEC Zwolle': [3.1286, 0.8122, 0.8043, 0.1377, 0.058], 'Ajax|Feyenoord': [2.5912, 1.7345, 0.5404, 0.2212, 0.2385],
    'Willem II|NEC': [0.8596, 2.0853, 0.1303, 0.2446, 0.6251], 'GA Eagles|Twente': [1.327, 2.41, 0.1852, 0.2286, 0.5863],
    'Sparta|Excelsior': [1.6746, 2.0511, 0.2999, 0.2563, 0.4438]
  };
  for (const [pair, r] of Object.entries(ref)) {
    const [h, a] = pair.split('|');
    const o = E.runSlate({ leagues: input.leagues, fixtures: [{ id: pair, league: 'nl-eredivisie', home: h, away: a }] }, PAGE).fixtures[0];
    near(o.xg.home, r[0], 0.006, pair + ' xG home'); near(o.xg.away, r[1], 0.006, pair + ' xG away');
    near(o.probs['1X2'][1], r[2], 0.002, pair + ' home'); near(o.probs['1X2'].X, r[3], 0.002, pair + ' draw'); near(o.probs['1X2'][2], r[4], 0.002, pair + ' away');
  }
  const psv = out.fixtures.find((f) => f.id === 'sample-1');
  assert.strictEqual(psv.pick.label, 'PSV Eindhoven to win');
  assert.strictEqual(psv.pick.baseTier, 'A+'); assert.strictEqual(psv.pick.tier, 'A'); assert.deepStrictEqual(psv.pick.downgrades, ['HASENS']);
  assert.strictEqual(psv.pick.fair, 1.24); assert.strictEqual(psv.pick.minOdds, 1.31);
  assert.strictEqual(psv.pick.verdict, 'NO_BET'); assert.strictEqual(psv.pick.reason, 'NOVALUE');
  const nec = out.fixtures.find((f) => f.id === 'sample-4');
  assert.strictEqual(nec.pick.tier, 'NO_EDGE'); assert.deepStrictEqual(nec.pick.downgrades, ['SPLIT', 'HASENS']);
});

t('every market adds up', () => {
  const out = E.runSlate(input, {});
  for (const f of out.fixtures.filter((x) => x.status === 'ok')) {
    const p = f.probs;
    near(p['1X2'][1] + p['1X2'].X + p['1X2'][2], 1, 0.0003, '1X2');
    near(p.DC['1X'] + p.DC[12] + p.DC.X2, 2, 0.0003, 'DC');
    near(p.DNB[1] + p.DNB[2], 1, 0.0002, 'DNB');
    near(p.BTTS.yes + p.BTTS.no, 1, 0.0002, 'BTTS');
    for (const ln of Object.keys(p.OU)) near(p.OU[ln].over + p.OU[ln].under, 1, 0.0002, 'OU ' + ln);
    for (const k of Object.keys(p.EHCP)) near(p.EHCP[k][1] + p.EHCP[k].X + p.EHCP[k][2], 1, 0.0003, 'EHCP ' + k);
    near(p.EHCP['-1'][1], 1 - p.DC.X2 - p.EHCP['-1'].X, 0.0003, 'handicap -1 = win by 2+');
  }
  // whole-number lines push
  const m = I.marketsOf(I.scoreGrid(1.4, 1.1, -0.1, 0.1, 12));
  const o2 = I.selProb(m, 'OU', 2, 'over'), u2 = I.selProb(m, 'OU', 2, 'under');
  near(o2.win + u2.win + o2.push, 1, 1e-9, 'OU 2 with push');
  near(m.tot.reduce((a, b) => a + b, 0), 1, 1e-9, 'grid');
});

t('team names: SportyBet variants match, wrong teams never do', () => {
  const table = ['PSV', 'Ajax', 'GA Eagles', 'Twente', 'NEC', 'Willem II', 'Manchester United', 'Manchester City', 'AC Milan', 'Inter',
    'Atletico Madrid', 'Real Madrid', 'Olympiacos', 'St. Pauli', 'SC Cambuur'].map((n) => ({ team: n, home: { p: 5, w: 2, d: 1, l: 2, gf: 7, ga: 7 }, away: { p: 5, w: 2, d: 1, l: 2, gf: 7, ga: 7 } }));
  const L = E.buildLeague({ id: 'x', name: 'X', table }, E.mergeConfig({}));
  const cfg = E.mergeConfig({ aliases: { 'Spurs': 'Manchester City' } });
  const yes = { 'PSV Eindhoven': 'PSV', 'Go Ahead Eagles': 'GA Eagles', 'FC Twente': 'Twente', 'NEC Nijmegen': 'NEC', 'Willem II Tilburg': 'Willem II',
    'Man Utd': 'Manchester United', 'Man City': 'Manchester City', 'Milan': 'AC Milan', 'Inter Milan': 'Inter', 'Internazionale': 'Inter',
    'Atl. Madrid': 'Atletico Madrid', 'Atlético Madrid': 'Atletico Madrid', 'Olympiakos': 'Olympiacos', 'FC St Pauli': 'St. Pauli', 'Cambuur': 'SC Cambuur', 'Spurs': 'Manchester City' };
  for (const [n, want] of Object.entries(yes)) {
    const r = E.matchTeam(n, L, cfg);
    assert.ok(r.team, `${n} should match ${want} (${r.error})`);
    assert.strictEqual(r.team.name, want, n);
  }
  for (const n of ['Jong PSV', 'Ajax Women', 'PSV U19', 'Manchester', 'Madrid', 'Heracles', 'Real Sociedad']) {
    const r = E.matchTeam(n, L, cfg);
    assert.ok(!r.team, `${n} must not match (got ${r.team && r.team.name})`);
  }
});

t('odds parsing accepts SportyBet-style labels', () => {
  const w = [];
  const offers = E.parseOdds({
    '1X2': { Home: '2,10', Draw: 3.3, Away: 3.6 }, 'Double Chance': { 'Home or Draw': 1.3, 'Home or Away': 1.3, 'Draw or Away': 1.7 },
    'Over/Under': { '2.5': { Over: 1.8, Under: 2.0 }, '2.25': { Over: 1.7, Under: 2.1 } }, 'Over/Under 3.5': { O: 2.9, U: 1.4 },
    'GG/NG': { GG: 1.7, NG: 2.1 }, 'Handicap': { '0:1': { '1': 4, X: 3.8, '2': 1.8 } }, 'Home Team Over/Under': { '1.5': { over: 2.2, under: 1.6 } },
    'Correct Score': { '1:0': 7 }, 'Draw No Bet': { '1': 1.5, '2': 2.6 }
  }, (x) => w.push(x));
  const has = (m, l, s, o) => assert.ok(offers.some((x) => x.market === m && x.line === l && x.sel === s && x.odds === o), `${m} ${l} ${s} ${o}`);
  has('1X2', null, '1', 2.1); has('DC', null, '12', 1.3); has('OU', 2.5, 'under', 2.0); has('OU', 3.5, 'over', 2.9);
  has('BTTS', null, 'no', 2.1); has('EHCP', -1, '2', 1.8); has('HOME_OU', 1.5, 'over', 2.2); has('DNB', null, '2', 2.6);
  assert.ok(!offers.some((x) => x.line === 2.25), 'quarter line rejected');
  assert.ok(w.some((x) => /quarter/.test(x)) && w.some((x) => /Correct Score/.test(x)), 'warnings for skipped markets');
});

t('value maths: EV, margin, Kelly, push', () => {
  const k = I.kellyStake(0.6, 0, 2.0, E.mergeConfig({}), false); // full Kelly 0.2 -> quarter 0.05 -> cap 0.02
  assert.strictEqual(k, 0.02);
  near(I.kellyStake(0.55, 0, 2.0, E.mergeConfig({ maxStake: 1 }), false), 0.025, 1e-9, 'quarter Kelly');
  near(I.kellyStake(0.55, 0, 2.0, E.mergeConfig({ maxStake: 1 }), true), 0.0125, 1e-9, 'halved when soft-tagged');
  // DNB: win 0.5, push 0.25, lose 0.25 at 1.8 -> f = (0.5*0.8-0.25)/(0.8*0.75)=0.25 -> quarter 0.0625 -> cap
  assert.strictEqual(I.kellyStake(0.5, 0.25, 1.8, E.mergeConfig({}), false), 0.02);
  const out = E.runSlate(input, {});
  const aj = out.fixtures.find((f) => f.id === 'sample-2');
  const dnb = aj.value.find((v) => v.market === 'DNB' && v.selection === '1');
  near(dnb.ev, dnb.prob * 1.45 + dnb.push - 1, 1e-3, 'DNB EV with push');
  const hw = aj.value.find((v) => v.market === '1X2' && v.selection === '1');
  near(hw.marketProb, (1 / 1.95) / (1 / 1.95 + 1 / 3.9 + 1 / 3.6), 1e-4, 'margin removed');
});

t('tiers, tags and verdicts follow the page rules', () => {
  const out = E.runSlate(input, {});
  const aj = out.fixtures.find((f) => f.id === 'sample-2');
  assert.strictEqual(aj.pick.label, 'Over 2.5 goals'); assert.strictEqual(aj.pick.tier, 'B'); assert.strictEqual(aj.pick.verdict, 'BET');
  assert.ok(aj.tags.includes('HIGHTOTAL'));
  for (const v of aj.value) {
    if (v.tags.includes('HIGHTOTAL')) assert.notStrictEqual(v.verdict, 'BET', 'HIGHTOTAL caps unders at LEAN');
    if (v.tags.some((x) => E.TAGS[x].hard)) assert.strictEqual(v.verdict, 'NO_BET', 'hard tag = no bet');
    if (v.verdict === 'BET') assert.ok(v.ev >= 0.05 && v.stake > 0 && v.stake <= 0.02);
    if (v.verdict === 'LEAN') assert.ok(v.ev > 0 && v.stake === 0);
  }
  const sp = out.fixtures.find((f) => f.id === 'sample-5');
  assert.strictEqual(sp.value.length, 0); assert.strictEqual(sp.pick.verdict, 'NO_BET'); // B downgraded to no edge by SPLIT
  const s = out.fixtures.filter((f) => f.status !== 'ok').map((f) => f.reason).sort();
  assert.deepStrictEqual(s, ['NO_TABLE', 'NO_TABLE', 'TEAM_NOT_FOUND']);
});

t('bad or missing data never stops the run', () => {
  const broken = JSON.parse(JSON.stringify(input));
  broken.leagues[0].table[0].home.w = 9; // PSV home W+D+L no longer equals P
  broken.leagues.push({ id: 'empty', name: 'Empty', table: [] }, { id: 'junk', table: [{ team: 'A' }, null, 5, { name: 'B', p: 'x' }] }, 'nonsense');
  broken.fixtures.push(null, { home: 'A' }, { league: 'empty', home: 'X', away: 'Y' }, { league: 'nl-eredivisie', home: 'Ajax', away: 'Ajax' },
    { league: 'nl-eredivisie', home: 'Ajax', away: 'PSV', odds: { '1X2': { 1: 'abc', X: 0.5, 2: null }, BTTS: 7 } });
  const out = E.runSlate(broken, {});
  const psv = out.fixtures.find((f) => f.id === 'sample-1');
  assert.ok(psv.tags.includes('DATA') && psv.pick.verdict === 'NO_BET');
  const reasons = out.fixtures.map((f) => f.reason || 'ok');
  for (const r of ['BAD_FIXTURE', 'NO_TABLE', 'SAME_TEAM']) assert.ok(reasons.includes(r), r);
  const last = out.fixtures[out.fixtures.length - 1];
  assert.strictEqual(last.status, 'ok'); assert.strictEqual(last.value.length, 0); assert.ok(last.warnings.length >= 3);
  assert.doesNotThrow(() => E.runSlate({}, {})); assert.doesNotThrow(() => E.runSlate(null, null));
  assert.doesNotThrow(() => E.renderSummaryMd(out)); assert.doesNotThrow(() => E.renderCsv(out));
});

t('early season, total-only tables, neutral venues', () => {
  const r = rng(7);
  const { league } = synthLeague(r, 'tiny', 10);
  const early = JSON.parse(JSON.stringify(league));
  for (const row of early.table) { row.home = { p: 2, w: 1, d: 0, l: 1, gf: 2, ga: 2 }; row.away = { p: 2, w: 1, d: 0, l: 1, gf: 2, ga: 2 }; }
  let out = E.runSlate({ leagues: [early], fixtures: [{ league: 'tiny', home: early.table[0].team, away: early.table[1].team }] }, {});
  assert.ok(out.fixtures[0].tags.includes('EARLY') && out.fixtures[0].pick.verdict === 'NO_BET');
  const total = { id: 'tot', name: 'Totals only', table: league.table.map((x) => ({ team: x.team, p: x.home.p + x.away.p, w: x.home.w + x.away.w, d: x.home.d + x.away.d, l: x.home.l + x.away.l, goals: `${x.home.gf + x.away.gf}:${x.home.ga + x.away.ga}` })) };
  out = E.runSlate({ leagues: [total], fixtures: [{ league: 'Totals only', home: total.table[0].team, away: total.table[1].team }, { league: 'tot', home: total.table[2].team, away: total.table[3].team, neutral: true }] }, {});
  assert.strictEqual(out.leagues[0].mode, 'overall');
  for (const f of out.fixtures) { assert.strictEqual(f.status, 'ok'); assert.ok(!f.tags.includes('CONFLICT') && !f.tags.includes('HASENS')); }
});

t('blocklist turns a failure zone into no-bet', () => {
  const cfg = { blocklist: [{ league: 'Eredivisie', market: 'OU', line: 2.5, selection: 'over', reason: 'test' }, { tag: 'SPLIT' }] };
  const out = E.runSlate(input, cfg);
  const aj = out.fixtures.find((f) => f.id === 'sample-2');
  assert.strictEqual(aj.pick.verdict, 'NO_BET'); assert.strictEqual(aj.pick.reason, 'BLOCKED');
  assert.ok(aj.value.find((v) => v.market === 'OU' && v.line === 2.5 && v.selection === 'over').tags.includes('BLOCKED'));
  const ga = out.fixtures.find((f) => f.id === 'sample-3');
  assert.ok(ga.value.every((v) => v.verdict === 'NO_BET'), 'SPLIT-tagged lines blocked');
  const off = E.runSlate(input, { leagues: { 'nl-eredivisie': { disabled: true } } });
  assert.ok(off.fixtures.every((f) => f.status !== 'ok'));
});

t('settle and failure-zone report', () => {
  const out = E.runSlate(input, { shrink: { auto: false, inflate: 1 } });
  const ledger = out.ledger.map((e) => ({ ...e }));
  const res = E.settleLedger(ledger, require('./sample/results.json'));
  assert.strictEqual(res.pending, 0);
  const psv = ledger.find((e) => e.fixtureId === 'sample-1');
  assert.strictEqual(psv.result, 'win'); near(psv.profit, 0.12, 1e-9, 'profit');
  const dnb = ledger.find((e) => e.fixtureId === 'sample-2' && e.market === 'DNB');
  assert.strictEqual(dnb.result, 'push'); assert.strictEqual(dnb.profit, 0);
  const aw = ledger.find((e) => e.fixtureId === 'sample-2' && e.market === '1X2' && e.selection === '1');
  assert.strictEqual(aw.result, 'lose'); near(aw.clv, 1.95 / 1.9 - 1, 1e-4, 'CLV');
  assert.strictEqual(E.settleLedger(ledger, require('./sample/results.json')).settled, 0, 'settling twice changes nothing');
  // synthetic ledger: a league where the model's 70% picks only hit 50%
  const fake = [];
  for (let i = 0; i < 120; i++) fake.push({ key: 'k' + i, kind: 'pick', league: i < 60 ? 'bad' : 'good', leagueName: i < 60 ? 'Bad League' : 'Good League', market: '1X2', line: null, selection: '1', prob: 0.7, push: 0, odds: 1.5, verdict: 'BET', tier: 'B+', tags: ['THIN'], result: i < 60 ? (i % 2 ? 'win' : 'lose') : (i % 10 < 7 ? 'win' : 'lose'), profit: 0 });
  for (const e of fake) e.profit = e.result === 'win' ? 0.5 : -1;
  const rep = E.buildReport(fake);
  const bad = rep.segments.find((s) => s.dim === 'league' && s.value === 'Bad League');
  const good = rep.segments.find((s) => s.dim === 'league' && s.value === 'Good League');
  assert.strictEqual(bad.status, 'FAILING'); assert.ok(bad.autoBlock); assert.notStrictEqual(good.status, 'FAILING');
  assert.ok(rep.suggestions.some((s) => s.league === 'bad' && s.autoBlock));
  assert.doesNotThrow(() => E.renderReportMd(rep));
});

t('calibration in simulation (true model known)', () => {
  // 300 synthetic leagues: tables from a first half-season, predict the return fixtures, compare with simulated results
  const r = rng(2026);
  const leagues = [], fixtures = [], truth = new Map();
  for (let k = 0; k < 300; k++) {
    const { league, returns } = synthLeague(r, 'S' + k, 18);
    leagues.push(league);
    returns.forEach((x, i) => { const id = `S${k}-${i}`; fixtures.push({ id, league: league.id, home: x.h.name, away: x.a.name }); truth.set(id, x.rate); });
  }
  const out = E.runSlate({ leagues, fixtures }, {});
  const buckets = new Map();
  let brier = 0, n = 0;
  for (const f of out.fixtures) {
    if (f.status !== 'ok') continue;
    const [lh, la] = truth.get(f.id), hg = poisson(r, lh), ag = poisson(r, la);
    const res = hg > ag ? 1 : hg === ag ? 'X' : 2;
    for (const s of [1, 'X', 2]) {
      const p = f.probs['1X2'][s], hit = res === s ? 1 : 0;
      brier += (p - hit) ** 2; n++;
      const b = Math.min(9, Math.floor(p * 10));
      if (!buckets.has(b)) buckets.set(b, [0, 0, 0]);
      const x = buckets.get(b); x[0]++; x[1] += p; x[2] += hit;
    }
  }
  const rows = [...buckets.entries()].sort((a, b) => a[0] - b[0]).filter(([, x]) => x[0] >= 400);
  console.log('       model said -> happened:  ' + rows.map(([, x]) => `${(100 * x[1] / x[0]).toFixed(0)}%->${(100 * x[2] / x[0]).toFixed(0)}%`).join('  '));
  for (const [, x] of rows) near(x[2] / x[0], x[1] / x[0], 0.035, 'calibration bucket');
  assert.ok(brier / n < 0.215, 'Brier ' + (brier / n).toFixed(4));
});

t('website files: index plus one file per league', () => {
  const out = E.runSlate(input, {});
  const site = E.buildSite(out);
  assert.ok(site.index.leagues.length === 2, 'Eredivisie + no-table group');
  const ere = site.index.leagues.find((l) => l.id === 'nl-eredivisie');
  assert.ok(site.files[ere.file].fixtures.length === 6 && ere.sides.includes('PSV Eindhoven'));
  assert.ok(site.index.best.every((b) => b.verdict === 'BET' || b.verdict === 'LEAN'));
  assert.ok(JSON.stringify(site).length < 400000);
  const vm = require('vm'), ctx = { globalThis: {} }; // the same file loads in a browser without module.exports
  vm.runInNewContext(require('fs').readFileSync(__dirname + '/engine.js', 'utf8'), ctx);
  assert.ok(ctx.globalThis.MatchModel && typeof ctx.globalThis.MatchModel.runSlate === 'function');
});

t('1,000 leagues in one nightly run', () => {
  const r = rng(99);
  const leagues = [], fixtures = [];
  for (let k = 0; k < 1000; k++) {
    const { league, returns } = synthLeague(r, 'L' + k, 14 + Math.floor(r() * 9));
    leagues.push(league);
    for (const x of returns.slice(0, 8)) fixtures.push({ league: league.id, home: x.h.name, away: x.a.name, odds: { '1X2': { 1: 2.4, X: 3.3, 2: 3.0 }, 'Over/Under': { '2.5': { over: 1.9, under: 1.9 } }, 'GG/NG': { yes: 1.8, no: 1.95 } } });
  }
  const t0 = Date.now();
  const out = E.runSlate({ leagues, fixtures }, {});
  const ms = Date.now() - t0;
  console.log(`       ${fixtures.length} fixtures in ${leagues.length} leagues: ${(ms / 1000).toFixed(1)} s`);
  assert.strictEqual(out.summary.predicted, fixtures.length);
  assert.ok(ms < 60000);
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
