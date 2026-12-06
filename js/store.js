// App state, saving to the device, automatic snapshots, backups and import of old (v1) backups.
import { clone, uid, ymd, validHM, toast } from './util.js';

export const APP = 'nwh-log';
export const SCHEMA = 2;
export const VERSION = '4.14.0';

const KEY = 'nwh4.data';
const META = 'nwh4.meta';

export const DEFAULT_CHECKLIST = [
  { id: 'evap', label: 'Fill Evap Tank' },
  { id: 'samples', label: 'Collect water samples' },
  { id: 'gas', label: 'Gas meter reading', meter: true },
  { id: 'b2gas', label: 'Boiler 2 Gas Meter', meter: true },
  { id: 'daybin', label: 'Day bin cycle meter', meter: true, count: 'cycles', per: 0.5, perUnit: 'ft³' },
  { id: 'b2hrs', label: 'Boiler 2 hour meter', meter: true, hours: true, dec: 2 },
  { id: 'b1hrs', label: 'Boiler 1 hour meter', meter: true, hours: true, dec: 1 },
  { id: 'scrubhrs', label: 'Scrubber hour meter', meter: true, hours: true, dec: 1 },
  { id: 'water', label: 'Water meter', meter: true },
  { id: 'b1check', label: 'Boiler 1 system check' },
  { id: 'b2check', label: 'Boiler 2 system check' },
  { id: 'wscheck', label: 'Water sample check' },
];

/** Water chemistry tests: g = boiler id or 'cond' (condensate). */
export const DEFAULT_CHEM = [
  { id: 'b1so3', g: 'b1', kind: 'sulfite', name: 'Sulfite', unit: 'ppm', min: 20, max: 50, dec: 0 },
  { id: 'b1cond', g: 'b1', kind: 'cond', name: 'Conductivity', unit: 'µS/cm', min: null, max: 5000, dec: 0 },
  { id: 'b2so3', g: 'b2', kind: 'sulfite', name: 'Sulfite', unit: 'ppm', min: 20, max: 50, dec: 0 },
  { id: 'b2cond', g: 'b2', kind: 'cond', name: 'Conductivity', unit: 'µS/cm', min: null, max: 5000, dec: 0 },
  { id: 'cph', g: 'cond', kind: 'ph', name: 'pH', unit: 'pH', min: 8, max: 8.5, dec: 2 },
];

export function freshState() {
  return {
    app: APP, schema: SCHEMA,
    settings: {
      employer: 'NWH', operator: '', weekStart: 1,
      checklist: clone(DEFAULT_CHECKLIST),
      meterOrder: ['gas', 'b2hrs', 'b2gas', 'daybin', 'water', 'scrubhrs', 'b1hrs'],
      boilers: [{ id: 'b1', name: 'Boiler 1', fuel: 'Sawdust' }, { id: 'b2', name: 'Boiler 2', fuel: 'Gas' }],
      units: { temp: '°F', press: 'psi', feed: '%' },
      limits: { pAmber: 75, pMax: 80, tAmber: 1000, tMax: 1100 },
      theme: 'auto', lockMin: 5,
      chem: { tests: clone(DEFAULT_CHEM) },
      species: ['Red oak', 'Soft maple', 'Hard maple', 'Walnut'], // what the sander runs; editable from Today
    },
    days: {},        // 'YYYY-MM-DD' -> { items: { id: { done, time, note, value, readDate } } }
    boilerLog: [],   // { id, b, date, time, press, temp, feed, status, note }
    blowoff: [],     // { id, date, time, valve: 'Open'|'Closed', clock: 1..12, note }
    fan: [],         // { id, kind: 'full'|'ign', date, time, hz, note }
    runs: [],        // finished procedure runs
    activeRun: null, // procedure in progress
    chem: [],        // water tests { id, date, time, v: { testId: number }, note }
    chemAdj: [],
    scrubClean: [],  // scrubber cleanings { id, task: 'fan'|'elim', date, time, hrs (scrubber hour meter), note }
    woodFeed: [],    // wood feed on/off { id, date, time, on, reason, note }
    silo: [],        // fuel silo soundings { id, date, time, down (ft of rope from the top hatch), note }     // chemical adjustments { id, date, time, what, b, change, note }
    procs: {},       // edited procedures by id (built-ins are used otherwise)
    legacy: {},      // data from features the old app had that this one does not show; kept in backups
  };
}

let state = null;
let meta = {};
const listeners = new Set();

export const S = () => state;
export const onChange = f => listeners.add(f);
const emit = () => listeners.forEach(f => { try { f(); } catch (e) { console.error(e); } });

