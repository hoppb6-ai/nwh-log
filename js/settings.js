// More: backup & restore, reports, settings (checklist, meters, boilers, limits, PIN, display) and about.
import { S, update, getMeta, setMeta, backupBlob, backupName, parseBackup, replaceState, listSnapshots, getSnapshot, summarize, unsavedChanges, VERSION, requestPersist } from './store.js';
import { route, act, go, render, pageHead } from './ui.js';
import { $, esc, mdy, uid, shareFiles, pickFile, openSheet, closeSheet, toast } from './util.js';
import { hasPin, showLock, clearPin, checkPin } from './pin.js';
import { applyTheme, PALETTES, DEFAULT_PALETTE } from './theme.js';


route('more', {
  tab: 'more',
  render: () => {
    const m = getMeta();
    return `<div class="sec-head"><h2>Backup</h2></div><div class="card">
        <p>Last backup file: <b>${m.lastBackupAt ? new Date(m.lastBackupAt).toLocaleString('en-US', { hourCycle: 'h23' }) : 'never'}</b>${unsavedChanges() ? '<br><span class="amb-t">Changes since then are only on this phone.</span>' : m.lastBackupAt ? '<br><span class="ok-t">✓ Up to date</span>' : ''}</p>
        <button data-act="backup-save">Save backup file</button>
        <p class="muted small">Choose <b>Save to Files</b> → iCloud Drive in the share sheet. That copy survives a lost or reset phone.</p>
        <div class="btn-row"><button class="secondary" data-act="restore-file">Restore from file…</button><button class="secondary" data-act="snaps-open">Automatic snapshots…</button></div></div>
      <div class="sec-head"><h2>Reports</h2></div><div class="card list">
        <button class="row" data-act="report-open"><span class="lbl">Daily report<small>Checklist, meters and chem for one day</small></span><span class="chev">›</span></button>
        <button class="row" data-act="go" data-to="chemrep"><span class="lbl">Chem report<small>Targets, trend charts and adjustments</small></span><span class="chev">›</span></button>
        <button class="row" data-act="go" data-to="sheet"><span class="lbl">Spreadsheets<small>Meters, checklist or boiler log over a date range</small></span><span class="chev">›</span></button></div>
      <div class="sec-head"><h2>Improvements</h2></div><div class="card list">
        <button class="row" data-act="go" data-to="ci"><span class="lbl">CI wish list<small>Ideas to pitch to Continuous Improvement</small></span>${(S().ci || []).filter(c => !['Done', 'Shelved'].includes(c.status)).length ? `<span class="badge off">${(S().ci || []).filter(c => !['Done', 'Shelved'].includes(c.status)).length} open</span>` : ''}<span class="chev">›</span></button></div>
      <div class="sec-head"><h2>Reference</h2></div><div class="card list">
        <button class="row" data-act="go" data-to="procs"><span class="lbl">Startup & shutdown procedures<small>Plant and equipment step lists</small></span>${S().activeRun ? '<span class="badge">In progress</span>' : ''}<span class="chev">›</span></button>
        <button class="row" data-act="go" data-to="glossary"><span class="lbl">Boiler terms<small>Valves, gauges, components and definitions</small></span><span class="chev">›</span></button>
        <button class="row" data-act="go" data-to="rules"><span class="lbl">Michigan boiler rules<small>Who regulates, inspection intervals, links</small></span><span class="chev">›</span></button>
        <button class="row" data-act="go" data-to="b1manual"><span class="lbl">Boiler 1 Manual<small>Operation manual pages 16–19 and 28–32: startup, prestart checklist, troubleshooting, glossary</small></span><span class="chev">›</span></button></div>
      <div class="sec-head"><h2>Settings</h2></div><div class="card list">
        <button class="row" data-act="go" data-to="setChecklist"><span class="lbl">Checklist & meters</span><span class="chev">›</span></button>
        <button class="row" data-act="go" data-to="setChem"><span class="lbl">Water chemistry targets</span><span class="chev">›</span></button>
        <button class="row" data-act="go" data-to="setBoilers"><span class="lbl">Boilers, units & limits</span><span class="chev">›</span></button>
        <button class="row" data-act="go" data-to="setGeneral"><span class="lbl">PIN, lock & display</span><span class="chev">›</span></button></div>
      <div class="about"><img src="icon-192.png" alt="" width="44" height="44"><div><b>NWH Log ${VERSION}</b><small>Everything stays on this phone</small><small id="persistState"></small></div></div>`;
  },
  after: async () => {
    const p = await requestPersist(), el = $('#persistState');
    if (el) el.textContent = p === true ? 'Storage: kept by the phone ✓' : p === false ? 'Storage: may be cleared by the phone — keep backups current' : '';
  },
});

