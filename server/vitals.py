"""MK XV: his system vitals - the six numbers that show whether he's becoming the man he described, each with a trend.
Built only from his own data (no AI, can't invent). A tile with no new data for 7 days is marked stale, never shown as current."""
import re
from datetime import datetime, timedelta, timezone

from . import db

STALE_DAYS = 7


def _now():
    from . import tools
    return datetime.now(tools.tz())


def _days(n: int) -> list[str]:
    """The last n local days, oldest first, ending today."""
    t = _now().date()
    return [(t - timedelta(days=i)).isoformat() for i in range(n - 1, -1, -1)]


def _age_days(day: str | None) -> int | None:
    if not day:
        return None
    return (_now().date() - datetime.strptime(day, "%Y-%m-%d").date()).days


def _stale(day: str | None) -> bool:
    a = _age_days(day)
    return a is None or a > STALE_DAYS


# ---------- 1. weight toward the goal ----------
def weight() -> dict:
    goal = float(db.get_setting("goal_weight_lb", "170"))
    with db.conn() as c:
        rows = c.execute("SELECT lb, local_day FROM weights ORDER BY local_day, id").fetchall()
    if not rows:
        return {"key": "weight", "title": "Weight", "empty": "Tell J.A.R.V.I.S. your weight to start this line.", "goal": goal}
    last = {r["local_day"]: r["lb"] for r in rows}          # the day's last weigh-in
    days = _days(30)
    series, carry = [], None
    for d in days:
        if d in last:
            carry = last[d]
        series.append(carry)
    latest_day = rows[-1]["local_day"]
    now = rows[-1]["lb"]
    week_ago = [r["lb"] for r in rows if _age_days(r["local_day"]) is not None and 6 <= _age_days(r["local_day"]) <= 13]
    first = next((v for v in series if v is not None), now)
    change_7 = round(now - (sum(week_ago) / len(week_ago)), 1) if week_ago else None
    start = float(db.get_setting("start_weight_lb", "145"))
    pct = max(0, min(100, round(100 * (now - start) / (goal - start)))) if goal > start else 100
    return {"key": "weight", "title": "Weight", "value": f"{now:g}", "unit": "lb", "goal": goal, "pct": pct,
            "change": change_7, "change_label": (f"{change_7:+g} lb / wk" if change_7 is not None else
                                                f"{now - first:+.1f} lb in 30 days"),
            "sub": f"{max(0, goal - now):g} lb to {goal:g}", "series": series, "as_of": latest_day,
            "stale": _stale(latest_day)}


# ---------- 2. training sessions this week ----------
def _trained_days() -> set:
    with db.conn() as c:
        a = {r["local_day"] for r in c.execute("SELECT DISTINCT local_day FROM sessions_done")}
        b = {r["local_day"] for r in c.execute("SELECT DISTINCT local_day FROM workouts")}
    return a | b


def training() -> dict:
    from . import fitness
    plan = fitness._plan()
    planned = len(plan["days"]) if plan else 5
    trained = _trained_days()
    today = _now().date()
    monday = today - timedelta(days=today.weekday())
    weeks = []
    for w in range(3, -1, -1):  # last 4 weeks, oldest first
        lo = monday - timedelta(days=7 * w)
        weeks.append(sum(1 for i in range(7) if (lo + timedelta(days=i)).isoformat() in trained))
    this = weeks[-1]
    days = [(monday + timedelta(days=i)) for i in range(7)]
    week_dots = [{"d": "MTWTFSS"[i], "done": d.isoformat() in trained, "planned": bool(plan) and fitness.WEEKDAYS[i] in plan["days"],
                  "future": d > today} for i, d in enumerate(days)]
    latest = max(trained) if trained else None
    return {"key": "training", "title": "Training", "value": str(this), "unit": f"of {planned}", "pct": round(100 * min(1, this / planned)),
            "sub": (plan["name"] if plan else "No plan yet") + " · this week", "weeks": weeks, "week_dots": week_dots,
            "change_label": f"last week {weeks[-2]}", "as_of": latest, "stale": _stale(latest)}


