"""MK XV.2: Inside the Core. What J.A.R.V.I.S. knows, grouped into "atoms" (parts of his life). Only real things:
every item is a vault page, a memory, a skill, a routine item, an account or bill, a training record or a report.
An atom's size is how much lives in it; its glow is how active it was today. No AI, nothing invented."""
import re
from datetime import datetime, timedelta

from . import db

CROSS = re.compile(r"cross\s*-?\s*spur", re.I)
MAX_ITEMS = 60


def _now():
    from . import tools
    return datetime.now(tools.tz())


def _today_utc_bounds():
    from . import vault
    return vault._utc_bounds(_now().strftime("%Y-%m-%d"))


def _vault_pages() -> list[dict]:
    from . import vault
    root = vault.VAULT
    if not root.exists():
        return []
    out = []
    for p in root.rglob("*.md"):
        rel = p.relative_to(root)
        if any(part.startswith(".") for part in rel.parts):
            continue
        try:
            st = p.stat()
            head = p.read_text(errors="ignore")[:4000]
        except OSError:
            continue
        out.append({"path": str(rel), "title": p.stem, "folder": rel.parts[0] if len(rel.parts) > 1 else "",
                    "mtime": st.st_mtime, "cross": bool(CROSS.search(str(rel)) or CROSS.search(head))})
    out.sort(key=lambda x: -x["mtime"])
    return out


def _activity(n_today: int, scale: int = 3) -> float:
    return round(min(1.0, n_today / scale), 2)