/* ---------- backup ---------- */
export async function saveBackup() {
  const file = new File([backupBlob()], backupName(), { type: 'application/json' });
  const r = await shareFiles([file], 'NWH Log backup');
  if (r === 'cancelled') return toast('Backup not saved');
  // The share sheet can't tell us where the file went, so ask instead of assuming.
  if (r === 'downloaded' || confirm('Did you save the backup file (for example to Files › iCloud Drive)?')) {
    setMeta({ lastBackupAt: Date.now() }); toast('Backup saved'); render();
  } else toast('Backup not marked as saved');
}

function restorePreview(parsed, label) {
  const s = parsed.summary;
  openSheet('Restore backup', `<p>From ${esc(parsed.from)}${label ? ` · ${esc(label)}` : ''}</p>
    <ul class="facts"><li><b>${s.days}</b> logged days${s.first ? ` (${mdy(s.first)} – ${mdy(s.last)})` : ''}</li><li><b>${s.readings}</b> meter readings</li>
      <li><b>${s.boiler}</b> boiler readings, <b>${s.blowoff}</b> blow-off changes, <b>${s.fan}</b> fan settings</li><li><b>${s.chem || 0}</b> water tests, <b>${s.chemAdj || 0}</b> chemical adjustments</li><li><b>${s.runs}</b> procedure runs</li></ul>
    ${s.legacy ? '<p class="muted small">Data from features this version doesn\'t show (old water test values, AOCs, PM tasks…) is kept inside your backups.</p>' : ''}
    <p class="amb-t">This replaces everything currently in the app. A snapshot of the current data is taken first, so you can undo.</p>
    <div class="btn-row"><button data-act="restore-go">Replace with this backup</button><button class="secondary" data-act="sheet-close">Cancel</button></div>`);
  pending = parsed;
}
let pending = null;

act({
  'backup-save': saveBackup,
  'restore-file': async () => {
    const f = await pickFile(); if (!f) return;
    let text;
    try { text = await f.text(); } catch (e) { return toast(`Couldn't read "${f.name}". If it's in iCloud, open it once in Files so it downloads, then try again.`, 6000); }
    try { restorePreview(parseBackup(JSON.parse(text.replace(/^\uFEFF/, ''))), f.name); }
    catch (e) { toast(e instanceof SyntaxError ? `"${f.name}" is not a backup file (not JSON)` : e.message, 5000); }
  },
  'restore-go': async () => {
    if (!pending) return;
    await replaceState(pending.state, 'restore'); pending = null;
    setMeta({ lastBackupAt: Date.now(), changedAt: Date.now() - 1 });
    closeSheet(); toast('Restored'); go('today', {}, { replace: true });
  },
  'snaps-open': async () => {
    const l = await listSnapshots();
    openSheet('Automatic snapshots', `<p class="muted small">Taken on this phone about every 6 hours of use and before restores. They protect against mistakes, not a lost phone.</p>
      ${l.length ? l.map(s => `<button class="row" data-act="snap-pick" data-id="${s.id}"><span class="lbl">${new Date(s.ts).toLocaleString('en-US', { hourCycle: 'h23' })}<small>${esc(s.label)} · ${s.days} days</small></span><span class="chev">›</span></button>`).join('') : '<p class="muted">No snapshots yet.</p>'}`);
  },
  'snap-pick': async el => {
    const s = await getSnapshot(el.dataset.id); if (!s) return;
    const st = JSON.parse(s.data);
    restorePreview({ state: st, summary: summarize(st), from: 'a snapshot' }, new Date(s.ts).toLocaleString('en-US', { hourCycle: 'h23' }));
  },
});

