// Equipment procedures: plant startup/shutdown chains, step-by-step runs with time stamps, editing and history.
import { S, update } from './store.js';
import { route, act, go, render, cur, pageHead } from './ui.js';
import { $, esc, uid, ymd, md, mdy, nowHM, fmtNum, clone, toast, haptic, openSheet, closeSheet } from './util.js';
import { blowNow, latest, logBlow, wheelSvg } from './boiler.js';

const EQUIP = [{ id: 'b1', name: 'Boiler 1' }, { id: 'scr', name: 'Scrubber' }];
const KIND = { startup: 'Startup', shutdown: 'Shutdown' };

/* Built-in steps. Step types: yn (yes/no answer), tempgate (needs Boiler 1 temp >= min),
   blowoff (blow-off must be closed), timer (wait N minutes), afterTimer (locked until the timer ends). */
export const BUILTIN = {
  'eq-b1-startup': { eq: 'b1', kind: 'startup', bv: 2, steps: [
    { text: 'Ensure wood feed selector in off position.' },
    { text: 'Put alarm into test mode (before boiler is turned on).' },
    { text: 'Turn burner switch to on.' },
    { text: 'If voltage is 0.0 and not gaining to 5.0 volts during ignition sequence, check photo eye. If it continues adjust fan SLOWLY until voltage reads.', caution: 'Trouble shooting flame failure issues' },
    { text: 'Is the day bin grinder operating?', type: 'yn' },
    { text: 'Once temp is at 650, turn on wood feed selection.', type: 'tempgate', min: 650, b: 'b1' },
    { text: 'Turn alarm off (out of test mode) after boiler is running.' }] },
  'eq-b1-shutdown': { eq: 'b1', kind: 'shutdown', steps: [
    { text: 'Turn wood feed switch to the up-and-down (off) position.' },
    { text: 'Close blow-off if open.', type: 'blowoff' },
    { text: 'Wait 10 minutes.', type: 'timer', min: 10 },
    { text: 'Turn boiler switch to off.', type: 'afterTimer' }] },
  'eq-scr-startup': { eq: 'scr', kind: 'startup', steps: [
    { text: 'Press E-stop button.' }, { text: 'Pull chain to engage exhaust diverter.' }, { text: 'Turn on conveyor switch.' }, { text: 'Turn on pump switch.' }] },
  'eq-scr-shutdown': { eq: 'scr', kind: 'shutdown', steps: [
    { text: 'Turn drag conveyor switch to off.' }, { text: 'Turn pump switch to off (up-and-down position).' }] },
};
export const CHAINS = {
  'plant-startup': { name: 'Plant startup (Scrubber → Boiler 1)', secs: ['eq-scr-startup', 'eq-b1-startup'] },
  'plant-shutdown': { name: 'Plant shutdown (Boiler 1 → Scrubber)', secs: ['eq-b1-shutdown', 'eq-scr-shutdown'] },
};

export function proc(id) {
  const b = BUILTIN[id]; if (!b) return null;
  const o = S().procs[id];
  return Object.assign({ id }, clone(b), o ? { steps: clone(o.steps) } : {});
}
const procName = id => { const p = BUILTIN[id]; return p ? `${EQUIP.find(e => e.id === p.eq).name} ${KIND[p.kind]}` : id; };
const runName = r => CHAINS[r.pid] ? CHAINS[r.pid].name : procName(r.pid);
const stampNow = () => { const d = new Date(); return { date: ymd(d), time: nowHM(), ts: d.getTime() }; };
const when = s => s ? `${mdy(s.date)} ${s.time}` : '';
const run = () => S().activeRun;
const setRun = r => update(s => { s.activeRun = r; });

export function activeRunCard() {
  const r = run(); if (!r) return '';
  const n = r.steps.filter(s => s.done).length;
  return `<button class="strip run" data-act="run-open"><span class="live" aria-hidden="true"></span>
    <span><b>${esc(runName(r).replace(/ \(.*\)$/, ''))}</b><small>In progress · ${n}/${r.steps.length} steps · since ${md(r.started.date)} ${esc(r.started.time)}</small></span><span class="strip-act">Resume</span></button>`;
}

