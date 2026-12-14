"""Jarvis web server. Serves ONLY the allowlisted web/ files plus the /api routes."""
import asyncio
import urllib.parse
import json
import time

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse

from zoneinfo import ZoneInfo

from . import backup, brain, config, db, proactive, push, scheduler, voice

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
_tts_lock = asyncio.Lock()  # asyncio locks hand over in arrival order
_server_info: dict = {}

STATIC = {  # explicit allowlist: nothing else is ever served
    "/": ("index.html", "text/html"),
    "/app.js": ("app.js", "text/javascript"),
    "/orb.js": ("orb.js", "text/javascript"),
    "/style.css": ("style.css", "text/css"),
    "/v2.css": ("v2.css", "text/css"),
    "/v2.js": ("v2.js", "text/javascript"),
    "/inside.js": ("inside.js", "text/javascript"),
    "/sw.js": ("sw.js", "text/javascript"),
    "/manifest.json": ("manifest.json", "application/manifest+json"),
    "/terms": ("terms.html", "text/html"),
    "/privacy": ("privacy.html", "text/html"),
    "/app-icon.png": ("app-icon.png", "image/png"),
    "/icon-192.png": ("icon-192.png", "image/png"),
    "/icon-512.png": ("icon-512.png", "image/png"),
    "/apple-touch-icon.png": ("icon-192.png", "image/png"),
    # Inter (SIL Open Font License), bundled so the look is the same on Windows and iPhone
    "/fonts/inter-light.woff2": ("fonts/inter-light.woff2", "font/woff2"),
    "/fonts/inter-regular.woff2": ("fonts/inter-regular.woff2", "font/woff2"),
    "/fonts/inter-medium.woff2": ("fonts/inter-medium.woff2", "font/woff2"),
    "/fonts/inter-semibold.woff2": ("fonts/inter-semibold.woff2", "font/woff2"),
}


@app.middleware("http")
async def security_headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Referrer-Policy"] = "no-referrer"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    resp.headers["Cache-Control"] = "no-store"
    return resp


def _vault_connected() -> bool:
    from . import vault
    return vault.connected()


def _vault_status():
    try:
        from . import vault
        return vault.status()
    except Exception as e:
        return {"error": type(e).__name__}


def _money_status():
    try:
        from . import money
        return money.status() if money.connected() else None
    except Exception as e:
        return {"error": f"{type(e).__name__}"}


@app.get("/api/health")
async def health():
    return {
        "ok": True,
        "version": config.VERSION,
        "mark": config.MARK,
        "model": config.MODEL,
        "model_known": config.MODEL in config.KNOWN_MODELS,
        "brain_configured": config.brain_configured(),
        "voice_loaded": voice.loaded(),
        "hearing": config.hearing_mode(),
        "server": _server_info,
        "fast": config.FAST,
        "notification_devices": push.count(),
        "safe_mode": brain._safe_mode, "web_search": brain._web_ok, "money": _money_status(), "vault": _vault_status(),
        "last_error": brain.last_error,
        "backup": backup.status(),
    }


async def _small_json(request: Request) -> dict:
    raw = await request.body()
    if len(raw) > 8192:
        raise HTTPException(413, "request too large")
    try:
        return json.loads(raw or b"{}")
    except ValueError:
        raise HTTPException(400, "invalid JSON")


@app.get("/api/dashboard")
async def dashboard():
    """Everything the HUD panels show, straight from the database."""
    def build():
        from . import spend, tools
        rem = tools.list_reminders()["reminders"][:6]
        overdue = [r for r in tools.routines_status()["routines"] if r["overdue"]]
        hidden = {"backup", "time zone", "nudges"}
        act = [a for a in tools.recent_activity(72)["activity"] if a["action"] not in hidden][:8]
        from . import fitness, gcal, gmail, jobs, money, rituals, weekly
        return {"reminders": rem, "overdue": overdue, "water": tools.water_status(), "activity": act,
                "month_usd": round(spend.month_to_date(), 2), "cap_usd": spend.CAP, "calendar_connected": gcal.connected(),
                "calendar_today": gcal.today_events(), "fuel": fitness.nutrition_today(),
                "training": fitness.training_card(),
                "priorities": weekly.current_priorities(),
                "gmail_ready": gmail.ready(), "gscript_current": gmail.script_current(), "mail": gmail.counts(),
                "money": money.dashboard(), "money_connected": money.connected(), "routine": rituals.dashboard(),
                "reports": jobs.dashboard(), "vault_connected": _vault_connected()}
    return await asyncio.to_thread(build)


