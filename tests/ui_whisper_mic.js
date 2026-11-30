const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${process.argv[2]}`, '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ permissions: ['microphone'] }); const p = await ctx.newPage();
  const clips = [], asked = [], errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route('**/api/health', async (route) => { const r = await route.fetch(); const j = await r.json(); j.hearing = 'whisper'; await route.fulfill({ json: j }); });
  await p.route('**/api/stt', async (route) => {
    const body = route.request().postDataBuffer(); clips.push(body.length);
    const secs = (body.length - 44) / 32000;
    await route.fulfill({ json: { ok: true, ms: 300, text: secs > 1 ? 'Jarvis, remind me to stretch tonight.' : '' } });
  });
  await p.route('**/api/chat', async (route) => { asked.push(JSON.parse(route.request().postData()).text);
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"type":"sentence","text":"Done, sir."}\n\ndata: {"type":"done","fast":false,"month_usd":0,"usage":{"input":1,"output":1,"cache_read":0}}\n\n' }); });
  await p.goto('http://127.0.0.1:4700/'); await p.click('#boot');
  await p.waitForTimeout(9000);
  console.log('clips sent to Whisper (seconds of audio):', clips.map(n => ((n - 44) / 32000).toFixed(1)));
  console.log('sent to brain:', JSON.stringify(asked));
  console.log('hearing shown in Diagnostics:', await p.textContent('#d-voice'), '| upgrade button hidden:', await p.isHidden('#hear-btn'));
  console.log((await p.evaluate(() => flightReport())).split('\n').filter(l => /whisper|sent|heard/.test(l)).slice(0, 6).join('\n'));
  console.log('errors:', errs.length ? errs : 'none'); await b.close();
})();
