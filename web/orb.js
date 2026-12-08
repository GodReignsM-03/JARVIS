// The orb (v3): the same sphere of light streaks, gold arcs and bright core, made alive:
// - a voice ring around it that moves with HIS voice while he talks and with YOURS while you talk
// - thin instrument rings (ticks, a segmented arc, a scanner) that turn and change with his state
// - breathing at rest, sparks off the core when he speaks, a slight tilt toward your mouse / phone
// States: idle, listening, thinking, speaking, error. Plain canvas, no libraries.
(function () {
  const canvas = document.getElementById("orb");
  const ctx = canvas.getContext("2d");
  const small = matchMedia("(max-width: 820px)").matches;
  const N = small ? 650 : 1300;

  // Each streak travels a great circle around the sphere: pos(t) = b*cos(t) + c*sin(t)
  const streaks = [];
  for (let i = 0; i < N; i++) {
    let ax = [Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5];
    let al = Math.hypot(...ax); ax = ax.map((v) => v / al);
    let b = [Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5];
    const d = b[0] * ax[0] + b[1] * ax[1] + b[2] * ax[2];
    b = b.map((v, k) => v - d * ax[k]); const bl = Math.hypot(...b); b = b.map((v) => v / bl);
    const c = [ax[1] * b[2] - ax[2] * b[1], ax[2] * b[0] - ax[0] * b[2], ax[0] * b[1] - ax[1] * b[0]];
    streaks.push({ b, c, t: Math.random() * Math.PI * 2, w: (0.25 + Math.random()) * (Math.random() < 0.5 ? 1 : -1),
      r: 0.78 + Math.random() * 0.26, len: 0.05 + Math.random() * 0.12, warm: Math.random() < 0.18 });
  }
  // Gold rings, now real 3D circles on tilted planes: they pass in front of and behind the core as it turns.
  const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const arcs = [[0.35, 1, 0.2], [-0.8, 0.5, 0.45], [0.2, -0.3, 1]].map((n, i) => {
    const nn = unit(n), u = unit(cross(nn, Math.abs(nn[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), v = cross(nn, u);
    return { u, v, rot: i * 2.1, speed: (0.16 + i * 0.07) * (i % 2 ? -1 : 1), span: 2.2 + i * 0.7, r: 1.0 + i * 0.035 };
  });
  // Holographic shell: latitude/longitude wireframe plus points of light on its surface (a Fibonacci sphere).
  const SHELL_PTS = small ? 90 : 180, shellPts = [];
  for (let i = 0; i < SHELL_PTS; i++) {
    const y = 1 - (2 * (i + 0.5)) / SHELL_PTS, r = Math.sqrt(1 - y * y), th = i * 2.399963;
    shellPts.push({ p: [Math.cos(th) * r, y, Math.sin(th) * r], tw: Math.random() * 6.28 });
  }
  const LATS = [-0.75, -0.42, 0, 0.42, 0.75], LONGS = small ? 8 : 12, SEG = small ? 28 : 44;
  let shellRot = 0, burst = 0;
  const sparks = [];

  // hue: the cool colour of the streaks (cyan at rest, teal when listening, red on error)
  const STATES = {
    idle:      { speed: 0.35, glow: 0.60, core: 0.60, spread: 0.0,   ring: 0.35, scan: 0.0, hue: 0 },
    listening: { speed: 0.55, glow: 0.90, core: 0.80, spread: 0.04,  ring: 0.85, scan: 0.0, hue: 1 },
    thinking:  { speed: 1.60, glow: 0.85, core: 0.95, spread: -0.05, ring: 0.60, scan: 1.0, hue: 0 },
    speaking:  { speed: 0.70, glow: 1.00, core: 1.00, spread: 0.0,   ring: 1.00, scan: 0.0, hue: 0 },
    error:     { speed: 0.20, glow: 0.50, core: 0.40, spread: 0.0,   ring: 0.30, scan: 0.0, hue: -1 },
  };
  let state = "idle", cur = { ...STATES.idle }, level = 0, mic = 0, spin = 0, last = performance.now();
  let spectrum = null, smoothBins = new Float32Array(64), tiltX = 0, tiltY = 0, aimX = 0, aimY = 0, ringRot = 0, scanRot = 0;

  function resize() {
    // layout size, not on-screen size: an animation scaling the core must not shrink the drawing surface
    const dpr = Math.min(window.devicePixelRatio || 1, 2), r = { width: canvas.clientWidth, height: canvas.clientHeight };
    canvas.width = r.width * dpr; canvas.height = r.height * dpr;
  }
  addEventListener("resize", resize); resize();
  if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);  // the core changes size when it moves between screens
  // A gentle lean toward the pointer (computer) or the way the phone is held: depth, like a real object.
  addEventListener("pointermove", (e) => { aimX = (e.clientX / innerWidth - 0.5) * 0.5; aimY = (e.clientY / innerHeight - 0.5) * 0.35; });
  addEventListener("deviceorientation", (e) => {
    if (e.gamma == null) return;
    aimX = Math.max(-0.4, Math.min(0.4, e.gamma / 90)); aimY = Math.max(-0.3, Math.min(0.3, (e.beta - 45) / 120));
  });

  const cool = (a, depth) => {          // the streak colour for the current state
    const h = cur.hue;
    if (h < 0) return `rgba(255,${120 + depth * 40 | 0},${110 + depth * 30 | 0},${a})`;
    const g = 200 + depth * 40 + h * 20 | 0, bl = 255 - h * 25 | 0;
    return `rgba(${150 - h * 40 | 0},${g},${bl},${a})`;
  };

  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    const tg = STATES[state];
    for (const k in tg) cur[k] += (tg[k] - cur[k]) * Math.min(1, dt * 3);
    tiltX += (aimX - tiltX) * Math.min(1, dt * 2); tiltY += (aimY - tiltY) * Math.min(1, dt * 2);
    spin += dt * 0.08;
    const voice = state === "speaking" ? level : state === "listening" ? mic : 0;
    const breathe = 1 + Math.sin(now / 1600) * 0.012 * (state === "idle" ? 1 : 0.4);
    const w = canvas.width, h = canvas.height, cx = w / 2, cy = h / 2;
    const R = Math.min(w, h) * 0.36 * breathe * (1 + cur.spread + voice * 0.06);
    const lw = Math.max(1, w / 900);
    ctx.clearRect(0, 0, w, h);

    // deep blue halo, swelling with the voice
    let g = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.45);
    g.addColorStop(0, cur.hue < 0 ? `rgba(150,40,40,${0.22 * cur.glow})` : `rgba(40,110,170,${(0.22 + voice * 0.12) * cur.glow})`);
    g.addColorStop(1, "rgba(10,30,60,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);

    const ry = spin + tiltX, cs = Math.cos(ry), sn = Math.sin(ry), tilt = 0.4 + tiltY, ct = Math.cos(tilt), st = Math.sin(tilt);
    const proj = (p, r) => {
      let x = p[0] * cs - p[2] * sn, z = p[0] * sn + p[2] * cs, y = p[1];
      const y2 = y * ct - z * st; z = y * st + z * ct; y = y2;
      return [cx + x * R * r, cy + y * R * r, z];
    };
    const pos = (s, t) => [s.b[0] * Math.cos(t) + s.c[0] * Math.sin(t), s.b[1] * Math.cos(t) + s.c[1] * Math.sin(t),
                           s.b[2] * Math.cos(t) + s.c[2] * Math.sin(t)];

    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    // holographic shell: a slowly counter-rotating wireframe a little outside the streaks
    shellRot += dt * 0.05;
    const showShell = w > 260;  // at the small top-right size the shell would just blur the core into a white dot
    const sc = Math.cos(shellRot), ss = Math.sin(shellRot);
    const shellP = (p) => proj([p[0] * sc - p[2] * ss, p[1], p[0] * ss + p[2] * sc], 1.12);
    const shellLine = (pts) => {
      for (let i = 1; i < pts.length; i++) {
        const a2 = pts[i - 1], b2 = pts[i], depth = (a2[2] + b2[2] + 2) / 4;
        ctx.strokeStyle = `rgba(120,210,255,${(0.04 + depth * 0.22) * cur.glow})`;
        ctx.beginPath(); ctx.moveTo(a2[0], a2[1]); ctx.lineTo(b2[0], b2[1]); ctx.stroke();
      }
    };
    ctx.lineWidth = lw * 0.8;
    if (showShell) for (const la of LATS) {
      const rr = Math.sqrt(1 - la * la), pts = [];
      for (let i = 0; i <= SEG; i++) { const t = (i / SEG) * Math.PI * 2; pts.push(shellP([Math.cos(t) * rr, la, Math.sin(t) * rr])); }
      shellLine(pts);
    }
    if (showShell) for (let j = 0; j < LONGS; j++) {
      const ph = (j / LONGS) * Math.PI, pts = [];
      for (let i = 0; i <= SEG / 2; i++) { const t = -Math.PI / 2 + (i / (SEG / 2)) * Math.PI; pts.push(shellP([Math.cos(t) * Math.cos(ph), Math.sin(t), Math.cos(t) * Math.sin(ph)])); }
      shellLine(pts);
    }
    if (showShell) for (const sp of shellPts) {
      const q = shellP(sp.p), depth = (q[2] + 1) / 2, a3 = (0.12 + depth * 0.8) * (0.6 + 0.4 * Math.sin(now / 700 + sp.tw)) * cur.glow;
      ctx.fillStyle = `rgba(170,235,255,${a3})`;
      ctx.beginPath(); ctx.arc(q[0], q[1], lw * (0.6 + depth * 1.3), 0, Math.PI * 2); ctx.fill();
    }
    for (const s of streaks) {
      s.t += s.w * cur.speed * dt * (1 + voice * 1.5);
      const r = s.r * (1 + voice * 0.06 * Math.sin(now / 120 + s.r * 40)) * (1 + burst * 0.32 * s.r);  // stays inside the canvas: no hard square edge
      const a = proj(pos(s, s.t), r), b = proj(pos(s, s.t - s.len * Math.sign(s.w)), r);
      const depth = (a[2] + 1.4) / 2.4;
      const alpha = (0.12 + depth * 0.7) * cur.glow * (1 - burst * 0.55);
      ctx.strokeStyle = s.warm ? `rgba(255,236,170,${alpha})` : cool(alpha, depth);
      ctx.lineWidth = lw * (0.6 + depth * 0.9);
      ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.lineTo(a[0], a[1]); ctx.stroke();
    }

    // sweeping gold rings in 3D: brighter and thicker where they pass in front of the core
    for (const arc of arcs) {
      arc.rot += arc.speed * dt * (0.6 + cur.speed);
      const steps = 40;
      let prev = null;
      for (let i = 0; i <= steps; i++) {
        const t = arc.rot + (i / steps) * arc.span, c1 = Math.cos(t), s1 = Math.sin(t);
        const q = proj([arc.u[0] * c1 + arc.v[0] * s1, arc.u[1] * c1 + arc.v[1] * s1, arc.u[2] * c1 + arc.v[2] * s1], arc.r);
        if (prev) {
          const depth = (q[2] + prev[2] + 2) / 4, fade = Math.min(1, i / 6, (steps - i) / 6 + 0.2);
          ctx.strokeStyle = `rgba(255,236,180,${(0.18 + depth * 0.75) * cur.glow * fade})`;
          ctx.lineWidth = lw * (0.8 + depth * 2.4);
          ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(q[0], q[1]); ctx.stroke();
        }
        prev = q;
      }
    }

    // ---- voice ring: 128 points around the sphere, pushed out by the sound ----
    const bins = smoothBins;
    if (spectrum && state === "speaking") {
      for (let i = 0; i < 64; i++) bins[i] += ((spectrum[2 + i * 2] || 0) / 255 - bins[i]) * Math.min(1, dt * 14);
    } else {
      for (let i = 0; i < 64; i++) {  // your voice (or rest): a living ripple scaled by loudness
        const target = (state === "listening" ? mic : 0.04) * (0.45 + 0.55 * Math.abs(Math.sin(now / 260 + i * 0.55) * Math.cos(now / 410 + i * 0.21)));
        bins[i] += (target - bins[i]) * Math.min(1, dt * 10);
      }
    }
    const ringR = R * 1.16;
    ctx.save(); ctx.translate(cx, cy);
    ctx.beginPath();
    for (let i = 0; i <= 128; i++) {
      const k = i % 128, v = bins[k < 64 ? k : 127 - k];          // mirrored, so the shape is symmetrical
      const ang = (i / 128) * Math.PI * 2 - Math.PI / 2;
      const rr = ringR + v * R * 0.22 * cur.ring;
      const x = Math.cos(ang) * rr, y = Math.sin(ang) * rr;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.strokeStyle = cur.hue > 0.5 ? `rgba(120,255,225,${0.55 * cur.ring})` : `rgba(130,220,255,${0.5 * cur.ring})`;
    ctx.lineWidth = lw * 1.4; ctx.shadowColor = "rgba(120,220,255,0.9)"; ctx.shadowBlur = 10 * lw * cur.ring; ctx.stroke();
    ctx.shadowBlur = 0;

    // ---- instrument rings: ticks, a segmented arc, and a scanner while thinking ----
    ringRot += dt * (0.05 + cur.scan * 0.5);
    scanRot += dt * (0.6 + cur.scan * 2.4);
    const tickR = R * 1.34;
    ctx.rotate(ringRot);
    ctx.strokeStyle = `rgba(120,210,255,${0.16 + cur.glow * 0.12})`; ctx.lineWidth = lw;
    ctx.beginPath();
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 2, long = i % 10 === 0, r1 = tickR, r2 = tickR + (long ? R * 0.05 : R * 0.022);
      ctx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1); ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
    }
    ctx.stroke();
    ctx.rotate(-ringRot * 2.3);
    ctx.strokeStyle = `rgba(255,225,150,${0.25 + cur.glow * 0.2})`; ctx.lineWidth = lw * 2;
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(0, 0, R * 1.26, i * Math.PI / 2, i * Math.PI / 2 + 0.9); ctx.stroke(); }
    ctx.rotate(ringRot * 1.3);
    if (cur.scan > 0.02) {               // thinking: a bright sweep running round the outside
      ctx.rotate(scanRot);
      ctx.strokeStyle = `rgba(150,235,255,${0.75 * cur.scan})`; ctx.lineWidth = lw * 3;
      ctx.shadowColor = "rgba(150,235,255,1)"; ctx.shadowBlur = 14 * lw * cur.scan;
      ctx.beginPath(); ctx.arc(0, 0, R * 1.2, 0, 0.55); ctx.stroke(); ctx.shadowBlur = 0;
    }
    ctx.restore();

    // ---- sparks off the core while he speaks ----
    if (state === "speaking" && Math.random() < level * 1.4) {
      const a = Math.random() * Math.PI * 2;
      sparks.push({ x: 0, y: 0, vx: Math.cos(a), vy: Math.sin(a), life: 1, sp: 0.35 + Math.random() * 0.5 });
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.life -= dt * 1.2; if (p.life <= 0) { sparks.splice(i, 1); continue; }
      p.x += p.vx * p.sp * R * dt; p.y += p.vy * p.sp * R * dt;
      ctx.fillStyle = `rgba(255,240,200,${p.life * 0.8})`;
      ctx.beginPath(); ctx.arc(cx + p.x, cy + p.y, lw * 1.6 * p.life + 0.5, 0, Math.PI * 2); ctx.fill();
    }

    // bright core, pulsing with the voice
    const coreR = R * (0.12 + voice * 0.07 + (state === "thinking" ? Math.sin(now / 140) * 0.012 : 0));
    g = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 3);
    g.addColorStop(0, `rgba(255,255,245,${1.0 * cur.core})`);
    g.addColorStop(0.12, `rgba(255,250,215,${0.95 * cur.core})`);
    g.addColorStop(0.35, `rgba(255,232,150,${0.45 * cur.core})`);
    g.addColorStop(1, "rgba(120,200,255,0)");
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, coreR * 3, 0, Math.PI * 2); ctx.fill();

    ctx.globalCompositeOperation = "source-over";
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  window.Orb = {
    setState(s) { if (STATES[s]) state = s; },
    setLevel(v) { level = Math.max(0, Math.min(1, v)); },              // his voice loudness
    setMic(v) { mic = Math.max(0, Math.min(1, v)); },                  // your voice loudness
    setSpectrum(arr) { spectrum = arr; },                               // his voice, by pitch
    setBurst(v) { burst = Math.max(0, Math.min(1, v)); },              // going inside: the light flies outward
  };
})();
