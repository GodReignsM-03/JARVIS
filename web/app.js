// Jarvis client: listening, the "end of thought" buffer, interrupting, and speaking.
// ---------------------------------------------------------------------------
// FINISH_MS: how long a pause must last before Jarvis treats your sentence as finished.
// Too low cuts you off mid-thought; too high feels sluggish. Tune after a day of real use.
const FINISH_MS = 700;   // pause after unconfirmed words
const FINAL_MS = 350;    // shorter pause once the browser has confirmed the phrase is finished
// Listening (owner's choice, MK XV.4): say "Jarvis …" or hold to talk. After answering he stops listening, unless his
// reply asked you something: then he waits ANSWER_WAIT_MS for your answer. Just "Jarvis" waits WAKE_WAIT_MS for the rest.
const WAKE_WAIT_MS = 8000;
const ANSWER_WAIT_MS = 6000;
// Conversation mode (owner, MK XV.7): after "Jarvis" or a hold, keep talking without his name for CONVO_MS after each
// answer. Lines said without his name are marked so he can stay silent ([quiet]) when they're meant for someone else.
const CONVO_MS = 20000;
const FOLLOW_UP_MS = WAKE_WAIT_MS;   // (older name, used where you're mid-sentence: keep the window open briefly)
const END_CONVO = /\b(that'?s all|that is all|that'?s it for now|good ?bye|bye,? jarvis|good ?night|never ?mind|we'?re done|i'?m done)\b/i;
let endAfterReply = false;
let replyText = "";          // what he said this turn (did it end with a question?)
let holding = false, holdTimer = null, holdPending = null;  // hold to talk
let addressedNext = false;   // just "Jarvis" was said: the next line is for him
let convoEnd = 0;            // when the conversation would end (side talk he stays quiet on doesn't extend it)
// Browsers often mishear "Jarvis"; accept the common near-misses.
const WAKE = /\b(?:hey|hi|ok|okay|yo)?\s*,?\s*(?:jarvis|jarvas|jervis|javis|jarvi|garvis|travis|jarvie)\b[\s,.!?]*/i;
const STOP = /\b(stop|wait|hold on|enough|quiet|shut up)\b/i;
const FILLER_MS = 0;         // spoken "One moment, sir." while thinking: OFF (owner's preference). Set e.g. 1500 to turn on.
const FILLERS = ["One moment, sir.", "Right away, sir.", "Just a moment."];
// ---------------------------------------------------------------------------

const MUTE = new URLSearchParams(location.search).get("mute") === "1";
const SESSION = Math.random().toString(36).slice(2);
const $ = (id) => document.getElementById(id);

let audioCtx = null, analyser = null;
let mode = "tap";             // "tap" or "wake"
let phase = "idle";           // idle | listening | thinking | speaking | error
let heldForLater = "";        // something you said while he was working; sent when he's done
let awakeUntil = 0;           // wake mode: accepting a command until this time
let recog = null, recogOn = false, recogWanted = false;
let heard = "", finishTimer = null;
let gen = 0;                  // bumps on every interrupt; stale audio/requests are dropped
let chatAbort = null, currentSource = null, playQueue = Promise.resolve();
let lastHeardAt = 0;          // last moment speech recognition gave us words
let resultsBase = 0;          // results before this index were already handled
let timing = null;            // per-question stopwatch

// ---------- UI helpers ----------
function setPhase(p, label) {
  phase = p;
  Orb.setState(p);
  const s = $("status");
  s.className = "status " + p;
  s.textContent = label || p;
  const r = document.querySelector(".reactor");
  if (r) {
    r.classList.toggle("active", p === "speaking" || p === "thinking" || p === "listening");
    $("reactor-label").textContent = { idle: "Standing by", listening: "In conversation · just talk", thinking: "Thinking",
      speaking: "Speaking", error: "Attention" }[p] || p;
  }
}
function captionYou(t) { $("caption-you").textContent = t ? "“" + t + "”" : ""; }
function captionJarvis(t, append) {
  const el = $("caption-jarvis");
  el.textContent = append && el.textContent ? el.textContent + " " + t : t;
  el.classList.toggle("short", el.scrollHeight <= el.clientHeight + 2);  // only fade the top when there's overflow
  el.scrollTop = el.scrollHeight;  // keep the newest words in view
}

// ---------- Speaking ----------
let ttsAbort = new AbortController();
// ---------- Laptop voice: the same voice, made on this computer by the JarvisVoice helper ----------
const LV_URL = "http://127.0.0.1:4701";
const IS_DESKTOP = !/iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
let localVoice = false;
const LV_MAX_MS = 7000;
const lvWanted = () => { try { return localStorage.getItem("jarvis.lv") === "1"; } catch (_) { return false; } };
// "slow": this laptop was too slow to make the voice, so stop trying (and don't offer the setup again)
const lvRetired = () => { try { return localStorage.getItem("jarvis.lv") === "slow"; } catch (_) { return false; } };
async function probeLocalVoice() {
  if (!IS_DESKTOP || !lvWanted()) { localVoice = false; return false; }  // no local-network prompt until he sets it up
  try {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 2500);
    const r = await fetch(LV_URL + "/health", { signal: c.signal }); clearTimeout(t);
    const h = r.ok ? await r.json() : {};
    localVoice = h.ok === true;
    if (localVoice) rec("laptop-helper", { version: h.helper || "1", cores: h.cores ?? "-", speed: h.speed || "old helper" });
  } catch (_) { localVoice = false; }
  rec("voice-source", { laptop: localVoice });
  const dv = document.getElementById("d-voice");
  if (dv && localVoice) dv.textContent = "laptop (Kokoro · AI 2.5)";
  return localVoice;
}

async function fetchSpeech(text, myGen) {
  if (localVoice) {
    try {
      // Safety net: if the laptop takes too long on a sentence, use the server voice for the rest of the session.
      const slow = new AbortController(); const st = setTimeout(() => slow.abort(), LV_MAX_MS);
      const t0 = performance.now();
      let lr;
      try {
        lr = await fetch(LV_URL + "/tts", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }), signal: AbortSignal.any([ttsAbort.signal, slow.signal]) });
      } catch (e) {
        if (e.name === "AbortError" && slow.signal.aborted && !ttsAbort.signal.aborted) {
          try { localStorage.setItem("jarvis.lv", "slow"); } catch (_) {}  // remembered: server voice from now on
          throw new Error("too slow (over 7 s), server voice from now on");
        }
        throw e;
      } finally { clearTimeout(st); }
      if (lr.ok) {
        rec("laptop-tts", { ms: Math.round(performance.now() - t0), model_ms: lr.headers.get("X-Synth-ms") ?? "-",
          sound_ms: lr.headers.get("X-Fx-ms") ?? "-", words: text.split(/\s+/).length });
        if (timing && timing.gen === myGen && timing.ttsMs == null) { timing.ttsMs = +lr.headers.get("X-TTS-ms") || 0; timing.voiceSource = "laptop"; }
        const lbuf = await lr.arrayBuffer();
        if (myGen !== gen) return null;
        return audioCtx.decodeAudioData(lbuf);
      }
      throw new Error("helper " + lr.status);
    } catch (e) {
      if (e.name === "AbortError") throw e;
      localVoice = false;  // helper stopped: use the server for the rest of this session
      rec("voice-source", { laptop: false, why: String(e.message || e).slice(0, 60) });
    }
  }
  const r = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }), signal: ttsAbort.signal });
  if (r.status === 204) return null;
  if (!r.ok) throw new Error("voice unavailable");
  if (timing && timing.gen === myGen && timing.ttsMs == null) { timing.ttsMs = +r.headers.get("X-TTS-ms") || 0; timing.voiceSource = "server"; }
  const buf = await r.arrayBuffer();
  if (myGen !== gen) return null;
  return audioCtx.decodeAudioData(buf);
}

