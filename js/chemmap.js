// Chem map: the water treatment loop drawn like the Plant map.
// Makeup water → softener → feedwater tank (O₂ scavenger pump injects here; Vola-mene goes into the steam line) → both boilers (sulfite and
// conductivity gauges with the target band, blowdown) → steam to the kilns (returns as condensate) and the
// walnut steamer (lost, never returns) → condensate pH back to the feedwater tank.
import { S } from './store.js';
import { esc, ymd, md, fmtNum } from './util.js';
import { series } from './meters.js';
import { steamerOn } from './species.js';
import { tests, latestFor, chemLevel, fmtV, target, advice, pumpNow, PUMPS, label } from './chem.js';

const has = x => x != null && x !== '' && !isNaN(x);
const LV = lv => lv ? 'pmt-' + lv : 'pmt-none';
const worst = l => l.includes('bad') ? 'bad' : l.includes('amb') ? 'amb' : l.includes('ok') ? 'ok' : '';
const testFor = (g, kind) => tests().find(t => t.g === g && t.kind === kind);

/** Latest value and status for one test. */
function reading(t) {
  if (!t) return null;
  const r = latestFor(t.id), v = r ? Number(r.v[t.id]) : null, l = r ? chemLevel(t, v) : null;
  return { t, r, v: r ? v : null, lv: l ? l.lv : '' };
}

/** One gauge row: label + value, then a bar with the target band and a marker. Returns [svg, height]. */
function gauge(g, x, y, w, short) {
  if (!g) return ['', 0];
  const { t, v, lv } = g, lo0 = has(t.min) ? Number(t.min) : null, hi0 = has(t.max) ? Number(t.max) : null;
  const span = lo0 != null && hi0 != null ? hi0 - lo0 : Math.abs(hi0 ?? lo0 ?? 1) * 0.5 || 1;
  const a = Math.max(0, lo0 != null ? lo0 - span : 0), b = hi0 != null ? hi0 + span : (lo0 ?? 1) * 2;
  const px = val => x + Math.max(0, Math.min(1, (val - a) / (b - a))) * w;
  const bandL = px(lo0 ?? a), bandR = px(hi0 ?? b), unit = t.kind === 'ph' ? '' : ` ${t.unit}`;
  const val = v != null ? `${fmtV(t, v)}${unit}` : '—';
  let s = `<text x="${x}" y="${y + 10}" class="pmt-sub">${esc(short)}</text><text x="${x + w}" y="${y + 10}" class="cg-val ${LV(lv)}" text-anchor="end">${esc(val)}</text>
    <rect x="${x}" y="${y + 15}" width="${w}" height="6" rx="3" class="cg-track"/><rect x="${bandL.toFixed(1)}" y="${y + 15}" width="${(bandR - bandL).toFixed(1)}" height="6" rx="3" class="cg-band"/>`;
  if (v != null) { const m = px(v), off = v < a || v > b;
    s += `<path d="M${m.toFixed(1)} ${y + 21} l-5 7 h10 z" class="cg-mark ${LV(lv)}"/>${off ? `<text x="${m.toFixed(1)}" y="${y + 40}" class="cg-off" text-anchor="${v > b ? 'end' : 'start'}">off scale</text>` : ''}`; }
  return [s, v != null && (v < a || v > b) ? 44 : 34];
}

/** A label card: name line, optional big text, then gauges or small lines. */
function card(x, y, w, name, lv, rows) {
  let h = 18, body = `<text x="${x + 8}" y="${y + 14}" class="pmt-name">${esc(name)}</text>`;
  rows.forEach(row => {
    if (row.big != null) { h += 17; body += `<text x="${x + 8}" y="${y + h - 2}" class="pmt-big ${row.cls || ''}">${esc(row.big)}</text>`; }
    else if (row.small != null) { h += 14; body += `<text x="${x + 8}" y="${y + h - 2}" class="pmt-sub${row.bold ? ' pmt-bold' : ''}">${esc(row.small)}</text>`; }
    else if (row.gauge) { const [s, gh] = gauge(row.gauge, x + 8, y + h, w - 16, row.label); body += s; h += gh; }
  });
  h += 6;
  return { svg: `<g class="${LV(lv)}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7" class="pmt-bg"/>${body}</g>`, h };
}
const tap = (act, data, hit, inner, label) => `<g class="pmg" data-act="${act}" ${Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')} role="button" aria-label="${esc(label)}">
  <rect x="${hit[0]}" y="${hit[1]}" width="${hit[2]}" height="${hit[3]}" fill="transparent"/>${inner}</g>`;

