// Tap mode: tap the orb once, then a back-and-forth conversation; the mic turns off when it ends.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await (await b.newContext()).newPage();
  const asked = []; const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route('**/api/chat', async (route) => { asked.push(JSON.parse(route.request().postData()).text);
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"type":"sentence","text":"Understood, sir."}\n\ndata: {"type":"done","fast":false,"month_usd":0,"usage":{"input":1,"output":1,"cache_read":0}}\n\n' }); });
  await p.addInitScript(() => {
    localStorage.setItem('jarvis.mode', 'tap');
    class FakeSR { constructor() { window.__sr = this; this.results = []; } start() { this.results = []; } stop() { this.onend && this.onend(); } }
    window.webkitSpeechRecognition = FakeSR; window.SpeechRecognition = FakeSR;
    window.__say = (text) => { const sr = window.__sr; const r = [{ transcript: text }]; r.isFinal = true; sr.results.push(r);
      sr.onresult({ resultIndex: 0, results: sr.results }); };
  });
  await p.goto('http://127.0.0.1:4700/'); await p.click('#boot'); await p.waitForTimeout(2500);
  console.log('button:', await p.textContent('#wake-toggle'));
  await p.click('#orb'); await p.waitForTimeout(300);
  const say = async (t) => { await p.evaluate((t) => window.__say(t), t); await p.waitForTimeout(2500); };
  await say('how was my week');
  await say('and what about protein');   // no tap, no "Jarvis": still in the conversation
  console.log('status mid-conversation:', await p.textContent('#status'));
  await p.evaluate(() => { awakeUntil = 0; }); await p.waitForTimeout(1500);   // 30 s of quiet
  console.log('after quiet: status', await p.textContent('#status'), '| mic on:', await p.evaluate(() => recogWanted));
  console.log('sent to brain:', JSON.stringify(asked));
  console.log('errors:', errs.length ? errs : 'none'); await b.close();
})();
