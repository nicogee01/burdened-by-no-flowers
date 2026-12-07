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
  const img = (p, cls = "mk-img") => !p ? "" : `<img class="${cls}" loading="lazy" alt="" src="${p.pos === "DEF" ? `https://sleepercdn.com/images/team_logos/nfl/${esc(String(p.team || p.id).toLowerCase())}.png` : `https://sleepercdn.com/content/nfl/players/thumb/${esc(p.id)}.jpg`}" onerror="this.style.visibility='hidden'">`;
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
  function defaultOrder() { // fewest points for picks first
    return [...cur.teams].sort((x, y) => x.pf - y.pf).map((t) => String(t.rid));
  }
  function defaultKeep() {
    const ks = keptSets(), out = {};
    for (const rid of rids) out[rid] = (ks[rid] || []).map((r) => r.id);
    return out;
  }
  let order = store.get("order2", null);
  if (!order || order.length !== T || !rids.every((r) => order.includes(r))) order = defaultOrder();
  let keep = store.get("keep", null) || defaultKeep();
  for (const rid of rids) if (!keep[rid]) keep[rid] = [];

  const slotOf = (rid) => order.indexOf(rid) + 1;
  const ridAt = (i) => { const r = Math.floor(i / T) + 1, k = i % T; return order[r % 2 ? k : T - 1 - k]; };
  const roundOf = (i) => Math.floor(i / T) + 1;
  const label = (i) => `${roundOf(i)}.${String((i % T) + 1).padStart(2, "0")}`;

  // ---------- keeper rounds (league rules) ----------
  // Two keepers in the same round: one of them (your choice) moves up 3 rounds, e.g. two free agents at 16 -> one goes to 13.
  // A 4th keeper: your latest-round keeper moves up 3 rounds.
  let max4 = store.get("max4", false);
  let jump = store.get("jump", {}); // rid -> { round: player id who moves up }
  const maxK = () => (max4 ? 4 : K.maxKeepers);
  function placeKeepers(rid) {
    const rows = rowsFor(rid).filter((r) => keep[rid].includes(r.id))
      .map((r) => ({ id: r.id, name: r.name, pos: r.pos, P: r.P, cost: Math.min(r.cost, R), round: Math.min(r.cost, R), why: "" }));
    const groups = {}, ties = [];
    rows.forEach((r) => (groups[r.cost] = groups[r.cost] || []).push(r));
    for (const [rd, g] of Object.entries(groups)) {
      if (g.length < 2) continue;
      const chosen = (jump[rid] || {})[rd];
      const stays = [...g].sort((a, b) => (a.id === chosen) - (b.id === chosen) || b.P - a.P); // by default the better player keeps the round
      stays.slice(1).forEach((r, k) => { r.round = Math.max(1, r.cost - 3 * (k + 1)); r.why = `shares Rd ${rd}, moves up 3`; });
      ties.push({ rd: +rd, players: g, jumper: stays[1].id });
    }
    if (rows.length >= 4) {
      const last = [...rows].sort((a, b) => b.round - a.round || a.P - b.P)[0];
      last.round = Math.max(1, last.round - 3);
      last.why = last.why ? last.why + ", then 3 more as the 4th keeper" : "4th keeper: latest keeper moves up 3";
    }
    const used = new Set(); // anything still sharing a round slides up one at a time
    [...rows].sort((a, b) => a.round - b.round).forEach((r) => {
      while (used.has(r.round) && r.round > 1) r.round--;
      while (used.has(r.round)) r.round++;
      used.add(r.round);
    });
    return { rows, ties };
  }
  function keeperPicks() { // pick index -> keeper
    const at = {};
    for (const rid of rids) {
      for (const r of placeKeepers(rid).rows) {
        let i = pickNo(r.round, slotOf(rid)) - 1;
        while (at[i] && i < NP) i += T; // shouldn't happen, but never overwrite
        at[i] = { id: r.id, rid, keeper: true, round: r.round };
      }
    }
    return at;
  }

  // ---------- draft state ----------
  let picks = store.get("picks", null);
  let control = store.get("control", "me");
  let speed = store.get("speed", 300);
  let fixed = store.get("fixed", {}); // pick index -> player id you placed by hand
  let running = false, timer = null;
  function fresh() {
    picks = new Array(NP).fill(null);
    const kp = keeperPicks();
    for (const [i, k] of Object.entries(kp)) picks[i] = k;
    const kept = new Set(Object.values(kp).map((k) => k.id));
    for (const [i, id] of Object.entries(fixed)) {
      if (picks[i] || kept.has(id) || !byId.has(id)) { delete fixed[i]; continue; }
      picks[i] = { id, rid: ridAt(+i), keeper: false, fixed: true };
    }
  }
  if (!picks || picks.length !== NP || !store.get("order2", null)) fresh(); // new default order: start clean
  const save = () => { store.set("fixed", fixed); store.set("picks", picks); store.set("order2", order); store.set("keep", keep); };
  const nextIdx = () => picks.findIndex((p) => !p);
  const taken = () => new Set(picks.filter(Boolean).map((p) => p.id));
  const available = () => { const t = taken(); return pool.filter((p) => !t.has(p.id)); };
  const mineToPick = (i) => control === "all" || ridAt(i) === ME;
  const teamPicks = (rid) => picks.map((p, i) => (p && p.rid === rid ? { ...p, i } : null)).filter(Boolean);
  const started = () => picks.some((p) => p && !p.keeper && !p.fixed);

  // ---------- the computer's pick ----------
  function cpuPick(i) {
    const rid = ridAt(i), rd = roundOf(i);
    const have = {}; POS.forEach((p) => (have[p] = 0));
    teamPicks(rid).forEach((p) => have[byId.get(p.id)?.pos || "WR"]++);
    const left = picks.filter((p, j) => j >= i && !p && ridAt(j) === rid).length;
    const need = POS.reduce((a, p) => a + Math.max(0, NEED[p] - have[p]), 0);
    let av = available();
    if (left <= need) { const f = av.filter((p) => have[p.pos] < NEED[p.pos]); if (f.length) av = f; }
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
  function place(i, p) { if (!p) return; picks[i] = { id: p.id, rid: ridAt(i), keeper: false }; save(); }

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
    const mine = picks.map((p, i) => (p && !p.keeper && !p.fixed && mineToPick(i) ? i : -1)).filter((i) => i >= 0);
    const from = control === "all" ? Math.max(-1, ...picks.map((p, i) => (p && !p.keeper && !p.fixed ? i : -1))) : mine.length ? Math.max(...mine) : -1;
    if (from < 0) return;
    for (let j = from; j < NP; j++) if (picks[j] && !picks[j].keeper && !picks[j].fixed) picks[j] = null;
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
    if (!p) return `<button type="button" data-i="${i}" class="${cls.join(" ")}" aria-label="Pick ${label(i)}, ${esc(tname(rid))}: empty. Place a player here."><span class="mk-no">${label(i)}</span>${now ? `<span class="mk-clock">${mineToPick(i) ? "Your pick" : "On the clock"}</span>` : `<span class="mk-plus" aria-hidden="true">+</span>`}</button>`;
    const pl = byId.get(p.id) || { name: "?", pos: "", team: "" };
    const parts = pl.name.split(" "), first = parts.length > 1 ? parts[0] : "", last = parts.length > 1 ? parts.slice(1).join(" ") : pl.name;
    cls.push("mk-" + pl.pos);
    if (p.keeper) cls.push("is-keeper");
    if (p.fixed) cls.push("is-fixed");
    const tag = p.keeper ? ` <b class="mk-kp">Keeper</b>` : p.fixed ? ` <b class="mk-kp mk-kp--set">Set</b>` : "";
    return `<button type="button" data-i="${i}" class="${cls.join(" ")}" title="${esc(pl.name)}${p.keeper ? " (keeper)" : p.fixed ? " (placed by you)" : ""}"><span class="mk-no">${label(i)}${tag}</span><span class="mk-f">${esc(first)}</span><span class="mk-l">${esc(last)}</span><span class="mk-pt">${esc(pl.pos)} · ${esc(pl.team || "FA")}</span>${img(byId.get(p.id))}</button>`;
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
      return `<li class="mk-av"><span class="mk-rk">${p.rank > 900 ? "—" : p.rank}</span>${img(p, "mk-av__img")}<span class="mk-nm"><b>${esc(p.name)}</b> <span class="asset__pos pos-${esc(p.pos)}">${esc(p.pos)} · ${esc(p.team || "FA")}${p.age ? " · " + p.age : ""}</span></span><span class="mk-war">${w != null ? w.toFixed(2) : ""}</span>${can ? `<button type="button" class="mk-draft" data-id="${esc(p.id)}">Draft</button>` : ""}</li>`;
    }).join("") : `<li class="muted">Nobody left who matches.</li>`;
  }
  function renderRoster() {
    const list = teamPicks(rosterRid).map((p) => ({ ...p, pl: byId.get(p.id) }));
    const g = {}; POS.forEach((p) => (g[p] = []));
    list.forEach((p) => g[p.pl?.pos || "WR"].push(p));
    $("#mkRoster").innerHTML = POS.map((pos) => `<div class="mk-rg"><h4>${pos} <small class="muted">${g[pos].length}</small></h4>${g[pos].length ? g[pos].map((p) => `<div class="mk-rp">${img(p.pl, "mk-rp__img")}<span>${esc(p.pl?.name || "?")}</span><small class="muted">${p.keeper ? "Keeper · " : ""}Rd ${roundOf(p.i)} · ${label(p.i)}</small></div>`).join("") : `<div class="muted mk-rp">—</div>`}</div>`).join("");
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
      const pk = placeKeepers(rid), placed = new Map(pk.rows.map((r) => [r.id, r]));
      const all = rowsFor(rid).sort((a, b) => a.cost - b.cost || b.P - a.P);
      const sel = (k) => { const cur = keep[rid][k] || ""; return `<label class="select mk-ksel"><span>Keeper ${k + 1}${cur && placed.has(cur) ? ` · lands in Rd ${placed.get(cur).round}${placed.get(cur).round !== placed.get(cur).cost ? ` (from ${placed.get(cur).cost})` : ""}` : ""}</span><select data-rid="${rid}" data-k="${k}"><option value="">None</option>${all.filter((r) => r.id === cur || !keep[rid].includes(r.id)).map((r) => `<option value="${esc(r.id)}" ${r.id === cur ? "selected" : ""}>${esc(r.name)} (${esc(r.pos)}) · Rd ${r.cost}</option>`).join("")}</select></label>`; };
      return `<div class="mk-kt ${rid === ME ? "is-me" : ""}"><b>${esc(tname(rid))}${rid === ME ? " (you)" : ""}</b><div class="mk-ksels">${Array.from({ length: maxK() }, (_, k) => sel(k)).join("")}</div>${pk.ties.map((t) => `<label class="select mk-jump"><span>Rd ${t.rd} tie: who moves up 3 rounds?</span><select data-jump="${rid}" data-rd="${t.rd}">${t.players.map((r) => `<option value="${esc(r.id)}" ${r.id === t.jumper ? "selected" : ""}>${esc(r.name)} → Rd ${Math.max(1, t.rd - 3)}</option>`).join("")}</select></label>`).join("")}${pk.rows.some((r) => r.why.includes("4th")) ? `<p class="mk-note">4th keeper: ${pk.rows.filter((r) => r.why.includes("4th")).map((r) => `${esc(r.name)} moves up to Rd ${r.round}`).join("")}.</p>` : ""}</div>`;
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
  $("#mkKeep").addEventListener("change", (e) => {
    const s = e.target.closest("select[data-k]"); if (!s) return;
    if (!okToReset()) { renderSetup(); return; }
    const { rid } = s.dataset, k = +s.dataset.k;
    const slots = Array.from({ length: maxK() }, (_, j) => keep[rid][j] || "");
    if (s.value) for (let j = 0; j < slots.length; j++) if (j !== k && slots[j] === s.value) slots[j] = ""; // same player twice: move him
    slots[k] = s.value;
    keep[rid] = slots.filter(Boolean);
    changed("Keepers");
  });
  $("#mkKeep").addEventListener("change", (e) => {
    const s = e.target.closest("select[data-jump]"); if (!s) return;
    if (!okToReset()) { renderSetup(); return; }
    const rid = s.dataset.jump;
    jump[rid] = { ...(jump[rid] || {}), [s.dataset.rd]: s.value };
    store.set("jump", jump);
    changed("Keeper rounds");
  });
  const m4 = $("#mkMax4"); m4.checked = max4;
  m4.addEventListener("change", () => {
    if (!okToReset()) { m4.checked = max4; return; }
    max4 = m4.checked; store.set("max4", max4);
    if (!max4) for (const rid of rids) keep[rid] = keep[rid].slice(0, K.maxKeepers);
    changed("The 4th-keeper setting");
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

  // ---------- place a specific player in any spot ----------
  const dlg = $("#mkDlg");
  let spot = -1, dq = "";
  function spotList() {
    const q = dq.trim().toLowerCase();
    const p = picks[spot];
    const rows = pool.filter((x) => (!q || x.name.toLowerCase().includes(q)) && !(picks.find((y) => y && y.id === x.id && y.keeper))).slice(0, 50);
    $("#mkDlgList").innerHTML = rows.map((x) => {
      const at = picks.findIndex((y) => y && y.id === x.id);
      return `<li><button type="button" class="mk-dlg__p" data-id="${esc(x.id)}"><span class="mk-rk">${x.rank}</span>${img(x, "mk-av__img")}<b>${esc(x.name)}</b> <span class="asset__pos pos-${esc(x.pos)}">${esc(x.pos)} · ${esc(x.team || "FA")}</span>${at >= 0 ? `<small class="muted">${at === spot ? "here now" : "now at " + label(at) + " · moves here"}</small>` : ""}</button></li>`;
    }).join("") || (() => {
      const k = q && picks.find((y) => y && y.keeper && (byId.get(y.id)?.name || "").toLowerCase().includes(q));
      return `<li class="muted">${k ? `${esc(byId.get(k.id).name)} is a keeper for ${esc(tname(k.rid))}, so he can't go anywhere else. Change keepers under "Draft order &amp; keepers".` : "Nobody matches."}</li>`;
    })();
    $("#mkDlgClear").hidden = !p;
  }
  function openSpot(i) {
    const p = picks[i];
    stop();
    spot = i; dq = "";
    $("#mkDlgTitle").textContent = `Pick ${label(i)} · ${tname(ridAt(i))}`;
    if (p && p.keeper) {
      $("#mkDlgSub").textContent = `${byId.get(p.id)?.name || "This player"} is a keeper here. Change keepers under "Draft order & keepers".`;
      $("#mkDlgBody").hidden = true; $("#mkDlgClear").hidden = true;
    } else {
      $("#mkDlgSub").textContent = p ? `Now: ${byId.get(p.id)?.name}. Choose someone else, or clear the spot.` : "Choose who goes here. The computer works around it.";
      $("#mkDlgBody").hidden = false; $("#mkDlgQ").value = ""; spotList();
    }
    dlg.showModal();
    if (!(p && p.keeper)) $("#mkDlgQ").focus();
  }
  function setSpot(i, id) {
    const old = picks.findIndex((y) => y && y.id === id);
    if (old >= 0 && old !== i) { picks[old] = null; delete fixed[old]; }
    picks[i] = { id, rid: ridAt(i), keeper: false, fixed: true };
    fixed[i] = id;
    save(); render();
    status(`${esc(byId.get(id).name)} is set at ${label(i)} for ${esc(tname(ridAt(i)))}.${old >= 0 && old !== i ? ` His old spot, ${label(old)}, is open again.` : ""}`);
  }
  $("#mkBoard").addEventListener("click", (e) => { const c = e.target.closest("[data-i]"); if (c) openSpot(+c.dataset.i); });
  $("#mkDlgQ").addEventListener("input", (e) => { dq = e.target.value; spotList(); });
  $("#mkDlgList").addEventListener("click", (e) => { const b = e.target.closest(".mk-dlg__p"); if (!b) return; setSpot(spot, b.dataset.id); dlg.close(); });
  $("#mkDlgClear").addEventListener("click", () => { picks[spot] = null; delete fixed[spot]; save(); render(); status(`${label(spot)} is open again.`); dlg.close(); });
  $("#mkDlgX").addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  $("#mkClearSet").addEventListener("click", () => {
    if (!Object.keys(fixed).length) { status("You haven't placed anyone by hand."); return; }
    for (const i of Object.keys(fixed)) if (picks[i] && picks[i].fixed) picks[i] = null;
    fixed = {}; save(); render(); status("Removed every player you placed by hand.");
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
