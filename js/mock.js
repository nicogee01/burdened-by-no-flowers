/* Mock draft: a Sleeper-style snake board with everyone's 2027 keepers already in place. */
(() => {
  "use strict";
  const B = window.BBNF, KA = B && B.keeperApi;
  const root = document.getElementById("mkRoot");
  if (!B || !KA || !root || !B.D.mock) return;
  const { D, $, esc, cur, tm } = B;
  const { K, ME, T, R, rowsFor, slotted, bestThree, keptSets, getSlot, pickNo } = KA;
  const NP = T * R;
  const POS = ["QB", "RB", "WR", "TE", "K", "DEF"];
  const NEED = { QB: 1, RB: 2, WR: 2, TE: 1, K: 1, DEF: 1 };
  const store = {
    get(k, d) { try { const v = localStorage.getItem("bbnf:mock:" + k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem("bbnf:mock:" + k, JSON.stringify(v)); } catch { /* private mode */ } },
  };
  const tname = (rid) => tm(cur, rid).name;
  const lastNm = (n) => { const w = n.split(" "); while (w.length > 1 && /^(jr|sr|ii|iii|iv|v)\.?$/i.test(w[w.length - 1])) w.pop(); return w[w.length - 1]; };
  const short = (n) => (n.length > 14 ? n.slice(0, 13) + "…" : n);

  // ---------- player pool ----------
  const pool = D.mock.players.map((p, i) => ({ id: p.id, name: p.n, pos: p.p, team: p.t, age: p.a, rank: i + 1 }));
  const byId = new Map(pool.map((p) => [p.id, p]));
  const war = new Map();
  for (const t of cur.teams) for (const r of rowsFor(String(t.rid))) {
    war.set(r.id, r.P);
    if (!byId.has(r.id)) { const p = { id: r.id, name: r.name, pos: r.pos, team: r.team, age: r.age, rank: 999 }; byId.set(r.id, p); }
  }

  // ---------- setup: order + keepers ----------
  const rids = cur.teams.map((t) => String(t.rid));
  function defaultOrder() { // last season's slots, with you moved to the slot you picked under My keepers
    const sl = K.slots[K.season] || {};
    const o = new Array(T).fill(null);
    for (const rid of rids) if (sl[rid] && !o[sl[rid] - 1]) o[sl[rid] - 1] = rid;
    for (const rid of rids) if (!o.includes(rid)) o[o.indexOf(null)] = rid;
    const want = getSlot() - 1, at = o.indexOf(ME);
    [o[want], o[at]] = [o[at], o[want]];
    return o;
  }
  function defaultKeep() {
    const ks = keptSets(), out = {};
    for (const rid of rids) out[rid] = (ks[rid] || []).map((r) => r.id);
    return out;
  }
  let order = store.get("order", null);
  if (!order || order.length !== T || !rids.every((r) => order.includes(r))) order = defaultOrder();
  let keep = store.get("keep", null) || defaultKeep();
  for (const rid of rids) if (!keep[rid]) keep[rid] = [];

  const slotOf = (rid) => order.indexOf(rid) + 1;
  const ridAt = (i) => { const r = Math.floor(i / T) + 1, k = i % T; return order[r % 2 ? k : T - 1 - k]; };
  const roundOf = (i) => Math.floor(i / T) + 1;
  const label = (i) => `${roundOf(i)}.${String((i % T) + 1).padStart(2, "0")}`;

  function keeperPicks() { // pick index -> keeper
    const at = {};
    for (const rid of rids) {
      const rows = rowsFor(rid).filter((r) => keep[rid].includes(r.id)).sort((a, b) => a.cost - b.cost);
      for (const r of slotted(rows, rid)) {
        let i = pickNo(r.slotR, slotOf(rid)) - 1;
        while (at[i] && i < NP) i += T; // shouldn't happen, but never overwrite
        at[i] = { id: r.id, rid, keeper: true, round: r.slotR };
      }
    }
    return at;
  }

  // ---------- draft state ----------
  let picks = store.get("picks", null);
  let control = store.get("control", "me");
  let speed = store.get("speed", 300);
  let running = false, timer = null;
  function fresh() {
    picks = new Array(NP).fill(null);
    const kp = keeperPicks();
    for (const [i, k] of Object.entries(kp)) picks[i] = k;
  }
  if (!picks || picks.length !== NP) fresh();
  const save = () => { store.set("picks", picks); store.set("order", order); store.set("keep", keep); };
  const nextIdx = () => picks.findIndex((p) => !p);
  const taken = () => new Set(picks.filter(Boolean).map((p) => p.id));
  const available = () => { const t = taken(); return pool.filter((p) => !t.has(p.id)); };
  const mineToPick = (i) => control === "all" || ridAt(i) === ME;
  const teamPicks = (rid) => picks.map((p, i) => (p && p.rid === rid ? { ...p, i } : null)).filter(Boolean);
  const started = () => picks.some((p) => p && !p.keeper);

  // ---------- the computer's pick ----------
  function cpuPick(i) {
    const rid = ridAt(i), rd = roundOf(i);
    const have = {}; POS.forEach((p) => (have[p] = 0));
    teamPicks(rid).forEach((p) => have[byId.get(p.id)?.pos || "WR"]++);
    const left = picks.filter((p, j) => j >= i && !p && ridAt(j) === rid).length;
    const need = POS.reduce((a, p) => a + Math.max(0, NEED[p] - have[p]), 0);
    let av = available();
    if (left <= need) av = av.filter((p) => have[p.pos] < NEED[p.pos]);
    let best = null, bestS = Infinity;
    av.slice(0, 40).forEach((p, k) => {
      let s = k + (Math.random() - 0.5) * (3 + rd * 0.5);
      if (p.pos === "K" || p.pos === "DEF") s += rd < R - 3 ? 1000 : have[p.pos] ? 1000 : -2;
      if (p.pos === "QB") s += have.QB >= 2 ? 60 : have.QB ? 14 : 0;
      if (p.pos === "TE") s += have.TE >= 2 ? 60 : have.TE ? 12 : 0;
      if ((p.pos === "RB" || p.pos === "WR") && have[p.pos] >= 6) s += 15;
      if (s < bestS) { bestS = s; best = p; }
    });
    return best || av[0];
  }
  function place(i, p) { picks[i] = { id: p.id, rid: ridAt(i), keeper: false }; save(); }

  function step() {
    const i = nextIdx();
    if (i < 0 || mineToPick(i)) { stop(); render(); return; }
    place(i, cpuPick(i));
    render();
    timer = setTimeout(step, speed);
  }
  function go() { if (running) return; running = true; renderBar(); step(); }
  function stop() { running = false; clearTimeout(timer); renderBar(); }
  function simToMe() { // instant
    stop();
    let i = nextIdx();
    while (i >= 0 && !mineToPick(i)) { place(i, cpuPick(i)); i = nextIdx(); }
    render();
  }
  function draft(id) {
    const i = nextIdx();
    if (i < 0 || !mineToPick(i)) return;
    place(i, byId.get(id));
    render();
    go();
  }
  function undo() {
    stop();
    const mine = picks.map((p, i) => (p && !p.keeper && mineToPick(i) ? i : -1)).filter((i) => i >= 0);
    const from = control === "all" ? Math.max(-1, ...picks.map((p, i) => (p && !p.keeper ? i : -1))) : mine.length ? Math.max(...mine) : -1;
    if (from < 0) return;
    for (let j = from; j < NP; j++) if (picks[j] && !picks[j].keeper) picks[j] = null;
    save(); render();
  }
  function restart(msg) { stop(); fresh(); save(); render(); if (msg) status(msg); }

  // ---------- rendering ----------
  const posFilter = { v: "All" };
  let search = "", rosterRid = ME;
  const status = (m) => { $("#mkStatus").innerHTML = m; };

  function renderBar() {
    $("#mkGo").textContent = running ? "Pause" : started() ? "Resume" : "Start draft";
    $("#mkGo").setAttribute("aria-pressed", running);
  }
  function cell(i) {
    const p = picks[i], rid = ridAt(i), now = i === nextIdx();
    const cls = ["mk-cell", rid === ME ? "is-me" : "", now ? "is-now" : ""];
    if (!p) return `<div class="${cls.join(" ")}"><span class="mk-no">${label(i)}</span>${now ? `<span class="mk-clock">${mineToPick(i) ? "Your pick" : "On the clock"}</span>` : ""}</div>`;
    const pl = byId.get(p.id) || { name: "?", pos: "", team: "" };
    const parts = pl.name.split(" "), first = parts.length > 1 ? parts[0] : "", last = parts.length > 1 ? parts.slice(1).join(" ") : pl.name;
    cls.push("mk-" + pl.pos);
    if (p.keeper) cls.push("is-keeper");
    return `<div class="${cls.join(" ")}" title="${esc(pl.name)}${p.keeper ? " (keeper)" : ""}"><span class="mk-no">${label(i)}${p.keeper ? ` <b class="mk-kp">Keeper</b>` : ""}</span><span class="mk-f">${esc(first)}</span><span class="mk-l">${esc(last)}</span><span class="mk-pt">${esc(pl.pos)} · ${esc(pl.team || "FA")}</span></div>`;
  }
  function renderBoard() {
    const head = order.map((rid, k) => `<div class="mk-th ${rid === ME ? "is-me" : ""}"><span>${k + 1}</span>${esc(short(tname(rid)))}</div>`).join("");
    let body = "";
    for (let r = 1; r <= R; r++) for (let s = 1; s <= T; s++) body += cell(pickNo(r, s) - 1);
    $("#mkBoard").innerHTML = head + body;
    const now = $("#mkBoard .is-now");
    if (now && running) now.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function renderAvail() {
    const i = nextIdx(), can = i >= 0 && mineToPick(i);
    const q = search.trim().toLowerCase();
    const rows = available().filter((p) => (posFilter.v === "All" || p.pos === posFilter.v) && (!q || p.name.toLowerCase().includes(q))).slice(0, 60);
    $("#mkAvail").innerHTML = rows.length ? rows.map((p) => {
      const w = war.get(p.id);
      return `<li class="mk-av"><span class="mk-rk">${p.rank > 900 ? "—" : p.rank}</span><span class="mk-nm"><b>${esc(p.name)}</b> <span class="asset__pos pos-${esc(p.pos)}">${esc(p.pos)} · ${esc(p.team || "FA")}${p.age ? " · " + p.age : ""}</span></span><span class="mk-war">${w != null ? w.toFixed(2) : ""}</span>${can ? `<button type="button" class="mk-draft" data-id="${esc(p.id)}">Draft</button>` : ""}</li>`;
    }).join("") : `<li class="muted">Nobody left who matches.</li>`;
  }
  function renderRoster() {
    const list = teamPicks(rosterRid).map((p) => ({ ...p, pl: byId.get(p.id) }));
    const g = {}; POS.forEach((p) => (g[p] = []));
    list.forEach((p) => g[p.pl?.pos || "WR"].push(p));
    $("#mkRoster").innerHTML = POS.map((pos) => `<div class="mk-rg"><h4>${pos} <small class="muted">${g[pos].length}</small></h4>${g[pos].length ? g[pos].map((p) => `<div class="mk-rp"><span>${esc(p.pl?.name || "?")}</span><small class="muted">${p.keeper ? "Keeper · " : ""}Rd ${roundOf(p.i)} · ${label(p.i)}</small></div>`).join("") : `<div class="muted mk-rp">—</div>`}</div>`).join("");
  }
  // starting lineup strength: QB, 2 RB, 2 WR, TE, 2 FLEX by Sleeper rank
  function lineup(rid) {
    const pl = teamPicks(rid).map((p) => byId.get(p.id)).filter(Boolean).sort((a, b) => a.rank - b.rank);
    const st = [], used = new Set();
    const take = (pos, n) => { for (const p of pl) if (n > 0 && !used.has(p.id) && pos.includes(p.pos)) { used.add(p.id); st.push(p); n--; } };
    take(["QB"], 1); take(["RB"], 2); take(["WR"], 2); take(["TE"], 1); take(["RB", "WR", "TE"], 2);
    const w = st.reduce((a, p) => a + (war.get(p.id) || 0), 0);
    return { st, avg: st.length ? st.reduce((a, p) => a + Math.min(p.rank, 400), 0) / st.length : 999, n: st.length, w };
  }
  function renderSummary() {
    const done = nextIdx() < 0;
    const rows = rids.map((rid) => ({ rid, ...lineup(rid) })).sort((a, b) => a.avg - b.avg);
    $("#mkSumTitle").textContent = done ? "Draft results" : "Starting lineups so far";
    $("#mkSum").innerHTML = `<div class="table-wrap"><table class="mk-sumt"><thead><tr><th class="n">#</th><th>Team</th><th class="n">Avg. rank of starters</th><th>Starting lineup</th></tr></thead><tbody>${rows.map((r, k) => `<tr class="${r.rid === ME ? "is-me" : ""}"><td class="n">${k + 1}</td><td><b>${esc(tname(r.rid))}</b></td><td class="n">${r.n ? r.avg.toFixed(0) : "—"}${r.n < 8 ? ` <small class="muted">(${r.n}/8)</small>` : ""}</td><td class="mk-lu">${r.st.map((p) => `<span class="pos-${esc(p.pos)}">${esc(lastNm(p.name))}</span>`).join(", ")}</td></tr>`).join("")}</tbody></table></div>`;
  }
  function renderStatus() {
    const i = nextIdx();
    if (i < 0) { status(`<b>Draft complete.</b> Every team's lineup is ranked below.`); return; }
    const rid = ridAt(i);
    if (mineToPick(i)) status(`<b>${rid === ME ? "You're" : esc(tname(rid)) + " is"} on the clock</b> at pick ${label(i)} (No. ${i + 1} overall). Pick from the list below.`);
    else if (running) status(`${esc(tname(rid))} is picking at ${label(i)}…`);
    else status(`Next up: ${esc(tname(rid))} at ${label(i)}. Press ${started() ? "Resume" : "Start draft"}, or sim straight to your pick.`);
  }
  function render() { renderBar(); renderBoard(); renderAvail(); renderRoster(); renderSummary(); renderStatus(); }

  // ---------- setup panel ----------
  function renderSetup() {
    $("#mkOrder").innerHTML = order.map((rid, k) => `<label class="select mk-slot"><span>Pick ${k + 1}</span><select data-slot="${k}">${rids.map((r) => `<option value="${r}" ${r === rid ? "selected" : ""}>${esc(tname(r))}${r === ME ? " (you)" : ""}</option>`).join("")}</select></label>`).join("");
    $("#mkKeep").innerHTML = order.map((rid) => {
      const rows = rowsFor(rid).sort((a, b) => b.S - a.S);
      const show = rows.filter((r, k) => k < 7 || keep[rid].includes(r.id));
      const placed = new Map(slotted(rows.filter((r) => keep[rid].includes(r.id)).sort((a, b) => a.cost - b.cost), rid).map((r) => [r.id, r.slotR]));
      return `<div class="mk-kt ${rid === ME ? "is-me" : ""}"><b>${esc(tname(rid))}</b><div class="mk-chips">${show.map((r) => { const on = keep[rid].includes(r.id); return `<button type="button" class="mk-chip ${on ? "is-on" : ""}" aria-pressed="${on}" data-rid="${rid}" data-id="${esc(r.id)}"><span class="pos-${esc(r.pos)}">${esc(r.pos)}</span> ${esc(r.name)} <small>Rd ${on ? placed.get(r.id) : r.cost}</small></button>`; }).join("")}</div></div>`;
    }).join("");
  }
  function changed(what) {
    save(); renderSetup();
    restart(`${what} changed, so the draft restarted with the new setup.`);
  }
  const okToReset = () => !started() || confirm("This restarts the mock draft. Continue?");
  $("#mkOrder").addEventListener("change", (e) => {
    const s = e.target.closest("select"); if (!s) return;
    if (!okToReset()) { renderSetup(); return; }
    const k = +s.dataset.slot, rid = s.value, was = order.indexOf(rid);
    [order[k], order[was]] = [order[was], order[k]];
    changed("Draft order");
  });
  $("#mkKeep").addEventListener("click", (e) => {
    const b = e.target.closest(".mk-chip"); if (!b) return;
    const { rid, id } = b.dataset, list = keep[rid];
    if (!list.includes(id) && list.length >= K.maxKeepers) { status(`${esc(tname(rid))} already has ${K.maxKeepers} keepers. Untick one first.`); return; }
    if (!okToReset()) return;
    keep[rid] = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    changed("Keepers");
  });
  $("#mkDefaults").addEventListener("click", () => {
    if (!okToReset()) return;
    order = defaultOrder(); keep = defaultKeep();
    changed("Order and keepers");
  });
  $("#mkShuffle").addEventListener("click", () => {
    if (!okToReset()) return;
    for (let k = T - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [order[k], order[j]] = [order[j], order[k]]; }
    changed("Draft order");
  });

  // ---------- controls ----------
  $("#mkGo").addEventListener("click", () => (running ? stop() : go()));
  $("#mkSim").addEventListener("click", simToMe);
  $("#mkUndo").addEventListener("click", undo);
  $("#mkReset").addEventListener("click", () => { if (okToReset()) restart("Fresh board. Keepers are already in place."); });
  const sp = $("#mkSpeed"); sp.value = String(speed);
  sp.addEventListener("change", () => { speed = +sp.value; store.set("speed", speed); });
  const ct = $("#mkControl"); ct.value = control;
  ct.addEventListener("change", () => { control = ct.value; store.set("control", control); stop(); render(); });
  $("#mkAvail").addEventListener("click", (e) => { const b = e.target.closest(".mk-draft"); if (b) draft(b.dataset.id); });
  $("#mkSearch").addEventListener("input", (e) => { search = e.target.value; renderAvail(); });
  B.tabs($("#mkPos"), ["All", ...POS], "All", (v) => { posFilter.v = v; renderAvail(); });
  const rs = $("#mkRosterTeam");
  rs.innerHTML = rids.map((r) => `<option value="${r}" ${r === ME ? "selected" : ""}>${esc(tname(r))}${r === ME ? " (you)" : ""}</option>`).join("");
  rs.addEventListener("change", () => { rosterRid = rs.value; renderRoster(); });
  // keep the keeper plan from "My keepers" in sync while no picks are made
  window.addEventListener("hashchange", () => {
    if (!location.hash.startsWith("#/keepers/mock") || started()) return;
    const mine = defaultKeep()[ME];
    if (mine.join() !== keep[ME].join()) { keep[ME] = mine; save(); renderSetup(); restart("Your keepers were updated from My keepers."); }
  });

  renderSetup();
  render();
})();
