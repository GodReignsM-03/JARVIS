// J.A.R.V.I.S. · MK XV.2 · Inside the Core.
// The core opens and expands into atoms floating around you in 3D: each one a real part of his life (second brain,
// memory, skills, routines, money, training, Cross Spur, reports). Size = how much lives there, glow = how active today.
// Drag to look around, tap an atom to look inside it, Back to step out. Drawn here on the device (no AI, no cost).
(function () {
  if (!document.body.classList.contains("v2") || !window.V2) { window.Inside = null; return; }
  const $ = (id) => document.getElementById(id);
  const esc = (t) => { const d = document.createElement("div"); d.textContent = t == null ? "" : String(t); return d.innerHTML; };
  const small = matchMedia("(max-width: 820px)").matches;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");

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
    <div class="in-hint" id="in-hint">${small ? "Swipe to look around · tap an atom" : "Drag to look around · scroll to move closer · click an atom"}</div>
    <aside class="in-card glass" id="in-card" hidden></aside>`;
  document.body.append(layer);
  const canvas = $("inside-canvas"), ctx = canvas.getContext("2d");
  const card = $("in-card");

  const COLORS = {
    brain: [111, 227, 255], memory: [165, 152, 255], skills: [90, 170, 255], routines: [232, 196, 124],
    money: [78, 230, 184], training: [111, 200, 255], cross: [255, 190, 120], reports: [150, 220, 255],
  };
  const SCREEN = { money: "money", training: "training", routines: "routines", cross: "business", reports: "reports", brain: "system", memory: "system", skills: "system" };

  // ---------- scene ----------
  let kids = [], kidsE = 0, kidsFor = null, kidsTarget = 0, hits = new Map(), itemOpen = null;
  const hitKey = (it) => it.kind + "|" + it.ref;
  let atoms = [], dust = [], open = false, enter = 0, target = 0, focus = null, hover = null, raf = 0;
  const HOME = innerWidth < innerHeight ? 11 : 8;
  const MIN_D = 6.4;   // zoom stops just outside the ring of atoms: flying through them froze slower phones   // portrait screens: stand further back so everything fits
  let panX = 0, panY = 0, aimPanX = 0, aimPanY = 0;
  let yaw = 0.4, pitch = -0.12, dist = HOME, vYaw = 0, vPitch = 0, aimYaw = null, aimPitch = null, aimDist = HOME, last = 0;

  function unit(v) { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function ringBasis() {
    const n = unit([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]);
    const u = unit(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    return { u, v: cross(n, u), t: Math.random() * 6.28, sp: (0.5 + Math.random() * 0.8) * (Math.random() < 0.5 ? -1 : 1) };
  }

  function build(data) {
    const list = data.atoms || [];
    const maxC = Math.max(1, ...list.map((a) => a.count));
    const n = list.length;
    atoms = list.map((a, i) => {
      // spread evenly on a sphere around the core (Fibonacci), a little uneven so it feels organic
      const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), th = i * 2.399963 + 0.6;
      const R = 3.7 + ((i * 37) % 7) / 8;
      return { ...a, home: [Math.cos(th) * r * R, y * R * 0.85, Math.sin(th) * r * R],
        size: a.count ? 0.34 + 0.42 * Math.sqrt(a.count / maxC) : 0.26,
        col: COLORS[a.key] || [111, 227, 255], rings: [ringBasis(), ringBasis(), ringBasis()].slice(0, a.count ? 3 : 1),
        bob: Math.random() * 6.28, inner: Array.from({ length: small ? 6 : 12 }, () => ({ p: unit([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]), r: 0.3 + Math.random() * 0.5, sp: 0.4 + Math.random() })) };
    });
    // ambient specks: faint, unlabelled, just the air of the room (not data)
    dust = Array.from({ length: small ? 90 : 220 }, () => {
      const p = unit([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]);
      const d = 2 + Math.random() * 9;
      return { p: p.map((x) => x * d), s: Math.random(), tw: Math.random() * 6.28 };
    });
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  }
  addEventListener("resize", () => { if (open) resize(); });

  function proj(p, W, H) {
    // rotate the world by the camera's yaw (left/right) and pitch (up/down), then perspective
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    let x = p[0] * cy - p[2] * sy, z = p[0] * sy + p[2] * cy, y = p[1];
    const y2 = y * cp - z * sp; z = y * sp + z * cp; y = y2;
    const zz = z + dist;
    const f = Math.min(W, H) * 0.95;
    return { x: W / 2 + panX * W + (x * f) / zz, y: H * 0.5 + panY * H + (y * f) / zz, s: f / zz, z: zz };
  }

  const ease = (t) => 1 - Math.pow(1 - t, 3);

  function draw(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    enter += (target - enter) * Math.min(1, dt * (target ? 1.7 : 4));
    if (!target && enter < 0.01) { finishExit(); return; }
    const W = canvas.width, H = canvas.height, dpr = W / innerWidth;
    const e = ease(Math.min(1, enter));
    // camera: inertia from dragging, a slow drift when idle, and a glide toward a focused atom
    if (aimYaw != null) {
      let dy = aimYaw - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      yaw += dy * Math.min(1, dt * 3); pitch += (aimPitch - pitch) * Math.min(1, dt * 3);
    } else if (!dragging) {
      yaw += vYaw * dt; pitch += vPitch * dt; vYaw *= 0.94; vPitch *= 0.94;
      if (Math.abs(vYaw) < 0.02) yaw += dt * 0.045;
    }
    pitch = Math.max(-0.9, Math.min(0.9, pitch));
    dist += (aimDist - dist) * Math.min(1, dt * 2.5);
    panX += (aimPanX - panX) * Math.min(1, dt * 3); panY += (aimPanY - panY) * Math.min(1, dt * 3);

    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    // dust
    for (const d of dust) {
      const q = proj(d.p.map((x) => x * (0.3 + 0.7 * e)), W, H);
      if (q.z < 0.4) continue;
      const a = (0.06 + 0.22 * d.s) * e * (0.6 + 0.4 * Math.sin(now / 900 + d.tw)) * Math.min(1, 6 / q.z);
      ctx.fillStyle = `rgba(150,215,255,${a})`;
      ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(0.6, q.s * 0.012 * (0.5 + d.s)), 0, 6.283); ctx.fill();
    }
    // the core's heart at the centre, with a thread to every atom: everything lives off the core
    const c0 = proj([0, 0, 0], W, H);
    let g = ctx.createRadialGradient(c0.x, c0.y, 0, c0.x, c0.y, c0.s * 0.55);
    g.addColorStop(0, `rgba(255,250,230,${0.9 * e})`); g.addColorStop(0.18, `rgba(160,230,255,${0.5 * e})`); g.addColorStop(1, "rgba(40,120,255,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c0.x, c0.y, c0.s * 0.55, 0, 6.283); ctx.fill();

    const placed = atoms.map((a) => {
      const bob = Math.sin(now / 1800 + a.bob) * 0.08;
      const p = [a.home[0] * e, (a.home[1] + bob) * e, a.home[2] * e];
      return { a, p, q: proj(p, W, H) };
    }).filter((o) => o.q.z > 1.6).sort((x, y) => y.q.z - x.q.z);   // nothing drawn right on top of the camera

    ctx.lineWidth = dpr * 0.8;
    for (const o of placed) {
      const lit = (focus && focus.key === o.a.key) || (hover && hover.key === o.a.key);
      const steps = 18;
      for (let i = 0; i < steps; i++) {   // the thread, a little brighter near the atom, with a pulse travelling out
        const t0 = i / steps, t1 = (i + 1) / steps;
        const A = proj(o.p.map((x) => x * t0), W, H), B = proj(o.p.map((x) => x * t1), W, H);
        const pulse = Math.max(0, 1 - Math.abs(((now / 2200 + o.a.bob) % 1) - t0) * 8);
        ctx.strokeStyle = `rgba(${o.a.col.join(",")},${(0.05 + t0 * 0.12 + pulse * 0.35 + (lit ? 0.15 : 0)) * e})`;
        ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke();
      }
    }

    // atoms, far to near
    for (const o of placed) {
      const a = o.a, q = o.q, col = a.col.join(",");
      const lit = (focus && focus.key === a.key) || (hover && hover.key === a.key);
      const depth = Math.max(0.25, Math.min(1, 7.5 / q.z));          // far = dimmer (depth of field)
      const opening = kidsFor && kidsFor.key === a.key ? kidsE : 0;
      const rs = Math.min(Math.min(W, H) * 0.22, a.size * q.s * (0.4 + 0.6 * e) * (lit ? 1.12 : 1) * (1 - 0.35 * opening));
      const glow = 0.35 + 0.65 * (a.activity || 0);
      const dim = (a.count ? 1 : 0.45) * (focus && focus.key !== a.key ? 0.28 + 0.72 * (1 - kidsE) : 1);  // others step back
      // halo
      g = ctx.createRadialGradient(q.x, q.y, rs * 0.3, q.x, q.y, rs * (2.6 + glow));
      g.addColorStop(0, `rgba(${col},${0.32 * glow * depth * dim * e})`); g.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(q.x, q.y, rs * (2.6 + glow), 0, 6.283); ctx.fill();
      // glass sphere body with a highlight up-left: reads as a solid 3D atom
      g = ctx.createRadialGradient(q.x - rs * 0.35, q.y - rs * 0.4, rs * 0.05, q.x, q.y, rs);
      g.addColorStop(0, `rgba(255,255,255,${0.55 * depth * dim * e})`);
      g.addColorStop(0.25, `rgba(${col},${0.42 * depth * dim * e})`);
      g.addColorStop(0.85, `rgba(${col},${0.12 * depth * dim * e})`);
      g.addColorStop(1, `rgba(${col},${0.32 * depth * dim * e})`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(q.x, q.y, rs, 0, 6.283); ctx.fill();
      // particles moving inside it (more life when more active)
      for (const p of a.inner) {
        const t = now / 1000 * p.sp;
        const pp = [p.p[0] * Math.cos(t) - p.p[2] * Math.sin(t), p.p[1], p.p[0] * Math.sin(t) + p.p[2] * Math.cos(t)];
        ctx.fillStyle = `rgba(230,250,255,${(0.25 + 0.5 * glow) * depth * dim * e})`;
        ctx.beginPath(); ctx.arc(q.x + pp[0] * rs * p.r, q.y + pp[1] * rs * p.r, Math.max(0.6, rs * 0.035), 0, 6.283); ctx.fill();
      }
      // nucleus
      g = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, rs * 0.42);
      g.addColorStop(0, `rgba(255,255,250,${(0.6 + 0.4 * glow) * depth * dim * e})`); g.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(q.x, q.y, rs * 0.42, 0, 6.283); ctx.fill();
      // orbit rings with an electron on each, in 3D (brighter in front)
      for (const r of a.rings) {
        r.t += dt * r.sp * (0.6 + glow);
        const R2 = 1.55, segs = 36;
        let prev = null;
        for (let i = 0; i <= segs; i++) {
          const t = (i / segs) * 6.283, c = Math.cos(t), s = Math.sin(t);
          const v = [r.u[0] * c + r.v[0] * s, r.u[1] * c + r.v[1] * s, r.u[2] * c + r.v[2] * s];
          const cyw = Math.cos(yaw), syw = Math.sin(yaw), front = -(v[0] * syw + v[2] * cyw);
          const pt = [q.x + (v[0] * cyw - v[2] * syw) * rs * R2, q.y + v[1] * rs * R2, front];
          if (prev) {
            ctx.strokeStyle = `rgba(${col},${(0.12 + 0.4 * ((pt[2] + 1) / 2)) * depth * dim * e * (a.count ? 1 : 0.6)})`;
            ctx.lineWidth = dpr * (0.6 + (pt[2] + 1) * 0.5);
            ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(pt[0], pt[1]); ctx.stroke();
          }
          prev = pt;
        }
        const c = Math.cos(r.t), s = Math.sin(r.t), v = [r.u[0] * c + r.v[0] * s, r.u[1] * c + r.v[1] * s, r.u[2] * c + r.v[2] * s];
        const cyw = Math.cos(yaw), syw = Math.sin(yaw);
        ctx.fillStyle = `rgba(255,255,255,${0.85 * depth * dim * e})`;
        ctx.beginPath(); ctx.arc(q.x + (v[0] * cyw - v[2] * syw) * rs * R2, q.y + v[1] * rs * R2, Math.max(1, rs * 0.06), 0, 6.283); ctx.fill();
      }
      o.rs = rs;
    }

    // atoms inside the atom: its items come out of it and orbit around it
    kidsE += (kidsTarget - kidsE) * Math.min(1, dt * (kidsTarget ? 2.2 : 5));
    if (!kidsTarget && kidsE < 0.02) { kids = []; kidsFor = null; }
    const kidPlaced = [];
    if (kids.length && kidsFor) {
      const parent = placed.find((o) => o.a.key === kidsFor.key);
      if (parent) {
        const ke = ease(Math.min(1, kidsE)), spin = now / 9000, cs = Math.cos(spin), sn = Math.sin(spin);
        for (const k of kids) {
          const o = k.off, rot = [o[0] * cs - o[2] * sn, o[1], o[0] * sn + o[2] * cs];
          const p = [parent.p[0] + rot[0] * ke, parent.p[1] + rot[1] * ke + Math.sin(now / 1500 + k.ph) * 0.04, parent.p[2] + rot[2] * ke];
          kidPlaced.push({ k, q: proj(p, W, H) });
        }
        kidPlaced.sort((x, y) => y.q.z - x.q.z);
        const col = kidsFor.col.join(",");
        for (const o of kidPlaced) {
          const q = o.q, k = o.k, hit = hits.has(hitKey(k.it)), hov = hover && hover.kid === k;
          const depth = Math.max(0.35, Math.min(1, 6 / q.z));
          const rs = (hit ? 0.115 : 0.085) * q.s * ke * (hov ? 1.25 : 1);
          const c2 = hit ? "255,214,140" : col;
          // thread from the parent
          ctx.strokeStyle = `rgba(${c2},${0.18 * ke * depth})`; ctx.lineWidth = dpr * 0.7;
          ctx.beginPath(); ctx.moveTo(parent.q.x, parent.q.y); ctx.lineTo(q.x, q.y); ctx.stroke();
          let g2 = ctx.createRadialGradient(q.x, q.y, rs * 0.2, q.x, q.y, rs * 3);
          g2.addColorStop(0, `rgba(${c2},${(hit ? 0.45 : 0.25) * depth * ke})`); g2.addColorStop(1, `rgba(${c2},0)`);
          ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(q.x, q.y, rs * 3, 0, 6.283); ctx.fill();
          g2 = ctx.createRadialGradient(q.x - rs * 0.35, q.y - rs * 0.4, rs * 0.05, q.x, q.y, rs);
          g2.addColorStop(0, `rgba(255,255,255,${0.7 * depth * ke})`); g2.addColorStop(0.35, `rgba(${c2},${0.5 * depth * ke})`);
          g2.addColorStop(1, `rgba(${c2},${0.25 * depth * ke})`);
          ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(q.x, q.y, rs, 0, 6.283); ctx.fill();
          if (k.it.done) { ctx.strokeStyle = `rgba(232,196,124,${0.9 * ke})`; ctx.lineWidth = dpr * 1.4;
            ctx.beginPath(); ctx.arc(q.x, q.y, rs * 1.45, 0, 6.283); ctx.stroke(); }
          if (hit) { ctx.strokeStyle = `rgba(255,220,150,${(0.45 + 0.35 * Math.sin(now / 250)) * ke})`; ctx.lineWidth = dpr * 1.2;
            ctx.beginPath(); ctx.arc(q.x, q.y, rs * 1.5, 0, 6.283); ctx.stroke(); }
          o.rs = rs;
        }
      }
    }

    // labels on top (normal blending so the text stays crisp)
    ctx.globalCompositeOperation = "source-over";
    for (const o of kidPlaced) {
      const q = o.q, k = o.k, depth = Math.max(0.35, Math.min(1, 6 / q.z)), hit = hits.has(hitKey(k.it));
      const t = k.it.title.length > 26 ? k.it.title.slice(0, 25) + "…" : k.it.title;
      ctx.textAlign = "center";
      ctx.font = `${hit ? 600 : 500} ${Math.round(11 * dpr)}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = hit ? `rgba(255,226,170,${depth * kidsE})` : `rgba(220,235,250,${0.8 * depth * kidsE})`;
      ctx.fillText(t, q.x, q.y + o.rs + 13 * dpr);
    }
    for (const o of placed) {
      const a = o.a, q = o.q, depth = Math.max(0.3, Math.min(1, 7.5 / q.z));
      const lit = (focus && focus.key === a.key) || (hover && hover.key === a.key);
      if (focus && !lit && kidsE > 0.5) continue;   // while an atom is open, only its own names show
      if (focus && lit && kidsE > 0.5) continue;     // and the open atom's name is in the card already
      const y = q.y + o.rs * 1.75 + 14 * dpr;
      ctx.textAlign = "center";
      ctx.font = `600 ${Math.round((lit ? 14 : 13) * dpr)}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = `rgba(240,248,255,${(lit ? 1 : 0.85) * depth * e})`;
      ctx.fillText(a.name, q.x, y);
      ctx.font = `500 ${Math.round(11 * dpr)}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = `rgba(160,180,205,${0.9 * depth * e})`;
      ctx.fillText(a.count ? `${a.count} inside` : "empty for now", q.x, y + 15 * dpr);
    }
    window.__insidePlaced = placed.map((o) => ({ key: o.a.key, x: o.q.x / dpr, y: o.q.y / dpr, r: o.rs / dpr }))
      .concat(kidPlaced.map((o) => ({ kid: o.k, x: o.q.x / dpr, y: o.q.y / dpr, r: Math.max(10, (o.rs || 4) / dpr) })));
    if (open || target === 0) raf = requestAnimationFrame(draw);
  }

  // ---------- input: drag to look around, scroll to move closer, tap an atom ----------
  let dragging = false, downAt = null, moved = 0, lastPt = null;
  const touches = new Map(); let pinch0 = null;   // two fingers: pinch to move closer or further
  canvas.addEventListener("pointerdown", (ev) => { touches.set(ev.pointerId, [ev.clientX, ev.clientY]);
    if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch0 = [Math.hypot(a[0] - b[0], a[1] - b[1]), aimDist]; dragging = false; } });
  canvas.addEventListener("pointermove", (ev) => {
    if (!touches.has(ev.pointerId)) return;
    touches.set(ev.pointerId, [ev.clientX, ev.clientY]);
    if (touches.size === 2 && pinch0) { const [a, b] = [...touches.values()];
      aimDist = Math.max(MIN_D, Math.min(14, pinch0[1] * pinch0[0] / Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1])))); moved = 99; }
  });
  const lift = (ev) => { touches.delete(ev.pointerId); if (touches.size < 2) pinch0 = null; };
  canvas.addEventListener("pointerup", lift); canvas.addEventListener("pointercancel", lift);
  canvas.addEventListener("pointerdown", (ev) => {
    if (touches.size > 1) return;
    dragging = true; moved = 0; downAt = [ev.clientX, ev.clientY]; lastPt = [ev.clientX, ev.clientY, performance.now()];
    aimYaw = null; canvas.setPointerCapture(ev.pointerId);
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (pinch0) return;
    if (dragging) {
      const dx = ev.clientX - lastPt[0], dy = ev.clientY - lastPt[1], t = performance.now(), dtm = Math.max(1, t - lastPt[2]) / 1000;
      moved += Math.abs(dx) + Math.abs(dy);
      yaw -= dx * 0.006; pitch -= dy * 0.004;
      vYaw = (-dx * 0.006) / dtm * 0.5; vPitch = (-dy * 0.004) / dtm * 0.5;
      lastPt = [ev.clientX, ev.clientY, t];
    } else {
      const hit = pick(ev.clientX, ev.clientY);
      hover = hit; canvas.style.cursor = hit ? "pointer" : "grab";
    }
  });
  const up = (ev) => {
    if (!dragging) return;
    dragging = false;
    if (moved < 8) {
      const hit = pick(ev.clientX, ev.clientY);
      if (hit && hit.kid) openItem(hit.kid.it);
      else if (hit) focusOn(hit.key);
      else if (focus) unfocus();
    }
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", () => { dragging = false; });
  canvas.addEventListener("wheel", (ev) => { ev.preventDefault(); aimDist = Math.max(MIN_D, Math.min(14, aimDist + ev.deltaY * 0.004)); }, { passive: false });
  function pick(x, y) {
    const all = window.__insidePlaced || [];
    const kid = all.filter((p) => p.kid).find((p) => Math.hypot(p.x - x, p.y - y) < Math.max(16, p.r * 1.6));
    if (kid) return { kid: kid.kid };
    const ps = all.filter((p) => !p.kid).reverse();  // nearest first
    const hit = ps.find((p) => Math.hypot(p.x - x, p.y - y) < Math.max(22, p.r * 1.3));
    return hit ? atoms.find((a) => a.key === hit.key) : null;
  }

  // ---------- looking into an atom ----------
  function itemsFor(a) {
    // matches from a search come first, then everything else that lives in this atom
    const found = [...hits.values()].filter((h) => h.atom === a.key).map((h) => ({ title: h.title, kind: h.kind, ref: h.ref, group: "found" }));
    const seen = new Set(found.map(hitKey));
    return found.concat((a.items || []).filter((it) => !seen.has(hitKey(it))));
  }
  function buildKids(a) {
    const list = itemsFor(a).slice(0, small ? 10 : 18), n = list.length;
    const rr = a.size * 1.5 + 0.45;
    kids = list.map((it, i) => {
      const y = n === 1 ? 0 : 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), th = i * 2.399963;
      return { it, off: [Math.cos(th) * r * rr, y * rr * 0.75, Math.sin(th) * r * rr], ph: Math.random() * 6.28 };
    });
    kidsFor = a; kidsE = 0; kidsTarget = 1;
  }
  function focusOn(key) {
    const a = atoms.find((x) => x.key === key);
    if (!a) return;
    focus = a; itemOpen = null;
    // make room for the card: the scene slides left on a laptop, up on a phone
    if (small) { aimPanX = 0; aimPanY = -0.3; } else { aimPanX = -0.13; aimPanY = 0; }
    // turn the camera so the atom sits straight in front of you (solved exactly for this camera's yaw and pitch)
    const [x, y, z] = a.home, r = Math.hypot(x, z) || 1;
    aimYaw = Math.atan2(-x, -z);
    aimPitch = Math.max(-0.8, Math.min(0.8, Math.atan2(-y, r)));
    aimDist = Math.hypot(r, y) + (small ? 5.2 : 3.3);   // a little further back than before: its atoms need room around it
    buildKids(a);
    renderList(a);
  }
  function renderList(a) {
    itemOpen = null;
    $("in-crumb").textContent = " › " + a.name;
    $("in-back-label").textContent = "Back";
    const scr = SCREEN[a.key], list = itemsFor(a), q = lastQuery && [...hits.values()].some((h) => h.atom === a.key) ? lastQuery : "";
    card.innerHTML = `<div class="in-card-head"><span class="in-dot" style="--c:rgb(${a.col.join(",")})"></span><h3>${esc(a.name)}</h3>
        <button class="in-x" aria-label="Close">×</button></div>
      <div class="in-card-sub">${q ? `Found ${[...hits.values()].filter((h) => h.atom === a.key).length} for “${esc(q)}” · ` : ""}${esc(a.detail || "")}</div>
      ${list.length ? `<ol class="in-items">${list.slice(0, 14).map((it, i) => `<li data-i="${i}" class="${it.done ? "done" : ""} ${hits.has(hitKey(it)) ? "hit" : ""}"><span>${esc(it.title)}</span><em>${esc(it.group || it.kind)}</em></li>`).join("")}</ol>
        ${list.length > 14 ? `<div class="in-more">+ ${Math.max(a.count, list.length) - 14} more inside</div>` : ""}` : `<div class="in-empty">Nothing lives here yet. ${a.key === "cross" ? "Add Cross Spur notes or connect the store and it fills in." : ""}</div>`}
      ${scr ? `<button class="chip wide in-open" data-screen="${scr}">Open the ${esc(scr === "business" ? "Cross Spur" : scr === "system" ? "System" : a.name)} screen</button>` : ""}`;
    showCard();
    card.querySelectorAll(".in-items li").forEach((li) => li.onclick = (e) => { e.stopPropagation(); openItem(list[+li.dataset.i]); });
    card.querySelector(".in-x").onclick = (e) => { e.stopPropagation(); unfocus(); };
    const ob = card.querySelector(".in-open");
    if (ob) ob.onclick = (e) => { e.stopPropagation(); exit(() => window.V2.go(ob.dataset.screen)); };
  }
  function showCard() { card.hidden = false; card.classList.remove("in-card-show"); void card.offsetWidth; card.classList.add("in-card-show"); }
  async function openItem(it) {
    if (!it) return;
    const a = atoms.find((x) => x.key === (it.atom || (focus && focus.key))) || focus;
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
    const text = (d.body || "").replace(new RegExp("^#\\s*" + (d.title || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*\\n?", "i"), "").trim();
    body.innerHTML = esc(text || "(empty page)").replace(/^#{1,6} (.*)$/gm, "<b>$1</b>").replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    card.append(body);
    if (d.more) card.append(Object.assign(document.createElement("div"), { className: "in-more", textContent: "Longer than this: open it in Obsidian for the rest." }));
  }
  function unfocus() {
    focus = null; itemOpen = null; aimYaw = null; aimDist = HOME; aimPanX = 0; aimPanY = 0; card.hidden = true; kidsTarget = 0;
    $("in-crumb").textContent = ""; $("in-back-label").textContent = "Out of the core";
  }

  // ---------- "find my notes on creatine" ----------
  let lastQuery = "";
  async function find(q) {
    lastQuery = q;
    let d = { hits: [] };
    try { d = await (await fetch("/api/brainmap/find?q=" + encodeURIComponent(q))).json(); } catch (_) {}
    hits = new Map((d.hits || []).map((h) => [hitKey(h), h]));
    if (!open) return;
    if (!hits.size) {
      unfocus();
      card.innerHTML = `<div class="in-card-head"><h3>Nothing found</h3><button class="in-x" aria-label="Close">×</button></div>
        <div class="in-card-sub">Nothing in the core matches “${esc(q)}” yet. Say “note this…” and it will live here.</div>`;
      showCard(); card.querySelector(".in-x").onclick = (e) => { e.stopPropagation(); card.hidden = true; };
      return;
    }
    const by = {};
    for (const h of hits.values()) by[h.atom] = (by[h.atom] || 0) + 1;
    const best = Object.entries(by).sort((x, y) => y[1] - x[1])[0][0];
    focusOn(best);
  }

  // ---------- going in and out ----------
  let core = null, afterExit = null;
  function enterCore(focusKey, query, quickFocus) {
    if (!query) { hits = new Map(); lastQuery = ""; }
    core = $("v2-core");
    resize();
    const go = () => {
      open = true; target = 1; layer.hidden = false;
      document.body.classList.add("inside-open");
      layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reduce.matches ? 150 : 600, easing: "ease-out" });
      if (core && !reduce.matches) {
        // the core flares, its light flies outward, and it fades as the atoms come out of it
        let t0 = performance.now();
        const ramp = (t) => { const k = Math.min(1, (t - t0) / 700); window.Orb && Orb.setBurst(k); if (k < 1 && open) requestAnimationFrame(ramp); };
        requestAnimationFrame(ramp);
        core.animate([{ opacity: 1, transformOrigin: "50% 50%", transform: "scale(1)", filter: "brightness(1)" },
                      { opacity: 0, transformOrigin: "50% 50%", transform: "scale(1.6)", filter: "brightness(2.2)" }],
          { duration: 700, easing: "cubic-bezier(.5,0,.75,.4)", fill: "forwards" });
      } else if (core) core.style.visibility = "hidden";
      if (!raf) { last = 0; raf = requestAnimationFrame(draw); }
      if (query) setTimeout(() => open && find(query), reduce.matches ? 50 : 800);
      else if (focusKey) setTimeout(() => open && focusOn(focusKey), reduce.matches ? 50 : quickFocus ? 380 : 900);
    };
    if (open) { if (query) find(query); else if (focusKey) focusOn(focusKey); return; }
    enter = 0; yaw = 0.4; pitch = -0.12; dist = HOME; aimDist = HOME; aimYaw = null; focus = null; hover = null;
    panX = panY = aimPanX = aimPanY = 0;
    card.hidden = true; kids = []; kidsFor = null; kidsE = 0; kidsTarget = 0; itemOpen = null; $("in-crumb").textContent = ""; $("in-back-label").textContent = "Out of the core";
    fetch("/api/brainmap").then((r) => r.json()).then((d) => { build(d); go(); }).catch(() => { build({ atoms: [] }); go(); });
  }
  function exit(then) {
    if (!open) { if (then) then(); return; }
    open = false; target = 0; afterExit = then || null; card.hidden = true;
    layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: then ? 320 : 450, easing: "ease-in", fill: "forwards" });
    if (!raf) raf = requestAnimationFrame(draw);
  }
  function finishExit() {
    enter = 0; layer.hidden = true; layer.getAnimations().forEach((a) => a.cancel());
    document.body.classList.remove("inside-open");
    window.Orb && Orb.setBurst(0);
    if (core) {
      core.style.visibility = "";
      core.getAnimations().forEach((a) => a.cancel());
      // the core gathers itself back together
      if (!reduce.matches) core.animate([{ opacity: 0, transformOrigin: "50% 50%", transform: "scale(1.3)" }, { opacity: 1, transformOrigin: "50% 50%", transform: "scale(1)" }],
        { duration: 550, easing: "cubic-bezier(.2,.8,.2,1)" });
    }
    const t = afterExit; afterExit = null;
    if (t) t();
  }

  const back = () => { if (itemOpen && focus) renderList(focus); else if (focus) unfocus(); else exit(); };
  $("in-back").addEventListener("click", (e) => { e.stopPropagation(); back(); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && open) back(); });

  // his words (and yours) stay visible while you're inside
  const mirror = (from, to) => new MutationObserver(() => { $(to).textContent = $(from).textContent; })
    .observe($(from), { childList: true, characterData: true, subtree: true });
  mirror("caption-jarvis", "in-jarvis"); mirror("caption-you", "in-you");

  function travel(key, then) {
    if (reduce.matches) { then(); return; }
    const was = open;
    enterCore(key, null, true);
    setTimeout(() => { if (open) exit(then); else then(); }, was ? 1100 : 1600);
  }
  window.Inside = { enter: enterCore, exit, travel, find: (q) => enterCore(null, q), isOpen: () => open, focus: (k) => focusOn(k) };
})();
