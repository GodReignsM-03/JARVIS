"""MK XV-b: his Instagram and TikTok - personal and Cross Spur - read-only.

Official APIs only: Instagram API with Instagram Login (professional accounts) and TikTok Login Kit (v2, sandbox).
J.A.R.V.I.S. can read followers and recent posts; he can never post, comment or message (no such permission asked).
App credentials live in .env (like his other keys); account tokens live in data/social_tokens.json (chmod 600, never in
backups or the database). Followers are snapshotted once a day so growth lines build up from the day he connects."""
import json
import os
import secrets
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

from . import config, db

TOKENS = config.ROOT / "data" / "social_tokens.json"
UA = {"User-Agent": "JARVIS-personal/1.0"}
REFRESH_EVERY_S = 6 * 3600       # numbers are checked at most every 6 hours (and right after connecting)
MANUAL_MIN_GAP_S = 10 * 60
PLATFORMS = {"ig": "Instagram", "tt": "TikTok"}
OWNERS = {"business": "Cross Spur", "personal": "Personal"}
IG_SCOPES = "instagram_business_basic,instagram_business_manage_insights"
TT_SCOPES = "user.info.basic,user.info.profile,user.info.stats,video.list"

SCHEMA = """
CREATE TABLE IF NOT EXISTS social_accounts (id TEXT PRIMARY KEY, platform TEXT NOT NULL, owner TEXT NOT NULL, username TEXT,
  ext_id TEXT, connected_utc TEXT, last_ok_utc TEXT, last_error TEXT);
CREATE TABLE IF NOT EXISTS social_daily (account_id TEXT NOT NULL, day TEXT NOT NULL, followers INTEGER, following INTEGER,
  posts INTEGER, likes INTEGER, PRIMARY KEY (account_id, day));
CREATE TABLE IF NOT EXISTS social_posts (account_id TEXT NOT NULL, post_id TEXT NOT NULL, posted_utc TEXT, caption TEXT,
  likes INTEGER, comments INTEGER, views INTEGER, url TEXT, kind TEXT, PRIMARY KEY (account_id, post_id));
"""


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


def _tz():
    from . import tools
    return tools.tz()


# ---------- secrets ----------
def _creds(platform: str) -> tuple[str, str]:
    if platform == "ig":
        return os.environ.get("IG_APP_ID", ""), os.environ.get("IG_APP_SECRET", "")
    return os.environ.get("TIKTOK_CLIENT_KEY", ""), os.environ.get("TIKTOK_CLIENT_SECRET", "")


def app_ready(platform: str) -> bool:
    a, b = _creds(platform)
    return bool(a and b)


def save_app(platform: str, app_id: str, app_secret: str) -> dict:
    """The developer-app keys he pastes in the setup box (never in chat). Kept in .env like his other keys."""
    app_id, app_secret = (app_id or "").strip(), (app_secret or "").strip()
    if platform not in PLATFORMS:
        return {"ok": False, "error": "Unknown platform."}
    bad = lambda s: not s or any(ch.isspace() for ch in s) or len(s) > 200
    if bad(app_id) or bad(app_secret):
        return {"ok": False, "error": "Both boxes are needed, copied exactly (no spaces)."}
    if platform == "ig" and not app_id.isdigit():
        return {"ok": False, "error": "The Instagram app ID is a number. Copy the Instagram app ID (not the Facebook one)."}
    sys.path.insert(0, str(config.ROOT / "scripts"))
    from launch import read_env, write_env
    env = read_env()
    keys = ("IG_APP_ID", "IG_APP_SECRET") if platform == "ig" else ("TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET")
    env[keys[0]], env[keys[1]] = app_id, app_secret
    write_env(env)
    os.environ[keys[0]], os.environ[keys[1]] = app_id, app_secret
    db.log("social app saved", PLATFORMS[platform])
    return {"ok": True}


def _tokens() -> dict:
    try:
        return json.loads(TOKENS.read_text())
    except Exception:
        return {}


def _save_tokens(t: dict) -> None:
    TOKENS.parent.mkdir(exist_ok=True)
    tmp = TOKENS.with_suffix(".tmp")
    tmp.write_text(json.dumps(t))
    os.chmod(tmp, 0o600)
    tmp.replace(TOKENS)