// Live subtitles: reveal a phrase word by word over the time its audio plays (longer words take longer).
function revealWords(text, seconds, myGen) {
  const words = text.split(/\s+/).filter(Boolean);
  const total = words.reduce((n, w) => n + w.length + 2, 0);
  let i = 0;
  const next = () => {
    if (myGen !== gen || i >= words.length) return;
    captionJarvis(words[i], true);
    const ms = (seconds * 1000 * (words[i].length + 2)) / total;
    i++;
    setTimeout(next, ms);
  };
  next();
}

function playBuffer(buffer, myGen, caption) {
  return new Promise((resolve) => {
    if (myGen !== gen) return resolve();
    if (!buffer) { if (caption) captionJarvis(caption, true); return resolve(); }  // no voice: show the words at once
    const src = audioCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(analyser);
    currentSource = src;
    src.onended = () => { if (currentSource === src) currentSource = null; resolve(); };
    setPhase("speaking");
    src.start();
    if (caption) revealWords(caption, buffer.duration, myGen);
    if (timing && timing.gen === myGen && timing.brainAt && !timing.voiceAt) { timing.voiceAt = performance.now(); showTiming(); }
  });
}

// Queue a sentence: fetch its audio right away (in parallel), play in order.
// caption=true: the words appear on screen in time with the voice.
function say(text, myGen = gen, caption = false) {
  window.__speaking = ((window.__speaking || "") + " " + text).slice(-600);
  if (MUTE) { if (caption) captionJarvis(text, true); return playQueue; }
  const audio = fetchSpeech(text, myGen).catch(() => { $("d-voice").textContent = "offline"; return null; });
  playQueue = playQueue.then(() => audio).then((b) => playBuffer(b, myGen, caption ? text : null));
  return playQueue;
}

function interrupt() {
  gen++;
  ttsAbort.abort(); ttsAbort = new AbortController();  // stop the server making audio for the old answer
  if (chatAbort) chatAbort.abort();
  chatAbort = null;
  if (currentSource) { try { currentSource.stop(); } catch (_) {} currentSource = null; }
  playQueue = Promise.resolve();
  Orb.setLevel(0);
}

// Stopwatch: from the moment you stopped talking to the moment Jarvis's voice starts.
function showTiming() {
  const t = timing, f = (ms) => (ms / 1000).toFixed(2) + " s";
  if (!t || !t.voiceAt) return;
  rec("timing", { you_stop_to_voice: f(t.voiceAt - t.heardAt), pause: f(t.sentAt - t.heardAt),
    brain: t.brainAt ? f(t.brainAt - t.sentAt) : "-", voice: t.brainAt ? f(t.voiceAt - t.brainAt) : "-",
    voice_from: t.voiceSource || "-" });
  $("m-total").textContent = f(t.voiceAt - t.heardAt);
  $("m-pause").textContent = f(t.sentAt - t.heardAt);
  $("m-brain").textContent = t.brainAt ? f(t.brainAt - t.sentAt) : "—";
  $("m-voice").textContent = t.brainAt ? f(t.voiceAt - t.brainAt) + (t.ttsMs != null ? " (" + f(t.ttsMs) + " making audio)" : "") : "—";
}

// Receipts: a small line for every action the database confirmed (or that failed).
const RECEIPT = {
  create_reminder: (r) => `Reminder saved: ${r.text}, ${r.due}`,
  update_reminder: (r) => `Reminder changed: ${r.text}, ${r.due}`,
  cancel_reminder: (r) => `Reminder #${r.id} cancelled`,
  log_routine: (r) => `Logged: ${r.routine}`,
  set_routine_interval: (r) => `${r.routine}: every ${r.every_days} days`,
  log_water: (r) => `Water today: ${r.today_ml} / ${r.goal_ml} ml`,
  set_water_goal: (r) => `Water goal: ${r.goal_ml} ml`,
  remember: (r) => `Remembered: ${r.fact}`,
  forget: (r) => `Forgotten #${r.id}`,
  save_note: (r) => `Note saved (${r.tag})`,
  set_nudges: (r) => `${r.kind} nudges ${r.on ? "on" : "off"}`,
  log_weight: (r) => `Weight: ${r.lb} lb`,
  log_workout: (r) => `Workout: ${r.logged}`,
  log_food: (r) => `${r.description}: ${r.kcal} kcal, ${r.protein_g} g protein${r.estimated ? " (est.)" : ""}`,
  log_saved_meal: (r) => `${r.description}: ${r.kcal} kcal, ${r.protein_g} g protein`,
  save_meal: (r) => `Saved meal: ${r.name}`,
  set_fitness_targets: (r) => `Targets: ${r.kcal_target} kcal, ${r.protein_target_g} g protein`,
  set_program: () => `Training notes saved`,
  set_week_priorities: (r) => `This week: ${r.priorities.join(" · ")}`,
  training_plan_set: (r) => `Training plan saved: ${r.plan}`,
  session_done: (r) => `Workout done: ${r.done}`,
  calendar_add: (r) => `Added to calendar: ${r.title}, ${r.when}`,
  calendar_move: (r) => `Moved: ${r.title}, ${r.when}`,
  calendar_delete: (r) => `Deleted from calendar: ${r.title}`,
  start_job: (r) => "Working on it in the background",
  routine_check: (r) => r.checked.map((x) => x.split(": ").pop()).join(" · ") + (r.water_logged_ml ? ` (+${r.water_logged_ml} ml water)` : ""),
  routine_plan_set: (r) => `Routine saved: ${r.routine} · ${r.items} items`,
  routine_plan_remove: (r) => `Routine stopped: ${r.removed}`,
  one_thing_set: (r) => `Today's one thing: ${r.one_thing}`,
  one_thing_done: (r) => r.done ? "One thing: done" : "One thing: not today",
  bill_set: (r) => "Bill saved: " + r.name + ", $" + r.amount + " on day " + r.day,
  bill_remove: (r) => "Bill removed: " + r.removed,
  money_account_spendable: (r) => r.account + (r.counts_as_spendable ? ": counts as spendable" : ": not counted as spendable"),
  money_refresh: (r) => r.refreshed ? `Bank checked: ${r.new_transactions} new` : "Bank: " + r.why,
  set_low_balance: (r) => "Low-balance alert: under $" + r.alert_below,
  gmail_cleanup: (r) => `Email: ${r.op === "trash" ? "trashed" : r.op === "archive" ? "archived" : "marked read"} ${r.count}`,
  gmail_draft_reply: (r) => `Draft saved: reply to ${r.to}`,
  gmail_send_draft: (r) => `Email sent to ${r.to}`,
};
function addReceipt(ev) {
  const fmt = RECEIPT[ev.tool];
  if (!fmt && ev.ok) return;  // look-ups (lists, status) don't need a receipt
  const el = document.createElement("div");
  el.className = "receipt" + (ev.ok ? "" : " fail");
  el.textContent = ev.ok ? "✓ " + fmt(ev.result) : "✗ Didn't work: " + (ev.result.error || ev.tool);
  $("receipts").appendChild(el);
  while ($("receipts").children.length > 3) $("receipts").firstChild.remove();  // keep the last 3
}

