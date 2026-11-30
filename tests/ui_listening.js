const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await (await b.newContext()).newPage();
  const asked = []; const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.route('**/api/chat', async (route) => {
    asked.push(JSON.parse(route.request().postData()).text);
    await route.fulfill({ status: 200, contentType: 'text/event-stream',
      body: 'data: {"type":"sentence","text":"Very good, sir, that is noted and I will take care of it right away."}\n\ndata: {"type":"done","fast":false,"month_usd":0,"usage":{"input":1,"output":1,"cache_read":0}}\n\n' });
  });
  // Fake browser speech recognition we can drive from the test
  await p.addInitScript(() => {
    class FakeSR { constructor() { window.__sr = this; this.results = []; }
      start() {} stop() { this.onend && this.onend(); } }
    window.webkitSpeechRecognition = FakeSR; window.SpeechRecognition = FakeSR;
    window.__say = (text, final) => {
      const sr = window.__sr; const r = [{ transcript: text }]; r.isFinal = final;
      if (sr.results.length && !sr.results[sr.results.length - 1].isFinal) sr.results[sr.results.length - 1] = r; else sr.results.push(r);
      sr.onresult({ resultIndex: 0, results: sr.results });
    };
  });
  await p.goto('http://127.0.0.1:4700/'); await p.click('#boot'); await p.waitForTimeout(2500);
  const say = (t, f) => p.evaluate(([t, f]) => window.__say(t, f), [t, f]);
  console.log('state before:', await p.evaluate(() => ({ mode, phase, awake: awakeUntil > Date.now() })));
  // 1) not for Jarvis -> ignored
  await say('nice weather today', true); await p.waitForTimeout(900);
  // 2) misheard wake word, interim first then final
  await say('hey jervis remind me', false); await p.waitForTimeout(200);
  await say('hey jervis remind me to drink water at noon', true); await p.waitForTimeout(900);
  console.log('hearing line:', await p.textContent('#hearing'));
  // 3) while he is speaking: chatter ignored, "Jarvis ..." interrupts and becomes the new request
  await p.waitForTimeout(1500);
  console.log('phase while speaking:', await p.textContent('#status'));
  await say('the dog is barking', true); await p.waitForTimeout(900);
  await say('jarvis add milk to my notes', true); await p.waitForTimeout(1200);
  // 4) follow-up without the wake word within 15 s
  await p.waitForTimeout(4000);
  await say('and also eggs', true); await p.waitForTimeout(1200);
  console.log('sent to brain:', JSON.stringify(asked));
  console.log('errors:', errs.length ? errs : 'none'); await b.close();
})();