@app.get("/api/vitals")
async def vitals_api():
    """MK XV: his six vitals with trends, from his own data."""
    from . import vitals
    return await asyncio.to_thread(vitals.all_vitals)


@app.get("/api/socials")
async def socials_api():
    from . import socials
    return await asyncio.to_thread(socials.dashboard)


def _public_base(request: Request) -> str:
    proto = request.headers.get("x-forwarded-proto", request.url.scheme)
    host = request.headers.get("x-forwarded-host", request.headers.get("host", ""))
    return f"{proto}://{host}"


@app.post("/api/social/app")
async def social_app(request: Request):
    """The Instagram / TikTok developer-app keys, pasted in the setup box (never in chat)."""
    from . import socials
    b = await _small_json(request)
    socials.init()
    db.set_setting("social_public_base", _public_base(request))
    return await asyncio.to_thread(socials.save_app, str(b.get("platform", "")), str(b.get("id", "")), str(b.get("secret", "")))


@app.post("/api/social/token")
async def social_token(request: Request):
    """An Instagram read key generated in Meta's dashboard, pasted in the setup box (never in chat)."""
    from . import socials
    b = await _small_json(request)
    socials.init()
    return await asyncio.to_thread(socials.connect_token, str(b.get("platform", "")), str(b.get("owner", "")), str(b.get("token", "")))


@app.get("/api/social/connect")
async def social_connect(request: Request, platform: str = "", owner: str = ""):
    from . import socials
    r = socials.connect_url(platform, owner, _public_base(request))
    if not r["ok"]:
        return Response(status_code=303, headers={"Location": "/?social=fail&msg=" + urllib.parse.quote(r["error"])})
    return Response(status_code=303, headers={"Location": r["url"]})


@app.get("/api/social/callback")
async def social_callback(code: str = "", state: str = "", error: str = "", error_description: str = ""):
    from . import socials
    r = await asyncio.to_thread(socials.callback, code, state, error_description or error)
    msg = (("Connected" + (f" @{r['username']}" if r.get("username") else "")) if r["ok"] else r["error"])
    if r.get("ok") and r.get("warning"):
        msg += f" (first check: {r['warning']})"
    return Response(status_code=303, headers={"Location": f"/?social={'ok' if r['ok'] else 'fail'}&msg=" + urllib.parse.quote(msg)})


@app.post("/api/social/refresh")
async def social_refresh():
    from . import socials
    return await asyncio.to_thread(socials.refresh_all, True)


@app.post("/api/social/disconnect")
async def social_disconnect(request: Request):
    from . import socials
    b = await _small_json(request)
    acc = str(b.get("account", ""))
    if acc not in {f"{p}:{o}" for p in socials.PLATFORMS for o in socials.OWNERS}:
        return {"ok": False, "error": "Unknown account."}
    return await asyncio.to_thread(socials.disconnect, acc)


@app.get("/api/brainmap")
async def brainmap_api():
    """MK XV.2: Inside the Core: the parts of his life as atoms, from real data only."""
    from . import brainmap
    return await asyncio.to_thread(brainmap.atoms)


@app.get("/api/brainmap/item")
async def brainmap_item(kind: str = "", ref: str = ""):
    from . import brainmap
    return await asyncio.to_thread(brainmap.item, kind, ref)


@app.get("/api/brainmap/find")
async def brainmap_find(q: str = ""):
    from . import brainmap
    return await asyncio.to_thread(brainmap.find, q[:200])


@app.get("/api/calendar/script")
async def calendar_script():
    from . import gcal
    return Response(gcal.script_text(), media_type="text/plain")


