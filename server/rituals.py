"""MK XI: Daily routines that stick - morning, evening, grooming, any routine he wants.
Each routine is an ordered checklist with a time window, the days it runs, a few CORE items that count for the
streak, and at most one nudge. "Today's one thing" (his daily intention) is set in the morning and checked at night.
(Chores that repeat every N days - laundry, haircut, nails - stay in the older log_routine tools.)"""
import json
from datetime import datetime, timedelta

from . import db

SCHEMA = """
CREATE TABLE IF NOT EXISTS daily_routines (name TEXT PRIMARY KEY, window_start TEXT, window_end TEXT, days TEXT,
  nudge_at TEXT, items_json TEXT NOT NULL, notes TEXT, active INTEGER DEFAULT 1, created_utc TEXT);
CREATE TABLE IF NOT EXISTS routine_checks (local_day TEXT NOT NULL, routine TEXT NOT NULL, item TEXT NOT NULL,
  done_utc TEXT NOT NULL, PRIMARY KEY (local_day, routine, item));
CREATE TABLE IF NOT EXISTS one_thing (local_day TEXT PRIMARY KEY, text TEXT NOT NULL, done INTEGER, set_utc TEXT, done_utc TEXT);
"""
DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
GLASS_ML = 300  # a glass of water ticked off in a routine also counts toward the day's water


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _obj(props, required):
    return {"type": "object", "properties": props, "required": required, "additionalProperties": False}


def _now():
    from . import tools
    return datetime.now(tools.tz())


def _day(d=None) -> str:
    return (d or _now()).strftime("%Y-%m-%d")


def _routines(active_only=True) -> list[dict]:
    with db.conn() as c:
        rows = c.execute("SELECT * FROM daily_routines" + (" WHERE active=1" if active_only else "") +
                         " ORDER BY window_start").fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["items"] = json.loads(d.pop("items_json"))
        d["days"] = (d["days"] or "daily").split(",")
        out.append(d)
    return out


def _find(name: str) -> dict | None:
    n = name.strip().lower()
    rs = _routines()
    return next((r for r in rs if r["name"].lower() == n), None) or next(
        (r for r in rs if n in r["name"].lower() or r["name"].lower() in n), None)


def _runs_on(r: dict, d: datetime) -> bool:
    return "daily" in r["days"] or DAYS[d.weekday()] in r["days"]


def _checked(day: str, routine: str) -> set:
    with db.conn() as c:
        return {x["item"] for x in c.execute("SELECT item FROM routine_checks WHERE local_day=? AND routine=?", (day, routine))}


def _core(r: dict) -> list[str]:
    return [i["name"] for i in r["items"] if i.get("core")]


def streak(r: dict) -> int:
    """Days in a row (only days the routine runs) with every core item done. Today counts once it's complete;
    an unfinished today doesn't break the streak until the day is over."""
    core = set(_core(r))
    if not core:
        return 0
    d, n = _now(), 0
    for back in range(0, 400):
        day = d - timedelta(days=back)
        if not _runs_on(r, day):
            continue
        done = core <= _checked(_day(day), r["name"])
        if done:
            n += 1
        elif back == 0:
            continue
        else:
            break
    return n


def _progress(r: dict, day: str | None = None) -> dict:
    day = day or _day()
    got = _checked(day, r["name"])
    core = _core(r)
    return {"routine": r["name"], "window": f"{r['window_start']}-{r['window_end']}",
            "done": [i["name"] for i in r["items"] if i["name"] in got],
            "open": [i["name"] for i in r["items"] if i["name"] not in got],
            "core_done": sum(1 for x in core if x in got), "core_total": len(core),
            "streak_days": streak(r)}


_STOP = {"the", "and", "with", "for", "you", "have", "if", "a", "an", "of", "my", "to", "in", "on", "at", "it", "sec", "min"}


def _words(text: str) -> list[str]:
    import re
    return [w for w in re.findall(r"[a-z0-9']+", text.lower()) if w not in _STOP]