function normalize(s) {
  const f = freshState();
  s = Object.assign(f, s);
  s.settings = Object.assign(freshState().settings, s.settings);
  s.settings.units = Object.assign(freshState().settings.units, s.settings.units);
  s.settings.limits = Object.assign(freshState().settings.limits, s.settings.limits);
  // 4.5: day bin cycle meter converts counts to volume (1 cycle = 0.5 ft³)
  const bin = s.settings.checklist.find(i => i.id === 'daybin');
  if (bin && bin.per == null) Object.assign(bin, { count: 'cycles', per: 0.5, perUnit: 'ft³' });
  const meterIds = s.settings.checklist.filter(i => i.meter).map(i => i.id);
  s.settings.meterOrder = [...new Set([...(s.settings.meterOrder || []).filter(id => meterIds.includes(id)), ...meterIds])];
  if (!s.settings.chem || !Array.isArray(s.settings.chem.tests) || !s.settings.chem.tests.length) s.settings.chem = { tests: clone(DEFAULT_CHEM) };
  ['boilerLog', 'blowoff', 'fan', 'runs', 'chem', 'chemAdj', 'silo', 'woodFeed', 'scrubClean'].forEach(k => { if (!Array.isArray(s[k])) s[k] = []; });
  // 4.14: feed pump baseline as of 12/06/2026, added once (deleting these entries later won't bring them back).
  if (!s.settings.pumpBaseline) {
    s.settings.pumpBaseline = 1;
    const hasPump = w => s.chemAdj.some(a => a.what === w && a.stroke != null);
    const add = (id, what, time, stroke, speed, note) => s.chemAdj.push({ id, date: '2026-12-06', time, what, b: '', stroke, speed, change: '', note });
    if (!hasPump('scav')) add('base-scav', 'scav', '16:54', 50, 45, 'Baseline (BWT-239), not adjusted recently');
    if (!hasPump('volamene')) {
      add('base-vola', 'volamene', '16:54', 25, 30, 'Baseline before the 12/06 change');
      add('base-vola-2', 'volamene', '16:55', 20, 25, 'Turned down 5 on stroke and speed (condensate pH high)');
    }
  }
  return s;
}