# ---------- HTTP ----------
class ApiError(Exception):
    pass


def _http(method: str, url: str, form: dict | None = None, body: dict | None = None, bearer: str | None = None) -> dict:
    headers = dict(UA)
    data = None
    if form is not None:
        data = urllib.parse.urlencode(form).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    elif body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    if bearer:
        headers["Authorization"] = f"Bearer {bearer}"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        try:
            detail = json.load(e)
        except Exception:
            detail = {}
        err = detail.get("error") if isinstance(detail, dict) else None
        if isinstance(err, dict):
            msg = err.get("message") or err.get("code") or ""
        else:
            msg = (detail.get("error_description") or detail.get("error_message") or err or "") if isinstance(detail, dict) else ""
        raise ApiError(f"HTTP {e.code}: {str(msg)[:200]}")
    except urllib.error.URLError as e:
        raise ApiError(f"couldn't reach the service ({e.reason})")


# ---------- connecting (OAuth) ----------
def redirect_uri(base: str) -> str:
    return base.rstrip("/") + "/api/social/callback"


def connect_url(platform: str, owner: str, base: str) -> dict:
    if platform not in PLATFORMS or owner not in OWNERS:
        return {"ok": False, "error": "Unknown account."}
    if not app_ready(platform):
        return {"ok": False, "error": f"Save the {PLATFORMS[platform]} app keys first (step 1)."}
    state = secrets.token_urlsafe(24)
    db.set_setting(f"social_state_{state}", json.dumps({"platform": platform, "owner": owner, "at": time.time()}))
    db.set_setting("social_public_base", base)
    cid, _ = _creds(platform)
    ru = redirect_uri(base)
    if platform == "ig":
        q = {"client_id": cid, "redirect_uri": ru, "response_type": "code", "scope": IG_SCOPES, "state": state,
             "force_reauth": "true"}   # always ask which account: he has two
        return {"ok": True, "url": "https://www.instagram.com/oauth/authorize?" + urllib.parse.urlencode(q)}
    q = {"client_key": cid, "redirect_uri": ru, "response_type": "code", "scope": TT_SCOPES, "state": state, "disable_auto_auth": "1"}
    return {"ok": True, "url": "https://www.tiktok.com/v2/auth/authorize/?" + urllib.parse.urlencode(q)}


def callback(code: str, state: str, error: str = "") -> dict:
    raw = db.get_setting(f"social_state_{state}") if state else None
    if not raw:
        return {"ok": False, "error": "That sign-in link expired or wasn't started here. Try Connect again."}
    db.set_setting(f"social_state_{state}", "")          # one use only
    st = json.loads(raw)
    if time.time() - st["at"] > 900:
        return {"ok": False, "error": "That sign-in took longer than 15 minutes. Try Connect again."}
    if error or not code:
        return {"ok": False, "error": f"{PLATFORMS[st['platform']]} didn't allow it ({error or 'no code'})."}
    platform, owner = st["platform"], st["owner"]
    base = db.get_setting("social_public_base") or ""
    try:
        tok = _exchange_ig(code, base) if platform == "ig" else _exchange_tt(code, base)
    except ApiError as e:
        return {"ok": False, "error": f"{PLATFORMS[platform]} sign-in failed: {e}"}
    acc_id = f"{platform}:{owner}"
    t = _tokens(); t[acc_id] = tok; _save_tokens(t)
    with db.conn() as c:
        c.execute("INSERT OR REPLACE INTO social_accounts (id, platform, owner, username, ext_id, connected_utc, last_ok_utc, last_error) "
                  "VALUES (?,?,?,?,?,?,NULL,NULL)", (acc_id, platform, owner, None, tok.get("ext_id"), db.now_utc()))
    r = refresh_account(acc_id)
    db.log("social connected", f"{OWNERS[owner]} {PLATFORMS[platform]}" + (f" @{r.get('username')}" if r.get("username") else ""))
    return {"ok": True, "account": acc_id, "username": r.get("username"), "warning": r.get("error")}


