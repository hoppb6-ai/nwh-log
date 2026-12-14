// 4.30 feature check in an emulated iPhone with made-up data. Usage: node tests/features430.js [screenshot-dir]
// Reading sessions (now / earlier), save without readback (4.31), high-usage flag, history range/chart/totals, Export tab.
const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), OUT = process.argv[2] || '/tmp';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(8812);
const fails = []; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails.push(m); };
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function seed() {
  const days = {}, now = new Date(); let gas = 1050000, b2 = 86000, day = 50000, b1 = 12000, water = 400000, scr = 9000, b2h = 3000;
  for (let i = 40; i >= 1; i--) { const d = new Date(now); d.setDate(d.getDate() - i); const k = ymd(d);
    gas += 110 + (i % 5) * 7; b2 += 30 + (i % 3) * 4; day += 70 + (i % 4) * 5; b1 += 23.5; water += 480 + (i % 6) * 20; scr += 22; b2h += 1.5;
    days[k] = { items: { gas: { value: gas, time: '07:10', done: true }, b2gas: { value: b2, time: '07:12', done: true }, daybin: { value: day, time: '07:15', done: true },
      b1hrs: { value: Math.round(b1 * 10) / 10, time: '07:16', done: true }, water: { value: water, time: '07:20', done: true }, scrubhrs: { value: scr, time: '07:22', done: true }, b2hrs: { value: b2h, time: '07:13', done: true },
      evap: { done: true, time: '07:30' } } }; }
  return { app: 'nwh-log', schema: 2, days, chem: [], chemAdj: [], runs: [], boilerLog: [], blowoff: [], fan: [], ci: [{ id: 'c1', title: 'Fan light-off speed', problem: 'Flame failure restarts', idea: 'Auto low Hz on restart', status: 'Idea', from: 'Brandon' }],
    settings: { weekStart: 1, operator: 'Brandon' } };
}
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
  const pg = await ctx.newPage(), errs = [];
  pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => m.type() === 'error' && errs.push(m.text()));
  pg.on('dialog', d => d.accept());
  await pg.addInitScript(([st]) => { if (!localStorage.getItem('nwh4.data')) { localStorage.setItem('nwh4.data', st); localStorage.setItem('nwh4.pin', JSON.stringify({ none: true })); }
    window.__spoken = []; Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { cancel() {}, speak(u) { window.__spoken.push(u.text); } } }); window.SpeechSynthesisUtterance = function (t) { this.text = t; };
    window.__wake = 0; Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { window.__wake++; return { released: false, addEventListener() {} }; } } }); }, [JSON.stringify(seed())]);
  const shot = n => pg.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });
  await pg.goto('http://localhost:8812/'); await pg.waitForTimeout(600);
  ok(await pg.isVisible('#tabs [data-tab="export"]'), 'Export tab on the bottom bar');
  ok((await pg.$$('#tabs button')).length === 6, '6 tabs');
  // Today
  await pg.click('#tabs [data-tab="today"]'); await pg.waitForTimeout(300); await shot('01-today');
  const tt = await pg.textContent('main');
  ok(!/Share meter PNG/.test(tt) && !/past day/.test(tt), 'share row and past-day link moved off Today');
  // session: right now
  await pg.click('[data-act="meter-seq"]'); await pg.waitForSelector('.choice'); await shot('02-session');
  await pg.click('[data-act="sess-now"]'); await pg.waitForTimeout(300); await shot('03-picker-now');
  ok(/Right now/.test(await pg.textContent('main')), 'picker shows Right now banner');
  await pg.click('[data-act="mp-open"][data-id="gas"]'); await pg.waitForSelector('#mVal');
  const prevGas = await pg.evaluate(() => { const s = JSON.parse(localStorage.getItem('nwh4.data')); const ks = Object.keys(s.days).sort(); return s.days[ks[ks.length - 1]].items.gas.value; });
  await pg.fill('#mVal', String(prevGas + 1210)); // ~10x a normal day: typo
  await pg.waitForTimeout(200); await shot('04-warn-line');
  ok(/typical/.test(await pg.textContent('#mPrev')), 'high-usage warning shows on the line under the box: ' + (await pg.textContent('#mPrev')).replace(/\s+/g, ' ').slice(0, 160));
  await pg.fill('#mVal', String(prevGas + 121)); await pg.click('[data-act="meter-save"]'); await pg.waitForTimeout(300); await shot('05-saved');
  ok(!(await pg.isVisible('#mVal')) && !(await pg.$('.rb-num')), 'Save stores straight away, no readback screen');
  ok((await pg.evaluate(() => window.__spoken)).length === 0, 'nothing read out loud');
  let stored = await pg.evaluate(k => JSON.parse(localStorage.getItem('nwh4.data')).days[k].items.gas, ymd(new Date()));
  ok(stored && stored.value === prevGas + 121 && stored.entered && !stored.later, 'saved on Save, right-now not marked later');
  await pg.click('[data-act="mp-back"]'); await pg.waitForTimeout(200);
  // session: earlier
  await pg.click('[data-act="meter-seq"]'); await pg.click('[data-act="sess-later"]'); await pg.waitForSelector('#pDay');
  const y2 = ymd(new Date(Date.now() - 864e5)); await pg.fill('#pDay', y2); await pg.fill('#pTime', '0645'); await shot('06-earlier-sheet');
  await pg.click('[data-act="sess-go"]'); await pg.waitForTimeout(300); await shot('07-picker-later');
  ok(/Earlier readings/.test(await pg.textContent('main')), 'picker shows Earlier banner');
  await pg.evaluate(k => { const s = JSON.parse(localStorage.getItem('nwh4.data')); delete s.days[k].items.water; localStorage.setItem('nwh4.data', JSON.stringify(s)); }, y2);
  await pg.reload(); await pg.waitForTimeout(500);
  // after reload the picker is gone; restart the session the normal way
  await pg.click('#tabs [data-tab="today"]'); await pg.click('[data-act="meter-seq"]'); await pg.click('[data-act="sess-later"]'); await pg.fill('#pDay', y2); await pg.fill('#pTime', '0645'); await pg.click('[data-act="sess-go"]'); await pg.waitForTimeout(300);
  await pg.click('[data-act="mp-open"][data-id="water"]'); await pg.waitForSelector('#mVal');
  ok((await pg.inputValue('#mTime')) === '06:45', 'session time fills in: ' + await pg.inputValue('#mTime'));
  ok(/entered later/.test(await pg.textContent('.sheet')), 'sheet says it will be marked entered later');
  const w = await pg.evaluate(k => { const s = JSON.parse(localStorage.getItem('nwh4.data')), ks = Object.keys(s.days).sort().filter(d => d < k); return s.days[ks[ks.length - 1]].items.water.value; }, y2);
  await pg.fill('#mVal', String(w + 500)); await pg.click('[data-act="meter-save"]'); await pg.waitForTimeout(300); await shot('08-picker-after-later');
  stored = await pg.evaluate(k => JSON.parse(localStorage.getItem('nwh4.data')).days[k].items.water, y2);
  ok(stored && stored.later === true && stored.time === '06:45', 'earlier reading saved on that log day, time 06:45, marked later');
  ok(/Entered later/.test(await pg.textContent('main')), 'picker row shows Entered later');
  // History
  await pg.click('#tabs [data-tab="history"]'); await pg.click('[data-act="hist-view"][data-v="meters"]'); await pg.waitForTimeout(300); await shot('09-history-week');
  let ht = await pg.textContent('main');
  ok(/This week ·/.test(ht) && /First/.test(ht) && /Last/.test(ht), 'history: This week range + totals');
  await pg.click('[data-act="hist-rk"][data-k="month"]'); await pg.waitForTimeout(200);
  await pg.selectOption('#histMeter', 'water'); await pg.waitForTimeout(300); await shot('10-history-water-month');
  ok(/Entered later/.test(await pg.textContent('main')), 'history list shows Entered later');
  await pg.click('[data-act="hist-hv"][data-v="chart"]'); await pg.waitForTimeout(400); await shot('11-history-chart');
  ok(await pg.isVisible('canvas[data-chart="0"]'), 'chart drawn');
  await pg.click('[data-act="hist-rk"][data-k="custom"]'); await pg.waitForTimeout(200); ok(await pg.isVisible('[data-change="hist-from"]'), 'custom dates');
  await pg.selectOption('#histMeter', 'all'); await pg.waitForTimeout(300); await shot('12-history-all');
  ht = await pg.textContent('main'); ok(/Day bin/.test(ht) && /ft³/.test(ht), 'all meters totals with volume');
  // leaving and coming back resets the range
  await pg.click('#tabs [data-tab="today"]'); await pg.click('#tabs [data-tab="history"]'); await pg.click('[data-act="hist-view"][data-v="meters"]'); await pg.waitForTimeout(200);
  ok(/This week ·/.test(await pg.textContent('main')), 'range resets on a new visit');
  // Export tab
  await pg.click('#tabs [data-tab="export"]'); await pg.waitForTimeout(400); await shot('13-export');
  let et = await pg.textContent('main');
  ok(/Quick shares/.test(et) && /Build an export/.test(et) && /Meter totals/.test(et), 'export tab renders');
  for (const k of ['checklist', 'paper', 'flags', 'ci', 'chem', 'boiler']) await pg.check(`[data-change="ex-sel"][data-k="${k}"]`);
  await pg.click('[data-act="ex-key"][data-k="month"]'); await pg.waitForTimeout(500); await shot('14-export-all-sections');
  et = await pg.textContent('main'); ok(/Paper log numbers/.test(et) && /CI wish list/.test(et) && /Fan light-off/.test(et), 'all sections in preview');
  const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 8000 }).catch(() => null), pg.click('[data-act="exp"][data-f="csv"]')]);
  if (dl) { const p = await dl.path(); const csv = fs.readFileSync(p, 'utf8'); ok(/Meter totals/.test(csv) && /CI wish list/.test(csv), 'CSV export has the sections'); fs.copyFileSync(p, OUT + '/export.csv'); }
  else ok(false, 'CSV download');
  const [dl2] = await Promise.all([pg.waitForEvent('download', { timeout: 15000 }).catch(() => null), pg.click('[data-act="exp"][data-f="pdf"]')]);
  ok(!!dl2, 'PDF export'); if (dl2) fs.copyFileSync(await dl2.path(), OUT + '/export.pdf');
  const [dl3] = await Promise.all([pg.waitForEvent('download', { timeout: 15000 }).catch(() => null), pg.click('[data-act="exp"][data-f="png"]')]);
  ok(!!dl3, 'PNG export'); if (dl3) fs.copyFileSync(await dl3.path(), OUT + '/export.png');
  const [dl4] = await Promise.all([pg.waitForEvent('download', { timeout: 15000 }).catch(() => null), pg.click('[data-act="exq-meter"]')]);
  ok(!!dl4, 'quick meter image');
  // 4.31: View buttons show the real PNG before sharing
  await pg.click('[data-act="exq-view"][data-k="meter"]'); await pg.waitForFunction(() => { const i = document.querySelector('.png-view img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 }).catch(() => {});
  ok(await pg.evaluate(() => { const i = document.querySelector('.png-view img'); return !!i && i.naturalWidth > 1000; }), 'meter View shows the PNG'); await shot('14a-view-meter');
  await pg.click('[data-act="pv-zoom"]'); ok(await pg.evaluate(() => document.querySelector('.png-view').classList.contains('zoom')), 'zoom toggles'); await shot('14b-view-zoom');
  const [dl5] = await Promise.all([pg.waitForEvent('download', { timeout: 15000 }).catch(() => null), pg.click('[data-act="pv-share"]')]);
  ok(!!dl5, 'Share from the viewer');
  await pg.click('.sheet-head [data-act="sheet-close"]'); await pg.waitForTimeout(200);
  await pg.click('[data-act="exq-view"][data-k="chem"]'); await pg.waitForSelector('.png-view img'); ok(true, 'chem View opens'); await pg.click('.sheet-head [data-act="sheet-close"]'); await pg.waitForTimeout(200);
  await pg.click('[data-act="exp-view"]'); await pg.waitForFunction(() => [...document.querySelectorAll('.png-view img')].every(i => i.complete && i.naturalWidth > 0), null, { timeout: 15000 }).catch(() => {});
  ok(await pg.evaluate(() => document.querySelectorAll('.png-view img').length >= 1 && [...document.querySelectorAll('.png-view img')].every(i => i.naturalWidth > 0)), 'build-your-own View PNG shows the image(s)'); await shot('14c-view-custom');
  await pg.click('.sheet-head [data-act="sheet-close"]'); await pg.waitForTimeout(200);
  ok(await pg.evaluate(() => window.__wake > 0), 'screen wake lock requested');
  await pg.click('[data-act="go"][data-to="sheet"]'); await pg.waitForTimeout(300);
  ok(await pg.getAttribute('#tabs [data-tab="export"]', 'aria-current') === 'page', 'spreadsheets live under Export tab');
  await pg.click('#tabs [data-tab="more"]'); await pg.waitForTimeout(200); await shot('15-more');
  const mt = await pg.textContent('main'); ok(!/Spreadsheets/.test(mt), 'More: reports moved');
  await pg.click('[data-act="go"][data-to="setGeneral"]'); await pg.waitForTimeout(200); await shot('16-display');
  ok(!/Read meter readings out loud/.test(await pg.textContent('main')), 'read-aloud setting removed');
  await pg.click('#tabs [data-tab="chem"]'); await pg.waitForTimeout(300); ok(!/Share chem PNG/.test(await pg.textContent('main')), 'chem share button moved');
  // 4.32 pruning: removed screens are gone, the rest still opens
  await pg.click('#tabs [data-tab="today"]'); await pg.waitForTimeout(200);
  ok(!(await pg.$('[data-act="round-start"]')), 'guided round button gone');
  await pg.click('#tabs [data-tab="more"]'); await pg.waitForTimeout(200);
  const mt2 = await pg.textContent('main'); ok(!/Boiler terms|Michigan boiler rules|Startup & shutdown|Boiler 1 Manual/.test(mt2), 'Reference items gone from More');
  await pg.click('#tabs [data-tab="plant"]'); await pg.waitForTimeout(300);
  ok(!(await pg.$('[data-to="sander"]')) && !(await pg.$('[data-to="feed"]')), 'sander species and wood feed gone from the map');
  await pg.click('[data-act="pm-go"][data-to="steamer"]'); await pg.waitForSelector('[data-act="pm-steam"]'); await pg.click('[data-act="pm-steam"]'); await pg.waitForTimeout(300);
  ok(/On/.test(await pg.evaluate(() => [...document.querySelectorAll('.pm-box')].find(b => /Walnut steamer/.test(b.textContent)).textContent)), 'walnut steamer still toggles');
  await pg.click('.link-btn[data-to="boiler"]'); await pg.waitForTimeout(300); ok(!/Wood feed/.test(await pg.textContent('main')), 'equipment details opens, no wood feed');
  await pg.click('#tabs [data-tab="chem"]'); await pg.waitForTimeout(300); ok(/Feed pumps/.test(await pg.textContent('main')), 'chem tab opens');
  await pg.click('#tabs [data-tab="history"]'); await pg.waitForTimeout(300); ok(true, 'history opens');
  // 4.34: paper log water line = the reading on the Monday of today's week (on a Monday, today's own reading)
  await pg.evaluate(() => { const s = JSON.parse(localStorage.getItem('nwh4.data')), d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    s.days[k] = s.days[k] || { items: {} }; s.days[k].items.water = { value: 777777, time: '07:20', done: true }; localStorage.setItem('nwh4.data', JSON.stringify(s)); });
  await pg.reload(); await pg.waitForTimeout(600); await pg.click('#tabs [data-tab="today"]'); await pg.waitForTimeout(300);
  const paper = await pg.evaluate(() => (document.querySelector('.paper') || {}).innerText || '');
  ok(/777,777/.test(paper), 'water line shows this week\'s Monday reading: ' + paper.replace(/\s+/g, ' ').slice(0, 220));
  const isMon = new Date().getDay() === 1;
  ok(isMon ? /Close out/.test(paper) && /New sheet/.test(paper) : /This week's sheet/.test(paper) && !/Close out/.test(paper), isMon ? 'Monday: close-out sheet and new sheet' : 'weekday: just this week\'s sheet');
  if (isMon) { const [close, fresh] = paper.split('New sheet'); ok(!/Water Meter/.test(close) && /Water Meter[\s\S]*777,777/.test(fresh), 'water only on the new sheet'); }
  // every Settings row and the CI row on More must open its page
  for (const [to, re] of [['setChecklist', /Checklist/], ['setChem', /target/i], ['setBoilers', /limit|unit/i], ['setGeneral', /PIN/], ['ci', /CI|idea/i]]) {
    await pg.click('#tabs [data-tab="more"]'); await pg.waitForTimeout(200); await pg.click(`[data-act="go"][data-to="${to}"]`); await pg.waitForTimeout(250);
    const t = await pg.textContent('main'); ok(!/Last backup file/.test(t) && re.test(t), `More › ${to} opens`); }
  console.log('errors:', errs); ok(!errs.length, 'no console errors');
  await b.close(); srv.close(); console.log(fails.length ? `${fails.length} FAILED` : 'ALL PASSED'); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
