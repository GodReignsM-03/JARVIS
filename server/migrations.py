"""One-time changes to the owner's saved data, applied automatically on the server's next start.
Each runs once (recorded in settings), so restarts never repeat them."""
from . import db


def _owner_stats_2026_11():
    db.set_setting("kcal_target", "2800")      # BMR 1,660 x 1.55 activity + ~250 lean surplus
    db.set_setting("water_goal_ml", "2500")    # owner's range 84-113 oz; 2.5 L baseline, more on training days
    db.set_setting("protein_target_g", "150")
    facts = [
        ("Age 24 (as of November 2026).", "health"),
        ("Basal metabolic rate about 1,660 kcal a day (owner's own calculation).", "health"),
        ("Estimated max heart rate about 196 bpm (220 minus age 24). Zone 2 easy cardio about 118-137 bpm; "
         "hard conditioning about 157-176 bpm. Formula estimates, not medical advice.", "health"),
        ("Daily water target range 84-113 oz (2.5-3.3 L); goal set to 2.5 L, more on training days.", "health"),
        ("Lean bulk from 145 lb toward 165-170 lb; height 5 ft 5 in; following the Rookie's Roadmap (Champion Living Fitness).", "goal"),
    ]
    with db.conn() as c:
        for fact, cat in facts:
            if not c.execute("SELECT 1 FROM memories WHERE fact=? AND active=1", (fact,)).fetchone():
                c.execute("INSERT INTO memories (fact, category, created_utc) VALUES (?,?,?)", (fact, cat, db.now_utc()))
    db.log("targets updated", "2,800 kcal, 150 g protein, 2.5 L water; age, BMR and heart-rate zones remembered")


def _routines_2026_12():
    """The owner's morning routine (his own list, Dec 3 2026), grouped into four blocks, plus a starter evening
    routine he can reshape by voice. Saved only if he doesn't already have routines with these names."""
    from . import rituals
    have = {r["name"] for r in rituals._routines(active_only=False)}
    if "Morning" not in have:
        I = lambda name, block, time, core=False: {"name": name, "block": block, "time": time, "core": core}
        rituals.routine_plan_set("Morning", "05:00", "08:50", "daily", "05:30", [
            I("Up at 5", "Rise", "5:00", True), I("Lady May out", "Rise", "5:00", True),
            I("Glass of water (lemon if you have it)", "Rise", "5:05", True), I("Make bed", "Rise", "5:10", True),
            I("Today's one thing (journal / goals)", "Mind", "5:15", True), I("Dead hang 30 sec", "Mind", "5:45"),
            I("Prayer and Bible", "Spirit", "6:00"), I("Pre-workout", "Body", "6:55"), I("Gym", "Body", "7:00"),
            I("Protein shake", "Body", "8:20"), I("Breakfast", "Body", "8:25"),
            I("Shower with cold finish (30-60 sec)", "Body", "8:30"), I("Coffee (rest days only)", "Body", "8:30"),
        ], "Normal days: prayer 6-7 (church if the day allows), gym 7-8:20. Early work days (work starts by 10 AM, "
           "leave 8:50): express plan, the gym stays in: prayer 6:00-6:30 at home, gym 6:35-7:40 (big lifts first), "
           "shake on the way out, shower 7:50-8:05, breakfast 8:05-8:30, leave 8:50. Gym days: pre-workout is the "
           "caffeine, coffee only on rest days. Keep the cold finish short after lifting (it can blunt muscle gains).")
    if "Evening" not in have:
        I = lambda name, time, core=False: {"name": name, "block": "Wind down", "time": time, "core": core}
        rituals.routine_plan_set("Evening", "20:00", "21:15", "daily", "20:45", [
            I("Prep tomorrow (clothes, gym bag, shake)", "8:00 PM", True), I("Brush and floss", "8:30 PM", True),
            I("Skincare (wash, moisturize)", "8:30 PM"), I("Phone away", "8:45 PM", True),
            I("Read or reflect 10 min", "8:45 PM"), I("Lights out by 9", "9:00 PM", True),
        ], "Starter routine: reshape it with him. Lights out by 9 is what makes 5 AM possible; on late work nights "
           "(work past 8 PM) do only prep, brush and lights out.")