export function loadState() {
  try { state = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { state = null; }
  state = normalize(state || {});
  try { meta = JSON.parse(localStorage.getItem(META) || '{}'); } catch (e) { meta = {}; }
  return state;
}

export const getMeta = () => meta;
export function setMeta(patch) { Object.assign(meta, patch); localStorage.setItem(META, JSON.stringify(meta)); }

const loggedDays = s => Object.keys(s.days || {}).filter(d => Object.keys((s.days[d] || {}).items || {}).length).length;
let lastDayCount = null;

/** Persist the current state. Takes a snapshot first if logged days would drop. */
export function save() {
  const n = loggedDays(state);
  if (lastDayCount != null && n < lastDayCount) snapshot('before days were removed', true);
  lastDayCount = n;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (e) {
    toast('⚠ Could not save — phone storage is full. Save a backup now.', 6000);
    throw e;
  }
  setMeta({ changedAt: Date.now() });
  autoSnapshot();
  emit();
}

/** Mutate the state and save it. */
export function update(fn) { fn(state); save(); }

/** Replace everything (restore/import). A snapshot of the current data is taken first. */
export async function replaceState(next, label) {
  await snapshot('before ' + label, true);
  state = normalize(clone(next));
  lastDayCount = loggedDays(state);
  save();
}

/** Ask iOS/Safari not to clear this app's storage. Home Screen apps are usually kept anyway. */
export async function requestPersist() {
  try {
    if (!navigator.storage || !navigator.storage.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch (e) { return null; }
}

/* ---------- automatic snapshots (IndexedDB, on this device) ---------- */
const SNAP_MAX = 30;
let dbP = null;
function db() {
  if (!dbP) dbP = new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error('IndexedDB unavailable'));
    const r = indexedDB.open('nwh4', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('snaps', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbP;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('snaps', mode), st = t.objectStore('snaps'), r = fn(st);
    t.oncomplete = () => res(r && 'result' in r ? r.result : undefined); t.onerror = () => rej(t.error);
  });
}
export async function snapshot(label, force) {
  try {
    if (!force && !loggedDays(state)) return;
    await tx('readwrite', st => st.put({ id: uid('s'), ts: Date.now(), label, days: loggedDays(state), data: JSON.stringify(state) }));
    const all = await listSnapshots();
    for (const s of all.slice(SNAP_MAX)) await tx('readwrite', st => st.delete(s.id));
  } catch (e) { console.warn('snapshot failed', e); }
}
let snapTimer = null;
function autoSnapshot() {
  clearTimeout(snapTimer);
  snapTimer = setTimeout(() => {
    if (Date.now() - (meta.autoSnapAt || 0) < 6 * 3600e3) return;
    setMeta({ autoSnapAt: Date.now() }); snapshot('automatic');
  }, 1500);
}
export async function listSnapshots() {
  try { const l = await tx('readonly', st => st.getAll()); return (l || []).sort((a, b) => b.ts - a.ts); } catch (e) { return []; }
}
export async function getSnapshot(id) { return tx('readonly', st => st.get(id)); }

/* ---------- backups ---------- */
export function backupBlob() {
  const body = { app: APP, schema: SCHEMA, version: VERSION, exported: new Date().toISOString(), data: state };
  return new Blob([JSON.stringify(body, null, 1)], { type: 'application/json' });
}
export function backupName() {
  const d = new Date();
  return `NWH-Log-Backup-${ymd(d)}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}.json`;
}
/** Has anything changed since the last backup file the user confirmed saving? */
export const unsavedChanges = () => !!meta.changedAt && (!meta.lastBackupAt || meta.changedAt > meta.lastBackupAt);

/**
 * Turn a parsed backup file (this app's, or the old NWH Boiler Log v1) into state.
 * Returns { state, summary } or throws with a readable message.
 */
export function parseBackup(json) {
  if (!json || typeof json !== 'object') throw new Error('This is not a backup file.');
  if (json.app === APP && json.data) {
    const s = normalize(clone(json.data));
    return { state: s, summary: summarize(s), from: 'NWH Log ' + (json.version || 'v4') };
  }
  if (json.app === 'nwh-boiler-log' && json.data) {
    const s = normalize(fromV1(json.data));
    return { state: s, summary: summarize(s), from: 'the old NWH Boiler Log (v3)' };
  }
  throw new Error('This file is not an NWH Log backup.');
}

export function summarize(s) {
  const days = Object.keys(s.days).filter(d => Object.keys(s.days[d].items || {}).length).sort();
  return {
    days: days.length, first: days[0], last: days[days.length - 1],
    readings: days.reduce((n, d) => n + Object.values(s.days[d].items).filter(r => r.value != null).length, 0),
    chem: s.chem.length, chemAdj: s.chemAdj.length, boiler: s.boilerLog.length, blowoff: s.blowoff.length, fan: s.fan.length, runs: s.runs.length,
    legacy: Object.keys(s.legacy || {}).length > 0,
  };
}

const sortByStamp = l => l.sort((a, b) => ((a.date || '') + (a.time || '')).localeCompare((b.date || '') + (b.time || '')));

/** Convert the old app's localStorage-shaped backup (nwhWork, nwhAocs, nwhSettings...). */
export function fromV1(d) {
  const P = v => { if (typeof v === 'string') { try { return JSON.parse(v); } catch (e) { return v; } } return v; };
  const work = P(d.nwhWork) || {}, aocs = P(d.nwhAocs) || [], set = P(d.nwhSettings) || {};
  const s = freshState(), legacy = {};

  if (Array.isArray(set.checklist) && set.checklist.length) {
    s.settings.checklist = set.checklist.map(it => {
      const f = (it.fields || [])[0] || {};
      const out = { id: it.id, label: it.label || it.id };
      if (it.meter) {
        out.meter = true;
        if (f.unit === 'hrs' || /hour/i.test(it.label || '')) out.hours = true;
        const def = DEFAULT_CHECKLIST.find(x => x.id === it.id);
        out.dec = f.places != null ? Number(f.places) : def && def.dec != null ? def.dec : f.dec ? 2 : 0;
      }
      return out;
    });
  }
  if (Array.isArray(set.meterReadOrder)) s.settings.meterOrder = set.meterReadOrder.slice();
  if (Array.isArray(set.boilers) && set.boilers.length) s.settings.boilers = set.boilers.map(b => ({ id: b.id, name: b.name, fuel: b.fuel || '' }));
  if (set.bsUnits) Object.assign(s.settings.units, set.bsUnits);
  if (set.bsLim) ['pAmber', 'pMax', 'tAmber', 'tMax'].forEach(k => { if (set.bsLim[k] != null) s.settings.limits[k] = Number(set.bsLim[k]); });
  ['employer', 'operator'].forEach(k => { if (set[k]) s.settings[k] = set[k]; });
  if (set.weekStart != null) s.settings.weekStart = Number(set.weekStart);
  (set.eqProcs || []).forEach(p => { if (p && p.id) s.procs[p.id] = { steps: clone(p.steps || []), bv: p.bv || 1 }; });
  if (set.eqRun && Array.isArray(set.eqRun.steps)) s.activeRun = clone(set.eqRun);

  const keep = ['checklist', 'meterReadOrder', 'boilers', 'bsUnits', 'bsLim', 'employer', 'operator', 'weekStart', 'eqProcs', 'eqRun'];
  const restSettings = Object.fromEntries(Object.entries(set).filter(([k]) => !keep.includes(k)));
  if (Object.keys(restSettings).length) legacy.settings = restSettings;

  const meterIds = new Set(s.settings.checklist.filter(i => i.meter).map(i => i.id));
  const legacyDays = {};
  for (const [day, w] of Object.entries(work)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !w) continue;
    const items = {};
    for (const [id, r] of Object.entries(w.checklist || {})) {
      if (!r) continue;
      const it = {};
      if (r.done) it.done = true;
      if (validHM(r.time)) it.time = r.time;
      if (r.note && String(r.note).trim()) it.note = String(r.note).trim();
      const vals = r.values || {};
      if (meterIds.has(id)) {
        const v = vals.reading != null ? vals.reading : Object.values(vals).find(x => x !== '' && x != null && !isNaN(x));
        if (v != null && v !== '' && !isNaN(v)) it.value = Number(v);
        if (r.date && r.date !== day) it.readDate = r.date;
      } else if (Object.keys(vals).length || r.sec) {
        (legacyDays[day] = legacyDays[day] || {})['checklist.' + id] = { values: vals, sec: r.sec };
      }
      if (Object.keys(it).length) items[id] = it;
    }
    if (Object.keys(items).length) s.days[day] = { items };

    (w.blowoff || []).forEach(e => s.blowoff.push({ id: e.id || uid('bo'), date: e.date || day, time: e.time || '', valve: e.valve, clock: Number(e.clock) || 12, note: e.note || '' }));
    (w.bstat || []).forEach(e => {
      const date = e.date || day;
      if (e.valve || e.clock != null) s.blowoff.push({ id: uid('bo'), date, time: e.time || '', valve: e.valve || '', clock: Number(e.clock) || 12, note: '' });
      const r = { id: e.id || uid('bs'), b: e.b || 'b1', date, time: e.time || '' };
      ['press', 'temp', 'feed'].forEach(k => { if (e[k] != null && e[k] !== '') r[k] = Number(e[k]); });
      if (e.status) r.status = e.status;
      if (e.note) r.note = e.note;
      if (r.press != null || r.temp != null || r.feed != null || r.status) s.boilerLog.push(r);
    });
    (w.fan || []).forEach(e => s.fan.push({ id: e.id || uid('f'), kind: 'full', date: e.date || day, time: e.time || '', hz: Number(e.hz), note: e.note || '' }));
    (w.fanIgn || []).forEach(e => s.fan.push({ id: e.id || uid('f'), kind: 'ign', date: e.date || day, time: e.time || '', hz: Number(e.hz), note: e.note || '' }));

    const other = Object.fromEntries(Object.entries(w).filter(([k]) => !['checklist', 'blowoff', 'bstat', 'fan', 'fanIgn', 'isExample'].includes(k)));
    if (Object.keys(other).length) legacyDays[day] = Object.assign(legacyDays[day] || {}, other);
  }
  if (Object.keys(legacyDays).length) legacy.days = legacyDays;

  const otherAocs = [];
  (Array.isArray(aocs) ? aocs : []).forEach(a => {
    if (a.kind === 'proc') {
      s.runs.push({
        id: a.id, pid: a.sopId || '', name: String(a.title || 'Procedure').replace(/^Equipment:\s*/, ''),
        date: a.date, time: a.time, summary: a.actions || '',
        steps: (a.steps || []).map(st => ({ text: st.text, date: st.date || '', time: st.time || '' })),
      });
    } else if (!a.isExample) otherAocs.push(a);
  });
  if (otherAocs.length) legacy.aocs = otherAocs;
  const clock = P(d.nwhClock); if (clock && Object.keys(clock).length) legacy.clock = clock;

  sortByStamp(s.blowoff); sortByStamp(s.boilerLog); sortByStamp(s.fan); sortByStamp(s.runs);
  s.legacy = legacy;
  return s;
}