export function chemMapHtml() {
  const today = ymd(), steam = steamerOn(today).on;
  const B = ['b1', 'b2'].map(g => ({ g, so3: reading(testFor(g, 'sulfite')), cond: reading(testFor(g, 'cond')) }));
  const ph = reading(testFor('cond', 'ph'));
  const pumps = Object.entries(PUMPS).map(([w, P]) => ({ w, P, now: pumpNow(w) })), scav = pumps.find(p => p.w === 'scav'), vola = pumps.find(p => p.w === 'volamene');
  const water = series('water'), wa = water[water.length - 2], wb = water[water.length - 1];
  const bname = g => (S().settings.boilers.find(b => b.id === g) || {}).name || g;

  // Cards (computed first so the drawing can sit around them)
  const waterC = card(4, 96, 104, 'Makeup water', '', [{ big: wa && wb ? `${fmtNum(wb.value - wa.value)} gal` : '—' }, { small: wa && wb ? `${md(wa.day)}→${md(wb.day)}` : 'needs 2 reads' }]);
  // O₂ scavenger (BWT-239) feeds the feedwater tank; Vola-mene feeds the steam delivery line.
  const scavC = card(146, 160, 98, 'O₂ scavenger', '', [{ small: 'BWT-239 pump' }, { big: scav.now ? `${scav.now.stroke} / ${scav.now.speed}` : '—' }, { small: scav.now ? 'stroke / speed' : 'tap to log setting' }]);
  const volaC = card(226, 448, 128, 'Vola-mene pump', '', [{ big: vola.now ? `${vola.now.stroke} / ${vola.now.speed}` : '—' }, { small: vola.now ? 'stroke / speed' : 'tap to log setting' }]);
  const boilC = B.map((b, i) => card(i ? 184 : 4, 336, 172, bname(b.g), worst([b.so3 && b.so3.lv, b.cond && b.cond.lv].filter(Boolean)),
    [{ gauge: b.so3, label: 'Sulfite' }, { gauge: b.cond, label: 'Conductivity' }, { small: (b.so3 && b.so3.r) ? `tested ${md(b.so3.r.date)}` : 'no test yet' }]));
  const condLv = ph ? (steam && ph.lv === 'ok' ? 'amb' : ph.lv) : '';
  const condY = steam ? 610 : 566, condC = card(150, condY, 206, 'Condensate return', condLv, [{ gauge: ph, label: 'pH' }, ...(ph && ph.r ? [{ small: `tested ${md(ph.r.date)}` }] : []), ...(steam ? [{ small: 'Steamer on — watch chemistry', bold: true }] : [])]);

  const svg = `<svg class="pmap" viewBox="0 0 360 ${condY + condC.h + 8}" role="img" aria-label="Water treatment map">
    <!-- pipes -->
    <path d="M0 62 H16 M34 62 H70" class="pp-water"/><path d="M96 62 H164" class="pp-water"/>
    <path d="M195 146 V120" class="pp-chem"/><path d="M191 124 L195 116 L199 124" class="pp-chem"/><path d="M192 481 H182" class="pp-chem"/><path d="M188 476 L180 481 L188 486" class="pp-chem"/>
    <path d="M164 75 H140 V250 H78 V270 M140 250 H258 V270" class="pp-feed"/>
    <path d="M140 284 H178 M196 284 H178 V516" class="pp-steam"/><g transform="translate(0,-40)"><path d="M52 556 H266 M52 556 V574 M266 556 V578" class="pp-steam"/>
    <path d="M52 596 V628 H20 V${condY + 60} H150" class="pp-cond"/></g><path d="M357 ${condY + 20} V92 H330" class="pp-cond"/><path d="M338 86 L330 92 L338 98" class="pp-cond"/><g transform="translate(0,-40)">
    ${steam ? '<path d="M266 600 v14 M258 620 l16 12 M274 620 l-16 12" class="pp-lost"/>' : ''}</g>
    <!-- makeup water meter + softener -->
    <circle cx="25" cy="62" r="9" class="pe"/><path d="M25 62 l4 -3" class="pe-thin"/>
    ${waterC.svg}
    <rect x="70" y="30" width="26" height="62" rx="9" class="pe"/><path d="M74 46 h18 M74 56 h18 M74 66 h18" class="pe-thin"/>
    <text x="83" y="22" class="pmt-sub" text-anchor="middle">Softener</text>
    <!-- feedwater tank -->
    <rect x="164" y="36" width="166" height="78" rx="30" class="pe"/><text x="247" y="72" class="pmt-name" text-anchor="middle">Feedwater tank</text><text x="247" y="88" class="pmt-sub" text-anchor="middle">both boilers</text>
    <!-- chemical pumps -->
    ${tap('adj-new', { v: 'scav' }, [146, 140, 98, 104], `<rect x="181" y="146" width="28" height="14" rx="3" class="pe"/><circle cx="195" cy="153" r="4" class="pe-thin"/>` + scavC.svg, PUMPS.scav.name)}
    ${tap('adj-new', { v: 'volamene' }, [186, 444, 170, 64], `<rect x="192" y="474" width="28" height="14" rx="3" class="pe"/><circle cx="206" cy="481" r="4" class="pe-thin"/>` + volaC.svg, PUMPS.volamene.name)}
    <!-- boilers -->
    ${B.map((b, i) => { const x0 = i ? 196 : 16;
      return tap('chem-new', {}, [x0 - 12, 262, 164, 74 + boilC[i].h], `<rect x="${x0}" y="270" width="124" height="44" rx="16" class="pe"/><circle cx="${x0 + 20}" cy="292" r="8" class="pe"/>
        <text x="${x0 + 74}" y="297" class="pmt-sub" text-anchor="middle">Log test ›</text>` + boilC[i].svg, `${bname(b.g)} — log a test`)
      + tap('adj-new', { v: 'blowdown' }, [x0 + 86, 312, 70, 24], `<path d="M${x0 + 100} 314 v8 h8" class="pe"/><path d="M${x0 + 108} 316 l12 10 v-10 l-12 10 z" class="cg-valve"/><text x="${x0 + 96}" y="327" class="cg-tiny" text-anchor="end">blowdown</text>`, `${bname(b.g)} blowdown`); }).join('')}
    <g transform="translate(0,-40)">
    <text x="184" y="551" class="cg-tiny">steam</text>
    <path d="M30 600 V586 L52 574 L74 586 V600 Z" class="pe"/><path d="M78 600 V586 L100 574 L122 586 V600 Z" class="pe"/>
    <text x="76" y="616" class="pmt-sub" text-anchor="middle">Kilns</text>
    <rect x="236" y="578" width="60" height="22" rx="3" class="pe"/>
    <text x="230" y="594" class="pmt-sub" text-anchor="end">Walnut steamer</text>
    ${steam ? '<text x="282" y="630" class="cg-off">on — not returned</text>' : '<text x="266" y="614" class="cg-tiny" text-anchor="middle">off</text>'}
    </g>${tap('chem-new', {}, [146, condY - 4, 214, condC.h + 8], condC.svg, 'Condensate — log a test')}
  </svg>`;

  // What to adjust: anything out of range or near a limit, in plain words.
  const all = [...B.flatMap(b => [b.so3, b.cond]), ph].filter(g => g && g.r && g.lv && g.lv !== 'ok');
  const todo = all.length ? `<div class="card"><h2>What to adjust</h2>${all.map(g => `<div class="set-row line"><span>${esc(label(g.t))}</span><span class="${g.lv === 'bad' ? 'bad-t' : 'amb-t'}">${esc(advice(g.t, g.v))}</span></div>`).join('')}</div>` : '';
  return svg + `<p class="pm-key"><span class="pm-dot pm-ok"></span>In range <span class="pm-dot pm-amb"></span>Near limit <span class="pm-dot pm-bad"></span>Out of range · green bar = target · tap a boiler to log a test, a pump or blowdown to log an adjustment</p>${todo}`;
}
