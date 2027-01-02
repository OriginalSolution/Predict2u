'use strict';
/**
 * Match Model engine
 * Venue-split Poisson football model for nightly, unattended runs.
 *
 * In:  league tables (home/away splits), fixtures and decimal odds (e.g. scraped from SportyBet).
 * Out: expected goals, probabilities for every market, one principal pick per match with a tier
 *      (A+, A, B+, B), skip tags, value verdicts (BET / LEAN / NO_BET) at the given odds, and
 *      ledger entries so results can be settled and failure zones found.
 *
 * Same maths as the Eredivisie model page, generalised to any league:
 *   - attack/defence ratings per venue, shrunk toward overall form and the league mean
 *   - home edge = blend of this season's home goal share and a long-run prior, trusted by sample size
 *   - Poisson score grid with a Dixon-Coles low-score correction (rho)
 *   - per-league draw boost, calibrated halfway to the league's actual draw rate at 150 matches
 *
 * Pure Node.js (14+). No dependencies. See AGENTS.md for the input format and nightly routine.
 */

(function () {
const VERSION = '1.0.0';

const DEFAULTS = {
  minEV: 0.05,            // expected value needed for a BET verdict (5%)
  kellyFraction: 0.25,    // quarter Kelly
  maxStake: 0.02,         // stake cap: 2% of bankroll
  rho: -0.10,             // Dixon-Coles low-score correction
  maxGoals: 12,           // score grid runs 0..12 goals per side
  // Ratings are pulled toward the league average (attack/defence) and toward overall form (venue splits).
  // auto: each league's own table sets how hard to pull (empirical Bayes), starting from the spreads below.
  // auto false: fixed pseudo-games (the Eredivisie page used 6 / 9 / 16 / 30).
  shrink: {
    // tuned on simulated leagues (tight to wide spreads, 12-24 teams) so predicted chances match what happens
    auto: true, attackSpread: 0.27, defenceSpread: 0.24, venueAttackSpread: 0.06, venueDefenceSpread: 0.05, priorTeams: 12, inflate: 1.5,
    attack: 6, defence: 9, venueAttack: 16, venueDefence: 30, min: 2, max: 60, venueMin: 8, venueMax: 250
  },
  homeShare: { prior: 0.56, trustGoals: 550 },
  draw: { trustMatches: 150, minBoost: -0.3, maxBoost: 0.6 },
  tiers: { aPlus: 0.75, a: 0.65, bPlus: 0.58, dc: 0.80, dcBPlus: 0.86, dcFavMin: 0.45, side: 0.62, maxDowngrades: 2 },
  tags: {
    minTeamGames: 6, minLeagueMatches: 30, thinVenueGames: 7, splitPPG: 1.0, haSens: 0.08,
    highTotal: 4.0, longshot: 0.30, gap: 0.15, coinflipMax: 0.45, coinflipDiff: 0.10
  },
  leagues: {},    // per-league overrides: { "<league id or name>": { "homeSharePrior": 0.58, "minEV": 0.07, "disabled": true } }
  aliases: {},    // fixture team name -> table team name, e.g. { "Go Ahead Eagles": "GA Eagles" }
  blocklist: []   // [{ "league": "...", "market": "OU", "line": 2.5, "selection": "under", "tier": "B", "tag": "THIN", "reason": "..." }]
};

const TAGS = {
  EARLY:     { hard: true,  label: 'Too early',            text: 'A team has played fewer than 6 games, or the league fewer than 30 matches.' },
  DATA:      { hard: true,  label: 'Bad table row',        text: "A team's table numbers don't add up (W+D+L must equal P)." },
  BLOCKED:   { hard: true,  label: 'Blocked',              text: 'This league, market, tier or tag is on the blocklist after failing in settled results.' },
  CONFLICT:  { hard: true,  label: 'Conflict',             text: "The favourite changes depending on how much this season's home/away split is trusted." },
  COINFLIP:  { hard: true,  label: 'Coin flip',            text: "Neither side reaches 45% and they're within 10 points: no result bet." },
  LONGSHOT:  { hard: true,  label: 'Longshot',             text: 'The model gives it under 30%.' },
  GAP:       { hard: true,  label: 'Market disagrees',     text: 'Model and market differ by 15+ points: likely news the tables cannot see (injuries, rotation).' },
  NOVALUE:   { hard: true,  label: 'No value',             text: "The price is at or below the model's fair odds." },
  THIN:      { hard: false, label: 'Few venue games',      text: 'Home side has 7 or fewer home games, or away side 7 or fewer away games.' },
  SPLIT:     { hard: false, label: 'Venue form disagrees', text: "A side's home and away points per game differ by 1.0 or more." },
  HASENS:    { hard: false, label: 'Home-edge sensitive',  text: "The probability moves 8+ points between fully trusting and ignoring this season's home/away split." },
  HIGHTOTAL: { hard: false, label: 'High-scoring fixture', text: 'Expected goals total 4.0+, so unders and BTTS-no are fragile (capped at LEAN).' },
  THINEDGE:  { hard: false, label: 'Thin edge',            text: 'Positive value but below the minimum: LEAN, not BET.' }
};

const TIERS = ['A+', 'A', 'B+', 'B', 'NO_EDGE'];

// ---------------------------------------------------------------- small helpers
const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const rnd = (x, d = 4) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
function num(v) {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function mergeConfig(user) {
  const out = JSON.parse(JSON.stringify(DEFAULTS));
  (function merge(dst, src) {
    for (const [k, v] of Object.entries(src || {})) {
      if (k.startsWith('_')) continue; // "_comment" keys are notes
      if (isObj(v) && isObj(dst[k])) merge(dst[k], v);
      else dst[k] = v;
    }
  })(out, user || {});
  return out;
}

// ---------------------------------------------------------------- team names
const STRIP = new Set(['fc', 'cf', 'afc', 'sc', 'club', 'the', 'fk', 'sk', 'if', 'ff', 'bk', 'sv', 'vfl', 'vfb', 'tsg', 'calcio', 'de', 'da', 'do', 'cp']);
const ABBR = { utd: 'united', st: 'saint', ste: 'sainte' };
const MARKER = {
  jong: 'reserve', ii: 'reserve', b: 'reserve', reserves: 'reserve', res: 'reserve', u21: 'reserve', u23: 'reserve',
  u17: 'youth', u18: 'youth', u19: 'youth', u20: 'youth', youth: 'youth', academy: 'youth',
  women: 'women', w: 'women', wfc: 'women', fem: 'women', femenino: 'women', feminino: 'women', feminine: 'women',
  ladies: 'women', frauen: 'women', dames: 'women', vrouwen: 'women'
};

function normText(s) {
  return String(s == null ? '' : s)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
}
function toks(name) {
  const raw = normText(name).split(' ').filter(Boolean).map((w) => ABBR[w] || w);
  const kept = raw.filter((w) => !STRIP.has(w));
  return kept.length ? kept : raw;
}
// Reserve, youth and women's sides must never match the senior men's team, and vice versa.
// "Willem II" counts as a reserve marker on both sides, so it still matches itself.
function markerCat(tokens) {
  const set = new Set();
  for (const t of tokens) if (MARKER[t]) set.add(MARKER[t]);
  return [...set].sort().join(',');
}
function lev1(a, b) { // edit distance <= 1
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
function tokMatch(x, list) {
  for (const y of list) {
    if (x === y) return true;
    if (x.length >= 3 && y.startsWith(x)) return true;
    if (y.length >= 3 && x.startsWith(y)) return true;
    if (x.length >= 5 && y.length >= 5 && lev1(x, y)) return true;
  }
  if (x.length >= 2 && x.length <= 4) { // initials of consecutive words: "ga" = "go ahead"
    for (let i = 0; i + x.length <= list.length; i++) {
      let ok = true;
      for (let k = 0; k < x.length; k++) if (list[i + k][0] !== x[k]) { ok = false; break; }
      if (ok) return true;
    }
  }
  return false;
}
function cover(S, L) { let m = 0; for (const x of S) if (tokMatch(x, L)) m++; return m / S.length; }
function nameScore(A, B) {
  if (A.join(' ') === B.join(' ')) return 1.01;
  if (markerCat(A) !== markerCat(B)) return 0;
  if (A.length === B.length) return Math.min(cover(A, B), cover(B, A));
  return A.length < B.length ? cover(A, B) : cover(B, A);
}
function bigrams(s) { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; }
function dice(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const A = bigrams(a), B = bigrams(b); let inter = 0;
  for (const [g, c] of A) if (B.has(g)) inter += Math.min(c, B.get(g));
  return (2 * inter) / (a.length - 1 + b.length - 1);
}

function aliasFor(cfg, name) {
  const al = cfg.aliases || {};
  if (al[name] != null) return al[name];
  const k = normText(name);
  for (const [from, to] of Object.entries(al)) if (normText(from) === k) return to;
  return null;
}

function matchTeam(name, L, cfg) {
  const alias = aliasFor(cfg, name);
  if (alias != null) {
    const t = L.byKey.get(toks(alias).join(' '));
    if (t) return { team: t, how: 'alias' };
  }
  const A = toks(name);
  const exact = L.byKey.get(A.join(' '));
  if (exact) return { team: exact, how: 'exact' };
  const flat = A.join('');
  const scored = L.teams.map((t) => ({ t, s: nameScore(A, t.tokens), d: dice(flat, t.tokens.join('')) }));
  const full = scored.filter((x) => x.s >= 1);
  if (full.length === 1) return { team: full[0].t, how: 'tokens' };
  if (full.length > 1) {
    for (const x of full) x.two = cover(A, x.t.tokens) + cover(x.t.tokens, A);
    full.sort((x, y) => y.two - x.two);
    if (full[0].two - full[1].two > 0.01) return { team: full[0].t, how: 'tokens' };
    return { error: 'ambiguous', candidates: full.map((x) => x.t.name) };
  }
  scored.sort((x, y) => y.d - x.d);
  const best = scored[0], second = scored[1];
  if (best && best.d >= 0.85 && (!second || best.d - second.d >= 0.1) && markerCat(A) === markerCat(best.t.tokens)) {
    return { team: best.t, how: 'fuzzy' };
  }
  return { error: 'not found', closest: best ? best.t.name : null, similarity: best ? rnd(best.d, 2) : 0 };
}

// ---------------------------------------------------------------- tables
function pick(o, keys) { for (const k of keys) if (o[k] != null && o[k] !== '') return o[k]; return undefined; }
function parseRec(o) {
  if (!isObj(o)) return null;
  const x = {};
  for (const [k, v] of Object.entries(o)) x[k.toLowerCase().replace(/[\s_\-]/g, '')] = v;
  let gf = num(pick(x, ['gf', 'for', 'goalsfor', 'scored', 'goalsscored']));
  let ga = num(pick(x, ['ga', 'against', 'goalsagainst', 'conceded', 'goalsconceded']));
  const goals = pick(x, ['goals', 'gfga', 'score']);
  if ((gf == null || ga == null) && goals != null) {
    const m = String(goals).match(/(\d+)\s*[:\-\u2013]\s*(\d+)/);
    if (m) { gf = +m[1]; ga = +m[2]; }
  }
  const w = num(pick(x, ['w', 'won', 'wins', 'win']));
  const d = num(pick(x, ['d', 'drawn', 'draws', 'draw']));
  const l = num(pick(x, ['l', 'lost', 'losses', 'loss']));
  let p = num(pick(x, ['p', 'played', 'mp', 'gp', 'pld', 'games', 'matches']));
  if (p == null && w != null && d != null && l != null) p = w + d + l;
  if (p == null || gf == null || ga == null) return null;
  return { p, w, d, l, gf, ga };
}
function leagueCfg(cfg, id, name) {
  const out = {};
  for (const [k, v] of Object.entries(cfg.leagues || {})) {
    if (k === id || normText(k) === normText(name) || normText(k) === normText(id)) Object.assign(out, v);
  }
  return out;
}
function sameLeague(spec, L) {
  return spec === L.id || normText(spec) === normText(L.id) || normText(spec) === normText(L.name);
}

function buildLeague(raw, cfg) {
  const id = String(raw.id != null ? raw.id : raw.name != null ? raw.name : '');
  const L = { id, name: raw.name != null ? String(raw.name) : id, country: raw.country || null, ok: false,
    warnings: [], teams: [], byKey: new Map() };
  try {
    const lc = leagueCfg(cfg, L.id, L.name);
    L.lc = lc;
    if (lc.disabled) { L.reason = 'LEAGUE_DISABLED'; return L; }
    const rows = raw.table || raw.standings || raw.teams || [];
    if (!Array.isArray(rows) || rows.length === 0) { L.reason = 'NO_TABLE'; return L; }

    for (const r of rows) {
      if (!isObj(r)) continue;
      const nm = r.team != null ? r.team : r.name != null ? r.name : r.club;
      if (nm == null || String(nm).trim() === '') { L.warnings.push('A table row has no team name.'); continue; }
      const home = parseRec(r.home), away = parseRec(r.away);
      let all = parseRec(r.all || r.total || r.overall);
      if (!all && !home && !away) all = parseRec(r); // flat row: { team, p, w, d, l, gf, ga }
      const t = { name: String(nm).trim(), tokens: toks(nm), home, away, all: null, bad: [] };
      const check = (rec, lab) => {
        if (!rec) return;
        if ([rec.p, rec.gf, rec.ga, rec.w, rec.d, rec.l].some((v) => v != null && (v < 0 || !Number.isInteger(v)))) t.bad.push(lab + ': negative or non-whole numbers');
        if (rec.w != null && rec.d != null && rec.l != null && rec.w + rec.d + rec.l !== rec.p) t.bad.push(lab + ': W+D+L does not equal P');
      };
      check(home, 'home'); check(away, 'away'); check(all, 'total');
      if (home && away) {
        const sum = {
          p: home.p + away.p, gf: home.gf + away.gf, ga: home.ga + away.ga,
          w: home.w != null && away.w != null ? home.w + away.w : null,
          d: home.d != null && away.d != null ? home.d + away.d : null,
          l: home.l != null && away.l != null ? home.l + away.l : null
        };
        if (all && (all.p !== sum.p || all.gf !== sum.gf || all.ga !== sum.ga)) {
          L.warnings.push(t.name + ': total row differs from home + away; home + away used.');
        }
        t.all = sum;
      } else {
        t.all = all;
        if (home || away) L.warnings.push(t.name + ': only one venue split given; total used.');
      }
      if (!t.all) { L.warnings.push(t.name + ': no usable numbers.'); continue; }
      const key = t.tokens.join(' ');
      if (L.byKey.has(key)) { L.warnings.push('Duplicate team: ' + t.name); continue; }
      L.byKey.set(key, t);
      L.teams.push(t);
    }
    if (L.teams.length < 4) { L.reason = 'TOO_FEW_TEAMS'; return L; }

    L.mode = L.teams.every((t) => t.home && t.away) ? 'venue' : 'overall';
    if (L.mode === 'overall' && L.teams.some((t) => t.home && t.away)) L.warnings.push('Some teams lack home/away splits, so the whole league runs on total tables.');
    const S = (f) => L.teams.reduce((a, t) => a + f(t), 0);
    const known = (f) => L.teams.every((t) => f(t) != null);

    if (L.mode === 'venue') {
      const HP = S((t) => t.home.p), AP = S((t) => t.away.p);
      const HG = S((t) => t.home.gf), AG = S((t) => t.away.gf);
      if (!(HP > 0 && AP > 0 && HG > 0 && AG > 0)) { L.reason = 'NO_GAMES'; return L; }
      L.muH = HG / HP; L.muA = AG / AP;
      L.n = (HP + AP) / 2;
      L.goals = HG + AG;
      L.sS = L.muH / (L.muH + L.muA);
      if (Math.abs(HP - AP) > Math.max(2, 0.05 * L.n)) L.warnings.push(`Home games (${HP}) and away games (${AP}) don't balance: table may be partial or mid-round.`);
      const HGA = S((t) => t.home.ga), AGA = S((t) => t.away.ga);
      if (Math.abs(HG - AGA) > Math.max(3, 0.05 * L.goals) || Math.abs(AG - HGA) > Math.max(3, 0.05 * L.goals)) L.warnings.push("Goals scored and conceded don't balance: table may be partial or mid-round.");
      L.dObs = known((t) => t.home.d) && known((t) => t.away.d) ? (S((t) => t.home.d) + S((t) => t.away.d)) / (HP + AP) : null;
    } else {
      const P = S((t) => t.all.p), G = S((t) => t.all.gf);
      if (!(P > 0 && G > 0)) { L.reason = 'NO_GAMES'; return L; }
      L.n = P / 2;
      L.goals = G;
      L.muH = L.muA = G / P; // only used for display in overall mode
      L.sS = null;
      L.dObs = known((t) => t.all.d) ? S((t) => t.all.d) / P : null;
    }
    L.muT = L.mode === 'venue' ? L.muH + L.muA : 2 * L.muH;
    L.muAll = L.muT / 2;
    L.sP = lc.homeSharePrior != null ? lc.homeSharePrior : cfg.homeShare.prior;
    L.t = L.mode === 'venue' ? L.goals / (L.goals + cfg.homeShare.trustGoals) : 0;
    L.s = L.mode === 'venue' ? L.t * L.sS + (1 - L.t) * L.sP : L.sP;

    // ratings
    const SH = cfg.shrink;
    if (SH.auto) {
      const usable = L.teams.filter((t) => t.all.p > 0);
      L.k1a = ebK(usable.map((t) => t.all.gf / t.all.p), usable.map((t) => t.all.p), L.muAll, SH.attackSpread, SH, SH.min, SH.max);
      L.k1d = ebK(usable.map((t) => t.all.ga / t.all.p), usable.map((t) => t.all.p), L.muAll, SH.defenceSpread, SH, SH.min, SH.max);
      if (L.mode === 'venue') {
        L.k2a = ebVenueK(L, 'gf', SH.venueAttackSpread, SH);
        L.k2d = ebVenueK(L, 'ga', SH.venueDefenceSpread, SH);
      }
    } else {
      L.k1a = SH.attack; L.k1d = SH.defence; L.k2a = SH.venueAttack; L.k2d = SH.venueDefence;
    }
    const K1A = L.k1a, K1D = L.k1d, k2a = L.k2a, k2d = L.k2d;
    for (const t of L.teams) {
      const a = t.all;
      t.games = a.p;
      t.att = (a.gf + K1A * L.muAll) / (a.p + K1A) / L.muAll;
      t.de = (a.ga + K1D * L.muAll) / (a.p + K1D) / L.muAll;
      if (L.mode === 'venue') {
        t.hA = (t.home.gf + k2a * L.muH * t.att) / (t.home.p + k2a) / L.muH;
        t.hD = (t.home.ga + k2d * L.muA * t.de) / (t.home.p + k2d) / L.muA;
        t.aA = (t.away.gf + k2a * L.muA * t.att) / (t.away.p + k2a) / L.muA;
        t.aD = (t.away.ga + k2d * L.muH * t.de) / (t.away.p + k2d) / L.muH;
        const ppg = (r) => (r.w != null && r.d != null && r.p > 0 ? (3 * r.w + r.d) / r.p : null);
        t.ppgH = ppg(t.home); t.ppgA = ppg(t.away);
      } else {
        t.hA = t.aA = t.att; t.hD = t.aD = t.de;
      }
      t.net = L.muAll * (t.att - t.de);
    }

    // draw boost: model draw rate moves from the plain grid toward the league's actual rate,
    // halfway at 150 matches (trustMatches), more as the season grows
    const M = cfg.maxGoals, rho = cfg.rho, ds = [];
    for (const h of L.teams) for (const a of L.teams) {
      if (h === a) continue;
      const [lh, la] = lambdas(L, h, a, L.t, false);
      ds.push(drawMass(lh, la, rho, M));
    }
    const avgDraw = (delta) => ds.reduce((acc, d) => acc + ((1 + delta) * d) / (1 + delta * d), 0) / ds.length;
    L.drawRaw = avgDraw(0);
    const w = L.n / (L.n + cfg.draw.trustMatches);
    L.drawTarget = L.dObs != null ? L.drawRaw + w * (L.dObs - L.drawRaw) : L.drawRaw;
    let lo = cfg.draw.minBoost, hi = cfg.draw.maxBoost;
    if (avgDraw(lo) >= L.drawTarget) L.delta = lo;
    else if (avgDraw(hi) <= L.drawTarget) L.delta = hi;
    else {
      for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (avgDraw(mid) < L.drawTarget) lo = mid; else hi = mid; }
      L.delta = (lo + hi) / 2;
    }
    L.drawModel = avgDraw(L.delta);
    L.ok = true;
  } catch (e) {
    L.ok = false;
    L.reason = 'LEAGUE_ERROR';
    L.warnings.push('Error: ' + e.message);
  }
  return L;
}

// ---------------------------------------------------------------- shrinkage (empirical Bayes)
// Observed spread of team scoring rates = true spread + luck. Luck per team is about 1/(mu * games).
// What is left is the true spread; blended with a prior spread so one odd season cannot swing it.
// Returns pseudo-games k: rating = (goals + k * average) / (games + k).
function ebK(rates, games, mu, priorSpread, SH, lo, hi) {
  const n = rates.length;
  if (n < 3) return clamp(1 / (mu * priorSpread * priorSpread), lo, hi);
  const rel = rates.map((r) => r / mu), mean = rel.reduce((a, b) => a + b, 0) / n;
  const varObs = rel.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1);
  const luck = games.reduce((a, g) => a + 1 / (mu * Math.max(g, 1)), 0) / n;
  const tau2 = (n * Math.max(0, varObs - luck) + SH.priorTeams * priorSpread * priorSpread) / (n + SH.priorTeams);
  return clamp((SH.inflate || 1) / (mu * tau2), lo, hi);
}
// Venue splits: how much a team's home and away rates genuinely differ beyond the league-wide home edge.
function ebVenueK(L, field, priorSpread, SH) {
  const ts = L.teams.filter((t) => t.home.p > 0 && t.away.p > 0);
  const n = ts.length;
  // scoring: home rate vs league home average, away rate vs league away average (conceding mirrors it)
  const [muHome, muAway] = field === 'gf' ? [L.muH, L.muA] : [L.muA, L.muH];
  const d = ts.map((t) => t.home[field] / t.home.p / muHome - t.away[field] / t.away.p / muAway);
  const luck = ts.reduce((a, t) => a + 1 / (muHome * t.home.p) + 1 / (muAway * t.away.p), 0) / Math.max(n, 1);
  let sv2 = priorSpread * priorSpread;
  if (n >= 3) {
    const mean = d.reduce((a, b) => a + b, 0) / n;
    const varObs = d.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1);
    sv2 = (n * Math.max(0, varObs - luck) / 4 + SH.priorTeams * priorSpread * priorSpread) / (n + SH.priorTeams);
  }
  return clamp((SH.inflate || 1) / (L.muAll * sv2), SH.venueMin, SH.venueMax);
}

// ---------------------------------------------------------------- maths
function lambdas(L, h, a, t, neutral) {
  let lh, la;
  if (neutral) { lh = L.muAll * h.att * a.de; la = L.muAll * a.att * h.de; }
  else if (L.mode === 'venue') {
    const s = t * L.sS + (1 - t) * L.sP;
    lh = L.muT * s * h.hA * a.aD; la = L.muT * (1 - s) * a.aA * h.hD;
  } else {
    lh = L.muT * L.sP * h.att * a.de; la = L.muT * (1 - L.sP) * a.att * h.de;
  }
  return [clamp(lh, 0.02, 8), clamp(la, 0.02, 8)];
}
function poisArr(l, M) { const a = new Float64Array(M + 1); a[0] = Math.exp(-l); for (let k = 1; k <= M; k++) a[k] = (a[k - 1] * l) / k; return a; }
function tau(i, j, lh, la, rho) {
  if (i === 0 && j === 0) return 1 - lh * la * rho;
  if (i === 0 && j === 1) return 1 + lh * rho;
  if (i === 1 && j === 0) return 1 + la * rho;
  if (i === 1 && j === 1) return 1 - rho;
  return 1;
}
function scoreGrid(lh, la, rho, delta, M) {
  const ph = poisArr(lh, M), pa = poisArr(la, M), G = new Array(M + 1);
  let s = 0;
  for (let i = 0; i <= M; i++) {
    const row = new Float64Array(M + 1);
    for (let j = 0; j <= M; j++) {
      let p = ph[i] * pa[j] * tau(i, j, lh, la, rho);
      if (i === j) p *= 1 + delta;
      if (!(p > 0)) p = 0;
      row[j] = p; s += p;
    }
    G[i] = row;
  }
  for (let i = 0; i <= M; i++) for (let j = 0; j <= M; j++) G[i][j] /= s;
  return G;
}
function drawMass(lh, la, rho, M) {
  const ph = poisArr(lh, M), pa = poisArr(la, M);
  let s = 0, d = 0;
  for (let i = 0; i <= M; i++) for (let j = 0; j <= M; j++) {
    let p = ph[i] * pa[j] * tau(i, j, lh, la, rho);
    if (!(p > 0)) p = 0;
    s += p; if (i === j) d += p;
  }
  return d / s;
}
function marketsOf(G) {
  const M = G.length - 1;
  let H = 0, D = 0, A = 0, by = 0;
  const tot = new Float64Array(2 * M + 1), hm = new Float64Array(M + 1), am = new Float64Array(M + 1), mg = new Float64Array(2 * M + 1);
  for (let i = 0; i <= M; i++) for (let j = 0; j <= M; j++) {
    const p = G[i][j];
    if (i > j) H += p; else if (i === j) D += p; else A += p;
    if (i > 0 && j > 0) by += p;
    tot[i + j] += p; hm[i] += p; am[j] += p; mg[i - j + M] += p;
  }
  return { H, D, A, by, tot, hm, am, mg, M };
}
function lineSplit(dist, line) {
  let over = 0, under = 0, push = 0;
  for (let k = 0; k < dist.length; k++) { if (k > line) over += dist[k]; else if (k < line) under += dist[k]; else push += dist[k]; }
  return { over, under, push };
}
// probability that a selection wins / is void (push)
function selProb(m, market, line, sel) {
  switch (market) {
    case '1X2': return { win: sel === '1' ? m.H : sel === 'X' ? m.D : m.A, push: 0 };
    case 'DC': return { win: sel === '1X' ? m.H + m.D : sel === '12' ? m.H + m.A : m.D + m.A, push: 0 };
    case 'DNB': return { win: sel === '1' ? m.H : m.A, push: m.D };
    case 'BTTS': return { win: sel === 'yes' ? m.by : 1 - m.by, push: 0 };
    case 'OU': case 'HOME_OU': case 'AWAY_OU': {
      const r = lineSplit(market === 'OU' ? m.tot : market === 'HOME_OU' ? m.hm : m.am, line);
      return { win: sel === 'over' ? r.over : r.under, push: r.push };
    }
    case 'EHCP': { // home handicap `line`: adjusted margin = (home - away) + line
      let w1 = 0, x = 0, w2 = 0;
      for (let k = 0; k < m.mg.length; k++) {
        const mm = k - m.M + line;
        if (mm > 0) w1 += m.mg[k]; else if (mm === 0) x += m.mg[k]; else w2 += m.mg[k];
      }
      return { win: sel === '1' ? w1 : sel === 'X' ? x : w2, push: 0 };
    }
    default: return null;
  }
}

// ---------------------------------------------------------------- odds parsing
const MARKET_ALIASES = [
  ['1X2', ['1x2', 'matchresult', 'fulltimeresult', 'ftresult', '3way', 'result', 'matchwinner', 'winner']],
  ['DC', ['doublechance', 'dc']],
  ['DNB', ['drawnobet', 'dnb']],
  ['BTTS', ['bothteamstoscore', 'btts', 'ggng', 'gg', 'goalgoal']],
  ['HOME_OU', ['hometeamoverunder', 'hometeamtotal', 'homeoverunder', 'hometotal', 'homeou', 'team1overunder', 'team1total', 'homegoals']],
  ['AWAY_OU', ['awayteamoverunder', 'awayteamtotal', 'awayoverunder', 'awaytotal', 'awayou', 'team2overunder', 'team2total', 'awaygoals']],
  ['OU', ['goalsoverunder', 'overunder', 'totalgoals', 'totals', 'total', 'goals', 'ou']],
  ['EHCP', ['europeanhandicap', '3wayhandicap', 'handicap', 'ehcp', 'hcp']]
];
const ALIAS_LIST = [];
for (const [code, list] of MARKET_ALIASES) for (const a of list) ALIAS_LIST.push([a, code]);
ALIAS_LIST.sort((x, y) => y[0].length - x[0].length);

function canonMarket(key) {
  const s = String(key).toLowerCase().replace(/[\s_\/()]/g, '').replace(/-(?=[a-z])/g, '');
  for (const [a, code] of ALIAS_LIST) {
    if (s === a) return { market: code, line: null };
    if (s.startsWith(a)) {
      const rest = s.slice(a.length);
      if (/^[+\-]?\d+([.,]\d+)?$/.test(rest) || /^\d+:\d+$/.test(rest)) return { market: code, line: rest };
    }
  }
  return null;
}
const LINE_MARKETS = new Set(['OU', 'HOME_OU', 'AWAY_OU', 'EHCP']);
function parseLine(market, v) {
  if (v == null) return null;
  const s = String(v).trim().replace(',', '.');
  if (market === 'EHCP') {
    const m = s.match(/^\(?(\d+)\s*:\s*(\d+)\)?$/);
    const n = m ? +m[1] - +m[2] : Number(s);
    return Number.isInteger(n) ? n : null;
  }
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && Math.abs(n * 2 - Math.round(n * 2)) < 1e-9 ? n : null; // whole and half lines only
}
function canonSel(market, k) {
  const s = String(k).toLowerCase().replace(/[\s_\-]/g, '');
  if (market === '1X2' || market === 'DNB' || market === 'EHCP') {
    if (['1', 'home', 'h', 'w1', 'homewin'].includes(s)) return '1';
    if (['x', 'draw', 'd', 'tie'].includes(s)) return market === 'DNB' ? null : 'X';
    if (['2', 'away', 'a', 'w2', 'awaywin'].includes(s)) return '2';
  } else if (market === 'DC') {
    if (['1x', 'homeordraw', '1orx', 'homedraw'].includes(s)) return '1X';
    if (['12', 'homeoraway', '1or2', 'homeaway', 'nodraw'].includes(s)) return '12';
    if (['x2', 'draworaway', 'xor2', 'drawaway'].includes(s)) return 'X2';
  } else if (market === 'BTTS') {
    if (['yes', 'y', 'gg', 'goal'].includes(s)) return 'yes';
    if (['no', 'n', 'ng', 'nogoal'].includes(s)) return 'no';
  } else if (LINE_MARKETS.has(market)) {
    if (['over', 'o', '+', 'ov'].includes(s)) return 'over';
    if (['under', 'u', '-', 'un'].includes(s)) return 'under';
  }
  return null;
}
function oddsVal(v) { const n = num(v); return n != null && n > 1.0001 && n < 10000 ? n : null; }

function parseOdds(odds, warnFn) {
  const offers = [], seen = new Set(), unknown = [];
  const warn = warnFn || (() => {});
  if (!isObj(odds)) return offers;
  const add = (market, line, sel, v) => {
    const o = oddsVal(v);
    if (o == null) { warn(`Bad odds value ${JSON.stringify(v)} for ${market}${line != null ? ' ' + line : ''} ${sel}`); return; }
    const k = market + '|' + (line == null ? '' : line) + '|' + sel;
    if (seen.has(k)) return;
    seen.add(k); offers.push({ market, line, sel, odds: o });
  };
  for (const [mk, val] of Object.entries(odds)) {
    const cm = canonMarket(mk);
    if (!cm) { unknown.push(mk); continue; }
    const { market } = cm;
    if (!isObj(val)) { warn('Market ' + mk + ' should be an object of selections'); continue; }
    if (LINE_MARKETS.has(market)) {
      if (cm.line != null) { // line in the market key: "OU2.5": { over, under }
        const line = parseLine(market, cm.line);
        if (line == null) { warn('Unsupported line in ' + mk); continue; }
        for (const [sk, v] of Object.entries(val)) { const sel = canonSel(market, sk); if (sel) add(market, line, sel, v); else warn(`Unknown selection ${sk} in ${mk}`); }
        continue;
      }
      for (const [lk, sub] of Object.entries(val)) {
        if (isObj(sub)) { // "OU": { "2.5": { over, under } }
          const line = parseLine(market, lk);
          if (line == null) { warn(`Unsupported line ${lk} in ${mk} (quarter lines are not supported)`); continue; }
          for (const [sk, v] of Object.entries(sub)) { const sel = canonSel(market, sk); if (sel) add(market, line, sel, v); else warn(`Unknown selection ${sk} in ${mk} ${lk}`); }
        } else { // "OU": { "over2.5": 1.4, "under2.5": 2.9 }
          const m = String(lk).toLowerCase().replace(/\s+/g, '').match(/^(over|under|o|u)([\d.,]+)$/);
          const line = m ? parseLine(market, m[2]) : null;
          if (!m || line == null) { warn(`Unknown selection ${lk} in ${mk}`); continue; }
          add(market, line, canonSel(market, m[1]), sub);
        }
      }
    } else {
      for (const [sk, v] of Object.entries(val)) { const sel = canonSel(market, sk); if (sel) add(market, null, sel, v); else warn(`Unknown selection ${sk} in ${mk}`); }
    }
  }
  if (unknown.length) warn(`Ignored ${unknown.length} unsupported market${unknown.length > 1 ? 's' : ''}: ${unknown.slice(0, 6).join(', ')}${unknown.length > 6 ? ', \u2026' : ''}`);
  return offers;
}
const GROUP = { '1X2': ['1', 'X', '2'], EHCP: ['1', 'X', '2'], DC: ['1X', '12', 'X2'], DNB: ['1', '2'], BTTS: ['yes', 'no'], OU: ['over', 'under'], HOME_OU: ['over', 'under'], AWAY_OU: ['over', 'under'] };
// Bookmaker probability with the margin removed proportionally within each complete market.
function marketProbs(offers) {
  const groups = new Map();
  for (const o of offers) { const k = o.market + '|' + (o.line == null ? '' : o.line); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o); }
  for (const list of groups.values()) {
    const need = GROUP[list[0].market];
    const complete = need.every((s) => list.some((o) => o.sel === s));
    const sum = list.reduce((a, o) => a + 1 / o.odds, 0);
    const scale = list[0].market === 'DC' ? 2 : 1;
    for (const o of list) {
      o.margin = complete ? rnd(sum / scale - 1, 4) : null;
      o.marketProb = complete ? ((1 / o.odds) / sum) * scale : 1 / o.odds;
      o.marginRemoved = complete;
    }
  }
}