// ---------- HUD panels (real data from the server) ----------
function esc(t) { const d = document.createElement("div"); d.textContent = t; return d.innerHTML; }
function fill(id, items, render, empty) {
  const el = $(id);
  el.innerHTML = items.length ? items.map((x) => "<li>" + render(x) + "</li>").join("") : `<li class="empty">${empty}</li>`;
}
async function refreshPanels() {
  try {
    const d = await (await fetch("/api/dashboard")).json();
    // "Thu 12 Nov 2026, 6:21 PM" -> "Thu 6:21 PM"
    const shortWhen = (s) => { const [day, time] = s.split(", "); return day.split(" ")[0] + " " + (time || ""); };
    fill("p-reminders", d.reminders, (r) => `<b>${esc(shortWhen(r.due))}</b><span>${esc(r.text)}</span>`, "Nothing scheduled.");
    fill("p-overdue", d.overdue, (r) => `<b>${Math.round(r.days_since)} days</b><span>${esc(r.routine)}</span>`, "All caught up.");
    const logText = (a) => (a.detail ? `${a.action}: ${a.detail}` : a.action).replace(/ -> .*$/, "").slice(0, 60);
    fill("p-log", d.activity, (a) => `<b>${esc(a.when.split(", ").pop())}</b><span>${esc(logText(a))}</span>`, "Nothing yet.");
    if (d.calendar_connected) {
      fill("p-calendar", d.calendar_today, (e) => `<b>${esc(e.when.includes("all day") ? "All day" : e.when.split(", ").pop().split(" to ")[0])}</b><span>${esc(e.title)}</span>`, "Nothing today.");
    }
    const reps = d.reports || [];
    $("c-reports").hidden = !reps.length;
    $("p-reports").innerHTML = reps.map((r) => `<li data-id="${r.id}"><b class="${r.status === "done" ? (r.new ? "new" : "") : "work"}">`
      + (r.status === "done" ? (r.new ? "New" : "Ready") : r.status === "failed" ? "Failed" : "Working") + `</b><span>${esc(r.title)}</span></li>`).join("");
    const rt = d.routine;
    $("c-routine").hidden = !rt;
    if (rt) {
      $("rt-name").textContent = rt.name ? rt.name + (rt.active ? "" : " · " + rt.window.split("-")[0]) : "Today";
      $("rt-streak").textContent = rt.streak ? `🔥 ${rt.streak}-day streak` : "";
      $("rt-count").textContent = rt.name ? `${rt.done}/${rt.total}` : "";
      $("rt-next").textContent = rt.name ? (rt.next ? "Next: " + rt.next : "All done, sir.") : "";
      $("rt-segs").innerHTML = rt.name ? Array.from({ length: rt.total }, (_, i) => `<i class="${i < rt.done ? "on" : ""}"></i>`).join("") : "";
      const o = rt.one_thing;
      $("rt-one").innerHTML = o ? `<b>Today's one thing${o.done === true ? " · done ✓" : o.done === false ? " · missed" : ""}</b>${esc(o.text)}` : "";
    }
    $("cal-btn").hidden = !!d.calendar_connected;
    $("money-btn").hidden = !!d.money_connected;
    $("vault-btn").hidden = d.vault_connected !== false;
    const money = $("p-money");
    money.classList.toggle("quiet", !d.money_connected || !d.money);
    money.innerHTML = !d.money_connected ? "Not connected" : !d.money ? "—"
      : "$" + Math.round(d.money.spendable).toLocaleString() + "<small>spendable" + (d.money.bills_soon.length
        ? " · " + esc(d.money.bills_soon[0].name) + " due " + esc(d.money.bills_soon[0].due.split(" ")[0]) : "")
        + (d.money.problem ? " · ⚠ bank needs attention" : d.money.as_of ? " · bank data " + esc(d.money.as_of) : "") + "</small>";
    $("mail-btn").hidden = !d.calendar_connected || (!!d.gmail_ready && !!d.gscript_current);
    const mail = $("p-mail");
    mail.classList.toggle("quiet", !d.gmail_ready || !d.mail);
    mail.innerHTML = !d.gmail_ready ? "Not on yet"
      : d.mail ? `${d.mail.inbox_unread_primary}<small>unread · ${d.mail.promotions + d.mail.social + d.mail.updates} clutter</small>` : "—";
    if (d.priorities) fill("p-priorities", d.priorities, (x) => `<span>${esc(x)}</span>`, "Set in your weekly check-in.");
    if (d.training) {
      const t = d.training;
      const tr = $("p-training");
      tr.classList.toggle("quiet", !t.set);
      tr.innerHTML = !t.set ? "Ask Jarvis to build your plan"
        : esc(t.today) + "<small>" + (t.done ? "done today ✓" : esc(t.name)) + "</small>";
    }
    if (d.fuel) {
      const f = d.fuel;
      $("p-kcal").textContent = Math.round(f.today_kcal).toLocaleString();
      $("r-kcal").style.setProperty("--p", Math.min(100, (100 * f.today_kcal) / f.kcal_target));
      $("p-protein").textContent = Math.round(f.today_protein_g) + " g";
      $("r-protein").style.setProperty("--p", Math.min(100, (100 * f.today_protein_g) / f.protein_target_g));
    }
    const w = d.water;
    $("p-water").textContent = (w.today_ml / 1000).toFixed(1) + " L";
    $("r-water").style.setProperty("--p", Math.min(100, (100 * w.today_ml) / w.goal_ml));
    $("s-next").textContent = d.reminders.length > 1 ? d.reminders.length + " upcoming" : "";
    $("m-spend").textContent = "AI $" + d.month_usd.toFixed(2) + " of $" + (d.cap_usd || 50);
  } catch (_) {}
}
function tickClock() {
  const now = new Date(), h = now.getHours();
  $("s-time").textContent = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  $("s-date").textContent = now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
  $("greet").textContent = (h < 5 ? "Good evening" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening") + ", sir";
}
tickClock();
setInterval(tickClock, 1000);

$("flight-copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(flightReport()); $("flight-copy").textContent = "Copied: paste it to Claude"; }
  catch (e) { $("flight-copy").textContent = "Couldn't copy: " + e.message; }
});

// ---------- Whisper hearing setup ----------
$("hear-btn").addEventListener("click", () => { $("hear-setup").hidden = false; });
$("hear-close").addEventListener("click", () => { $("hear-setup").hidden = true; });
$("hear-connect").addEventListener("click", async () => {
  $("hear-msg").textContent = "Checking the key…";
  try {
    const r = await (await fetch("/api/hearing/key", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: $("hear-key").value }) })).json();
    $("hear-key").value = "";
    if (r.ok) { $("hear-msg").textContent = "Whisper hearing is on. Reloading…"; setTimeout(() => location.reload(), 1500); }
    else $("hear-msg").textContent = "Not set: " + r.error;
  } catch (e) { $("hear-msg").textContent = "Not set: " + e.message; }
});

// ---------- Google Calendar setup ----------
$("cal-btn").addEventListener("click", () => { $("cal-setup").hidden = false; });
$("cal-close").addEventListener("click", () => { $("cal-setup").hidden = true; });
$("cal-copy").addEventListener("click", async () => {
  try {
    const text = await (await fetch("/api/calendar/script")).text();
    await navigator.clipboard.writeText(text);
    $("cal-copied").textContent = "Copied.";
  } catch (e) { $("cal-copied").textContent = "Couldn't copy: " + e.message; }
});
$("cal-connect").addEventListener("click", async () => {
  $("cal-msg").textContent = "Testing the connection…";
  try {
    const r = await (await fetch("/api/calendar/connect", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: $("cal-url").value }) })).json();
    if (r.ok) {
      $("cal-msg").textContent = "Connected: " + (r.calendars || []).join(", ");
      captionJarvis("Your calendar is connected, sir.");
      say("Your calendar is connected, sir.");
      setTimeout(() => { $("cal-setup").hidden = true; refreshPanels(); }, 1500);
    } else $("cal-msg").textContent = "Not connected: " + (r.error || "unknown problem");
  } catch (e) { $("cal-msg").textContent = "Not connected: " + e.message; }
});