/* ---------- home ---------- */
const POWER = '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M12 3v9"/><path d="M6.3 7.3a8 8 0 1011.4 0"/></svg>';
route('procs', {
  tab: 'more',
  render: () => {
    const last = id => S().runs.filter(x => x.pid === id).slice(-1)[0];
    const lastTxt = id => { const l = last(id); return l ? `Last run ${md(l.date)} ${esc(l.time)}` : 'Never run'; };
    return `${activeRunCard()}
      <div class="sec-head"><h2>Plant</h2></div>
      ${Object.entries(CHAINS).map(([k, c]) => `<button class="card action${k === 'plant-shutdown' ? ' off' : ''}" data-act="run-start" data-id="${k}">
        <span class="action-ico">${POWER}</span><span class="lbl"><b>${esc(c.name.replace(/ \(.*\)/, ''))}</b><small>${esc(c.name.match(/\((.*)\)/)[1])} · ${lastTxt(k)}</small></span><span class="chev">›</span></button>`).join('')}
      ${EQUIP.map(e => `<div class="sec-head"><h2>${e.name}</h2></div><div class="card list">${Object.keys(KIND).map(k => { const id = `eq-${e.id}-${k}`, p = proc(id);
        return `<div class="proc-row"><div class="lbl"><b>${KIND[k]}</b><small>${p.steps.length} steps · ${lastTxt(id)}</small></div>
          <button class="small secondary" data-act="proc-edit" data-id="${id}">Edit</button><button class="small" data-act="run-start" data-id="${id}">Run</button></div>`; }).join('')}${e.id === 'b1' ? `<button class="row" data-act="go" data-to="b1manual"><span class="lbl">Boiler 1 Manual<small>Printed operation manual (startup, prestart checklist, flame-failure restart, troubleshooting)</small></span><span class="chev">›</span></button>` : ''}</div>`).join('')}
      <div class="sec-head"><h2>History</h2></div>
      <div class="card list">${S().runs.length ? S().runs.slice(-15).reverse().map(r => `<button class="hrow" data-act="run-view" data-id="${esc(r.id)}"><span class="lbl"><b>${esc(r.name)}</b><small>${esc(r.summary || '')}</small></span><span class="stamp">${md(r.date)}<br>${esc(r.time)}</span></button>`).join('') : '<p class="muted pad">No runs logged yet.</p>'}</div>`;
  },
});

