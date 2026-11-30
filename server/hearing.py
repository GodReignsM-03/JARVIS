"""Whisper hearing via Groq: the browser sends a short WAV clip of each thing you said; we transcribe it.
The Groq key is kept in .env on the server (never in the database or backups)."""
import json
import os
import sys
import time
import urllib.error
import urllib.request
import uuid

from . import config

URL = "https://api.groq.com/openai/v1/audio/transcriptions"
MODEL = "whisper-large-v3-turbo"
# Primes Whisper with words you use, so "Jarvis" and names come out right.
# Groq sits behind a security filter that blocks Python's default client signature, so identify ourselves.
UA = {"User-Agent": "Jarvis/1.0 (personal assistant)", "Accept": "application/json"}
# No hint text: Whisper tends to repeat hint words back when it hears near-silence ("Rookie's Roadmap.").


HALLUCINATIONS = {"", "you", "thank you", "thank you very much", "thanks for watching", "thanks for watching!",
                  "bye", "bye bye", "uh", "um", "hmm", "so", "please subscribe", "subtitles by the amara.org community",
                  "rookie's roadmap", "the end", "music"}


def _reason(e: urllib.error.HTTPError) -> str:
    """Groq's own explanation, shortened (never includes the key)."""
    try:
        raw = e.read().decode("utf-8", "replace")
        try:
            return str(json.loads(raw).get("error", {}).get("message", raw))[:160]
        except ValueError:
            return raw.strip()[:160]
    except Exception:
        return ""


def save_key(key: str) -> dict:
    key = key.strip()
    if not key.startswith("gsk_") or len(key) < 30 or any(c.isspace() for c in key):
        return {"ok": False, "error": "That doesn't look like a Groq API key (it should start with gsk_)."}
    req = urllib.request.Request("https://api.groq.com/openai/v1/models", headers={"Authorization": f"Bearer {key}", **UA})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            json.load(r)
    except urllib.error.HTTPError as e:
        why = _reason(e)
        msg = "Groq says the key is invalid" if e.code == 401 else f"Groq blocked the request (HTTP {e.code})"
        return {"ok": False, "error": f"{msg}: {why}" if why else msg}
    except urllib.error.URLError as e:
        return {"ok": False, "error": f"Couldn't reach Groq ({e.reason})."}
    sys.path.insert(0, str(config.ROOT / "scripts"))
    from launch import read_env, write_env
    env = read_env()
    env["GROQ_API_KEY"] = key
    write_env(env)
    os.environ["GROQ_API_KEY"] = key
    from . import db
    db.log("hearing upgraded", "Whisper via Groq")
    return {"ok": True}


def transcribe(wav: bytes) -> dict:
    key = os.environ.get("GROQ_API_KEY")
    if not key:
        return {"ok": False, "error": "Whisper hearing isn't set up."}
    boundary = uuid.uuid4().hex
    parts = []
    for name, value in [("model", MODEL), ("language", "en"), ("temperature", "0"), ("response_format", "json")]:
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())
    parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="clip.wav"\r\n'
                 f'Content-Type: audio/wav\r\n\r\n'.encode() + wav + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    req = urllib.request.Request(URL, data=b"".join(parts), method="POST", headers={
        "Authorization": f"Bearer {key}", "Content-Type": f"multipart/form-data; boundary={boundary}", **UA})
    t0 = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            text = json.load(r).get("text", "").strip()
    except urllib.error.HTTPError as e:
        return {"ok": False, "error": f"Groq error {e.code}: {_reason(e)}", "ms": int((time.monotonic() - t0) * 1000)}
    except urllib.error.URLError as e:
        return {"ok": False, "error": f"Couldn't reach Groq ({e.reason})"}
    # Whisper sometimes "hears" these in near-silence; treat them as nothing.
    if text.lower().strip(" .!?,") in HALLUCINATIONS:
        text = ""
    return {"ok": True, "text": text, "ms": int((time.monotonic() - t0) * 1000)}