// ---------------------------------------------------------------- labels
function fmtLine(x) { return x > 0 ? '+' + x : String(x); }
function labelOf(market, line, sel, home, away) {
  switch (market) {
    case '1X2': return sel === '1' ? `${home} to win` : sel === '2' ? `${away} to win` : 'Draw';
    case 'DC': return sel === '1X' ? `${home} or draw` : sel === 'X2' ? `${away} or draw` : `${home} or ${away}`;
    case 'DNB': return `${sel === '1' ? home : away} (draw no bet)`;
    case 'BTTS': return sel === 'yes' ? 'Both teams to score' : 'Not both teams to score';
    case 'OU': return `${sel === 'over' ? 'Over' : 'Under'} ${line} goals`;
    case 'HOME_OU': return `${home} ${sel} ${line} goals`;
    case 'AWAY_OU': return `${away} ${sel} ${line} goals`;
    case 'EHCP': return sel === '1' ? `${home} ${fmtLine(line)} (handicap)` : sel === '2' ? `${away} ${fmtLine(-line)} (handicap)` : `Handicap draw (${home} ${fmtLine(line)})`;
    default: return `${market} ${line != null ? line + ' ' : ''}${sel}`;
  }
}
// which fixture-level tags touch which selection
function family(market, sel) {
  if (market === '1X2') return sel === 'X' ? 'dr' : 'res';
  if (market === 'DC') return sel === '12' ? 'dr' : 'res';
  if (market === 'DNB') return 'res';
  if (market === 'EHCP') return sel === 'X' ? 'dr' : 'res';
  if (market === 'BTTS') return sel === 'no' ? 'und' : 'tot';
  return sel === 'under' ? 'und' : 'tot';
}

