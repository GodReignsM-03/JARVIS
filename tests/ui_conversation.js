const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await (await b.newContext()).newPage();
  const asked = []; const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route('**/api/chat', async (route) => {
    asked.push(JSON.parse(route.request().postData()).text);
    await route.fulfill({ status: 200, contentType: 'text/event-stream',
      body: 'data: {"type":"sentence","text":"Understood, sir."}\n\ndata: {"type":"done","fast":false,"month_usd":0,"usage":{"input":1,"output":1,"cache_read":0}}\n\n' });
  });
  await p.addInitScript(() => {
    class FakeSR { constructor() { window.__sr = this; this.results = []; } start() {} stop() { this.onend && this.onend(); } }
    window.webkitSpeechRecognition = FakeSR; window.SpeechRecognition = FakeSR;
    window.__say = (text, final) => { const sr = window.__sr; const r = [{ transcript: text }]; r.isFinal = final;
      if (sr.results.length && !sr.results[sr.results.length - 1].isFinal) sr.results[sr.results.length - 1] = r; else sr.results.push(r);
      sr.onresult({ resultIndex: 0, results: sr.results }); };
  });
  await p.goto('http://127.0.0.1:4700/'); await p.click('#boot'); await p.waitForTimeout(2500);
  const say = async (t, wait = 2500) => { await p.evaluate((t) => window.__say(t, true), t); await p.waitForTimeout(wait); };
  await say('what a day', 600); console.log('hint without wake word:', JSON.stringify(await p.textContent('#hearing')));
  await say('jarvis how was my week');
  await say('and what about protein');            // no wake word: conversation mode
  await say('remind me to stretch tonight');      // still in conversation
  console.log('status during conversation:', await p.textContent('#status'), '| your words registered (white):', await p.$eval('#caption-you', e => e.classList.contains('sent')));
  // talk over him with his own words (echo) -> ignored; with new words -> he stops and listens
  await p.route('**/api/chat', async (route) => { asked.push(JSON.parse(route.request().postData()).text); await route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"type":"sentence","text":"Your protein averaged one hundred thirty grams this week, sir, a little under target, so add a shake on training days."}\n\ndata: {"type":"done","fast":false,"month_usd":0,"usage":{"input":1,"output":1,"cache_read":0}}\n\n' }); });
  await say('how much protein did i average', 1800);
  await say('protein averaged one hundred thirty grams this week', 300);
  console.log('after echo, status:', await p.textContent('#status'));
  await say('actually skip that and log a bottle of water', 2500);
  await say('thanks jarvis', 2500);
  console.log('status after "thanks jarvis" (should stay in conversation):', await p.textContent('#status'));
  await say("that's all, jarvis");                     // ends the conversation
  await p.waitForTimeout(500);
  console.log("status after \"that's all\":", await p.textContent('#status'));
  await say('and one more thing', 900);           // should be ignored now
  console.log('sent to brain:', JSON.stringify(asked));
  console.log((await p.evaluate(() => flightReport())).split('\n').slice(0, 14).join('\n'));
  console.log('errors:', errs.length ? errs : 'none'); await b.close();
})();