def _short(name: str) -> str:
    return name.split("(")[0].strip()


def _match(r: dict, said: str) -> str | None:
    """Which checklist item does a spoken phrase mean? ('drank a glass of water' -> 'Glass of water (lemon...)')."""
    heard = set(_words(said))
    best, score = None, 0.0
    for it in r["items"]:
        words = _words(_short(it["name"]))
        if not words:
            continue
        hit = sum(1 for w in words if w in heard or (len(w) > 4 and any(h.startswith(w[:5]) for h in heard))) / len(words)
        if hit > score:
            best, score = it["name"], hit
    return best if score >= 0.5 else None


def is_early_work_day(d: datetime | None = None) -> dict:
    """Early work day = a calendar event with 'work' in it starting before 10 AM. Used to switch to the express plan."""
    from . import gcal
    d = d or _now()
    for e in gcal.week_events():
        try:
            start = datetime.fromisoformat(e["start_local"])
        except (KeyError, ValueError):
            continue
        if start.date() == d.date() and "work" in e["title"].lower() and start.hour < 10:
            return {"early": True, "work_starts": start.strftime("%I:%M %p").lstrip("0")}
    return {"early": False}


# ---------- tools ----------
def routine_plan_set(name: str, window_start: str, window_end: str, days: str, nudge_at: str, items: list, notes: str) -> dict:
    clean = []
    for it in items:
        nm = str(it.get("name", "")).strip()
        if nm:
            clean.append({"name": nm[:60], "core": bool(it.get("core")), "block": str(it.get("block", ""))[:30],
                          "time": str(it.get("time", ""))[:20]})
    if not clean:
        return {"ok": False, "error": "A routine needs at least one item."}
    if sum(1 for i in clean if i["core"]) > 6:
        return {"ok": False, "error": "Keep the core (streak) items to 6 or fewer, so the routine sticks. Make the rest bonus."}
    d = ",".join(x for x in (days or "daily").lower().replace(" ", "").split(",") if x in DAYS + ["daily"]) or "daily"
    with db.conn() as c:
        c.execute("INSERT INTO daily_routines (name, window_start, window_end, days, nudge_at, items_json, notes, active, created_utc) "
                  "VALUES (?,?,?,?,?,?,?,1,?) ON CONFLICT(name) DO UPDATE SET window_start=excluded.window_start, "
                  "window_end=excluded.window_end, days=excluded.days, nudge_at=excluded.nudge_at, items_json=excluded.items_json, "
                  "notes=excluded.notes, active=1",
                  (name.strip()[:40], window_start, window_end, d, nudge_at or "", json.dumps(clean), notes[:600], db.now_utc()))
    db.log("routine saved", f"{name}: {len(clean)} items, {sum(1 for i in clean if i['core'])} core")
    return {"ok": True, "routine": name.strip(), "items": len(clean), "core": [i["name"] for i in clean if i["core"]],
            "window": f"{window_start}-{window_end}", "days": d, "nudge_at": nudge_at or None}


def routine_plan_remove(name: str) -> dict:
    r = _find(name)
    if not r:
        return {"ok": False, "error": f"No routine called {name}."}
    with db.conn() as c:
        c.execute("UPDATE daily_routines SET active=0 WHERE name=?", (r["name"],))
    db.log("routine removed", r["name"])
    return {"ok": True, "removed": r["name"]}