function blockHit(cfg, ctx) {
  for (const b of cfg.blocklist || []) {
    if (!isObj(b)) continue;
    const fields = ['league', 'market', 'selection', 'line', 'tier', 'tag'].filter((k) => b[k] != null);
    if (!fields.length) continue;
    if (b.league != null && !sameLeague(String(b.league), ctx.L)) continue;
    if (b.market != null && String(b.market).toUpperCase() !== ctx.market) continue;
    if (b.selection != null && String(b.selection) !== String(ctx.sel)) continue;
    if (b.line != null && Number(b.line) !== ctx.line) continue;
    if (b.tier != null && b.tier !== ctx.tier) continue;
    if (b.tag != null && !(ctx.tags || []).includes(b.tag)) continue;
    return b;
  }
  return null;
}

// ---------------------------------------------------------------- one fixture
function kellyStake(pW, pPush, o, cfg, soft) {
  const pL = 1 - pW - pPush;
  const f = (pW * (o - 1) - pL) / ((o - 1) * (pW + pL));
  if (!(f > 0)) return 0;
  let st = Math.min(cfg.maxStake, cfg.kellyFraction * f);
  if (soft) st /= 2;
  return rnd(st, 4);
}

function valueLine(o, X) {
  const { m, m0, m1, ft, cfg, L, minEV } = X;
  const p = selProb(m, o.market, o.line, o.sel);
  const p0 = selProb(m0, o.market, o.line, o.sel).win, p1 = selProb(m1, o.market, o.line, o.sel).win;
  const ev = p.win * o.odds + p.push - 1;
  const pCmp = p.push > 0 ? p.win / (1 - p.push) : p.win; // two-way market prices exclude the void outcome
  const tags = [];
  if (ev <= 0) tags.push('NOVALUE');
  if (p.win < cfg.tags.longshot) tags.push('LONGSHOT');
  if (o.marketProb != null && Math.abs(pCmp - o.marketProb) > cfg.tags.gap) tags.push('GAP');
  const fam = family(o.market, o.sel);
  if ((fam === 'res' || fam === 'dr') && ft.includes('CONFLICT')) tags.push('CONFLICT');
  if (fam === 'res' && ft.includes('COINFLIP')) tags.push('COINFLIP');
  if (fam === 'und' && ft.includes('HIGHTOTAL')) tags.push('HIGHTOTAL');
  if (Math.abs(p0 - p1) >= cfg.tags.haSens) tags.push('HASENS');
  for (const k of ['THIN', 'SPLIT', 'EARLY', 'DATA']) if (ft.includes(k)) tags.push(k);
  const promoted = blockHit(cfg, { L, market: o.market, line: o.line, sel: o.sel, tags });
  if (promoted) tags.push('BLOCKED');
  const hard = tags.some((k) => TAGS[k].hard);
  let verdict = 'NO_BET', stake = 0;
  if (!hard) {
    if (ev >= minEV && !tags.includes('HIGHTOTAL')) {
      verdict = 'BET';
      stake = kellyStake(p.win, p.push, o.odds, cfg, tags.some((k) => !TAGS[k].hard));
    } else {
      verdict = 'LEAN';
      if (ev < minEV) tags.push('THINEDGE');
    }
  }
  return {
    market: o.market, line: o.line, selection: o.sel, label: labelOf(o.market, o.line, o.sel, X.home, X.away),
    prob: rnd(p.win), push: p.push ? rnd(p.push) : 0,
    fair: rnd((1 - p.push) / p.win, 2), minOdds: rnd((1 + minEV - p.push) / p.win, 2),
    odds: o.odds, marketProb: rnd(o.marketProb), marginRemoved: o.marginRemoved, ev: rnd(ev),
    verdict, stake, tags, blockedBy: promoted ? promoted.reason || null : undefined
  };
}

