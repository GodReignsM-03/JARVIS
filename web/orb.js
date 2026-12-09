// The core (MK XV.3): a sphere of light particles with a bright centre and a few gold ones, inside a thin lit shell.
// Calm by design: at rest it barely turns; it brightens when listening, gathers and turns a little faster while
// thinking, and breathes with his voice while he speaks. No spinning rings or flying sparks.
// States: idle, listening, thinking, speaking, error. Plain canvas, no libraries. Same API as before.
(function () {
  const canvas = document.getElementById("orb");
  const ctx = canvas.getContext("2d");
  const small = matchMedia("(max-width: 820px)").matches;
  const N = small ? 2600 : 5200;

  // Particles: most near the surface (that reads as a sphere), some through the volume (that reads as depth).
  const pts = [];
  for (let i = 0; i < N; i++) {
    const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    const surface = Math.random() < 0.7;
    const r = surface ? 0.82 + Math.random() * 0.18 : Math.pow(Math.random(), 0.55) * 0.82;
    pts.push({ p: [Math.cos(th) * s * r, u * r, Math.sin(th) * s * r], r, lon: th, gold: Math.random() < 0.07, brk: Math.random(), ph: Math.random() * 6.283,
               sz: 1.0 + Math.random() * 1.1, tw: Math.random() * 6.283 });
  }

  const STATES = {   // glow = brightness, spin = turning speed, gather = pull toward the centre (thinking)
    idle:      { glow: 0.85, spin: 0.05, gather: 0.0,  hue: 0, shell: 0.26 },
    listening: { glow: 1.0,  spin: 0.08, gather: 0.0,  hue: 1, shell: 0.34 },
    thinking:  { glow: 0.92, spin: 0.32, gather: 0.12, hue: 0, shell: 0.24 },
    speaking:  { glow: 1.0,  spin: 0.10, gather: 0.0,  hue: 0, shell: 0.28 },
    error:     { glow: 0.6,  spin: 0.03, gather: 0.0,  hue: -1, shell: 0.2 },
  };
  let levelS = 0;
  let state = "idle", cur = { ...STATES.idle }, level = 0, mic = 0, last = performance.now(), rot = 0, burst = 0;
  let spectrum = null; const bins = new Float32Array(32);
  let tiltX = 0, tiltY = 0, aimX = 0, aimY = 0;
  // your hands on it: drag turns it (with a little glide after you let go), pinch/scroll brings it closer
  let dragYaw = 0, dragPitch = 0, vYaw = 0, vPitch = 0, held = false, zoom = 1, zoomShown = 1;

  function resize() {
    // layout size, not on-screen size: an animation scaling the core must not shrink the drawing surface
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = canvas.clientWidth * dpr; canvas.height = canvas.clientHeight * dpr;
  }
  addEventListener("resize", resize); resize();
  if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
  // a slight lean toward the pointer / the way the phone is held: depth, nothing more
  addEventListener("pointermove", (e) => { aimX = (e.clientX / innerWidth - 0.5) * 0.3; aimY = (e.clientY / innerHeight - 0.5) * 0.2; });
  addEventListener("deviceorientation", (e) => {
    if (e.gamma == null) return;
    aimX = Math.max(-0.25, Math.min(0.25, e.gamma / 120)); aimY = Math.max(-0.2, Math.min(0.2, (e.beta - 45) / 160));
  });

  // where the bulges are right now: a slow, smooth field over the sphere (not random per particle), so it reads as
  // one shape stretching and breaking out, then settling back
  function shape(lon, lat, t) {
    const a = Math.sin(3 * lon + t / 420) * 0.55 + Math.sin(2 * lon - t / 610 + 2.2 * lat) * 0.45;
    const b = 0.6 + 0.4 * Math.cos(3.5 * lat + t / 530);
    return Math.max(0, Math.min(1, 0.5 + 0.5 * a * b));
  }
  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    const tg = STATES[state];
    for (const k in tg) cur[k] += (tg[k] - cur[k]) * Math.min(1, dt * 2.5);
    tiltX += (aimX - tiltX) * Math.min(1, dt * 1.5); tiltY += (aimY - tiltY) * Math.min(1, dt * 1.5);
    rot += dt * cur.spin;
    if (!held) { dragYaw += vYaw * dt; dragPitch += vPitch * dt; vYaw *= Math.pow(0.04, dt); vPitch *= Math.pow(0.04, dt);
                 dragPitch *= Math.pow(0.5, dt); }   // tilt eases back upright; a spin just glides to a stop
    zoomShown += (zoom - zoomShown) * Math.min(1, dt * 10);
    const voice = state === "speaking" ? level : state === "listening" ? mic * 0.6 : 0;
    if (spectrum && state === "speaking") {
      for (let i = 0; i < 32; i++) bins[i] += ((spectrum[2 + i * 3] || 0) / 255 - bins[i]) * Math.min(1, dt * 10);
    } else for (let i = 0; i < 32; i++) bins[i] *= 1 - Math.min(1, dt * 4);

    const w = canvas.width, h = canvas.height, cx = w / 2, cy = h / 2, dpr = w / Math.max(1, canvas.clientWidth);
    levelS += ((state === "speaking" ? level : 0) - levelS) * Math.min(1, dt * 14);   // smooth, so it breathes rather than flickers
    const speakNow = levelS;
    let bandAvg = 0; for (let i = 0; i < 12; i++) bandAvg += bins[i]; bandAvg /= 12;
    const R = Math.min(w, h) * 0.34 * (1 + voice * 0.05) * (1 + burst * 0.3) * zoomShown;
    ctx.clearRect(0, 0, w, h);
    const tiny = w < 200 * dpr;   // the small top-right core: fewer, larger points so it still reads as the core

    // soft light behind it
    let g = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 1.35);
    g.addColorStop(0, cur.hue < 0 ? `rgba(160,50,50,${0.24 * cur.glow})` : `rgba(30,140,180,${(0.3 + voice * 0.1) * cur.glow})`);
    g.addColorStop(1, "rgba(5,20,30,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);

    const ry = rot + tiltX + dragYaw, cs = Math.cos(ry), sn = Math.sin(ry), tl = 0.18 + tiltY + dragPitch, ct = Math.cos(tl), st = Math.sin(tl);
    ctx.globalCompositeOperation = "lighter";
    const step = tiny ? 12 : 1;
    for (let i = 0; i < pts.length; i += step) {
      const q = pts[i];
      let x = q.p[0] * cs - q.p[2] * sn, z = q.p[0] * sn + q.p[2] * cs, y = q.p[1];
      const y2 = y * ct - z * st; z = y * st + z * ct; y = y2;
      // thinking pulls the light inward a little; his voice pushes the surface out by pitch band
      // speaking: the shape breaks out - each particle pushed outward by the pitch band it sits in and its own
      // looseness, a few flying further - then gathers back together as his voice drops between words
      const lobe = shape(q.lon + ry, q.p[1], now);                  // smooth bulges: the shape itself breaks out
      const out = speakNow * q.r * (0.06 + lobe * (0.42 + bandAvg * 0.6)) * (0.85 + q.brk * 0.3)
                + (q.brk > 0.95 ? speakNow * (0.5 + lobe) * (0.6 + 0.4 * Math.sin(now / 180 + q.ph)) : 0);   // a few sparks fly loose
      const k = (1 - cur.gather * q.r) * (1 + out);
      const depth = (z + 1) / 2;
      const px = cx + x * R * k, py = cy + y * R * k;
      const tw = 0.75 + 0.25 * Math.sin(now / 1400 + q.tw);
      const a = Math.min(1, (0.22 + depth * 0.9) * cur.glow * tw * (1 - burst * 0.6)) * (tiny ? 0.75 : 1);
      if (q.gold) ctx.fillStyle = `rgba(255,214,150,${a * 0.95})`;
      else if (cur.hue < 0) ctx.fillStyle = `rgba(255,140,130,${a})`;
      else ctx.fillStyle = cur.hue > 0.5 ? `rgba(140,255,228,${a})` : `rgba(${150 + depth * 60 | 0},${228 + depth * 20 | 0},255,${a})`;
      const s = (q.sz * (0.7 + depth * 0.7)) * dpr * (tiny ? 0.55 : 1);
      ctx.fillRect(px - s / 2, py - s / 2, s, s);
    }

    // bright centre with a warm heart (the gold you know from the old core)
    const coreR = R * ((tiny ? 0.18 : 0.3) + voice * 0.08);
    g = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
    g.addColorStop(0, `rgba(255,255,250,${0.95 * cur.glow})`);
    g.addColorStop(0.12, `rgba(255,232,180,${0.55 * cur.glow})`);
    g.addColorStop(0.4, `rgba(120,220,255,${0.28 * cur.glow})`);
    g.addColorStop(1, "rgba(40,140,200,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, coreR, 0, 6.283); ctx.fill();
    ctx.globalCompositeOperation = "source-over";

    if (!tiny) {
      // the shell: a thin lit outline and a quiet tick ring; two short gold arcs drift very slowly around it
      const sR = R * 1.12;
      ctx.lineWidth = dpr;
      ctx.strokeStyle = cur.hue > 0.5 ? `rgba(130,255,225,${cur.shell})` : `rgba(120,225,255,${cur.shell})`;
      ctx.beginPath();
      for (let i = 0; i <= 120; i++) {
        const t = (i / 120) * 6.283, rr = sR * (1 + speakNow * (0.04 + shape(t + ry, 0, now) * 0.3));
        i ? ctx.lineTo(cx + Math.cos(t) * rr, cy + Math.sin(t) * rr) : ctx.moveTo(cx + Math.cos(t) * rr, cy + Math.sin(t) * rr);
      }
      ctx.stroke();
      ctx.strokeStyle = `rgba(120,225,255,${cur.shell * 0.55})`;
      ctx.beginPath();
      for (let i = 0; i < 120; i++) {
        const t = (i / 120) * 6.283, l = (i % 10 === 0 ? 7 : 3) * dpr;
        ctx.moveTo(cx + Math.cos(t) * (sR + 6 * dpr), cy + Math.sin(t) * (sR + 6 * dpr));
        ctx.lineTo(cx + Math.cos(t) * (sR + 6 * dpr + l), cy + Math.sin(t) * (sR + 6 * dpr + l));
      }
      ctx.stroke();
      const ga = rot * 0.35;
      ctx.strokeStyle = `rgba(232,196,124,${0.55 * cur.glow})`; ctx.lineWidth = 1.6 * dpr;
      ctx.beginPath(); ctx.arc(cx, cy, sR + 3 * dpr, ga, ga + 0.55); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, sR + 3 * dpr, ga + Math.PI, ga + Math.PI + 0.3); ctx.stroke();
      if (state === "thinking") {   // a single soft sweep while he works
        const sw = now / 700;
        ctx.strokeStyle = `rgba(160,235,255,${0.45 * cur.glow})`; ctx.lineWidth = 2 * dpr;
        ctx.beginPath(); ctx.arc(cx, cy, sR, sw, sw + 0.4); ctx.stroke();
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  window.Orb = {
    setState(s) { if (STATES[s]) state = s; },
    setLevel(v) { level = Math.max(0, Math.min(1, v)); },              // his voice loudness
    setMic(v) { mic = Math.max(0, Math.min(1, v)); },                  // your voice loudness
    setSpectrum(arr) { spectrum = arr; },                               // his voice, by pitch
    setBurst(v) { burst = Math.max(0, Math.min(1, v)); },              // going inside: it opens up
    grab(on) { held = on; if (on) { vYaw = 0; vPitch = 0; } },          // a finger/mouse is on it
    turn(dx, dy, dtS) {                                                 // drag by dx/dy pixels
      dragYaw += dx * 0.008; dragPitch = Math.max(-0.9, Math.min(0.9, dragPitch + dy * 0.006));
      if (dtS > 0) { vYaw = (dx * 0.008) / dtS; vPitch = (dy * 0.006) / dtS; }
    },
    setZoom(z) { zoom = Math.max(0.85, Math.min(1.35, z)); },           // pinch/scroll: closer before diving in
    zoom: () => zoomShown,
  };
})();
