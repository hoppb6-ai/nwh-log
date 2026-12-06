// Reference: boiler terms glossary (valves, gauges & controls, components, terms) and Michigan boiler rules.
import { route, act, pageHead } from './ui.js';
import { $, esc } from './util.js';

const GLOSSARY = [
  { g: 'Valves', items: [
    ['Safety valve', 'Spring-loaded valve on a steam boiler that pops fully open at its set pressure to relieve steam. Set at or below the boiler MAWP. Never plugged, capped or adjusted by the operator.'],
    ['Relief valve', 'Like a safety valve but opens in proportion to overpressure. Used on liquid service, such as hot water boilers and pump discharges.'],
    ['Safety relief valve', 'Valve that can act as a safety valve (pop action) or a relief valve, depending on the service.'],
    ['Main steam stop valve', 'Valve at the boiler steam outlet that isolates the boiler from the steam header. On boilers sharing a header, there are two stop valves with a free-blow drain between them.'],
    ['Non-return valve', 'Steam stop-check valve at the outlet that closes automatically if header pressure exceeds boiler pressure, so one boiler can\'t backfeed another.'],
    ['Feedwater stop valve', 'Isolation valve on the feedwater line, placed next to the boiler, ahead of the check valve.'],
    ['Feedwater check valve', 'Lets feedwater into the boiler but stops boiler water from flowing back out into the feed line.'],
    ['Bottom blowdown valve', 'Quick-opening or slow-opening valve at the lowest point of the boiler (mud drum) used to blow out sludge. Usually a pair in series: open the quick-opening first and close it last; work the slow one.'],
    ['Surface (continuous) blowdown valve', 'Metering valve that bleeds water from just below the normal water line to keep dissolved solids (conductivity) in range.'],
    ['Blow-off valve', 'Another name for the bottom blowdown valve.'],
    ['Gauge glass drain / try cocks', 'Gauge glass drain valve blows the glass down to prove the connections are clear. Try cocks are small valves at different heights used to check water level if the gauge glass fails.'],
    ['Water column blowdown valve', 'Drain on the water column used to blow it down so the low-water cutoff float chamber and glass connections stay clear.'],
    ['Vent valve (drum vent)', 'Valve at the top of the drum, left open when filling and during warm-up to let air out, closed once steam is coming out freely.'],
    ['Free-blow drain', 'Drain between two main steam stop valves. Opened to drain condensate and prove the first valve is holding before you open the second.'],
    ['Pressure reducing valve (PRV)', 'Drops steam or water pressure down to what the downstream system needs.'],
    ['Gate valve', 'Full-open or full-close isolation valve. Not for throttling.'],
    ['Globe valve', 'Valve made for throttling flow.'],
    ['Ball valve', 'Quarter-turn isolation valve.'],
    ['Butterfly valve', 'Quarter-turn disc valve, common on large water and air lines.'],
    ['Check valve', 'Lets flow go one way only. Swing, lift and spring types.'],
    ['Gas shutoff valve (SSOV)', 'Automatic safety shutoff valve on the gas train. Closes on any flame or safety trip. Gas boilers usually have two in series.'],
    ['Manual gas cock', 'Hand-operated quarter-turn gas valve used to isolate the gas train.'],
  ] },
  { g: 'Gauges & controls', items: [
    ['Steam pressure gauge', 'Shows drum pressure in psi. Dial range should be about 1.5 to 2 times the safety valve setting. Mounted on a siphon (pigtail).'],
    ['Siphon (pigtail)', 'Looped pipe under a steam pressure gauge that holds a water seal so live steam never reaches the gauge.'],
    ['Gauge glass (sight glass)', 'Glass tube or flat glass showing the actual water level in the drum.'],
    ['Water column', 'Chamber on the drum that the gauge glass, try cocks and often the low-water cutoff connect to, so water level is read in calm water.'],
    ['Low-water cutoff (LWCO)', 'Float or probe control that shuts off the burner or fuel feed if water drops below a safe level. Tested by blowing it down.'],
    ['Auxiliary low-water cutoff', 'Second, independent LWCO set slightly lower than the first, usually manual reset.'],
    ['Pressure control (pressuretrol)', 'Switch that cycles the burner on and off between set pressures.'],
    ['High-limit pressure control', 'Manual-reset switch that trips the burner if pressure goes above the operating range, below the safety valve setting.'],
    ['Modulating control', 'Control that raises or lowers firing rate to hold steam pressure.'],
    ['Thermometer / temperature gauge', 'Measures water, stack or flue gas temperature.'],
    ['Stack temperature', 'Flue gas temperature leaving the boiler. Climbing stack temperature at the same load usually means fouled tubes.'],
    ['Draft gauge (manometer)', 'Measures furnace or stack draft in inches of water column (in. w.c.).'],
    ['Flame scanner / flame safeguard', 'Proves there\'s a flame; the flame safeguard control shuts the fuel off if flame is lost.'],
    ['Combustion analyzer', 'Reads O2, CO and CO2 in flue gas to tune the air/fuel ratio.'],
    ['Conductivity meter', 'Measures dissolved solids in boiler water in µS/cm. Used to set blowdown.'],
    ['pH meter', 'Measures how acidic or alkaline water is. Condensate is usually held slightly alkaline to protect return lines.'],
    ['Feedwater meter', 'Totalizes water fed to the boiler.'],
    ['Hour meter', 'Counts run time of a boiler, fan or other equipment.'],
    ['Gas meter', 'Totalizes fuel gas used.'],
    ['VFD', 'Variable frequency drive. Sets fan or pump speed in Hz.'],
  ] },
  { g: 'Components', items: [
    ['Steam drum', 'Upper drum where steam separates from water.'],
    ['Mud drum', 'Lower drum on a water-tube boiler where sludge settles. Blown down from the bottom.'],
    ['Fire-tube boiler', 'Hot gases pass through tubes surrounded by water.'],
    ['Water-tube boiler', 'Water passes through tubes surrounded by hot gases.'],
    ['Furnace (firebox)', 'Space where the fuel burns.'],
    ['Grate', 'Floor of a solid-fuel furnace that holds the burning wood or dust and lets combustion air through.'],
    ['Refractory', 'Heat-resistant brick or castable lining in the furnace.'],
    ['Economizer', 'Heat exchanger that uses flue gas to preheat feedwater.'],
    ['Air preheater', 'Heat exchanger that uses flue gas to preheat combustion air.'],
    ['Superheater', 'Tubes that heat steam above saturation temperature.'],
    ['Deaerator (DA)', 'Heats feedwater with steam to drive off oxygen and other gases before it enters the boiler.'],
    ['Condensate return tank', 'Collects returning condensate before it goes back to the deaerator or feed tank.'],
    ['Feedwater pump', 'Pumps water into the boiler against drum pressure.'],
    ['Steam trap', 'Drains condensate from steam lines while holding steam in.'],
    ['Header', 'Main pipe that several boilers feed or several users draw from.'],
    ['Forced draft (FD) fan', 'Pushes combustion air into the furnace.'],
    ['Induced draft (ID) fan', 'Pulls flue gas out of the furnace and up the stack.'],
    ['Overfire / underfire air', 'Combustion air above the fuel bed (overfire) or up through the grate (underfire).'],
    ['Cyclone / multiclone', 'Spins flue gas so ash and char drop out before the stack.'],
    ['Scrubber', 'Washes particulate out of flue gas with water.'],
    ['Day bin', 'Small fuel bin feeding the boiler for the day, filled from the silo.'],
    ['Metering screw / infeed', 'Auger that feeds fuel from the day bin into the furnace at a controlled rate.'],
    ['Rotary airlock', 'Rotating valve that feeds fuel while keeping air and fire from backing up the feed line.'],
    ['Chemical feed pump', 'Meters treatment chemicals, such as oxygen scavenger, into the feedwater.'],
    ['Water softener', 'Removes hardness (calcium and magnesium) from makeup water.'],
  ] },
  { g: 'Terms', items: [
    ['Blowdown', 'Draining some boiler water to remove sludge (bottom) or dissolved solids (surface) and replace it with cleaner feedwater.'],
    ['Carryover / priming', 'Boiler water carried out with the steam, caused by high water, high solids or a sudden load swing.'],
    ['Foaming', 'Bubbles on the water surface from high solids, oil or alkalinity. Leads to carryover and a jumpy gauge glass.'],
    ['Scale', 'Mineral deposits on heating surfaces. Insulates the tubes and can lead to overheating.'],
    ['Oxygen scavenger', 'Chemical (often sodium sulfite) that removes dissolved oxygen from boiler water to prevent pitting. Sulfite residual shows there\'s enough.'],
    ['Sulfite residual', 'Leftover sulfite measured in ppm. Too low means oxygen can attack the metal.'],
    ['Amine (neutralizing amine)', 'Volatile chemical that travels with steam and raises condensate pH to protect return lines.'],
    ['Cycles of concentration', 'How many times dissolved solids are concentrated in boiler water versus feedwater. Controlled by blowdown.'],
    ['Makeup water', 'Fresh water added to replace steam and blowdown losses.'],
    ['Condensate', 'Steam that has turned back into water.'],
    ['MAWP', 'Maximum allowable working pressure, stamped on the boiler data plate.'],
    ['psig', 'Pressure read on a gauge, above atmospheric pressure.'],
    ['Saturated steam', 'Steam at the boiling temperature for its pressure.'],
    ['Superheated steam', 'Steam heated above saturation temperature.'],
    ['Purge', 'Running the fans to clear the furnace of combustible gas before lighting off.'],
    ['Light-off', 'Igniting the fuel.'],
    ['Banking', 'Holding a solid-fuel fire low without making full steam.'],
    ['Flashback', 'Fire traveling back up the fuel feed system.'],
    ['Low water condition', 'Water below the safe level. Shut off the fuel. Never add feedwater to an overheated boiler.'],
    ['Hydrostatic test', 'Pressure test with water to prove the boiler holds pressure.'],
    ['Data plate', 'Nameplate with the National Board number, MAWP and maker.'],
    ['National Board number', 'Registration number for the boiler with the National Board of Boiler and Pressure Vessel Inspectors.'],
    ['Certificate of inspection', 'State certificate showing the boiler passed inspection. Must be posted near the boiler.'],
  ] },
];

