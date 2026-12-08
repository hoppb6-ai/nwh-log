const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = '/tmp/nwh-log', BK = '/workspace/nwh-backups/nwh-log-backup-2026-12-07.json', OUT = '/workspace/nwh-build/v427';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(8814);
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--disable-features=WebShare'] });
  for (const theme of ['light', 'dark']) {
    const ctx = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'allow', acceptDownloads: true, colorScheme: theme });
    const pg = await ctx.newPage(), errs = [];
    pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => m.type() === 'error' && errs.push(m.text()));
    pg.on('dialog', d => d.accept());
    await pg.goto('http://localhost:8814/'); await pg.waitForTimeout(500);
    if (await pg.isVisible('#lock')) { for (let r = 0; r < 2; r++) { for (const k of '2468') await pg.click(`#lock [data-k="${k}"]`); await pg.waitForTimeout(300); await pg.click('#lock [data-k="ok"]'); await pg.waitForTimeout(400); } }
    await pg.waitForTimeout(500);
    await pg.click('#tabs [data-tab="more"]');
    const [fc] = await Promise.all([pg.waitForEvent('filechooser'), pg.click('[data-act="restore-file"]')]);
    await fc.setFiles(BK); await pg.waitForSelector('.sheet'); await pg.click('[data-act="restore-go"]'); await pg.waitForTimeout(800);
    const before = await pg.evaluate(() => localStorage.getItem('nwh4.data'));
    // More → Reference link
    await pg.click('#tabs [data-tab="more"]'); await pg.waitForTimeout(300);
    const moreLink = await pg.$('#main [data-act="go"][data-to="b1manual"]');
    ok(!!moreLink, theme + ': More → Reference has Boiler 1 Manual');
    await moreLink.scrollIntoViewIfNeeded(); await pg.screenshot({ path: `${OUT}/more-reference-${theme}.png` });
    await moreLink.click(); await pg.waitForTimeout(400);
    ok((await pg.getAttribute('#main', 'data-screen')) === 'b1manual', theme + ': manual screen opens');
    const txt = await pg.evaluate(() => [...document.querySelectorAll('#bmBody p, #bmBody li, #bmBody .gterm, #bmBody .bm-item > span, #bmBody summary')].map(e => [...e.childNodes].filter(n => !(n.nodeType===1 && (n.tagName==='UL'||n.tagName==='OL'||n.tagName==='DETAILS'))).map(n => n.textContent).join(' ')).join('\n') + '\n' + [...document.querySelectorAll('#bmBody .bm-steps > li')].map(li => { const n = li.querySelector('.bm-n').textContent; return n + ' ' + [...li.querySelector('div').children].map(d => d.textContent).join(' '); }).join('\n'));
    const md = fs.readFileSync('/workspace/nwh-build/manual/boiler1-manual.md', 'utf8');
    const norm = s => s.replace(/\s+/g, ' ').trim();
    const shown = norm(txt);
    const miss = [];
    for (let l of md.split('\n')) { l = norm(l.replace(/^#+\s*/, '')); if (!l || /^Boiler 1 Operation Manual \(transcribed/.test(l)) continue;
      const m = l.match(/^(.*?)(?:\s*\(p\.[\d–]+\))?$/); const core = m[1];
      if (core.includes(': ') && /^[A-Z ()]+\s*:/.test(core)) { const k = core.indexOf(': '); if (shown.includes(core.slice(0, k)) && shown.includes(core.slice(k + 2))) continue; }
      if (!shown.includes(l) && !shown.includes(core)) miss.push(l.slice(0, 80)); }
    ok(miss.length === 0, theme + ': all manual lines shown verbatim' + (miss.length ? ' — missing: ' + miss.join(' || ') : ''));
    ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), theme + ': no horizontal scroll (top)');
    await pg.screenshot({ path: `${OUT}/manual-${theme}.png` });
    // font sizes
    const fs_ = await pg.evaluate(() => Math.min(...[...document.querySelectorAll('#bmBody .bm-body p, #bmBody .bm-item span, #bmBody .gterm p')].filter(e => e.offsetHeight).map(e => parseFloat(getComputedStyle(e).fontSize))));
    console.log('   smallest body font px:', fs_);
    // prestart checklist
    await pg.evaluate(() => document.querySelector('[data-id="ivb"]').scrollIntoView());
    const pre = await pg.$$('.bm-ck[data-ck="pre"] input'), fail = await pg.$$('.bm-ck[data-ck="fail"] input');
    ok(pre.length === 14 && fail.length === 5, theme + `: checklist rows prestart=${pre.length} (13 + gas note), flame-failure=${fail.length}`);
    for (const i of [0, 1, 13]) await pre[i].click();
    await fail[0].click();
    console.log('   counts:', await pg.textContent('.bm-ck[data-ck="pre"] .bm-n'), '/', await pg.textContent('.bm-ck[data-ck="fail"] .bm-n'));
    await pg.screenshot({ path: `${OUT}/manual-prestart-${theme}.png` });
    await pg.reload(); await pg.waitForTimeout(600);
    if (await pg.isVisible('#lock')) { for (const k of '2468') await pg.click(`#lock [data-k="${k}"]`); await pg.click('#lock [data-k="ok"]', { force: true }).catch(() => {}); await pg.waitForTimeout(500); }
    console.log('   stored checks:', await pg.evaluate(() => localStorage.getItem('nwh4.b1manual')));
    await pg.evaluate(() => document.querySelector('#tabs [data-tab="more"]').click()); await pg.click('[data-act="go"][data-to="b1manual"]'); await pg.waitForTimeout(300);
    ok((await pg.$$eval('.bm-ck[data-ck="pre"] input:checked', a => a.length)) === 3, theme + ': checks persist after reload');
    await pg.click('.bm-ck[data-ck="pre"] [data-act="b1m-reset"]');
    ok((await pg.$$eval('.bm-ck[data-ck="pre"] input:checked', a => a.length)) === 0 && (await pg.$$eval('.bm-ck[data-ck="fail"] input:checked', a => a.length)) === 1, theme + ': Reset clears prestart only');
    // search
    await pg.fill('[data-input="b1m-find"]', 'flame failure'); await pg.waitForTimeout(300);
    const vis = await pg.$$eval('#bmBody details.bm-sec', a => a.filter(s => !s.hidden && s.offsetHeight).map(s => s.dataset.id));
    console.log('   search "flame failure" visible:', vis.join(','), 'marks', await pg.$$eval('#bmBody mark', a => a.length));
    await pg.screenshot({ path: `${OUT}/manual-search-${theme}.png` });
    await pg.fill('[data-input="b1m-find"]', ''); await pg.waitForTimeout(200);
    ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), theme + ': no horizontal scroll after search');
    // collapse
    await pg.click('#bmBody > details[data-id="vii"] > summary'); ok(!(await pg.$eval('#bmBody > details[data-id="vii"]', e => e.open)), theme + ': section collapses');
    await pg.click('#bmBody > details[data-id="vii"] > summary');
    // procs link
    await pg.evaluate(() => document.querySelector('[data-act="back"]').click()); await pg.waitForTimeout(300);
    await pg.click('[data-act="go"][data-to="procs"]'); await pg.waitForTimeout(300);
    const pl = await pg.$('#main [data-to="b1manual"]'); ok(!!pl, theme + ': procedures screen links to manual');
    if (pl) { await pl.scrollIntoViewIfNeeded(); await pg.screenshot({ path: `${OUT}/procs-link-${theme}.png` }); }
    // data unchanged by manual use
    const after = await pg.evaluate(() => localStorage.getItem('nwh4.data'));
    ok(before === after, theme + ': nwh4.data unchanged by manual/checklist use');
    // backup round trip: save backup file
    await pg.evaluate(() => document.querySelector('#tabs [data-tab="more"]').click()); await pg.waitForTimeout(300);
    const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 8000 }).catch(() => null), pg.click('[data-act="backup-save"]')]);
    if (dl) { const p = `${OUT}/exported-${theme}.json`; await dl.saveAs(p);
      const ex = JSON.parse(fs.readFileSync(p)), orig = JSON.parse(fs.readFileSync(BK));
      const strip = o => { const c = JSON.parse(JSON.stringify(o.data)); return c; };
      const a = JSON.stringify(strip(ex)), c = JSON.stringify(strip(orig));
      console.log('   export app/version:', ex.app, ex.version, ex.schema, '| data equal to source backup:', a === c, '| has b1manual key:', JSON.stringify(ex).includes('b1manual'));
      if (a !== c) { const A = strip(ex), C = strip(orig); for (const k of new Set([...Object.keys(A), ...Object.keys(C)])) if (JSON.stringify(A[k]) !== JSON.stringify(C[k])) console.log('     differs:', k); }
    } else console.log('   no download captured');
    console.log('   errors:', errs.join(' | ') || 'none');
    await ctx.close();
  }
  await b.close();  process.exit(0);
})();