@app.get("/api/laptop-voice.zip")
async def laptop_voice_zip(request: Request):
    """The laptop voice helper: the server's own voice code + a small helper + a Windows installer, in one zip."""
    import io
    import zipfile
    proto = request.headers.get("x-forwarded-proto", request.url.scheme)
    host = request.headers.get("x-forwarded-host", request.headers.get("host", ""))
    origin = f"{proto}://{host}"
    base = config.ROOT / "laptop_voice"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("JarvisVoice/install.bat", (base / "install.bat").read_text().replace("\r\n", "\n").replace("\n", "\r\n"))
        z.writestr("JarvisVoice/voice_helper.py", (base / "voice_helper.py").read_text())
        z.writestr("JarvisVoice/fetch_models.py", (base / "fetch_models.py").read_text())
        z.writestr("JarvisVoice/jarvisvoice/__init__.py", "")
        z.writestr("JarvisVoice/jarvisvoice/voice.py", (config.ROOT / "server" / "voice.py").read_text())
        z.writestr("JarvisVoice/jarvisvoice/config.py",
                   "import os\nfrom pathlib import Path\nVOICE_MODEL_DIR = Path(os.environ['JARVIS_VOICE_DIR'])\n")
        z.writestr("JarvisVoice/allowed_origin.txt", origin + "\n")
        z.writestr("JarvisVoice/README.txt", "Double-click install.bat. It installs Jarvis's laptop voice (the same voice as "
                   "the server, made on this computer so he answers faster) and starts it with Windows.\r\n")
    return Response(buf.getvalue(), media_type="application/zip",
                    headers={"Content-Disposition": 'attachment; filename="JarvisVoice.zip"'})


@app.get("/api/vault/key")
async def vault_key():
    """The vault's public deploy key (safe to show: it only lets this server write to the one repo it's added to)."""
    from . import vault
    return {"key": await asyncio.to_thread(vault.public_key), "connected": vault.connected()}


@app.post("/api/vault/connect")
async def vault_connect(body: dict):
    from . import vault
    return await asyncio.to_thread(vault.connect, str(body.get("repo", "")))


@app.get("/api/report/{rid}")
async def report(rid: int):
    """One finished report, shown full on screen."""
    from . import jobs
    r = await asyncio.to_thread(jobs.full, rid)
    if not r:
        raise HTTPException(404)
    return r


@app.post("/api/money/connect")
async def money_connect(body: dict):
    """Paste the SimpleFIN setup token here (not into chat); it becomes a read-only access link kept in .env."""
    from . import money
    return await asyncio.to_thread(money.connect, str(body.get("token", "")))


@app.post("/api/google/check")
async def google_check():
    """After updating the Google script: does it now support email?"""
    from . import gmail
    return {"ok": await asyncio.to_thread(gmail.check_ready)}


@app.post("/api/calendar/connect")
async def calendar_connect(request: Request):
    from . import gcal
    url = str((await _small_json(request)).get("url", ""))
    return await asyncio.to_thread(gcal.connect, url)


@app.get("/api/push/key")
async def push_key():
    return {"key": await asyncio.to_thread(push.public_key)}


@app.post("/api/push/subscribe")
async def push_subscribe(request: Request):
    sub = await _small_json(request)
    if not str(sub.get("endpoint", "")).startswith("https://") or "keys" not in sub:
        raise HTTPException(400, "bad subscription")
    push.subscribe(sub)
    result = await asyncio.to_thread(push.send, "Jarvis", "Notifications are on, sir. Reminders will reach you here.")
    return {"ok": result["sent"] > 0, **result}


@app.post("/api/timezone")
async def set_timezone(request: Request):
    tz = str((await _small_json(request)).get("tz", ""))
    if tz in ("UTC", "Etc/UTC", "GMT"):
        return {"ok": True, "ignored": "device reports UTC; keeping the saved time zone"}
    try:
        ZoneInfo(tz)
    except Exception:
        raise HTTPException(400, "unknown time zone")
    if db.get_setting("timezone") != tz:
        db.set_setting("timezone", tz)
        db.log("time zone", tz)
    return {"ok": True}


async def _json_body(request: Request) -> dict:
    raw = await request.body()
    if len(raw) > 8192:
        raise HTTPException(413, "request too large")
    try:
        body = json.loads(raw or b"{}")
    except ValueError:
        raise HTTPException(400, "invalid JSON")
    text = str(body.get("text", "")).strip()
    if not text or len(text) > config.MAX_TEXT:
        raise HTTPException(400, "text missing or too long")
    body["text"] = text
    return body


