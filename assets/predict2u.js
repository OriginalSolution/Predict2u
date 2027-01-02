(() => {
  const TAGS = {
    EARLY: { hard: true, label: "Too early" },
    DATA: { hard: true, label: "Bad table row" },
    BLOCKED: { hard: true, label: "Blocked" },
    CONFLICT: { hard: true, label: "Conflict" },
    COINFLIP: { hard: true, label: "Coin flip" },
    LONGSHOT: { hard: true, label: "Longshot" },
    GAP: { hard: true, label: "Market disagrees" },
    NOVALUE: { hard: true, label: "No value" },
    THIN: { hard: false, label: "Few venue games" },
    SPLIT: { hard: false, label: "Venue form disagrees" },
    HASENS: { hard: false, label: "Home-edge sensitive" },
    HIGHTOTAL: { hard: false, label: "High-scoring fixture" },
    THINEDGE: { hard: false, label: "Thin edge" }
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
  const pct = (x, d = 0) => (x == null || !Number.isFinite(Number(x)) ? "–" : (Number(x) * 100).toFixed(d) + "%");
  const odd = (x) => (x == null || x === "" || !Number.isFinite(Number(x)) ? "–" : String(x));
  const pad = (n) => String(n).padStart(2, "0");

  const state = {
    tab: "home",
    verdict: "BET",
    tier: "all",
    league: "all",
    day: "all",
    q: "",
    bookie: "sportybet",
    open: null,
    openSlip: null,
    ledgerQ: "",
    ledgerVerdict: "all",
    ledgerKind: "all",
    ledgerPage: 0
  };

  let IDX = null;
  let BOOKINGS = null;
  let LEDGER = [];
  const FILES = new Map();
  let ALL = [];

  function dkey(iso) {
    const d = new Date(iso);
    return Number.isNaN(d) ? "tbc" : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function dlabel(k) {
    if (k === "tbc") return "TBC";
    const today = dkey(new Date().toISOString());
    if (k === today) return "Today";
    const t = new Date();
    t.setDate(t.getDate() + 1);
    if (k === dkey(t.toISOString())) return "Tomorrow";
    return new Date(k + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  }
  function tlabel(iso) {
    const d = new Date(iso);
    return Number.isNaN(d) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function when(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d)) return "";
    return d.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }

  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, 1800);
  }

  async function fetchJson(url) {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) throw new Error("Could not load " + url);
    return r.json();
  }

  async function loadLeague(file) {
    if (FILES.has(file)) return FILES.get(file);
    const data = await fetchJson("site/" + file);
    FILES.set(file, data);
    return data;
  }

  async function loadAllLeagues() {
    if (!IDX) return;
    await Promise.all(IDX.leagues.map((l) => loadLeague(l.file)));
    ALL = [];
    for (const meta of IDX.leagues) {
      const data = FILES.get(meta.file);
      if (!data) continue;
      for (const fx of data.fixtures || []) {
        ALL.push({ ...fx, leagueMeta: data.league || {}, country: meta.country, leagueFile: meta.file });
      }
    }
    ALL.sort((a, b) => String(a.kickoff).localeCompare(String(b.kickoff)));
  }

  function principal(fx) {
    const p = fx.pick || {};
    const tip = (p.verdict === "BET" || p.verdict === "LEAN") && p.label && p.tier && p.tier !== "NO_EDGE" && p.tier !== "CONFLICT";
    return { pick: p, tip };
  }

  function verdictClass(v) {
    if (v === "BET") return "bet";
    if (v === "LEAN") return "lean";
    if (v === "NO_PRICE") return "noprice";
    return "nobet";
  }
  function verdictLabel(v, tip) {
    if (v === "BET" && tip) return "BET";
    if (v === "LEAN" && tip) return "LEAN · not a bet";
    if (v === "NO_PRICE") return "NO PRICE";
    if (v === "NO_BET") return "NO BET";
    return v || "NO BET";
  }
  function tierClass(t) {
    if (t === "A+") return "tier-aplus";
    if (t === "A") return "tier-a";
    if (t === "B+") return "tier-bplus";
    if (t === "B") return "tier-b";
    return "noedge";
  }
  function tagPills(list) {
    return (list || []).filter((k) => TAGS[k]).map((k) =>
      `<span class="pill ${TAGS[k].hard ? "hard" : "soft"}">${esc(TAGS[k].label)}</span>`
    ).join("");
  }

  function daysFrom(list) {
    return [...new Set(list.map((f) => dkey(f.kickoff)))].sort();
  }

  function filteredMatches() {
    const q = state.q.trim().toLowerCase();
    return ALL.filter((fx) => {
      const { pick, tip } = principal(fx);
      if (state.verdict === "BET" && !(tip && pick.verdict === "BET")) return false;
      if (state.verdict === "LEAN" && !(tip && pick.verdict === "LEAN")) return false;
      if (state.verdict === "picks" && !tip) return false;
      if (state.tier !== "all" && pick.tier !== state.tier) return false;
      if (state.league !== "all" && fx.league !== state.league) return false;
      if (state.day !== "all" && dkey(fx.kickoff) !== state.day) return false;
      if (q && ![fx.home, fx.away, fx.leagueName, fx.country].some((x) => String(x || "").toLowerCase().includes(q))) return false;
      return true;
    });
  }

  function marketRows(fx) {
    const p = fx.probs;
    if (!p) return "";
    const row = (label, x) => `<div class="market"><span>${esc(label)}</span><span>${pct(x, 1)}</span><span class="muted">${x ? odd((1 / x).toFixed(2)) : "–"}</span></div>`;
    const ou = Object.keys(p.OU || {}).sort((a, b) => a - b);
    return [
      row(fx.home + " win", p["1X2"] && p["1X2"]["1"]),
      row("Draw", p["1X2"] && p["1X2"].X),
      row(fx.away + " win", p["1X2"] && p["1X2"]["2"]),
      row(fx.home + " or draw", p.DC && p.DC["1X"]),
      row("Over 2.5", p.OU && p.OU["2.5"] && p.OU["2.5"].over),
      row("Under 2.5", p.OU && p.OU["2.5"] && p.OU["2.5"].under),
      row("Both teams to score", p.BTTS && p.BTTS.yes),
      ...ou.filter((l) => l !== "2.5").slice(0, 4).map((l) => row("Over " + l, p.OU[l].over))
    ].join("");
  }

  function valueRows(fx) {
    const rows = (fx.value || []).filter((v) => v.verdict === "BET" || v.verdict === "LEAN");
    if (!rows.length) return `<p class="note">No priced selection on this match clears a BET or LEAN value line.</p>`;
    return rows.map((v) => `<div class="market"><span>${esc(v.label)} · ${esc(v.verdict === "LEAN" ? "LEAN, not a bet" : "value line")}</span><span>${odd(v.odds)}</span><span>${pct(v.prob, 1)}</span></div>`).join("");
  }

  function detailHtml(fx) {
    const L = fx.leagueMeta || {};
    const xg = fx.xg || {};
    const hs = L.homeShare || {};
    return `<div class="detail">
      <div class="split">
        <div><span class="muted">xG</span><b>${odd(xg.home)} – ${odd(xg.away)}</b></div>
        <div><span class="muted">Home share used</span><b>${pct(hs.used, 1)}</b></div>
        <div><span class="muted">League goals</span><b>${odd(L.goalsPerMatch)}</b></div>
      </div>
      <p class="note">Venue split: season home goal share ${pct(hs.season, 1)}, prior ${pct(hs.prior, 1)}, trust ${pct(hs.trust, 0)}. Tables cannot see injuries or rotation.</p>
      <div class="markets">${marketRows(fx)}</div>
      <h3>Value at SportyBet prices</h3>
      <div class="markets">${valueRows(fx)}</div>
    </div>`;
  }

  function matchCard(fx) {
    const { pick, tip } = principal(fx);
    const open = state.open === fx.id;
    const v = pick.verdict || "NO_BET";
    const cls = tip ? verdictClass(v) : "nobet";
    const prob = pick.prob != null ? pick.prob : (fx.probs && fx.probs["1X2"] ? Math.max(fx.probs["1X2"]["1"] || 0, fx.probs["1X2"].X || 0, fx.probs["1X2"]["2"] || 0) : 0);
    const ev = pick.ev;
    const pickText = tip
      ? pick.label
      : (pick.tier === "CONFLICT" ? "No pick · conflict" : "No bet");
    const reason = !tip && pick.reason ? `<p class="note">${esc(String(pick.reason).split(",").map((k) => (TAGS[k] ? TAGS[k].label : k.replaceAll("_", " "))).join(" · "))}</p>` : "";
    return `<article class="match ${cls}" data-id="${esc(fx.id)}">
      <div class="match-top"><span>${esc(when(fx.kickoff))}</span><span>${esc(fx.country || "")} · ${esc(fx.leagueName || "")}</span></div>
      <div class="teams">${esc(fx.home)} <em>v</em> ${esc(fx.away)}</div>
      <div class="pick-line">${esc(pickText)}</div>
      <div class="pills">
        <span class="pill ${verdictClass(tip ? v : "NO_BET")}">${esc(verdictLabel(v, tip))}</span>
        ${tip && pick.tier ? `<span class="pill ${tierClass(pick.tier)}">${esc(pick.tier)}</span>` : ""}
        ${tagPills([...(fx.tags || []), ...(pick.tags || [])])}
      </div>
      ${tip ? `<div class="odds-row"><span>SportyBet <b>${odd(pick.odds)}</b></span><span class="muted">min ${odd(pick.minOdds)}</span><span>Kelly ${pick.stake ? pct(pick.stake, 1) : "–"}</span></div>
      <div class="bar-label"><span>Model ${pct(prob, 1)}</span><span>EV ${ev == null ? "–" : ((ev > 0 ? "+" : "") + pct(ev, 1))}</span></div>
      <div class="bar ${v === "LEAN" ? "lean" : ""}"><i style="width:${Math.max(4, Math.min(100, prob * 100)).toFixed(1)}%"></i></div>` : reason}
      <div class="card-actions">
        <button type="button" data-open="${esc(fx.id)}">${open ? "Hide breakdown" : "Full breakdown"}</button>
        ${fx.url ? `<a class="primary" href="${esc(fx.url)}" target="_blank" rel="noopener">Open on SportyBet</a>` : ""}
      </div>
      ${open ? detailHtml(fx) : ""}
    </article>`;
  }

  function renderSummary() {
    if (!IDX) return;
    const s = IDX.summary || {};
    const v = s.principalVerdicts || {};
    $("statLeagues").textContent = String(IDX.leagues.length);
    $("statFixtures").textContent = String(s.fixtures || ALL.length || 0);
    $("statBets").textContent = String(v.BET || 0);
    $("statLeans").textContent = String(v.LEAN || 0);
    const built = IDX.generatedAt ? new Date(IDX.generatedAt) : null;
    $("updated").textContent = built && !Number.isNaN(built)
      ? "Last updated " + built.toLocaleString()
      : "Waiting for tonight’s slate";
  }

  function renderDays(target, list) {
    const keys = daysFrom(list);
    $(target).innerHTML = [["all", "All week"]].concat(keys.map((k) => [k, dlabel(k)]))
      .map(([k, l]) => `<button class="day" type="button" data-day="${esc(k)}" aria-pressed="${state.day === k}">${esc(l)}</button>`).join("");
  }

  function renderHome() {
    const bets = ALL.filter((fx) => principal(fx).tip && fx.pick.verdict === "BET");
    $("homeBets").innerHTML = bets.length ? bets.map(matchCard).join("") : `<div class="empty"><strong>No BET picks on this slate</strong>The model only says BET when the SportyBet price beats its minimum odds and no hard tag applies.</div>`;
    const leans = ALL.filter((fx) => principal(fx).tip && fx.pick.verdict === "LEAN");
    $("homeLeans").innerHTML = leans.length ? leans.map(matchCard).join("") : `<div class="empty"><strong>No leans tonight</strong>A lean is a smaller edge, labelled separately from a bet.</div>`;
    const sporty = BOOKINGS && BOOKINGS.bookies.find((b) => b.id === "sportybet");
    const slips = (sporty && sporty.slips) || [];
    $("homeCodes").innerHTML = slips.length
      ? slips.map((s) => slipCard(sporty, s)).join("")
      : `<div class="empty"><strong>Awaiting nightly code</strong>No verified SportyBet booking code is published yet.</div>`;
  }

  function renderExplorer() {
    const leagueSel = $("leagueFilter");
    if (IDX && leagueSel.options.length <= 1) {
      leagueSel.innerHTML = `<option value="all">All leagues</option>` + IDX.leagues
        .slice()
        .sort((a, b) => (a.country + a.name).localeCompare(b.country + b.name))
        .map((l) => `<option value="${esc(l.id)}">${esc(l.country)} · ${esc(l.name)}</option>`).join("");
    }
    leagueSel.value = state.league;
    $("teamSearch").value = state.q;
    document.querySelectorAll("[data-verdict]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.verdict === state.verdict)));
    document.querySelectorAll("[data-tier]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tier === state.tier)));
    renderDays("explorerDays", ALL);
    const list = filteredMatches();
    $("explorerCount").textContent = `${list.length} match${list.length === 1 ? "" : "es"}`;
    if (!ALL.length) {
      $("explorerList").innerHTML = `<div class="loading">Loading league files…</div>`;
      return;
    }
    $("explorerList").innerHTML = list.length
      ? list.map(matchCard).join("")
      : `<div class="empty"><strong>Nothing matches these filters</strong>Try All Matches, or clear the team search. NO BET results stay off the picks list.</div>`;
  }

  function slipCard(bookie, slip) {
    const open = state.openSlip === slip.code;
    const url = slip.url || (bookie.id === "sportybet" && slip.code ? `https://www.sportybet.com/gh/?shareCode=${encodeURIComponent(slip.code)}` : "");
    return `<article class="code-card">
      <header>
        <div>
          <div class="bookie-name">${esc(bookie.name)} · ${esc(slip.region || bookie.region || "")}</div>
          <h3>${esc(slip.title || "Booking code")}</h3>
        </div>
        <span class="pill ${slip.status === "verified" ? "bet" : "soft"}">${esc(slip.status || "listed")}</span>
      </header>
      <div class="code-value">${esc(slip.code)}</div>
      <div class="odds-row"><span>${esc(String(slip.legsCount || (slip.legs || []).length))} legs</span><span>Combined <b>${odd(slip.combinedOdds)}</b></span></div>
      <div class="code-actions">
        <button class="copy" type="button" data-copy="${esc(slip.code)}">Copy Code</button>
        ${url ? `<a class="load" href="${esc(url)}" target="_blank" rel="noopener">Load on SportyBet</a>` : ""}
        <button class="ghost" type="button" data-slip="${esc(slip.code)}">${open ? "Hide legs" : "Show legs"}</button>
      </div>
      ${open ? `<div class="legs">${(slip.legs || []).map((leg) => `<div class="leg"><div><b>${esc(leg.match)}</b><div class="muted">${esc(leg.league)} · ${esc(when(leg.kickoff))}</div><div>${esc(leg.pick)} · ${esc(leg.verdict === "LEAN" ? "LEAN, not a bet" : leg.verdict)} · ${esc(leg.tier || "")}</div></div><b>${odd(leg.odds)}</b></div>`).join("")}</div>` : ""}
    </article>`;
  }

  function renderCodes() {
    if (!BOOKINGS) {
      $("codesBoard").innerHTML = `<div class="loading">Loading booking codes…</div>`;
      return;
    }
    $("bookieRow").innerHTML = BOOKINGS.bookies.map((b) =>
      `<button class="bookie" type="button" data-bookie="${esc(b.id)}" aria-pressed="${state.bookie === b.id}">${esc(b.name)}</button>`
    ).join("");
    const bookie = BOOKINGS.bookies.find((b) => b.id === state.bookie) || BOOKINGS.bookies[0];
    const slips = (bookie && bookie.slips) || [];
    if (!slips.length) {
      $("codesBoard").innerHTML = `<div class="empty"><strong>Awaiting nightly code</strong>${esc(bookie.note || (bookie.name + " has no verified booking code on this slate yet."))}</div>`;
      return;
    }
    $("codesBoard").innerHTML = slips.map((s) => slipCard(bookie, s)).join("");
  }

  function ledgerFiltered() {
    const q = state.ledgerQ.trim().toLowerCase();
    return LEDGER.filter((r) => {
      if (state.ledgerVerdict !== "all" && r.verdict !== state.ledgerVerdict) return false;
      if (state.ledgerKind !== "all" && r.kind !== state.ledgerKind) return false;
      if (q && ![r.home, r.away, r.label, r.leagueName, r.fixtureId].some((x) => String(x || "").toLowerCase().includes(q))) return false;
      return true;
    });
  }

  function renderLedger() {
    const total = LEDGER.length;
    const bets = LEDGER.filter((r) => r.verdict === "BET").length;
    const leans = LEDGER.filter((r) => r.verdict === "LEAN").length;
    const picks = LEDGER.filter((r) => r.kind === "pick").length;
    $("ledTotal").textContent = String(total);
    $("ledBets").textContent = String(bets);
    $("ledLeans").textContent = String(leans);
    $("ledPicks").textContent = String(picks);
    $("ledgerSearch").value = state.ledgerQ;
    $("ledgerVerdict").value = state.ledgerVerdict;
    $("ledgerKind").value = state.ledgerKind;
    const rows = ledgerFiltered();
    const size = 25;
    const pages = Math.max(1, Math.ceil(rows.length / size));
    if (state.ledgerPage >= pages) state.ledgerPage = pages - 1;
    const slice = rows.slice(state.ledgerPage * size, state.ledgerPage * size + size);
    $("ledgerList").innerHTML = slice.length ? slice.map((r) => `<article class="ledger-row">
      <div><b>${esc(r.home)} v ${esc(r.away)}</b><div class="muted">${esc(r.leagueName)} · ${esc(when(r.kickoff))}</div></div>
      <div>${esc(r.label)}<div class="muted">${esc(r.kind)} · odds ${odd(r.odds)} · model ${pct(r.prob, 1)}</div></div>
      <div class="pills"><span class="pill ${verdictClass(r.verdict)}">${esc(r.verdict === "LEAN" ? "LEAN · not a bet" : r.verdict)}</span>${r.tier ? `<span class="pill ${tierClass(r.tier)}">${esc(r.tier)}</span>` : ""}</div>
    </article>`).join("") : `<div class="empty"><strong>No ledger rows match</strong>The ledger is append-only proof of published model lines.</div>`;
    $("ledgerPager").innerHTML = `<button class="ghost" type="button" data-page="prev">Previous</button><span class="muted">Page ${state.ledgerPage + 1} of ${pages} · ${rows.length} rows</span><button class="ghost" type="button" data-page="next">Next</button>`;
    $("ledgerNote").textContent = total
      ? "No settled results are on this ledger yet. Hits and misses appear after nightly settle."
      : "Ledger is empty.";
  }

  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll("[data-tab]").forEach((b) => {
      if (b.dataset.tab === tab) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    $("viewHome").classList.toggle("hidden", tab !== "home");
    $("viewCodes").classList.toggle("hidden", tab !== "codes");
    $("viewExplorer").classList.toggle("hidden", tab !== "explorer");
    $("viewLedger").classList.toggle("hidden", tab !== "ledger");
    if (location.hash.slice(1) !== tab) history.replaceState(null, "", "#" + tab);
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function render() {
    renderSummary();
    if (state.tab === "home") renderHome();
    if (state.tab === "codes") renderCodes();
    if (state.tab === "explorer") renderExplorer();
    if (state.tab === "ledger") renderLedger();
  }

  document.addEventListener("click", async (e) => {
    const tab = e.target.closest("[data-tab]");
    if (tab) { setTab(tab.dataset.tab); return; }
    const verdict = e.target.closest("[data-verdict]");
    if (verdict) { state.verdict = verdict.dataset.verdict; renderExplorer(); return; }
    const tier = e.target.closest("[data-tier]");
    if (tier) { state.tier = tier.dataset.tier; renderExplorer(); return; }
    const day = e.target.closest("[data-day]");
    if (day) { state.day = day.dataset.day; render(); return; }
    const bookie = e.target.closest("[data-bookie]");
    if (bookie) { state.bookie = bookie.dataset.bookie; renderCodes(); return; }
    const copy = e.target.closest("[data-copy]");
    if (copy) {
      try { await navigator.clipboard.writeText(copy.dataset.copy); toast("Copied " + copy.dataset.copy); }
      catch (err) { toast(copy.dataset.copy); }
      return;
    }
    const slip = e.target.closest("[data-slip]");
    if (slip) { state.openSlip = state.openSlip === slip.dataset.slip ? null : slip.dataset.slip; render(); return; }
    const open = e.target.closest("[data-open]");
    if (open) { state.open = state.open === open.dataset.open ? null : open.dataset.open; render(); return; }
    const page = e.target.closest("[data-page]");
    if (page) {
      state.ledgerPage += page.dataset.page === "next" ? 1 : -1;
      if (state.ledgerPage < 0) state.ledgerPage = 0;
      renderLedger();
    }
  });

  $("leagueFilter").addEventListener("change", (e) => { state.league = e.target.value; renderExplorer(); });
  $("teamSearch").addEventListener("input", (e) => { state.q = e.target.value; renderExplorer(); });
  $("ledgerSearch").addEventListener("input", (e) => { state.ledgerQ = e.target.value; state.ledgerPage = 0; renderLedger(); });
  $("ledgerVerdict").addEventListener("change", (e) => { state.ledgerVerdict = e.target.value; state.ledgerPage = 0; renderLedger(); });
  $("ledgerKind").addEventListener("change", (e) => { state.ledgerKind = e.target.value; state.ledgerPage = 0; renderLedger(); });

  async function start() {
    const hash = location.hash.slice(1);
    if (["home", "codes", "explorer", "ledger"].includes(hash)) state.tab = hash;
    try {
      IDX = await fetchJson("site/index.json");
    } catch (err) {
      $("updated").textContent = err.message;
    }
    try {
      BOOKINGS = await fetchJson("site/bookings.json");
    } catch (err) {
      BOOKINGS = { bookies: [] };
    }
    try {
      const text = await fetch("ledger.jsonl", { cache: "no-store" }).then((r) => {
        if (!r.ok) throw new Error("Could not load ledger.jsonl");
        return r.text();
      });
      LEDGER = text.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
    } catch (err) {
      LEDGER = [];
    }
    setTab(state.tab);
    try {
      await loadAllLeagues();
      render();
    } catch (err) {
      $("homeBets").innerHTML = `<div class="empty"><strong>League files did not load</strong>${esc(err.message)}</div>`;
    }
  }

  start();
})();
