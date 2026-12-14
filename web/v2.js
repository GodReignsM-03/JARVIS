// J.A.R.V.I.S. · MK XV command center: the default look since MK XV.8. The classic look stays reachable for a week
// (System > Switch back to the classic look, or ?ui=old), then it's retired.
// Builds the new layout around the existing parts (same elements, same live data), so every voice and data feature
// keeps working exactly as before. Screens can be switched by tap or by voice ("pull up my money"): the new screen
// flies out of the core. The animation runs on this device while he is already answering, so it never adds a delay.
(function () {
  const q = new URLSearchParams(location.search).get("ui");
  try {
    if (q === "new") localStorage.removeItem("jarvis.ui");
    if (q === "old") localStorage.setItem("jarvis.ui", "old");
  } catch (_) {}
  let on = q !== "old";
  try { on = on && localStorage.getItem("jarvis.ui") !== "old"; } catch (_) {}
  if (!on) { window.V2 = null; return; }
  document.body.classList.add("v2");

  const $ = (id) => document.getElementById(id);
  const tripsOn = () => { try { return localStorage.getItem("jarvis.trips") !== "off"; } catch (_) { return true; } };
  const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = (t) => { const d = document.createElement("div"); d.textContent = t == null ? "" : String(t); return d.innerHTML; };
  const card = (id) => $(id) && $(id).closest(".card");

  // ---------- icons (stroke, 24 grid) ----------
  const I = {
    command: '<circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="8.5" stroke-dasharray="2.2 2.6"/>',
    vitals: '<polyline points="22 12 18 12 15 20 9 4 6 12 2 12"/>',
    money: '<path d="M12 2v20"/><path d="M17 5.5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    training: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
    routines: '<circle cx="12" cy="12" r="9.5"/><polyline points="8 12.5 11 15.5 16.5 9.5"/>',
    business: '<polyline points="22 6.5 13.5 15 8.5 10 2 16.5"/><polyline points="16 6.5 22 6.5 22 12.5"/>',
    reports: '<path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z"/><polyline points="14 2.5 14 8 19.5 8"/><path d="M8.5 13h7M8.5 17h7"/>',
    system: '<rect x="5" y="5" width="14" height="14" rx="2.5"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M19 9h3M19 15h3M2 9h3M2 15h3"/>',
    more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    weight: '<path d="M4 20h16"/><path d="M6.5 20 8 9h8l1.5 11"/><circle cx="12" cy="6" r="2.5"/>',
    protein: '<polygon points="13 2 4 14 12 14 11 22 20 10 12 10 13 2"/>',
    flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    faith: '<path d="M12 2.5v19M6.5 8h11"/>',
    up: '<polyline points="6 14 12 8 18 14"/>', down: '<polyline points="6 10 12 16 18 10"/>',
    store: '<path d="M3 9.5 4.5 4h15L21 9.5"/><path d="M4 10v10h16V10"/><path d="M9.5 20v-5.5h5V20"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M21.5 20a6.5 6.5 0 0 0-4-6"/>',
    play: '<rect x="2.5" y="5" width="19" height="14" rx="4"/><polygon points="10 9 15.5 12 10 15"/>',
    cart: '<circle cx="9" cy="20" r="1.3"/><circle cx="18" cy="20" r="1.3"/><path d="M2 3h3l2.6 12.4a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 2-1.6L21.5 7H6"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>',
  };
  const icon = (n, cls = "ic") => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n] || ""}</svg>`;

  // ---------- small charts (inline SVG, drawn from real data only) ----------
  let gid = 0;
  function smooth(pts) {  // Catmull-Rom -> Bézier: soft lines like the references, through every real point
    if (pts.length < 2) return "";
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    return d;
  }
  function line(series, { w = 220, h = 56, color = "var(--v-cyan)", goal = null, area = true, dots = false } = {}) {
    const vals = series.map((v, i) => [i, v]).filter((p) => p[1] != null);
    if (vals.length < 2) return `<div class="nochart">Not enough data yet</div>`;
    let lo = Math.min(...vals.map((p) => p[1])), hi = Math.max(...vals.map((p) => p[1]));
    if (goal != null && goal <= hi * 1.1 && goal >= lo * 0.9) { lo = Math.min(lo, goal); hi = Math.max(hi, goal); }
    const pad = (hi - lo) * 0.18 || 1; lo -= pad; hi += pad;
    const X = (i) => 4 + (i / (series.length - 1)) * (w - 8), Y = (v) => 4 + (1 - (v - lo) / (hi - lo)) * (h - 8);
    const pts = vals.map(([i, v]) => [X(i), Y(v)]);
    const d = smooth(pts), id = "g" + (++gid);
    const last = pts[pts.length - 1];
    return `<svg class="chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".32"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
      ${goal != null && goal >= lo && goal <= hi ? `<line x1="0" x2="${w}" y1="${Y(goal)}" y2="${Y(goal)}" class="goal"/>` : ""}
      ${area ? `<path d="${d} L${last[0]},${h} L${pts[0][0]},${h} Z" fill="url(#${id})"/>` : ""}
      <path d="${d}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linecap="round"/>
      ${dots ? pts.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="1.6" fill="${color}"/>`).join("") : ""}
    </svg><i class="chart-end" style="--ex:${(last[0] / w) * 100}%;--ey:${(last[1] / h) * 100}%;--c:${color}"></i>`;
  }
  function bars(items) {  // protein: one bar per day against the target
    const max = Math.max(...items.map((b) => b.g), items[0] ? items[0].target || 1 : 1);
    return `<div class="bars">${items.map((b, i) => `<div class="bar ${b.hit ? "hit" : ""} ${i === items.length - 1 ? "today" : ""}" title="${esc(b.day)}: ${b.g} g">
      <i style="height:${Math.max(4, (100 * b.g) / max)}%"></i><span>${"SMTWTFS"[new Date(b.day + "T12:00").getDay()]}</span></div>`).join("")}</div>`;
  }
  function dotRow(dots) {
    return `<div class="dots">${dots.map((d, i) => `<i class="${!d.runs ? "off" : d.done ? "on" : i === dots.length - 1 ? "today" : "miss"}" title="${esc(d.day)}"></i>`).join("")}</div>`;
  }
  function ring(pct, color = "var(--v-cyan)", inner = "") {
    return `<div class="vring" style="--p:${Math.max(0, Math.min(100, pct || 0))};--c:${color}"><div>${inner}</div></div>`;
  }
  function weekRow(dots) {
    return `<div class="week">${dots.map((d) => `<div class="wd ${d.done ? "on" : ""} ${d.planned ? "plan" : ""} ${d.future ? "future" : ""}"><i></i><span>${d.d}</span></div>`).join("")}</div>`;
  }
  function change(t) {
    if (!t.change_label) return "";
    const n = typeof t.change === "number" ? t.change : null;
    const cls = n == null ? "flat" : n > 0 ? "up" : n < 0 ? "down" : "flat";
    return `<span class="delta ${cls}">${n != null && n !== 0 ? icon(n > 0 ? "up" : "down", "ic xs") : ""}${esc(t.change_label)}</span>`;
  }

  // ---------- the shell ----------
  const VIEWS = [
    ["command", "Command", "command"], ["vitals", "Vitals", "vitals"], ["money", "Money", "money"],
    ["training", "Training", "training"], ["routines", "Routines", "routines"], ["business", "Cross Spur", "business"],
    ["socials", "Socials", "users"], ["reports", "Reports", "reports"], ["system", "System", "system"],
  ];
  const PHONE_TABS = ["command", "vitals", "money", "training"];
  const hud = $("hud");
  const shell = h("div", "", ""); shell.id = "v2";
  const rail = h("nav", "", `
    <div class="v-brand"><span class="v-logo"></span><div><b>J.A.R.V.I.S.</b><small id="v2-mark"></small></div></div>
    <div class="v-navlabel">Main</div>
    <div class="v-nav" role="tablist">${VIEWS.slice(0, 5).map(([v, n, ic]) => `<button data-view="${v}" role="tab">${icon(ic)}<span>${n}</span></button>`).join("")}</div>
    <div class="v-navlabel">Work</div>
    <div class="v-nav">${VIEWS.slice(5, 8).map(([v, n, ic]) => `<button data-view="${v}" role="tab">${icon(ic)}<span>${n}</span></button>`).join("")}</div>
    <div class="v-navlabel">J.A.R.V.I.S.</div>
    <div class="v-nav">${VIEWS.slice(8).map(([v, n, ic]) => `<button data-view="${v}" role="tab">${icon(ic)}<span>${n}</span></button>`).join("")}</div>
    <div class="v-railfoot"><div class="v-spend"><div class="v-spend-top"><span>AI this month</span><b id="v2-spend">—</b></div><div class="v-meter"><i id="v2-spend-bar"></i></div></div></div>`);
  rail.id = "v2-rail";
  const stage = h("section", ""); stage.id = "v2-stage";
  const top = h("header", "v-top", `
    <button class="v-menu" id="v2-menu" aria-label="Menu" aria-expanded="false"><i></i><i></i><i></i></button>
    <div class="v-hello"><h1 id="v2-greet">Good evening, sir</h1><p id="v2-sub">—</p></div>
    <div class="v-topright"><div class="core-mini" id="core-mini" title="Back to the core"></div></div>`);
  const voiceStrip = h("div", "v-voicestrip"); voiceStrip.id = "v2-voicestrip";
  const views = h("div", "v-views"); views.id = "v2-views";
  const dock = h("div", "v-dock"); dock.id = "v2-dock";
  const tabbar = h("nav", "v-tabbar", PHONE_TABS.map((v) => {
    const [, n, ic] = VIEWS.find((x) => x[0] === v);
    return `<button data-view="${v}">${icon(ic)}<span>${n}</span></button>`;
  }).join("") + `<button data-more>${icon("more")}<span>More</span></button>`);
  const sheet = h("div", "v-sheet", `<div class="v-sheet-box">${VIEWS.filter(([v]) => !PHONE_TABS.includes(v))
    .map(([v, n, ic]) => `<button data-view="${v}">${icon(ic)}<span>${n}</span></button>`).join("")}</div>`);
  sheet.hidden = true;
  const warp = h("div", "", "<i></i><i></i><i></i>"); warp.id = "v2-warp";
  stage.append(top, voiceStrip, views, dock);
  shell.append(rail, stage);
  document.body.append(shell, tabbar, sheet, warp);

  // status pill and mic toggle live top-right
  const topRight = top.querySelector(".v-topright");
  topRight.prepend($("status"));
  topRight.append($("wake-toggle"));
  // the command bar: type field + setup pill at the bottom of the stage
  dock.append($("type-form"), $("hold-talk"), $("setup-pill"), $("setup-menu"));
  $("type-input").placeholder = "Ask J.A.R.V.I.S. or type…";

  // the core: one canvas, flown between the big slot on Command and the small one top-right
  const core = h("div", ""); core.id = "v2-core";
  core.append($("orb"));
  document.body.append(core);
  const voice = h("div", "v-voice"); voice.id = "v2-voice";
  voice.append($("hearing"), $("caption-you"), $("caption-jarvis"), $("receipts"));

  // ---------- views ----------
  const V = {};
  const view = (name, html) => { const s = h("section", "v-view", html); s.dataset.view = name; s.hidden = true; views.append(s); V[name] = s; return s; };
  const slot = (id) => V && document.getElementById(id);

  view("command", `
    <div class="cmd">
      <div class="cmd-left stack" id="cmd-side"></div>
      <div class="cmd-center">
        <div class="core-slot" id="core-slot"></div>
        <div class="cmd-voice" id="v2-voice-home"></div>
        <div class="core-hint" id="core-hint"></div>
      </div>
      <div class="cmd-right stack">
        <div class="glass panel one-card">
          <div class="eyebrow">${icon("spark", "ic xs")} Today's one thing</div>
          <div class="hero-one" id="v2-one">Not set yet. Tell J.A.R.V.I.S. what matters most today.</div>
          <div class="hero-chips" id="v2-chips"></div>
        </div>
        <div class="tiles two mini" id="cmd-tiles"></div>
      </div>
      <div class="cmd-low cols three" id="cmd-low"></div>
    </div>`);
  view("vitals", `
    <div class="v-head"><h2>Vitals</h2><p>The six numbers that show whether you're becoming the man you described.</p></div>
    <div class="grid vit"><div class="tiles six" id="vit-tiles"></div>
      <div class="stack"><div class="glass panel" id="vit-dir"></div><div class="glass panel" id="vit-ai"></div></div></div>`);
  view("money", `
    <div class="v-head"><h2>Money</h2><p>Read-only from your bank. J.A.R.V.I.S. can see it, never move it.</p></div>
    <div class="grid money"><div class="glass panel big" id="money-hero"></div><div class="stack" id="money-side"></div></div>`);
  view("training", `
    <div class="v-head"><h2>Training</h2><p id="tr-sub">Lean bulk to 170 · the Batman split</p></div>
    <div class="grid train"><div class="stack" id="tr-a"></div><div class="glass panel big" id="tr-weight"></div><div class="stack" id="tr-b"></div></div>`);
  view("routines", `
    <div class="v-head"><h2>Routines</h2><p>A man of intention: the reps that build him.</p></div>
    <div class="grid rout"><div class="stack" id="rt-a"></div><div class="stack" id="rt-b"></div></div>`);
  view("business", `
    <div class="v-head"><h2>Cross Spur Co.</h2><p>Instagram and TikTok, read-only. The store comes later.</p></div>
    <div id="biz-body"></div>`);
  view("socials", `
    <div class="v-head"><h2>Socials</h2><p>Your personal Instagram and TikTok, read-only.</p></div>
    <div id="soc-body"></div>`);
  view("reports", `
    <div class="v-head"><h2>Reports</h2><p>Research and plans J.A.R.V.I.S. worked on in the background.</p></div>
    <div class="grid one" id="rep-a"><div class="glass panel empty-state" id="rep-empty">No reports yet. Ask for deep research or a week plan and it lands here.</div></div>`);
  view("system", `
    <div class="v-head"><h2>System</h2><p>The second brain, what J.A.R.V.I.S. has done, and how he's running.</p></div>
    <div class="grid sys"><div class="stack" id="sys-a"></div><div class="stack" id="sys-b"></div></div>`);

  // Move the existing live cards into the new screens (same elements: all the old updating code keeps working).
  const move = (el, where) => { if (el && where) where.append(el); };
  move(card("p-calendar"), $("cmd-side"));
  move($("c-routine"), $("cmd-side"));
  move(card("p-reminders"), $("cmd-low"));
  move(card("p-priorities"), $("cmd-low"));
  const two = card("p-mail");
  const split = (id, label, where) => { const c = h("section", "card"); c.append($(id).parentElement); where.append(c); return c; };
  split("p-mail", "Inbox", $("cmd-low"));
  const trCard = split("p-training", "Training", h("div"));
  if (two) two.remove();
  const holder = h("div"); holder.hidden = true; holder.append(card("p-money")); document.body.append(holder);
  move(card("p-kcal"), $("tr-b"));
  move(card("p-overdue"), $("rt-b"));
  move($("c-reports"), $("rep-a"));
  move(card("p-log"), $("sys-a"));
  const diag = document.querySelector(".card.diag");
  move(diag, $("sys-b"));
  if (diag) diag.open = true;
  const brainCard = h("section", "glass panel", `<div class="p-head">${icon("reports")}<span>Second brain</span></div><div id="v2-vault" class="muted">—</div>`);
  $("sys-a").prepend(brainCard);
  fetch("/api/health").then((r) => r.json()).then((hh) => {
    const v = hh.vault || {};
    $("v2-vault").innerHTML = !v.connected ? "Not connected." : v.problem ? '<span class="warnline">⚠ ' + esc(v.problem) + "</span>"
      : "Obsidian vault connected · synced " + (v.last_sync_min_ago == null ? "—" : v.last_sync_min_ago < 2 ? "just now" : v.last_sync_min_ago + " min ago");
  }).catch(() => {});
  const sysTools = h("section", "card", `<div class="label">Look</div>
    <button class="chip wide" id="v2-trips"></button>
    <button class="chip wide" id="v2-classic">Switch back to the classic look</button>`);
  $("sys-b").append(sysTools);
  const tripLabel = () => { $("v2-trips").textContent = "Voice trips through the core: " + (tripsOn() ? "ON" : "OFF"); };
  $("v2-trips").addEventListener("click", () => { try { localStorage.setItem("jarvis.trips", tripsOn() ? "off" : "on"); } catch (_) {} tripLabel(); });
  tripLabel();
  $("v2-classic").addEventListener("click", () => { try { localStorage.setItem("jarvis.ui", "old"); } catch (_) {} location.href = "/?ui=old"; });
  hud.hidden = true;

  // ---------- data: vitals and the parts of the dashboard the new screens draw ----------
  let VIT = null, DASH = null;
  function tileHTML(t, size = "") {
    const ic = { weight: "weight", training: "training", protein: "protein", routine: "flame", faith: "faith", money: "money" }[t.key] || "vitals";
    if (t.empty) return `<div class="glass tile ${size} t-${t.key} is-empty"><div class="t-top">${icon(ic)}<span>${esc(t.title)}</span></div>
      <div class="t-empty">${esc(t.empty)}</div></div>`;
    let viz = "";
    if (t.key === "weight") viz = line(t.series, { goal: t.goal, color: "var(--v-cyan)" });
    else if (t.key === "money") viz = line(t.series, { color: "var(--v-teal)" });
    else if (t.key === "protein") viz = bars(t.bars.map((b) => ({ ...b, target: t.target })));
    else if (t.key === "routine" || t.key === "faith") viz = dotRow(t.dots);
    else if (t.key === "training") viz = weekRow(t.week_dots);
    return `<div class="glass tile ${size} t-${t.key}${t.stale ? " stale" : ""}">
      <div class="t-top">${icon(ic)}<span>${esc(t.title)}</span>${t.stale ? '<em class="badge">stale</em>' : ""}</div>
      <div class="t-row"><div class="t-val">${esc(t.value)}<small>${esc(t.unit || "")}</small></div>${t.stale ? "" : change(t)}</div>
      <div class="t-viz">${viz}</div>
      <div class="t-sub">${esc(t.sub || "")}${t.approx ? " · approximate history" : ""}</div></div>`;
  }
  function bankNote() {
    const d = DASH && DASH.money;
    if (!d) return "";
    return d.problem ? ' · <span class="warnline">⚠ the bank needs attention</span>' : d.as_of ? " · bank data " + esc(d.as_of) : "";
  }
  const T = (k) => VIT && VIT.tiles.find((t) => t.key === k);

  function renderVitals() {
    if (!VIT) return;
    $("vit-tiles").innerHTML = VIT.tiles.map((t) => tileHTML(t)).join("");
    $("cmd-tiles").innerHTML = ["weight", "training", "protein", "money"].map((k) => T(k) && tileHTML(T(k), "sm")).join("");
    const dir = VIT.directives || [];
    $("vit-dir").innerHTML = `<div class="p-head">${icon("spark")}<span>Directives · this week</span></div>` + (dir.length
      ? `<ol class="directives">${dir.map((d, i) => `<li><b>0${i + 1}</b><span>${esc(d)}</span></li>`).join("")}</ol>`
      : `<div class="muted">Set in your Sunday check-in.</div>`);
    const ai = VIT.ai;
    $("vit-ai").innerHTML = `<div class="p-head">${icon("system")}<span>AI spend</span></div>
      <div class="ai-row">${ring(ai.pct, ai.pct > 80 ? "var(--v-amber)" : "var(--v-cyan)", `<b>${ai.pct}%</b>`)}
      <div><div class="big-num">$${ai.used.toFixed(2)}</div><div class="muted">of your $${ai.cap.toFixed(0)} monthly cap</div></div></div>`;
    $("v2-spend").textContent = `$${ai.used.toFixed(2)} / $${ai.cap.toFixed(0)}`;
    $("v2-spend-bar").style.width = ai.pct + "%";
    // Money screen
    const m = T("money");
    $("money-hero").innerHTML = !m || m.empty ? `<div class="empty-state">${esc(m ? m.empty : "Bank not connected.")}</div>`
      : `<div class="p-head">${icon("money")}<span>Spendable now</span>${change(m)}</div>
         <div class="hero-num">${esc(m.value)}</div><div class="muted">${esc(m.sub)}${bankNote()}</div>
         <div class="big-chart">${line(m.series, { w: 640, h: 170, color: "var(--v-teal)" })}</div>
         <div class="axis"><span>30 days ago</span><span>today</span></div>
         <div class="muted tiny">History is rebuilt from your transactions, so it's approximate.</div>`;
    let bills = $("v2-bills");
    if (!bills) { bills = h("section", "glass panel"); bills.id = "v2-bills"; $("money-side").prepend(bills); }
    const b = (m && m.bills_soon) || [];
    bills.innerHTML = `<div class="p-head">${icon("reports")}<span>Bills in the next 7 days</span></div>` + (b.length
      ? `<ol class="rows">${b.map((x) => `<li><span>${esc(x.name)}</span><b>$${Number(x.amount).toLocaleString()}</b><em>${esc(x.due)}</em></li>`).join("")}</ol>`
      : `<div class="muted">Nothing due this week.</div>`);
    // Training screen
    const w = T("weight"), tr = T("training"), pr = T("protein");
    $("tr-weight").innerHTML = !w || w.empty ? `<div class="empty-state">${esc(w ? w.empty : "")}</div>`
      : `<div class="p-head">${icon("weight")}<span>Weight → ${w.goal} lb</span>${change(w)}</div>
         <div class="hero-num">${esc(w.value)}<small> lb</small></div><div class="muted">${esc(w.sub)}</div>
         <div class="big-chart">${line(w.series, { w: 640, h: 170, goal: w.goal, dots: true })}</div>
         <div class="axis"><span>30 days ago</span><span>goal line ${w.goal} lb</span><span>today</span></div>`;
    let trA = $("v2-trweek");
    if (!trA) { trA = h("section", "glass panel"); trA.id = "v2-trweek"; $("tr-a").prepend(trA); $("tr-a").append(trCard); }
    trA.innerHTML = tr && !tr.empty ? `<div class="p-head">${icon("training")}<span>This week</span>${change(tr)}</div>
      <div class="hero-num sm">${esc(tr.value)}<small> ${esc(tr.unit)} sessions</small></div>${weekRow(tr.week_dots)}
      <div class="muted">${esc(tr.sub)}</div>` : "";
    let prC = $("v2-protein");
    if (!prC) { prC = h("section", "glass panel"); prC.id = "v2-protein"; $("tr-b").append(prC); }
    prC.innerHTML = pr && !pr.empty ? `<div class="p-head">${icon("protein")}<span>Protein · ${pr.target} g target</span>${change(pr)}</div>
      ${bars(pr.bars.map((x) => ({ ...x, target: pr.target })))}<div class="muted">${esc(pr.value)} of 7 days hit</div>` : "";
    // Routines screen
    const r = T("routine"), f = T("faith");
    let rtA = $("v2-rtstreaks");
    if (!rtA) { rtA = h("div", "tiles two"); rtA.id = "v2-rtstreaks"; $("rt-a").append(rtA); }
    rtA.innerHTML = [r, f].filter(Boolean).map((t) => tileHTML(t)).join("");
    // Command hero chips
    const chips = [];
    if (r && !r.empty) chips.push(`<span class="chip-g gold">${icon("flame", "ic xs")} ${esc(r.value)}-day routine streak</span>`);
    if (f && !f.empty && f.value !== "0") chips.push(`<span class="chip-g">${icon("faith", "ic xs")} ${esc(f.value)} days in the Word</span>`);
    if (tr && !tr.empty) chips.push(`<span class="chip-g">${icon("training", "ic xs")} ${esc(tr.value)} ${esc(tr.unit)} sessions</span>`);
    $("v2-chips").innerHTML = chips.join("");
  }

  function renderDash() {
    if (!DASH) return;
    const rt = DASH.routine, o = rt && rt.one_thing;
    $("v2-one").innerHTML = o ? esc(o.text) + (o.done === true ? ' <span class="ok">· done ✓</span>' : o.done === false ? ' <span class="miss">· missed</span>' : "")
      : "Not set yet. Tell J.A.R.V.I.S. what matters most today.";
    $("rep-empty").hidden = !!(DASH.reports && DASH.reports.length);
  }

  // ---------- MK XV-b: Instagram & TikTok ----------
  let SOCD = null;
  const ago = (iso) => { if (!iso) return ""; const d = (Date.now() - Date.parse(iso)) / 86400000; return d < 1 ? "today" : d < 2 ? "yesterday" : Math.round(d) + " days ago"; };
  const num = (x) => x == null ? "—" : Number(x).toLocaleString();
  function socialsHTML(owner) {
    const cards = (SOCD ? SOCD.accounts : []).filter((c) => c.owner === owner);
    if (!cards.length) return `<div class="glass panel biz-hero"><div class="biz-icon">${icon("users", "ic lg")}</div>
      <div><h3>Not connected yet</h3><p>${owner === "business" ? "Connect Cross Spur's Instagram and TikTok" : "Connect your personal Instagram and TikTok"}
      and the followers, growth and best posts show up here. Read-only: J.A.R.V.I.S. can never post or message.</p>
      <button class="chip" style="margin-top:12px" onclick="window.openSocials && window.openSocials()">Connect Instagram &amp; TikTok</button></div></div>`;
    const tot = SOCD.totals[owner], ch = tot.change_7d;
    const tiles = cards.map((c) => `<div class="glass tile t-soc">
      <div class="t-top">${icon(c.platform === "tt" ? "play" : "users")}<span>${esc(c.platform_name)} · @${esc(c.username || "")}</span>${c.error ? '<em class="badge">check</em>' : ""}</div>
      <div class="t-row"><div class="t-val">${num(c.followers)}<small>followers</small></div>${c.change_7d != null ? change({ change: c.change_7d, change_label: (c.change_7d >= 0 ? "+" : "") + c.change_7d.toLocaleString() + " / wk" }) : ""}</div>
      <div class="t-viz">${line(c.series, { color: "var(--v-cyan)" })}</div>
      <div class="t-sub">${c.error ? esc(c.error) : c.days_tracked < 7 ? `tracking ${c.days_tracked || 1} day${c.days_tracked === 1 ? "" : "s"} · weekly growth after 7` : `${num(c.latest.posts)} posts${c.latest.likes != null ? " · " + num(c.latest.likes) + " likes" : ""}`}</div></div>`).join("");
    const posts = cards.flatMap((c) => c.posts.map((p) => ({ ...p, plat: c.platform_name }))).sort((x, y) => String(y.posted_utc).localeCompare(String(x.posted_utc))).slice(0, 10);
    const best = posts.reduce((m, p) => (!m || (p.views || 0) > (m.views || 0) || (!p.views && !m.views && (p.likes || 0) > (m.likes || 0)) ? p : m), null);
    return `<div class="grid vit"><div class="stack">
        <div class="glass panel"><div class="p-head">${icon("users")}<span>${owner === "business" ? "Cross Spur" : "Personal"} · all platforms</span>${ch ? change({ change: ch, change_label: (ch >= 0 ? "+" : "") + ch.toLocaleString() + " this week" }) : ""}</div>
          <div class="hero-num">${num(tot.followers)}<small> followers</small></div></div>
        <div class="tiles two">${tiles}</div></div>
      <div class="glass panel"><div class="p-head">${icon("play")}<span>Recent posts</span></div>
        ${posts.length ? `<ol class="rows posts">${posts.map((p) => `<li class="${p === best ? "best" : ""}"><span>${p === best ? "★ " : ""}${esc((p.caption || "(no caption)").split("\n")[0].slice(0, 70))}<em> · ${esc(p.plat)} · ${ago(p.posted_utc)}</em></span>
          <b>${p.views != null ? num(p.views) + " views" : num(p.likes) + " likes"}</b></li>`).join("")}</ol>` : `<div class="muted">No posts read yet.</div>`}
        <button class="chip wide" onclick="window.openSocials && window.openSocials()">Manage accounts</button></div></div>`;
  }
  function renderSocials() { $("biz-body").innerHTML = socialsHTML("business"); $("soc-body").innerHTML = socialsHTML("personal"); }

  async function refresh() {
    try { SOCD = await (await fetch("/api/socials")).json(); renderSocials(); } catch (_) {}
    try { VIT = await (await fetch("/api/vitals")).json(); renderVitals(); } catch (_) {}
    try { DASH = await (await fetch("/api/dashboard")).json(); renderDash(); renderVitals(); } catch (_) {}
  }

  // ---------- the core: fly it to the right slot ----------
  let view_ = null;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  function coreTarget() { return view_ === "command" ? $("core-slot") : $("core-mini"); }
  function placeCore(animate, ms = 620) {
    const t = coreTarget();
    if (!t) return;
    const r = t.getBoundingClientRect();
    const before = core.getBoundingClientRect();
    Object.assign(core.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    core.classList.toggle("mini", view_ !== "command");
    // on Command the core scrolls with the page: hide the part that has scrolled out of view
    const vr = views.getBoundingClientRect();
    core.style.clipPath = view_ === "command"
      ? `inset(${Math.max(0, vr.top - r.top)}px 0 ${Math.max(0, r.bottom - vr.bottom)}px 0)` : "";
    if (animate && before.width && !reduce.matches) {
      const sx = before.width / r.width, dx = before.left - r.left, dy = before.top - r.top;
      core.animate([{ transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px) scale(${sx})` }, { transformOrigin: "0 0", transform: "none" }],
        { duration: ms, easing: "cubic-bezier(.2,.8,.2,1)" });
    }
  }
  // keep the voice captions with the core: under it on Command, in a slim strip on the other screens
  function placeVoice() {
    const home = view_ === "command" ? $("v2-voice-home") : voiceStrip;
    if (voice.parentElement !== home) home.append(voice);
    voiceStrip.classList.toggle("on", view_ !== "command");
  }
  // the routine card sits on Command and moves to Routines when that screen is open
  function placeShared() {
    const rc = $("c-routine");
    if (view_ === "routines") $("rt-a").prepend(rc); else $("cmd-side").append(rc);
  }

  function setActive(name) {
    view_ = name;
    for (const [k, s] of Object.entries(V)) s.hidden = k !== name;
    document.querySelectorAll("[data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === name && b.tagName === "BUTTON"));
    tabbar.querySelector("[data-more]").classList.toggle("on", !PHONE_TABS.includes(name));
    document.body.dataset.view = name;
    placeShared(); placeVoice();
    views.scrollTop = 0;
  }

  // Moving between screens is calm (MK XV.3): a quick fade, the core glides to its place, the new screen fades in.
  // By voice, a trip to a screen goes through the core first (Inside the core). Never delays his voice.
  let warpToken = 0;
  function go(name, how = "tap") {
    // Inside the core: "inside" or "inside:money" (go in, then look into the Money atom)
    if (typeof name === "string" && name.startsWith("inside")) {
      const parts = name.split(":"), key = parts[1] || null, query = key === "find" ? parts.slice(2).join(":") : null;
      if (!window.Inside) return;
      const inGo = () => query ? window.Inside.find(query) : window.Inside.enter(key);
      if (window.Inside.isOpen()) { inGo(); return; }
      inGo();
      return;
    }
    if (!V[name]) return;
    // by voice, a trip to a screen goes through the core: in, into its atom, then out into the screen
    if (how === "voice" && ATOM_FOR[name] && window.Inside && name !== view_ && !reduce.matches && tripsOn()) {
      window.Inside.travel(ATOM_FOR[name], () => land(name));
      return;
    }
    if (window.Inside && window.Inside.isOpen()) { window.Inside.exit(() => land(name)); return; }
    if (name === view_) { pulse(); return; }
    sheet.hidden = true;
    closeRailIfOverlay();
    const token = ++warpToken;
    const stop = () => [warp, views, core, ...warp.querySelectorAll("i")].forEach((el) => el.getAnimations().forEach((a) => a.cancel()));
    stop();
    if (reduce.matches) { setActive(name); placeCore(false); arrive(); return; }
    // calm: the current screen fades out quickly, the core glides to its new place, the new screen fades in
    const out = views.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: "ease-out", fill: "forwards" });
    Promise.race([out.finished, new Promise((r) => setTimeout(r, 300))]).catch(() => {}).then(() => {
      if (token !== warpToken) return;
      stop();
      setActive(name);
      placeCore(true, 480);
      views.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
      arrive();
    });
  }
  // arriving straight out of the core: the new screen comes out of the light toward you
  function land(name) {
    if (name === view_) { pulse(); return; }
    ++warpToken;
    [warp, views, core, ...warp.querySelectorAll("i")].forEach((el) => el.getAnimations().forEach((a) => a.cancel()));
    setActive(name);
    placeCore(false);
    if (!reduce.matches) views.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "ease-out" });
    arrive();
  }
  const ATOM_FOR = { money: "money", training: "training", routines: "routines", business: "cross", socials: "socials", reports: "reports" };
  function arrive() {
    const items = V[view_].querySelectorAll(".glass, .card, .v-head");
    items.forEach((el, i) => el.style.setProperty("--i", Math.min(i, 10)));
    document.body.classList.remove("v-arrive"); void document.body.offsetWidth; document.body.classList.add("v-arrive");
    setTimeout(() => document.body.classList.remove("v-arrive"), 1100);
  }
  function pulse() { core.classList.remove("pulse"); void core.offsetWidth; core.classList.add("pulse"); }

  // taps
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-view]");
    if (b && b.tagName === "BUTTON") { e.stopPropagation(); go(b.dataset.view); return; }
    if (e.target.closest("[data-more]")) { e.stopPropagation(); sheet.hidden = !sheet.hidden; return; }
    if (!sheet.hidden && !e.target.closest(".v-sheet-box")) sheet.hidden = true;
  });
  $("core-mini").addEventListener("click", () => go("command"));
  // ---------- your hands on the core (Command screen): drag turns it, pinch/scroll dives in, double-tap dives in ----------
  const touchy = matchMedia("(pointer: coarse)").matches;
  const hintSeen = () => { try { return localStorage.getItem("jarvis.dove") === "1"; } catch (_) { return false; } };
  $("core-hint").textContent = hintSeen() ? "" : touchy ? "Drag to turn the core · pinch into it to go inside" : "Drag to turn the core · scroll into it to go inside";
  const cpts = new Map();
  let cPinch = null, cLast = null, cMoved = 0, cTap = 0, cZoom = 1, cSpring = null;
  const diveIn = () => {
    try { localStorage.setItem("jarvis.dove", "1"); } catch (_) {}
    $("core-hint").textContent = "";
    go("inside");
    setTimeout(() => { cZoom = 1; window.Orb && Orb.setZoom(1); }, 400);
  };
  function setCoreZoom(z) {
    cZoom = Math.max(0.9, Math.min(1.3, z));
    if (window.Orb) Orb.setZoom(cZoom);
    if (cZoom >= 1.24) { cZoom = 1.24; diveIn(); return; }
    clearTimeout(cSpring);
    cSpring = setTimeout(() => { if (!cpts.size) { cZoom = 1; window.Orb && Orb.setZoom(1); } }, 380);   // let go early: it settles back
  }
  core.addEventListener("pointerdown", (e) => {
    if (view_ !== "command") return;
    cpts.set(e.pointerId, [e.clientX, e.clientY]);
    try { core.setPointerCapture(e.pointerId); } catch (_) {}
    if (cpts.size === 1) { cLast = [e.clientX, e.clientY, performance.now()]; cMoved = 0; window.Orb && Orb.grab(true); }
    if (cpts.size === 2) { const [a, b] = [...cpts.values()]; cPinch = [Math.hypot(a[0] - b[0], a[1] - b[1]), cZoom]; }
  });
  core.addEventListener("pointermove", (e) => {
    if (!cpts.has(e.pointerId)) return;
    cpts.set(e.pointerId, [e.clientX, e.clientY]);
    if (cpts.size >= 2 && cPinch) {
      const [a, b] = [...cpts.values()];
      setCoreZoom(cPinch[1] * Math.hypot(a[0] - b[0], a[1] - b[1]) / Math.max(20, cPinch[0])); cMoved = 99; return;
    }
    const t = performance.now(), dx = e.clientX - cLast[0], dy = e.clientY - cLast[1];
    cMoved += Math.abs(dx) + Math.abs(dy);
    if (window.Orb) Orb.turn(dx, dy, (t - cLast[2]) / 1000);
    cLast = [e.clientX, e.clientY, t];
  });
  const cUp = (e) => {
    if (!cpts.has(e.pointerId)) return;
    cpts.delete(e.pointerId);
    if (cpts.size < 2) cPinch = null;
    if (cpts.size) return;
    window.Orb && Orb.grab(false);
    if (cZoom !== 1 && cZoom < 1.24) setCoreZoom(cZoom);
    if (cMoved < 8 && e.type === "pointerup") {
      const now = performance.now();
      if (now - cTap < 330) { cTap = 0; diveIn(); } else cTap = now;   // double-tap: straight in
    }
  };
  core.addEventListener("pointerup", cUp);
  core.addEventListener("pointercancel", cUp);
  core.addEventListener("click", () => { if (view_ !== "command") go("command"); });   // the small core: tap to come home
  core.addEventListener("wheel", (e) => {
    if (view_ !== "command") return;
    e.preventDefault();
    setCoreZoom(cZoom - e.deltaY * 0.0012);
  }, { passive: false });
  addEventListener("resize", () => placeCore(false));
  views.addEventListener("scroll", () => { if (view_ === "command") placeCore(false); }, { passive: true });
  new ResizeObserver(() => placeCore(false)).observe(views);

  // greeting + date line
  function tick() {
    const n = new Date(), hr = n.getHours();
    $("v2-greet").textContent = (hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening") + ", sir";
    $("v2-sub").textContent = n.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }) + " · "
      + n.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  tick(); setInterval(tick, 15000);
  const mk = () => { const m = $("mark").textContent; if (m) $("v2-mark").textContent = m; };
  new MutationObserver(mk).observe($("mark"), { childList: true, characterData: true, subtree: true }); mk();

  // the side menu opens and closes (closed by default, so the core owns the screen); remembered on this device
  const wide = () => innerWidth > 1180;
  function setRail(open, remember = true) {
    shell.classList.toggle("rail-open", open);
    $("v2-menu").setAttribute("aria-expanded", String(open));
    if (remember && wide()) { try { localStorage.setItem("jarvis.rail", open ? "open" : "closed"); } catch (_) {} }
    setTimeout(() => placeCore(false), 380);   // after the slide
    requestAnimationFrame(() => placeCore(false));
  }
  function closeRailIfOverlay() { if (!wide() && shell.classList.contains("rail-open")) setRail(false, false); }
  $("v2-menu").addEventListener("click", (e) => { e.stopPropagation(); setRail(!shell.classList.contains("rail-open")); });
  rail.addEventListener("transitionend", () => placeCore(false));
  document.addEventListener("click", (e) => { if (!wide() && !e.target.closest("#v2-rail, #v2-menu")) closeRailIfOverlay(); });
  let railPref = "closed";
  try { railPref = localStorage.getItem("jarvis.rail") || "closed"; } catch (_) {}
  setRail(wide() && railPref === "open", false);

  setActive("command");
  requestAnimationFrame(() => placeCore(false));
  refresh(); setInterval(refresh, 60000);

  window.V2 = { go, refresh, current: () => view_ };
})();