const LINKS = [
  ['LARA Boiler Unit', 'https://www.michigan.gov/lara/bureau-list/bcc/sections/boiler-unit'],
  ['MCL 339.5943 (inspection intervals)', 'https://www.legislature.mi.gov/documents/mcl/pdf/mcl-339-5943.pdf'],
  ['Michigan boiler rules, R 339.5202 (definitions)', 'https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-339-5202'],
  ['R 339.5203 (NBIC adopted)', 'https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-339-5203'],
  ['R 339.5206 (ASME CSD-1 adopted)', 'https://www.law.cornell.edu/regulations/michigan/Mich-Admin-Code-R-339-5206'],
  ['Boiler exams and licensing (LARA)', 'https://www.michigan.gov/lara/bureau-list/bcc/sections/licensing-section/exam-lic/boiler-examination-licensing-registration-application-information'],
  ['EGLE (air permits)', 'https://www.michigan.gov/egle'],
];

const card = (b, items) => `<div class="card gloss" data-g="${esc(b)}"><h2>${esc(b)}</h2>${items.map(([t, d]) =>
  `<div class="gterm" data-s="${esc((t + ' ' + d).toLowerCase())}"><b>${esc(t)}</b><p>${esc(d)}</p></div>`).join('')}</div>`;

route('glossary', {
  tab: 'more',
  render: () => `${pageHead('Boiler terms', 'Valves, gauges, components and definitions')}
    <input type="search" placeholder="Search, e.g. blowdown" data-input="gloss-find" autocomplete="off" aria-label="Search terms">
    <div class="seg wrap">${GLOSSARY.map(x => `<button data-act="gloss-jump" data-g="${esc(x.g)}">${esc(x.g)}</button>`).join('')}</div>
    ${GLOSSARY.map(x => card(x.g, x.items)).join('')}<p class="muted pad" id="glossNone" hidden>No match.</p>`,
});