def routine_check(routine: str, items: list) -> dict:
    """Tick off items by what he said. Water items also count toward the day's water."""
    r = _find(routine) if routine else None
    candidates = [r] if r else [x for x in _routines() if _runs_on(x, _now())]
    day, done, unknown, water_ml = _day(), [], [], 0
    for said in items:
        hit = None
        for cand in candidates:
            m = _match(cand, str(said))
            if m:
                hit = (cand, m)
                break
        if not hit:
            unknown.append(str(said))
            continue
        cand, item = hit
        with db.conn() as c:
            new = c.execute("INSERT OR IGNORE INTO routine_checks VALUES (?,?,?,?)", (day, cand["name"], item, db.now_utc())).rowcount
        done.append(f"{cand['name']}: {item}")
        if new and "water" in item.lower():
            water_ml += GLASS_ML
    if water_ml:
        from . import tools
        tools.log_water(water_ml)
    if done:
        db.log("routine check", "; ".join(done)[:120])
    touched = [x for x in candidates if any(d.startswith(x["name"] + ":") for d in done)]
    progress = [_progress(x) for x in touched]
    out = {"ok": bool(done), "checked": done, "not_matched": unknown, "progress": progress}
    if water_ml:
        out["water_logged_ml"] = water_ml
    if not done:
        out["error"] = "Couldn't match that to a routine item. Items: " + "; ".join(
            f"{x['name']}: " + ", ".join(i["name"] for i in x["items"]) for x in candidates)
    return out


def auto_wake() -> None:
    """His first words to Jarvis inside the first 15 minutes of a routine's window tick its 'up at' item: talking to
    Jarvis at 5:03 is the proof he's up."""
    now = _now()
    for r in _routines():
        if not _runs_on(r, now):
            continue
        start = now.replace(hour=int(r["window_start"][:2]), minute=int(r["window_start"][3:5]), second=0, microsecond=0)
        if start - timedelta(minutes=30) <= now <= start + timedelta(minutes=15):
            for it in r["items"]:
                if it["name"].lower().startswith(("up at", "up by", "wake")):
                    with db.conn() as c:
                        c.execute("INSERT OR IGNORE INTO routine_checks VALUES (?,?,?,?)", (_day(), r["name"], it["name"], db.now_utc()))


def routine_today() -> dict:
    """Every routine today: what's done, what's open, streaks, the express plan on early work days, today's one thing."""
    now = _now()
    rs = [x for x in _routines() if _runs_on(x, now)]
    return {"ok": True, "now": now.strftime("%I:%M %p").lstrip("0"), "early_work_day": is_early_work_day(now),
            "routines": [{**_progress(x), "items": x["items"], "notes": x["notes"]} for x in rs],
            "one_thing": one_thing_status()}


def one_thing_set(text: str) -> dict:
    with db.conn() as c:
        c.execute("INSERT INTO one_thing (local_day, text, done, set_utc) VALUES (?,?,NULL,?) ON CONFLICT(local_day) "
                  "DO UPDATE SET text=excluded.text, set_utc=excluded.set_utc", (_day(), text.strip()[:200], db.now_utc()))
    db.log("one thing", text[:80])
    # Saying it out loud IS the journaling/goals item: tick it if a routine has one.
    for r in _routines():
        for it in r["items"]:
            if any(k in it["name"].lower() for k in ("one thing", "journal", "goal", "intention")):
                with db.conn() as c:
                    c.execute("INSERT OR IGNORE INTO routine_checks VALUES (?,?,?,?)", (_day(), r["name"], it["name"], db.now_utc()))
    return {"ok": True, "one_thing": text.strip()}


def one_thing_done(done: bool) -> dict:
    with db.conn() as c:
        n = c.execute("UPDATE one_thing SET done=?, done_utc=? WHERE local_day=?", (1 if done else 0, db.now_utc(), _day())).rowcount
    if not n:
        return {"ok": False, "error": "No one thing was set today."}
    db.log("one thing " + ("done" if done else "missed"), "")
    return {"ok": True, "done": done, "week": week_one_things()}


def one_thing_status() -> dict | None:
    with db.conn() as c:
        r = c.execute("SELECT * FROM one_thing WHERE local_day=?", (_day(),)).fetchone()
    return {"text": r["text"], "done": None if r["done"] is None else bool(r["done"])} if r else None


def week_one_things() -> list[dict]:
    lo = _day(_now() - timedelta(days=7))
    with db.conn() as c:
        rows = c.execute("SELECT * FROM one_thing WHERE local_day>? ORDER BY local_day", (lo,)).fetchall()
    return [{"day": x["local_day"], "text": x["text"], "done": None if x["done"] is None else bool(x["done"])} for x in rows]