/* ---------- running ---------- */
let tick = null;
function timerLeft(r) {
  const s = r.steps.find(x => x.type === 'timer'); if (!s || !s.startTs) return null;
  return Math.max(0, s.startTs + (s.min || 10) * 60000 - Date.now());
}
const fmtMs = ms => { const t = Math.ceil(ms / 1000); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
function checkTimer() {
  const r = run(); if (!r) return;
  const s = r.steps.find(x => x.type === 'timer');
  if (s && s.startTs && !s.done && Date.now() >= s.startTs + (s.min || 10) * 60000) {
    const d = new Date(s.startTs + (s.min || 10) * 60000);
    s.done = { date: ymd(d), time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, ts: d.getTime() };
    setRun(r);
  }
}

function stepBody(r, s, i, isCur) {
  const left = timerLeft(r);
  if (s.type === 'blowoff') {
    const c = blowNow(), open = c && c.valve === 'Open';
    if (s.done) return `<p class="ok-t">● Blow-off closed${s.closedByRun ? ' (in this run)' : ''}</p>`;
    return `<div class="bo-step">${wheelSvg(c ? c.clock : 12, c && c.valve, 72)}<div>${open ? `<b class="amb-t">◯ Blow-off is OPEN</b><small>since ${when(c)}</small>` : `<b class="ok-t">● ${c ? 'Closed' : 'Not set'}</b>`}
      ${isCur ? (open ? `<button data-act="run-close-blow" data-i="${i}">Close blow-off</button>` : `<button data-act="run-done" data-i="${i}">✓ Confirm closed</button>`) : ''}</div></div>`;
  }
  if (s.type === 'tempgate') {
    const t = latest(s.b || 'b1', 'temp'), tv = t ? Number(t.temp) : null, ok = tv != null && tv >= (s.min || 650), U = S().settings.units;
    if (s.done) return `<p class="muted">Temp at the time: ${s.tempAt != null ? fmtNum(s.tempAt) + U.temp : '—'}${s.override ? ' (override)' : ''}</p>`;
    return `<div class="gate ${ok ? 'ok' : 'wait'}"><small>Latest Boiler 1 temp</small><b>${tv != null ? fmtNum(tv) + esc(U.temp) : '—'}</b><small>${t ? when(t) : ''} · need ≥ ${s.min || 650}</small></div>
      ${isCur ? `<div class="time-row"><input id="gateTemp" inputmode="decimal" placeholder="Temp now"><button class="secondary" data-act="run-temp" data-i="${i}">Save temp</button></div>
        ${ok ? `<button data-act="run-done" data-i="${i}">✓ Wood feed on</button>` : `<button disabled>Waiting for ${s.min || 650}</button><button class="small secondary" data-act="run-temp-override" data-i="${i}">Override…</button>`}` : ''}`;
  }
  if (s.type === 'yn') {
    if (s.done) return s.answer === 'N' ? '<p class="amb-t">⚠ Answer: NO (logged)</p>' : '<p class="ok-t">Answer: YES</p>';
    return isCur ? `<div class="btn-row"><button data-act="run-done" data-i="${i}" data-ans="Y">Yes</button><button class="secondary" data-act="run-done" data-i="${i}" data-ans="N">No</button></div>` : '';
  }
  if (s.type === 'timer') {
    if (s.done) return s.override ? '<p class="amb-t">Timer overridden</p>' : '';
    return s.startTs ? `<div class="timer"><b id="runTimer">${left > 0 ? fmtMs(left) : '00:00'}</b><small>${left > 0 ? 'remaining · started ' + s.start.time : "Time's up"}</small></div>` : '<p class="muted">Starts when the step before it is done.</p>';
  }
  if (!isCur) return '';
  if (s.type === 'afterTimer' && left > 0) return `<button disabled>Wait ${fmtMs(left)}</button><button class="small secondary" data-act="run-timer-override" data-i="${i}">Override timer…</button>`;
  return `<button data-act="run-done" data-i="${i}">✓ Done</button>`;
}

route('run', {
  tab: 'more',
  render: () => {
    checkTimer();
    const r = run();
    if (!r) return '<p class="muted">No procedure in progress.</p><button data-act="go" data-to="procs">Back</button>';
    const cur = r.steps.findIndex(s => !s.done), n = r.steps.filter(s => s.done).length, chain = (r.secs || []).length > 1;
    return `${pageHead(esc(runName(r)))}<div class="bar"><i style="width:${Math.round(n / r.steps.length * 100)}%"></i></div>
      <p class="muted">Started ${when(r.started)} · ${n}/${r.steps.length} steps</p>
      ${r.steps.map((s, i) => `${chain && (!i || r.steps[i - 1].sec !== s.sec) ? `<h3 class="sec">${esc(procName(s.sec))}</h3>` : ''}
        <div class="card step${s.done ? ' done' : ''}${i === cur ? ' cur' : ''}" data-i="${i}"><div class="step-h"><span class="num">${s.done ? '✓' : i + 1}</span><b>${esc(s.text)}</b><span class="time">${s.done ? esc(s.done.time) : ''}</span></div>
          ${s.caution ? `<p class="caution">⚠ ${esc(s.caution)}</p>` : ''}${stepBody(r, s, i, i === cur || (s.type === 'afterTimer' && i === cur + 1 && r.steps[cur].type === 'timer' && !!r.steps[cur].startTs))}</div>`).join('')}
      <div class="btn-row">${cur < 0 ? '<button data-act="run-finish">✓ Finish & log run</button>' : '<button class="secondary" data-act="run-finish">Save partial run</button>'}
        <button class="secondary danger" data-act="run-discard">Discard</button></div>`;
  },
  after: () => {
    clearInterval(tick);
    const r = run(); if (!r || timerLeft(r) == null || timerLeft(r) <= 0) return;
    tick = setInterval(() => {
      if (cur().name !== 'run' || !run()) return clearInterval(tick);
      const L = timerLeft(run()), el = $('#runTimer');
      if (el) el.textContent = fmtMs(L || 0);
      if (!L) { clearInterval(tick); render(); }
    }, 1000);
  },
});

function mark(i, extra) {
  const r = run(), s = r.steps[i], st = stampNow();
  s.done = st; Object.assign(s, extra || {});
  const nx = r.steps[i + 1];
  if (nx && nx.type === 'timer' && !nx.startTs) { nx.startTs = st.ts; nx.start = st; }
  setRun(r); haptic(); render();
  const c = document.querySelector('.step.cur'); if (c) c.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

export function startRun(id) {
  const c = run();
  if (c) { if (c.pid === id) return go('run'); if (!confirm('Another procedure is in progress. Discard it and start this one?')) return; }
  const ids = CHAINS[id] ? CHAINS[id].secs : [id], steps = [];
  ids.forEach(pid => (proc(pid) || { steps: [] }).steps.forEach(st => steps.push(Object.assign({}, st, { sec: pid, done: null }))));
  if (!steps.length) return toast('This procedure has no steps yet');
  setRun({ pid: id, secs: ids, started: stampNow(), steps });
  go('run');
}

act({
  'go': el => go(el.dataset.to),
  'run-open': () => go('run'),
  'run-start': el => startRun(el.dataset.id),
  'run-done': el => {
    const i = Number(el.dataset.i), s = run().steps[i];
    if (s.type === 'yn') return mark(i, { answer: el.dataset.ans === 'N' ? 'N' : 'Y' });
    if (s.type === 'tempgate') { const t = latest(s.b || 'b1', 'temp'); return mark(i, { tempAt: t ? t.temp : null }); }
    mark(i);
  },
  'run-close-blow': el => {
    const c = blowNow(); logBlow('Closed', c ? c.clock : 12, 'Boiler 1 shutdown');
    toast('Blow-off closed & logged'); mark(Number(el.dataset.i), { closedByRun: true });
  },
  'run-temp': el => {
    const v = Number(($('#gateTemp') || {}).value);
    if (!(v > 0)) return toast('Enter a temp');
    const s = run().steps[Number(el.dataset.i)];
    update(st => st.boilerLog.push({ id: uid('bs'), b: s.b || 'b1', date: ymd(), time: nowHM(), temp: v }));
    render(); toast('Temp saved');
  },
  'run-temp-override': el => {
    const i = Number(el.dataset.i), s = run().steps[i], t = latest(s.b || 'b1', 'temp');
    if (!confirm(`Temp is ${t ? t.temp : 'not logged'}, below ${s.min || 650}. Turn on wood feed anyway? This is logged as an override.`)) return;
    mark(i, { override: true, tempAt: t ? t.temp : null });
  },
  'run-timer-override': el => {
    if (!confirm('Timer not finished. Do this step now anyway? This is logged as an override.')) return;
    const r = run(), t = r.steps.find(s => s.type === 'timer');
    if (t && !t.done) { t.done = stampNow(); t.override = true; setRun(r); }
    mark(Number(el.dataset.i), { override: true });
  },
  'run-discard': () => { if (!confirm('Discard this run? Blow-off and temp entries already saved are kept.')) return; setRun(null); go('procs', {}, { replace: true }); },
  'run-finish': () => {
    const r = run(); if (!r) return;
    const done = r.steps.filter(s => s.done).length;
    if (done < r.steps.length && !confirm(`${r.steps.length - done} step(s) not done. Save the run anyway?`)) return;
    const chain = (r.secs || []).length > 1;
    const parts = chain ? r.secs.map(id => { const l = r.steps.filter(s => s.sec === id); return `${procName(id)}: ${l.filter(s => s.done).length}/${l.length}`; }) : [];
    const summary = [...parts, `${done}/${r.steps.length} steps`, r.steps.some(s => s.override) && 'override used', r.steps.some(s => s.closedByRun) && 'blow-off closed',
      ...r.steps.filter(s => s.answer === 'N').map(s => '⚠ NO: ' + s.text)].filter(Boolean).join(' · ');
    update(s => {
      s.runs.push({ id: uid('run'), pid: r.pid, name: runName(r), date: r.started.date, time: r.started.time, summary,
        steps: r.steps.map(x => ({ text: (chain ? `[${procName(x.sec)}] ` : '') + x.text + (x.type === 'tempgate' && x.done ? ` — temp ${x.tempAt ?? '?'}` : '') + (x.answer ? ` — Answer: ${x.answer === 'N' ? 'NO' : 'YES'}` : '') + (x.override ? ' (override)' : ''),
          date: x.done ? x.done.date : '', time: x.done ? x.done.time : '' })) });
      s.activeRun = null;
    });
    toast('Run logged'); go('procs', {}, { replace: true });
  },
  'run-view': el => {
    const r = S().runs.find(x => x.id === el.dataset.id); if (!r) return;
    openSheet(r.name, `<p class="muted">${mdy(r.date)} ${esc(r.time)}</p>${r.summary ? `<p>${esc(r.summary)}</p>` : ''}
      <ol class="run-steps">${r.steps.map(s => `<li><span>${esc(s.text)}</span><small>${s.time ? esc(s.time) : 'not done'}</small></li>`).join('')}</ol>
      <div class="btn-row"><button class="secondary danger" data-act="run-delete" data-id="${esc(r.id)}">Delete</button><button data-act="sheet-close">Close</button></div>`);
  },
  'run-delete': el => { if (!confirm('Delete this logged run?')) return; update(s => { s.runs = s.runs.filter(x => x.id !== el.dataset.id); }); closeSheet(); render(); },
});

/* ---------- editing ---------- */
let draft = null;
route('procEdit', {
  tab: 'more',
  render: ({ id }) => {
    if (!draft || draft.id !== id) draft = proc(id);
    const T = s => s.type === 'tempgate' ? `🌡 Waits for temp ≥ <input type="number" inputmode="numeric" value="${s.min || 650}" data-change="pe-min" data-i="${draft.steps.indexOf(s)}" aria-label="Gate temp">`
      : s.type === 'yn' ? '❓ Yes / No answer' : s.type === 'blowoff' ? '🔧 Checks the blow-off is closed'
      : s.type === 'timer' ? `⏱ Timer <input type="number" inputmode="numeric" value="${s.min || 10}" data-change="pe-min" data-i="${draft.steps.indexOf(s)}" aria-label="Minutes"> min` : '⏱ Unlocks after the timer';
    return `${pageHead('Edit steps', esc(procName(id)))}
      ${draft.steps.map((s, i) => `<div class="card step-ed"><div class="step-h"><span class="num">${i + 1}</span><textarea rows="2" data-change="pe-text" data-i="${i}" aria-label="Step ${i + 1}">${esc(s.text)}</textarea></div>
        ${s.type ? `<small class="muted">${T(s)}</small>` : ''}
        <input value="${esc(s.caution || '')}" placeholder="⚠ Caution (optional)" data-change="pe-caution" data-i="${i}" aria-label="Caution">
        <div class="btn-row"><button class="small secondary" data-act="pe-move" data-i="${i}" data-d="-1" aria-label="Move up">↑</button><button class="small secondary" data-act="pe-move" data-i="${i}" data-d="1" aria-label="Move down">↓</button><button class="small secondary danger" data-act="pe-del" data-i="${i}" aria-label="Delete step">Delete</button></div></div>`).join('')}
      <button class="secondary" data-act="pe-add">＋ Add step</button>
      <div class="btn-row"><button data-act="pe-save">Save</button><button class="secondary" data-act="pe-cancel">Cancel</button>${S().procs[id] ? '<button class="secondary danger" data-act="pe-reset">Reset to built-in</button>' : ''}</div>`;
  },
});
act({
  'proc-edit': el => { draft = null; go('procEdit', { id: el.dataset.id }); },
  'pe-text': el => { draft.steps[Number(el.dataset.i)].text = el.value; },
  'pe-caution': el => { draft.steps[Number(el.dataset.i)].caution = el.value; },
  'pe-min': el => { draft.steps[Number(el.dataset.i)].min = Math.max(1, Number(el.value) || 1); },
  'pe-move': el => { const i = Number(el.dataset.i), j = i + Number(el.dataset.d), s = draft.steps; if (j < 0 || j >= s.length) return; [s[i], s[j]] = [s[j], s[i]]; render(); },
  'pe-del': el => { draft.steps.splice(Number(el.dataset.i), 1); render(); },
  'pe-add': () => { draft.steps.push({ text: '' }); render(); const t = document.querySelectorAll('.step-ed textarea'); t[t.length - 1].focus(); },
  'pe-save': () => {
    const steps = draft.steps.map(s => Object.assign({}, s, { text: String(s.text || '').trim(), caution: String(s.caution || '').trim() || undefined })).filter(s => s.text);
    update(s => { s.procs[draft.id] = { steps }; }); draft = null; toast('Saved'); go('procs', {}, { replace: true });
  },
  'pe-cancel': () => { draft = null; go('procs', {}, { replace: true }); },
  'pe-reset': () => { if (!confirm('Reset to the built-in steps?')) return; const id = draft.id; update(s => { delete s.procs[id]; }); draft = null; go('procs', {}, { replace: true }); },
});