function principalPick(X) {
  const { m, m0, m1, ft, cfg } = X;
  const T = cfg.tiers;
  if (ft.includes('CONFLICT')) return { tier: 'CONFLICT', verdict: 'NO_BET', reason: 'CONFLICT' };
  const fav = m.H >= m.A ? '1' : '2';
  const pw = fav === '1' ? m.H : m.A, dc = pw + m.D;
  let pk = null;
  if (!ft.includes('COINFLIP')) {
    if (pw >= T.bPlus) pk = { market: '1X2', line: null, sel: fav, p: pw, base: pw >= T.aPlus ? 0 : pw >= T.a ? 1 : 2 };
    else if (dc >= T.dc && pw >= T.dcFavMin) pk = { market: 'DC', line: null, sel: fav === '1' ? '1X' : 'X2', p: dc, base: dc >= T.dcBPlus ? 2 : 3 };
  }
  if (!pk) {
    const o25 = lineSplit(m.tot, 2.5).over;
    const side = [['OU', 2.5, 'over', o25], ['OU', 2.5, 'under', 1 - o25], ['BTTS', null, 'yes', m.by], ['BTTS', null, 'no', 1 - m.by]].sort((a, b) => b[3] - a[3])[0];
    if (side[3] >= T.side) pk = { market: side[0], line: side[1], sel: side[2], p: side[3], base: 3 };
  }
  if (!pk) return { tier: 'NO_EDGE', verdict: 'NO_BET', reason: 'NO_EDGE' };
  const why = [];
  if (ft.includes('THIN')) why.push('THIN');
  if (ft.includes('SPLIT')) why.push('SPLIT');
  const sens = selProb(m0, pk.market, pk.line, pk.sel).win - selProb(m1, pk.market, pk.line, pk.sel).win;
  if (Math.abs(sens) >= cfg.tags.haSens) why.push('HASENS');
  if (ft.includes('HIGHTOTAL') && (pk.sel === 'under' || (pk.market === 'BTTS' && pk.sel === 'no'))) why.push('HIGHTOTAL');
  const tier = TIERS[Math.min(4, pk.base + Math.min(T.maxDowngrades, why.length))];
  return {
    market: pk.market, line: pk.line, selection: pk.sel, label: labelOf(pk.market, pk.line, pk.sel, X.home, X.away),
    prob: rnd(pk.p), fair: rnd(1 / pk.p, 2), minOdds: rnd((1 + X.minEV) / pk.p, 2),
    baseTier: TIERS[pk.base], tier, downgrades: why, homeEdgeSwing: rnd(sens)
  };
}