def connect_token(platform: str, owner: str, token: str) -> dict:
    """Instagram only: a read key made in Meta's dashboard (API setup -> Generate access tokens) for a tester account.
    Used because Meta's Unified login forces post/message/ads permissions; the dashboard key carries only what the
    app was given (instagram_business_basic + manage_insights). Checked against Instagram before it is kept."""
    if platform != "ig" or owner not in OWNERS:
        return {"ok": False, "error": "Keys can be pasted for Instagram only."}
    token = (token or "").strip()
    if not token or len(token) < 40 or len(token) > 1000 or any(ch.isspace() for ch in token):
        return {"ok": False, "error": "That doesn't look like an Instagram key. Copy the whole key from Meta and paste it again."}
    try:
        me = _http("GET", "https://graph.instagram.com/me?" + urllib.parse.urlencode({"fields": "user_id,username", "access_token": token}))
    except ApiError as e:
        return {"ok": False, "error": f"Instagram didn't accept that key ({e})."}
    uid = str(me.get("user_id") or me.get("id") or "")
    acc_id = f"ig:{owner}"
    t = _tokens()
    for other, tok in t.items():
        if other != acc_id and other.startswith("ig:") and uid and str(tok.get("ext_id")) == uid:
            return {"ok": False, "error": f"That key is for @{me.get('username')}, which is already connected as "
                                         f"{OWNERS[other.split(':')[1]]}. Generate the key on the other account's row."}
    t[acc_id] = {"access": token, "expires": time.time() + 60 * 86400, "ext_id": uid, "pasted": True}
    _save_tokens(t)
    with db.conn() as c:
        c.execute("INSERT OR REPLACE INTO social_accounts (id, platform, owner, username, ext_id, connected_utc, last_ok_utc, last_error) "
                  "VALUES (?,?,?,?,?,?,NULL,NULL)", (acc_id, "ig", owner, me.get("username"), uid, db.now_utc()))
    r = refresh_account(acc_id)
    db.log("social connected", f"{OWNERS[owner]} Instagram @{me.get('username')} (pasted key)")
    return {"ok": True, "account": acc_id, "username": me.get("username"), "warning": r.get("error")}


def _exchange_ig(code: str, base: str) -> dict:
    cid, sec = _creds("ig")
    r = _http("POST", "https://api.instagram.com/oauth/access_token",
              form={"client_id": cid, "client_secret": sec, "grant_type": "authorization_code", "redirect_uri": redirect_uri(base),
                    "code": code.split("#")[0]})
    if isinstance(r.get("data"), list) and r["data"]:
        r = r["data"][0]
    short, uid = r.get("access_token"), str(r.get("user_id", ""))
    if not short:
        raise ApiError("no access token returned")
    q = urllib.parse.urlencode({"grant_type": "ig_exchange_token", "client_secret": sec, "access_token": short})
    ll = _http("GET", "https://graph.instagram.com/access_token?" + q)          # long-lived: ~60 days, renewable
    return {"access": ll.get("access_token", short), "expires": time.time() + float(ll.get("expires_in", 3600)), "ext_id": uid}


def _exchange_tt(code: str, base: str) -> dict:
    cid, sec = _creds("tt")
    r = _http("POST", "https://open.tiktokapis.com/v2/oauth/token/",
              form={"client_key": cid, "client_secret": sec, "code": code, "grant_type": "authorization_code",
                    "redirect_uri": redirect_uri(base)})
    if not r.get("access_token"):
        raise ApiError(r.get("error_description") or r.get("error") or "no access token returned")
    return {"access": r["access_token"], "expires": time.time() + float(r.get("expires_in", 86400)),
            "refresh": r.get("refresh_token"), "refresh_expires": time.time() + float(r.get("refresh_expires_in", 31536000)),
            "ext_id": r.get("open_id"), "scope": r.get("scope", "")}


