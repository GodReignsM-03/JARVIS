// Laptop voice safety net: a helper that answers health checks but takes too long to make a sentence must not hold
// Jarvis up - after 7 s the page uses the server voice for that sentence and the rest of the session.
// Starts its own slow fake helper on 127.0.0.1:4701 (stop the real one first). node tests/ui_laptopvoice_slow.js
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const FAKE = `
import json, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
O = "http://127.0.0.1:4700"
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _c(self):
        self.send_header("Access-Control-Allow-Origin", O); self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
    def do_OPTIONS(self): self.send_response(204); self._c(); self.end_headers()
    def do_GET(self):
        self.send_response(200); self._c(); self.send_header("Content-Type", "application/json"); self.end_headers()
        self.wfile.write(json.dumps({"ok": True, "helper": "2", "cores": 2, "speed": "slow-test"}).encode())
    def do_POST(self):
        time.sleep(12)
        try: self.send_response(500); self._c(); self.end_headers()
        except Exception: pass
ThreadingHTTPServer(("127.0.0.1", 4701), H).serve_forever()
`;
(async () => {
  const fake = spawn('python3', ['-c', FAKE], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 1500));
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await (await b.newContext()).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route('**/api/chat', r => r.fulfill({ status: 200, contentType: 'text/event-stream',
    body: 'data: {"type":"sentence","text":"Very good, sir."}\n\ndata: {"type":"done","fast":false,"month_usd":0,"usage":{"input":1,"output":1,"cache_read":0}}\n\n' }));
  await p.addInitScript(() => {
    localStorage.setItem('jarvis.lv', '1');
    class FakeSR { constructor() { window.__sr = this; this.results = []; } start() {} stop() { this.onend && this.onend(); } }
    window.webkitSpeechRecognition = FakeSR; window.SpeechRecognition = FakeSR;
    window.__say = (text) => { const sr = window.__sr; const r = [{ transcript: text }]; r.isFinal = true; sr.results.push(r);
      sr.onresult({ resultIndex: 0, results: sr.results }); };
  });
  await p.goto('http://127.0.0.1:4700/'); await p.click('#boot'); await p.waitForTimeout(3000);
  const say = async (t, ms) => { await p.evaluate((t) => window.__say(t), t); await p.waitForTimeout(ms); };
  await say('jarvis thanks', 13000);
  await say('jarvis and again', 6000);
  const rep = await p.evaluate(() => flightReport());
  fake.kill();
  const src = [...rep.matchAll(/voice_from="(\w+|-)"/g)].map(m => m[1]);
  const waits = [...rep.matchAll(/you_stop_to_voice="([\d.]+) s"/g)].map(m => +m[1]);
  console.log('voice came from:', JSON.stringify(src), '| waits:', JSON.stringify(waits),
    '| too-slow noted:', /too slow/.test(rep), '| helper logged:', /laptop-helper/.test(rep));
  const remembered = await p.evaluate(() => localStorage.getItem('jarvis.lv'));
  console.log('remembered:', remembered);
  const ok = remembered === 'slow' && src[0] === 'server' && src[1] === 'server' && waits[0] < 11 && waits[1] < 6 && /too slow/.test(rep);
  console.log(ok ? 'slow laptop: server took over after 7 s and kept the session: OK' : 'FAIL');
  console.log('errors:', errs.length || !ok ? errs.concat(ok ? [] : ['slow-net']) : 'none'); await b.close();
})();