function predictFixture(L, h, a, fx, cfg) {
  const M = cfg.maxGoals, rho = cfg.rho, neutral = !!fx.neutral;
  const [lh, la] = lambdas(L, h, a, L.t, neutral);
  const m = marketsOf(scoreGrid(lh, la, rho, L.delta, M));
  let m0 = m, m1 = m;
  if (L.mode === 'venue' && !neutral) {
    m0 = marketsOf(scoreGrid(...lambdas(L, h, a, 0, false), rho, L.delta, M));
    m1 = marketsOf(scoreGrid(...lambdas(L, h, a, 1, false), rho, L.delta, M));
  }
  const tg = cfg.tags, ft = [];
  if (h.games < tg.minTeamGames || a.games < tg.minTeamGames || L.n < tg.minLeagueMatches) ft.push('EARLY');
  if (h.bad.length || a.bad.length) ft.push('DATA');
  if (L.mode === 'venue' ? (h.home.p <= tg.thinVenueGames || a.away.p <= tg.thinVenueGames)
    : (h.games <= 2 * tg.thinVenueGames || a.games <= 2 * tg.thinVenueGames)) ft.push('THIN');
  const split = (t) => t.ppgH != null && t.ppgA != null && Math.abs(t.ppgH - t.ppgA) >= tg.splitPPG;
  if (L.mode === 'venue' && (split(h) || split(a))) ft.push('SPLIT');
  if ((m0.H - m0.A) * (m1.H - m1.A) < 0) ft.push('CONFLICT');
  if (m.H < tg.coinflipMax && m.A < tg.coinflipMax && Math.abs(m.H - m.A) < tg.coinflipDiff) ft.push('COINFLIP');
  if (lh + la >= tg.highTotal) ft.push('HIGHTOTAL');

  const warnings = [];
  const offers = parseOdds(fx.odds, (w) => warnings.push(w));
  marketProbs(offers);
  const minEV = L.lc && L.lc.minEV != null ? L.lc.minEV : cfg.minEV;
  const X = { m, m0, m1, ft, cfg, L, minEV, home: String(fx.home), away: String(fx.away) };
  const value = offers.map((o) => valueLine(o, X));
  const order = { BET: 0, LEAN: 1, NO_BET: 2 };
  value.sort((x, y) => order[x.verdict] - order[y.verdict] || y.ev - x.ev);

  const pk = principalPick(X);
  if (pk.market) {
    const hardFixture = ft.filter((k) => k === 'EARLY' || k === 'DATA');
    const blocked = blockHit(cfg, { L, market: pk.market, line: pk.line, sel: pk.selection, tier: pk.tier, tags: ft.concat(pk.downgrades) });
    const vl = value.find((v) => v.market === pk.market && v.line === pk.line && v.selection === pk.selection);
    if (vl) Object.assign(pk, { odds: vl.odds, marketProb: vl.marketProb, ev: vl.ev, stake: vl.stake, valueTags: vl.tags, verdict: vl.verdict });
    if (pk.tier === 'NO_EDGE') { pk.verdict = 'NO_BET'; pk.reason = 'NO_EDGE'; pk.stake = 0; }
    else if (hardFixture.length) { pk.verdict = 'NO_BET'; pk.reason = hardFixture.join(','); pk.stake = 0; }
    else if (blocked) {
      pk.verdict = 'NO_BET'; pk.reason = 'BLOCKED'; pk.blockedBy = blocked.reason || null; pk.stake = 0;
      if (vl && vl.verdict !== 'NO_BET') { vl.verdict = 'NO_BET'; vl.stake = 0; if (!vl.tags.includes('BLOCKED')) vl.tags.push('BLOCKED'); }
    }
    else if (!vl) { pk.verdict = 'NO_PRICE'; pk.reason = 'No odds given for this selection'; }
    else if (pk.verdict === 'NO_BET') pk.reason = vl.tags.filter((k) => TAGS[k].hard).join(',');
  }

  const probs = {
    '1X2': { 1: rnd(m.H), X: rnd(m.D), 2: rnd(m.A) },
    DC: { '1X': rnd(m.H + m.D), 12: rnd(m.H + m.A), X2: rnd(m.D + m.A) },
    DNB: { 1: rnd(m.H / (m.H + m.A)), 2: rnd(m.A / (m.H + m.A)) },
    OU: {}, BTTS: { yes: rnd(m.by), no: rnd(1 - m.by) }, HOME_OU: {}, AWAY_OU: {}, EHCP: {}
  };
  for (const ln of [0.5, 1.5, 2.5, 3.5, 4.5]) { const r = lineSplit(m.tot, ln); probs.OU[ln] = { over: rnd(r.over), under: rnd(r.under) }; }
  for (const ln of [0.5, 1.5, 2.5]) {
    const rh = lineSplit(m.hm, ln), ra = lineSplit(m.am, ln);
    probs.HOME_OU[ln] = { over: rnd(rh.over), under: rnd(rh.under) };
    probs.AWAY_OU[ln] = { over: rnd(ra.over), under: rnd(ra.under) };
  }
  for (const ln of [-1, 1]) probs.EHCP[fmtLine(ln)] = { 1: rnd(selProb(m, 'EHCP', ln, '1').win), X: rnd(selProb(m, 'EHCP', ln, 'X').win), 2: rnd(selProb(m, 'EHCP', ln, '2').win) };

  const G = scoreGrid(lh, la, rho, L.delta, M), cells = [];
  for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) cells.push([i + '-' + j, G[i][j]]);
  cells.sort((x, y) => y[1] - x[1]);

  return {
    xg: { home: rnd(lh, 2), away: rnd(la, 2), total: rnd(lh + la, 2) },
    probs,
    topScores: cells.slice(0, 6).map(([s, p]) => [s, rnd(p)]),
    homeEdge: L.mode === 'venue' && !neutral
      ? { trust: rnd(L.t, 3), ifIgnored: { 1: rnd(m0.H), X: rnd(m0.D), 2: rnd(m0.A) }, ifFullyTrusted: { 1: rnd(m1.H), X: rnd(m1.D), 2: rnd(m1.A) } }
      : null,
    tags: ft,
    pick: pk,
    value,
    warnings
  };
}

