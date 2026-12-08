// CI wish list: improvement ideas for the boiler house, written up so they can go to Continuous Improvement.
// Each idea: { id, title, problem, idea, next, from, status, added, note }
import { S, update } from './store.js';
import { route, act, render, pageHead } from './ui.js';
import { $, esc, uid, ymd, mdy, openSheet, closeSheet, toast } from './util.js';

export const CI_STATUS = ['Idea', 'Pitched to CI', 'Approved', 'Done', 'Shelved'];

/** Ideas from the 12/07/2026 talk, added once. */
export const CI_SEED = [
  { id: 'ci-lightoff', title: 'Boiler 1: automatic fan drop for light-off', from: 'Brandon', status: 'Idea', added: '2026-12-07',
    problem: 'After a high-pressure trip (about 100 psi) Boiler 1 tries to relight with the combustion fan still at run speed (53–58 Hz). The air blows out the ignition flame, the flame scanner sees no flame, and the Honeywell flame safeguard locks out on flame failure. It only relights when an operator turns the fan down by hand, so almost every trip becomes a call-in, often followed by a low steam call because Boiler 2 can\'t carry the load alone. Constant nuisance call-ins also make operators complacent about real ones.',
    idea: 'Have the fan drop to a light-off speed automatically during ignition and go back to run speed once flame is proven. Likely a relay from the Honeywell ignition / low-fire output to a preset-speed input on the fan VFD — no PLC needed. Burner safety wiring, so Dean Boiler does it.',
    next: 'Photograph the Honeywell flame safeguard and fan VFD nameplates. Send them to Dean Boiler with the story before the Christmas cleaning so they can bring parts.' },
  { id: 'ci-blowoff', title: 'Electrically actuated steam blow-off valve', from: 'Kyle', status: 'Idea', added: '2026-12-07',
    problem: 'With both boilers running, Boiler 1 can go over 100 psi on fuel type alone (for example a change to red oak or hickory). The only way to dump the excess steam is the manual blow-off valve, which someone has to be there to open by hand.',
    idea: 'Replace or add an electrically actuated blow-off valve that opens on high pressure and closes again when pressure comes back down.',
    next: 'Wish list. Work out valve size and pressure rating, and how many overpressure events happen (the app\'s blow-off log helps).' },
  { id: 'ci-silolevel', title: 'Fuel silo level sensor that works', from: 'Brandon', status: 'Idea', added: '2026-12-07',
    problem: 'The radar level sensor already installed on the 56 ft sawdust silo has never worked, so it\'s written off as a bad investment. Sawdust blown in from the sander hangs in the silo like a snow globe while production runs (6:00–2:30), and the only real level is a hand rope sounding from the top hatch. Without a live level there\'s no good way to know fuel on hand, plan a boiler cleaning while the sander keeps filling the silo, or avoid paying to haul sawdust away in 40 yd dumpsters.',
    idea: 'Option 1: fix the existing radar. Common causes are dust caked on the antenna (add an air purge), mounting too close to the fill stream, an older low-frequency unit, or setup not tuned for sawdust. Option 2: a weight-and-cable (yo-yo) sensor such as a BinMaster SmartBob, which touches the pile so dust doesn\'t fool it. Set to measure after 2:30 once the dust settles. Needs about a 56 ft cable and likely the explosion-proof (Class II dust) version. Rough guess $2,000–$3,500 standard, $4,000–$6,000 explosion-proof — not a quote.',
    next: 'Photograph the radar nameplate, how it\'s mounted relative to the fill pipe, and its controller or error code. Kyle to call BinMaster for a SmartBob quote (56 ft cable, explosion-proof).' },
];

const list = () => S().ci || [];

/** Add each built-in idea once (deleting them later won't bring them back). Called after load. */
export function seedCI() {
  const st = S().settings, done = st.ciSeeded || (st.ciSeed1 ? ['ci-lightoff', 'ci-blowoff'] : []);
  const add = CI_SEED.filter(c => !done.includes(c.id)); if (!add.length && st.ciSeeded) return;
  update(s => { s.ci = s.ci || []; s.settings.ciSeeded = [...done, ...add.map(c => c.id)]; delete s.settings.ciSeed1;
    add.forEach(c => { if (!s.ci.some(x => x.id === c.id)) s.ci.push({ ...c, note: '' }); }); });
}
let editing = null;