def _physique_goal_2026_12():
    fact = ("Physique goal: the 'superhero' aesthetic he calls the Batman split (a TikTok trend): V-taper with wide "
            "shoulders and lats, full chest, big arms, visible abs. When he asks about training, look up what the "
            "trend prescribes if needed, and fit it to the lean bulk and his gym schedule.")
    with db.conn() as c:
        if not c.execute("SELECT 1 FROM memories WHERE fact=? AND active=1", (fact,)).fetchone():
            c.execute("INSERT INTO memories (fact, category, created_utc) VALUES (?,?,?)", (fact, "goal", db.now_utc()))
    db.log("goal remembered", "Batman split / superhero physique")


def _retire_roadmap_2026_12():
    """He no longer does bull riding, so the Rookie's Roadmap is retired; memories that tie him to it are rewritten."""
    with db.conn() as c:
        rows = c.execute("SELECT id, fact FROM memories WHERE active=1 AND fact LIKE '%Roadmap%'").fetchall()
        for r in rows:
            fact = r["fact"]
            if fact.startswith("Lean bulk from 145 lb"):
                fact = "Lean bulk from 145 lb toward 165-170 lb; height 5 ft 5 in."
            elif fact.startswith("Physique goal:"):
                fact = ("Physique goal: the 'superhero' aesthetic he calls the Batman split (a TikTok trend): V-taper with "
                        "wide shoulders and lats, full chest, big arms, visible abs. When he asks about training, look up "
                        "what the trend prescribes if needed, and fit it to the lean bulk and his gym schedule.")
            else:
                continue
            c.execute("UPDATE memories SET fact=? WHERE id=?", (fact, r["id"]))
        if not c.execute("SELECT 1 FROM memories WHERE active=1 AND fact LIKE 'No longer does bull riding%'").fetchone():
            c.execute("INSERT INTO memories (fact, category, created_utc) VALUES (?,?,?)",
                      ("No longer does bull riding; the Rookie's Roadmap (a bull-riding program) is retired. Don't suggest it.",
                       "goal", db.now_utc()))
    db.set_setting("program_start", "")
    db.log("program retired", "Rookie's Roadmap (bull riding)")


def _batman_split_2026_12():
    """What the Batman split is (from the owner's own research, Dec 2026), so Jarvis doesn't need a web search."""
    fact = ("Batman split (TikTok aesthetic split, owner's research): 5-6 gym days, every major muscle trained twice a "
            "week, no single official version. Common pattern: chest + biceps, back + triceps, legs + abs, rest, chest + "
            "back, shoulders + arms. Shoulders fully capped (overhead press, lateral raises, rear delts); arms with "
            "preacher curls, hammer curls, triceps pushdowns, overhead triceps extensions. Note: that common pattern "
            "hits legs only once a week; for the lean bulk to 170, suggest a second lower-body session.")
    with db.conn() as c:
        if not c.execute("SELECT 1 FROM memories WHERE fact=? AND active=1", (fact,)).fetchone():
            c.execute("INSERT INTO memories (fact, category, created_utc) VALUES (?,?,?)", (fact, "goal", db.now_utc()))
    db.log("remembered", "what the Batman split is")


MIGRATIONS = [("owner_stats_2026_11", _owner_stats_2026_11), ("routines_2026_12", _routines_2026_12),
              ("physique_goal_2026_12", _physique_goal_2026_12),
              ("retire_roadmap_2026_12", _retire_roadmap_2026_12),
              ("batman_split_2026_12", _batman_split_2026_12)]


def run() -> None:
    done = set(filter(None, db.get_setting("migrations_done", "").split(",")))
    for name, fn in MIGRATIONS:
        if name not in done:
            fn()
            done.add(name)
            db.set_setting("migrations_done", ",".join(sorted(done)))
