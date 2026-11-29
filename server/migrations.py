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


MIGRATIONS = [("owner_stats_2026_11", _owner_stats_2026_11)]


def run() -> None:
    done = set(filter(None, db.get_setting("migrations_done", "").split(",")))
    for name, fn in MIGRATIONS:
        if name not in done:
            fn()
            done.add(name)
            db.set_setting("migrations_done", ",".join(sorted(done)))
