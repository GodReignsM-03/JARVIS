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


def _social_items(owner: str) -> list[dict]:
    try:
        from . import socials
        cards = [c for c in socials.dashboard()["accounts"] if c["owner"] == owner]
    except Exception:
        return []
    out = []
    for c in cards:
        out.append({"title": f"{c['platform_name']} @{c['username'] or ''} · {c['followers'] if c['followers'] is not None else '—'} followers",
                    "kind": "social", "ref": c["id"], "group": c["platform_name"]})
        for p in c["posts"][:8]:
            out.append({"title": (p["caption"] or "(no caption)").split("\n")[0][:60], "kind": "post", "ref": f"{c['id']}|{p['post_id']}",
                        "group": c["platform_name"]})
    return out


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
    soc = _social_items("business")
    cs = soc + cs
    out.append({"key": "cross", "name": "Cross Spur", "count": len(cs),
                "activity": _activity(sum(1 for p in pages if p["cross"] and p["mtime"] >= start_ts), 2),
                "detail": ("store and platforms not connected yet" if not cs else
                           f"{sum(1 for x in soc if x['kind'] == 'social')} accounts · {len(cs) - len(soc)} notes" if soc else f"{len(cs)} notes, memories and reports"),
                "items": cs[:MAX_ITEMS]})

    # Socials: his personal Instagram and TikTok (read-only)
    ps = _social_items("personal")
    out.append({"key": "socials", "name": "Socials", "count": len(ps), "activity": 0.3 if ps else 0,
                "detail": f"{sum(1 for x in ps if x['kind'] == 'social')} accounts" if ps else "not connected yet", "items": ps})

    # Reports: background research and plans
    out.append({"key": "reports", "name": "Reports", "count": len(reps),
                "activity": 1.0 if any(r["new"] for r in reps) else 0.1 if reps else 0,
                "detail": f"{len(reps)} reports" + (" · new one waiting" if any(r["new"] for r in reps) else ""),
                "items": [{"title": r["title"], "kind": "report", "ref": str(r["id"]), "group": r["status"]} for r in reps]})
    return {"atoms": out, "updated": now.isoformat(timespec="seconds")}