// ---------------------------------------------------------------- the nightly slate
function findLeague(fx, idx, cfg) {
  if (fx.league != null && fx.league !== '') {
    const L = idx.byId.get(String(fx.league)) || idx.byName.get(normText(fx.league));
    return L ? { L } : { reason: 'NO_TABLE', detail: `No table supplied for league "${fx.league}" (cup, friendly or missing table).` };
  }
  const hits = idx.list.filter((L) => L.ok && matchTeam(fx.home, L, cfg).team && matchTeam(fx.away, L, cfg).team);
  if (hits.length === 1) return { L: hits[0] };
  return hits.length
    ? { reason: 'AMBIGUOUS_LEAGUE', detail: 'Both teams appear in more than one table: ' + hits.map((L) => L.name).join(', ') }
    : { reason: 'NO_TABLE', detail: 'No single table contains both teams (cup tie or missing table).' };
}

function leagueInfo(L) {
  return {
    id: L.id, name: L.name, country: L.country, ok: L.ok, reason: L.reason || null, mode: L.mode || null,
    teams: L.teams.length, matches: L.n != null ? L.n : null,
    goalsPerMatch: rnd(L.muT, 3), homeGoals: L.mode === 'venue' ? rnd(L.muH, 3) : null, awayGoals: L.mode === 'venue' ? rnd(L.muA, 3) : null,
    homeShare: L.ok ? { season: rnd(L.sS, 4), prior: L.sP, trust: rnd(L.t, 3), used: rnd(L.s, 4) } : null,
    draws: L.ok ? { actual: rnd(L.dObs, 4), plainModel: rnd(L.drawRaw, 4), model: rnd(L.drawModel, 4), boost: rnd(L.delta, 4) } : null,
    shrink: L.ok ? { attack: rnd(L.k1a, 1), defence: rnd(L.k1d, 1), venueAttack: L.k2a != null ? rnd(L.k2a, 1) : null, venueDefence: L.k2d != null ? rnd(L.k2d, 1) : null } : null,
    warnings: L.warnings
  };
}

function runSlate(input, userConfig) {
  const cfg = mergeConfig(userConfig);
  input = input || {};
  const started = Date.now();
  const leagues = (Array.isArray(input.leagues) ? input.leagues : []).map((raw) => buildLeague(isObj(raw) ? raw : {}, cfg));
  const idx = { list: leagues, byId: new Map(), byName: new Map() };
  for (const L of leagues) { if (!idx.byId.has(L.id)) idx.byId.set(L.id, L); const k = normText(L.name); if (!idx.byName.has(k)) idx.byName.set(k, L); }

  const fixtures = [], ledger = [];
  const date = input.date || null;
  for (const fx of Array.isArray(input.fixtures) ? input.fixtures : []) {
    const base = {
      id: fx && fx.id != null ? String(fx.id) : null,
      league: fx && fx.league != null ? String(fx.league) : null, leagueName: null,
      kickoff: (fx && fx.kickoff) || null, home: fx && fx.home, away: fx && fx.away,
      url: fx && typeof fx.url === 'string' && /^https?:\/\//.test(fx.url) ? fx.url : null, status: 'ok'
    };
    try {
      if (!isObj(fx) || !fx.home || !fx.away) { fixtures.push({ ...base, status: 'skipped', reason: 'BAD_FIXTURE', detail: 'Fixture needs home and away team names.' }); continue; }
      if (!base.id) base.id = `${date || (fx.kickoff || '').slice(0, 10)}|${fx.home}|${fx.away}`;
      const f = findLeague(fx, idx, cfg);
      if (!f.L) { fixtures.push({ ...base, status: 'skipped', reason: f.reason, detail: f.detail }); continue; }
      const L = f.L;
      base.league = L.id; base.leagueName = L.name;
      if (!L.ok) { fixtures.push({ ...base, status: 'skipped', reason: L.reason || 'LEAGUE_UNUSABLE', detail: L.warnings.join(' ') || null }); continue; }
      const mh = matchTeam(fx.home, L, cfg), ma = matchTeam(fx.away, L, cfg);
      if (!mh.team || !ma.team) {
        const bad = [];
        if (!mh.team) bad.push({ side: 'home', name: fx.home, problem: mh.error, closest: mh.closest || null, candidates: mh.candidates || null });
        if (!ma.team) bad.push({ side: 'away', name: fx.away, problem: ma.error, closest: ma.closest || null, candidates: ma.candidates || null });
        fixtures.push({ ...base, status: 'skipped', reason: 'TEAM_NOT_FOUND', detail: bad.map((b) => `${b.name}: ${b.problem}${b.closest ? ' (closest: ' + b.closest + ')' : ''}${b.candidates ? ' (could be: ' + b.candidates.join(' / ') + ')' : ''}`).join('; '), unmatched: bad });
        continue;
      }
      if (mh.team === ma.team) { fixtures.push({ ...base, status: 'skipped', reason: 'SAME_TEAM', detail: 'Both names matched the same table team.' }); continue; }
      const r = predictFixture(L, mh.team, ma.team, fx, cfg);
      const out = { ...base, matched: { home: mh.team.name, away: ma.team.name, how: mh.how + '/' + ma.how }, neutral: !!fx.neutral, ...r };
      fixtures.push(out);

      // ledger: every principal pick (tier A+ to B, whatever the verdict) plus other BET/LEAN lines
      const day = date || (out.kickoff ? String(out.kickoff).slice(0, 10) : null);
      const entry = (kind, x, extra) => ({
        key: `${out.id}|${kind}|${x.market}|${x.line == null ? '' : x.line}|${x.selection}`,
        kind, date: day, fixtureId: out.id, league: L.id, leagueName: L.name, kickoff: out.kickoff,
        home: out.home, away: out.away, market: x.market, line: x.line, selection: x.selection, label: x.label,
        prob: x.prob, push: x.push || 0, odds: x.odds != null ? x.odds : null, ev: x.ev != null ? x.ev : null,
        verdict: x.verdict, stake: x.stake || 0, engine: VERSION, ...extra
      });
      const pickLogged = !!(r.pick && r.pick.market && r.pick.tier !== 'NO_EDGE');
      if (pickLogged) {
        ledger.push(entry('pick', r.pick, { tier: r.pick.tier, tags: [...new Set(r.tags.concat(r.pick.downgrades, r.pick.valueTags || []))] }));
      }
      for (const v of r.value) {
        if (v.verdict === 'NO_BET') continue;
        if (pickLogged && v.market === r.pick.market && v.line === r.pick.line && v.selection === r.pick.selection) continue;
        ledger.push(entry('value', v, { tier: null, tags: v.tags }));
      }
    } catch (e) {
      fixtures.push({ ...base, status: 'error', reason: 'ENGINE_ERROR', detail: e.message });
    }
  }

  const ok = fixtures.filter((f) => f.status === 'ok');
  const byReason = {};
  for (const f of fixtures) if (f.status !== 'ok') byReason[f.reason] = (byReason[f.reason] || 0) + 1;
  const verdicts = { BET: 0, LEAN: 0, NO_BET: 0, NO_PRICE: 0 };
  const tiers = {};
  for (const f of ok) { verdicts[f.pick.verdict] = (verdicts[f.pick.verdict] || 0) + 1; tiers[f.pick.tier] = (tiers[f.pick.tier] || 0) + 1; }
  const valueBets = ok.reduce((a, f) => a + f.value.filter((v) => v.verdict === 'BET').length, 0);

  const cfgOut = JSON.parse(JSON.stringify(cfg));
  return {
    engine: 'match-model', version: VERSION, generatedAt: new Date().toISOString(), date,
    source: input.source || null, note: typeof input.note === 'string' ? input.note : null, runtimeMs: Date.now() - started,
    config: cfgOut,
    leagues: leagues.map(leagueInfo),
    fixtures,
    summary: {
      fixtures: fixtures.length, predicted: ok.length, skipped: fixtures.length - ok.length, skippedByReason: byReason,
      principalVerdicts: verdicts, tiers, valueLinesBet: valueBets, ledgerEntries: ledger.length
    },
    ledger
  };
}

// ---------------------------------------------------------------- settling results
function outcomeOf(e, hg, ag) {
  const s = e.selection, ln = e.line;
  switch (e.market) {
    case '1X2': return (s === '1' && hg > ag) || (s === 'X' && hg === ag) || (s === '2' && hg < ag) ? 'win' : 'lose';
    case 'DC': return (s === '1X' && hg >= ag) || (s === '12' && hg !== ag) || (s === 'X2' && hg <= ag) ? 'win' : 'lose';
    case 'DNB': return hg === ag ? 'push' : (s === '1') === (hg > ag) ? 'win' : 'lose';
    case 'BTTS': return (hg > 0 && ag > 0) === (s === 'yes') ? 'win' : 'lose';
    case 'OU': case 'HOME_OU': case 'AWAY_OU': {
      const x = e.market === 'OU' ? hg + ag : e.market === 'HOME_OU' ? hg : ag;
      if (x === ln) return 'push';
      return (x > ln) === (s === 'over') ? 'win' : 'lose';
    }
    case 'EHCP': { const mm = hg - ag + ln; return (s === '1' && mm > 0) || (s === 'X' && mm === 0) || (s === '2' && mm < 0) ? 'win' : 'lose'; }
    default: return null;
  }
}
function parseScore(r) {
  let hg = num(r.homeGoals != null ? r.homeGoals : r.hg), ag = num(r.awayGoals != null ? r.awayGoals : r.ag);
  if ((hg == null || ag == null) && r.score != null) { const m = String(r.score).match(/(\d+)\s*[:\-\u2013]\s*(\d+)/); if (m) { hg = +m[1]; ag = +m[2]; } }
  return hg != null && ag != null ? [hg, ag] : null;
}
/** results: [{ id, score: "2-1" | homeGoals/awayGoals, status?: "FT"|"postponed"|"abandoned"|"void", closing?: <odds object> }] */
function settleLedger(entries, results) {
  const list = Array.isArray(results) ? results : (results && results.results) || [];
  const byId = new Map();
  const byNames = new Map();
  for (const r of list) {
    if (!isObj(r)) continue;
    if (r.id != null) byId.set(String(r.id), r);
    if (r.homeTeam && r.awayTeam) byNames.set(`${String(r.date || '').slice(0, 10)}|${normText(r.homeTeam)}|${normText(r.awayTeam)}`, r);
  }
  let settled = 0, voided = 0, pending = 0;
  const now = new Date().toISOString();
  for (const e of entries) {
    if (e.result) continue;
    const r = byId.get(String(e.fixtureId)) || byNames.get(`${String(e.date || '').slice(0, 10)}|${normText(e.home)}|${normText(e.away)}`);
    if (!r) { pending++; continue; }
    const status = String(r.status || 'FT').toLowerCase();
    if (/postpon|abandon|cancel|void|suspend/.test(status)) {
      e.result = 'void'; e.profit = 0; e.settledAt = now; voided++; continue;
    }
    const sc = parseScore(r);
    if (!sc) { pending++; continue; }
    const res = outcomeOf(e, sc[0], sc[1]);
    if (!res) { pending++; continue; }
    e.result = res; e.score = `${sc[0]}-${sc[1]}`; e.settledAt = now;
    e.profit = e.odds != null ? (res === 'win' ? rnd(e.odds - 1, 4) : res === 'push' ? 0 : -1) : null;
    if (r.closing && e.odds != null) {
      const offers = parseOdds(r.closing, () => {});
      const c = offers.find((o) => o.market === e.market && o.sel === e.selection && (o.line == null ? e.line == null : o.line === e.line));
      if (c) { e.closingOdds = c.odds; e.clv = rnd(e.odds / c.odds - 1, 4); }
    }
    settled++;
  }
  return { settled, voided, pending };
}

