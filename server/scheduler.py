"""The clock that runs on the server 24/7. Fires due reminders as phone notifications, app open or not.
Reminders live in the database, so a restart never loses one; one that came due while the server was down
fires once as soon as it's back, never twice."""
import asyncio
from datetime import datetime, timezone

import time

from . import backup, db, gcal, proactive, push

INTERVAL_S = 20
_last_ping = [0.0]


def fire_due() -> int:
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with db.conn() as c:
        due = c.execute("SELECT id, text FROM reminders WHERE status='pending' AND due_utc<=? ORDER BY due_utc",
                        (now,)).fetchall()
        # Mark first, then send: a crash mid-send can't cause a second notification later.
        for r in due:
            c.execute("UPDATE reminders SET status='fired', fired_utc=? WHERE id=?", (now, r["id"]))
    for r in due:
        result = push.send("J.A.R.V.I.S.", f"Reminder, sir: {r['text']}")
        db.log("reminder fired", f"#{r['id']} {r['text']} -> sent to {result['sent']} of {result['devices']} device(s)")
    return len(due)


async def run_forever() -> None:
    while True:
        try:
            await asyncio.to_thread(fire_due)
        except Exception as e:
            print(f"[scheduler] {type(e).__name__}: {e}", flush=True)
        try:
            if gcal.connected() and time.time() - gcal._week["at"] > 120:
                await asyncio.to_thread(gcal.week_events, True)  # keep the calendar copy fresh in the background
        except Exception as e:
            print(f"[calendar] {type(e).__name__}: {e}", flush=True)
        try:
            from . import gmail
            if gcal.connected():
                if (not gmail.ready() or not gmail.script_current()) and time.time() - _last_ping[0] > 300:
                    _last_ping[0] = time.time()
                    await asyncio.to_thread(gmail.check_ready)
                if gmail.ready() and time.time() - gmail._counts["at"] > 300:
                    await asyncio.to_thread(gmail.counts, True)  # keep inbox counts fresh in the background
        except Exception as e:
            print(f"[gmail] {type(e).__name__}: {e}", flush=True)
        try:
            from . import money
            if money.connected():
                hour = datetime.now(proactive.tools.tz()).hour
                if 5 <= hour < 22 and time.time() - float(db.get_setting("money_last_fetch") or 0) > money.AUTO_EVERY_S:
                    await asyncio.to_thread(money.refresh, True)
                now = datetime.now(proactive.tools.tz())
                if not proactive.quiet(now):
                    for text in await asyncio.to_thread(money.alerts):
                        r = push.send("J.A.R.V.I.S.", text)
                        db.log("money alert", f"{text} -> {r['sent']} device(s)")
        except Exception as e:
            print(f"[money] {type(e).__name__}: {e}", flush=True)
        try:
            from . import rituals
            if not proactive.quiet(datetime.now(proactive.tools.tz())):
                for text in await asyncio.to_thread(rituals.nudges):
                    r = push.send("J.A.R.V.I.S.", text)
                    db.log("routine nudge", f"{text} -> {r['sent']} device(s)")
        except Exception as e:
            print(f"[routines] {type(e).__name__}: {e}", flush=True)
        try:
            from . import socials
            if socials.connected() and 6 <= datetime.now(proactive.tools.tz()).hour < 23:
                await asyncio.to_thread(socials.refresh_all)   # at most every 6 hours
        except Exception as e:
            print(f"[socials] {type(e).__name__}: {e}", flush=True)
        try:
            from . import vault
            await asyncio.to_thread(vault.tick)
        except Exception as e:
            print(f"[vault] {type(e).__name__}: {e}", flush=True)
        try:
            await asyncio.to_thread(proactive.run_due)
        except Exception as e:
            print(f"[proactive] {type(e).__name__}: {e}", flush=True)
        try:
            if backup.due():
                await asyncio.to_thread(backup.run_backup)
        except Exception as e:
            print(f"[backup] {type(e).__name__}: {e}", flush=True)
            db.log("backup FAILED", f"{type(e).__name__}: {e}")
        await asyncio.sleep(INTERVAL_S)