def atoms() -> dict:
    now = _now()
    day = now.strftime("%Y-%m-%d")
    start_ts = datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=now.tzinfo).timestamp()
    lo, hi = _today_utc_bounds()
    out = []

    # Second brain: the Obsidian vault
    pages = _vault_pages()
    folders = {}
    for p in pages:
        folders.setdefault(p["folder"] or "home", 0)
        folders[p["folder"] or "home"] += 1
    out.append({"key": "brain", "name": "Second brain", "count": len(pages),
                "activity": _activity(sum(1 for p in pages if p["mtime"] >= start_ts), 4),
                "detail": ", ".join(f"{k} {v}" for k, v in sorted(folders.items(), key=lambda kv: -kv[1])[:4]) or "vault not connected",
                "items": [{"title": p["title"], "kind": "page", "ref": p["path"], "group": p["folder"]} for p in pages[:MAX_ITEMS]]})

    # Memory: facts he has remembered
    with db.conn() as c:
        mem = [dict(r) for r in c.execute("SELECT id, fact, category, created_utc FROM memories WHERE active=1 ORDER BY id DESC")]
    out.append({"key": "memory", "name": "Memory", "count": len(mem),
                "activity": _activity(sum(1 for m in mem if lo <= m["created_utc"] < hi), 3),
                "detail": f"{len(mem)} things he remembers about you",
                "items": [{"title": m["fact"][:80], "kind": "memory", "ref": str(m["id"]), "group": m["category"] or ""} for m in mem[:MAX_ITEMS]]})

    # Skills: his playbooks
    from . import skills
    sk = skills.all_skills()
    out.append({"key": "skills", "name": "Skills", "count": len(sk), "activity": 0.3,
                "detail": f"{len(sk)} playbooks",
                "items": [{"title": s["name"], "kind": "skill", "ref": s["name"], "group": s.get("source", "")} for s in sk[:MAX_ITEMS]]})

    # Routines: every checklist item; glows as today's items get done
    from . import rituals
    rs = rituals._routines()
    items, done_today, total_today = [], 0, 0
    for r in rs:
        got = rituals._checked(day, r["name"]) if rituals._runs_on(r, now) else set()
        if rituals._runs_on(r, now):
            total_today += len(r["items"])
            done_today += sum(1 for i in r["items"] if i["name"] in got)
        for i in r["items"]:
            items.append({"title": i["name"], "kind": "routine", "ref": r["name"], "group": r["name"], "done": i["name"] in got})
    out.append({"key": "routines", "name": "Routines", "count": len(items),
                "activity": round(done_today / total_today, 2) if total_today else 0,
                "detail": f"{len(rs)} routines · {done_today} of {total_today} done today",
                "items": items[:MAX_ITEMS]})

    # Money: accounts and bills (read-only)
    from . import money
    acc = money.accounts() if money.connected() else []
    with db.conn() as c:
        bills = [dict(r) for r in c.execute("SELECT name, amount, day FROM bills WHERE active=1 ORDER BY day")]
        tx_today = c.execute("SELECT COUNT(*) n FROM money_tx WHERE posted >= ?", (int(start_ts),)).fetchone()["n"]
    out.append({"key": "money", "name": "Money", "count": len(acc) + len(bills), "activity": _activity(tx_today, 3),
                "detail": f"{len(acc)} accounts · {len(bills)} bills" if money.connected() else "bank not connected",
                "items": [{"title": f"{a['org'] or ''} {a['name'] or ''}".strip(), "kind": "account", "ref": a["id"], "group": "accounts"} for a in acc]
                + [{"title": f"{b['name']} · ${b['amount']:,.0f} on day {b['day']}", "kind": "bill", "ref": b["name"], "group": "bills"} for b in bills]})

    # Training: the plan's days, recent sessions and weigh-ins
    from . import fitness
    plan = fitness._plan()
    since = (now - timedelta(days=30)).strftime("%Y-%m-%d")
    with db.conn() as c:
        sess = [dict(r) for r in c.execute("SELECT local_day, name FROM sessions_done WHERE local_day >= ? ORDER BY local_day DESC", (since,))]
        wts = [dict(r) for r in c.execute("SELECT local_day, lb FROM weights WHERE local_day >= ? ORDER BY local_day DESC", (since,))]
        food_today = c.execute("SELECT COUNT(*) n FROM foods WHERE local_day=?", (day,)).fetchone()["n"]
    t_items = [{"title": f"{d.title()} · {v['focus']}", "kind": "plan", "ref": d, "group": "plan"} for d, v in (plan or {}).get("days", {}).items()]
    t_items += [{"title": f"{s['name'] or 'Session'} · {s['local_day']}", "kind": "session", "ref": s["local_day"], "group": "sessions"} for s in sess]
    t_items += [{"title": f"{w['lb']:g} lb · {w['local_day']}", "kind": "weight", "ref": w["local_day"], "group": "weigh-ins"} for w in wts]
    trained_today = any(s["local_day"] == day for s in sess)
    out.append({"key": "training", "name": "Training", "count": len(t_items),
                "activity": round(min(1.0, (0.6 if trained_today else 0) + food_today * 0.1), 2),
                "detail": f"{(plan or {}).get('name', 'no plan')} · {len(sess)} sessions in 30 days",
                "items": t_items[:MAX_ITEMS]})

    # Cross Spur: anything that mentions it (vault pages, memories, reports)
    from . import jobs
    reps = jobs.list_reports(15)["reports"]
    cs = [{"title": p["title"], "kind": "page", "ref": p["path"], "group": p["folder"]} for p in pages if p["cross"]]
    cs += [{"title": m["fact"][:80], "kind": "memory", "ref": str(m["id"]), "group": "memory"} for m in mem if CROSS.search(m["fact"])]
    cs += [{"title": r["title"], "kind": "report", "ref": str(r["id"]), "group": "reports"} for r in reps if CROSS.search(f"{r['title']} {r['summary'] or ''}")]
    out.append({"key": "cross", "name": "Cross Spur", "count": len(cs),
                "activity": _activity(sum(1 for p in pages if p["cross"] and p["mtime"] >= start_ts), 2),
                "detail": "store and platforms not connected yet" if not cs else f"{len(cs)} notes, memories and reports",
                "items": cs[:MAX_ITEMS]})

    # Reports: background research and plans
    out.append({"key": "reports", "name": "Reports", "count": len(reps),
                "activity": 1.0 if any(r["new"] for r in reps) else 0.1 if reps else 0,
                "detail": f"{len(reps)} reports" + (" · new one waiting" if any(r["new"] for r in reps) else ""),
                "items": [{"title": r["title"], "kind": "report", "ref": str(r["id"]), "group": r["status"]} for r in reps]})
    return {"atoms": out, "updated": now.isoformat(timespec="seconds")}