// ---------- Set-up pill: the "connect / turn on" buttons live in one small menu ----------
(function () {
  const pill = $("setup-pill"), menu = $("setup-menu");
  const items = () => [...menu.querySelectorAll("button")].filter((b) => !b.hidden);
  const update = () => {
    const n = items().length;
    const label = n === 1 ? items()[0].textContent : `${n} to set up`;
    // only touch what changed: setting the same value again would wake this watcher forever
    if (pill.hidden !== (n === 0)) pill.hidden = n === 0;
    if (pill.textContent !== label) pill.textContent = label;
    if (!n && !menu.hidden) menu.hidden = true;
  };
  pill.addEventListener("click", (e) => {
    e.stopPropagation();
    if (items().length === 1) { items()[0].click(); return; }   // just one: go straight to it
    menu.hidden = !menu.hidden; pill.setAttribute("aria-expanded", String(!menu.hidden));
  });
  const close = () => { if (!menu.hidden) menu.hidden = true; };
  menu.addEventListener("click", close);
  document.addEventListener("click", close);
  new MutationObserver(update).observe(menu, { subtree: true, attributes: true, attributeFilter: ["hidden"], childList: true, characterData: true });
  update();
})();

// ---------- Laptop voice setup ----------
$("lv-btn").hidden = !IS_DESKTOP || lvWanted() || lvRetired();
$("lv-btn").addEventListener("click", () => { $("lv-setup").hidden = false; });
$("lv-close").addEventListener("click", () => { $("lv-setup").hidden = true; });
$("lv-check").addEventListener("click", async () => {
  try { localStorage.setItem("jarvis.lv", "1"); } catch (_) {}
  $("lv-msg").textContent = "Checking…";
  if (await probeLocalVoice()) {
    $("lv-msg").textContent = "Laptop voice is on.";
    $("lv-btn").hidden = true;
    say("This is my laptop voice, sir. Same voice, quicker on the draw.");
    setTimeout(() => { $("lv-setup").hidden = true; }, 2500);
  } else {
    try { localStorage.removeItem("jarvis.lv"); } catch (_) {}
    $("lv-msg").textContent = "Not found yet: make sure install.bat said Done, then click Check again.";
  }
});

// ---------- Second brain (vault) ----------
$("vault-btn").addEventListener("click", () => { $("vault-setup").hidden = false; });
$("vault-close").addEventListener("click", () => { $("vault-setup").hidden = true; });
$("vault-copy").addEventListener("click", async () => {
  try {
    const r = await (await fetch("/api/vault/key")).json();
    await navigator.clipboard.writeText(r.key);
    $("vault-copied").textContent = "Copied.";
  } catch (e) { $("vault-copied").textContent = "Couldn't copy: " + e.message; }
});
$("vault-connect").addEventListener("click", async () => {
  $("vault-msg").textContent = "Building your vault and sending it to GitHub (up to a minute)…";
  try {
    const r = await (await fetch("/api/vault/connect", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repo: $("vault-repo").value }) })).json();
    if (r.ok) {
      $("vault-msg").textContent = "Connected: " + r.files + " pages written to your vault.";
      say("Your second brain is live, sir.");
      setTimeout(() => { $("vault-setup").hidden = true; refreshPanels(); }, 2500);
    } else $("vault-msg").textContent = "Not connected: " + r.error;
  } catch (e) { $("vault-msg").textContent = "Not connected: " + e.message; }
});

// ---------- Reports (background jobs) ----------
$("p-reports").addEventListener("click", async (e) => {
  const li = e.target.closest("li[data-id]");
  if (!li) return;
  try {
    const r = await (await fetch("/api/report/" + li.dataset.id)).json();
    $("rv-title").textContent = r.title || r.request || "Report";
    $("rv-summary").textContent = r.status === "done" ? (r.summary || "") : "Still working on it, sir.";
    // plain text with headings: safe (escaped), readable on a phone
    $("rv-body").innerHTML = esc(r.body || "").replace(/^#{1,3} (.+)$/gm, "<h3>$1</h3>").replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    $("report-view").hidden = false;
    refreshPanels();
  } catch (_) {}
});
$("rv-close").addEventListener("click", () => { $("report-view").hidden = true; });

// ---------- Bank (SimpleFIN, read-only) ----------
$("money-btn").addEventListener("click", () => { $("money-setup").hidden = false; });
$("money-close").addEventListener("click", () => { $("money-setup").hidden = true; });
$("money-connect").addEventListener("click", async () => {
  $("money-msg").textContent = "Connecting and downloading (up to a minute)…";
  try {
    const r = await (await fetch("/api/money/connect", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: $("money-token").value }) })).json();
    $("money-token").value = "";
    if (r.ok) {
      $("money-msg").textContent = r.warning || ("Connected: " + (r.accounts || []).join(", "));
      if (!r.warning) {
        say("Your bank is connected, sir. I can see it, but I can't move a cent.");
        setTimeout(() => { $("money-setup").hidden = true; refreshPanels(); }, 2500);
      }
    } else $("money-msg").textContent = "Not connected: " + r.error;
  } catch (e) { $("money-msg").textContent = "Not connected: " + e.message; }
});

// ---------- Email (same Google script, updated) ----------
$("mail-btn").addEventListener("click", () => { $("mail-setup").hidden = false; });
$("mail-close").addEventListener("click", () => { $("mail-setup").hidden = true; });
$("mail-copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(await (await fetch("/api/calendar/script")).text());
    $("mail-copied").textContent = "Copied.";
  } catch (e) { $("mail-copied").textContent = "Couldn't copy: " + e.message; }
});
$("mail-check").addEventListener("click", async () => {
  $("mail-msg").textContent = "Checking…";
  try {
    const r = await (await fetch("/api/google/check", { method: "POST" })).json();
    if (r.ok) {
      $("mail-msg").textContent = "Email is on.";
      say("Your email is connected, sir.");
      setTimeout(() => { $("mail-setup").hidden = true; refreshPanels(); }, 1500);
    } else $("mail-msg").textContent = "Not yet: make sure you picked New version in step 4 and clicked Deploy.";
  } catch (e) { $("mail-msg").textContent = "Couldn't check: " + e.message; }
});

// ---------- Notifications (reminders reach the phone when Jarvis is closed) ----------
function b64ToBytes(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const isStandalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

async function setupNotifications() {
  if (!("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.register("/sw.js");
  const btn = $("notify-btn");
  if (!("PushManager" in window)) {
    if (isIOS && !isStandalone) { btn.textContent = "Reminders: add to Home Screen"; btn.hidden = false; }
    return;
  }
  if (Notification.permission === "granted") { await subscribePush(reg); return; }
  if (Notification.permission === "denied") { btn.textContent = "Reminders blocked in settings"; btn.hidden = false; }
}

// Subscribes this device for reminders (silently, once permission exists). Safe to call repeatedly.
async function subscribePush(reg) {
  reg = reg || await navigator.serviceWorker.ready;
  if (await reg.pushManager.getSubscription()) return true;
  const { key } = await (await fetch("/api/push/key")).json();
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  const r = await (await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(sub) })).json();
  return r.ok;
}

$("notify-btn").addEventListener("click", async () => {
  const btn = $("notify-btn");
  if (!("PushManager" in window)) {
    captionJarvis("On iPhone, tap Share, then Add to Home Screen, and open me from there. Then this button turns reminders on.");
    return;
  }
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") { captionJarvis("Notifications weren't allowed, sir. You can change that in Settings."); return; }
    const reg = await navigator.serviceWorker.ready;
    const { key } = await (await fetch("/api/push/key")).json();
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
    const r = await (await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sub) })).json();
    if (r.ok) { btn.hidden = true; captionJarvis("Reminders are on, sir. You should see a test notification now."); }
    else captionJarvis("I saved the setting, but the test notification didn't go through, sir.");
  } catch (e) {
    captionJarvis("I couldn't turn notifications on, sir: " + e.message);
  }
});

