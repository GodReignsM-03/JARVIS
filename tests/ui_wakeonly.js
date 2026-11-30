// Saying just "Jarvis" gets an instant "Yes, sir?"; his name at the END of a sentence still works.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await (await b.newContext()).newPage();
  const asked = []; const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route('**/api/chat', async (route) => { asked.push(JSON.parse(route.request().postData()).text);
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"type":"sentence","text":"Very good, sir."}\n\ndata: {"type":"done","fast":false,"month_usd":0,"usage":{"input":1,"output":1,"cache_read":0}}\n\n' }); });
  await p.addInitScript(() => {
    class FakeSR { constructor() { window.__sr = this; this.results = []; } start() { this.results = []; } stop() { this.onend && this.onend(); } }
    window.webkitSpeechRecognition = FakeSR; window.SpeechRecognition = FakeSR;
    window.__say = (text) => { const sr = window.__sr; const r = [{ transcript: text }]; r.isFinal = true; sr.results.push(r); sr.onresult({ resultIndex: 0, results: sr.results }); };
  });
  await p.goto('http://127.0.0.1:4700/'); await p.click('#boot'); await p.waitForTimeout(2500);
  const say = async (t, w = 2500) => { await p.evaluate((t) => window.__say(t), t); await p.waitForTimeout(w); };
  await say('Jarvis.', 1200);
  console.log('just "Jarvis" ->', JSON.stringify(await p.textContent('#caption-jarvis')), '| status:', await p.textContent('#status'));
  await say('what time is my shift tomorrow');               // follow-up, no name needed
  await p.evaluate(() => { awakeUntil = 0; });                // conversation over
  await say("No, we're not done, Jarvis.");                   // name at the end
  console.log('sent to brain:', JSON.stringify(asked));
  console.log('errors:', errs.length ? errs : 'none'); await b.close();
})();
