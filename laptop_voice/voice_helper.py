"""Jarvis laptop voice helper: makes Jarvis's voice on this computer (same model, blend and AI 2.5 sound chain as the
server - the same code), so he starts talking sooner. Listens only on this computer (127.0.0.1:4701) and only answers
the owner's Jarvis page. Started automatically with Windows by install.bat."""
import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
os.environ.setdefault("JARVIS_VOICE_DIR", str(HERE / "models"))
# ffmpeg installed by winget lives here; make sure a hidden (startup) process can find it
links = Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Links"
os.environ["PATH"] = str(links) + os.pathsep + os.environ.get("PATH", "")
sys.path.insert(0, str(HERE))
from jarvisvoice import voice  # noqa: E402  (a copy of the server's server/voice.py)

VERSION = "1"
PORT = 4701
ALLOWED = {o.strip() for o in (HERE / "allowed_origin.txt").read_text().split() if o.strip()} \
    if (HERE / "allowed_origin.txt").exists() else set()
_lock = threading.Lock()  # one sentence at a time, like the server


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):  # quiet
        pass

    def _cors(self):
        origin = self.headers.get("Origin", "")
        if origin in ALLOWED:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Access-Control-Expose-Headers", "X-TTS-ms, X-Voice-Source")
        return origin in ALLOWED

    def do_OPTIONS(self):
        self.send_response(204 if self._cors_ok() else 403)  # the status line has to come before any header
        self._cors()
        self.end_headers()

    def do_GET(self):
        if self.path != "/health":
            self.send_response(404); self.end_headers(); return
        body = json.dumps({"ok": True, "helper": VERSION, "voice": voice.DEFAULT_TONE, "loaded": voice.loaded()}).encode()
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path != "/tts" or not self._cors_ok():
            self.send_response(403); self.end_headers(); return
        try:
            n = min(int(self.headers.get("Content-Length", "0")), 4000)
            text = str(json.loads(self.rfile.read(n) or b"{}").get("text", ""))[:600].strip()
            if not text:
                raise ValueError("no text")
            t0 = time.monotonic()
            with _lock:
                mp3 = voice.speak(text)
            ms = int((time.monotonic() - t0) * 1000)
        except Exception as e:  # the page falls back to the server voice
            self.send_response(500)
            self._cors()
            self.end_headers()
            self.wfile.write(f"{type(e).__name__}".encode())
            return
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", "audio/mpeg")
        self.send_header("X-TTS-ms", str(ms))
        self.send_header("X-Voice-Source", "laptop")
        self.send_header("Content-Length", str(len(mp3)))
        self.end_headers()
        self.wfile.write(mp3)

    def _cors_ok(self):
        return self.headers.get("Origin", "") in ALLOWED


def main():
    if not voice.load():
        print("Voice model missing: run install.bat again.")
        sys.exit(1)
    voice.speak("Yes, sir?")  # warm up
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