// A soft two-note chime the instant he hears you, so there's never dead air.
function chime() {
  if (MUTE || !audioCtx) return;
  const t = audioCtx.currentTime;
  [[880, 0], [1320, 0.09]].forEach(([f, d]) => {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = "sine"; o.frequency.value = f;
    g.gain.setValueAtTime(0, t + d);
    g.gain.linearRampToValueAtTime(0.06, t + d + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.22);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(t + d); o.stop(t + d + 0.25);
  });
}

// Feed Jarvis's voice level (and its shape, for the voice ring) into the orb.
let meterFreq = null;
function meter() {
  if (analyser) {
    const data = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (const v of data) { const x = (v - 128) / 128; sum += x * x; }
    Orb.setLevel(phase === "speaking" ? Math.min(1, Math.sqrt(sum / data.length) * 4) : 0);
    if (phase === "speaking") { const f = meterFreq || (meterFreq = new Uint8Array(analyser.frequencyBinCount)); analyser.getByteFrequencyData(f); Orb.setSpectrum(f); }
  }
  requestAnimationFrame(meter);
}

// ---------- Talking to the brain ----------
async function ask(text, heardAt, addressed = true) {
  interrupt();
  window.__speaking = "";
  const myGen = gen;
  timing = { gen: myGen, heardAt: heardAt || performance.now(), sentAt: performance.now() };
  captionYou(text);
  captionJarvis("");
  $("receipts").textContent = "";
  setPhase("thinking");
  chime();
  chatAbort = new AbortController();
  let gotAny = false, quiet = false;
  replyText = "";
  const filler = FILLER_MS > 0 ? setTimeout(() => {
    if (!gotAny && myGen === gen) say(FILLERS[Math.floor(Math.random() * FILLERS.length)], myGen);
  }, FILLER_MS) : null;
  try {
    const r = await fetch("/api/chat", { method: "POST", signal: chatAbort.signal,
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, session: SESSION, addressed }) });
    if (!r.ok) throw new Error("server error " + r.status);
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const line = buf.slice(0, i).replace(/^data: /, "");
        buf = buf.slice(i + 2);
        if (!line.trim() || myGen !== gen) continue;
        const ev = JSON.parse(line);
        if (ev.type === "sentence" && /^\s*\[quiet\]\s*$/i.test(ev.text)) { rec("quiet", { why: "not meant for him" }); quiet = true; continue; }
        if (ev.type === "sentence") { rec("jarvis-said", { text: ev.text }); replyText += " " + ev.text; }
        if (ev.type === "action") rec("action", { tool: ev.tool, ok: ev.ok });
        if (ev.type === "error") rec("error", { message: ev.message });
        if (ev.type === "view") {  // MK XV: "pull up my money" - the screen flies in before he speaks
          rec("screen", { view: ev.view });
          if (window.V2) window.V2.go(ev.view, "voice");
        } else if (ev.type === "sentence") {
          if (!gotAny && timing && timing.gen === myGen) timing.brainAt = performance.now();
          gotAny = true;
          clearTimeout(filler);
          say(ev.text, myGen, true);
        } else if (ev.type === "action") {
          if (ev.tool === "show_screen" && ev.ok && window.V2) { rec("screen", { view: ev.result.screen }); window.V2.go(ev.result.screen, "voice"); }
          addReceipt(ev);
        } else if (ev.type === "error") {
          captionJarvis(ev.message);
          setPhase("error", "error");
          say(ev.message, myGen);
        } else if (ev.type === "done") {
          $("m-tokens").textContent = ev.usage.input + " / " + ev.usage.output;
          $("m-cache").textContent = ev.usage.cache_read + " read · " + (ev.usage.cache_write || 0) + " written";
          const u = ev.usage;
          rec("cost", { usd: (u.cost_usd ?? 0).toFixed(4), steps: u.steps || 1, fresh_in: u.input, cache_read: u.cache_read,
                        cache_write: u.cache_write || 0, out: u.output, standing: u.standing || "", tier: u.tier || "", skills: u.skills || "" });
          $("m-spend").textContent = "AI $" + ev.month_usd.toFixed(2) + " this month" + (ev.fast ? " · fast" : "");
          refreshPanels();
          if (window.V2) window.V2.refresh();
        }
      }
    }
  } catch (e) {
    clearTimeout(filler);
    if (e.name === "AbortError") return;
    captionJarvis("I can't reach my server, sir.");
    setPhase("error", "offline");
    return;
  }
  await playQueue;
  if (myGen !== gen) return;
  // conversation: keep listening for CONVO_MS after each answer; a line he stayed quiet on doesn't extend it
  if (quiet) { captionJarvis(""); awakeUntil = convoEnd; setPhase(Date.now() < awakeUntil ? "listening" : "idle"); }
  else { awakeUntil = endAfterReply ? 0 : Date.now() + CONVO_MS; convoEnd = awakeUntil; }
  rec("listen-after", { open_s: Math.max(0, Math.round((awakeUntil - Date.now()) / 1000)), why: quiet ? "stayed quiet" : endAfterReply ? "conversation ended" : "conversation" });
  if (awakeUntil > Date.now() && mode !== "wake") { recogWanted = true; startRecog(); }   // hands-free off: the mic stays on for the conversation
  afterTurn();
}

function afterTurn() {
  if (phase === "error") return;
  if (mode !== "wake" && !holding && Date.now() > awakeUntil && recogWanted) { recogWanted = false; if (recog) recog.stop(); }
  if (heldForLater && !endAfterReply) {
    const t = heldForLater; heldForLater = "";
    rec("sent", { text: t, waited_s: "held" });
    captionYou(t); $("caption-you").classList.add("sent");
    ask(t, performance.now());
    return;
  }
  heldForLater = "";
  if (endAfterReply) { awakeUntil = 0; endAfterReply = false; }
  if (mode === "wake") {
    const open = Date.now() < awakeUntil;
    setPhase(open ? "listening" : "idle", open ? "In conversation" : "say “Jarvis”");
  } else {
    const open = recogWanted && Date.now() < awakeUntil;
    setPhase(open ? "listening" : "idle", open ? "In conversation" : "hold to talk");
  }
}
// When a conversation goes quiet for 30 s, close it visibly (and in tap mode, turn the mic off).
setInterval(() => {
  if (Date.now() <= awakeUntil || (phase !== "listening" && phase !== "idle")) return;
  if (mode === "wake" && phase === "listening") setPhase("idle", "say “Jarvis”");
  if (mode === "tap" && recogWanted) { stopListening(); setPhase("idle", "tap the orb"); }
}, 1000);

