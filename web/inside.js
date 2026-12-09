// J.A.R.V.I.S. · MK XV.3 · Inside the Core (hologram direction).
// The core opens up and you're inside its sphere: its own particles gather into the parts of his life (second brain,
// memory, skills, routines, money, training, Cross Spur, reports), each with a thin line to its name and count.
// Tap one and it fills the sphere: the particles regroup into what lives there (each note, routine step, bill...).
// Still unless something happens: only the regrouping moves. Only real data. Drawn here on the device (no AI).
(function () {
  if (!document.body.classList.contains("v2") || !window.V2) { window.Inside = null; return; }
  const $ = (id) => document.getElementById(id);
  const esc = (t) => { const d = document.createElement("div"); d.textContent = t == null ? "" : String(t); return d.innerHTML; };
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const small = () => innerWidth <= 820;

  // ---------- layer ----------
  const layer = document.createElement("div");
  layer.id = "inside";
  layer.hidden = true;
  layer.innerHTML = `
    <canvas id="inside-canvas" aria-label="Inside the core"></canvas>
    <div class="in-hud">
      <button class="in-back" id="in-back" aria-label="Back">‹ <span id="in-back-label">Out of the core</span></button>
      <div class="in-crumb"><b>Inside the core</b><span id="in-crumb"></span></div>
    </div>
    <div class="in-say" id="in-say"><div id="in-you"></div><div id="in-jarvis"></div></div>
    <div class="in-hint" id="in-hint"></div>
    <aside class="in-card glass" id="in-card" hidden></aside>`;
  document.body.append(layer);
  const canvas = $("inside-canvas"), ctx = canvas.getContext("2d"), card = $("in-card");

  const GOLD = [240, 210, 150], CYAN = [150, 232, 255], WHITE = [235, 250, 255];
  const SCREEN = { money: "money", training: "training", routines: "routines", cross: "business", reports: "reports", brain: "system", memory: "system", skills: "system" };
  // where the eight parts sit inside the sphere (fractions of its radius), arranged like the mockup he approved
  const SLOTS = { brain: [-0.42, -0.36], skills: [0.04, -0.6], money: [0.4, -0.32], memory: [-0.56, 0.24], routines: [-0.1, 0.06],
                  training: [0.4, 0.3], cross: [0.62, -0.02], reports: [0.04, 0.6] };

  // ---------- state ----------
  let atoms = [], open = false, focus = null, itemOpen = null, hover = null, hits = new Map(), lastQuery = "";
  let groups = [];          // what the particles are gathered into right now: [{x, y, r, label, sub, col, key|it}]
  const parts = [];         // the particles
  let sphere = { x: 0, y: 0, R: 0 }, sphereFrom = null, sphereTo = null, sphereT = 1;
  let fade = 0, fadeTarget = 0, morphT = 1, raf = 0, last = 0, afterExit = null, core = null;
  const hitKey = (it) => it.kind + "|" + it.ref;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  }
  addEventListener("resize", () => { if (open) { resize(); layout(); } });

  // the sphere's place: centred, or to the left when the panel is open (above it on a phone)
  function home() {
    const W = innerWidth, H = innerHeight, ph = small();
    if (ph) return { x: W / 2, y: focus ? H * 0.3 : H * 0.45, R: Math.min(W * 0.44, H * (focus ? 0.25 : 0.34)) };
    return { x: focus ? W * 0.38 : W / 2, y: H * 0.5, R: Math.min(W, H) * (focus ? 0.38 : 0.42) };
  }

  // ---------- particles ----------
  function makeParticles() {
    parts.length = 0;
    const n = small() ? 1300 : 2400;
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, th = Math.random() * 6.283, s = Math.sqrt(1 - u * u);
      const r = Math.random() < 0.7 ? 0.82 + Math.random() * 0.18 : Math.pow(Math.random(), 0.55) * 0.82;
      parts.push({ s: [Math.cos(th) * s * r, u * r, Math.sin(th) * s * r], x: 0, y: 0, fx: 0, fy: 0, tx: 0, ty: 0, g: -1,
                   dust: Math.random() < 0.3, sz: 0.9 + Math.random() * 1.0, tw: Math.random() * 6.283, d: Math.random() * 0.35,
                   gold: Math.random() < 0.06, col: CYAN, a: 0.6 });
    }
  }
  let spin = 0;
  function spherePoint(p) {   // where a particle sits in the plain sphere (slowly turning: the core's own look)
    const cs = Math.cos(spin), sn = Math.sin(spin);
    const x = p.s[0] * cs - p.s[2] * sn, z = p.s[0] * sn + p.s[2] * cs;
    return [sphere.x + x * sphere.R, sphere.y + p.s[1] * sphere.R, (z + 1) / 2];
  }

  // give every non-dust particle a group and a target spot inside that group
  function assign(list) {
    groups = list;
    const live = parts.filter((p) => !p.dust);
    const weights = list.map((gp) => Math.max(0.25, gp.w));
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    let k = 0;
    list.forEach((gp, gi) => {
      const share = Math.round((weights[gi] / total) * live.length);
      for (let j = 0; j < share && k < live.length; j++, k++) live[k].g = gi;
    });
    for (; k < live.length; k++) live[k].g = -1;
    for (const p of parts) {
      p.fx = p.x; p.fy = p.y;
      const gp = p.g >= 0 ? groups[p.g] : null;
      if (gp) { const t = Math.random() * 6.283, dd = Math.pow(Math.random(), 0.6) * gp.r; p.ox = Math.cos(t) * dd; p.oy = Math.sin(t) * dd; }
    }
    morphT = 0;
  }
  function targetOf(p) {
    const gp = p.g >= 0 ? groups[p.g] : null;
    if (!gp) { const q = spherePoint(p); return [q[0], q[1], q[2]]; }
    return [gp.x + p.ox, gp.y + p.oy, 0.85];
  }

  // ---------- the parts of his life (level 1) and what lives in one (level 2) ----------
  function atomGroups() {
    const maxC = Math.max(1, ...atoms.map((a) => a.count));
    return atoms.map((a) => {
      const [fx, fy] = SLOTS[a.key] || [0, 0];
      const r = sphere.R * (a.count ? 0.05 + 0.07 * Math.sqrt(a.count / maxC) : 0.03);
      const done = a.key === "routines" && a.activity > 0.5;
      return { key: a.key, x: sphere.x + fx * sphere.R, y: sphere.y + fy * sphere.R, r, w: a.count ? Math.sqrt(a.count) : 0.4,
               label: a.name, sub: subFor(a), col: a.key === "routines" || done ? GOLD : CYAN,
               dim: !a.count, side: fx < 0 ? -1 : 1 };
    });
  }
  function subFor(a) {   // a short count line under each part's name
    if (!a.count) return "empty for now";
    const unit = { brain: "notes", memory: "facts", skills: "playbooks", training: "entries", cross: "notes", reports: "reports" }[a.key];
    if (unit) return `${a.count} ${unit}`;
    if (a.key === "routines") { const m = /(\d+) of (\d+) done today/.exec(a.detail || ""); return m ? `${m[1]} of ${m[2]} today` : `${a.count} steps`; }
    if (a.key === "money") return (a.detail || "").split(" · ")[0];
    return String(a.count);
  }
  function itemsFor(a) {
    const found = [...hits.values()].filter((h) => h.atom === a.key).map((h) => ({ title: h.title, kind: h.kind, ref: h.ref, group: "found" }));
    const seen = new Set(found.map(hitKey));
    return found.concat((a.items || []).filter((it) => !seen.has(hitKey(it))));
  }
  function itemGroups(a) {
    const list = itemsFor(a).slice(0, small() ? 8 : 12), n = list.length || 1;
    return list.map((it, i) => {
      const t = ((i + 0.5) / n) * 6.283 - 1.57, d = 0.62;   // half a step round: nothing sits dead top or bottom, so names never collide
      const x = sphere.x + Math.cos(t) * sphere.R * d, y = sphere.y + Math.sin(t) * sphere.R * d;
      const hit = hits.has(hitKey(it));
      return { it, x, y, r: sphere.R * (hit ? 0.06 : 0.045), w: 1, label: it.title.length > 24 ? it.title.slice(0, 23) + "…" : it.title,
               sub: it.done ? "done" : hit ? "found" : (it.group || it.kind), col: it.done ? GOLD : hit ? WHITE : CYAN, hit,
               side: Math.cos(t) < 0 ? -1 : 1 };
    });
  }
  function layout() {   // (re)place the sphere and regroup the particles for the current level
    const to = home();
    sphereFrom = { ...sphere }; sphereTo = to; sphereT = 0;
    sphere = { ...to };                       // groups are laid out against the final sphere...
    const list = focus ? itemGroups(focus) : atomGroups();
    sphere = { ...sphereFrom };               // ...while the sphere itself glides there
    assign(list);
  }

  // ---------- drawing ----------
  function draw(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    fade += (fadeTarget - fade) * Math.min(1, dt * (fadeTarget ? 4 : 6));
    if (!fadeTarget && fade < 0.02) { finishExit(); return; }
    morphT = Math.min(1, morphT + dt / (reduce.matches ? 0.01 : 0.9));
    sphereT = Math.min(1, sphereT + dt / (reduce.matches ? 0.01 : 0.8));
    if (sphereFrom && sphereTo) {
      const k = ease(sphereT);
      sphere = { x: sphereFrom.x + (sphereTo.x - sphereFrom.x) * k, y: sphereFrom.y + (sphereTo.y - sphereFrom.y) * k,
                 R: sphereFrom.R + (sphereTo.R - sphereFrom.R) * k };
    }
    spin += dt * 0.03;
    const dpr = canvas.width / innerWidth, W = canvas.width, H = canvas.height;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    zoomShown += (zoomAcc - zoomShown) * Math.min(1, dt * 10);
    if (Math.abs(zoomShown) > 0.002 && zoomAt) {
      const k = 1 + zoomShown * 0.22;
      ctx.translate(zoomAt[0], zoomAt[1]); ctx.scale(k, k); ctx.translate(-zoomAt[0], -zoomAt[1]);
    }
    // the sphere's outline and quiet ticks: you're inside it
    ctx.globalAlpha = fade;
    ctx.strokeStyle = "rgba(120,225,255,.22)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(sphere.x, sphere.y, sphere.R * 1.06, 0, 6.283); ctx.stroke();
    ctx.strokeStyle = "rgba(120,225,255,.12)"; ctx.beginPath();
    for (let i = 0; i < 120; i++) { const t = (i / 120) * 6.283, l = i % 10 === 0 ? 8 : 3, R0 = sphere.R * 1.06 + 6;
      ctx.moveTo(sphere.x + Math.cos(t) * R0, sphere.y + Math.sin(t) * R0); ctx.lineTo(sphere.x + Math.cos(t) * (R0 + l), sphere.y + Math.sin(t) * (R0 + l)); }
    ctx.stroke();
    const glow = ctx.createRadialGradient(sphere.x, sphere.y, 0, sphere.x, sphere.y, sphere.R);
    glow.addColorStop(0, `rgba(30,140,180,${0.16 * (1 - morphT * 0.5)})`); glow.addColorStop(1, "rgba(5,20,30,0)");
    ctx.fillStyle = glow; ctx.fillRect(sphere.x - sphere.R, sphere.y - sphere.R, sphere.R * 2, sphere.R * 2);

    // particles: each glides from where it was to its spot (a little staggered so they flow, not jump)
    ctx.globalCompositeOperation = "lighter";
    for (const p of parts) {
      const k = ease(Math.max(0, Math.min(1, (morphT - p.d * 0.5) / (1 - p.d * 0.5))));
      const t = targetOf(p);
      p.x = p.fx + (t[0] - p.fx) * k; p.y = p.fy + (t[1] - p.fy) * k;
      const gp = p.g >= 0 ? groups[p.g] : null;
      const lit = gp && hover === gp;
      const base = gp ? (gp.dim ? 0.35 : 0.9) : 0.12 + 0.3 * t[2];
      const a = Math.min(1, base * (0.8 + 0.2 * Math.sin(now / 1500 + p.tw)) * (lit ? 1.25 : 1)) * fade;
      const col = gp ? (p.gold && gp.col === CYAN ? GOLD : gp.col) : p.gold ? GOLD : CYAN;
      ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${a})`;
      const s = p.sz * (gp ? 1 : 0.85);
      ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
    }
    // a soft centre in each group
    for (const gp of groups) {
      const k = ease(morphT), r = gp.r * 0.7;
      const g = ctx.createRadialGradient(gp.x, gp.y, 0, gp.x, gp.y, r);
      g.addColorStop(0, `rgba(${gp.col.join(",")},${(gp.dim ? 0.2 : 0.55) * k * fade})`); g.addColorStop(1, `rgba(${gp.col.join(",")},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(gp.x, gp.y, r, 0, 6.283); ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";

    // names on thin leader lines, once the particles have mostly arrived
    const la = Math.max(0, (morphT - 0.55) / 0.45) * fade, ph = small();
    const placed = [];
    for (const gp of groups) {
      if (ph) {
        const lit = hover === gp;
        if (!gp.it) {
          ctx.textAlign = "center";
          ctx.font = `${lit ? 600 : 500} 11px Inter, system-ui, sans-serif`;
          ctx.fillStyle = `rgba(232,246,251,${(gp.dim ? 0.6 : 1) * la})`;
          ctx.fillText(gp.label, gp.x, gp.y + gp.r + 14);
          ctx.font = "500 9.5px Inter, system-ui, sans-serif";
          ctx.fillStyle = gp.col === GOLD ? `rgba(240,210,150,${0.85 * la})` : `rgba(140,225,250,${0.7 * la})`;
          ctx.fillText(gp.sub, gp.x, gp.y + gp.r + 26);
        }
        placed.push({ gp, x: gp.x, y: gp.y, r: Math.max(gp.r * 1.5, 24), lx: gp.x - 40, ly: gp.y + gp.r, lw: 80, lh: 30 });
        continue;
      }
      const side = gp.side;
      const lit = hover === gp || (focus && gp.key === undefined && itemOpen && gp.it === itemOpen);
      const x1 = gp.x + side * gp.r * 0.95, y1 = gp.y, x2 = gp.x + side * (gp.r + (ph ? 12 : 28)), y2 = gp.y - gp.r * 0.55 - 4;
      const x3 = x2 + side * (ph ? 10 : 34);
      ctx.strokeStyle = `rgba(120,225,255,${(lit ? 0.6 : 0.32) * la})`; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y2); ctx.stroke();
      ctx.textAlign = side > 0 ? "left" : "right";
      const tx = x3 + side * 6;
      ctx.font = `${lit ? 600 : 500} ${ph ? 11.5 : 13}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = gp.hit ? `rgba(255,236,200,${la})` : `rgba(232,246,251,${(gp.dim ? 0.6 : 1) * la})`;
      ctx.fillText(gp.label, tx, y2 - 2);
      ctx.font = `500 ${ph ? 10 : 11}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = gp.col === GOLD ? `rgba(240,210,150,${0.85 * la})` : `rgba(140,225,250,${0.7 * la})`;
      ctx.fillText(gp.sub, tx, y2 + 13);
      const tw = Math.max(ctx.measureText(gp.label).width, 60);
      placed.push({ gp, x: gp.x, y: gp.y, r: Math.max(gp.r * 1.3, 22), lx: side > 0 ? tx : tx - tw, ly: y2 - 14, lw: tw, lh: 32 });
    }
    window.__insidePlaced = placed.map((o) => (o.gp.it ? { kid: { it: o.gp.it }, x: o.x, y: o.y, r: o.r } : { key: o.gp.key, x: o.x, y: o.y, r: o.r }));
    hitAreas = placed;
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(draw);
  }
  let hitAreas = [], zoomShown = 0;

  // ---------- tapping ----------
  function pick(x, y) {
    for (const o of hitAreas) {
      if (Math.hypot(o.x - x, o.y - y) < o.r) return o.gp;
      if (x >= o.lx - 6 && x <= o.lx + o.lw + 6 && y >= o.ly - 4 && y <= o.ly + o.lh) return o.gp;
    }
    return null;
  }
  canvas.addEventListener("pointermove", (ev) => { const g = pick(ev.clientX, ev.clientY); hover = g; canvas.style.cursor = g ? "pointer" : "default"; });
  canvas.addEventListener("click", (ev) => {
    if (tMoved > 8) return;
    const g = pick(ev.clientX, ev.clientY);
    if (!g) return;
    if (g.it) openItem(g.it); else focusOn(g.key);
  });

  // ---------- your hands inside: drag turns the sphere; pinch/scroll in on a part to look inside it, out to step back ----------
  let zoomAcc = 0, zoomAt = null, zoomSpring = null, zoomLock = 0;   // one scroll = one step (trackpads keep scrolling after you stop)
  const tp = new Map(); let tPinch = null, tLast = null, tMoved = 0;
  function nearestTo(x, y) {
    let best = null, bd = 1e9;
    for (const o of hitAreas) { const d = Math.hypot(o.x - x, o.y - y); if (d < bd) { bd = d; best = o.gp; } }
    return best;
  }
  function zoomStep(amount, x, y) {
    if (performance.now() < zoomLock) return;
    zoomAcc = Math.max(-1, Math.min(1, zoomAcc + amount));
    zoomAt = [x, y];
    clearTimeout(zoomSpring);
    zoomSpring = setTimeout(() => { zoomAcc = 0; }, 420);                // stop early: it settles back
    if (zoomAcc >= 0.8) {                                               // in: the part under your fingers (or nearest)
      zoomAcc = 0; zoomLock = performance.now() + 800;
      const g = pick(x, y) || nearestTo(x, y);
      if (g && g.it) openItem(g.it); else if (g && g.key) focusOn(g.key);
    } else if (zoomAcc <= -0.8) { zoomAcc = 0; zoomLock = performance.now() + 800; back(); }   // out: one level back
  }
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); if (open) zoomStep(-e.deltaY * 0.004, e.clientX, e.clientY); }, { passive: false });
  canvas.addEventListener("pointerdown", (e) => {
    tp.set(e.pointerId, [e.clientX, e.clientY]);
    if (tp.size === 1) { tLast = [e.clientX, e.clientY]; tMoved = 0; }
    if (tp.size === 2) { const [a, b] = [...tp.values()]; tPinch = Math.hypot(a[0] - b[0], a[1] - b[1]); }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!tp.has(e.pointerId)) return;
    tp.set(e.pointerId, [e.clientX, e.clientY]);
    if (tp.size >= 2 && tPinch) {
      const [a, b] = [...tp.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      zoomStep((d - tPinch) / 160, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); tPinch = d; tMoved = 99; return;
    }
    const dx = e.clientX - tLast[0];
    tMoved += Math.abs(dx) + Math.abs(e.clientY - tLast[1]);
    spin += dx * 0.006;                                                  // the sphere around you turns with your hand
    tLast = [e.clientX, e.clientY];
  });
  const tUp = (e) => { tp.delete(e.pointerId); if (tp.size < 2) tPinch = null; };
  canvas.addEventListener("pointerup", tUp); canvas.addEventListener("pointercancel", tUp);

  // ---------- looking into one part ----------
  function focusOn(key) {
    const a = atoms.find((x) => x.key === key);
    if (!a) return;
    focus = a; itemOpen = null; hover = null;
    layout();
    renderList(a);
  }
  function unfocus() {
    focus = null; itemOpen = null; hover = null; card.hidden = true;
    $("in-crumb").textContent = ""; $("in-back-label").textContent = "Out of the core";
    layout();
  }
  function showCard() { card.hidden = false; card.classList.remove("in-card-show"); void card.offsetWidth; card.classList.add("in-card-show"); }
  function renderList(a) {
    itemOpen = null;
    $("in-crumb").textContent = " › " + a.name;
    $("in-back-label").textContent = "Back";
    const scr = SCREEN[a.key], list = itemsFor(a), found = [...hits.values()].filter((h) => h.atom === a.key).length;
    card.innerHTML = `<div class="in-card-head"><h3>${esc(a.name)}</h3><button class="in-x" aria-label="Close">×</button></div>
      <div class="in-card-sub">${found && lastQuery ? `Found ${found} for “${esc(lastQuery)}” · ` : ""}${esc(a.detail || "")}</div>
      ${list.length ? `<ol class="in-items">${list.slice(0, 14).map((it, i) => `<li data-i="${i}" class="${it.done ? "done" : ""} ${hits.has(hitKey(it)) ? "hit" : ""}"><span>${esc(it.title)}</span><em>${esc(it.group || it.kind)}</em></li>`).join("")}</ol>
        ${list.length > 14 ? `<div class="in-more">+ ${Math.max(a.count, list.length) - 14} more inside</div>` : ""}`
        : `<div class="in-empty">Nothing lives here yet.${a.key === "cross" ? " Add Cross Spur notes or connect the store and it fills in." : ""}</div>`}
      ${scr ? `<button class="chip wide in-open" data-screen="${scr}">Open the ${esc(scr === "business" ? "Cross Spur" : scr === "system" ? "System" : a.name)} screen</button>` : ""}`;
    showCard();
    card.querySelectorAll(".in-items li").forEach((li) => li.onclick = (e) => { e.stopPropagation(); openItem(list[+li.dataset.i]); });
    card.querySelector(".in-x").onclick = (e) => { e.stopPropagation(); unfocus(); };
    const ob = card.querySelector(".in-open");
    if (ob) ob.onclick = (e) => { e.stopPropagation(); exit(() => window.V2.go(ob.dataset.screen)); };
  }
  async function openItem(it) {
    if (!it) return;
    const a = atoms.find((x) => x.key === it.atom) || focus;
    if (a && (!focus || focus.key !== a.key)) focusOn(a.key);
    itemOpen = it;
    $("in-crumb").textContent = " › " + (a ? a.name + " › " : "") + (it.title.length > 30 ? it.title.slice(0, 29) + "…" : it.title);
    card.innerHTML = `<div class="in-card-head"><button class="in-up" aria-label="Back to the list">‹</button><h3>${esc(it.title)}</h3>
      <button class="in-x" aria-label="Close">×</button></div><div class="in-card-sub">Opening…</div>`;
    showCard();
    card.querySelector(".in-x").onclick = (e) => { e.stopPropagation(); unfocus(); };
    card.querySelector(".in-up").onclick = (e) => { e.stopPropagation(); if (focus) renderList(focus); };
    let d;
    try { d = await (await fetch(`/api/brainmap/item?kind=${encodeURIComponent(it.kind)}&ref=${encodeURIComponent(it.ref)}`)).json(); }
    catch (_) { d = { ok: false, error: "Couldn't reach the server." }; }
    if (itemOpen !== it) return;
    const sub = card.querySelector(".in-card-sub");
    if (!d.ok) { sub.textContent = d.error || "Couldn't open that."; return; }
    sub.textContent = [d.where, d.when].filter(Boolean).join(" · ");
    const body = document.createElement("div");
    body.className = "in-body";
    const title = (d.title || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const text = (d.body || "").replace(new RegExp("^#\\s*" + title + "\\s*\\n?", "i"), "").trim();
    body.innerHTML = esc(text || "(empty page)").replace(/^#{1,6} (.*)$/gm, "<b>$1</b>").replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    card.append(body);
    if (d.more) card.append(Object.assign(document.createElement("div"), { className: "in-more", textContent: "Longer than this: open it in Obsidian for the rest." }));
  }

  // ---------- "find my notes on creatine" ----------
  async function find(q) {
    lastQuery = q;
    let d = { hits: [] };
    try { d = await (await fetch("/api/brainmap/find?q=" + encodeURIComponent(q))).json(); } catch (_) {}
    hits = new Map((d.hits || []).map((h) => [hitKey(h), h]));
    if (!open) return;
    if (!hits.size) {
      if (focus) unfocus();
      card.innerHTML = `<div class="in-card-head"><h3>Nothing found</h3><button class="in-x" aria-label="Close">×</button></div>
        <div class="in-card-sub">Nothing in the core matches “${esc(q)}” yet. Say “note this…” and it will live here.</div>`;
      showCard(); card.querySelector(".in-x").onclick = (e) => { e.stopPropagation(); card.hidden = true; };
      return;
    }
    const by = {};
    for (const h of hits.values()) by[h.atom] = (by[h.atom] || 0) + 1;
    focusOn(Object.entries(by).sort((x, y) => y[1] - x[1])[0][0]);
  }

  // ---------- going in and out ----------
  function coreRect() {
    const c = $("v2-core"), r = c ? c.getBoundingClientRect() : null;
    if (!r || !r.width) return { x: innerWidth / 2, y: innerHeight / 2, R: 120 };
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, R: r.width * 0.38 * (window.Orb && Orb.zoom ? Orb.zoom() : 1) };
  }
  function enterCore(focusKey, query, quick) {
    if (!query) { hits = new Map(); lastQuery = ""; }
    if (open) { if (query) find(query); else if (focusKey) focusOn(focusKey); return; }
    core = $("v2-core");
    focus = null; itemOpen = null; hover = null; card.hidden = true;
    $("in-crumb").textContent = ""; $("in-back-label").textContent = "Out of the core";
    const go = () => {
      resize(); makeParticles();
      // start exactly where the core is, looking like the core, then open up
      sphere = coreRect();
      for (const p of parts) { const q = spherePoint(p); p.x = q[0]; p.y = q[1]; }
      open = true; layer.hidden = false; fade = 1; fadeTarget = 1; zoomLock = performance.now() + 1000; zoomAcc = 0;
      document.body.classList.add("inside-open");
      if (core) core.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: "forwards" });
      groups = []; morphT = 1;
      layout();
      if (!raf) { last = 0; raf = requestAnimationFrame(draw); }
      if (query) setTimeout(() => open && find(query), 500);
      else if (focusKey) setTimeout(() => open && focusOn(focusKey), quick ? 350 : 700);
    };
    fetch("/api/brainmap").then((r) => r.json()).then((d) => { atoms = d.atoms || []; go(); }).catch(() => { atoms = []; go(); });
  }
  function exit(then) {
    if (!open) { if (then) then(); return; }
    open = false; afterExit = then || null; card.hidden = true; focus = null; itemOpen = null;
    // the particles gather back into the sphere, which settles back into the core
    groups = []; for (const p of parts) { p.fx = p.x; p.fy = p.y; p.g = -1; } morphT = 0;
    sphereFrom = { ...sphere }; sphereTo = coreRect(); sphereT = 0;
    setTimeout(() => { fadeTarget = 0; }, reduce.matches ? 0 : then ? 380 : 600);
  }
  function finishExit() {
    fade = 0; layer.hidden = true; raf = 0;
    document.body.classList.remove("inside-open");
    if (core) { core.getAnimations().forEach((a) => a.cancel()); core.style.opacity = ""; }
    const t = afterExit; afterExit = null;
    if (t) t();
  }
  function travel(key, then) {
    if (reduce.matches) { then(); return; }
    const was = open;
    enterCore(key, null, true);
    setTimeout(() => { if (open) exit(then); else then(); }, was ? 1000 : 1500);
  }

  const back = () => { if (itemOpen && focus) renderList(focus); else if (focus) unfocus(); else exit(); };
  $("in-back").addEventListener("click", (e) => { e.stopPropagation(); back(); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && open) back(); });

  // his words (and yours) stay visible while you're inside
  const mirror = (from, to) => new MutationObserver(() => { $(to).textContent = $(from).textContent; })
    .observe($(from), { childList: true, characterData: true, subtree: true });
  mirror("caption-jarvis", "in-jarvis"); mirror("caption-you", "in-you");

  $("in-hint").textContent = matchMedia("(pointer: coarse)").matches ? "Pinch into a part to look inside · pinch out to go back"
    : "Scroll into a part to look inside · scroll out to go back · or click";
  window.Inside = { enter: enterCore, exit, travel, find: (q) => enterCore(null, q), isOpen: () => open, focus: (k) => focusOn(k) };
})();
