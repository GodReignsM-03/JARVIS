// A slow job (e.g. a big email cleanup) must not close the conversation, and speaking during it must not cancel it:
// what you say is held and sent when he's done. Run: node tests/ui_longjob.js  (takes ~50 s)
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await (await b.newContext()).newPage();
  const asked = []; const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route('**/api/chat', async (route) => {
    const t = JSON.parse(route.request().postData()).text; asked.push(t);
    if (t.startsWith('yes')) await new Promise(r => setTimeout(r, 38000));   // a 38 s cleanup: longer than the 30 s window
    await route.fulfill({ status: 200, contentType: 'text/event-stream',
      body: 'data: {"type":"sentence","text":"Done, sir."}\n\ndata: {"type":"done","fast":false,"month_usd":0,"usage":{"input":1,"output":1,"cache_read":0}}\n\n' });
  });
  await p.addInitScript(() => {
    class FakeSR { constructor() { window.__sr = this; this.results = []; } start() {} stop() { this.onend && this.onend(); } }
    window.webkitSpeechRecognition = FakeSR; window.SpeechRecognition = FakeSR;
    window.__say = (text, final) => { const sr = window.__sr; const r = [{ transcript: text }]; r.isFinal = final;
      if (sr.results.length && !sr.results[sr.results.length - 1].isFinal) sr.results[sr.results.length - 1] = r; else sr.results.push(r);
      sr.onresult({ resultIndex: 0, results: sr.results }); };
  });
  const say = async (t, wait = 2500) => { await p.evaluate((t) => window.__say(t, true), t); await p.waitForTimeout(wait); };
  await p.goto('http://127.0.0.1:4700/'); await p.click('#boot'); await p.waitForTimeout(2500);
  await say('jarvis clear out my promotions');
  await say('yes', 34000);                         // the slow job runs past 30 s
  await say('are they cleared out now', 9000);     // during the job, no wake word: held, not ignored, job not cancelled
  console.log('sent to brain:', JSON.stringify(asked));
  const ok = JSON.stringify(asked) === JSON.stringify(['clear out my promotions', 'yes', 'are they cleared out now']);
  console.log(ok ? 'held question sent after the job: OK' : 'FAIL: expected the held question to be sent after the job');
  console.log('errors:', errs.length || !ok ? errs.concat(ok ? [] : ['held-question']) : 'none'); await b.close();
})();