// ---------- Whisper hearing (when set up): our own always-on mic + speech detection + Whisper ----------
// Behaves like the browser's SpeechRecognition (same start/stop/onresult), so all the listening logic is shared.
class WhisperRecognition {
  constructor() { this.results = []; this.active = false; }
  start() {
    this.active = true; this.results = [];
    WhisperRecognition.current = this;
    if (!WhisperRecognition.ready) WhisperRecognition.ready = WhisperRecognition.setup().catch((e) => {
      WhisperRecognition.ready = null; this.active = false;
      this.onerror && this.onerror({ error: e.name === "NotAllowedError" ? "not-allowed" : "audio-capture" });
    });
  }
  stop() { if (!this.active) return; this.active = false; this.onend && this.onend(); }
  static async setup() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true,
      autoGainControl: true, channelCount: 1 } });
    const ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
    await ctx.resume();
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(1024, 1, 1);  // 64 ms frames at 16 kHz
    src.connect(proc); proc.connect(ctx.destination);   // output stays silent; this just keeps it running
    let floor = 0.006, speaking = false, loud = 0, quiet = 0, pre = [], clip = [];
    proc.onaudioprocess = (e) => {
      const me = WhisperRecognition.current;
      const x = e.inputBuffer.getChannelData(0);
      let sum = 0; for (let i = 0; i < x.length; i++) sum += x[i] * x[i];
      const rms = Math.sqrt(sum / x.length), frame = new Float32Array(x);
      Orb.setMic(Math.min(1, Math.max(0, rms - floor * 1.5) * 14));  // the orb's ring moves with your voice
      if (!me || !me.active) { pre = []; clip = []; speaking = false; loud = 0; return; }
      if (!speaking) {
        floor = floor * 0.97 + Math.min(rms, 0.05) * 0.03;          // learns the room's background noise
        pre.push(frame); if (pre.length > 6) pre.shift();            // ~0.4 s before you start, so first words aren't clipped
        const busy = phase === "speaking";
        if (rms > Math.max(floor * (busy ? 5 : 3), busy ? 0.03 : 0.012)) {
          if (++loud >= 3) { speaking = true; clip = pre; pre = []; quiet = 0; showHearing("…"); lastHeardAt = performance.now(); }
        } else loud = 0;
      } else {
        clip.push(frame);
        quiet = rms < Math.max(floor * 2, 0.008) ? quiet + 1 : 0;
        if (quiet >= 11 || clip.length > 300) {                    // ~0.7 s of quiet ends it (or 19 s max)
          speaking = false; loud = 0;
          const c = clip; clip = [];
          if (c.length > 10) WhisperRecognition.send(me, c, ctx.sampleRate);
        }
      }
    };
  }
  static async send(me, frames, rate) {
    const n = frames.reduce((a, f) => a + f.length, 0), buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const w = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
    w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
    let o = 44; for (const f of frames) for (let i = 0; i < f.length; i++, o += 2) v.setInt16(o, Math.max(-1, Math.min(1, f[i])) * 0x7fff, true);
    try {
      const r = await (await fetch("/api/stt", { method: "POST", headers: { "Content-Type": "audio/wav" }, body: buf })).json();
      rec("whisper", { ok: r.ok, ms: r.ms, text: r.text || "", error: r.error || "" });
      if (!r.ok) { showHearing("", "hearing service error: " + r.error); return; }
      if (!r.text || !me.active) return;
      const result = [{ transcript: r.text }]; result.isFinal = true;
      me.results.push(result);
      me.onresult && me.onresult({ resultIndex: me.results.length - 1, results: me.results });
    } catch (e) { showHearing("", "couldn't reach the hearing service"); }
  }
}
let hearingMode = "browser";

// ---------- Listening ----------
function setupRecognition() {
  const SR = hearingMode === "whisper" ? WhisperRecognition : (window.SpeechRecognition || window.webkitSpeechRecognition);
  if (!SR) { $("d-mode").textContent = "No speech recognition — type instead"; return; }
  recog = new SR();
  recog.lang = "en-US";
  recog.continuous = true;
  recog.interimResults = true;

  // Everything heard since the last thing we sent, rebuilt from the browser's full result list each time,
  // so nothing is lost when the browser finalizes words a moment after we first see them.
  recog.onresult = (e) => {
    let text = "", anyInterim = false;
    for (let i = resultsBase; i < e.results.length; i++) {
      text += e.results[i][0].transcript + " ";
      if (!e.results[i].isFinal) anyInterim = true;
    }
    text = text.replace(/\s+/g, " ").trim();
    if (!text) return;
    if (!anyInterim) rec("heard", { text, phase, inConversation: inConversation() });
    lastHeardAt = performance.now();
    showHearing(text);

    let command = text;
    const wake = text.match(WAKE);
    const busy = phase === "speaking" || phase === "thinking";
    if (busy && phase === "thinking" && !STOP.test(text) && (wake || inConversation()) && !isEcho(text)) {
      // He's working (e.g. clearing 300 emails). Cutting in would abandon that, so hold what you said
      // and send it the moment he's done.
      if (anyInterim) return;
      resultsBase = e.results.length;
      const q = (wake ? text.slice(wake.index + wake[0].length) : text).trim();
      if (q) { heldForLater = q; rec("held", { text: q }); showHearing(text, "Got it. I'll answer that as soon as I finish this"); }
      return;
    }
    if (busy) {
      // His own voice can leak into the mic, so while he's busy only "Jarvis …" or a stop word count.
      if (wake) { interrupt(); command = text.slice(wake.index + wake[0].length); awakeUntil = Date.now() + FOLLOW_UP_MS; }
      else if (STOP.test(text)) { interrupt(); afterTurn(); resultsBase = e.results.length; return; }
      else if (inConversation() && !anyInterim && !isEcho(text)) {
        rec("cut-in", { text });
        interrupt();                         // you talked over him mid-conversation: he stops and listens
      } else {
        if (!anyInterim) { resultsBase = e.results.length; rec("ignored", { why: isEcho(text) ? "his own echo" : "he was talking", text });
          showHearing(text, isEcho(text) ? "" : "I'm still talking. Say “Jarvis” to cut in"); }
        return;
      }
    } else if (mode === "wake" && Date.now() > awakeUntil) {
      if (!wake) {                             // not for Jarvis: forget it once the browser has finalized it
        if (!anyInterim) { resultsBase = e.results.length; rec("ignored", { why: "no wake word", text }); showHearing(text, "say “Jarvis” first"); }
        return;
      }
      command = text.slice(wake.index + wake[0].length);
      awakeUntil = Date.now() + FOLLOW_UP_MS;
    } else if (wake) {
      command = text.slice(wake.index + wake[0].length);  // drop anything said before "Jarvis"
    }
    if (wake && !command.trim() && wake.index > 0) command = text.slice(0, wake.index);  // "…, Jarvis." at the end
    if (END_CONVO.test(text) && !command.trim()) command = text;  // "goodbye, Jarvis" still gets a reply, then ends
    awakeUntil = Math.max(awakeUntil, Date.now() + FOLLOW_UP_MS);  // you're talking: keep the conversation open
    setPhase("listening", "In conversation");
    captionYou(command);
    $("caption-you").classList.remove("sent");
    // The pause that truly ends your thought sends the whole combined sentence.
    clearTimeout(finishTimer);
    const resultsLen = e.results.length;
    if (holding) { holdPending = { command, resultsLen }; return; }   // hold to talk: it sends when you let go
    finishTimer = setTimeout(() => {
      resultsBase = resultsLen;
      const t = command.trim();
      if (!t) {                                                   // just "Jarvis": acknowledge instantly, then listen
        awakeUntil = Date.now() + FOLLOW_UP_MS;
        addressedNext = true;
        rec("wake-only", {});
        captionJarvis("Yes, sir?"); say("Yes, sir?");
        playQueue.then(() => { if (phase !== "thinking") setPhase("listening", "In conversation"); });
        return;
      }
      endAfterReply = END_CONVO.test(t);
      const forHim = !!wake || addressedNext;
      addressedNext = false;
      if (forHim) convoEnd = Date.now() + CONVO_MS;
      awakeUntil = 0;   // while he answers, only "Jarvis", "stop" or holding to talk can cut in (no side talk)
      rec("sent", { text: t, waited_s: ((performance.now() - lastHeardAt) / 1000).toFixed(2), with_name: forHim });
      if (forHim) $("caption-you").classList.add("sent");  // your words turn white: he's got them
      ask(t, lastHeardAt, forHim);
    }, anyInterim ? FINISH_MS : FINAL_MS);
  };
  recog.onend = () => { recogOn = false; resultsBase = 0; rec("mic-restart", {}); if (recogWanted) setTimeout(startRecog, 150); };
  recog.onerror = (e) => {
    rec("mic-error", { error: e.error });
    if (e.error === "network") showHearing("", "the hearing service is unreachable; check your internet");
    if (e.error === "audio-capture") showHearing("", "no microphone found");
    if (e.error === "not-allowed") { recogWanted = false; setPhase("error", "mic blocked"); captionJarvis("I need microphone permission, sir."); }
  };
}
function startRecog() {
  if (!recog || recogOn) return;
  try { recog.start(); recogOn = true; resultsBase = 0; } catch (_) {}
}
// A long job (a big email cleanup) must not use up the conversation window: it only counts down while he's free.
setInterval(() => {
  if ((phase === "thinking" || phase === "speaking") && awakeUntil > Date.now()) awakeUntil = Math.max(awakeUntil, Date.now() + FOLLOW_UP_MS);
}, 1000);
// Watchdog: browsers quietly stop listening now and then; restart if we should be listening.
setInterval(() => { if (recogWanted && !recogOn) startRecog(); }, 4000);

