"""MK XII: the router. Every message is sorted before any AI runs:
  Tier 1 - instant: a simple question answered straight from his data (no AI, no cost).
  Tier 2/3 - Opus: everyday chat at low thinking; planning, decisions, coaching and research at deeper thinking.
Tier 1 only takes short, single questions it is sure about; anything mixed or unclear goes to Opus."""
import re
from datetime import datetime, timedelta

_ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen " \
        "seventeen eighteen nineteen".split()
_TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()


def words(n: int) -> str:
    """Numbers as a person says them ("one hundred twenty three"), so the voice reads them cleanly."""
    n = int(round(n))
    if n < 0:
        return "minus " + words(-n)
    if n < 20:
        return _ONES[n]
    if n < 100:
        return _TENS[n // 10] + ("" if n % 10 == 0 else " " + _ONES[n % 10])
    if n < 1000:
        return _ONES[n // 100] + " hundred" + ("" if n % 100 == 0 else " " + words(n % 100))
    if n < 1_000_000:
        return words(n // 1000) + " thousand" + ("" if n % 1000 == 0 else " " + words(n % 1000))
    return str(n)


_ORD = {"one": "first", "two": "second", "three": "third", "five": "fifth", "eight": "eighth", "nine": "ninth",
        "twelve": "twelfth", "twenty": "twentieth", "thirty": "thirtieth"}


def ordinal(n: int) -> str:
    w = words(n)
    head, _, last = w.rpartition(" ")
    last = _ORD.get(last, last + "th")
    return (head + " " + last).strip()


def say_time(d: datetime) -> str:
    """'six a.m.', 'seven thirty p.m.', 'noon' - the plain American way, as the voice rules want."""
    h, m = d.hour, d.minute
    if (h, m) == (12, 0):
        return "noon"
    if (h, m) == (0, 0):
        return "midnight"
    hh = h % 12 or 12
    mm = "" if m == 0 else (" oh " + _ONES[m] if m < 10 else " " + words(m))
    return f"{words(hh)}{mm} {'a.m.' if h < 12 else 'p.m.'}"


def _tz():
    from . import tools
    return tools.tz()


def _parse_when(s: str) -> datetime | None:
    try:
        return datetime.fromisoformat(s)
    except (TypeError, ValueError):
        return None


# ---------- tier 1 answers ----------
def _water():
    from . import tools
    w = tools.water_status()
    left = w["remaining_ml"]
    have = f"{w['today_ml'] / 1000:.1f}".rstrip("0").rstrip(".")
    return (f"You've had {have} liters so far, sir, "
            + (f"about {left / 1000:.1f} liters to go." if left else "and you've hit your goal for today."))


def _protein():
    from . import fitness
    n = fitness.nutrition_today()
    return (f"{words(n['today_protein_g'])} grams of protein so far, sir, {words(n['protein_left_g'])} to go."
            if n["protein_left_g"] else f"You've hit your protein today, sir: {words(n['today_protein_g'])} grams.")


def _calories():
    from . import fitness
    n = fitness.nutrition_today()
    return (f"{words(n['today_kcal'])} calories so far, sir, {words(n['kcal_left'])} to go."
            if n["kcal_left"] else f"You've hit your calories today, sir: {words(n['today_kcal'])}.")


def _priorities():
    from . import weekly
    pr = weekly.current_priorities()
    if not pr:
        return "You haven't set this week's priorities yet, sir. Say weekly check-in when you have five minutes."
    return "This week's priorities, sir: " + "; ".join(pr[:3]) + "."


def _now() -> datetime:
    return datetime.now(_tz()).replace(tzinfo=None)  # calendar times are local, without a zone


def _events_on(day: datetime) -> list[tuple[datetime, str]]:
    from . import gcal
    if not gcal.connected():
        return []
    out = []
    for e in gcal.week_events():
        st = _parse_when(e.get("start_local"))
        if st and st.date() == day.date():
            out.append((st, e["title"], "all day" in e.get("when", "")))
    return sorted(out)


def _say_events(evs, empty) -> str:
    if not evs:
        return empty
    parts = [f"{t} {'all day' if allday else 'at ' + say_time(st)}" for st, t, allday in evs[:5]]
    out = ", ".join(parts[:-1]) + (", and " if len(parts) > 1 else "") + parts[-1]
    return out if out.endswith(".") else out + "."


def _today():
    from . import gcal
    if not gcal.connected():
        return None
    now = _now()
    evs = [e for e in _events_on(now) if e[2] or e[0] >= now - timedelta(minutes=10)]
    return "Still today, sir: " + _say_events(evs, "") if evs else "Nothing else on the calendar today, sir."


def _next_event():
    from . import gcal
    if not gcal.connected():
        return None
    now = _now()
    for day in range(0, 7):
        d = now + timedelta(days=day)
        for st, t, allday in _events_on(d):
            if not allday and st >= now:
                when = say_time(st) if day == 0 else ("tomorrow at " if day == 1 else st.strftime("%A at ")) + say_time(st)
                return f"Next up, sir: {t}, {when}" + ("" if when.endswith(".") else ".")
    return "Nothing coming up on the calendar this week, sir."


def _tomorrow():
    from . import gcal
    if not gcal.connected():
        return None
    evs = _events_on(_now() + timedelta(days=1))
    return "Tomorrow, sir: " + _say_events(evs, "") if evs else "Nothing on the calendar tomorrow, sir."


def _routine(text: str = ""):
    from . import rituals
    named = next((w for w in ("morning", "evening", "night", "grooming") if w in text), None)
    r = rituals._find("evening" if named == "night" else named) if named else None
    if named and not r:
        return None
    if not r:
        d = rituals.dashboard()
        r = rituals._find(d["name"]) if d and d.get("name") else None
    if not r:
        return None
    p = rituals._progress(r)
    nxt = rituals._short(p["open"][0]) if p["open"] else None
    streak = f" Your streak is {words(p['streak_days'])} days." if p["streak_days"] else ""
    return (f"Your {r['name'].lower()} routine: {words(len(p['done']))} of {words(len(r['items']))} done, core "
            f"{words(p['core_done'])} of {words(p['core_total'])}." + (f" Next is {nxt}." if nxt else " All done, sir.") + streak)


def _money():
    from . import money
    d = money.dashboard()
    if not d:
        return None
    if d.get("problem"):
        return None  # let Opus explain the bank problem properly
    line = f"About {words(d['spendable'])} dollars spendable, sir"
    line += f", as of {d['as_of']}." if d.get("as_of") else "."
    if d.get("bills_soon"):
        b = d["bills_soon"][0]
        line += f" {b['name']} is due {b['due'].split(' ')[0]}, about {words(b['amount'])} dollars."
    return line


def _payday():
    from . import money
    if not money.connected():
        return None
    p = money.payday()
    if not p.get("known"):
        return None
    return f"Your next payday looks like {p['next']}, sir, based on your deposits."


def _workout():
    from . import fitness
    t = fitness.training_today()
    if not t.get("plan"):
        return None  # no plan yet: Opus offers to build one
    s = t["session"]
    if s == "rest day":
        return "Rest day today, sir. Recover, eat, and get to bed on time."
    lifts = [e["name"] for e in s["exercises"][:4]]
    done = " You've already logged it as done." if t.get("done_today") else ""
    express = " It's an early work day, so run the express version." if t.get("early_work_day", {}).get("early") else ""
    return f"Today is {s['focus']}, sir: " + ", ".join(lifts) + (", and the rest" if len(s["exercises"]) > 4 else "") + "." + express + done


def _reminders():
    from . import tools
    rs = tools.list_reminders()["reminders"][:4]
    if not rs:
        return "No reminders coming up, sir."
    return "Coming up, sir: " + "; ".join(f"{r['text']}, {r['due'].split(', ')[0]} {r['due'].split(', ')[-1]}" for r in rs) + "."


def _one_thing():
    from . import rituals
    o = rituals.one_thing_status()
    if not o:
        return None  # Opus asks for it properly
    return f"Today's one thing, sir: {o['text']}." + (" Done." if o["done"] else "")


def _clock():
    now = datetime.now(_tz())
    return f"It's {say_time(now)}, sir."


def _date():
    now = datetime.now(_tz())
    return f"It's {now.strftime('%A, %B')} {ordinal(now.day)}, sir."


Q = r"^(?:hey |ok |okay |so |um |uh )*(?:jarvis[, ]+)?"
def _wt(fn):   # this answer needs the words he said (defined later in the file)
    fn.wants_text = True
    return fn


INTENTS = [
    (re.compile(Q + r"(how much|how many (liters|ounces|glasses) of) water (have i (had|drunk|drank)|did i (have|drink)|do i have left|is left|today|so far)"), _water),
    (re.compile(Q + r"how much water (left|to go)"), _water),
    (re.compile(Q + r"how much protein (have i (had|eaten)|do i have left|is left|left|today|so far|to go)"), _protein),
    (re.compile(Q + r"how many calories (have i (had|eaten)|do i have left|are left|left|today|so far|to go)"), _calories),
    (re.compile(Q + r"what(?: are| is|'s|s) (my|this week'?s) priorities"), _priorities),
    (re.compile(Q + r"what(?: else)?(?:'s|s| is) (left )?(on )?(my )?(calendar|schedule) (for )?today"), _today),
    (re.compile(Q + r"what (else )?do i have (going on )?today"), _today),
    (re.compile(Q + r"what(?:'s|s| is) (next on my calendar|my next (event|meeting|appointment|thing))"), _next_event),
    (re.compile(Q + r"what(?:'s|s| is) on (my calendar |my schedule )?(for )?tomorrow"), _tomorrow),
    (re.compile(Q + r"what do i have (going on )?tomorrow"), _tomorrow),
    (re.compile(Q + r"(how(?:'s|s| is) my (morning |evening |night )?routine|what(?:'s|s| is) (left|next) (in|on) my (morning |evening )?routine|routine status)"), _routine),
    (re.compile(Q + r"(how much (money )?(do i have|can i spend)|what(?:'s|s| is) my (bank )?balance|what(?:'s|s| is) spendable)"), _money),
    (re.compile(Q + r"(when(?:'s|s| is) (my )?(next )?payday|when do i get paid)"), _payday),
    (re.compile(Q + r"(what(?:'s|s| is) (my|today'?s) workout|what am i (training|lifting|hitting) today|what(?:'s|s| is) my workout (for )?today)"), _workout),
    (re.compile(Q + r"(what are my reminders|what reminders do i have|do i have any reminders|any reminders)"), _reminders),
    (re.compile(Q + r"what(?:'s|s| is) (my|today'?s) one thing"), _one_thing),
    (re.compile(Q + r"(how are my vitals|how(?:'s|s| is| are) my (vitals|numbers|stats)( looking)?|vitals (check|report|update))"), lambda: _vitals()),
    (re.compile(Q + r"how(?:'s|s| is| are) (?:my )?(?:cross ?spurs?(?: co)?(?:'s)?|the business|business|personal|tiktok|tik tok|instagram|insta|ig|socials?|social media)"
                    r"(?: (?:tiktok|tik tok|instagram|insta|ig|socials?|social media))?(?: accounts?)?(?: doing| growing| looking)?"), _wt(lambda t: _socials_q(t))),
    (re.compile(Q + r"how many followers (?:do i have|have i got)(?: on (?:my )?(?:personal |business |cross ?spurs? )?(?:tiktok|tik tok|instagram|insta))?"), _wt(lambda t: _followers_q(t))),
    (re.compile(Q + r"what time is it"), _clock),
    (re.compile(Q + r"(what(?:'s|s| is) (the|today'?s) date|what day is (it|today))"), _date),
]
_ACTION = re.compile(r"\b(and|also|then|plus)\b.*\b(add|remind|set|log|delete|remove|move|cancel|schedule|book|send|"
                     r"clear|archive|change|save|start|make|build|plan|create|refresh)\b")


def instant(text: str) -> str | None:
    """Tier 1: a sure, single, simple question answered from data. None means 'let Opus handle it'."""
    t = re.sub(r"\s+", " ", text.lower().strip().replace("’", "'")).rstrip(" ?.!")
    if not t or len(t.split()) > 14 or _ACTION.search(t) or t.count("?") > 1:
        return None
    for pat, fn in INTENTS:
        if pat.match(t) and pat.match(t).end() >= len(t) - 12:  # the question must be (nearly) the whole message
            try:
                return fn(t) if fn is _routine or getattr(fn, "wants_text", False) else fn()
            except Exception as e:
                print(f"[router] {fn.__name__}: {type(e).__name__}: {e}", flush=True)
                return None
    return None


# ---------- MK XV: "pull up my money" switches the screen with no AI ----------
_NAV_VERB = r"(?:can you |could you |please |go ahead and )?(?:pull up|bring up|show(?: me)?|open(?: up)?|go to|take me to|" \
            r"switch to|navigate to|load(?: up)?|let me see|put up|jump to|back to|go back to|take me back to|return to)"
_NAV = [
    ("business", r"(?:(?:the )?(?:analytics|numbers|stats|growth|sales|dashboard|metrics) (?:on|for|of|from) )?(?:cross ?spurs?(?: co(?:mpany)?\.?)?(?:'s)?(?: (?:analytics|numbers|stats|growth|sales|store|shop|dashboard))?|"
                 r"(?:my |the )?(?:business|store|shop|sales|analytics|growth)(?: analytics| numbers| stats)?)"),
    ("socials", r"(?:my |the )?(?:personal )?(?:socials?|social media|followers|instagram|insta|tiktok|tik tok)(?: accounts?| numbers| stats)?"),
    ("vitals", r"(?:my |the |system )*vitals|(?:my )?(?:stats|numbers|scorecard)"),
    ("money", r"(?:my |the )?(?:money|finances?|bank(?: account)?s?|accounts|budget|spending|wallet)"),
    ("training", r"(?:my |the )?(?:training|workouts?|gym|fitness|lifting|weight|fuel|nutrition|diet|macros)"),
    ("routines", r"(?:my |the )?(?:routines?|habits|(?:morning|evening|night|grooming) routine|streaks?|checklists?)"),
    ("reports", r"(?:my |the )?(?:reports?|research)"),
    ("system", r"(?:my |the )?(?:system|systems|settings|diagnostics|setup|second brain|vault|brain|activity(?: log)?)"),
    ("command", r"(?:the )?(?:core|home|command(?: center| centre)?|main (?:screen|page|dashboard)|dashboard|start)"),
]
_NAV_TAIL = r"(?: (?:screen|page|tab|panel|view|dashboard|section))?(?: for me)?(?: please)?(?: jarvis)?(?: sir)?"
_NAV_SAY = {
    "command": "Back to the core, sir.", "vitals": "Your vitals, sir.", "money": "Your finances, sir.",
    "training": "Training, sir.", "routines": "Your routines, sir.", "reports": "Your reports, sir.",
    "system": "Systems, sir.", "inside": "Taking you inside, sir.", "find": "Searching the core, sir.",
    "business": "Cross Spur, sir.", "socials": "Your socials, sir.",
}
_INSIDE = re.compile(r"^(?:hey |ok |okay )?(?:jarvis,? )?(?:can you |please )?(?:take me |let me |let's |go |bring me )?(?:back )?"
                     r"(?:inside|into|in) (?:the |your )?(?:core|brain|mind)(?: please)?(?: jarvis)?$|"
                     r"^(?:jarvis,? )?(?:show me|open(?: up)?|let me see) (?:your|the) (?:brain|mind|core)(?: please)?$|"
                     r"^(?:jarvis,? )?enter the core$")
_WHERE = re.compile(r"^(?:jarvis,? )?(?:show me|take me to|where does|where do) (?:where )?(?:my |the )?(.+?) (?:lives?|live)(?: please)?$")
_FIND = re.compile(r"^(?:jarvis,? )?(?:can you |please )?(?:find|search(?: for)?|look up|show me|pull up|bring up) (?:me )?(?:my |all my |all of my )?"
                   r"(?:notes|pages|anything|everything|stuff|what i (?:have|wrote|saved)|what you (?:have|know|saved)) "
                   r"(?:on|about|for|regarding) (.+?)(?: please)?$")
_ATOM_WORDS = [("cross", r"cross ?spurs?(?: co)?"), ("money", r"money|finances?|bank|bills"), ("training", r"training|workouts?|gym|fitness"),
               ("routines", r"routines?|habits"), ("memory", r"memor(?:y|ies)|what you remember"), ("skills", r"skills|playbooks"),
               ("reports", r"reports?|research"), ("brain", r"notes|vault|second brain|journal")]
_ATOM_SAY = {"cross": "Cross Spur, sir.", "money": "Your money, sir.", "training": "Your training, sir.", "routines": "Your routines, sir.",
             "memory": "What I remember, sir.", "skills": "My skills, sir.", "reports": "Your reports, sir.", "brain": "Your second brain, sir."}
_NAV_RES = [(v, re.compile(r"^(?:hey |ok |okay )?(?:jarvis,? )?" + _NAV_VERB + r" (?:the |my )?" + pat + _NAV_TAIL + r"$"))
            for v, pat in _NAV]


def navigate(text: str) -> tuple[str, str] | None:
    """A request that only asks to see a screen: (screen, short spoken line). Anything more goes to Opus (show_screen)."""
    t = re.sub(r"\s+", " ", text.lower().strip().replace("’", "'")).rstrip(" ?.!")
    t = re.sub(r"[,]", "", t)
    m = _FIND.match(t)
    if m:
        q = re.sub(r"^(the|my|a|an) ", "", m.group(1)).strip()
        if q:
            return "inside:find:" + q, "Searching the core, sir."
    if _INSIDE.match(t):
        return "inside", "Taking you inside, sir."
    m = _WHERE.match(t)
    if m:
        for key, pat in _ATOM_WORDS:
            if re.fullmatch(r"(?:the )?(?:" + pat + r")", m.group(1)):
                return "inside:" + key, _ATOM_SAY[key]
    for v, rx in _NAV_RES:
        if rx.match(t):
            say = _NAV_SAY[v]
            if v == "business":
                from . import vitals
                if not vitals.business_connected():
                    say = "Cross Spur, sir. Its Instagram and TikTok aren't connected yet."
            return v, say
    return None


_VITALS_Q = re.compile(r"\bvitals\b|how(?:'s|s| is| are) my (?:numbers|stats)")


def is_vitals(text: str) -> bool:
    return bool(_VITALS_Q.search(text.lower()))


_SOC = re.compile(r"how(?:'s|s| is| are) (?:my )?(?:(?P<biz>cross ?spurs?(?: co)?(?:'s)?|the business|business)|(?P<pers>personal)?)\s*"
                  r"(?P<plat>tiktok|tik tok|instagram|insta|ig|socials?|social media|accounts?)?(?: accounts?)?(?: doing| growing| looking)?$")


def _socials_q(t: str):
    from . import socials
    m = _SOC.search(t)
    if not m or not (m.group("biz") or m.group("pers") or m.group("plat")):
        return None
    if m.group("biz") and not m.group("plat") and not re.search(r"growing|followers|socials|doing", t):
        return None
    owner = "business" if m.group("biz") else "personal" if m.group("pers") else None
    p = (m.group("plat") or "").replace(" ", "")
    platform = "tt" if p in ("tiktok",) else "ig" if p in ("instagram", "insta", "ig") else None
    return socials.spoken(owner, platform)


def _followers_q(t: str):
    from . import socials
    m = re.search(r"how many followers (?:do i have|have i got)(?: on (?:my )?(?:(?P<pers>personal|business|cross ?spur) )?(?P<plat>tiktok|tik tok|instagram|insta))?", t)
    if not m:
        return None
    owner = {"personal": "personal", "business": "business"}.get(m.group("pers") or "", "business" if (m.group("pers") or "").startswith("cross") else None)
    p = (m.group("plat") or "").replace(" ", "")
    return socials.spoken(owner, "tt" if p == "tiktok" else "ig" if p in ("instagram", "insta") else None)


def _vitals():
    from . import vitals
    return vitals.spoken()


# ---------- how hard Opus should think ----------
_HIGH = re.compile(r"\b(deep research|think (hard|deeply|it through)|really think|in depth|deep dive|thorough)\b")
_MEDIUM = re.compile(r"\b(plan|planning|strategy|strategi|should i|help me (decide|think|figure|plan|build|choose|with)|"
                     r"why|compare|analy[sz]|review|advice|advise|budget|what do you think|best way|how (do|should|can) i|"
                     r"build (me |my )?(a |the )?(plan|routine|split|skill|schedule)|weekly check|check-in|afford|"
                     r"pros and cons|figure out|research|look into|recommend|goal|improve|optimi[sz])")


def thinking_level(text: str) -> str:
    t = text.lower()
    if _HIGH.search(t):
        return "high"
    if _MEDIUM.search(t):
        return "medium"
    return "low"
