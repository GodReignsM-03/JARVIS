// J.A.R.V.I.S. · MK XV.5 · Inside the Core: free flight (galaxy brain, in his hologram design).
// You're inside the core's sphere. Its particles form 3D clouds - the parts of his life - and each cloud is made of
// smaller clouds: every note, memory, routine step, bill, report. Fly freely: drag to orbit, scroll/pinch to move
// closer toward whatever you point at; names fade in as you get close. Tap to glide to something and open it.
// Zoom far enough out and you leave the core. Calm: only your movement moves it. Only real data. No AI, no cost.
(function () {
  if (!document.body.classList.contains("v2") || !window.V2) { window.Inside = null; return; }
  const $ = (id) => document.getElementById(id);
  const esc = (t) => { const d = document.createElement("div"); d.textContent = t == null ? "" : String(t); return d.innerHTML; };
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const coarse = matchMedia("(pointer: coarse)").matches;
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
  $("in-hint").textContent = coarse ? "Drag to look around · pinch to fly closer · tap to open" : "Drag to look around · scroll to fly closer · click to open";

  const GOLD = [240, 210, 150], CYAN = [150, 232, 255], WHITE = [240, 252, 255];
  const SCREEN = { money: "money", training: "training", routines: "routines", cross: "business", socials: "socials", reports: "reports", brain: "system", memory: "system", skills: "system" };
  const SPHERE = 10;                         // the core's radius, in world units
  const MIN_D = 0.9, MAX_D = 30, HOME_D = innerWidth < innerHeight ? 16.5 : 19;   // phones (portrait) stand a bit further back

  // ---------- state ----------
  let atoms = [], partsL = [], items = [], pts = [], open = false;
  let focus = null, itemOpen = null, hover = null, hits = new Map(), lastQuery = "";
  const cam = { tx: 0, ty: 0, tz: 0, yaw: 0.5, pitch: -0.18, dist: HOME_D };
  let aim = null;                            // a glide in progress: {tx,ty,tz,dist}
  let vYaw = 0, vPitch = 0, dragging = false, morph = 1, fade = 0, fadeTarget = 0, raf = 0, last = 0, afterExit = null, core = null;
  let entering = 0;                          // 0..1 while the core opens up
  const hitKey = (it) => it.kind + "|" + it.ref;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const rnd = (() => { let s = 12345; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283 * v); };
  const unitRand = () => { const u = rnd() * 2 - 1, t = rnd() * 6.283, s = Math.sqrt(1 - u * u); return [Math.cos(t) * s, u, Math.sin(t) * s]; };

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  }
  addEventListener("resize", () => { if (open) resize(); });

  // ---------- building the world from his data ----------
  function itemsFor(a) {
    const found = [...hits.values()].filter((h) => h.atom === a.key).map((h) => ({ title: h.title, kind: h.kind, ref: h.ref, group: "found" }));
    const seen = new Set(found.map(hitKey));
    return found.concat((a.items || []).filter((it) => !seen.has(hitKey(it))));
  }
  function subFor(a) {
    if (!a.count) return "empty for now";
    const unit = { brain: "notes", memory: "facts", skills: "playbooks", training: "entries", cross: "items", socials: "items", reports: "reports" }[a.key];
    if (unit) return `${a.count} ${unit}`;
    if (a.key === "routines") { const m = /(\d+) of (\d+) done today/.exec(a.detail || ""); return m ? `${m[1]} of ${m[2]} today` : `${a.count} steps`; }
    if (a.key === "money") return (a.detail || "").split(" · ")[0];
    return String(a.count);
  }
  function build() {
    pts = []; partsL = []; items = [];
    const ph = small(), maxC = Math.max(1, ...atoms.map((a) => a.count)), n = atoms.length || 1;
    const perItem = ph ? 9 : 14, maxItems = ph ? 16 : 30;
    atoms.forEach((a, i) => {
      // parts spread through the sphere (even directions, varied depth)
      const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), th = i * 2.399963 + 0.7, d = 4.6 + (i % 3) * 0.9;
      const c = [Math.cos(th) * r * d, y * d * 0.75, Math.sin(th) * r * d];
      const R = a.count ? 0.9 + 1.5 * Math.sqrt(a.count / maxC) : 0.5;
      const gold = a.key === "routines";
      const part = { a, key: a.key, c, R, col: gold ? GOLD : CYAN, dim: !a.count, label: a.name, sub: subFor(a) };
      partsL.push(part);
      // its items: small clouds spread through the part's cloud
      const list = itemsFor(a).slice(0, maxItems), m = list.length;
      list.forEach((it, j) => {
        const yy = m === 1 ? 0 : 1 - (2 * (j + 0.5)) / m, rr = Math.sqrt(1 - yy * yy), t2 = j * 2.399963;
        const ic = [c[0] + Math.cos(t2) * rr * R * 0.72, c[1] + yy * R * 0.72, c[2] + Math.sin(t2) * rr * R * 0.72];
        const hit = hits.has(hitKey(it));
        const item = { it, part, c: ic, r: 0.1 + 0.06 * rnd(), col: it.done ? GOLD : hit ? WHITE : gold ? GOLD : CYAN, hit,
                       label: it.title.length > 28 ? it.title.slice(0, 27) + "…" : it.title, sub: it.done ? "done" : hit ? "found" : (it.group || it.kind) };
        items.push(item);
        for (let k = 0; k < perItem; k++) {
          const g = [gauss() * item.r, gauss() * item.r, gauss() * item.r];
          pts.push({ p: [ic[0] + g[0], ic[1] + g[1], ic[2] + g[2]], col: item.col, a: 0.9, sz: 1.1 + rnd() * 0.8, item });
        }
      });
      // haze: the part's own loose particles, so from far away it reads as one cloud
      const haze = a.count ? (ph ? 50 : 110) : (ph ? 18 : 30);
      for (let k = 0; k < haze; k++) {
        const g = [gauss() * R * 0.45, gauss() * R * 0.45, gauss() * R * 0.45];
        pts.push({ p: [c[0] + g[0], c[1] + g[1], c[2] + g[2]], col: rnd() < 0.08 ? GOLD : part.col, a: part.dim ? 0.35 : 0.6, sz: 0.9 + rnd() * 0.7, part });
      }
    });
    // the core's own body: dust through the sphere, and a faint shell at its edge (you are inside it)
    for (let k = 0; k < (ph ? 450 : 900); k++) {
      const u = unitRand(), d = Math.pow(rnd(), 0.5) * SPHERE;
      pts.push({ p: [u[0] * d, u[1] * d, u[2] * d], col: rnd() < 0.06 ? GOLD : CYAN, a: 0.22, sz: 0.8 + rnd() * 0.6 });
    }
    for (let k = 0; k < (ph ? 350 : 700); k++) {
      const u = unitRand();
      pts.push({ p: [u[0] * SPHERE, u[1] * SPHERE, u[2] * SPHERE], col: CYAN, a: 0.18, sz: 0.8, shell: true });
    }
    // where each particle starts: the core as you saw it (a small, even sphere), so it opens out of the core
    for (const q of pts) { const u = unitRand(), d = (q.shell ? 1 : Math.pow(rnd(), 0.4)) * SPHERE * 0.32; q.s = [u[0] * d, u[1] * d, u[2] * d]; q.dl = rnd() * 0.35; }
  }

  // ---------- camera ----------
  let W = 0, H = 0, F = 0, cy_ = 0, sy_ = 0, cp_ = 0, sp_ = 0, offX = 0, offY = 0;
  function setupCam() {
    W = innerWidth; H = innerHeight; F = Math.min(W, H) * 0.95;
    cy_ = Math.cos(cam.yaw); sy_ = Math.sin(cam.yaw); cp_ = Math.cos(cam.pitch); sp_ = Math.sin(cam.pitch);
  }
  function proj(p) {
    const x0 = p[0] - cam.tx, y0 = p[1] - cam.ty, z0 = p[2] - cam.tz;
    const x = x0 * cy_ - z0 * sy_; let z = x0 * sy_ + z0 * cy_;
    const y = y0 * cp_ - z * sp_; z = y0 * sp_ + z * cp_;
    const zz = z + cam.dist;
    return { x: W / 2 + offX + (x * F) / zz, y: H / 2 + offY + (y * F) / zz, z: zz, s: F / zz };
  }
  function glide(to) { aim = { ...to }; vYaw = vPitch = 0; }
  const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  // ---------- drawing ----------
  let placedParts = [], placedItems = [];
  function draw(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    fade += (fadeTarget - fade) * Math.min(1, dt * (fadeTarget ? 4 : 6));
    if (!fadeTarget && fade < 0.02) { finishExit(); return; }
    entering = Math.min(1, entering + dt / (reduce.matches ? 0.01 : 1.1));
    morph = open ? ease(entering) : Math.max(0, morph - dt / 0.7);
    // camera: a glide if one is running, otherwise your inertia
    if (aim) {
      const k = Math.min(1, dt * 3.2);
      cam.tx += (aim.tx - cam.tx) * k; cam.ty += (aim.ty - cam.ty) * k; cam.tz += (aim.tz - cam.tz) * k;
      cam.dist += (aim.dist - cam.dist) * k;
      if (!reduce.matches) cam.yaw += 0.07 * dt;                       // still turning while it glides
      if (Math.abs(aim.dist - cam.dist) < 0.01 && dist3([cam.tx, cam.ty, cam.tz], [aim.tx, aim.ty, aim.tz]) < 0.01) aim = null;
    } else if (!dragging) {
      // his mind keeps turning on its own (slowly); your drag takes over and it glides back into its own turn
      const own = reduce.matches ? 0 : 0.07;
      cam.yaw += (vYaw + own) * dt; cam.pitch += vPitch * dt;
      vYaw *= Math.pow(0.05, dt); vPitch *= Math.pow(0.05, dt);
    }
    cam.pitch = Math.max(-1.35, Math.min(1.35, cam.pitch));
    cam.dist = Math.max(MIN_D, Math.min(MAX_D + 6, cam.dist));
    setupCam();
    // with a panel open, what you opened moves out from under it (left on a laptop, up on a phone)
    const panel = !card.hidden;
    offX += ((panel && !small() ? -W * 0.14 : 0) - offX) * Math.min(1, dt * 4);
    offY += ((panel && small() ? -H * 0.24 : 0) - offY) * Math.min(1, dt * 4);
    const dpr = canvas.width / innerWidth;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = fade;
    ctx.globalCompositeOperation = "lighter";
    const m = morph;
    for (const q of pts) {
      const k = Math.max(0, Math.min(1, (m - q.dl * 0.5) / (1 - q.dl * 0.5)));
      const p = k >= 1 ? q.p : [q.s[0] + (q.p[0] - q.s[0]) * k, q.s[1] + (q.p[1] - q.s[1]) * k, q.s[2] + (q.p[2] - q.s[2]) * k];
      const s = proj(p);
      if (s.z < 0.35 || s.x < -10 || s.y < -10 || s.x > W + 10 || s.y > H + 10) continue;   // nothing drawn on top of the camera
      const near = Math.min(1, (s.z - 0.35) / 0.8);                  // fades as you pass right by it
      const fog = Math.max(0.3, Math.min(1, 24 / s.z));              // far away is dimmer
      const lit = (hover && (q.item === hover || q.part === hover)) ? 1.3 : 1;
      const a = Math.min(1, q.a * fog * near * lit);
      if (a < 0.02) continue;
      ctx.fillStyle = `rgba(${q.col[0]},${q.col[1]},${q.col[2]},${a})`;
      const z = Math.max(0.9, Math.min(3.2, q.sz * s.s * 0.03));       // capped: a point never becomes a giant blob
      ctx.fillRect(s.x - z / 2, s.y - z / 2, z, z);
    }
    // a soft glow at each part's heart
    for (const pt of partsL) {
      const s = proj(pt.c);
      if (s.z < 0.6) continue;
      const r = Math.min(Math.min(W, H) * 0.14, pt.R * s.s * 0.4);
      const closeFade = Math.max(0, Math.min(1, (s.z - 3) / 6));        // up close the glow gives way to the points
      const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r);
      g.addColorStop(0, `rgba(${pt.col.join(",")},${(pt.dim ? 0.12 : 0.32) * m * closeFade})`); g.addColorStop(1, `rgba(${pt.col.join(",")},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, 6.283); ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";

    // names: parts when you can see them as wholes, items as you get close to their part
    const la = Math.max(0, (morph - 0.6) / 0.4) * fade, ph = small();
    placedParts = []; placedItems = []; boxes = [];
    for (const pt of partsL) {
      const s = proj(pt.c), dc = dist3([cam.tx, cam.ty, cam.tz], pt.c) + Math.max(0, cam.dist - 2);
      if (s.z < 1 || s.x < 0 || s.x > W || s.y < 0 || s.y > H) continue;
      const near = Math.max(0, Math.min(1, (dc - pt.R * 1.2) / (pt.R * 1.5)));   // inside the part: its name gives way to its items
      const a = la * near;
      const rs = pt.R * s.s * 0.45;
      placedParts.push({ pt, x: s.x, y: s.y, r: Math.max(20, rs) });
      if (a < 0.03) continue;
      label(s.x, s.y, rs, s.x < W / 2 ? -1 : 1, pt.label, pt.sub, pt.dim ? 0.6 : 1, pt.col === GOLD ? GOLD : null, a, hover === pt, ph, 13);
    }
    let shown = 0;
    const cand = [];
    for (const it of items) {
      const dc = dist3([cam.tx, cam.ty, cam.tz], it.part.c) + Math.max(0, cam.dist - 2);
      const reveal = Math.max(0, Math.min(1, (it.part.R * 3.2 + 2.5 - dc) / 2.5));   // names fade in as you approach the part
      if (reveal <= 0.02 && !it.hit) continue;
      const s = proj(it.c);
      if (s.z < 0.5 || s.x < 0 || s.x > W || s.y < 0 || s.y > H) continue;
      cand.push({ it, s, a: la * Math.max(reveal, it.hit ? 0.9 : 0) });
    }
    cand.sort((x, y) => x.s.z - y.s.z);
    for (const c of cand) {
      if (shown++ > (ph ? 10 : 22)) break;                             // never a wall of text
      const r = Math.max(3, c.it.r * c.s.s * 1.3);
      placedItems.push({ it: c.it, x: c.s.x, y: c.s.y, r: Math.max(16, r) });
      label(c.s.x, c.s.y, r, c.s.x < W / 2 ? -1 : 1, c.it.label, c.it.sub, 1, c.it.col === GOLD ? GOLD : c.it.hit ? WHITE : null, c.a, hover === c.it, ph, 11.5);
    }
    window.__insidePlaced = placedParts.map((o) => ({ key: o.pt.key, x: o.x, y: o.y, r: o.r }))
      .concat(placedItems.map((o) => ({ kid: { it: o.it.it }, x: o.x, y: o.y, r: o.r })));
    updateCrumb();
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(draw);
  }
  let boxes = [];
  function label(x, y, r, side, name, sub, alpha, warm, a, lit, ph, size) {
    {
      const x3_ = x + side * (r + (ph ? 22 : 48)), y2_ = y - r * 0.5 - 4;
      ctx.font = `500 ${size}px Inter, system-ui, sans-serif`;
      const w = Math.max(ctx.measureText(name).width, 50) + 10, bx = side > 0 ? x3_ : x3_ - w, box = [bx, y2_ - 14, w, 30];
      if (!lit && boxes.some((b) => box[0] < b[0] + b[2] && box[0] + box[2] > b[0] && box[1] < b[1] + b[3] && box[1] + box[3] > b[1])) return false;
      boxes.push(box);
    }
    const x1 = x + side * r * 0.8, x2 = x + side * (r + (ph ? 12 : 22)), y2 = y - r * 0.5 - 4, x3 = x2 + side * (ph ? 10 : 26);
    ctx.strokeStyle = `rgba(120,225,255,${(lit ? 0.6 : 0.3) * a})`; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y2); ctx.lineTo(x3, y2); ctx.stroke();
    ctx.textAlign = side > 0 ? "left" : "right";
    const tx = x3 + side * 5;
    ctx.font = `${lit ? 600 : 500} ${ph ? size - 1 : size}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = `rgba(232,246,251,${alpha * a})`;
    ctx.fillText(name, tx, y2 - 2);
    ctx.font = `500 ${ph ? 9.5 : 10.5}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = warm ? `rgba(${warm.join(",")},${0.9 * a})` : `rgba(140,225,250,${0.7 * a})`;
    ctx.fillText(sub, tx, y2 + 12);
  }
  // where you are, in words (follows you as you fly)
  let crumbNow = "";
  function updateCrumb() {
    if (focus || itemOpen) return;
    const t = [cam.tx, cam.ty, cam.tz];
    const pt = partsL.find((p) => dist3(t, p.c) < p.R * 1.4 && cam.dist < p.R * 4 + 3);
    const txt = pt ? " › " + pt.label : "";
    if (txt !== crumbNow) { crumbNow = txt; $("in-crumb").textContent = txt; }
  }

  // ---------- your hands ----------
  function pick(x, y) {
    for (const o of placedItems) if (Math.hypot(o.x - x, o.y - y) < o.r) return o.it;
    let best = null, bd = 1e9;
    for (const o of placedParts) { const d = Math.hypot(o.x - x, o.y - y); if (d < o.r && d < bd) { bd = d; best = o.pt; } }
    return best;
  }
  function pointAt(x, y) {   // the world point under the pointer: the nearest part or item there, else nothing
    const g = pick(x, y);
    if (g) return g.c;
    let best = null, bd = 160;
    for (const o of placedParts) { const d = Math.hypot(o.x - x, o.y - y); if (d < bd) { bd = d; best = o.pt.c; } }
    return best;
  }
  // zoom: move closer along your line of sight, drifting toward whatever you point at (like a map); far out = leave
  let outPush = 0;
  function zoomBy(factor, x, y) {
    aim = null;
    const before = cam.dist;
    cam.dist = Math.max(MIN_D, Math.min(MAX_D + 4, cam.dist * factor));
    if (factor < 1) {
      const p = pointAt(x, y);
      if (p) { const k = Math.min(0.35, (1 - factor) * 1.4); cam.tx += (p[0] - cam.tx) * k; cam.ty += (p[1] - cam.ty) * k; cam.tz += (p[2] - cam.tz) * k; }
      outPush = 0;
    } else {
      const k = Math.min(0.25, (factor - 1) * 0.8);                  // zooming out drifts back to the middle
      cam.tx -= cam.tx * k; cam.ty -= cam.ty * k; cam.tz -= cam.tz * k;
      if (before >= MAX_D) { outPush += factor - 1; if (outPush > 0.5) { outPush = 0; exit(); } }
    }
    hover = null;
  }
  const tp = new Map();
  let pinch0 = null, lastPt = null, moved = 0;
  canvas.addEventListener("pointerdown", (e) => {
    tp.set(e.pointerId, [e.clientX, e.clientY]);
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    if (tp.size === 1) { lastPt = [e.clientX, e.clientY, performance.now()]; moved = 0; dragging = true; aim = null; vYaw = vPitch = 0; }
    if (tp.size === 2) { const [a, b] = [...tp.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); dragging = false; }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!tp.has(e.pointerId)) { const g = pick(e.clientX, e.clientY); hover = g; canvas.style.cursor = g ? "pointer" : "grab"; return; }
    tp.set(e.pointerId, [e.clientX, e.clientY]);
    if (tp.size >= 2 && pinch0) {
      const [a, b] = [...tp.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      zoomBy(pinch0 / Math.max(10, d), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch0 = d; moved = 99; return;
    }
    const t = performance.now(), dx = e.clientX - lastPt[0], dy = e.clientY - lastPt[1], dts = Math.max(1, t - lastPt[2]) / 1000;
    moved += Math.abs(dx) + Math.abs(dy);
    cam.yaw -= dx * 0.0055; cam.pitch -= dy * 0.0045;
    vYaw = (-dx * 0.0055) / dts * 0.6; vPitch = (-dy * 0.0045) / dts * 0.6;
    lastPt = [e.clientX, e.clientY, t];
  });
  const up = (e) => {
    if (!tp.has(e.pointerId)) return;
    tp.delete(e.pointerId);
    if (tp.size < 2) pinch0 = null;
    if (tp.size) return;
    dragging = false;
    if (moved < 8 && e.type === "pointerup") {
      vYaw = vPitch = 0;
      const g = pick(e.clientX, e.clientY);
      if (g && g.it) openItem(g.it); else if (g && g.key) focusOn(g.key);
    }
  };
  canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); if (open) zoomBy(Math.exp(e.deltaY * 0.0011), e.clientX, e.clientY); }, { passive: false });

  // ---------- gliding to something and opening it ----------
  function focusOn(key) {
    const pt = partsL.find((p) => p.key === key);
    if (!pt) return;
    focus = pt.a; itemOpen = null; hover = null;
    glide({ tx: pt.c[0], ty: pt.c[1], tz: pt.c[2], dist: pt.R * 3 + (small() ? 3.5 : 2.2) });
    renderList(pt.a);
  }
  function unfocus() {
    focus = null; itemOpen = null; hover = null; card.hidden = true; crumbNow = "";
    $("in-crumb").textContent = ""; $("in-back-label").textContent = "Out of the core";
    glide({ tx: 0, ty: 0, tz: 0, dist: HOME_D });
  }
  function showCard() { card.hidden = false; card.classList.remove("in-card-show"); void card.offsetWidth; card.classList.add("in-card-show"); }
  function renderList(a) {
    itemOpen = null;
    $("in-crumb").textContent = " › " + a.name; crumbNow = " › " + a.name;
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
    const node0 = items.find((x) => x.it === it);
    const a = atoms.find((x) => x.key === it.atom) || (node0 && node0.part.a) || focus;
    if (a && (!focus || focus.key !== a.key)) focusOn(a.key);
    const node = node0 || items.find((x) => x.it.kind === it.kind && x.it.ref === it.ref && a && x.part.key === a.key);
    if (node) glide({ tx: node.c[0], ty: node.c[1], tz: node.c[2], dist: small() ? 3.2 : 2.2 });
    itemOpen = it;
    $("in-crumb").textContent = " › " + (a ? a.name + " › " : "") + (it.title.length > 30 ? it.title.slice(0, 29) + "…" : it.title);
    card.innerHTML = `<div class="in-card-head"><button class="in-up" aria-label="Back to the list">‹</button><h3>${esc(it.title)}</h3>
      <button class="in-x" aria-label="Close">×</button></div><div class="in-card-sub">Opening…</div>`;
    showCard();
    card.querySelector(".in-x").onclick = (e) => { e.stopPropagation(); unfocus(); };
    card.querySelector(".in-up").onclick = (e) => { e.stopPropagation(); if (focus) focusOn(focus.key); };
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
    build(); morph = 1; entering = 1;                                   // matches light up (white) wherever they live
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
  function enterCore(focusKey, query, quick) {
    if (!query) { hits = new Map(); lastQuery = ""; }
    if (open) { if (query) find(query); else if (focusKey) focusOn(focusKey); return; }
    core = $("v2-core");
    focus = null; itemOpen = null; hover = null; card.hidden = true; aim = null; crumbNow = "";
    $("in-crumb").textContent = ""; $("in-back-label").textContent = "Out of the core";
    const go = () => {
      resize(); build();
      Object.assign(cam, { tx: 0, ty: 0, tz: 0, yaw: 0.5, pitch: -0.18, dist: HOME_D + 4 });
      glide({ tx: 0, ty: 0, tz: 0, dist: HOME_D });
      open = true; layer.hidden = false; fade = 1; fadeTarget = 1; entering = 0; morph = 0; vYaw = 0; vPitch = 0;
      document.body.classList.add("inside-open");
      if (core) core.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" });
      if (!raf) { last = 0; raf = requestAnimationFrame(draw); }
      if (query) setTimeout(() => open && find(query), 600);
      else if (focusKey) setTimeout(() => open && focusOn(focusKey), quick ? 350 : 800);
    };
    fetch("/api/brainmap").then((r) => r.json()).then((d) => { atoms = d.atoms || []; go(); }).catch(() => { atoms = []; go(); });
  }
  function exit(then) {
    if (!open) { if (then) then(); return; }
    open = false; afterExit = then || null; card.hidden = true; focus = null; itemOpen = null;
    glide({ tx: 0, ty: 0, tz: 0, dist: HOME_D + 6 });                    // pull back while the clouds gather into the core
    setTimeout(() => { fadeTarget = 0; }, reduce.matches ? 0 : then ? 380 : 650);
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
    setTimeout(() => { if (open) exit(then); else then(); }, was ? 1000 : 1600);
  }

  const back = () => { if (itemOpen && focus) focusOn(focus.key); else if (focus) unfocus(); else exit(); };
  $("in-back").addEventListener("click", (e) => { e.stopPropagation(); back(); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && open) back(); });

  // his words (and yours) stay visible while you're inside
  const mirror = (from, to) => new MutationObserver(() => { $(to).textContent = $(from).textContent; })
    .observe($(from), { childList: true, characterData: true, subtree: true });
  mirror("caption-jarvis", "in-jarvis"); mirror("caption-you", "in-you");

  window.Inside = { enter: enterCore, exit, travel, find: (q) => enterCore(null, q), isOpen: () => open, focus: (k) => focusOn(k) };
})();