function inConversation() { return !endAfterReply && (mode === "wake" || recogWanted) && Date.now() < awakeUntil; }
// Is the mic just hearing Jarvis's own voice from the speakers? Compare with what he's saying right now.
function isEcho(text) {
  const norm = (t) => t.toLowerCase().replace(/(\d+)[:.](\d+)/g, "$1 $2").replace(/[^a-z0-9' ]/g, " ").split(/\s+/).filter(Boolean);
  const heard = norm(text);
  const his = norm($("caption-jarvis").textContent + " " + (window.__speaking || ""));
  if (!heard.length) return true;
  const hisSet = new Set(his);
  const shared = heard.filter((w) => hisSet.has(w)).length / heard.length;
  // Echo = (nearly) the same words he's saying. Your own short answers ("Thursday, 9 to 7", "yes") don't match.
  if (heard.length >= 3) return shared >= 0.7 && his.join(" ").includes(heard.slice(0, 3).join(" "));
  return shared === 1 && his.slice(-heard.length).join(" ") === heard.join(" ");
}

// ---------- Flight recorder: what the mic heard, what Jarvis did with it, and how long it took ----------
const FLIGHT = [];
const t0 = performance.now();
function rec(type, detail) {
  FLIGHT.push({ t: ((performance.now() - t0) / 1000).toFixed(1), type, ...detail });
  if (FLIGHT.length > 150) FLIGHT.shift();
}
function flightReport() {
  const lines = [`J.A.R.V.I.S. FLIGHT REPORT · ${document.getElementById("d-version").textContent} · ${new Date().toLocaleString()}`,
    `Device: ${navigator.userAgent}`, `Mode: ${mode} · hearing: ${recog ? hearingMode : "none"} · standalone app: ${isStandalone}`, ""];
  for (const f of FLIGHT) {
    const rest = Object.entries(f).filter(([k]) => k !== "t" && k !== "type").map(([k, v]) => `${k}=${typeof v === "string" ? JSON.stringify(v) : v}`).join(" ");
    lines.push(`[${f.t}s] ${f.type} ${rest}`);
  }
  return lines.join("\n");
}

// Shows what the mic is hearing (faint), so you always know whether he heard you.
let hearingTimer = null;
function showHearing(text, hint) {
  const el = $("hearing");
  el.textContent = "🎙 " + text.slice(-70) + (hint ? "  ·  " + hint : "");
  el.classList.add("on");
  clearTimeout(hearingTimer);
  hearingTimer = setTimeout(() => el.classList.remove("on"), hint ? 4000 : 2500);
}
function startListening() { recogWanted = true; startRecog(); heard = ""; awakeUntil = Date.now() + FOLLOW_UP_MS; setPhase("listening", "In conversation"); }
function stopListening() { recogWanted = mode === "wake"; if (!recogWanted && recog) recog.stop(); }

// ---------- Controls ----------
$("orb").addEventListener("click", () => {
  if (document.body.classList.contains("v2")) return;  // new look: the core is for turning and diving in; talk by "Jarvis" or hold to talk
  if (phase === "speaking" || phase === "thinking") { interrupt(); afterTurn(); return; }
  if (mode === "wake") { awakeUntil = Date.now() + FOLLOW_UP_MS; setPhase("listening"); return; }
  if (phase === "listening") { stopListening(); afterTurn(); } else startListening();
});

function setMode(m) {
  mode = m;
  try { localStorage.setItem("jarvis.mode", m); } catch (_) {}
  const b = $("wake-toggle");
  b.setAttribute("aria-pressed", m === "wake");
  b.textContent = m === "wake" ? "🎙 Hands-free: ON" : "🎙 Hands-free: OFF · hold to talk";
  b.title = m === "wake" ? "He listens for “Jarvis” (or hold to talk). Click to turn hands-free off." : "Only hold to talk. Click to turn hands-free back on (“Jarvis”).";
  $("d-mode").textContent = m === "wake" ? "“Jarvis” or hold to talk" : "Hold to talk";
  if (m === "wake") { recogWanted = true; startRecog(); setPhase("idle", "say “Jarvis”"); }
  else { recogWanted = false; if (recog) recog.stop(); setPhase("idle", "hold to talk"); }
}
$("wake-toggle").addEventListener("click", () => setMode(mode === "wake" ? "tap" : "wake"));

// ---------- Hold to talk: press and hold the mic button (or Space on a computer); let go and it sends ----------
function holdStart() {
  if (holding || !recog) return;
  holding = true; holdPending = null;
  clearTimeout(holdTimer); clearTimeout(finishTimer);
  if (phase === "speaking" || phase === "thinking") interrupt();   // holding to talk always gets his attention
  recogWanted = true; startRecog();
  awakeUntil = Date.now() + 10 * 60000;
  setPhase("listening", "Holding: speak");
  $("hold-talk").classList.add("on");
  rec("hold", { on: true });
}
function holdEnd() {
  if (!holding) return;
  holding = false;
  $("hold-talk").classList.remove("on");
  rec("hold", { on: false });
  // the last words take a moment to come back from the hearing service; then send everything you said
  holdTimer = setTimeout(() => {
    const p = holdPending; holdPending = null;
    const t = p ? p.command.trim() : "";
    if (t) {
      resultsBase = p.resultsLen;
      awakeUntil = 0; convoEnd = Date.now() + CONVO_MS;
      rec("sent", { text: t, waited_s: "hold" });
      captionYou(t); $("caption-you").classList.add("sent");
      ask(t, performance.now(), true);
    } else { awakeUntil = 0; afterTurn(); }
  }, hearingMode === "whisper" ? 1100 : 450);
}
$("hold-talk").addEventListener("pointerdown", (e) => { e.preventDefault(); holdStart(); });
for (const ev of ["pointerup", "pointercancel", "pointerleave"]) $("hold-talk").addEventListener(ev, holdEnd);
$("hold-talk").addEventListener("contextmenu", (e) => e.preventDefault());
const typing = (el) => el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
addEventListener("keydown", (e) => { if (e.code === "Space" && !e.repeat && !typing(document.activeElement)) { e.preventDefault(); holdStart(); } });
addEventListener("keyup", (e) => { if (e.code === "Space" && holding) { e.preventDefault(); holdEnd(); } });

$("type-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const t = $("type-input").value.trim();
  $("type-input").value = "";
  if (t) ask(t);
});

// ---------- Boot ----------
// Browsers block audio until you interact, so the greeting fires on the first tap.
async function boot() {
  // Browsers only allow the notification question during a tap, so it rides along with "Tap to wake".
  const permAsk = ("Notification" in window && "PushManager" in window && Notification.permission === "default")
    ? Notification.requestPermission() : null;
  $("boot").classList.add("hidden");
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  probeLocalVoice();  // laptop voice, if he set it up
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 512;
  analyser.connect(audioCtx.destination);
  meter();
  try { hearingMode = (await (await fetch("/api/health")).json()).hearing || "browser"; } catch (_) {}
  setupRecognition();
  $("hear-btn").hidden = hearingMode === "whisper";
  fetch("/api/timezone", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone }) }).catch(() => {});
  if (permAsk) permAsk.then(() => setupNotifications()).catch(() => {}); else setupNotifications().catch(() => {});
  refreshPanels();
  setInterval(refreshPanels, 30000);
  try {
    const h = await (await fetch("/api/health")).json();
    $("d-model").textContent = (h.brain_configured ? h.model : h.model + " (no key)") + (h.fast ? " · fast" : "");
    $("d-voice").textContent = (h.voice_loaded ? "Jarvis H · AI 2.5" : "not installed") + " · hearing: " + (h.hearing === "whisper" ? "Whisper" : "browser");
    $("d-version").textContent = (h.mark ? h.mark + " · " : "") + (h.version || "—");
    $("mark").textContent = h.mark || "";
    if (h.server && h.server.cpus) $("d-server").textContent = `${h.server.cpus} cores · voice test ${h.server.voice_benchmark_s} s`;
  } catch (_) { $("d-model").textContent = "server offline"; }
  captionJarvis("Hello, sir.");
  await say("Hello, sir.");
  let saved = "wake";
  try { saved = localStorage.getItem("jarvis.mode") || "wake"; } catch (_) {}
  setMode(recog ? saved : "tap");   // "Hey Jarvis" is on by default
}
$("boot").addEventListener("click", boot, { once: true });

