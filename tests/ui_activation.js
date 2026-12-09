// MK XV.7 listening rules (conversation mode): "Jarvis …" starts a conversation; then keep talking without his name
// for 20 s after each answer. Lines without his name are sent marked (addressed:false) so he can stay silent ([quiet])
// when they're meant for someone else - and a silent one doesn't keep the conversation open. Once it ends, side talk
// isn't sent at all. Hold to talk sends what you said on release, marked as for him.
// Needs the server on 127.0.0.1:4700. node tests/ui_activation.js
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await (await b.newContext()).newPage();
  const asked = [], errs = [], fails = [];
  const check = (ok, what) => { if (!ok) fails.push(what); };
  p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/api/chat', async (route) => {
    const body = JSON.parse(route.request().postData());
    asked.push(body);
    const reply = /honey|on the phone/.test(body.text) && body.addressed === false ? '[quiet]' : 'Understood, sir.';
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: `data: {"type":"sentence","text":"${reply}"}\n\ndata: {"type":"done","fast":false,"month_usd":0,"usage":{"input":1,"output":1,"cache_read":0}}\n\n` });
  });
  await p.addInitScript(() => {
    class FakeSR { constructor() { window.__sr = this; this.results = []; } start() {} stop() { this.onend && this.onend(); } }
    window.webkitSpeechRecognition = FakeSR; window.SpeechRecognition = FakeSR;
    window.__say = (text) => { const sr = window.__sr; const r = [{ transcript: text }]; r.isFinal = true; sr.results.push(r);
      sr.onresult({ resultIndex: 0, results: sr.results }); };
  });
  await p.goto('http://127.0.0.1:4700/'); await p.click('#boot'); await p.waitForTimeout(2500);
  const turns = () => p.evaluate(() => (flightReport().match(/listen-after/g) || []).length);
  const say = async (t) => { const n = await turns(); await p.evaluate((t) => window.__say(t), t);
    await p.waitForFunction((n) => (flightReport().match(/listen-after/g) || []).length > n, n, { timeout: 20000 }).catch(() => {}); await p.waitForTimeout(300); };
  const sent = (t) => asked.find((x) => x.text === t);

  await say('jarvis how was my week');
  check(sent('how was my week') && sent('how was my week').addressed === true, '"Jarvis ..." is sent as for him');
  await say('and what about protein');
  check(sent('and what about protein') && sent('and what about protein').addressed === false, 'follow-up without his name is sent, marked');
  await say('honey can you grab the keys');
  check(sent('honey can you grab the keys'), 'side talk in a conversation goes to him to judge');
  const quietSaid = await p.evaluate(() => /\[quiet\]/i.test(document.getElementById('caption-jarvis').textContent));
  check(!quietSaid, 'he says nothing when it was meant for someone else');
  await p.waitForTimeout(21000);                                  // the conversation runs out
  const before = asked.length;
  await p.evaluate(() => window.__say('the dog needs a walk')); await p.waitForTimeout(2500);
  check(asked.length === before, 'after the conversation ends, side talk is not sent');
  // hold to talk: Space held, words without "Jarvis", released -> sent once, for him
  await p.keyboard.down('Space'); await p.waitForTimeout(200);
  await p.evaluate(() => window.__say('add eggs to my list')); await p.waitForTimeout(300);
  await p.evaluate(() => window.__say('and milk')); await p.waitForTimeout(300);
  await p.keyboard.up('Space'); await p.waitForTimeout(1500);
  const held = asked.filter((x) => x.text.includes('add eggs'));
  check(held.length === 1 && held[0].text.includes('milk') && held[0].addressed === true, 'hold to talk sends everything once, for him');
  console.log('sent:', JSON.stringify(asked.map((x) => [x.text, x.addressed])));
  console.log(fails.length ? 'FAIL: ' + fails.join('; ') : 'conversation mode, quiet on side talk, hold to talk: OK');
  console.log('errors:', errs.length || fails.length ? errs.concat(fails) : 'none'); await b.close();
})();
