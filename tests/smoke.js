// End-to-end check in an emulated iPhone. Usage: node tests/smoke.js <backup.json> [outdir]
// Serves this folder on :8811, sets a PIN, restores the backup, visits every screen, exports, and reports errors.
const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), BK = process.argv[2], OUT = process.argv[3] || '/tmp';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(8811);
const fails = [];
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails.push(m); };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
  const pg = await ctx.newPage(), errs = [];
  pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => m.type() === 'error' && errs.push(m.text()));
  let dismissNext = false;
  pg.on('dialog', d => { if (dismissNext) { dismissNext = false; return d.dismiss(); } return d.accept(d.type() === 'prompt' ? '' : undefined); });
  const shot = n => pg.screenshot({ path: `${OUT}/${n}.png` });
  const click = s => pg.click(s);
  await pg.goto('http://localhost:8811/'); await pg.waitForTimeout(400);
  ok(await pg.isVisible('#lock'), 'first launch asks to set a PIN');
  for (const k of '2468') await click(`#lock [data-k="${k}"]`); await click('#lock [data-k="ok"]');
  for (const k of '2468') await click(`#lock [data-k="${k}"]`); await pg.waitForTimeout(300); await click('#lock [data-k="ok"]'); await pg.waitForTimeout(600);
  ok(!(await pg.isVisible('#lock')), 'PIN set, app unlocked');
  const pinRec = await pg.evaluate(() => localStorage.getItem('nwh4.pin'));
  ok(pinRec && !pinRec.includes('2468') && JSON.parse(pinRec).hash, 'PIN stored only as a hash');
  // restore
  await click('#tabs [data-tab="more"]');
  const [fc] = await Promise.all([pg.waitForEvent('filechooser'), click('[data-act="restore-file"]')]);
  await fc.setFiles(BK); await pg.waitForSelector('.sheet'); await shot('restore-preview');
  const prev = await pg.textContent('.sheet'); console.log('   preview:', prev.replace(/\s+/g, ' ').slice(0, 260));
  await click('[data-act="restore-go"]'); await pg.waitForTimeout(800);
  const sum = await pg.evaluate(() => { const s = JSON.parse(localStorage.getItem('nwh4.data')); return { days: Object.keys(s.days).length, bl: s.boilerLog.length, bo: s.blowoff.length, fan: s.fan.length, runs: s.runs.length, legacy: Object.keys(s.legacy) }; });
  console.log('   imported', JSON.stringify(sum));
  ok(sum.days === 50 && sum.runs === 3 && sum.fan >= 8, 'backup imported (50 days, 3 runs)');
  // today
  await click('#tabs [data-tab="today"]'); await pg.waitForTimeout(300); await shot('today');
  // a flagged day
  await pg.evaluate(() => { location.hash = ''; });
  await click('#tabs [data-tab="history"]'); await click('[data-act="hist-view"][data-v="checks"]'); await pg.waitForTimeout(300); await shot('checks');
  const checks = await pg.textContent('main'); console.log('   checks:', checks.replace(/\s+/g, ' ').slice(0, 700));
  ok(/Day bin/.test(checks) && /10\/2[56]\/2026/.test(checks), 'swapped day bin read dates (Oct 25/26) flagged');
  ok(/11\/04\/2026/.test(checks), 'Nov 4 read-date problem flagged');
  await click('[data-act="hist-view"][data-v="cal"]'); await pg.waitForTimeout(200);
  await click('[data-act="cal-month"][data-n="-1"]'); await pg.waitForTimeout(200); await shot('calendar-nov');
  await click('[data-act="hist-view"][data-v="meters"]'); await pg.waitForTimeout(200); await shot('meters');
  // enter readings for a new day via the sequence
  await click('#tabs [data-tab="today"]'); await pg.waitForTimeout(200);
  await click('[data-act="day-shift"][data-n="1"]'); await pg.waitForTimeout(200);
  const day = await pg.evaluate(() => document.querySelector('.day-title input').value); console.log('   entering on', day);
  await click('[data-act="meter-seq"]'); await pg.waitForSelector('#mVal');
  await pg.fill('#mVal', '1054700'); await pg.waitForTimeout(100); const pv = await pg.textContent('#mPrev'); console.log('   preview:', pv);
  ok(/Used/.test(pv), 'live usage preview');
  await shot('meter-sheet');
  await click('[data-act="meter-save"]'); await pg.waitForTimeout(200);
  ok(await pg.isVisible('#mVal'), 'save & next opens the next meter');
  await pg.fill('#mVal', '86000'); // lower than previous b2hrs 86720
  dismissNext = true; await click('[data-act="meter-save"]'); await pg.waitForTimeout(200);
  ok(await pg.isVisible('#mVal'), 'lower reading needs confirmation (dismissed, not saved)');
  await click('.sheet-head [data-act="sheet-close"]');
  await click('.item [data-act="chk-toggle"]'); await pg.waitForTimeout(200);
  const st = await pg.evaluate(d => JSON.parse(localStorage.getItem('nwh4.data')).days[d], day);
  ok(st && st.items.gas.value === 1054700 && st.items.evap.done, 'reading + check saved');
  await shot('today-new');
  // round
  await click('[data-act="round-start"]'); await pg.waitForTimeout(200); await shot('round');
  await click('[data-act="round-exit"]');
  // boiler
  await click('#tabs [data-tab="boiler"]'); await pg.waitForTimeout(200); await shot('boiler');
  await click('[data-act="blow-edit"]'); await click('[data-act="bo-clock"][data-h="9"]'); await click('[data-act="bo-save"]'); await pg.waitForTimeout(200);
  await click('[data-act="bs-log"][data-b="b1"]'); await pg.fill('#bsP', '82'); await pg.fill('#bsT', '1020');
  await pg.dispatchEvent('#bsP', 'input'); const w = await pg.textContent('#bsWarn'); ok(/alarm/.test(w), 'pressure alarm warning: ' + w);
  await click('[data-act="bs-save"]'); await pg.waitForTimeout(200); await shot('boiler-after');
  // procedures
  await click('#tabs [data-tab="more"]'); await click('[data-act="go"][data-to="procs"]'); await pg.waitForTimeout(200);
  const hasActive = await pg.isVisible('.strip.run'); console.log('   imported in-progress run visible:', hasActive);
  await shot('procs');
  await click('[data-act="run-open"]'); await pg.waitForTimeout(200); await shot('run');
  await click('[data-act="run-discard"]'); await pg.waitForTimeout(200);
  await click('[data-act="run-start"][data-id="eq-b1-shutdown"]'); await pg.waitForTimeout(200);
  await click('.step.cur [data-act="run-done"]'); await pg.waitForTimeout(200);
  await click('.step.cur [data-act="run-close-blow"], .step.cur [data-act="run-done"]'); await pg.waitForTimeout(200);
  ok(/remaining/.test(await pg.textContent('main')), 'shutdown timer running after blow-off closed');
  await shot('run-timer');
  await click('[data-act="run-timer-override"]'); await pg.waitForTimeout(200);
  await click('[data-act="run-finish"]'); await pg.waitForTimeout(300);
  ok(await pg.evaluate(() => JSON.parse(localStorage.getItem('nwh4.data')).runs.length) === 4, 'run logged');
  // water chemistry
  await click('#tabs [data-tab="chem"]'); await pg.waitForTimeout(200); await shot('chem-empty');
  const tday = await pg.evaluate(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); });
  const addDay = n => pg.evaluate(([t, n]) => { const [y, m, d] = t.split('-').map(Number); const x = new Date(y, m - 1, d + n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); }, [tday, n]);
  const series = [[34, 3900, 31, 4100, 8.25], [28, 4300, 26, 4600, 8.2], [22, 4700, 19, 5200, 8.1], [26, 4200, 24, 4400, 7.9], [31, 3800, 29, 4000, 8.15], [36, 3600, 33, 3900, 8.3]];
  for (let i = 0; i < series.length; i++) {
    await click('.btn-row [data-act="chem-new"]'); await pg.waitForSelector('#cv-b1so3');
    const v = series[i]; await pg.fill('#cv-b1so3', String(v[0])); await pg.fill('#cv-b1cond', String(v[1])); await pg.fill('#cv-b2so3', String(v[2])); await pg.fill('#cv-b2cond', String(v[3])); await pg.fill('#cv-cph', String(v[4]));
    await pg.dispatchEvent('#cv-b2so3', 'input'); await pg.dispatchEvent('#cv-b2cond', 'input');
    if (i === 2) { await shot('chem-sheet'); const lv = await pg.textContent('#cl-b2so3'); ok(/LOW — raise oxygen scavenger/.test(lv), 'live advice: ' + lv); ok(/HIGH — increase blowdown/.test(await pg.textContent('#cl-b2cond')), 'conductivity advice'); }
    await pg.fill('#cDate', await addDay(i - 5)); await pg.fill('#cTime', '06:3' + i);
    await click('[data-act="chem-save"]'); await pg.waitForTimeout(150);
    if (i === 2) { // adjustment after a bad test
      await click('[data-act="adj-new"]'); await pg.waitForSelector('#aChange');
      await click('#aWhat [data-v="scav"]'); await click('#aB [data-v="b2"]'); await pg.fill('#aChange', 'pump 40% → 50%'); await pg.fill('#aDate', await addDay(i - 5)); await pg.fill('#aTime', '07:00');
      await click('[data-act="adj-save"]'); await pg.waitForTimeout(150);
      await click('[data-act="adj-new"]'); await click('#aWhat [data-v="blowdown"]'); await click('#aB [data-v="b2"]'); await pg.fill('#aChange', 'timer 20 → 30 s'); await pg.fill('#aDate', await addDay(i - 5)); await pg.fill('#aTime', '07:05');
      await click('[data-act="adj-save"]'); await pg.waitForTimeout(150);
    }
  }
  await click('.btn-row [data-act="chem-new"]'); await pg.waitForSelector('#cv-b1so3');
  ok(/Edit water test/.test(await pg.textContent('.sheet-head')) && await pg.inputValue('#cv-b1so3') === '36', "Log test opens today's test (one a day)");
  await pg.fill('#cDate', await addDay(-1)); await click('[data-act="chem-save"]'); await pg.waitForTimeout(200); // moved onto yesterday: replaces it (confirm accepted)
  ok(await pg.evaluate(d => JSON.parse(localStorage.getItem('nwh4.data')).chem.filter(r => r.date === d).length, await addDay(-1)) === 1, 'saving onto a day with a test replaces it');
  { const n = await pg.evaluate(() => JSON.parse(localStorage.getItem('nwh4.data')).chem.length); ok(n === 5, 'five tests left after replace: ' + n); }
  await click('.btn-row [data-act="chem-new"]'); await pg.waitForSelector('#cv-b1so3'); for (const [k, v] of [['b1so3', 36], ['b1cond', 3600], ['b2so3', 33], ['b2cond', 3900], ['cph', 8.3]]) await pg.fill('#cv-' + k, String(v));
  await click('[data-act="chem-save"]'); await pg.waitForTimeout(200);
  const cs2 = await pg.evaluate(() => { const s = JSON.parse(localStorage.getItem('nwh4.data')); return { n: s.chem.length, a: s.chemAdj.length }; });
  ok(cs2.n === 6 && cs2.a === 2, 'six tests and two adjustments saved ' + JSON.stringify(cs2));
  ok(await pg.evaluate(d => { const it = JSON.parse(localStorage.getItem('nwh4.data')).days[d].items; return it.samples.done && it.wscheck.done; }, tday), 'test ticks the sample checklist items');
  await shot('chem'); await pg.screenshot({ path: `${OUT}/chem-full.png`, fullPage: true });
  { const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 10000 }), click('[data-act="chem-png"]')]); const p = `${OUT}/chem-cards.png`; await dl.saveAs(p); ok(fs.statSync(p).size > 5000, 'chem cards PNG ' + dl.suggestedFilename()); }
  await click('[data-act="go"][data-to="chemrep"]'); await pg.waitForTimeout(400);
  await click('[data-act="cr-key"][data-k="7"]'); await pg.waitForTimeout(400);
  await pg.screenshot({ path: `${OUT}/chemrep.png`, fullPage: true });
  ok(await pg.evaluate(() => [...document.querySelectorAll('canvas[data-chart]')].length === 3), 'three trend charts on screen');
  { const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 10000 }), click('[data-act="exp"][data-f="png"]')]); const p = `${OUT}/chem-export.png`; await dl.saveAs(p); ok(fs.statSync(p).size > 5000, 'chem PNG ' + dl.suggestedFilename()); }
  { const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 10000 }), click('[data-act="exp"][data-f="pdf"]')]); const p = `${OUT}/chem-export.pdf`; await dl.saveAs(p); ok(fs.statSync(p).size > 5000, 'chem PDF ' + dl.suggestedFilename()); }
  { const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 10000 }), click('[data-act="exp"][data-f="csv"]')]); const p = `${OUT}/chem-export.csv`; await dl.saveAs(p); ok(fs.statSync(p).size > 300, 'chem CSV'); }
  // today: one-tap PNG of the day
  await click('#tabs [data-tab="today"]'); await pg.waitForTimeout(300); await pg.screenshot({ path: `${OUT}/today-full.png`, fullPage: true });
  { const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 10000 }), click('[data-act="today-png"]')]); const p = `${OUT}/today-export.png`; await dl.saveAs(p); ok(fs.statSync(p).size > 5000, 'today PNG ' + dl.suggestedFilename()); }
  // exports
  await click('#tabs [data-tab="more"]'); await click('[data-act="report-open"]'); await pg.waitForTimeout(300);
  await shot('report');
  for (const f of ['pdf', 'png', 'csv']) {
    const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 10000 }), click(`[data-act="exp"][data-f="${f}"]`)]);
    const p = `${OUT}/export.${f === 'png' ? 'png' : f}`; await dl.saveAs(p); ok(fs.statSync(p).size > 200, `${f} export ${fs.statSync(p).size} bytes (${dl.suggestedFilename()})`);
  }
  await pg.goto('http://localhost:8811/'); await pg.waitForTimeout(400);
  ok(await pg.isVisible('#lock'), 'locked after reload');
  for (const k of '1111') await click(`#lock [data-k="${k}"]`); await pg.waitForTimeout(400);
  ok(/Wrong/.test(await pg.textContent('#lock')), 'wrong PIN rejected');
  for (const k of '2468') await click(`#lock [data-k="${k}"]`); await pg.waitForTimeout(600);
  ok(!(await pg.isVisible('#lock')), 'correct PIN unlocks (auto-submit)');
  await click('#tabs [data-tab="history"]'); await click('[data-act="hist-view"][data-v="meters"]'); await click('[data-act="sh-kind"]').catch(() => {});
  await pg.evaluate(() => document.querySelector('[data-act="tab"][data-tab="more"]').click());
  await click('[data-act="go"][data-to="sheet"]'); await pg.waitForTimeout(300); await shot('sheet-meters');
  // backup save marks status (download path in desktop browsers)
  await Promise.all([pg.waitForEvent('download'), click('#tabs [data-tab="more"]').then(() => click('.card [data-act="backup-save"]'))]);
  await pg.waitForTimeout(300);
  ok(await pg.evaluate(() => !!JSON.parse(localStorage.getItem('nwh4.meta')).lastBackupAt), 'backup recorded');
  // small tap targets
  for (const s of ['today', 'chem', 'history', 'boiler', 'more']) {
    await click(`#tabs [data-tab="${s}"]`); await pg.waitForTimeout(400);
    const small = await pg.evaluate(() => [...document.querySelectorAll('main button, main input, main select, #tabs button')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height && (r.height < 43.5 || r.width < 43.5); }).map(e => e.outerHTML.slice(0, 80)));
    const sw = await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    ok(!small.length && !sw, `${s}: tap targets ≥44px, no sideways scroll` + (small.length ? ' ' + small.join(' | ') : ''));
  }
  // dark mode
  await pg.emulateMedia({ colorScheme: 'dark' }); await click('#tabs [data-tab="today"]'); await pg.waitForTimeout(200); await shot('today-dark');
  ok(!errs.length, 'no JS errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await b.close(); srv.close();
  console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASSED');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); srv.close(); process.exit(1); });