act({
  'gloss-find': el => {
    const q = el.value.trim().toLowerCase(); let any = false;
    document.querySelectorAll('.gloss').forEach(c => { let n = 0;
      c.querySelectorAll('.gterm').forEach(t => { const on = !q || t.dataset.s.includes(q); t.hidden = !on; if (on) n++; });
      c.hidden = !n; if (n) any = true; });
    $('#glossNone').hidden = any;
  },
  'gloss-jump': el => { const c = document.querySelector(`.gloss[data-g="${CSS.escape(el.dataset.g)}"]`); if (c) c.scrollIntoView({ behavior: 'smooth' }); },
});

route('rules', {
  tab: 'more',
  render: () => `${pageHead('Michigan boiler rules', 'Who regulates what, and inspection intervals')}
    <div class="card"><h2>Who regulates</h2>
      <div class="gterm"><b>Boiler safety: LARA, Bureau of Construction Codes, Boiler Unit</b><p>Inspections, certificates of inspection, installer and repairer licenses, and the boiler operator and stationary engineer exams. Michigan adopts the ASME Boiler and Pressure Vessel Code, ASME CSD-1 (controls and safety devices) and the National Board Inspection Code (NBIC) by reference.</p></div>
      <div class="gterm"><b>Air emissions: EGLE Air Quality Division</b><p>Enforces the plant's air permit and the federal EPA boiler rules (Boiler MACT, 40 CFR Part 63 Subpart DDDDD for major sources or Subpart JJJJJJ for area sources). The air permit says which applies.</p></div>
      <div class="gterm"><b>Worker safety: MIOSHA</b><p>Michigan's OSHA program. Covers lockout/tagout, confined space entry and similar.</p></div></div>
    <div class="card"><h2>Inspection intervals (MCL 339.5943)</h2>
      <div class="gterm"><b>Power and process boilers</b><p>Certificate inspection every year, plus an external inspection under pressure within 6 months of it.</p></div>
      <div class="gterm"><b>Low-pressure steam heating boilers</b><p>Certificate inspection every 2 years.</p></div>
      <div class="gterm"><b>Hot water heating and supply boilers</b><p>Certificate inspection every 3 years.</p></div>
      <div class="gterm"><b>Grace period and extensions</b><p>Up to 2 months past due is allowed. The board can approve up to 36 months between inspections case by case.</p></div>
      <div class="gterm"><b>Hydrostatic test</b><p>Done by the owner or user when the inspector calls for one.</p></div></div>
    <div class="card list">${LINKS.map(([t, u]) => `<a class="row" href="${u}" target="_blank" rel="noopener"><span class="lbl">${esc(t)}</span><span class="chev">↗</span></a>`).join('')}</div>
    <p class="muted small pad">Summary only. The law and rules at the links are what count.</p>`,
});