# ---------- 3. protein days hit ----------
def protein() -> dict:
    target = float(db.get_setting("protein_target_g", "150"))
    days = _days(7)
    with db.conn() as c:
        rows = {r["local_day"]: r["p"] for r in c.execute(
            "SELECT local_day, SUM(protein_g) p FROM foods WHERE local_day >= ? GROUP BY local_day", (days[0],))}
        latest = c.execute("SELECT MAX(local_day) d FROM foods").fetchone()["d"]
    bars = [{"day": d, "g": round(rows.get(d, 0)), "hit": rows.get(d, 0) >= target * 0.95} for d in days]
    hit = sum(1 for b in bars[:-1] if b["hit"]) + (1 if bars[-1]["hit"] else 0)
    return {"key": "protein", "title": "Protein", "value": str(hit), "unit": "of 7 days", "target": target,
            "pct": round(100 * hit / 7), "bars": bars, "sub": f"target {target:g} g a day",
            "change_label": f"today {bars[-1]['g']} g", "as_of": latest, "stale": _stale(latest)}


# ---------- 4 & 5. morning routine, prayer & Bible ----------
def _morning():
    from . import rituals
    rs = rituals._routines()
    return next((r for r in rs if "morning" in r["name"].lower()), rs[0] if rs else None)


_FAITH = re.compile(r"\b(pray|prayer|bible|scripture|devotion|worship)", re.I)


def _item_days(r: dict, items: set, n: int) -> list[dict]:
    """For each of the last n days: did he do all of these items (only days the routine runs count)."""
    from . import rituals
    out = []
    for d in _days(n):
        dt = datetime.strptime(d, "%Y-%m-%d")
        runs = rituals._runs_on(r, dt)
        got = rituals._checked(d, r["name"]) if runs else set()
        out.append({"day": d, "runs": runs, "done": runs and bool(items) and items <= got})
    return out


def _streak(dots: list[dict]) -> int:
    n = 0
    for i, x in enumerate(reversed(dots)):
        if not x["runs"]:
            continue
        if x["done"]:
            n += 1
        elif i == 0:   # today not finished yet doesn't break it
            continue
        else:
            break
    return n


def _last_done(dots):
    return next((x["day"] for x in reversed(dots) if x["done"]), None)


def routine() -> dict:
    from . import rituals
    r = _morning()
    if not r:
        return {"key": "routine", "title": "Morning routine", "empty": "No routine set up yet."}
    core = set(rituals._core(r)) or {i["name"] for i in r["items"]}
    dots = _item_days(r, core, 14)
    ran = [x for x in dots if x["runs"]]
    rate = round(100 * sum(x["done"] for x in ran) / len(ran)) if ran else 0
    p = rituals._progress(r)
    return {"key": "routine", "title": r["name"], "value": str(rituals.streak(r)), "unit": "day streak", "pct": rate,
            "dots": dots, "sub": f"{rate}% of the last 14 days", "change_label": f"today {p['core_done']}/{p['core_total']} core",
            "as_of": _last_done(dots), "stale": False}


def faith() -> dict:
    r = _morning()
    items = {i["name"] for i in (r["items"] if r else []) if _FAITH.search(i["name"])}
    if not items:
        return {"key": "faith", "title": "Prayer & Bible", "empty": "Add prayer and Bible to a routine to track it."}
    dots = _item_days(r, items, 14)
    # one ticked item counts: prayer at church still counts on days he skips reading at home
    from . import rituals
    for x in dots:
        if x["runs"]:
            x["done"] = bool(items & rituals._checked(x["day"], r["name"]))
    ran = [x for x in dots if x["runs"]]
    rate = round(100 * sum(x["done"] for x in ran) / len(ran)) if ran else 0
    return {"key": "faith", "title": "Prayer & Bible", "value": str(_streak(dots)), "unit": "day streak", "pct": rate,
            "dots": dots, "sub": f"{rate}% of the last 14 days", "change_label": "today ✓" if dots[-1]["done"] else "not yet today",
            "as_of": _last_done(dots), "stale": False}


