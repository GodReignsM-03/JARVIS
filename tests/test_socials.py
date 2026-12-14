"""MK XV-b: Instagram + TikTok connections, end to end against stand-in servers (no network, no real accounts).
Run: JARVIS_DB=/tmp/x.db python tests/test_socials.py  (uses a throwaway database and token file)."""
import json
import os
import sys
import tempfile
import time
import urllib.parse
from pathlib import Path

tmp = Path(tempfile.mkdtemp())
os.environ.setdefault("JARVIS_DB", str(tmp / "t.db"))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from server import db, socials  # noqa: E402

socials.TOKENS = tmp / "tokens.json"
db.init()
os.environ.update(IG_APP_ID="123456", IG_APP_SECRET="igsecret", TIKTOK_CLIENT_KEY="ttkey", TIKTOK_CLIENT_SECRET="ttsecret")
calls, fails = [], []
followers = {"ig": 812, "tt": 4310}


def fake_http(method, url, form=None, body=None, bearer=None):
    calls.append((method, url.split("?")[0], form, bearer))
    u = url.split("?")[0]
    if u == "https://api.instagram.com/oauth/access_token":
        assert form["client_secret"] == "igsecret" and form["redirect_uri"].endswith("/api/social/callback")
        return {"access_token": "ig-short", "user_id": 777}
    if u == "https://graph.instagram.com/access_token":
        return {"access_token": "ig-long", "token_type": "bearer", "expires_in": 5184000}
    if u == "https://graph.instagram.com/refresh_access_token":
        return {"access_token": "ig-long-2", "expires_in": 5184000}
    if u == "https://graph.instagram.com/me":
        return {"user_id": "777", "username": "crossspurco", "followers_count": followers["ig"], "follows_count": 90, "media_count": 41}
    if u == "https://graph.instagram.com/me/media":
        return {"data": [{"id": "m1", "caption": "New buckle drop", "media_type": "VIDEO", "permalink": "https://ig/p/m1",
                          "timestamp": "2026-12-12T18:00:00+0000", "like_count": 120, "comments_count": 9}]}
    if u.startswith("https://graph.instagram.com/m1/insights"):
        return {"data": [{"name": "views", "values": [{"value": 5400}]}]}
    if u == "https://open.tiktokapis.com/v2/oauth/token/":
        if form["grant_type"] == "refresh_token":
            return {"access_token": "tt-2", "expires_in": 86400, "refresh_token": "tt-r2", "refresh_expires_in": 31536000}
        return {"access_token": "tt-1", "expires_in": 86400, "open_id": "oid", "refresh_token": "tt-r1",
                "refresh_expires_in": 31536000, "scope": socials.TT_SCOPES}
    if u == "https://open.tiktokapis.com/v2/user/info/":
        assert bearer in ("tt-1", "tt-2")
        return {"data": {"user": {"username": "aldo.personal", "follower_count": followers["tt"], "following_count": 300,
                                  "likes_count": 98000, "video_count": 55}}, "error": {"code": "ok"}}
    if u == "https://open.tiktokapis.com/v2/video/list/":
        return {"data": {"videos": [{"id": "v1", "title": "Morning routine", "create_time": int(time.time()) - 86400,
                                     "share_url": "https://tt/v1", "view_count": 22000, "like_count": 1800, "comment_count": 40}]},
                "error": {"code": "ok"}}
    raise AssertionError("unexpected call " + url)


socials._http = fake_http
check = lambda ok, what: None if ok else fails.append(what)

# connecting Cross Spur's Instagram
r = socials.connect_url("ig", "business", "https://jarvis.example")
check(r["ok"] and "instagram.com/oauth/authorize" in r["url"] and "instagram_business_basic" in r["url"], "instagram sign-in link")
state = urllib.parse.parse_qs(urllib.parse.urlparse(r["url"]).query)["state"][0]
r = socials.callback("thecode#_", state)
check(r["ok"] and r["username"] == "crossspurco", f"instagram connects: {r}")
check(socials.callback("thecode", state)["ok"] is False, "a sign-in link works only once")
check(os.stat(socials.TOKENS).st_mode & 0o077 == 0, "token file is private (600)")
check("ig-long" in socials.TOKENS.read_text() and "ig-long" not in json.dumps(socials.dashboard()), "token kept out of the screen data")

# connecting his personal TikTok
r = socials.connect_url("tt", "personal", "https://jarvis.example")
state = urllib.parse.parse_qs(urllib.parse.urlparse(r["url"]).query)["state"][0]
r = socials.callback("ttcode", state)
check(r["ok"] and r["username"] == "aldo.personal", f"tiktok connects: {r}")
check(socials.callback("x", "made-up-state")["ok"] is False, "unknown state refused")

# renewals: TikTok's 24 h token from its refresh token; Instagram's 60-day token near expiry
t = socials._tokens(); t["tt:personal"]["expires"] = time.time() - 10; t["ig:business"]["expires"] = time.time() + 3 * 86400
socials._save_tokens(t)
followers.update(ig=830, tt=4400)
db.set_setting("social_last_fetch", "0")
r = socials.refresh_all()
check(all(x["ok"] for x in r["accounts"].values()), f"refresh after renewals: {r}")
t = socials._tokens()
check(t["tt:personal"]["access"] == "tt-2" and t["ig:business"]["access"] == "ig-long-2", "tokens renewed")

d = socials.dashboard()
biz = next(c for c in d["accounts"] if c["id"] == "ig:business")
check(biz["followers"] == 830 and biz["best"]["views"] == 5400, f"business card: {biz['followers']}, {biz['best']}")
check(d["totals"]["personal"]["followers"] == 4400, "personal total")
s = socials.spoken("business")
check("830" in s and "New buckle drop" in s, "spoken summary: " + s)
check("Morning routine" in socials.spoken("personal", "tt"), "spoken personal tiktok")
check(socials.socials_status("all", "all")["ok"], "brain tool")
check(socials.disconnect("tt:personal")["ok"] and "tt:personal" not in socials._tokens(), "disconnect removes the token")
# a key pasted from Meta's dashboard (the route Meta leaves for read-only Instagram)
check(not socials.connect_token("ig", "personal", "short")["ok"], "rejects a junk key")
check(not socials.connect_token("tt", "personal", "x" * 60)["ok"], "pasted keys are Instagram only")
r = socials.connect_token("ig", "personal", "IGAA" + "k" * 60)
check(not r["ok"] and "already connected" in r["error"], "same Instagram account can't fill both rows: " + str(r))
socials.disconnect("ig:business")
r = socials.connect_token("ig", "personal", "IGAA" + "k" * 60)
check(r["ok"] and r["username"] == "crossspurco" and socials._tokens()["ig:personal"]["access"].startswith("IGAA"), "pasted key connects: " + str(r))
check("IGAA" not in json.dumps(socials.dashboard()), "pasted key kept out of the screen data")
print("FAIL: " + "; ".join(fails) if fails else "socials: connect, tokens private, renewals, numbers, voice, disconnect: OK")
print("errors:", fails or "none")