// Show the Mark on the wake screen before the first tap.
fetch("/api/health").then((r) => r.json()).then((h) => {
  if (h.mark) { $("boot-mark").textContent = h.mark.replace("MK", "MARK"); $("mark").textContent = h.mark; }
}).catch(() => {});

// ---------- MK XV-b: Instagram & TikTok setup (read-only) ----------
const SOC_ROWS = [["ig", "business", "Cross Spur · Instagram"], ["ig", "personal", "Personal · Instagram"],
                  ["tt", "business", "Cross Spur · TikTok"], ["tt", "personal", "Personal · TikTok"]];
let SOC = null;
async function socRefresh() {
  try { SOC = await (await fetch("/api/socials")).json(); } catch (_) { return; }
  const any = SOC.accounts.length > 0;
  $("soc-btn").hidden = any;
  const base = location.origin + "/api/social/callback";
  $("soc-redirect").value = base;
  $("soc-ig-ok").textContent = SOC.apps.ig ? "✓ saved" : "";
  $("soc-tt-ok").textContent = SOC.apps.tt ? "✓ saved" : "";
  $("soc-accounts").innerHTML = SOC_ROWS.map(([p, o, label]) => {
    const c = SOC.accounts.find((a) => a.id === `${p}:${o}`);
    const ready = SOC.apps[p];
    const status = c ? (c.error ? `⚠ ${esc(c.error)}` : `✓ @${esc(c.username || "connected")}${c.followers != null ? " · " + c.followers.toLocaleString() + " followers" : ""}`)
      : ready ? "Not connected" : "Save the keys above first";
    return `<div class="soc-row"><div><b>${label}</b><div class="sub">${status}</div></div>` +
      (c ? `<button class="chip" data-soc-off="${p}:${o}">Disconnect</button>`
         : p === "ig" ? `<span class="soc-key"><input type="password" id="soc-key-${o}" placeholder="Paste key from Meta" autocomplete="off">` +
                        `<button class="chip" data-soc-key="${o}">Save key</button></span>`
         : `<a class="chip ${ready ? "" : "off"}" href="${ready ? `/api/social/connect?platform=${p}&owner=${o}` : "#"}">Connect</a>`) + `</div>`;
  }).join("");
  document.querySelectorAll("[data-soc-key]").forEach((b) => b.onclick = async () => {
    const o = b.dataset.socKey, inp = $(`soc-key-${o}`);
    b.disabled = true; $("soc-msg").textContent = "Checking the key with Instagram…";
    const r = await (await fetch("/api/social/token", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform: "ig", owner: o, token: inp.value.trim() }) })).json().catch(() => ({ ok: false, error: "Couldn't reach the server." }));
    inp.value = ""; b.disabled = false;
    $("soc-msg").textContent = r.ok ? `✓ Connected @${r.username}` + (r.warning ? ` (first check: ${r.warning})` : "") : "✗ " + r.error;
    socRefresh(); if (r.ok && window.V2) window.V2.refresh();
  });
  document.querySelectorAll("[data-soc-off]").forEach((b) => b.onclick = async () => {
    if (!confirm("Disconnect this account? J.A.R.V.I.S. stops reading it (its past numbers stay).")) return;
    await fetch("/api/social/disconnect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ account: b.dataset.socOff }) });
    socRefresh(); if (window.V2) window.V2.refresh();
  });
}
async function socSave(platform) {
  const id = $(`soc-${platform}-id`).value.trim(), secret = $(`soc-${platform}-secret`).value.trim();
  const r = await (await fetch("/api/social/app", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ platform, id, secret }) })).json().catch(() => ({ ok: false, error: "Couldn't reach the server." }));
  $(`soc-${platform}-ok`).textContent = r.ok ? "✓ saved" : "✗ " + r.error;
  if (r.ok) { $(`soc-${platform}-secret`).value = ""; socRefresh(); }
}
$("soc-ig-save").addEventListener("click", () => socSave("ig"));
$("soc-tt-save").addEventListener("click", () => socSave("tt"));
$("soc-copy").addEventListener("click", async () => { try { await navigator.clipboard.writeText($("soc-redirect").value); $("soc-copied").textContent = "Copied"; } catch (_) { $("soc-redirect").select(); } });
$("soc-btn").addEventListener("click", () => { $("soc-setup").hidden = false; socRefresh(); });
$("soc-close").addEventListener("click", () => { $("soc-setup").hidden = true; });
window.openSocials = () => { $("soc-setup").hidden = false; socRefresh(); };
// coming back from Instagram/TikTok's sign-in page
(function () {
  const q = new URLSearchParams(location.search);
  if (!q.get("social")) return;
  $("soc-msg").textContent = (q.get("social") === "ok" ? "✓ " : "✗ ") + (q.get("msg") || "");
  history.replaceState(null, "", location.pathname);
  // show the result once he's tapped to wake (the box must not sit on top of the wake screen)
  $("boot").addEventListener("click", () => setTimeout(() => { $("soc-setup").hidden = false; socRefresh(); }, 400), { once: true });
})();
socRefresh();
