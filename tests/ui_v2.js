// MK XV glass command center (preview ?ui=new): screens switch by voice (tier-1 "view" event and the brain's show_screen
// tool), by tap on the rail and the phone tab bar; the classic look stays the default without ?ui=new.
// Needs the server on 127.0.0.1:4700. node tests/ui_v2.js
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const errs = [], fails = [];
  const check = (ok, what) => { if (!ok) fails.push(what); };
  const fake = async (ctx) => {
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    let reply = '';
    await p.route('**/api/chat', r => r.fulfill({ status: 200, contentType: 'text/event-stream', body: reply }));
    await p.addInitScript(() => {
      class FakeSR { constructor() { window.__sr = this; this.results = []; } start() {} stop() { this.onend && this.onend(); } }
      window.webkitSpeechRecognition = FakeSR; window.SpeechRecognition = FakeSR;
      window.__say = (text) => { const sr = window.__sr; const r = [{ transcript: text }]; r.isFinal = true; sr.results.push(r);
        sr.onresult({ resultIndex: 0, results: sr.results }); };
    });
    return { p, setReply: (x) => { reply = x; } };
  };
  const done = 'data: {"type":"done","fast":false,"month_usd":0,"usage":{"input":1,"output":1,"cache_read":0}}\n\n';

  // 1. the new look is the default (MK XV.8); the classic stays reachable for a week with ?ui=old
  { const { p } = await fake(await b.newContext());
    await p.goto('http://127.0.0.1:4700/'); await p.click('#boot'); await p.waitForTimeout(1500);
    check(await p.evaluate(() => document.body.classList.contains('v2')), 'new look is the default');
    check(await p.evaluate(() => document.title) === 'J.A.R.V.I.S.', 'title J.A.R.V.I.S.');
    await p.goto('http://127.0.0.1:4700/?ui=old'); await p.click('#boot'); await p.waitForTimeout(1200);
    check(!(await p.evaluate(() => document.body.classList.contains('v2'))), 'classic still reachable');
    await p.goto('http://127.0.0.1:4700/'); await p.waitForTimeout(800);
    check(!(await p.evaluate(() => document.body.classList.contains('v2'))), 'classic choice remembered');
    await p.goto('http://127.0.0.1:4700/?ui=new'); await p.waitForTimeout(800);
    check(await p.evaluate(() => document.body.classList.contains('v2')), 'back to the new look'); }

  // 2. desktop: voice + tool + tap
  { const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
    const { p, setReply } = await fake(ctx);
    await p.goto('http://127.0.0.1:4700/?ui=new'); await p.click('#boot'); await p.waitForTimeout(2500);
    check(await p.evaluate(() => window.V2 && window.V2.current() === 'command'), 'starts on command');
    check(await p.evaluate(() => document.getElementById('v2-core').getBoundingClientRect().width) > 300, 'the core is big on Command');
    // MK XV.4: your hands on the core. Drag turns it; scrolling into it takes you inside; scrolling into a part opens it
    const cr = await p.evaluate(() => { const r = document.getElementById('v2-core').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    await p.mouse.move(cr[0], cr[1]); await p.mouse.down(); await p.mouse.move(cr[0] + 120, cr[1] + 10, { steps: 6 }); await p.mouse.up();
    check(!(await p.evaluate(() => window.Inside.isOpen())), 'dragging the core turns it (does not go inside)');
    await p.mouse.move(cr[0], cr[1]);
    for (let i = 0; i < 8; i++) { await p.mouse.wheel(0, -120); await p.waitForTimeout(40); }
    await p.waitForTimeout(2500);
    check(await p.evaluate(() => window.Inside.isOpen()), 'scrolling into the core goes inside');
    const part = await p.evaluate(() => (window.__insidePlaced || []).find((x) => x.key === 'skills'));
    // free flight (MK XV.5): scroll toward a part and you fly into it; drag orbits; scrolling far out leaves the core
    if (part) { await p.mouse.move(part.x, part.y); for (let i = 0; i < 12; i++) { await p.mouse.wheel(0, -120); await p.waitForTimeout(40); } }
    await p.waitForTimeout(1500);
    check((await p.textContent('#in-crumb')).includes('Skills'), 'flying toward a part takes you into it');
    check(await p.evaluate(() => (window.__insidePlaced || []).filter((x) => x.kid).length) >= 3, 'close up, its items show by name');
    await p.mouse.move(700, 450); await p.mouse.down(); await p.mouse.move(820, 420, { steps: 6 }); await p.mouse.up();
    check(await p.evaluate(() => window.Inside.isOpen()), 'dragging inside orbits (stays inside)');
    for (let i = 0; i < 30; i++) { await p.mouse.wheel(0, 120); await p.waitForTimeout(40); }
    await p.waitForTimeout(2500);
    check(!(await p.evaluate(() => window.Inside.isOpen())), 'flying far out leaves the core');
    setReply('data: {"type":"view","view":"money"}\n\ndata: {"type":"sentence","text":"Your finances, sir."}\n\n' + done);
    await p.evaluate(() => window.__say('jarvis pull up my money')); await p.waitForTimeout(6500);
    check(await p.evaluate(() => window.V2.current()) === 'money', 'voice view event -> money');
    check(await p.evaluate(() => !document.querySelector('[data-view="money"].v-view').hidden), 'money screen visible');
    setReply('data: {"type":"action","tool":"show_screen","ok":true,"result":{"ok":true,"screen":"business"}}\n\ndata: {"type":"sentence","text":"Cross Spur, sir."}\n\n' + done);
    await p.evaluate(() => window.__say('jarvis pull up cross spur and tell me something')); await p.waitForTimeout(6500);
    check(await p.evaluate(() => window.V2.current()) === 'business', 'show_screen tool -> business');
    check(!(await p.evaluate(() => document.getElementById('v2').classList.contains('rail-open'))), 'menu closed by default');
    await p.click('#v2-menu'); await p.waitForTimeout(600);
    check(await p.isVisible('#v2-rail [data-view="vitals"]'), 'menu opens');
    await p.click('#v2-rail [data-view="vitals"]'); await p.waitForTimeout(2500);
    check(await p.evaluate(() => window.V2.current()) === 'vitals', 'rail tap -> vitals');
    check(await p.evaluate(() => document.querySelectorAll('#vit-tiles .tile').length) === 6, 'six vitals tiles');
    const rep = await p.evaluate(() => flightReport());
    check(/screen view="money"/.test(rep) && /screen view="business"/.test(rep), 'flight report logs screens');
    check(rep.startsWith('J.A.R.V.I.S. FLIGHT REPORT'), 'flight report name');
    const core = await p.evaluate(() => { const r = document.getElementById('v2-core').getBoundingClientRect(); return r.width; });
    check(core > 20 && core < 80, 'core is mini off Command');
    // MK XV.2: inside the core, by voice ("show me where my money lives") and back out
    setReply('data: {"type":"view","view":"inside:money"}\n\ndata: {"type":"sentence","text":"Your money, sir."}\n\n' + done);
    await p.evaluate(() => window.__say('jarvis show me where my money lives')); await p.waitForTimeout(6500);
    check(await p.evaluate(() => window.Inside && window.Inside.isOpen()), 'inside the core by voice');
    check(await p.isVisible('#in-card'), 'money atom opened by voice');
    check((await p.textContent('#in-crumb')).includes('Money'), 'crumb shows Money');
    await p.click('#in-back'); await p.waitForTimeout(1500);
    check(await p.evaluate(() => (window.__insidePlaced || []).filter((x) => x.key).length) >= 6, 'the parts of his life are drawn inside');
    await p.click('#in-back'); await p.waitForTimeout(2000);
    check(!(await p.evaluate(() => window.Inside.isOpen())), 'back out of the core');
    check(await p.evaluate(() => getComputedStyle(document.getElementById('v2-core')).visibility !== 'hidden'), 'core visible again');
    // MK XV.2b: "find my notes on creatine" searches inside the core; a voice trip goes core -> atom -> screen
    setReply('data: {"type":"view","view":"inside:find:creatine"}\n\ndata: {"type":"sentence","text":"Searching the core, sir."}\n\n' + done);
    await p.evaluate(() => window.__say('jarvis find my notes on creatine')); await p.waitForTimeout(6000);
    check(await p.evaluate(() => window.Inside.isOpen()), 'find opens the core');
    check(await p.isVisible('#in-card'), 'find shows results or says nothing matched');
    await p.evaluate(() => window.V2.go('training', 'voice')); await p.waitForTimeout(6000);
    check(await p.evaluate(() => window.V2.current()) === 'training' && !(await p.evaluate(() => window.Inside.isOpen())), 'voice trip lands on training');
    await p.evaluate(() => window.V2.go('inside:skills')); await p.waitForTimeout(4500);
    const kids = await p.evaluate(() => (window.__insidePlaced || []).filter((x) => x.kid).length);
    check(kids >= 5, 'skills atom opens into its own atoms');
    await p.click('#in-card .in-items li'); await p.waitForTimeout(1500);
    check(!(await p.textContent('#in-card .in-card-sub')).includes('Opening'), 'an item opens');
    check((await p.textContent('#in-card .in-body') || '').length > 20, 'skill text shown');
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(1500);
    check(!(await p.evaluate(() => window.Inside.isOpen())), 'Escape steps all the way out');
    const buf = await p.evaluate(() => document.getElementById('orb').width);
    check(buf >= 40, 'mini core draws at full resolution'); }

  // 3. phone: tab bar + More sheet
  { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
    const { p } = await fake(ctx);
    await p.goto('http://127.0.0.1:4700/?ui=new'); await p.click('#boot'); await p.waitForTimeout(2500);
    check(await p.isVisible('.v-tabbar'), 'phone tab bar visible');
    check(!(await p.isVisible('#v2-rail')), 'rail hidden on phone');
    await p.tap('.v-tabbar [data-view="training"]'); await p.waitForTimeout(1500);
    check(await p.evaluate(() => window.V2.current()) === 'training', 'tab -> training');
    await p.tap('.v-tabbar [data-more]'); await p.waitForTimeout(300);
    await p.tap('.v-sheet [data-view="routines"]'); await p.waitForTimeout(1500);
    check(await p.evaluate(() => window.V2.current()) === 'routines', 'more -> routines');
    const over = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    check(!over, 'no sideways scroll on phone'); }

  console.log(fails.length ? 'FAIL: ' + fails.join('; ') : 'glass UI (default): voice, tool, rail, tabs, classic fallback: OK');
  console.log('errors:', errs.length || fails.length ? errs.concat(fails) : 'none'); await b.close();
})();
