(function () {
  'use strict';

  var HARD = { EARLY: 1, DATA: 1, BLOCKED: 1, CONFLICT: 1, COINFLIP: 1, LONGSHOT: 1, GAP: 1, NOVALUE: 1 };
  var state = {
    index: null,
    bookings: null,
    leagues: {},
    fixtures: [],
    ledger: [],
    view: 'picks',
    bookie: 'sportybet',
    verdict: 'picks',
    tier: 'all',
    league: 'all',
    day: 'all',
    query: '',
    ledgerKind: 'pick',
    ledgerVerdict: 'all',
    ledgerQuery: '',
    ledgerShown: 40,
    loadedLeagues: 0
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function oddsText(n) {
    if (n == null || n === '') return '—';
    return String(n);
  }
  function pct(n) {
    if (n == null || isNaN(n)) return '—';
    return (Number(n) * 100).toFixed(1) + '%';
  }
  function stakeText(n) {
    if (!n) return '0%';
    return (Number(n) * 100).toFixed(2).replace(/\.00$/, '') + '% Kelly';
  }
  function localKick(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso || '';
    return d.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function dayKey(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }
  function dayLabel(key) {
    var d = new Date(key + 'T12:00:00');
    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  }
  function isTip(pick) {
    if (!pick) return false;
    if (pick.verdict !== 'BET' && pick.verdict !== 'LEAN') return false;
    if (pick.tier === 'NO_EDGE' || pick.tier === 'CONFLICT') return false;
    return true;
  }
  function verdictClass(v) {
    if (v === 'BET') return 'bet';
    if (v === 'LEAN') return 'lean';
    if (v === 'NO_PRICE') return 'noprice';
    return 'nobet';
  }
  function verdictLabel(pick) {
    if (!pick) return 'No bet';
    if (pick.verdict === 'BET' && isTip(pick)) return 'BET';
    if (pick.verdict === 'LEAN' && isTip(pick)) return 'LEAN';
    if (pick.verdict === 'NO_PRICE') return 'NO PRICE';
    if (pick.tier === 'NO_EDGE' || pick.reason === 'NO_EDGE') return 'NO EDGE';
    return 'NO BET';
  }
  function banner(msg) {
    var el = $('banner');
    if (!msg) { el.classList.add('hidden'); el.textContent = ''; return; }
    el.textContent = msg;
    el.classList.remove('hidden');
  }
  function fetchJson(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    });
  }
  function fetchText(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.text();
    });
  }

  function tagPills(tags) {
    return (tags || []).map(function (t) {
      return '<span class="pill ' + (HARD[t] ? 'hard' : 'soft') + '">' + esc(t) + '</span>';
    }).join('');
  }

  function bars(pick) {
    if (!pick || pick.prob == null) return '';
    var ev = pick.ev == null ? 0 : Number(pick.ev);
    var evW = Math.max(0, Math.min(100, (ev + 0.2) / 0.5 * 100));
    return '<div class="bars">' +
      '<div><div class="bar-label"><span>Model chance</span><span>' + pct(pick.prob) + '</span></div><div class="bar"><i style="width:' + Math.max(2, Math.min(100, pick.prob * 100)) + '%"></i></div></div>' +
      '<div><div class="bar-label"><span>EV</span><span>' + (pick.ev == null ? '—' : (ev * 100).toFixed(1) + '%') + '</span></div><div class="bar ev"><i style="width:' + evW + '%"></i></div></div>' +
      '</div>';
  }

  function marketTable(fx) {
    var rows = [];
    var probs = fx.probs || {};
    if (probs['1X2']) rows.push(['1X2', 'Home ' + pct(probs['1X2']['1']) + ' · Draw ' + pct(probs['1X2'].X) + ' · Away ' + pct(probs['1X2']['2'])]);
    if (probs.BTTS) rows.push(['GG/NG', 'GG ' + pct(probs.BTTS.yes) + ' · NG ' + pct(probs.BTTS.no)]);
    if (probs.OU && probs.OU['2.5']) rows.push(['Over/Under 2.5', 'Over ' + pct(probs.OU['2.5'].over) + ' · Under ' + pct(probs.OU['2.5'].under)]);
    if (probs.DC) rows.push(['Double chance', '1X ' + pct(probs.DC['1X']) + ' · 12 ' + pct(probs.DC['12']) + ' · X2 ' + pct(probs.DC['X2'])]);
    (fx.topScores || []).slice(0, 4).forEach(function (s) {
      rows.push(['Score ' + s[0], pct(s[1])]);
    });
    (fx.value || []).slice(0, 8).forEach(function (v) {
      var tip = v.verdict === 'BET' || v.verdict === 'LEAN';
      rows.push([
        tip ? ('Value line · ' + v.verdict + ' · ' + v.label) : ('Market · ' + v.label),
        'Odds ' + oddsText(v.odds) + ' · min ' + oddsText(v.minOdds) + ' · ' + (tip ? 'value ' + v.verdict : 'not a tip')
      ]);
    });
    return '<table class="market"><thead><tr><th>Market</th><th>Model</th></tr></thead><tbody>' +
      rows.map(function (r) { return '<tr><td>' + esc(r[0]) + '</td><td>' + esc(r[1]) + '</td></tr>'; }).join('') +
      '</tbody></table>';
  }

  function venueBlock(fx) {
    var lg = (state.leagues[fx.league] && state.leagues[fx.league].league) || {};
    var xg = fx.xg || {};
    var he = fx.homeEdge || {};
    var hs = lg.homeShare || {};
    return '<div class="venue">' +
      '<div><span>Home xG</span><b>' + esc(xg.home) + '</b></div>' +
      '<div><span>Away xG</span><b>' + esc(xg.away) + '</b></div>' +
      '<div><span>League home share</span><b>' + (hs.used != null ? pct(hs.used) : '—') + '</b></div>' +
      '<div><span>Home-edge trust</span><b>' + (he.trust != null ? pct(he.trust) : '—') + '</b></div>' +
      '<div><span>Home goals / match</span><b>' + esc(lg.homeGoals) + '</b></div>' +
      '<div><span>Away goals / match</span><b>' + esc(lg.awayGoals) + '</b></div>' +
      '</div>' +
      '<p class="league-line">Venue mode: ' + esc(lg.mode || '—') +
      (fx.matched ? ' · matched ' + esc(fx.matched.home) + ' / ' + esc(fx.matched.away) : '') +
      (fx.neutral ? ' · neutral venue' : '') + '</p>';
  }

  function matchCard(fx) {
    var pick = fx.pick || {};
    var tip = isTip(pick);
    var vLabel = verdictLabel(pick);
    var pickHtml = tip
      ? '<div class="pick-line">' + esc(pick.label) + (pick.verdict === 'LEAN' ? ' · Lean, not a bet' : '') + '</div>'
      : '<div class="pick-line quiet">' + esc(vLabel) + ' · not a tip</div>';
    var oddsHtml = tip
      ? '<div class="odds-row"><span>SportyBet <b>' + esc(oddsText(pick.odds)) + '</b></span><span>Min odds <b>' + esc(oddsText(pick.minOdds)) + '</b></span><span>' + esc(stakeText(pick.stake)) + '</span></div>'
      : '';
    var sporty = fx.url
      ? '<a class="btn pin" href="' + esc(fx.url) + '" target="_blank" rel="noopener">Open on SportyBet</a>'
      : '';
    return '<article class="match" data-id="' + esc(fx.id) + '">' +
      '<div class="match-top"><span>' + esc(localKick(fx.kickoff)) + '</span><span class="pill ' + verdictClass(tip ? pick.verdict : 'NO_BET') + '">' + esc(vLabel) + '</span></div>' +
      '<div class="teams">' + esc(fx.home) + '<br>' + esc(fx.away) + '</div>' +
      '<div class="league-line">' + esc(fx.leagueName || '') + '</div>' +
      pickHtml +
      (tip && pick.tier ? '<span class="pill tier">' + esc(pick.tier) + '</span>' : '') +
      oddsHtml +
      (tip ? bars(pick) : '') +
      '<div class="tags">' + tagPills(fx.tags || pick.valueTags || []) + '</div>' +
      '<div class="actions">' +
        '<button class="btn-ghost" type="button" data-expand>Full market</button>' +
        sporty +
      '</div>' +
      '<div class="detail">' + venueBlock(fx) + marketTable(fx) + '</div>' +
    '</article>';
  }

  function principalPicks(verdict) {
    return state.fixtures.filter(function (fx) {
      return fx.pick && fx.pick.verdict === verdict && isTip(fx.pick);
    }).sort(function (a, b) { return String(a.kickoff).localeCompare(String(b.kickoff)); });
  }

  function renderHero() {
    var idx = state.index;
    if (!idx) return;
    var s = idx.summary || {};
    var v = s.principalVerdicts || {};
    $('statLeagues').textContent = String((idx.leagues || []).length);
    $('statFixtures').textContent = String(s.fixtures || 0);
    $('statBet').textContent = String(v.BET || 0);
    $('statLean').textContent = String(v.LEAN || 0);
    var when = idx.generatedAt ? new Date(idx.generatedAt).toLocaleString() : '';
    $('updated').textContent = (idx.leagues || []).length + ' leagues · ' + (s.fixtures || 0) + ' fixtures · updated ' + when;
  }

  function renderBets() {
    var bets = principalPicks('BET');
    var leans = principalPicks('LEAN');
    $('betCards').innerHTML = bets.map(matchCard).join('') || '<div class="empty"><h3>No BET picks on this slate</h3><p>No bet is a valid board.</p></div>';
    $('leanCards').innerHTML = leans.map(matchCard).join('') || '<div class="empty"><h3>No leans on this slate</h3><p>Nothing cleared the lean bar.</p></div>';
  }

  function renderBookies() {
    var data = state.bookings;
    if (!data) return;
    var tabs = (data.bookies || []).map(function (b) {
      return '<button class="chip" type="button" data-bookie="' + esc(b.id) + '" aria-pressed="' + (state.bookie === b.id) + '">' + esc(b.name) + '</button>';
    }).join('');
    $('bookieTabs').innerHTML = tabs;
    var bookie = (data.bookies || []).find(function (b) { return b.id === state.bookie; }) || (data.bookies || [])[0];
    if (!bookie) {
      $('slips').innerHTML = '<div class="empty"><h3>Awaiting nightly code</h3><p>No booking file loaded.</p></div>';
      return;
    }
    var slips = (bookie.slips || []).filter(function (s) { return s.code && s.status === 'verified'; });
    if (!slips.length) {
      $('slips').innerHTML = '<div class="empty"><h3>Awaiting nightly code</h3><p>' + esc(bookie.note || ('No verified ' + bookie.name + ' code yet.')) + '</p></div>';
      return;
    }
    $('slips').innerHTML = slips.map(function (s, i) {
      var load = (bookie.id === 'sportybet' && s.code)
        ? '<a class="btn pin" href="https://www.sportybet.com/gh/?shareCode=' + encodeURIComponent(s.code) + '" target="_blank" rel="noopener">Load on SportyBet</a>'
        : '';
      var legs = (s.legs || []).map(function (leg) {
        var lean = leg.verdict === 'LEAN' ? ' · Lean, not a bet' : '';
        return '<tr><td>' + esc(leg.match) + '<br><small>' + esc(leg.league) + ' · ' + esc(localKick(leg.kickoff)) + '</small></td><td>' + esc(leg.pick) + lean + '<br><span class="pill ' + verdictClass(leg.verdict) + '">' + esc(leg.verdict) + '</span> <span class="pill tier">' + esc(leg.tier || '') + '</span></td><td>' + esc(oddsText(leg.odds)) + '</td></tr>';
      }).join('');
      return '<article class="slip" data-slip="' + i + '">' +
        '<div class="kicker">' + esc(bookie.name) + ' · ' + esc(s.region || bookie.region || '') + '</div>' +
        '<h3>' + esc(s.title || 'Slip') + '</h3>' +
        '<div class="slip-code">' + esc(s.code) + '</div>' +
        '<div class="odds-row"><span>' + esc(s.legsCount || (s.legs || []).length) + ' legs</span><span>Combined <b>' + esc(oddsText(s.combinedOdds)) + '</b></span></div>' +
        '<div class="actions"><button class="btn" type="button" data-copy="' + esc(s.code) + '">Copy Code</button>' + load +
        '<button class="btn-ghost" type="button" data-expand>Show legs</button></div>' +
        '<div class="detail"><table class="market"><thead><tr><th>Match</th><th>Pick</th><th>Odds</th></tr></thead><tbody>' + legs + '</tbody></table></div>' +
      '</article>';
    }).join('');
  }

  function filteredFixtures() {
    var q = state.query.trim().toLowerCase();
    return state.fixtures.filter(function (fx) {
      var pick = fx.pick || {};
      if (state.league !== 'all' && fx.league !== state.league) return false;
      if (state.day !== 'all' && dayKey(fx.kickoff) !== state.day) return false;
      if (q && (fx.home + ' ' + fx.away + ' ' + (fx.leagueName || '')).toLowerCase().indexOf(q) === -1) return false;
      if (state.verdict === 'BET' && !(pick.verdict === 'BET' && isTip(pick))) return false;
      if (state.verdict === 'LEAN' && !(pick.verdict === 'LEAN' && isTip(pick))) return false;
      if (state.verdict === 'picks' && !isTip(pick)) return false;
      if (state.tier !== 'all') {
        if (!isTip(pick) || pick.tier !== state.tier) return false;
      }
      return true;
    }).sort(function (a, b) { return String(a.kickoff).localeCompare(String(b.kickoff)); });
  }

  function renderExplorerControls() {
    var verdicts = [
      ['BET', 'BET'], ['LEAN', 'LEAN'], ['picks', 'All Picks'], ['all', 'All Matches']
    ];
    $('verdictFilters').innerHTML = verdicts.map(function (v) {
      return '<button class="chip" type="button" data-verdict="' + v[0] + '" aria-pressed="' + (state.verdict === v[0]) + '">' + v[1] + '</button>';
    }).join('');
    var tiers = ['all', 'A+', 'A', 'B+', 'B'];
    $('tierFilters').innerHTML = tiers.map(function (t) {
      return '<button class="chip" type="button" data-tier="' + t + '" aria-pressed="' + (state.tier === t) + '">' + (t === 'all' ? 'All tiers' : t) + '</button>';
    }).join('');
    var leagues = (state.index && state.index.leagues) || [];
    $('leagueSelect').innerHTML = '<option value="all">All leagues</option>' + leagues.map(function (lg) {
      return '<option value="' + esc(lg.id) + '"' + (state.league === lg.id ? ' selected' : '') + '>' + esc(lg.country + ' · ' + lg.name) + '</option>';
    }).join('');
    var days = {};
    state.fixtures.forEach(function (fx) { days[dayKey(fx.kickoff)] = 1; });
    var keys = Object.keys(days).filter(Boolean).sort();
    $('dayTabs').innerHTML = '<button class="chip" type="button" data-day="all" aria-pressed="' + (state.day === 'all') + '">All days</button>' +
      keys.map(function (k) {
        return '<button class="chip" type="button" data-day="' + k + '" aria-pressed="' + (state.day === k) + '">' + esc(dayLabel(k)) + '</button>';
      }).join('');
  }

  function renderExplorer() {
    renderExplorerControls();
    var rows = filteredFixtures();
    var loaded = state.loadedLeagues;
    var total = ((state.index && state.index.leagues) || []).length;
    $('exploreCount').textContent = rows.length + ' matches shown · ' + loaded + '/' + total + ' leagues loaded';
    $('exploreCards').innerHTML = rows.map(matchCard).join('') || '<div class="empty"><h3>No matches in this filter</h3><p>Try All Matches, or clear search.</p></div>';
  }

  function ledgerRows() {
    var q = state.ledgerQuery.trim().toLowerCase();
    return state.ledger.filter(function (e) {
      if (state.ledgerKind !== 'all' && e.kind !== state.ledgerKind) return false;
      if (state.ledgerVerdict !== 'all' && e.verdict !== state.ledgerVerdict) return false;
      if (q && (e.home + ' ' + e.away + ' ' + (e.leagueName || '') + ' ' + (e.label || '')).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  }

  function renderLedger() {
    var all = state.ledger;
    var picks = all.filter(function (e) { return e.kind === 'pick'; });
    var bets = picks.filter(function (e) { return e.verdict === 'BET'; });
    var leans = picks.filter(function (e) { return e.verdict === 'LEAN'; });
    $('ledgerSummary').innerHTML =
      '<div class="stat"><span>Ledger lines</span><b>' + all.length + '</b></div>' +
      '<div class="stat"><span>Principal picks</span><b>' + picks.length + '</b></div>' +
      '<div class="stat bet"><span>Pick BET</span><b>' + bets.length + '</b></div>' +
      '<div class="stat lean"><span>Pick LEAN</span><b>' + leans.length + '</b></div>';
    var filters = ['all', 'BET', 'LEAN', 'NO_BET'];
    $('ledgerFilters').innerHTML = filters.map(function (v) {
      return '<button class="chip" type="button" data-ledger-verdict="' + v + '" aria-pressed="' + (state.ledgerVerdict === v) + '">' + (v === 'all' ? 'All verdicts' : v) + '</button>';
    }).join('');
    var rows = ledgerRows();
    var shown = rows.slice(0, state.ledgerShown);
    $('ledgerList').innerHTML = shown.map(function (e) {
      var tip = e.kind === 'pick' && (e.verdict === 'BET' || e.verdict === 'LEAN') && e.tier && e.tier !== 'NO_EDGE';
      var label = tip ? e.label + (e.verdict === 'LEAN' ? ' · Lean, not a bet' : '') : (e.kind === 'value' ? 'Value line · ' + e.label : 'No bet · not a tip');
      return '<article class="ledger-card"><div><b>' + esc(e.home) + ' v ' + esc(e.away) + '</b><br><small>' + esc(e.leagueName || '') + ' · ' + esc(localKick(e.kickoff)) + '</small><div>' + esc(label) + '</div></div>' +
        '<div><span class="pill ' + verdictClass(e.verdict) + '">' + esc(e.verdict) + '</span><br><small>' + esc(oddsText(e.odds)) + '</small></div></article>';
    }).join('') || '<div class="empty"><h3>No ledger rows</h3><p>Nothing matches this filter.</p></div>';
    $('ledgerMore').classList.toggle('hidden', rows.length <= state.ledgerShown);
  }

  function setView(view) {
    state.view = view;
    document.querySelectorAll('[data-view]').forEach(function (el) {
      el.setAttribute('aria-current', el.getAttribute('data-view') === view ? 'page' : 'false');
    });
    var map = { picks: 'picks', codes: 'codes', explore: 'explore', ledger: 'ledger' };
    var id = map[view] || 'picks';
    var target = document.getElementById(id);
    if (target) target.scrollIntoView({ behavior: 'auto', block: 'start' });
  }

  function bind() {
    document.body.addEventListener('click', function (ev) {
      var t = ev.target.closest('button, a');
      if (!t) return;
      if (t.dataset.view) { ev.preventDefault(); setView(t.dataset.view); }
      if (t.dataset.bookie) { state.bookie = t.dataset.bookie; renderBookies(); }
      if (t.dataset.verdict) { state.verdict = t.dataset.verdict; renderExplorer(); }
      if (t.dataset.tier) { state.tier = t.dataset.tier; renderExplorer(); }
      if (t.dataset.day) { state.day = t.dataset.day; renderExplorer(); }
      if (t.dataset.ledgerVerdict) { state.ledgerVerdict = t.dataset.ledgerVerdict; state.ledgerShown = 40; renderLedger(); }
      if (t.dataset.copy) {
        var code = t.dataset.copy;
        var done = function () { t.textContent = 'Copied'; setTimeout(function () { t.textContent = 'Copy Code'; }, 1200); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(done).catch(function () { done(); });
        else done();
      }
      if (t.dataset.expand != null || t.hasAttribute('data-expand')) {
        var card = t.closest('.match, .slip');
        if (card) card.classList.toggle('open');
      }
      if (t.id === 'ledgerMore') { state.ledgerShown += 40; renderLedger(); }
    });
    $('search').addEventListener('input', function () { state.query = this.value; renderExplorer(); });
    $('leagueSelect').addEventListener('change', function () { state.league = this.value; renderExplorer(); });
    $('ledgerSearch').addEventListener('input', function () { state.ledgerQuery = this.value; state.ledgerShown = 40; renderLedger(); });
    $('ledgerKind').addEventListener('change', function () { state.ledgerKind = this.value; state.ledgerShown = 40; renderLedger(); });
  }

  function ingestLeague(data) {
    if (!data || !data.league) return;
    state.leagues[data.league.id] = data;
    (data.fixtures || []).forEach(function (fx) {
      if (!state.fixtures.some(function (x) { return x.id === fx.id; })) state.fixtures.push(fx);
    });
    state.loadedLeagues += 1;
  }

  function loadLeagues(list) {
    var i = 0;
    function next() {
      if (i >= list.length) {
        renderBets();
        renderExplorer();
        return Promise.resolve();
      }
      var batch = list.slice(i, i + 6);
      i += 6;
      return Promise.all(batch.map(function (lg) {
        return fetchJson('site/' + lg.file).then(ingestLeague);
      })).then(function () {
        renderBets();
        renderExplorer();
        return next();
      });
    }
    return next();
  }

  function boot() {
    bind();
    Promise.all([
      fetchJson('site/index.json'),
      fetchJson('site/bookings.json'),
      fetchText('ledger.jsonl')
    ]).then(function (parts) {
      state.index = parts[0];
      state.bookings = parts[1];
      state.ledger = parts[2].split(/\n/).filter(Boolean).map(function (line) { return JSON.parse(line); });
      renderHero();
      renderBookies();
      renderLedger();
      var leagues = state.index.leagues || [];
      var priority = leagues.filter(function (lg) { return (lg.bets || 0) + (lg.leans || 0) > 0; });
      var rest = leagues.filter(function (lg) { return (lg.bets || 0) + (lg.leans || 0) === 0; });
      return loadLeagues(priority.concat(rest));
    }).catch(function (err) {
      banner('Could not load the Match Model slate. ' + err.message);
    });
  }

  boot();
})();