def _fresh_token(acc_id: str) -> str:
    """A working access token, renewed when needed (Instagram: 60-day token renewed with 10 days left;
    TikTok: 24-hour token renewed from the year-long refresh token)."""
    t = _tokens()
    tok = t.get(acc_id)
    if not tok:
        raise ApiError("not connected")
    now = time.time()
    if acc_id.startswith("ig:"):
        if tok["expires"] - now < 10 * 86400:
            if tok["expires"] <= now:
                raise ApiError("the Instagram key expired: paste a new one from Meta")
            r = _http("GET", "https://graph.instagram.com/refresh_access_token?" +
                      urllib.parse.urlencode({"grant_type": "ig_refresh_token", "access_token": tok["access"]}))
            tok.update(access=r["access_token"], expires=now + float(r.get("expires_in", 5184000)))
            t[acc_id] = tok; _save_tokens(t)
        return tok["access"]
    if tok["expires"] - now < 300:
        if not tok.get("refresh") or tok.get("refresh_expires", 0) <= now:
            raise ApiError("the TikTok sign-in expired: connect it again")
        cid, sec = _creds("tt")
        r = _http("POST", "https://open.tiktokapis.com/v2/oauth/token/",
                  form={"client_key": cid, "client_secret": sec, "grant_type": "refresh_token", "refresh_token": tok["refresh"]})
        if not r.get("access_token"):
            raise ApiError(r.get("error_description") or "TikTok refused to renew the sign-in: connect it again")
        tok.update(access=r["access_token"], expires=now + float(r.get("expires_in", 86400)),
                   refresh=r.get("refresh_token", tok["refresh"]),
                   refresh_expires=now + float(r.get("refresh_expires_in", tok.get("refresh_expires", 0) - now)))
        t[acc_id] = tok; _save_tokens(t)
    return tok["access"]


# ---------- reading numbers ----------
def _fetch_ig(token: str) -> tuple[dict, list[dict]]:
    p = _http("GET", "https://graph.instagram.com/me?" + urllib.parse.urlencode(
        {"fields": "user_id,username,followers_count,follows_count,media_count", "access_token": token}))
    prof = {"username": p.get("username"), "followers": p.get("followers_count"), "following": p.get("follows_count"),
            "posts": p.get("media_count"), "likes": None}
    m = _http("GET", "https://graph.instagram.com/me/media?" + urllib.parse.urlencode(
        {"fields": "id,caption,media_type,permalink,timestamp,like_count,comments_count", "limit": 20, "access_token": token}))
    posts = []
    for i, x in enumerate(m.get("data", [])):
        views = None
        if i < 8:                                    # views need one call per post: only the newest few
            try:
                ins = _http("GET", f"https://graph.instagram.com/{x['id']}/insights?" +
                            urllib.parse.urlencode({"metric": "views", "access_token": token}))
                vals = (ins.get("data") or [{}])[0].get("values") or [{}]
                views = vals[0].get("value")
            except ApiError:
                pass
        posts.append({"id": str(x["id"]), "posted": x.get("timestamp"), "caption": (x.get("caption") or "")[:300],
                      "likes": x.get("like_count"), "comments": x.get("comments_count"), "views": views,
                      "url": x.get("permalink"), "kind": (x.get("media_type") or "").lower()})
    return prof, posts


def _fetch_tt(token: str) -> tuple[dict, list[dict]]:
    u = _http("GET", "https://open.tiktokapis.com/v2/user/info/?" + urllib.parse.urlencode(
        {"fields": "open_id,username,display_name,follower_count,following_count,likes_count,video_count"}), bearer=token)
    err = (u.get("error") or {})
    if err.get("code") not in (None, "ok"):
        raise ApiError(f"{err.get('code')}: {err.get('message', '')}"[:200])
    user = (u.get("data") or {}).get("user") or {}
    prof = {"username": user.get("username") or user.get("display_name"), "followers": user.get("follower_count"),
            "following": user.get("following_count"), "posts": user.get("video_count"), "likes": user.get("likes_count")}
    posts = []
    try:
        v = _http("POST", "https://open.tiktokapis.com/v2/video/list/?" + urllib.parse.urlencode(
            {"fields": "id,title,video_description,create_time,share_url,view_count,like_count,comment_count"}),
            body={"max_count": 20}, bearer=token)
        for x in (v.get("data") or {}).get("videos") or []:
            posts.append({"id": str(x["id"]), "posted": datetime.fromtimestamp(int(x.get("create_time") or 0), timezone.utc).isoformat(),
                          "caption": (x.get("title") or x.get("video_description") or "")[:300], "likes": x.get("like_count"),
                          "comments": x.get("comment_count"), "views": x.get("view_count"), "url": x.get("share_url"), "kind": "video"})
    except ApiError:
        pass   # followers still count even if the video list is refused
    return prof, posts