/* ---------- checklist & meters ---------- */
route('setChecklist', {
  tab: 'more',
  render: () => {
    const L = S().settings.checklist, order = S().settings.meterOrder;
    return `${pageHead('Checklist & meters')}<div class="card"><h2>Checklist items</h2><p class="muted small">Order shown on Today. Meters are entered together, in the read order below.</p>
      ${L.map((it, i) => `<div class="set-row"><input value="${esc(it.label)}" data-change="cl-label" data-i="${i}" aria-label="Item name">
        <div class="set-opts"><label class="toggle small"><input type="checkbox" data-change="cl-meter" data-i="${i}" ${it.meter ? 'checked' : ''}> Meter</label>
        ${it.meter ? `<label class="toggle small"><input type="checkbox" data-change="cl-hours" data-i="${i}" ${it.hours ? 'checked' : ''}> Hours</label>
          <label class="small">Decimals <select data-change="cl-dec" data-i="${i}">${[0, 1, 2].map(n => `<option ${Number(it.dec || 0) === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}
        <button class="small secondary" data-act="cl-move" data-i="${i}" data-d="-1" aria-label="Move up">↑</button><button class="small secondary" data-act="cl-move" data-i="${i}" data-d="1" aria-label="Move down">↓</button>
        <button class="small secondary danger" data-act="cl-del" data-i="${i}" aria-label="Remove">✕</button></div></div>`).join('')}
      <button class="secondary" data-act="cl-add">＋ Add item</button></div>
      <div class="card"><h2>Meter read order</h2><p class="muted small">The order you walk past them.</p>
      ${order.map((id, i) => { const m = L.find(x => x.id === id); return m ? `<div class="set-row line"><span>${i + 1}. ${esc(m.label)}</span><span><button class="small secondary" data-act="mo-move" data-i="${i}" data-d="-1" aria-label="Move up">↑</button><button class="small secondary" data-act="mo-move" data-i="${i}" data-d="1" aria-label="Move down">↓</button></span></div>` : ''; }).join('')}</div>`;
  },
});
const CL = () => S().settings.checklist;
act({
  'cl-label': el => update(s => { s.settings.checklist[Number(el.dataset.i)].label = el.value.trim() || 'Item'; }),
  'cl-meter': el => { update(s => { const it = s.settings.checklist[Number(el.dataset.i)]; it.meter = el.checked; if (!el.checked) { delete it.hours; delete it.dec; } s.settings.meterOrder = s.settings.meterOrder.filter(id => s.settings.checklist.some(x => x.id === id && x.meter)); if (el.checked) s.settings.meterOrder.push(it.id); }); render(); },
  'cl-hours': el => update(s => { s.settings.checklist[Number(el.dataset.i)].hours = el.checked; }),
  'cl-dec': el => update(s => { s.settings.checklist[Number(el.dataset.i)].dec = Number(el.value); }),
  'cl-move': el => { const i = Number(el.dataset.i), j = i + Number(el.dataset.d); if (j < 0 || j >= CL().length) return; update(s => { const l = s.settings.checklist; [l[i], l[j]] = [l[j], l[i]]; }); render(); },
  'cl-del': el => { const it = CL()[Number(el.dataset.i)]; if (!confirm(`Remove "${it.label}" from the checklist? Past entries stay in your data and backups.`)) return; update(s => { s.settings.checklist.splice(Number(el.dataset.i), 1); s.settings.meterOrder = s.settings.meterOrder.filter(id => id !== it.id); }); render(); },
  'cl-add': () => { const n = prompt('New checklist item name'); if (!n || !n.trim()) return; update(s => { s.settings.checklist.push({ id: uid('c'), label: n.trim() }); }); render(); },
  'mo-move': el => { const i = Number(el.dataset.i), j = i + Number(el.dataset.d), l = S().settings.meterOrder; if (j < 0 || j >= l.length) return; update(s => { const o = s.settings.meterOrder; [o[i], o[j]] = [o[j], o[i]]; }); render(); },
});

/* ---------- boilers, units, limits ---------- */
route('setBoilers', {
  tab: 'more',
  render: () => {
    const st = S().settings, u = st.units, L = st.limits;
    return `${pageHead('Boilers, units & limits')}
      <div class="card"><h2>Boilers</h2>${st.boilers.map((b, i) => `<div class="grid2"><label>Name<input value="${esc(b.name)}" data-change="bo-name" data-i="${i}"></label><label>Fuel<input value="${esc(b.fuel || '')}" data-change="bo-fuel" data-i="${i}"></label></div>`).join('')}</div>
      <div class="card"><h2>Units</h2><div class="grid3"><label>Pressure<input value="${esc(u.press)}" data-change="unit" data-k="press"></label><label>Temp<input value="${esc(u.temp)}" data-change="unit" data-k="temp"></label><label>Feed<input value="${esc(u.feed)}" data-change="unit" data-k="feed"></label></div></div>
      <div class="card"><h2>Warning limits</h2><div class="grid2">
        <label>Pressure warning<input inputmode="decimal" value="${L.pAmber}" data-change="lim" data-k="pAmber"></label><label>Pressure alarm<input inputmode="decimal" value="${L.pMax}" data-change="lim" data-k="pMax"></label>
        <label>Boiler 1 low warning (under)<input inputmode="decimal" value="${L.pLow}" data-change="lim" data-k="pLow"></label><label>Boiler 1 low alarm (under)<input inputmode="decimal" value="${L.pLowMax}" data-change="lim" data-k="pLowMax"></label>
        <label>Temp warning<input inputmode="decimal" value="${L.tAmber}" data-change="lim" data-k="tAmber"></label><label>Temp alarm<input inputmode="decimal" value="${L.tMax}" data-change="lim" data-k="tMax"></label></div></div>
      <div class="card"><h2>Report header</h2><div class="grid2"><label>Employer<input value="${esc(st.employer || '')}" data-change="hdr" data-k="employer"></label><label>Operator<input value="${esc(st.operator || '')}" data-change="hdr" data-k="operator"></label></div></div>`;
  },
});
act({
  'bo-name': el => update(s => { s.settings.boilers[Number(el.dataset.i)].name = el.value.trim() || 'Boiler'; }),
  'bo-fuel': el => update(s => { s.settings.boilers[Number(el.dataset.i)].fuel = el.value.trim(); }),
  'unit': el => update(s => { s.settings.units[el.dataset.k] = el.value.trim(); }),
  'lim': el => { const v = Number(el.value); if (el.value.trim() === '' || isNaN(v)) return toast('Enter a number'); update(s => { s.settings.limits[el.dataset.k] = v; }); toast('Saved'); },
  'hdr': el => update(s => { s.settings[el.dataset.k] = el.value.trim(); }),
});

/* ---------- PIN, lock, display ---------- */
route('setGeneral', {
  tab: 'more',
  render: () => {
    const st = S().settings;
    return `${pageHead('PIN, lock & display')}
      <div class="card"><h2>PIN</h2><p>${hasPin() ? '✓ A PIN is set.' : 'No PIN. Anyone with your unlocked phone can open the app.'}</p>
        <div class="btn-row"><button data-act="pin-set">${hasPin() ? 'Change PIN' : 'Set a PIN'}</button>${hasPin() ? '<button class="secondary" data-act="pin-off">Turn off PIN</button>' : ''}</div>
        <label>Lock after the app is in the background for<select data-change="lock-min">${[[1, '1 minute'], [5, '5 minutes'], [15, '15 minutes'], [60, '1 hour']].map(([v, l]) => `<option value="${v}" ${Number(st.lockMin) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <p class="muted small">The PIN is stored only as a scrambled hash. It stops someone from opening the app; it does not encrypt the data.</p></div>
      <div class="card"><h2>Colors</h2><div class="swatches">${Object.entries(PALETTES).map(([k, [name, h, p, bg, ac]]) => `<button class="swatch${(st.palette || DEFAULT_PALETTE) === k ? ' on' : ''}" data-act="palette" data-v="${k}" aria-pressed="${(st.palette || DEFAULT_PALETTE) === k}">
        <i><span style="background:${h}"></span><span style="background:${p}"></span><span style="background:${bg}"></span><span style="background:${ac}"></span></i>${name}</button>`).join('')}</div></div>
      <div class="card"><h2>Display</h2><div class="seg">${[['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<button data-act="theme" data-v="${v}" class="${st.theme === v ? 'on' : ''}">${l}</button>`).join('')}</div>
        <label>Week starts on<select data-change="week-start">${[[0, 'Sunday'], [1, 'Monday']].map(([v, l]) => `<option value="${v}" ${Number(st.weekStart) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <div class="card"><h2>Erase</h2><p class="muted small">Deletes everything in the app on this phone. Save a backup first.</p><button class="secondary danger" data-act="erase">Erase all data…</button></div>`;
  },
});
act({
  'pin-set': async () => {
    if (hasPin()) { const old = prompt('Enter your current PIN'); if (old === null) return; if (!(await checkPin(old))) return toast('Wrong PIN'); }
    await showLock('setup'); render(); toast(hasPin() ? 'PIN set' : 'No PIN');
  },
  'pin-off': async () => { const old = prompt('Enter your current PIN to turn it off'); if (old === null) return; if (!(await checkPin(old))) return toast('Wrong PIN'); clearPin(); render(); toast('PIN turned off'); },
  'lock-min': el => update(s => { s.settings.lockMin = Number(el.value); }),
  'palette': el => { update(s => { s.settings.palette = el.dataset.v; }); applyTheme(); render(); },
  'theme': el => { update(s => { s.settings.theme = el.dataset.v; }); applyTheme(); render(); },
  'week-start': el => update(s => { s.settings.weekStart = Number(el.value); }),
  'erase': async () => {
    if (prompt('Type ERASE to delete all NWH Log data on this phone.') !== 'ERASE') return;
    localStorage.clear(); try { indexedDB.deleteDatabase('nwh4'); } catch (e) { /* ignore */ }
    location.reload();
  },
});
