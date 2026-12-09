// MK XV.4 listening rules: "Jarvis …" works; after an answer he stops listening (side talk ignored) unless his reply
// asked a question (then your answer within ~6 s counts without "Jarvis"); hold to talk sends what you say on release.
// Needs the server on 127.0.0.1:4700. node tests/ui_activation.js
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await (await b.newContext()).newPage();
  const asked = [], errs = [], fails = [];
  const check = (ok, what) => { if (!ok) fails.push(what); };
  p.on('pageerror', (e) => errs.push(e.message));
  let reply = 'Understood, sir.';
  await p.route('**/api/chat', async (route) => {
    asked.push(JSON.parse(route.request().postData()).text);
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: `data: {"type":"sentence","text":"${reply}"}\n\ndata: {"type":"done","fast":false,"month_usd":0,"usage":{"input":1,"output":1,"cache_read":0}}\n\n` });
  });
  await p.addInitScript(() => {
    class FakeSR { constructor() { window.__sr = this; this.results = []; } start() {} stop() { this.onend && this.onend(); } }
    window.webkitSpeechRecognition = FakeSR; window.SpeechRecognition = FakeSR;
    window.__say = (text) => { const sr = window.__sr; const r = [{ transcript: text }]; r.isFinal = true; sr.results.push(r);
      sr.onresult({ resultIndex: 0, results: sr.results }); };
  });
  await p.goto('http://127.0.0.1:4700/'); await p.click('#boot'); await p.waitForTimeout(2500);
  const say = async (t, w = 2500) => { await p.evaluate((t) => window.__say(t), t); await p.waitForTimeout(w); };
  await say('jarvis how was my week');
  check(asked.includes('how was my week'), '"Jarvis ..." is sent');
  await say('and what about protein', 1500);
  check(!asked.includes('and what about protein'), 'side talk after a plain answer is ignored');
  reply = 'Shall I log a protein shake, sir?';
  const turns = () => p.evaluate(() => (flightReport().match(/listen-after/g) || []).length);
  const before = await turns();
  await say('jarvis did i hit protein', 200);
  await p.waitForFunction((n) => (flightReport().match(/listen-after/g) || []).length > n, before, { timeout: 30000 });  // he has finished asking
  await say('yes please', 2500);
  check(asked.includes('yes please'), 'your answer to his question is heard without "Jarvis"');
  await p.waitForTimeout(7500);
  reply = 'Very good, sir.';
  await say('the dog needs a walk', 1500);
  check(!asked.includes('the dog needs a walk'), 'after the answer window closes, side talk is ignored');
  // hold to talk: Space held, words without "Jarvis", released -> sent once
  await p.keyboard.down('Space'); await p.waitForTimeout(200);
  await say('add eggs to my list', 300);
  await say('and milk', 300);
  await p.keyboard.up('Space'); await p.waitForTimeout(1500);
  check(asked.some((t) => t.includes('add eggs') && t.includes('milk')), 'hold to talk sends everything you said on release');
  check(asked.filter((t) => t.includes('add eggs')).length === 1, 'hold to talk sends it once');
  console.log('sent:', JSON.stringify(asked));
  console.log(fails.length ? 'FAIL: ' + fails.join('; ') : 'listening rules: Jarvis, no side talk, answer window, hold to talk: OK');
  console.log('errors:', errs.length || fails.length ? errs.concat(fails) : 'none'); await b.close();
})();