// ---------------------------------------------------------------- failure-zone report
function oddsBand(o) { if (o == null) return null; if (o < 1.3) return '<1.30'; if (o < 1.6) return '1.30-1.59'; if (o < 2) return '1.60-1.99'; if (o < 3) return '2.00-2.99'; return '3.00+'; }
function marketName(e) { return `${e.market}${e.line != null ? ' ' + e.line : ''} ${e.selection}`; }

function buildReport(entries, opts) {
  const o = Object.assign({ minN: 15, failN: 30, failZ: -2, watchZ: -1.5, provenN: 50, autoN: 50, autoZ: -2.5 }, opts || {});
  const done = entries.filter((e) => e.result && e.result !== 'void' && e.prob != null);
  const seg = new Map();
  const add = (dim, val, e, block) => {
    if (val == null) return;
    const k = dim + '\u0000' + val;
    if (!seg.has(k)) seg.set(k, { dim, value: val, block, n: 0, hits: 0, exp: 0, var: 0, bets: 0, profit: 0, clvN: 0, clv: 0 });
    const s = seg.get(k);
    if (e.result !== 'push') {
      const p = e.push ? e.prob / (1 - e.push) : e.prob;
      s.n++; s.exp += p; s.var += p * (1 - p); if (e.result === 'win') s.hits++;
    }
    if (e.verdict === 'BET' && e.profit != null) { s.bets++; s.profit += e.profit; }
    if (e.clv != null) { s.clvN++; s.clv += e.clv; }
  };
  for (const e of done) {
    const mkt = marketName(e);
    add('league', e.leagueName || e.league, e, { league: e.league });
    add('market', mkt, e, { market: e.market, line: e.line, selection: e.selection });
    add('league+market', `${e.leagueName || e.league} | ${mkt}`, e, { league: e.league, market: e.market, line: e.line, selection: e.selection });
    if (e.kind === 'pick') add('tier', e.tier, e, { tier: e.tier });
    for (const t of e.tags || []) if (TAGS[t] && !TAGS[t].hard) add('tag', t, e, { tag: t });
    add('odds band', oddsBand(e.odds), e, null);
    add('kind', e.kind === 'pick' ? 'principal picks' : 'other value lines', e, null);
  }
  const segments = [...seg.values()].map((s) => {
    const z = s.var > 0 ? (s.hits - s.exp) / Math.sqrt(s.var) : 0;
    const roi = s.bets ? s.profit / s.bets : null;
    const clv = s.clvN ? s.clv / s.clvN : null;
    let status = 'OK';
    if (s.n < o.minN) status = 'TOO_FEW';
    else if (s.n >= o.failN && z <= o.failZ) status = 'FAILING';
    else if (z <= o.watchZ) status = 'WATCH';
    else if (s.n >= o.provenN && z >= 0 && (roi == null || roi > 0) && (clv == null || clv > 0)) status = 'PROVEN';
    return {
      dim: s.dim, value: s.value, status, n: s.n, hits: s.hits, expectedHits: rnd(s.exp, 1),
      hitRate: s.n ? rnd(s.hits / s.n, 3) : null, modelRate: s.n ? rnd(s.exp / s.n, 3) : null, z: rnd(z, 2),
      bets: s.bets, roi: rnd(roi, 3), avgClv: rnd(clv, 3),
      block: s.block, autoBlock: status === 'FAILING' && s.n >= o.autoN && z <= o.autoZ && !!s.block
    };
  });
  const rank = { FAILING: 0, WATCH: 1, PROVEN: 2, OK: 3, TOO_FEW: 4 };
  segments.sort((a, b) => rank[a.status] - rank[b.status] || a.z - b.z);
  const buckets = [[0.5, 0.6], [0.6, 0.7], [0.7, 0.8], [0.8, 0.9], [0.9, 1.01]].map(([lo, hi]) => {
    const xs = done.filter((e) => e.result !== 'push' && e.prob >= lo && e.prob < hi);
    return { range: `${Math.round(lo * 100)}-${Math.min(100, Math.round(hi * 100))}%`, n: xs.length,
      modelRate: xs.length ? rnd(xs.reduce((a, e) => a + e.prob, 0) / xs.length, 3) : null,
      hitRate: xs.length ? rnd(xs.filter((e) => e.result === 'win').length / xs.length, 3) : null };
  });
  const bets = done.filter((e) => e.verdict === 'BET' && e.profit != null);
  const suggestions = segments.filter((s) => s.status === 'FAILING' && s.block).map((s) => ({
    ...s.block, reason: `${s.dim} "${s.value}": ${s.hits}/${s.n} hits vs ${s.expectedHits} expected (z ${s.z})`, autoBlock: s.autoBlock
  }));
  return {
    generatedAt: new Date().toISOString(), engine: VERSION,
    totals: {
      logged: entries.length, settled: done.length, voided: entries.filter((e) => e.result === 'void').length,
      pending: entries.filter((e) => !e.result).length,
      bets: bets.length, roi: bets.length ? rnd(bets.reduce((a, e) => a + e.profit, 0) / bets.length, 3) : null
    },
    calibration: buckets, segments, suggestions, thresholds: o
  };
}

// ---------------------------------------------------------------- text outputs
const pct = (x) => (x == null ? '' : (x * 100).toFixed(1) + '%');
const esc = (s) => String(s == null ? '' : s).replace(/\|/g, '/');
function tagNames(list) { return (list || []).map((k) => (TAGS[k] ? TAGS[k].label : k)).join(', '); }

function renderSummaryMd(out) {
  const L = [];
  const s = out.summary;
  L.push(`# Match model picks${out.date ? ' for ' + out.date : ''}`);
  L.push('');
  L.push(`Engine ${out.version} · ${s.fixtures} fixtures · ${s.predicted} predicted · ${s.skipped} skipped · ` +
    `${s.principalVerdicts.BET || 0} BET · ${s.principalVerdicts.LEAN || 0} LEAN · ${s.principalVerdicts.NO_PRICE || 0} without odds`);
  L.push('');
  const ok = out.fixtures.filter((f) => f.status === 'ok');
  const when = (f) => (f.kickoff ? String(f.kickoff).replace('T', ' ').slice(0, 16) : '');
  const row = (f, p) => `| ${when(f)} | ${esc(f.leagueName)} | ${esc(f.home)} v ${esc(f.away)} | ${esc(p.label)} | ${p.tier || ''} | ${pct(p.prob)} | ${p.odds != null ? p.odds.toFixed(2) : '-'} | ${p.minOdds != null ? p.minOdds.toFixed(2) : '-'} | ${p.ev != null ? (p.ev * 100).toFixed(1) + '%' : '-'} | ${p.stake ? (p.stake * 100).toFixed(1) + '%' : '-'} | ${esc(tagNames((p.downgrades || []).concat((p.valueTags || p.tags || []).filter((t) => !(p.downgrades || []).includes(t)))))} |`;
  const head = '| Kick-off | League | Match | Pick | Tier | Model | Odds | Min odds | Value | Stake | Tags |\n|---|---|---|---|---|---|---|---|---|---|---|';
  const section = (title, note, rows) => { L.push(`## ${title}`); L.push(''); if (note) { L.push(note); L.push(''); } if (rows.length) { L.push(head); L.push(...rows); } else L.push('None.'); L.push(''); };
  const tierRank = { 'A+': 0, A: 1, 'B+': 2, B: 3 };
  const byTier = (a, b) => (tierRank[a.pick.tier] - tierRank[b.pick.tier]) || (b.pick.ev || 0) - (a.pick.ev || 0);
  section('Bets', 'Principal pick, value at the given price, no hard tags.', ok.filter((f) => f.pick.verdict === 'BET').sort(byTier).map((f) => row(f, f.pick)));
  section('Leans', 'Principal pick with a small edge (below the minimum) or a soft cap. Not a bet.', ok.filter((f) => f.pick.verdict === 'LEAN').sort(byTier).map((f) => row(f, f.pick)));
  section('Strong picks with no value at this price', 'The model rates the pick, but the odds are below its minimum odds. Do not bet at these prices.',
    ok.filter((f) => f.pick.verdict === 'NO_BET' && f.pick.reason && /NOVALUE/.test(f.pick.reason) && ['A+', 'A', 'B+'].includes(f.pick.tier)).sort(byTier).map((f) => row(f, f.pick)));
  section('Picks without odds', 'Tiered picks where no odds were supplied for the selection. Fetch the price, then compare it with the minimum odds.',
    ok.filter((f) => f.pick.verdict === 'NO_PRICE').sort(byTier).map((f) => row(f, f.pick)));
  const other = [];
  for (const f of ok) for (const v of f.value) {
    if (v.verdict !== 'BET') continue;
    if (f.pick.tier !== 'NO_EDGE' && v.market === f.pick.market && v.line === f.pick.line && v.selection === f.pick.selection) continue;
    other.push(row(f, v));
  }
  section('Other value lines', 'Priced above the model\u2019s minimum odds with no hard tags, but not a principal pick (the principal pick may be No edge because of soft tags). Half stakes when tagged.', other);
  L.push('## Skipped');
  L.push('');
  const sk = out.fixtures.filter((f) => f.status !== 'ok');
  if (!sk.length) L.push('None.');
  for (const f of sk) L.push(`- ${esc(f.home)} v ${esc(f.away)}${f.leagueName ? ' (' + esc(f.leagueName) + ')' : f.league ? ' (' + esc(f.league) + ')' : ''}: **${f.reason}**${f.detail ? ' \u2014 ' + esc(f.detail) : ''}`);
  L.push('');
  L.push('## Leagues');
  L.push('');
  L.push('| League | Teams | Matches | Goals/match | Home share (season / used) | Draws (actual / model) | Notes |');
  L.push('|---|---|---|---|---|---|---|');
  for (const g of out.leagues) {
    L.push(`| ${esc(g.name)} | ${g.teams} | ${g.matches != null ? g.matches : '-'} | ${g.goalsPerMatch != null ? g.goalsPerMatch.toFixed(2) : '-'} | ${g.homeShare ? (g.homeShare.season != null ? pct(g.homeShare.season) : 'n/a') + ' / ' + pct(g.homeShare.used) : '-'} | ${g.draws ? pct(g.draws.actual) + ' / ' + pct(g.draws.model) : '-'} | ${esc(g.ok ? (g.mode === 'overall' ? 'No home/away split. ' : '') + g.warnings.join(' ') : g.reason)} |`);
  }
  L.push('');
  return L.join('\n');
}