def week_report() -> dict:
    """For the Sunday check-in: per routine, days complete out of days it ran, and which items get skipped most."""
    now = _now()
    out = []
    for r in _routines():
        since = (r.get("created_utc") or "")[:10]  # don't count days before the routine existed
        ran = [now - timedelta(days=i) for i in range(1, 8)
               if _runs_on(r, now - timedelta(days=i)) and _day(now - timedelta(days=i)) >= since]
        core = set(_core(r))
        complete, skips = 0, {}
        for d in ran:
            got = _checked(_day(d), r["name"])
            complete += 1 if core and core <= got else 0
            for it in r["items"]:
                if it["name"] not in got:
                    skips[it["name"]] = skips.get(it["name"], 0) + 1
        out.append({"routine": r["name"], "core_complete_days": complete, "days_scheduled": len(ran),
                    "most_skipped": sorted(skips.items(), key=lambda kv: -kv[1])[:3], "streak_days": streak(r)})
    return {"routines": out, "one_things": week_one_things()}


TOOLS = [
    {"name": "routine_plan_set", "strict": True,
     "description": "Create or replace a DAILY routine (morning, evening, grooming...): ordered items with block names and "
                    "times, which items are core (count for the streak, max 6), the time window (HH:MM 24h), days "
                    "('daily' or e.g. 'mon,tue,wed'), one nudge time (HH:MM, or '' for none), and notes (e.g. the express "
                    "plan for early work days). Read the plan back and get his yes before saving.",
     "input_schema": _obj({"name": {"type": "string"}, "window_start": {"type": "string"}, "window_end": {"type": "string"},
                           "days": {"type": "string"}, "nudge_at": {"type": "string"},
                           "items": {"type": "array", "items": _obj({"name": {"type": "string"}, "core": {"type": "boolean"},
                                                                       "block": {"type": "string"}, "time": {"type": "string"}},
                                                                      ["name", "core", "block", "time"])},
                           "notes": {"type": "string"}},
                          ["name", "window_start", "window_end", "days", "nudge_at", "items", "notes"])},
    {"name": "routine_plan_remove", "strict": True, "description": "Stop a daily routine.",
     "input_schema": _obj({"name": {"type": "string"}}, ["name"])},
    {"name": "routine_check", "strict": True,
     "description": "Tick off daily-routine items he says he did, in his words ('took out Lady May', 'made my bed', "
                    "'had my water'). routine = routine name, or '' to match across today's routines. A water item also "
                    "logs a glass of water (don't call log_water for it).",
     "input_schema": _obj({"routine": {"type": "string"}, "items": {"type": "array", "items": {"type": "string"}}},
                          ["routine", "items"])},
    {"name": "routine_today", "strict": True,
     "description": "Today's routines: done/open items, core progress, streaks, notes, whether it's an early work day "
                    "(use the express plan), and today's one thing.",
     "input_schema": _obj({}, [])},
    {"name": "one_thing_set", "strict": True,
     "description": "Save today's one thing: the one deliberate step toward his own future he commits to today.",
     "input_schema": _obj({"text": {"type": "string"}}, ["text"])},
    {"name": "one_thing_done", "strict": True, "description": "Record whether he did today's one thing.",
     "input_schema": _obj({"done": {"type": "boolean"}}, ["done"])},
]
HANDLERS = {t["name"]: globals()[t["name"]] for t in TOOLS}