@app.post("/api/tts")
async def tts(request: Request):
    body = await _json_body(request)
    tone = str(body.get("tone", voice.DEFAULT_TONE))
    t0 = time.monotonic()
    try:
        # One phrase at a time, first come first served: the first sentence gets the whole processor
        # instead of competing with the rest of the answer (that competition cost ~4x on a small server).
        async with _tts_lock:
            if await request.is_disconnected():  # you interrupted: don't make audio nobody will hear
                return Response(status_code=204)
            audio = await asyncio.to_thread(voice.speak, body["text"], tone)
    except RuntimeError as e:
        return JSONResponse({"error": str(e)}, status_code=503)
    ms = int((time.monotonic() - t0) * 1000)
    return Response(audio, media_type="audio/mpeg", headers={"X-TTS-ms": str(ms)})


@app.post("/api/chat")
async def chat(request: Request):
    body = await _json_body(request)
    session = str(body.get("session", "default"))[:64]
    proactive.note_chat()

    async def events():
        async for ev in brain.chat(session, body["text"], addressed=body.get("addressed", True) is not False):
            yield f"data: {json.dumps(ev)}\n\n"

    return StreamingResponse(events(), media_type="text/event-stream")


@app.post("/api/hearing/key")
async def hearing_key(request: Request):
    from . import hearing
    key = str((await _small_json(request)).get("key", ""))
    return await asyncio.to_thread(hearing.save_key, key)


@app.post("/api/stt")
async def stt(request: Request):
    """One spoken clip (WAV, under ~2 MB) in, text out."""
    from . import hearing
    wav = await request.body()
    if not wav or len(wav) > 2_500_000 or wav[:4] != b"RIFF":
        raise HTTPException(400, "send a WAV clip")
    return await asyncio.to_thread(hearing.transcribe, wav)


@app.get("/api/conversation/recent")
async def conversation_recent():
    return {"recent": await asyncio.to_thread(brain.recent_exchanges, 2)}


@app.post("/api/reset")
async def reset(request: Request):
    raw = await request.body()
    session = str(json.loads(raw or b"{}").get("session", "default"))[:64]
    brain.reset(session)
    return {"ok": True}


@app.get("/{path:path}")
async def static(path: str):
    entry = STATIC.get("/" + path)
    if not entry:
        raise HTTPException(404)
    name, media = entry
    return FileResponse(config.WEB_DIR / name, media_type=media)


@app.on_event("startup")
async def warm_up():
    # A new version: take a full backup before it touches anything (on top of the nightly ones).
    try:
        if db.get_setting("last_started_version") != config.VERSION:
            from . import backup
            await asyncio.to_thread(backup.run_backup)
            db.log("backup before update", config.VERSION)
    except Exception as e:
        print(f"[backup] before-update backup failed: {type(e).__name__}: {e}", flush=True)
    db.init()
    db.set_setting("last_started_version", config.VERSION)
    asyncio.create_task(scheduler.run_forever())  # fires reminders 24/7, app open or not
    from . import jobs
    asyncio.create_task(jobs.run_forever())  # background jobs (research, week plans) run here
    await brain.warm_up()
    # Load the voice and pre-render the greeting so the first words are instant.
    if await asyncio.to_thread(voice.load):
        for line in ["Hello, sir.", "Yes, sir?"]:
            await asyncio.to_thread(voice.speak, line)

        from . import router
        nav_lines = [p for line in list(router._NAV_SAY.values()) + list(router._ATOM_SAY.values()) for p in brain._instant_pieces(line)]  # screen switches: instant voice

        async def premake():  # common lines, made in the background (through the voice queue) so startup stays quick
            for line in ["Very good, sir.", "Understood, sir.", "You're welcome, sir.", "Let me look into that, sir.",
                         "Let me lay out your day, sir.", "Let me pull up your week, sir.", "Adding those now, sir.",
                         "Removing those now, sir.", "Counting those now, sir.", "Clearing those now, sir.",
                         "Saving those now, sir.", "Good morning, sir.", "Good night, sir."] + nav_lines:
                async with _tts_lock:
                    await asyncio.to_thread(voice.speak, line)
                await asyncio.sleep(0.5)
        asyncio.create_task(premake())
        # Measure this server's voice speed once, so Diagnostics can show it.
        import os
        t0 = time.monotonic()
        await asyncio.to_thread(voice.speak.__wrapped__, "Good evening, sir. Your calendar is clear.", voice.DEFAULT_TONE)
        _server_info.update(cpus=os.cpu_count(), voice_benchmark_s=round(time.monotonic() - t0, 2))