# ---------- 6. money ----------
def money() -> dict:
    from . import money as m
    if not m.connected():
        return {"key": "money", "title": "Money", "empty": "Bank not connected."}
    acc = m.accounts()
    spend_ids = [a["id"] for a in acc if not m.is_investment(a) and (a["balance"] or 0) >= 0]
    now_total = sum(m._spendable(a) for a in acc)
    # Past balances, rebuilt backwards from today's balance and the posted transactions (approximate: pending charges
    # and transfers between his own accounts can make a day look a little off).
    days = _days(30)
    tz = _now().tzinfo
    with db.conn() as c:
        q = ",".join("?" * len(spend_ids)) or "''"
        tx = c.execute(f"SELECT posted, amount FROM money_tx WHERE pending=0 AND account_id IN ({q})", spend_ids).fetchall()
    series = []
    for d in days:
        end = datetime.strptime(d, "%Y-%m-%d").replace(tzinfo=tz) + timedelta(days=1)
        later = sum(t["amount"] for t in tx if t["posted"] >= end.timestamp())
        series.append(round(max(0.0, now_total - later), 2))
    series[-1] = round(now_total, 2)
    p = m.payday()
    to_pay = None
    if p.get("known"):
        to_pay = (datetime.strptime(p["next_date"], "%Y-%m-%d").date() - _now().date()).days
    bills = m.bills_due(within_days=7)
    newest = max((a["balance_date"] or 0) for a in acc) if acc else 0
    as_of = datetime.fromtimestamp(newest, tz).date().isoformat() if newest else None
    return {"key": "money", "title": "Money", "value": f"${now_total:,.0f}", "unit": "spendable", "series": series,
            "sub": ("payday " + ("today" if to_pay == 0 else f"in {to_pay} day{'s' * (to_pay != 1)}") if to_pay is not None
                    else "payday not known yet"),
            "change": round(now_total - series[-8], 2) if len(series) >= 8 else None,
            "change_label": ((f"+${now_total - series[-8]:,.0f}" if now_total >= series[-8] else f"-${series[-8] - now_total:,.0f}") + " / wk"
                             if len(series) >= 8 else ""),
            "bills_soon": bills[:3], "approx": True, "as_of": as_of, "stale": _stale(as_of)}


def ai_spend() -> dict:
    from . import spend
    used = spend.month_to_date()
    cap = spend.CAP
    return {"used": round(used, 2), "cap": cap, "pct": round(100 * min(1, used / cap)) if cap else 0}


def directives() -> list[str]:
    from . import weekly
    try:
        return weekly.current_priorities()[:3]
    except Exception:
        return []


def all_vitals() -> dict:
    tiles = []
    for f in (weight, training, protein, routine, faith, money):
        try:
            tiles.append(f())
        except Exception as e:  # one broken tile must never take down the panel
            tiles.append({"key": f.__name__, "title": f.__name__.title(), "empty": f"Couldn't read this ({type(e).__name__})."})
    return {"tiles": tiles, "ai": ai_spend(), "directives": directives(),
            "updated": datetime.now(timezone.utc).isoformat(timespec="seconds")}


