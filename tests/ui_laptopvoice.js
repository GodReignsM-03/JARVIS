// Laptop voice: with the JarvisVoice helper running on 127.0.0.1:4701 and set up (localStorage jarvis.lv=1), Jarvis's
// voice comes from the laptop; if the helper stops, it falls back to the server without a hiccup.
// Run with the helper started (allowed origin http://127.0.0.1:4700): node tests/ui_laptopvoice.js [--kill-cmd "..."]
const { chromium } = require('playwright');
const { execSync } = require('child_process');
(async () => {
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
  const say = async (t) => { await p.evaluate((t) => window.__say(t), t); await p.waitForTimeout(6000); };
  await say('jarvis thanks');
  const kill = process.argv[process.argv.indexOf('--kill-cmd') + 1];
  if (process.argv.includes('--kill-cmd')) execSync(kill);
  await say('jarvis and again');
  const rep = await p.evaluate(() => flightReport());
  const src = [...rep.matchAll(/voice_from="(\w+|-)"/g)].map(m => m[1]);
  console.log('voice came from:', JSON.stringify(src), '| fallback noted:', /voice-source laptop=false/.test(rep));
  const ok = src[0] === 'laptop' && src[1] === 'server';
  console.log(ok ? 'laptop first, server after the helper stopped: OK' : 'FAIL');
  console.log('errors:', errs.length || !ok ? errs.concat(ok ? [] : ['voice-source']) : 'none'); await b.close();
})();
