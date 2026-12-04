"""MK XII: skills - topic playbooks loaded only when a message needs them.
Built-in skills live in server/skills/*.md (front matter: name, triggers as a|b|c). Skills he makes by voice live in
the database (and move into his vault in MK XIII). A matching skill is attached to his message as a [Skill] block,
so the always-on instructions stay small: faster, cheaper, more focused."""
import re
from pathlib import Path

from . import db

DIR = Path(__file__).parent / "skills"
SCHEMA = """CREATE TABLE IF NOT EXISTS custom_skills (name TEXT PRIMARY KEY, triggers TEXT NOT NULL, body TEXT NOT NULL,
  updated_utc TEXT NOT NULL, active INTEGER DEFAULT 1);"""
MAX_PER_MESSAGE = 2
_cache: dict | None = None


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _parse(text: str) -> dict | None:
    m = re.match(r"---\s*\n(.*?)\n---\s*\n(.*)", text, re.S)
    if not m:
        return None
    meta = dict(line.split(":", 1) for line in m.group(1).splitlines() if ":" in line)
    return {"name": meta.get("name", "").strip(), "triggers": [t.strip().lower() for t in meta.get("triggers", "").split("|") if t.strip()],
            "body": m.group(2).strip()}


def _builtin() -> list[dict]:
    global _cache
    if _cache is None:
        _cache = {}
        for f in sorted(DIR.glob("*.md")):
            sk = _parse(f.read_text())
            if sk and sk["name"]:
                _cache[f.stem] = sk
    return list(_cache.values())


def _custom() -> list[dict]:
    with db.conn() as c:
        rows = c.execute("SELECT name, triggers, body FROM custom_skills WHERE active=1").fetchall()
    return [{"name": r["name"], "triggers": [t.strip().lower() for t in r["triggers"].split("|") if t.strip()],
             "body": r["body"], "custom": True} for r in rows]


def _vault_skills() -> list[dict]:
    """Skills he (or Claude Code) wrote as pages in the vault's system/skills folder: a 'Triggers:' line, then steps.
    Pages Jarvis generated there are copies of the built-ins and are skipped."""
    from . import vault
    d = vault.VAULT / "system" / "skills"
    out = []
    if not d.exists():
        return out
    for p in d.glob("*.md"):
        t = p.read_text(encoding="utf-8", errors="ignore")
        if vault.GEN in t:
            continue
        m = re.search(r"^triggers:\s*(.+)$", t, re.I | re.M)
        if not m:
            continue
        trig = [x.strip().lower() for x in re.split(r"[|,]", m.group(1)) if x.strip()]
        body = (t[:m.start()] + t[m.end():]).strip()
        out.append({"name": p.stem, "triggers": trig, "body": body[:3000], "custom": True})
    return out


def all_skills() -> list[dict]:
    return _custom() + _vault_skills() + _builtin()


def _score(sk: dict, text: str) -> int:
    t = " " + text.lower() + " "
    return sum(1 for trig in sk["triggers"] if trig and trig in t)


def for_message(text: str, already: set[str] = frozenset()) -> list[dict]:
    """The skills this message needs (most relevant first), skipping ones already attached this conversation."""
    scored = [(s, _score(s, text)) for s in all_skills() if s["name"] not in already]
    scored = [x for x in scored if x[1] > 0]
    scored.sort(key=lambda x: (-x[1], not x[0].get("custom")))
    return [s for s, _ in scored[:MAX_PER_MESSAGE]]


def block(skills: list[dict]) -> str:
    return "\n\n".join(f"[Skill: {s['name']}]\n{s['body']}" for s in skills)


# ---------- tools: he can make his own skills by voice ----------
def _obj(props, required):
    return {"type": "object", "properties": props, "required": required, "additionalProperties": False}


def skill_save(name: str, triggers: list, instructions: str) -> dict:
    trig = "|".join(str(t).strip().lower() for t in triggers if str(t).strip())
    if not name.strip() or not trig or len(instructions.strip()) < 20:
        return {"ok": False, "error": "A skill needs a name, a few trigger phrases, and real instructions."}
    with db.conn() as c:
        c.execute("INSERT INTO custom_skills (name, triggers, body, updated_utc, active) VALUES (?,?,?,?,1) "
                  "ON CONFLICT(name) DO UPDATE SET triggers=excluded.triggers, body=excluded.body, "
                  "updated_utc=excluded.updated_utc, active=1", (name.strip()[:60], trig, instructions.strip()[:3000], db.now_utc()))
    db.log("skill saved", name)
    return {"ok": True, "skill": name.strip(), "triggers": trig.split("|")}


def skill_list() -> dict:
    return {"ok": True, "skills": [{"name": s["name"], "custom": bool(s.get("custom")), "triggers": s["triggers"][:6]}
                                   for s in all_skills()]}


def skill_remove(name: str) -> dict:
    with db.conn() as c:
        n = c.execute("UPDATE custom_skills SET active=0 WHERE lower(name)=lower(?)", (name.strip(),)).rowcount
    return {"ok": True, "removed": name} if n else {"ok": False, "error": f"No custom skill called {name}."}


TOOLS = [
    {"name": "skill_save", "strict": True,
     "description": "Create or update one of his own skills: a reusable playbook for something he does often (e.g. "
                    "'Sunday meal prep', 'church serving prep'). name, trigger phrases he'd say, and step-by-step "
                    "instructions for you. Draft it with him, read it back, save only after his yes.",
     "input_schema": _obj({"name": {"type": "string"}, "triggers": {"type": "array", "items": {"type": "string"}},
                           "instructions": {"type": "string"}}, ["name", "triggers", "instructions"])},
    {"name": "skill_list", "strict": True, "description": "List the skills you have (built-in and his own).",
     "input_schema": _obj({}, [])},
    {"name": "skill_remove", "strict": True, "description": "Remove one of his own skills.",
     "input_schema": _obj({"name": {"type": "string"}}, ["name"])},
]
HANDLERS = {t["name"]: globals()[t["name"]] for t in TOOLS}