def spoken() -> str:
    """One short sentence a person would say, built from the numbers (tier 1: no AI)."""
    v = {t["key"]: t for t in all_vitals()["tiles"]}
    bits, weak = [], []
    w = v.get("weight", {})
    if w.get("value"):
        ch = w.get("change")
        bits.append(f"you're at {w['value']} pounds" + ("" if ch is None else ", level this week" if ch == 0 else
                                                        f", {'up' if ch > 0 else 'down'} {abs(ch):g} this week"))
    t = v.get("training", {})
    if t.get("value"):
        bits.append(f"{t['value']} {t['unit']} sessions this week")
    r = v.get("routine", {})
    if r.get("value"):
        bits.append(f"morning routine streak at {r['value']}")
    f = v.get("faith", {})
    if f.get("value") and f["value"] != "0":
        bits.append(f"prayer streak at {f['value']}")
    p = v.get("protein", {})
    if p.get("value") is not None and p.get("value") != "" and int(p["value"]) <= 3:
        weak.append(f"protein is the weak spot, {p['value']} of 7 days")
    stale = [x["title"].lower() for x in v.values() if x.get("stale") and not x.get("empty")]
    s = ("Sir, " + ", ".join(bits) + "." if bits else "Sir, there isn't enough logged yet to read your vitals.")
    if weak:
        s += " " + weak[0][0].upper() + weak[0][1:] + "."
    if stale:
        s += f" Your {stale[0]} numbers are over a week old."
    return s


# ---------- screens he can ask J.A.R.V.I.S. to pull up (MK XV) ----------
SCREENS = {
    "command": "the Command screen: the core, today, routine, the headline vitals",
    "vitals": "his six vitals with trends, directives and AI spend",
    "money": "spendable money, the 30-day line, payday and bills",
    "training": "today's session, the week's training, weight line, fuel and water",
    "routines": "routines, streaks, today's one thing, overdue items",
    "business": "Cross Spur Co.: its Instagram and TikTok followers, growth and recent posts (store not built yet)",
    "socials": "his personal Instagram and TikTok: followers, growth and recent posts",
    "reports": "background research and plans he asked for",
    "system": "the second brain, activity, diagnostics and setup",
    "inside": "inside the core: everything J.A.R.V.I.S. knows about him as atoms he can explore",
}


def business_connected() -> bool:
    """Cross Spur's Instagram or TikTok is connected (MK XV-b). The store comes later."""
    try:
        from . import socials
        return any(a["owner"] == "business" for a in socials.accounts())
    except Exception:
        return False


def show_screen(screen: str) -> dict:
    if screen not in SCREENS:
        return {"ok": False, "error": f"No screen called {screen}. Screens: {', '.join(SCREENS)}"}
    out = {"ok": True, "screen": screen}
    if screen == "business" and not business_connected():
        out["note"] = "Cross Spur's Instagram and TikTok aren't connected yet, so the screen has no live numbers. Say so plainly."
    return out


def vitals_status() -> dict:
    v = all_vitals()
    keep = ("title", "value", "unit", "sub", "change_label", "stale", "empty", "as_of")
    return {"ok": True, "vitals": [{k: t[k] for k in keep if k in t} for t in v["tiles"]], "ai_spend": v["ai"],
            "directives": v["directives"]}


def _obj(props, required):
    return {"type": "object", "properties": props, "required": required, "additionalProperties": False}


TOOLS = [
    {"name": "show_screen", "strict": True,
     "description": "Switch his J.A.R.V.I.S. screen (it flies in from the core). Use when he asks to pull up, show, open or "
                    "go to something on screen. Call it in the same step as any look-ups you need, never as its own step. "
                    "Screens: " + "; ".join(f"{k} = {v}" for k, v in SCREENS.items()) + ".",
     "input_schema": _obj({"screen": {"type": "string", "enum": list(SCREENS)}}, ["screen"])},
    {"name": "vitals_status", "strict": True,
     "description": "His six vitals (weight toward goal, training this week, protein days, morning routine streak, prayer "
                    "and Bible streak, money), each with its trend and whether it's stale; plus AI spend and this week's "
                    "directives. For 'how am I doing', 'how are my vitals'.",
     "input_schema": _obj({}, [])},
]
HANDLERS = {"show_screen": show_screen, "vitals_status": vitals_status}