function csvCell(v) { if (v == null) return ''; const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function renderCsv(out) {
  const cols = ['date', 'kickoff', 'league', 'home', 'away', 'status', 'reason', 'xg_home', 'xg_away', 'p_home', 'p_draw', 'p_away', 'p_over25', 'p_btts',
    'pick', 'tier', 'pick_prob', 'fair_odds', 'min_odds', 'odds', 'ev', 'verdict', 'stake_pct', 'tags'];
  const rows = [cols.join(',')];
  for (const f of out.fixtures) {
    const ok = f.status === 'ok', p = ok ? f.pick : {};
    rows.push([
      out.date, f.kickoff, f.leagueName || f.league, f.home, f.away, f.status, ok ? p.reason || '' : f.reason,
      ok ? f.xg.home : '', ok ? f.xg.away : '', ok ? f.probs['1X2'][1] : '', ok ? f.probs['1X2'].X : '', ok ? f.probs['1X2'][2] : '',
      ok ? f.probs.OU[2.5].over : '', ok ? f.probs.BTTS.yes : '',
      ok ? p.label || '' : '', ok ? p.tier : '', ok ? p.prob : '', ok ? p.fair : '', ok ? p.minOdds : '', ok ? p.odds : '', ok ? p.ev : '',
      ok ? p.verdict : '', ok && p.stake ? rnd(p.stake * 100, 2) : '', ok ? [...new Set(f.tags.concat(p.downgrades || [], p.valueTags || []))].join(' ') : ''
    ].map(csvCell).join(','));
  }
  return rows.join('\n') + '\n';
}

function renderReportMd(rep) {
  const L = [];
  const t = rep.totals;
  L.push('# Match model: where it wins and where it fails');
  L.push('');
  L.push(`${t.settled} settled picks (${t.pending} pending, ${t.voided} void) · ${t.bets} BET verdicts settled · ROI on BETs: ${t.roi != null ? (t.roi * 100).toFixed(1) + '%' : 'n/a'}`);
  L.push('');
  L.push('Hits are compared with what the model expected. z below -2 on 30+ picks means the model overrates that segment: a failure zone.');
  L.push('');
  const table = (title, xs) => {
    L.push(`## ${title}`); L.push('');
    if (!xs.length) { L.push('None.'); L.push(''); return; }
    L.push('| Segment | Type | Picks | Hits | Expected | Hit rate | Model rate | z | Bets | ROI | CLV |');
    L.push('|---|---|---|---|---|---|---|---|---|---|---|');
    for (const s of xs) L.push(`| ${esc(s.value)} | ${s.dim} | ${s.n} | ${s.hits} | ${s.expectedHits} | ${pct(s.hitRate)} | ${pct(s.modelRate)} | ${s.z} | ${s.bets} | ${s.roi != null ? (s.roi * 100).toFixed(1) + '%' : '-'} | ${s.avgClv != null ? (s.avgClv * 100).toFixed(1) + '%' : '-'} |`);
    L.push('');
  };
  table('Failing (make these no-bet zones)', rep.segments.filter((s) => s.status === 'FAILING'));
  table('Watch', rep.segments.filter((s) => s.status === 'WATCH'));
  table('Proven', rep.segments.filter((s) => s.status === 'PROVEN'));
  L.push('## Calibration'); L.push('');
  L.push('| Model chance | Picks | Model said | Actually hit |'); L.push('|---|---|---|---|');
  for (const b of rep.calibration) L.push(`| ${b.range} | ${b.n} | ${pct(b.modelRate)} | ${pct(b.hitRate)} |`);
  L.push('');
  L.push('## Suggested blocklist entries'); L.push('');
  if (!rep.suggestions.length) L.push('None yet.');
  for (const s of rep.suggestions) L.push(`- ${s.autoBlock ? '**auto** ' : ''}\`${JSON.stringify(Object.fromEntries(Object.entries(s).filter(([k, v]) => v != null && k !== 'autoBlock')))}\``);
  L.push('');
  return L.join('\n');
}

// ---------------------------------------------------------------- website files
// index.json (league list + best picks) and one file per league, so a phone only loads what it shows.
function fileStem(s) { return normText(s).replace(/ /g, '-').slice(0, 60) || 'league'; }
function compactPick(f, p, other) {
  return {
    id: f.id, league: f.league, leagueName: f.leagueName, kickoff: f.kickoff, home: f.home, away: f.away, url: f.url || null,
    label: p.label, market: p.market, line: p.line, selection: p.selection, tier: other ? null : p.tier, verdict: p.verdict,
    prob: p.prob, fair: p.fair, minOdds: p.minOdds, odds: p.odds != null ? p.odds : null, ev: p.ev != null ? p.ev : null, stake: p.stake || 0,
    tags: [...new Set((other ? [] : f.tags.concat(p.downgrades || [])).concat(p.valueTags || p.tags || []))], other: !!other
  };
}
function buildSite(out) {
  const known = new Map(out.leagues.map((l) => [l.id, l]));
  const groups = new Map();
  for (const f of out.fixtures) {
    const k = f.league != null && known.has(f.league) ? f.league : '_none';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(f);
  }
  const used = new Set(), files = {}, leagues = [], best = [];
  const byTime = (a, b) => String(a.kickoff || '').localeCompare(String(b.kickoff || ''));
  for (const [k, list] of groups) {
    list.sort(byTime);
    const info = k === '_none'
      ? { id: '_none', name: 'No table supplied', country: null, ok: false, reason: 'NO_TABLE', warnings: [] }
      : known.get(k);
    let stem = k === '_none' ? 'no-table' : fileStem((info.country ? info.country + ' ' : '') + info.name);
    while (used.has(stem)) stem += '-2';
    used.add(stem);
    const file = 'leagues/' + stem + '.json';
    files[file] = { league: info, fixtures: list };
    const ok = list.filter((f) => f.status === 'ok');
    const sides = [...new Set(list.flatMap((f) => [f.home, f.away]).filter(Boolean).map(String))];
    leagues.push({
      id: info.id, name: info.name, country: info.country || null, file, stem, ok: k !== '_none' && info.ok,
      fixtures: list.length, predicted: ok.length,
      bets: ok.filter((f) => f.pick.verdict === 'BET').length, leans: ok.filter((f) => f.pick.verdict === 'LEAN').length,
      first: list[0].kickoff || null, last: list[list.length - 1].kickoff || null, sides
    });
    for (const f of ok) {
      if (f.pick.verdict === 'BET' || f.pick.verdict === 'LEAN') best.push(compactPick(f, f.pick, false));
      for (const v of f.value) {
        if (v.verdict !== 'BET') continue;
        if (f.pick.tier !== 'NO_EDGE' && v.market === f.pick.market && v.line === f.pick.line && v.selection === f.pick.selection) continue;
        best.push(compactPick(f, v, true));
      }
    }
  }
  leagues.sort((a, b) => (a.id === '_none') - (b.id === '_none') || String(a.country || '').localeCompare(String(b.country || '')) || String(a.name).localeCompare(String(b.name)));
  best.sort(byTime);
  const index = {
    engine: out.engine, version: out.version, generatedAt: out.generatedAt, date: out.date, source: out.source,
    note: out.note || null, summary: out.summary, leagues, best
  };
  return { index, files };
}

const API = {
  VERSION, DEFAULTS, TAGS, TIERS,
  mergeConfig, runSlate, buildLeague, predictFixture, matchTeam, parseOdds,
  settleLedger, buildReport, renderSummaryMd, renderCsv, renderReportMd, buildSite,
  _internal: { toks, nameScore, dice, scoreGrid, marketsOf, selProb, lambdas, canonMarket, parseLine, outcomeOf, kellyStake }
};
if (typeof module === 'object' && module && module.exports) module.exports = API;
if (typeof globalThis !== 'undefined') globalThis.MatchModel = API;
})();
