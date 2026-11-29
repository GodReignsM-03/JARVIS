"""MK V: workouts, nutrition and the lean bulk. Everything logged by voice; numbers live in the database.
Calorie estimates from a spoken description are approximate and are always marked as estimates."""
from datetime import datetime, timedelta

from . import db

SCHEMA = """
CREATE TABLE IF NOT EXISTS weights (id INTEGER PRIMARY KEY, lb REAL NOT NULL, local_day TEXT NOT NULL, logged_utc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS workouts (id INTEGER PRIMARY KEY, local_day TEXT NOT NULL, exercise TEXT NOT NULL,
  sets INTEGER, reps INTEGER, weight_lb REAL, notes TEXT, logged_utc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS foods (id INTEGER PRIMARY KEY, local_day TEXT NOT NULL, description TEXT NOT NULL,
  kcal INTEGER NOT NULL, protein_g REAL NOT NULL, carbs_g REAL, fat_g REAL, estimated INTEGER NOT NULL, logged_utc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions_done (id INTEGER PRIMARY KEY, local_day TEXT NOT NULL, program_week INTEGER NOT NULL,
  day_number INTEGER NOT NULL, name TEXT, notes TEXT, logged_utc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS saved_meals (name TEXT PRIMARY KEY, description TEXT, kcal INTEGER NOT NULL, protein_g REAL NOT NULL,
  carbs_g REAL, fat_g REAL);
"""

DEFAULTS = {"water_goal_ml": "2200",  # Roadmap: at least half bodyweight in ounces (145 lb -> ~72 oz)
            "kcal_target": "2700", "protein_target_g": "150", "goal_weight_lb": "167", "weekly_gain_lb": "0.5",
            "start_weight_lb": "145"}


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)
    for k, v in DEFAULTS.items():
        if not db.get_setting(k):
            db.set_setting(k, v)


def _tools():
    from . import tools
    return tools


def _day() -> str:
    return datetime.now(_tools().tz()).strftime("%Y-%m-%d")


def _obj(props, required):
    return {"type": "object", "properties": props, "required": required, "additionalProperties": False}


# ---------- the Rookie's Roadmap ----------
import json as _json
from pathlib import Path as _Path

PROGRAM = _json.loads((_Path(__file__).parent / "programs" / "rookie_roadmap.json").read_text())