def refresh_account(acc_id: str) -> dict:
    try:
        token = _fresh_token(acc_id)
        prof, posts = (_fetch_ig if acc_id.startswith("ig:") else _fetch_tt)(token)
    except ApiError as e:
        with db.conn() as c:
            c.execute("UPDATE social_accounts SET last_error=? WHERE id=?", (str(e)[:300], acc_id))
        return {"ok": False, "error": str(e)}
    day = datetime.now(_tz()).strftime("%Y-%m-%d")
    with db.conn() as c:
        c.execute("UPDATE social_accounts SET username=?, last_ok_utc=?, last_error=NULL WHERE id=?",
                  (prof.get("username"), db.now_utc(), acc_id))
        c.execute("INSERT OR REPLACE INTO social_daily VALUES (?,?,?,?,?,?)",
                  (acc_id, day, prof.get("followers"), prof.get("following"), prof.get("posts"), prof.get("likes")))
        for p in posts:
            c.execute("INSERT OR REPLACE INTO social_posts VALUES (?,?,?,?,?,?,?,?,?)",
                      (acc_id, p["id"], p["posted"], p["caption"], p["likes"], p["comments"], p["views"], p["url"], p["kind"]))
    return {"ok": True, "username": prof.get("username"), "followers": prof.get("followers")}


def accounts() -> list[dict]:
    with db.conn() as c:
        return [dict(r) for r in c.execute("SELECT * FROM social_accounts ORDER BY owner, platform")]


def connected() -> bool:
    return bool(accounts())


def refresh_all(force: bool = False) -> dict:
    last = float(db.get_setting("social_last_fetch") or 0)
    if not force and time.time() - last < REFRESH_EVERY_S:
        return {"ok": True, "skipped": True}
    if force and time.time() - last < MANUAL_MIN_GAP_S:
        return {"ok": False, "why": "checked less than 10 minutes ago"}
    db.set_setting("social_last_fetch", str(time.time()))
    out = {a["id"]: refresh_account(a["id"]) for a in accounts()}
    return {"ok": True, "accounts": out}


def disconnect(acc_id: str) -> dict:
    t = _tokens(); t.pop(acc_id, None); _save_tokens(t)
    with db.conn() as c:
        c.execute("DELETE FROM social_accounts WHERE id=?", (acc_id,))
    db.log("social disconnected", acc_id)
    return {"ok": True}


# ---------- what the screens and his voice use ----------
def _days(n: int) -> list[str]:
    t = datetime.now(_tz()).date()
    return [(t - timedelta(days=i)).isoformat() for i in range(n - 1, -1, -1)]


def account_card(a: dict) -> dict:
    days = _days(30)
    with db.conn() as c:
        rows = {r["day"]: dict(r) for r in c.execute("SELECT * FROM social_daily WHERE account_id=? AND day>=?", (a["id"], days[0]))}
        posts = [dict(r) for r in c.execute("SELECT * FROM social_posts WHERE account_id=? ORDER BY posted_utc DESC LIMIT 12", (a["id"],))]
    series, carry = [], None
    for d in days:
        if d in rows and rows[d]["followers"] is not None:
            carry = rows[d]["followers"]
        series.append(carry)
    now = next((v for v in reversed(series) if v is not None), None)
    week = series[-8] if len(series) >= 8 else None
    first_known = next((i for i, v in enumerate(series) if v is not None), None)
    change = (now - week) if (now is not None and week is not None) else None
    best = max(posts[:10], key=lambda p: (p["views"] or 0, p["likes"] or 0), default=None)
    return {"id": a["id"], "platform": a["platform"], "platform_name": PLATFORMS[a["platform"]], "owner": a["owner"],
            "owner_name": OWNERS[a["owner"]], "username": a["username"], "followers": now, "change_7d": change,
            "days_tracked": (30 - first_known) if first_known is not None else 0, "series": series,
            "latest": rows.get(days[-1]) or {}, "posts": posts, "best": best, "error": a["last_error"], "last_ok": a["last_ok_utc"]}