GUIDE = """
## Routines (daily): becoming a man of intention
- He's building morning, evening and grooming routines to live with intention and build his way out of the 9 to 5.
  Be his coach: warm, direct, proud of real wins, honest about misses. Never nag, never shame.
- "Morning, Jarvis" or his first words of the day: greet, say what's already done (call routine_today), name the next
  item, and if today's one thing isn't set, ask: "What's today's one thing, sir?"
- When he says he did things, call routine_check with his words, then confirm in one line with what's next.
- Early work day (routine_today says early_work_day): use the routine's notes for the express plan. The gym stays in;
  the plan just gets tighter. Say the adjusted times once, briefly.
- Building or changing a routine: help him shape it (short core, the rest bonus; stack new habits onto existing ones,
  like the bed right after Lady May), read it back, and save with routine_plan_set only after his yes.
- Evening: ask whether he did today's one thing, record it with one_thing_done, and point him to wind down for 5 AM.
- Sunday check-in: weekly_review includes routines and the week's one things; say the completion honestly and suggest
  one small adjustment for the item he skips most.
"""


# ---------- screen, context, nudges ----------
def dashboard() -> dict | None:
    """The routine to show now: the one whose window we're in, else the next one today, else none."""
    now = _now()
    hm = now.strftime("%H:%M")
    rs = [x for x in _routines() if _runs_on(x, now)]
    cur = next((x for x in rs if x["window_start"] <= hm <= x["window_end"]), None) or next(
        (x for x in rs if x["window_start"] > hm), None)
    ot = one_thing_status()
    if not cur and not ot:
        return None
    out = {"one_thing": ot}
    if cur:
        p = _progress(cur)
        out.update(name=cur["name"], window=p["window"], core_done=p["core_done"], core_total=p["core_total"],
                   streak=p["streak_days"], next=(p["open"][0] if p["open"] else None),
                   done=len(p["done"]), total=len(cur["items"]), active=cur["window_start"] <= hm <= cur["window_end"])
    return out


def standing_lines() -> list[str]:
    """Routine definitions (rarely change): kept in the cached part of the prompt."""
    out = []
    for r in _routines():
        items = "; ".join(f"{i['name']}{' [core]' if i['core'] else ''}{' @' + i['time'] if i['time'] else ''}" for i in r["items"])
        out.append(f"Daily routine '{r['name']}' {r['window_start']}-{r['window_end']} ({','.join(r['days'])}): {items}."
                   + (f" Notes: {r['notes']}" if r["notes"] else ""))
    return out


def context_line() -> str | None:
    now = _now()
    bits = []
    for r in _routines():
        if _runs_on(r, now):
            p = _progress(r)
            bits.append(f"{r['name']} {p['core_done']}/{p['core_total']} core, {len(p['done'])}/{len(r['items'])} total, "
                        f"streak {p['streak_days']}")
    ot = one_thing_status()
    line = ("Routines today: " + "; ".join(bits) + ".") if bits else ""
    if ot:
        line += f" Today's one thing: {ot['text']} ({'done' if ot['done'] else 'not done yet' if ot['done'] is None else 'missed'})."
    return line.strip() or None


def nudges() -> list[str]:
    """At most one nudge per routine per day (at its nudge time, only if core items are still open), plus the 8 PM
    one-thing check. Numbers only, no AI: can't invent."""
    now = _now()
    hm, day, out = now.strftime("%H:%M"), _day(), []
    if db.get_setting("nudge_routines", "on") != "on":
        return out
    for r in _routines():
        if not r["nudge_at"] or not _runs_on(r, now) or hm < r["nudge_at"] or hm > r["window_end"]:
            continue
        key = f"rnudge_{r['name']}_{day}"
        if db.get_setting(key) == "sent":
            continue
        db.set_setting(key, "sent")
        p = _progress(r)
        open_core = [x for x in _core(r) if x in p["open"]]
        if open_core:
            out.append(f"{r['name']}, sir: {', '.join(_short(x) for x in open_core[:3])} still open." +
                       (f" {p['streak_days']}-day streak on the line." if p["streak_days"] else ""))
    ot = one_thing_status()
    if ot and ot["done"] is None and hm >= "20:00" and db.get_setting(f"onething_ask_{day}") != "sent":
        db.set_setting(f"onething_ask_{day}", "sent")
        out.append(f"Did you get today's one thing done, sir? “{ot['text']}”")
    return out