# ---------- opening one atom's item (read-only) ----------
def item(kind: str, ref: str) -> dict:
    """The content of one item, for the glass panel. Read-only; vault paths are confined to the vault."""
    kind, ref = (kind or "")[:20], (ref or "")[:300]
    if kind == "page":
        from . import vault
        root = vault.VAULT.resolve()
        p = (root / ref).resolve()
        if root not in p.parents or p.suffix != ".md" or not p.exists():
            return {"ok": False, "error": "That page isn't in your vault."}
        text = p.read_text(errors="ignore")
        text = re.sub(r"<!--.*?-->", "", text, flags=re.S).strip()
        return {"ok": True, "title": p.stem, "where": str(p.relative_to(root).parent) or "vault", "body": text[:8000],
                "more": len(text) > 8000}
    if kind == "memory":
        with db.conn() as c:
            r = c.execute("SELECT fact, category, created_utc FROM memories WHERE id=? AND active=1", (ref,)).fetchone()
        return {"ok": True, "title": "Memory", "where": r["category"] or "memory", "body": r["fact"],
                "when": r["created_utc"][:10]} if r else {"ok": False, "error": "Not found."}
    if kind == "report":
        from . import jobs
        r = jobs.full(int(ref)) if ref.isdigit() else None
        return {"ok": True, "title": r["title"] or r["request"][:60], "where": "report", "body": (r["summary"] or "") + "\n\n" + (r["body"] or "")}\
            if r else {"ok": False, "error": "Not found."}
    if kind == "skill":
        from . import skills
        sk = next((s for s in skills.all_skills() if s["name"] == ref), None)
        return {"ok": True, "title": sk["name"], "where": "skill", "body": sk["body"][:6000],
                "triggers": sk.get("triggers", [])} if sk else {"ok": False, "error": "Not found."}
    if kind == "routine":
        from . import rituals
        r = next((x for x in rituals._routines() if x["name"] == ref), None)
        if not r:
            return {"ok": False, "error": "Not found."}
        got = rituals._checked(_now().strftime("%Y-%m-%d"), r["name"])
        lines = [f"{'✓' if i['name'] in got else '·'} {i['name']}{' (core)' if i.get('core') else ''}" for i in r["items"]]
        return {"ok": True, "title": r["name"], "where": f"{r['window_start']}–{r['window_end']}",
                "body": "\n".join(lines) + (f"\n\n{r['notes']}" if r.get("notes") else "")}
    if kind == "account":
        from . import money
        a = next((x for x in money.accounts() if x["id"] == ref), None)
        if not a:
            return {"ok": False, "error": "Not found."}
        return {"ok": True, "title": f"{a['org'] or ''} {a['name'] or ''}".strip(), "where": "account",
                "body": f"Balance ${a['balance'] or 0:,.2f}" + (f" · available ${a['available']:,.2f}" if a["available"] is not None else "")
                + ("\nInvestment: not counted as spendable." if money.is_investment(a) else "")}
    if kind == "bill":
        with db.conn() as c:
            b = c.execute("SELECT name, amount, day FROM bills WHERE name=?", (ref,)).fetchone()
        return {"ok": True, "title": b["name"], "where": "bill", "body": f"${b['amount']:,.2f} on day {b['day']} of each month"} \
            if b else {"ok": False, "error": "Not found."}
    if kind == "plan":
        from . import fitness
        d = ((fitness._plan() or {}).get("days") or {}).get(ref)
        if not d:
            return {"ok": False, "error": "Not found."}
        return {"ok": True, "title": f"{ref.title()} · {d['focus']}", "where": "training plan",
                "body": "\n".join(f"{e['name']} · {e['sets']} x {e['reps']}" for e in d["exercises"]) or "No exercises listed."}
    if kind in ("session", "weight"):
        with db.conn() as c:
            if kind == "session":
                rows = c.execute("SELECT name, notes FROM sessions_done WHERE local_day=?", (ref,)).fetchall()
                body = "\n".join(f"{r['name'] or 'Session'}{': ' + r['notes'] if r['notes'] else ''}" for r in rows)
            else:
                rows = c.execute("SELECT lb FROM weights WHERE local_day=?", (ref,)).fetchall()
                body = ", ".join(f"{r['lb']:g} lb" for r in rows)
        return {"ok": True, "title": ref, "where": kind, "body": body or "Nothing logged."}
    if kind in ("social", "post"):
        from . import socials
        acc_id, _, post_id = ref.partition("|")
        c = next((x for x in socials.dashboard()["accounts"] if x["id"] == acc_id), None)
        if not c:
            return {"ok": False, "error": "Not connected any more."}
        if kind == "social":
            ch = c["change_7d"]
            body = (f"{c['followers'] if c['followers'] is not None else '—'} followers"
                    + (f" ({'+' if ch >= 0 else ''}{ch} this week)" if ch is not None else f" · tracking {c['days_tracked']} days")
                    + f"\n{c['latest'].get('posts') or '—'} posts" + (f" · {c['latest'].get('likes')} likes" if c["latest"].get("likes") else ""))
            return {"ok": True, "title": f"{c['platform_name']} @{c['username'] or ''}", "where": c["owner_name"], "body": body}
        p = next((x for x in c["posts"] if x["post_id"] == post_id), None)
        if not p:
            return {"ok": False, "error": "Not found."}
        stats = " · ".join(x for x in [f"{p['views']:,} views" if p["views"] is not None else "", f"{p['likes']:,} likes" if p["likes"] is not None else "",
                                        f"{p['comments']:,} comments" if p["comments"] is not None else ""] if x)
        return {"ok": True, "title": c["platform_name"] + " post", "where": c["owner_name"], "when": (p["posted_utc"] or "")[:10],
                "body": (p["caption"] or "(no caption)") + ("\n\n" + stats if stats else "") + (f"\n\n{p['url']}" if p["url"] else "")}
    return {"ok": False, "error": "Unknown item."}


# ---------- "find my notes on creatine" ----------
def find(q: str) -> dict:
    """Which items match the words: titles everywhere, plus the text of vault pages and memories."""
    words = [w for w in re.findall(r"[a-z0-9']+", (q or "").lower()) if len(w) > 2][:6]
    if not words:
        return {"ok": True, "query": q, "hits": []}
    rx = [re.compile(r"\b" + re.escape(w), re.I) for w in words]
    hits = []
    from . import vault
    root = vault.VAULT
    every = []
    for a in atoms()["atoms"]:
        its = a["items"]
        if a["key"] == "brain":   # every page, not just the newest shown in the atom
            its = [{"title": p["title"], "kind": "page", "ref": p["path"], "group": p["folder"]} for p in _vault_pages()]
        every.append((a, its))
    for a, its in every:
        for it in its:
            text = it["title"]
            if it["kind"] == "page" and root.exists():
                try:
                    text += " " + (root / it["ref"]).read_text(errors="ignore")[:20000]
                except OSError:
                    pass
            score = sum(1 for r in rx if r.search(text))
            if score == len(rx) or (len(rx) > 2 and score >= len(rx) - 1):
                hits.append({"atom": a["key"], "kind": it["kind"], "ref": it["ref"], "title": it["title"], "score": score})
    hits.sort(key=lambda h: -h["score"])
    return {"ok": True, "query": q, "hits": hits[:40]}