function card(c) {
  const st = c.status || 'Idea', done = st === 'Done' || st === 'Shelved';
  return `<button class="row" data-act="ci-open" data-id="${c.id}"><span class="lbl"><b>${esc(c.title || 'Untitled')}</b>
    <small>${c.from ? `From ${esc(c.from)} · ` : ''}${c.added ? `Added ${mdy(c.added)}` : ''}</small>
    ${c.next && !done ? `<small>Next: ${esc(c.next)}</small>` : ''}</span><span class="badge${done ? ' off' : ''}">${esc(st)}</span><span class="chev">›</span></button>`;
}

route('ci', {
  tab: 'more',
  render: () => {
    const L = list(), open = L.filter(c => !['Done', 'Shelved'].includes(c.status)), closed = L.filter(c => ['Done', 'Shelved'].includes(c.status));
    return `${pageHead('CI wish list', 'Improvements to pitch to Continuous Improvement')}
      <div class="btn-row"><button data-act="ci-new">Add an idea</button><button class="secondary" data-act="ci-share"${L.length ? '' : ' disabled'}>Share list</button></div>
      <div class="sec-head"><h2>Open</h2><span class="count">${open.length}</span></div>
      <div class="card list">${open.length ? open.map(card).join('') : '<p class="muted">Nothing open.</p>'}</div>
      ${closed.length ? `<div class="sec-head"><h2>Done & shelved</h2><span class="count">${closed.length}</span></div><div class="card list">${closed.map(card).join('')}</div>` : ''}
      <p class="muted small">Write down the problem in plain words and what it costs (call-ins, downtime, hauled sawdust). That's what CI needs to act on it.</p>`;
  },
});

function sheet(c) {
  editing = c ? c.id : null; c = c || { status: 'Idea', from: S().settings.operator || '' };
  openSheet(editing ? 'Edit idea' : 'New idea', `
    <label for="ciTitle">Title</label><input id="ciTitle" value="${esc(c.title || '')}" placeholder="Short name">
    <label for="ciProblem">Problem</label><textarea id="ciProblem" rows="4" placeholder="What goes wrong, how often, what it costs">${esc(c.problem || '')}</textarea>
    <label for="ciIdea">Idea</label><textarea id="ciIdea" rows="3" placeholder="What would fix it">${esc(c.idea || '')}</textarea>
    <label for="ciNext">Next step</label><textarea id="ciNext" rows="2">${esc(c.next || '')}</textarea>
    <label for="ciFrom">Whose idea</label><input id="ciFrom" value="${esc(c.from || '')}">
    <label for="ciStatus">Status</label><select id="ciStatus">${CI_STATUS.map(s => `<option${s === c.status ? ' selected' : ''}>${s}</option>`).join('')}</select>
    <label for="ciNote">Notes</label><textarea id="ciNote" rows="2" placeholder="Who you talked to, quotes, dates">${esc(c.note || '')}</textarea>
    <div class="btn-row"><button data-act="ci-save" data-primary>Save</button>${editing ? '<button class="secondary" data-act="ci-del">Delete</button>' : ''}</div>`);
}

function asText() {
  return list().map((c, i) => [`${i + 1}. ${c.title} [${c.status || 'Idea'}]${c.from ? ` — from ${c.from}` : ''}`,
    c.problem && `   Problem: ${c.problem}`, c.idea && `   Idea: ${c.idea}`, c.next && `   Next: ${c.next}`, c.note && `   Notes: ${c.note}`].filter(Boolean).join('\n')).join('\n\n');
}

act({
  'ci-new': () => sheet(null),
  'ci-open': el => sheet(list().find(c => c.id === el.dataset.id)),
  'ci-save': () => {
    const title = $('#ciTitle').value.trim(); if (!title) { toast('Give it a title'); return; }
    const v = { title, problem: $('#ciProblem').value.trim(), idea: $('#ciIdea').value.trim(), next: $('#ciNext').value.trim(),
      from: $('#ciFrom').value.trim(), status: $('#ciStatus').value, note: $('#ciNote').value.trim() };
    update(s => { s.ci = s.ci || [];
      const c = editing && s.ci.find(x => x.id === editing);
      if (c) Object.assign(c, v); else s.ci.push({ id: uid('ci'), added: ymd(), ...v }); });
    closeSheet(); render(); toast('Saved');
  },
  'ci-del': () => {
    if (!confirm('Delete this idea?')) return;
    update(s => { s.ci = (s.ci || []).filter(c => c.id !== editing); });
    closeSheet(); render(); toast('Deleted');
  },
  'ci-share': async () => {
    const text = `NWH boiler house — CI wish list (${mdy(ymd())})\n\n${asText()}`;
    try { if (navigator.share) { await navigator.share({ title: 'CI wish list', text }); return; } } catch (e) { if (e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); } catch (e) { toast('Couldn\'t share or copy'); }
  },
});