def dashboard() -> dict:
    cards = [account_card(a) for a in accounts()]
    total = lambda owner: sum(c["followers"] or 0 for c in cards if c["owner"] == owner)
    tch = lambda owner: sum(c["change_7d"] or 0 for c in cards if c["owner"] == owner)
    return {"apps": {p: app_ready(p) for p in PLATFORMS}, "accounts": cards,
            "connected": {f"{p}:{o}": any(c["id"] == f"{p}:{o}" for c in cards) for p in PLATFORMS for o in OWNERS},
            "totals": {o: {"followers": total(o), "change_7d": tch(o)} for o in OWNERS},
            "redirect": redirect_uri(db.get_setting("social_public_base") or "")}


def _n(x) -> str:
    return f"{x:,}" if isinstance(x, int) else str(x)


def spoken(owner: str | None = None, platform: str | None = None) -> str:
    cards = [c for c in dashboard()["accounts"] if (not owner or c["owner"] == owner) and (not platform or c["platform"] == platform)]
    if not cards:
        who = {"business": "Cross Spur's", "personal": "your personal"}.get(owner, "your")
        what = PLATFORMS.get(platform) or "Instagram and TikTok"
        return f"Sir, {who} {what} {'is' if platform else 'are'} not connected yet. Set it up under Connect socials."
    bits = []
    for c in cards:
        if c["followers"] is None:
            continue
        ch = c["change_7d"]
        trend = "" if ch is None else ", level this week" if ch == 0 else f", {'up' if ch > 0 else 'down'} {abs(ch):,} this week"
        who = f"{c['owner_name']} {c['platform_name']}" if not owner else c["platform_name"]
        bits.append(f"{who} is at {_n(c['followers'])} followers{trend}")
    s = "Sir, " + "; ".join(bits) + "." if bits else "Sir, I don't have numbers yet; they come in after the first check."
    best = max((c["best"] for c in cards if c["best"]), key=lambda p: (p["views"] or 0, p["likes"] or 0), default=None)
    if best and (best["views"] or best["likes"]):
        what = (best["caption"] or "your latest post").split("\n")[0][:60]
        s += f" Best recent post: {what}, with {_n(best['views']) + ' views' if best['views'] else _n(best['likes']) + ' likes'}."
    if any(c["days_tracked"] and c["days_tracked"] < 7 for c in cards):
        s += " Weekly growth fills in after a week of tracking."
    return s


def socials_status(owner: str, platform: str) -> dict:
    d = dashboard()
    keep = [c for c in d["accounts"] if (owner in ("", "all") or c["owner"] == owner) and (platform in ("", "all") or c["platform"] == platform)]
    return {"ok": True, "accounts": [{k: c[k] for k in ("owner_name", "platform_name", "username", "followers", "change_7d", "days_tracked", "error")}
                                     | {"recent_posts": [{k: p[k] for k in ("caption", "posted_utc", "views", "likes", "comments")} for p in c["posts"][:6]]}
                                     for c in keep],
            "note": "Read-only: you can't post, comment or message on these accounts."}


def _obj(props, required):
    return {"type": "object", "properties": props, "required": required, "additionalProperties": False}


TOOLS = [
    {"name": "socials_status", "strict": True,
     "description": "His Instagram and TikTok numbers (read-only): followers, change this week, recent posts with views/likes. "
                    "owner: 'business' (Cross Spur), 'personal', or 'all'; platform: 'ig', 'tt', or 'all'. For 'how's Cross Spur "
                    "growing', 'how's my TikTok doing', 'which post did best'.",
     "input_schema": _obj({"owner": {"type": "string", "enum": ["business", "personal", "all"]},
                           "platform": {"type": "string", "enum": ["ig", "tt", "all"]}}, ["owner", "platform"])},
]
HANDLERS = {"socials_status": socials_status}
