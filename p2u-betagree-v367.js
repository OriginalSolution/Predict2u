/* Predict2u v367 — BetAgree consensus SportyBet GH codes and high-odds market intel.
   Fetches CORS JSON from betagree.com. Missing/404 feeds stay silent: no console errors. */
(function(){
  'use strict';

  var FEEDS_URL = 'https://betagree.com/data/feeds-lite.json';
  var INTEL_URL = 'https://betagree.com/data/high-odds-intel.json';
  var BETAGREE = 'https://betagree.com';
  var MODE_ORDER = [
    ['confidence', 'Confidence'],
    ['safe', 'Safe'],
    ['balanced', 'Balanced'],
    ['value', 'Value'],
    ['oddsAsc', 'Odds ↑'],
    ['oddsDesc', 'Odds ↓'],
    ['kickoff', 'Kickoff'],
    ['market', 'Market']
  ];
  var EXTRA_FEEDS = [
    ['betex', 'BetEX'],
    ['betking', 'BetKing'],
    ['streaks', 'Streaks']
  ];
  var VERDICTS = [
    ['all', 'All'],
    ['value', 'Verified Value'],
    ['caution', 'High-Odds Caution'],
    ['trap', 'Market Trap']
  ];

  function esc(s){
    return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
  }
  function num(n){
    var v = Number(n);
    return Number.isFinite(v) ? v : null;
  }
  function fmtOdds(n){
    var v = num(n);
    if (v == null) return '—';
    return v.toLocaleString('en-GB', { maximumFractionDigits: 2 });
  }
  function textOf(v){
    if (v == null) return '';
    if (typeof v === 'string' || typeof v === 'number') return String(v);
    if (typeof v === 'object') return String(v.label || v.name || v.text || v.reason || v.signal || '');
    return '';
  }
  function ensureWorker(){
    if (!('serviceWorker' in navigator)) return Promise.resolve();
    return navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).then(function(){
      return navigator.serviceWorker.ready;
    }).then(function(){
      if (navigator.serviceWorker.controller) return;
      return new Promise(function(resolve){
        var timer = setTimeout(resolve, 1800);
        navigator.serviceWorker.addEventListener('controllerchange', function(){
          clearTimeout(timer);
          resolve();
        }, { once: true });
      });
    }).catch(function(){ /* Direct fetch still works if the worker is unavailable. */ });
  }
  function parseJsonResponse(res){
    if (!res || !res.ok) return null;
    var ct = String(res.headers.get('content-type') || '').toLowerCase();
    if (ct && ct.indexOf('json') === -1 && ct.indexOf('javascript') === -1 && ct.indexOf('text/plain') === -1) return null;
    return res.text().then(function(body){
      if (!body) return null;
      try { return JSON.parse(body); } catch (e) { return null; }
    });
  }
  function loadJson(url){
    return ensureWorker().then(function(){
      return fetch(url, { cache: 'no-store', mode: 'cors', credentials: 'omit' });
    }).then(parseJsonResponse).catch(function(){ return null; });
  }
  function isSrlText(value){
    var text = String(value || '');
    return /\bsrl\b/i.test(text) || /simulated\s+reality/i.test(text);
  }
  function isSrlLeg(leg){
    if (!leg) return false;
    if (typeof leg === 'string') return isSrlText(leg);
    return [leg.league, leg.tournament, leg.category, leg.competition, leg.home, leg.away, leg.fixture, leg.match, leg.homeTeam, leg.awayTeam].some(isSrlText);
  }
  function isNgLeg(leg){
    if (!leg) return false;
    var market = String(leg.market || leg.marketDescription || leg.md || '');
    var pick = String(leg.pick || leg.selection || leg.label || '').trim();
    var label = String(leg.label || '');
    if (/\b(btts\s*no|gg\s*no|both teams(?: to score)? no|\bng\b)\b/i.test(pick + ' ' + label)) return true;
    if (/both\s*teams|btts|gg\s*\/?\s*ng|\bgg\b/i.test(market) && /^(no|ng|btts no|gg no)$/i.test(pick)) return true;
    if (String(leg.marketId || '') === '29' && /^(no|ng|76)$/i.test(String(leg.pick || leg.outcomeId || ''))) return true;
    return false;
  }
  function visibleLegs(legs){
    return (Array.isArray(legs) ? legs : []).filter(function(leg){
      return leg && !isSrlLeg(leg) && !isNgLeg(leg);
    });
  }
  function fixtureName(row){
    if (!row) return 'Fixture';
    if (row.fixture) return String(row.fixture);
    if (row.match) return String(row.match);
    var home = row.home || row.homeTeam || '';
    var away = row.away || row.awayTeam || '';
    if (home || away) return (home || 'Home') + ' v ' + (away || 'Away');
    return 'Fixture';
  }
  function pickLabel(leg){
    return textOf(leg.label) || textOf(leg.pick) || textOf(leg.selection) || 'Pick';
  }
  function sportyUrl(code, loadUrl){
    var url = String(loadUrl || '');
    if (/^https:\/\/www\.sportybet\.com\/gh\/\?shareCode=[A-Za-z0-9]+/i.test(url)) return url;
    if (code) return 'https://www.sportybet.com/gh/?shareCode=' + encodeURIComponent(code);
    return '';
  }
  function avgOdds(slip, legs){
    var stored = num(slip && slip.avgOdds);
    if (stored != null) return stored;
    var odds = (legs || []).map(function(leg){ return num(leg.odds); }).filter(function(v){ return v != null && v > 1; });
    if (!odds.length) return null;
    return odds.reduce(function(a, b){ return a + b; }, 0) / odds.length;
  }
  function normalizeSlip(raw){
    if (!raw || typeof raw !== 'object') return null;
    var source = raw;
    if (raw.variants && typeof raw.variants === 'object' && !raw.code) {
      source = raw.variants.market || raw.variants.confidence || raw.variants[Object.keys(raw.variants)[0]] || raw;
    }
    var legs = visibleLegs(source.legs || raw.legs);
    var code = source.code || raw.code || '';
    if (!code && !legs.length) return null;
    return {
      code: String(code || ''),
      loadUrl: sportyUrl(code, source.loadUrl || raw.loadUrl),
      legCount: legs.length,
      totalOdds: num(source.totalOdds != null ? source.totalOdds : source.combinedOdds),
      avgOdds: avgOdds(source, legs),
      legs: legs,
      rawCount: Array.isArray(source.legs || raw.legs) ? (source.legs || raw.legs).length : legs.length
    };
  }
  function modeMap(feed){
    var modes = {};
    var full = (feed && (feed.fullModes || (feed.bookedFeeds && feed.bookedFeeds.full && feed.bookedFeeds.full.variants) || (feed.full && feed.full.variants))) || {};
    MODE_ORDER.forEach(function(pair){
      modes[pair[0]] = normalizeSlip(full[pair[0]]);
    });
    return modes;
  }
  function extraSlip(feed, key, mode){
    if (!feed) return null;
    var raw = feed[key] || (feed.bookedFeeds && feed.bookedFeeds[key]) || null;
    if (!raw) return null;
    if (raw.variants && typeof raw.variants === 'object') {
      return normalizeSlip(raw.variants[mode] || raw.variants.market || raw.variants.confidence || raw);
    }
    return normalizeSlip(raw);
  }
  function copyText(text, btn){
    function ok(){
      if (!btn) return;
      btn.classList.add('is-ok');
      btn.textContent = 'Copied';
      setTimeout(function(){ btn.classList.remove('is-ok'); btn.textContent = 'Copy Code'; }, 1600);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok, fallback);
    } else fallback();
    function fallback(){
      var a = document.createElement('textarea');
      a.value = text;
      a.setAttribute('readonly', '');
      a.style.position = 'fixed';
      a.style.opacity = '0';
      document.body.appendChild(a);
      a.select();
      try { document.execCommand('copy'); ok(); } catch (e) { /* clipboard unavailable */ }
      a.remove();
    }
  }
  function renderSlip(slip, title){
    if (!slip || (!slip.code && !slip.legs.length)) {
      return '<p class="p2u-ba-empty">No eligible ' + esc(title) + ' code right now.</p>';
    }
    var preview = slip.legs.slice(0, 5).map(function(leg){
      var meta = [leg.league, leg.kickoff ? String(leg.kickoff).replace('T', ' ').replace('.000Z', ' GMT').replace('Z', ' GMT') : '', fmtOdds(leg.odds) + ' odds'].filter(Boolean).join(' · ');
      return '<li><b>' + esc(fixtureName(leg)) + '</b><small>' + esc(pickLabel(leg)) + (meta ? ' · ' + esc(meta) : '') + '</small></li>';
    }).join('');
    var load = slip.loadUrl
      ? '<a class="p2u-ba-load" href="' + esc(slip.loadUrl) + '" target="_blank" rel="noopener">Load on SportyBet GH</a>'
      : '';
    return ''
      + '<div class="p2u-ba-codebox"><div><div class="p2u-ba-code" data-ba-code>' + esc(slip.code || '—') + '</div>'
      + '<div class="p2u-ba-stats"><span>' + esc(String(slip.legCount)) + ' legs</span><span>' + esc(fmtOdds(slip.totalOdds)) + ' total odds</span>'
      + (slip.avgOdds != null ? '<span>' + esc(fmtOdds(slip.avgOdds)) + ' avg odds</span>' : '')
      + '</div></div></div>'
      + '<div class="p2u-ba-actions">'
      + (slip.code ? '<button type="button" class="p2u-ba-copy" data-ba-copy="' + esc(slip.code) + '">Copy Code</button>' : '')
      + load
      + '</div>'
      + (preview ? '<ol class="p2u-ba-legs">' + preview + '</ol>' : '<p class="p2u-ba-empty">No eligible legs to preview after SRL / NG filters.</p>');
  }
  function mountCodes(root){
    if (!root) return;
    root.innerHTML = '<span class="p2u-ba-kicker">BetAgree live</span>'
      + '<h2>BetAgree Consensus Codes (8 Modes)</h2>'
      + '<p class="p2u-ba-lead">Loading live SportyBet GH consensus codes…</p>';
    loadJson(FEEDS_URL).then(function(feed){
      if (!feed || typeof feed !== 'object') {
        root.innerHTML = '<span class="p2u-ba-kicker">BetAgree live</span>'
          + '<h2>BetAgree Consensus Codes (8 Modes)</h2>'
          + '<p class="p2u-ba-fallback">Live BetAgree consensus codes will appear here when the feed is available. Predict2u codes below are unchanged.</p>'
          + '<p class="p2u-ba-meta"><a href="' + BETAGREE + '" target="_blank" rel="noopener">Open BetAgree</a></p>';
        root.setAttribute('data-ba-state', 'fallback');
        return;
      }
      var modes = modeMap(feed);
      var state = { tab: 'confidence', extraMode: 'market' };
      function currentSlip(){
        if (state.tab === 'betex' || state.tab === 'betking' || state.tab === 'streaks') {
          return extraSlip(feed, state.tab, state.extraMode);
        }
        return modes[state.tab];
      }
      function tabLabel(id){
        var found = MODE_ORDER.concat(EXTRA_FEEDS).filter(function(pair){ return pair[0] === id; })[0];
        return found ? found[1] : id;
      }
      function draw(){
        var tabs = MODE_ORDER.concat(EXTRA_FEEDS).map(function(pair){
          return '<button type="button" data-ba-tab="' + pair[0] + '" class="' + (state.tab === pair[0] ? 'is-on' : '') + '">' + pair[1] + '</button>';
        }).join('');
        var extra = '';
        if (state.tab === 'betex' || state.tab === 'betking') {
          extra = '<div class="p2u-ba-tabs" role="tablist" aria-label="BetAgree extra feed modes">'
            + MODE_ORDER.map(function(pair){
              return '<button type="button" data-ba-extra="' + pair[0] + '" class="' + (state.extraMode === pair[0] ? 'is-on' : '') + '">' + pair[1] + '</button>';
            }).join('')
            + '</div>';
        }
        var generated = feed.generatedAt ? String(feed.generatedAt).replace('T', ' ').replace('Z', ' GMT') : '';
        var metaBits = [];
        if (feed.liveSources != null) metaBits.push(feed.liveSources + ' live sources');
        if (feed.totalMatches != null) metaBits.push(feed.totalMatches + ' matches');
        if (generated) metaBits.push('Updated ' + generated);
        root.setAttribute('data-ba-state', 'ready');
        root.innerHTML = '<span class="p2u-ba-kicker">BetAgree live</span>'
          + '<h2>BetAgree Consensus Codes (8 Modes)</h2>'
          + '<p class="p2u-ba-lead">Switch booking modes, copy a SportyBet GH code, or load it on SportyBet Ghana. SRL matches and NG (BTTS No) picks stay hidden.</p>'
          + '<div class="p2u-ba-tabs" role="tablist" aria-label="BetAgree booking modes">' + tabs + '</div>'
          + extra
          + renderSlip(currentSlip(), tabLabel(state.tab))
          + '<p class="p2u-ba-meta">' + esc(metaBits.join(' · '))
          + (metaBits.length ? ' · ' : '')
          + '<a href="' + BETAGREE + '" target="_blank" rel="noopener">More on BetAgree</a></p>';
      }
      root.onclick = function(e){
        var tab = e.target.closest('[data-ba-tab]');
        if (tab) { state.tab = tab.getAttribute('data-ba-tab'); draw(); return; }
        var extra = e.target.closest('[data-ba-extra]');
        if (extra) { state.extraMode = extra.getAttribute('data-ba-extra'); draw(); return; }
        var copy = e.target.closest('[data-ba-copy]');
        if (copy) copyText(copy.getAttribute('data-ba-copy'), copy);
      };
      draw();
    });
  }

  function verdictKey(value){
    var v = String(value || '').toLowerCase().replace(/[_-]+/g, ' ');
    if (/trap/.test(v)) return 'trap';
    if (/caution/.test(v)) return 'caution';
    if (/value/.test(v)) return 'value';
    return '';
  }
  function verdictLabel(key){
    if (key === 'trap') return 'Market Trap';
    if (key === 'caution') return 'High-Odds Caution';
    if (key === 'value') return 'Verified Value';
    return 'Intel';
  }
  function normalizeIntel(feed){
    if (!feed || typeof feed !== 'object') return null;
    var items = Array.isArray(feed.items) ? feed.items : (Array.isArray(feed.matches) ? feed.matches : []);
    var rows = items.map(function(item){
      if (!item) return null;
      var inv = item.marketInvestigation || item;
      var verdict = verdictKey(inv.verdict || item.verdict);
      if (!verdict) return null;
      if (isSrlLeg(item) || isNgLeg({ market: item.market, pick: item.pick, label: item.label || item.pick })) return null;
      var reasons = inv.reasons || item.reasons || [];
      if (!Array.isArray(reasons)) reasons = [reasons];
      var signals = inv.signals || item.signals || inv.triggerReasons || item.triggerReasons || [];
      if (!Array.isArray(signals)) signals = [signals];
      return {
        fixture: fixtureName(item),
        home: item.home,
        away: item.away,
        league: item.league || '',
        kickoff: item.kickoff || '',
        market: item.market || (item.top && item.top.market) || '',
        pick: item.pick || item.label || (item.top && (item.top.label || item.top.pick)) || '',
        odds: item.odds != null ? item.odds : (item.top && item.top.sportyOdds),
        verdict: verdict,
        summary: textOf(inv.summary || item.summary || inv.headline || item.headline || inv.oddsSummary),
        reasons: reasons.map(textOf).filter(Boolean),
        signals: signals.map(textOf).filter(Boolean)
      };
    }).filter(Boolean);
    var summary = feed.summary || {};
    var counts = {
      totalInvestigated: num(summary.totalInvestigated != null ? summary.totalInvestigated : summary.investigated),
      marketTrap: num(summary.marketTrap != null ? summary.marketTrap : summary.trap),
      caution: num(summary.caution),
      verifiedValue: num(summary.verifiedValue != null ? summary.verifiedValue : summary.value)
    };
    if (counts.totalInvestigated == null) counts.totalInvestigated = rows.length;
    if (counts.marketTrap == null) counts.marketTrap = rows.filter(function(r){ return r.verdict === 'trap'; }).length;
    if (counts.caution == null) counts.caution = rows.filter(function(r){ return r.verdict === 'caution'; }).length;
    if (counts.verifiedValue == null) counts.verifiedValue = rows.filter(function(r){ return r.verdict === 'value'; }).length;
    return { generatedAt: feed.generatedAt || '', summary: counts, items: rows };
  }
  function mountIntel(root){
    if (!root) return;
    root.innerHTML = '<span class="p2u-ba-kicker">BetAgree intel</span>'
      + '<h2>BetAgree High-Odds Market Intel</h2>'
      + '<p class="p2u-ba-lead">Loading live high-odds market reaction notes…</p>';
    loadJson(INTEL_URL).then(function(feed){
      var intel = normalizeIntel(feed);
      if (!intel) {
        root.innerHTML = '<span class="p2u-ba-kicker">BetAgree intel</span>'
          + '<h2>BetAgree High-Odds Market Intel</h2>'
          + '<p class="p2u-ba-fallback">High-odds market notes will appear here when the BetAgree intel feed is available. Existing Predict2u high-odds codes stay below.</p>'
          + '<p class="p2u-ba-meta"><a href="' + BETAGREE + '" target="_blank" rel="noopener">Open BetAgree</a></p>';
        root.setAttribute('data-ba-state', 'fallback');
        return;
      }
      var filter = 'all';
      function draw(){
        var rows = intel.items.filter(function(item){ return filter === 'all' || item.verdict === filter; });
        var pills = VERDICTS.map(function(pair){
          return '<button type="button" data-ba-verdict="' + pair[0] + '" class="' + (filter === pair[0] ? 'is-on' : '') + '">' + pair[1] + '</button>';
        }).join('');
        var cards = rows.map(function(item){
          var reasons = item.reasons.map(function(line){ return '<li>' + esc(line) + '</li>'; }).join('');
          var signals = item.signals.map(function(line){ return '<span>' + esc(line.replace(/_/g, ' ')) + '</span>'; }).join('');
          var meta = [item.league, item.kickoff ? String(item.kickoff).replace('T', ' ').replace('.000Z', ' GMT').replace('Z', ' GMT') : '', item.market, item.pick, item.odds != null ? fmtOdds(item.odds) + ' odds' : ''].filter(Boolean).join(' · ');
          return '<article class="p2u-ba-card" data-ba-verdict-card="' + esc(item.verdict) + '">'
            + '<header><h3>' + esc(item.fixture) + '</h3><span class="p2u-ba-verdict ' + esc(item.verdict) + '">' + esc(verdictLabel(item.verdict)) + '</span></header>'
            + '<p>' + esc(meta) + '</p>'
            + (item.summary ? '<p>' + esc(item.summary) + '</p>' : '')
            + (reasons ? '<ul>' + reasons + '</ul>' : '')
            + (signals ? '<div class="p2u-ba-signals">' + signals + '</div>' : '')
            + '</article>';
        }).join('');
        var generated = intel.generatedAt ? String(intel.generatedAt).replace('T', ' ').replace('Z', ' GMT') : '';
        root.setAttribute('data-ba-state', 'ready');
        root.innerHTML = '<span class="p2u-ba-kicker">BetAgree intel</span>'
          + '<h2>BetAgree High-Odds Market Intel</h2>'
          + '<p class="p2u-ba-lead">Why bookies priced each team or pick high: injuries, cup rotation, Form/FTS DNA, and odds moves. High odds stay high risk.</p>'
          + '<div class="p2u-ba-tally" aria-label="High-odds intel summary">'
          + '<div class="is-value"><b data-ba-count="value">' + esc(String(intel.summary.verifiedValue || 0)) + '</b><span>Verified Value</span></div>'
          + '<div class="is-caution"><b data-ba-count="caution">' + esc(String(intel.summary.caution || 0)) + '</b><span>High-Odds Caution</span></div>'
          + '<div class="is-trap"><b data-ba-count="trap">' + esc(String(intel.summary.marketTrap || 0)) + '</b><span>Market Trap</span></div>'
          + '</div>'
          + '<div class="p2u-ba-pills" role="tablist" aria-label="Verdict filters">' + pills + '</div>'
          + (cards ? '<div class="p2u-ba-cards">' + cards + '</div>' : '<p class="p2u-ba-empty">No intel cards match this filter.</p>')
          + '<p class="p2u-ba-meta">' + esc(String(intel.summary.totalInvestigated || 0)) + ' investigated'
          + (generated ? ' · Updated ' + esc(generated) : '')
          + ' · <a href="' + BETAGREE + '" target="_blank" rel="noopener">More on BetAgree</a></p>';
      }
      root.onclick = function(e){
        var pill = e.target.closest('[data-ba-verdict]');
        if (!pill) return;
        filter = pill.getAttribute('data-ba-verdict') || 'all';
        draw();
      };
      draw();
    });
  }

  function boot(){
    mountCodes(document.getElementById('p2u-betagree-codes'));
    mountIntel(document.getElementById('p2u-betagree-intel'));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.P2UBetAgree = {
    loadJson: loadJson,
    visibleLegs: visibleLegs,
    isSrlLeg: isSrlLeg,
    isNgLeg: isNgLeg,
    normalizeIntel: normalizeIntel,
    normalizeSlip: normalizeSlip
  };
})();