def _program_week() -> int | None:
    start = db.get_setting("program_start")
    if not start:
        return None
    days = (datetime.strptime(_day(), "%Y-%m-%d") - datetime.strptime(start, "%Y-%m-%d")).days
    return max(1, days // 7 + 1)


def _phase(week: int) -> dict | None:
    return next((p for p in PROGRAM["phases"] if p["weeks"][0] <= week <= p["weeks"][1]), None)


def _week_start() -> str:
    start = datetime.strptime(db.get_setting("program_start"), "%Y-%m-%d")
    return (start + timedelta(days=7 * (_program_week() - 1))).strftime("%Y-%m-%d")


def set_program_start(start_local_date: str) -> dict:
    """Day 1 of week 1, YYYY-MM-DD. Use a past date if he's already partway through."""
    datetime.strptime(start_local_date, "%Y-%m-%d")
    db.set_setting("program_start", start_local_date)
    db.log("program start", f"Rookie's Roadmap week 1 = {start_local_date}")
    return {"ok": True, **program_status()}


def program_status() -> dict:
    week = _program_week()
    if week is None:
        return {"ok": True, "started": False, "note": "No start date yet. Ask which date he started (or will start) week 1."}
    if week > 12:
        return {"ok": True, "started": True, "week": week, "finished": True, "note": "The 90 days are complete."}
    ph = _phase(week)
    with db.conn() as c:
        done = [r["day_number"] for r in c.execute(
            "SELECT day_number FROM sessions_done WHERE program_week=? ORDER BY id", (week,))]
    remaining = [d for d in ph["days"] if d["day"] not in done]
    nxt = remaining[0] if remaining else None
    return {"ok": True, "started": True, "week": week, "phase": f"Phase {ph['phase']}: {ph['name']}", "focus": ph["focus"],
            "sessions_this_week": f"{len(done)} of {ph['days_per_week']} done", "done_days": done,
            "next_session": nxt, "note": None if nxt else "All sessions done this week. Rest, recover, mobility."}


def complete_session(day_number: int, notes: str) -> dict:
    week = _program_week()
    if week is None or week > 12:
        return {"ok": False, "error": "The program start date isn't set (or the 90 days are over)."}
    ph = _phase(week)
    day = next((d for d in ph["days"] if d["day"] == day_number), None)
    if not day:
        return {"ok": False, "error": f"Phase {ph['phase']} has days 1 to {len(ph['days'])}."}
    with db.conn() as c:
        if c.execute("SELECT 1 FROM sessions_done WHERE program_week=? AND day_number=?", (week, day_number)).fetchone():
            return {**program_status(), "ok": True, "note": "already marked done this week"}
        c.execute("INSERT INTO sessions_done (local_day, program_week, day_number, name, notes, logged_utc) VALUES (?,?,?,?,?,?)",
                  (_day(), week, day_number, day["name"], notes, db.now_utc()))
    db.log("session done", f"Week {week}, Day {day_number}: {day['name']}")
    return {"ok": True, "completed": f"Week {week}, Day {day_number}: {day['name']}", **program_status()}


# ---------- weight ----------
def log_weight(lb: float) -> dict:
    if not 70 <= lb <= 400:
        return {"ok": False, "error": "That weight looks wrong."}
    with db.conn() as c:
        c.execute("INSERT INTO weights (lb, local_day, logged_utc) VALUES (?,?,?)", (lb, _day(), db.now_utc()))
    db.log("weight", f"{lb} lb")
    return {"ok": True, "lb": lb, **weight_trend()}


def weight_trend() -> dict:
    """Weekly averages for the last 5 weeks and the gain rate, compared with the lean-bulk target."""
    with db.conn() as c:
        rows = c.execute("SELECT lb, local_day FROM weights ORDER BY local_day").fetchall()
    target = float(db.get_setting("weekly_gain_lb", "0.5"))
    goal = float(db.get_setting("goal_weight_lb", "167"))
    if not rows:
        return {"ok": True, "weigh_ins": 0, "note": "No weigh-ins yet.", "goal_lb": goal}
    today = datetime.strptime(_day(), "%Y-%m-%d")
    weeks = []
    for w in range(5):
        lo, hi = today - timedelta(days=7 * (w + 1) - 1), today - timedelta(days=7 * w)
        vals = [r["lb"] for r in rows if lo <= datetime.strptime(r["local_day"], "%Y-%m-%d") <= hi]
        if vals:
            weeks.append({"weeks_ago": w, "avg_lb": round(sum(vals) / len(vals), 1), "weigh_ins": len(vals)})
    out = {"ok": True, "latest_lb": rows[-1]["lb"], "weekly_averages": weeks, "goal_lb": goal, "target_gain_per_week_lb": target}
    if len(weeks) >= 2:
        rate = round((weeks[0]["avg_lb"] - weeks[-1]["avg_lb"]) / weeks[-1]["weeks_ago"], 2)
        out["gain_per_week_lb"] = rate
        out["verdict"] = ("gaining too fast (likely extra fat): trim about 200 calories" if rate > target * 1.6 else
                          "gaining too slowly: add about 200 calories" if rate < target * 0.4 else "on track")
        if rate > 0:
            out["weeks_to_goal"] = round((goal - weeks[0]["avg_lb"]) / rate)
    return out


# ---------- workouts ----------
def log_workout(entries: list, notes: str) -> dict:
    if not entries:
        return {"ok": False, "error": "No exercises given."}
    now, day = db.now_utc(), _day()
    with db.conn() as c:
        for e in entries:
            c.execute("INSERT INTO workouts (local_day, exercise, sets, reps, weight_lb, notes, logged_utc) VALUES (?,?,?,?,?,?,?)",
                      (day, e["exercise"].strip().lower(), e["sets"], e["reps"], e["weight_lb"], notes, now))
    names = ", ".join(f"{e['exercise']} {e['sets']}x{e['reps']}" + (f" @ {e['weight_lb']:g}" if e["weight_lb"] else "")
                      for e in entries)
    db.log("workout", names)
    return {"ok": True, "logged": names, "progress": [exercise_progress(e["exercise"]) for e in entries]}


def exercise_progress(exercise: str) -> dict:
    """Best set per session for one lift; flags a stall when the last 3 sessions didn't beat the one before."""
    ex = exercise.strip().lower()
    with db.conn() as c:
        rows = c.execute("SELECT local_day, MAX(COALESCE(weight_lb,0) * (1 + reps / 30.0)) e1rm, MAX(weight_lb) top, MAX(reps) reps "
                         "FROM workouts WHERE exercise=? GROUP BY local_day ORDER BY local_day DESC LIMIT 6", (ex,)).fetchall()
    sessions = [{"day": r["local_day"], "top_lb": r["top"], "est_1rm": round(r["e1rm"] or 0)} for r in rows]
    stalled = len(sessions) >= 4 and max(s["est_1rm"] for s in sessions[:3]) <= sessions[3]["est_1rm"]
    return {"exercise": ex, "recent_sessions": sessions, "stalled": stalled}


# ---------- nutrition ----------
def log_food(description: str, kcal: int, protein_g: float, carbs_g: float, fat_g: float, estimated: bool) -> dict:
    if not 0 <= kcal <= 5000:
        return {"ok": False, "error": "Those calories look wrong."}
    with db.conn() as c:
        c.execute("INSERT INTO foods (local_day, description, kcal, protein_g, carbs_g, fat_g, estimated, logged_utc) "
                  "VALUES (?,?,?,?,?,?,?,?)", (_day(), description, kcal, protein_g, carbs_g, fat_g, int(estimated), db.now_utc()))
    db.log("food", f"{description}: {kcal} kcal, {protein_g:g} g protein" + (" (est.)" if estimated else ""))
    return {"ok": True, "description": description, "kcal": kcal, "protein_g": protein_g, "estimated": estimated,
            **nutrition_today()}


def save_meal(name: str, description: str, kcal: int, protein_g: float, carbs_g: float, fat_g: float) -> dict:
    with db.conn() as c:
        c.execute("INSERT INTO saved_meals (name, description, kcal, protein_g, carbs_g, fat_g) VALUES (?,?,?,?,?,?) "
                  "ON CONFLICT(name) DO UPDATE SET description=excluded.description, kcal=excluded.kcal, "
                  "protein_g=excluded.protein_g, carbs_g=excluded.carbs_g, fat_g=excluded.fat_g",
                  (name.strip().lower(), description, kcal, protein_g, carbs_g, fat_g))
    db.log("meal saved", f"{name}: {kcal} kcal, {protein_g:g} g protein")
    return {"ok": True, "name": name, "kcal": kcal, "protein_g": protein_g}


def log_saved_meal(name: str, servings: float) -> dict:
    with db.conn() as c:
        m = c.execute("SELECT * FROM saved_meals WHERE name=?", (name.strip().lower(),)).fetchone()
        names = [r["name"] for r in c.execute("SELECT name FROM saved_meals ORDER BY name")]
    if not m:
        return {"ok": False, "error": f"No saved meal called '{name}'. Saved meals: {', '.join(names) or 'none yet'}."}
    s = servings or 1
    return log_food(m["name"] + (f" x{s:g}" if s != 1 else ""), round(m["kcal"] * s), round(m["protein_g"] * s, 1),
                    round((m["carbs_g"] or 0) * s, 1), round((m["fat_g"] or 0) * s, 1), False)


def nutrition_today() -> dict:
    with db.conn() as c:
        r = c.execute("SELECT COALESCE(SUM(kcal),0) k, COALESCE(SUM(protein_g),0) p, COUNT(*) n, COALESCE(SUM(estimated),0) e "
                      "FROM foods WHERE local_day=?", (_day(),)).fetchone()
    kt, pt = int(db.get_setting("kcal_target", "2700")), float(db.get_setting("protein_target_g", "150"))
    return {"today_kcal": r["k"], "kcal_target": kt, "kcal_left": max(0, kt - r["k"]),
            "today_protein_g": round(r["p"]), "protein_target_g": pt, "protein_left_g": max(0, round(pt - r["p"])),
            "entries": r["n"], "estimated_entries": r["e"]}


def set_fitness_targets(kcal: int, protein_g: float, goal_weight_lb: float, weekly_gain_lb: float) -> dict:
    """0 means 'leave unchanged'."""
    for k, v in [("kcal_target", kcal), ("protein_target_g", protein_g), ("goal_weight_lb", goal_weight_lb),
                 ("weekly_gain_lb", weekly_gain_lb)]:
        if v:
            db.set_setting(k, str(v))
    db.log("fitness targets", f"{db.get_setting('kcal_target')} kcal, {db.get_setting('protein_target_g')} g protein, "
                              f"goal {db.get_setting('goal_weight_lb')} lb")
    return {"ok": True, **{k: db.get_setting(k) for k in DEFAULTS}}


def set_program(description: str) -> dict:
    db.set_setting("fitness_program", description[:3000])
    db.log("training program", description[:80])
    return {"ok": True, "saved": True}


def context_lines() -> list[str]:
    n = nutrition_today()
    t = weight_trend()
    lines = [f"Fuel today: {n['today_kcal']} of {n['kcal_target']} kcal, {n['today_protein_g']} of {n['protein_target_g']:g} g protein."]
    if t.get("latest_lb"):
        lines.append(f"Weight: latest {t['latest_lb']} lb, goal {t['goal_lb']:g} lb"
                     + (f", gaining {t['gain_per_week_lb']} lb/week ({t['verdict']})" if "verdict" in t else "") + ".")
    st = program_status()
    if not st.get("started"):
        lines.append("Training: Rookie's Roadmap loaded, start date not set yet (ask which date he started week 1).")
    elif st.get("finished"):
        lines.append("Training: the 90-day Rookie's Roadmap is complete.")
    else:
        nxt = st["next_session"]
        lines.append(f"Training: Rookie's Roadmap week {st['week']} of 12, {st['phase']}, {st['sessions_this_week']}; next: "
                     + (f"Day {nxt['day']} {nxt['name']}" if nxt else "rest/recovery") + ". Use program_status for the full session.")
    prog = db.get_setting("fitness_program")
    if prog:
        lines.append("Owner's own training notes: " + prog[:300])
    return lines


_entry = _obj({"exercise": {"type": "string"}, "sets": {"type": "integer"}, "reps": {"type": "integer"},
               "weight_lb": {"type": "number", "description": "0 for bodyweight"}}, ["exercise", "sets", "reps", "weight_lb"])

TOOLS = [
    {"name": "log_weight", "strict": True, "description": "Log a morning weigh-in in pounds. Returns the weekly trend.",
     "input_schema": _obj({"lb": {"type": "number"}}, ["lb"])},
    {"name": "weight_trend", "strict": True, "description": "Weekly average weight, gain rate vs the lean-bulk target, weeks to goal.",
     "input_schema": _obj({}, [])},
    {"name": "log_workout", "strict": True,
     "description": "Log exercises the owner did (e.g. 'bench 185, 3 sets of 8'). Use short consistent exercise names "
                    "(bench press, squat, deadlift, overhead press, pull up...). Returns progress and stall flags.",
     "input_schema": _obj({"entries": {"type": "array", "items": _entry}, "notes": {"type": "string"}}, ["entries", "notes"])},
    {"name": "exercise_progress", "strict": True, "description": "Recent sessions and stall check for one exercise.",
     "input_schema": _obj({"exercise": {"type": "string"}}, ["exercise"])},
    {"name": "log_food", "strict": True,
     "description": "Log food the owner ate. Estimate calories and macros from the description using typical portions, "
                    "set estimated=true, and say it's an estimate. If it matches a saved meal, use log_saved_meal instead.",
     "input_schema": _obj({"description": {"type": "string"}, "kcal": {"type": "integer"}, "protein_g": {"type": "number"},
                           "carbs_g": {"type": "number"}, "fat_g": {"type": "number"}, "estimated": {"type": "boolean"}},
                          ["description", "kcal", "protein_g", "carbs_g", "fat_g", "estimated"])},
    {"name": "save_meal", "strict": True,
     "description": "Save a meal the owner eats often ('my usual breakfast', 'my shake') with exact numbers from the owner or a label.",
     "input_schema": _obj({"name": {"type": "string"}, "description": {"type": "string"}, "kcal": {"type": "integer"},
                           "protein_g": {"type": "number"}, "carbs_g": {"type": "number"}, "fat_g": {"type": "number"}},
                          ["name", "description", "kcal", "protein_g", "carbs_g", "fat_g"])},
    {"name": "log_saved_meal", "strict": True, "description": "Log a saved meal by name (servings 1 if not said).",
     "input_schema": _obj({"name": {"type": "string"}, "servings": {"type": "number"}}, ["name", "servings"])},
    {"name": "nutrition_today", "strict": True, "description": "Today's calories and protein vs targets.",
     "input_schema": _obj({}, [])},
    {"name": "set_fitness_targets", "strict": True,
     "description": "Change daily calorie/protein targets, goal weight or weekly gain rate. Use 0 for anything unchanged.",
     "input_schema": _obj({"kcal": {"type": "integer"}, "protein_g": {"type": "number"}, "goal_weight_lb": {"type": "number"},
                           "weekly_gain_lb": {"type": "number"}}, ["kcal", "protein_g", "goal_weight_lb", "weekly_gain_lb"])},
    {"name": "program_status", "strict": True,
     "description": "Where he is in the Rookie's Roadmap (week, phase, sessions done this week) and the full next session "
                    "with every exercise. Use for 'what's my workout today'. Read the session briefly: name, main lifts, "
                    "and offer the full list on screen.",
     "input_schema": _obj({}, [])},
    {"name": "complete_session", "strict": True,
     "description": "Mark a Rookie's Roadmap session done (day number within the current phase), e.g. after 'I finished "
                    "today's workout'. If he gives weights, also log them with log_workout.",
     "input_schema": _obj({"day_number": {"type": "integer"}, "notes": {"type": "string"}}, ["day_number", "notes"])},
    {"name": "set_program_start", "strict": True,
     "description": "Set the date (YYYY-MM-DD) of week 1, day 1 of the Rookie's Roadmap. If he's already in week N, "
                    "use a date N-1 weeks back.",
     "input_schema": _obj({"start_local_date": {"type": "string"}}, ["start_local_date"])},
    {"name": "set_program", "strict": True,
     "description": "Save extra training notes in his words (e.g. which weekdays he trains, injuries, equipment). "
                    "The Rookie's Roadmap itself is already loaded. Replaces previous notes.",
     "input_schema": _obj({"description": {"type": "string"}}, ["description"])},
]
HANDLERS = {t["name"]: globals()[t["name"]] for t in TOOLS}
