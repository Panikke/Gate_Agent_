// Morning Wave core rules. Pure functions, no DOM. Shared by the game and the tests.
const CLS = { S: 0, M: 1, L: 2 };
const t = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const hhmm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
// Timings follow real practice (see docs/wiki/09-Real-operations.md): a stand is held for the turnaround, which is
// longer for bigger aircraft; check-in opens 2 hours before and closes 45 minutes before (60 for wide-bodies);
// the gate closes 20 minutes before departure. Delay is capped at 60 minutes by crew duty hours.
const RULES = { stand: { S: 35, M: 45, L: 75 }, gateBefore: 35, gateClose: 20, after: 10, openBefore: 120,
  close: { S: 45, M: 45, L: 60 }, slotWindow: 15, maxDelay: 60, maxDesks: 6,
  ptsNormal: 100, ptsHigh: 150, grace: 15, delayNormal: 1, delayHigh: 2, failBase: 100, deskBonus: 10,
  coach: 15, remoteCost: 20, fogGap: 3, closeGrace: 15, overrunCost: 3 };
const standBefore = f => RULES.stand[f.cls], closeBefore = f => RULES.close[f.cls];
// A cancellation costs a base amount plus a point per passenger stranded, as compensation and rebooking would.
const failCost = f => RULES.failBase + f.pax;
// The most delay a flight can take: 60 minutes of crew duty by default, less if its crew are short of hours
// or ATC has given it a departure slot.
const maxDelayOf = f => Math.min(RULES.maxDelay, f.crew === undefined ? Infinity : f.crew, f.slotMax === undefined ? Infinity : f.slotMax);
// Decision time at each disruption, and how many flights a planner can realistically change in it.
// Harder shifts are bigger, not more rushed, so it never drops below 40 seconds.
const decideSecs = n => n <= 3 ? 60 : n <= 6 ? 50 : 40;
const budget = n => Math.max(3, Math.floor(decideSecs(n) / 8));

const TRAINING = {
  id: 'training', name: 'Training day', level: 0, teams: 0, desks: 14, rate: 2,
  stands: [['S1','S','07:00'],['S2','M','07:00'],['S3','M','07:00'],['S4','L','07:00'],['S5','L','07:30'],['S6','L','08:00']]
    .map(([id, cls, f]) => ({ id, cls, from: t(f), to: t('11:30') })),
  gates: [['A1','S','07:00'],['A2','M','07:00'],['A3','M','07:00'],['B1','L','07:00'],['B2','L','07:30']]
    .map(([id, cls, f]) => ({ id, cls, from: t(f), to: t('11:30') })),
  flights: [
    ['AL220','Madrid','07:35',152,'M',15,1],['BR237','Paris CDG','07:49',109,'S',20,0],['CJ254','Rome FCO','07:56',130,'M',18,0],
    ['DX271','Paris CDG','08:07',163,'M',15,0],['EZ288','Rome FCO','08:17',85,'S',18,0],['AL305','Paris CDG','08:26',170,'M',12,0],
    ['BR322','Berlin','08:38',114,'S',15,0],['CJ339','Paris CDG','08:49',186,'M',15,1],['DX356','Rome FCO','08:56',178,'M',12,0],
    ['EZ373','Lisbon','09:09',285,'L',15,0],['AL390','Copenhagen','09:19',167,'M',20,0],['BR407','Paris CDG','09:26',126,'M',20,0],
    ['CJ424','Rome FCO','09:38',162,'M',18,0],['DX441','Dublin','09:45',187,'M',20,0],['EZ458','Berlin','09:55',264,'L',15,1],
    ['AL475','Amsterdam','10:08',173,'M',12,0],['BR492','Dublin','10:17',169,'M',20,0],['CJ509','Rome FCO','10:25',174,'M',20,0]
  ].map(([id, dest, dep, pax, cls, svc, hi]) => ({ id, dest, dep: t(dep), pax, cls, svc, high: !!hi, open: t(dep) - RULES.openBefore }))
};

function rng(seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) { h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; }
  let a = h >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let x = Math.imul(a ^ a >>> 15, 1 | a);
    x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
}

// Shift ladder: each level adds a complication and keeps the earlier ones. A roll gives a different wave at the same level.
const TWISTS = ['', 'Regional field', 'fewer check-in desks', 'turnaround crews', 'City airport, planned closures', 'late inbound aircraft',
  'ATC departure slots', 'Two-pier airport, crews short of hours', 'bag offloads', 'a very busy morning', 'Hub airport, remote stands', 'a shift condition', 'a shift condition',
  'Major hub, a shared stand', 'two shift conditions'];
const LAST_TWIST = 9;
const twist = n => TWISTS[n] || 'two shift conditions';
// The airports. Each one is bigger and busier than the last, and the later ones add a layout rule.
// Stands: [id, class, pier]; a shared stand's two halves name it as their parent.
const AIRPORTS = [
  { name: 'Regional field', from: 1, about: '5 stands, 4 gates, one small terminal.', desks: 8, crews: 2, count: 12, gap: [9, 15],
    stands: [['S1','S'],['S2','M'],['S3','M'],['S4','M'],['S5','L']], gates: [['A1','S'],['A2','M'],['A3','M'],['A4','L']] },
  { name: 'City airport', from: 4, about: '6 stands, 5 gates, one busy terminal.', desks: 10, crews: 3, count: 15, gap: [8, 14],
    stands: [['S1','S'],['S2','M'],['S3','M'],['S4','L'],['S5','L'],['S6','L']], gates: [['A1','S'],['A2','M'],['A3','M'],['B1','L'],['B2','L']] },
  { name: 'Two-pier airport', from: 7, about: '8 stands, 7 gates, two piers.', desks: 13, crews: 3, count: 18, gap: [6, 12], piers: true,
    stands: [['S1','S','A'],['S2','M','A'],['S3','M','A'],['S4','L','A'],['S5','M','B'],['S6','M','B'],['S7','L','B'],['S8','L','B']],
    gates: [['A1','S','A'],['A2','M','A'],['A3','M','A'],['A4','L','A'],['B1','M','B'],['B2','L','B'],['B3','L','B']] },
  { name: 'Hub airport', from: 10, about: '10 stands and 2 remote stands, 9 gates, two piers.', desks: 17, crews: 4, count: 23, gap: [4, 9], piers: true, remote: 2,
    stands: [['S1','S','A'],['S2','M','A'],['S3','M','A'],['S4','M','A'],['S5','L','A'],['S6','M','B'],['S7','M','B'],['S8','M','B'],['S9','L','B'],['S10','L','B']],
    gates: [['A1','S','A'],['A2','M','A'],['A3','M','A'],['A4','L','A'],['B1','M','B'],['B2','M','B'],['B3','M','B'],['B4','L','B'],['B5','L','B']] },
  { name: 'Major hub', from: 13, about: '12 stand positions and 2 remote stands, 11 gates, three piers.', desks: 20, crews: 5, count: 27, gap: [3, 8], piers: true, remote: 2,
    stands: [['S1','S','A'],['S2','M','A'],['S3','M','A'],['S4','L','A'],['S5','M','B'],['S6','M','B'],['S7','M','B'],['S8','L','B'],['S9','L','C'],['S9L','M','C','S9'],['S9R','M','C','S9'],['S10','L','C'],['S11','M','C']],
    gates: [['A1','S','A'],['A2','M','A'],['A3','M','A'],['A4','L','A'],['B1','M','B'],['B2','M','B'],['B3','M','B'],['B4','L','B'],['C1','M','C'],['C2','M','C'],['C3','L','C']] }
];
const airportOf = n => [...AIRPORTS].reverse().find(a => n >= a.from) || AIRPORTS[0];
// Two positions that cannot both be in use: the same one, or a shared stand and either of its halves.
const parentOf = (sc, id) => { const x = sc.stands.find(s => s.id === id); return x && x.parent; };
const shares = (sc, a, b) => a === b || (!!sc.shared && (parentOf(sc, a) === b || parentOf(sc, b) === a));
// At an airport with piers, a flight on a pier stand boards through a gate on the same pier. Coaches reach any gate.
const pierOk = (sc, stand, gate) => !sc.piers || !stand || !gate || !stand.pier || stand.pier === gate.pier;
// Remote stands: always free, but passengers go out by coach, so the gate is needed earlier and the flight costs points.
const isRemote = (sc, id) => !!(id && sc.stands.some(x => x.id === id && x.remote));
const gateLead = (sc, standId) => RULES.gateBefore + (isRemote(sc, standId) ? RULES.coach : 0);
// Desks staffed at minute m: fewer while staff sickness lasts.
const deskCap = (sc, m) => sc.desks - (sc.deskCut && m < sc.deskCut[0] ? sc.deskCut[1] : 0);
// Shift conditions, drawn from shift 10 on so that each hard shift asks for a different kind of decision.
const CONDITIONS = {
  fog: { name: 'Fog', text: `Low visibility: the runway takes one departure every ${RULES.fogGap} minutes. A flight leaving within ${RULES.fogGap} minutes of another must be held.` },
  sick: { name: 'Staff sickness', text: 'Two check-in agents called in sick: 2 fewer desks until 08:30.' },
  peak: { name: 'Summer peak', text: 'Every flight is full: 20% more passengers to check in.' },
  pier: { name: 'Pier works', text: '' },
  vip: { name: 'VIP movement', text: 'A VIP aircraft will need a stand at short notice during the shift, for an hour.' }
};
// Dealing a wave includes a solvability check, so dealt waves are kept and handed out as copies.
const dealt = new Map();
function shift(n, roll) {
  const key = n + '-' + (roll || 0);
  if (!dealt.has(key)) dealt.set(key, deal(n, roll));
  return JSON.parse(JSON.stringify(dealt.get(key)));
}
function deal(n, roll) {
  const r = rng('shift-' + n + '-' + (roll || 0)), ri = (a, b) => a + Math.floor(r() * (b - a + 1)), pick = a => a[Math.floor(r() * a.length)];
  const ap = airportOf(n), hall = (list) => list.map(([id, cls, pier, parent]) => Object.assign({ id, cls, from: t('07:00'), to: t('11:30') }, pier ? { pier } : {}, parent ? { parent } : {}));
  const sc = { rate: TRAINING.rate, stands: hall(ap.stands), gates: hall(ap.gates), airport: ap.name, piers: !!ap.piers, shared: ap.stands.some(s => s[3]) };
  sc.id = 'shift-' + n + '-' + (roll || 0); sc.name = 'Shift ' + n; sc.level = n; sc.notes = [`${ap.name}: ${ap.about}`];
  sc.desks = n === 1 ? ap.desks + 2 : ap.desks;
  sc.teams = n >= 3 ? ap.crews : 0;
  // The apron is open from 06:00 on generated shifts, so early wide-bodies can be turned; gates open at 07:00.
  sc.stands.forEach(x => x.from = t('06:00'));
  if (sc.piers) sc.notes.push('Each stand boards through a gate on its own pier' + (ap.remote ? '; remote stands can use any gate.' : '.'));
  if (sc.shared) sc.notes.push('S9 is a shared stand: it takes one large aircraft, or two smaller ones side by side on S9L and S9R, never both.');
  const facs = [...sc.stands.slice(1), ...sc.gates.slice(1)].filter(f => !f.parent && !sc.stands.some(s => s.parent === f.id));
  const late = pick(facs);
  late.from = t('07:00') + ri(4, 9) * 10; sc.notes.push(late.id + ' out of use until ' + hhmm(late.from) + '.');
  sc.notes.push(sc.desks + ' check-in desks staffed.');
  if (sc.teams) sc.notes.push(`${sc.teams} turnaround crews on duty: no more than ${sc.teams} flights can be in their last 12 to 20 minutes at once.`);
  for (let i = 0, used = [late.id]; i < (n >= 10 ? 2 : n >= 4 ? 1 : 0); i++) {
    let f; do f = pick(facs); while (used.includes(f.id)); used.push(f.id);
    const a = t('08:10') + ri(0, 9) * 10; f.shuts = [[a, a + ri(4, 6) * 10, -1e9]];
    sc.notes.push(f.id + ' closed ' + hhmm(f.shuts[0][0]) + ' to ' + hhmm(f.shuts[0][1]) + '.');
  }
  const air = ['AL','BR','CJ','DX','EZ','FN','GK'], dest = ['Madrid','Paris CDG','Rome FCO','Berlin','Lisbon','Dublin','Amsterdam','Copenhagen','Vienna','Athens','Oslo','Zurich'];
  const busy = (n - ap.from) % 3, count = ap.count + busy + ri(0, 1), [g0, g1] = ap.gap; let dep = t('07:52') + ri(0, 8), num = ri(200, 260); sc.flights = [];
  for (let i = 0; i < count; i++) {
    const v = r(), cls = v < 0.2 ? 'S' : v < 0.78 ? 'M' : 'L';
    const pax = cls === 'S' ? ri(80, 120) : cls === 'M' ? ri(125, 190) : ri(240, 300);
    sc.flights.push({ id: pick(air) + num, dest: pick(dest), dep, pax, cls, svc: pick([12, 15, 18, 20]), high: r() < 0.2, open: dep - RULES.openBefore });
    dep += ri(g0, g1 - (busy === 2 ? 1 : 0)); num += ri(11, 19);
  }
  if (n >= 5) for (let i = 0, done = []; i < (n >= 10 ? 3 : 2); i++) {
    let f; do f = sc.flights[ri(1, count - 1)]; while (done.includes(f.id)); done.push(f.id);
    f.dep += ri(10, 25); f.late = true; sc.notes.push(f.id + ' aircraft arrived late, now departs ' + hhmm(f.dep) + '.');
  }
  sc.flights.sort((p, q) => p.dep - q.dep);
  if (ap.remote) {
    sc.stands.push({ id: 'R1', cls: 'L', from: t('06:00'), to: t('12:30'), remote: true }, { id: 'R2', cls: 'L', from: t('06:00'), to: t('12:30'), remote: true });
    sc.notes.push(`Remote stands R1 and R2 are always free and take any aircraft, but passengers go out by coach: the gate is needed ${RULES.coach} minutes earlier and each flight there costs ${RULES.remoteCost} points.`);
  }
  sc.conditions = [];
  if (n >= 11 && n !== 13) {
    const cr = rng('conditions-' + sc.id), deck = Object.keys(CONDITIONS);
    for (let k = 0, want = n < 14 ? 1 : 2; k < want; k++) sc.conditions.push(deck.splice(Math.floor(cr() * deck.length), 1)[0]);
    for (const c of sc.conditions) {
      let text = CONDITIONS[c].text;
      if (c === 'fog') { sc.runway = RULES.fogGap; text = `Low visibility: the runway takes one departure every ${sc.runway} minutes. A flight leaving within ${sc.runway} minutes of another must be held.`; }
      if (c === 'sick') sc.deskCut = [t('08:30'), 2];
      if (c === 'peak') sc.flights.forEach(f => f.pax = Math.round(f.pax * 1.2));
      if (c === 'pier') { const g = sc.gates[1 + Math.floor(cr() * (sc.gates.length - 1))];
        g.shuts = (g.shuts || []).concat([[t('06:00'), t('12:30'), -1e9]]);
        text = `Gate ${g.id} is shut all morning for pier works, so every flight must board through the other gates.`; }
      if (c !== 'vip') sc.notes.unshift(CONDITIONS[c].name + ': ' + text); // A VIP movement is a disruption: it gets no warning.
    }
  }
  sc.events = [];
  return solvable(sc);
}
// Disruptions are drawn fresh for every attempt: `seed` picks what goes wrong and when.
function drawEvents(sc, seed) {
  const n = sc.level, ev = makeEvents(sc, n < 1 ? 2 : n === 1 ? 1 : n <= 3 ? 2 : n <= 9 ? 3 : n <= 12 ? 4 : 5, rng('draw-' + sc.id + '-' + seed));
  if ((sc.conditions || []).includes('vip')) {
    const vr = rng('vip-' + sc.id + '-' + seed), stands = sc.stands.filter(closable(sc));
    for (let tries = 0; tries < 100; tries++) {
      const at = t('07:40') + Math.floor(vr() * 150); if (ev.some(e => Math.abs(e.at - at) < 10)) continue;
      const fac = stands[Math.floor(vr() * stands.length)], from = at + 8;
      ev.push({ at, kind: 'closure', vip: true, fac: fac.id, from, to: from + 60 }); break;
    }
    ev.sort((a, b) => a.at - b.at);
  }
  return ev;
}
// A disruption never closes a remote stand (they are always free) or a shared one.
const closable = sc => x => !x.remote && !x.parent && !sc.stands.some(s => s.parent === x.id);

// Every wave must be winnable. A flight that no plan can place is taken off the wave here; tools/waves.js then keeps
// only the waves and disruptions on which the reference player, learning of each disruption when the player does,
// gets every flight away.
function solvable(sc) {
  for (let round = 0; round < 4; round++) {
    const drop = new Set();
    for (const s of [sc]) {
      let e = evaluate(s, housePlan(s));
      if (e.departed < e.total) e = evaluate(s, solve(s, 1500).plan);
      for (const f of s.flights) if (!e.flights[f.id].ok) drop.add(f.id);
    }
    if (!drop.size) break;
    sc.flights = sc.flights.filter(f => !drop.has(f.id));
    sc.notes = sc.notes.filter(t => ![...drop].some(id => t.includes(id)));
  }
  return sc;
}

// Live disruptions, announced during the run. Every event is chosen so that it only touches what a planner
// can still change at the moment it is announced: a late aircraft, an ATC slot or a crew short of hours is announced
// before the flight's stand time, a surge before check-in opens, and a closure spares any flight already on that
// stand or gate when it is announced. A bag offload hits a flight already on stand, but only pushes it later.
// Shifts 6 to 8 each bring in one new kind of disruption, and the first event of that shift is always the new kind.
const NEW_KIND = { 6: 'slot', 7: 'crew', 8: 'offload' };
function makeEvents(sc, n, r) {
  const ri = (a, b) => a + Math.floor(r() * (b - a + 1)), pick = a => a[Math.floor(r() * a.length)], ev = [], used = new Set(), lv = sc.level || 0;
  const kinds = ['late', 'late', 'closure', 'closure', 'surge'].concat(lv >= 6 ? ['slot'] : [], lv >= 7 ? ['crew'] : [], lv >= 8 ? ['offload'] : []);
  const far = at => at >= t('07:10') && at <= t('10:40') && ev.every(e => Math.abs(e.at - at) >= 10);
  for (let tries = 0; ev.length < n && tries < 400; tries++) {
    const kind = !ev.length && NEW_KIND[lv] && tries < 300 ? NEW_KIND[lv] : pick(kinds);
    if (kind === 'late' || kind === 'slot' || kind === 'crew') {
      const f = pick(sc.flights); if (used.has(f.id)) continue;
      const at = f.dep - standBefore(f) - ri(12, 30); if (!far(at)) continue;
      used.add(f.id);
      if (kind === 'crew') ev.push({ at, kind, flight: f.id, limit: ri(5, 20) });
      else ev.push({ at, kind, flight: f.id, mins: kind === 'slot' ? ri(10, 30) : ri(15, 35) });
    } else if (kind === 'offload') {
      const f = pick(sc.flights); if (used.has(f.id)) continue;
      const at = f.dep - ri(RULES.gateClose, Math.min(30, standBefore(f) - 5)); if (!far(at)) continue;
      used.add(f.id); ev.push({ at, kind, flight: f.id, mins: ri(10, 20) });
    } else if (kind === 'surge') {
      const f = pick(sc.flights); if (used.has(f.id)) continue;
      const at = f.open - ri(8, 20); if (!far(at)) continue;
      used.add(f.id); ev.push({ at, kind, flight: f.id, extra: Math.round(f.pax * ri(25, 45) / 100) });
    } else {
      const fac = pick([...sc.stands.filter(closable(sc)), ...sc.gates]), at = t('07:20') + ri(0, 180); if (!far(at) || used.has(fac.id)) continue;
      const from = at + ri(15, 30); used.add(fac.id);
      ev.push({ at, kind, fac: fac.id, from, to: from + ri(30, 60) });
    }
  }
  return ev.sort((a, b) => a.at - b.at);
}
TRAINING.events = drawEvents(TRAINING, 1);

function describe(e, sc) {
  const f = e.flight && sc.flights.find(x => x.id === e.flight);
  if (e.kind === 'late') return `${e.flight}'s inbound aircraft is running ${e.mins} min late. It now departs ${hhmm(f.dep + e.mins)} at the earliest.`;
  if (e.kind === 'slot') return `ATC has given ${e.flight} a departure slot. It must now leave between ${hhmm(f.dep + e.mins)} and ${hhmm(f.dep + e.mins + RULES.slotWindow)}, so any hold of more than ${RULES.slotWindow} min misses the slot.`;
  if (e.kind === 'crew') return `${e.flight}'s crew are short of duty hours after a late inbound sector. It can be held ${e.limit} min at most before they are out of hours.`;
  if (e.kind === 'offload') return `A passenger on ${e.flight} did not board, so their bag must be found and offloaded. It now departs ${hhmm(f.dep + e.mins)} at the earliest.`;
  if (e.kind === 'surge') return `${e.flight} has ${e.extra} extra passengers from a cancelled flight elsewhere: ${f.pax + e.extra} to check in.`;
  if (e.vip) return `VIP movement: stand ${e.fac} is needed for a VIP aircraft from ${hhmm(e.from)} to ${hhmm(e.to)}, at ${e.from - e.at} minutes' notice. Flights whose aircraft are already on stand are not affected.`;
  return `${sc.stands.some(x => x.id === e.fac) ? 'Stand' : 'Gate'} ${e.fac} is unserviceable from ${hhmm(e.from)} to ${hhmm(e.to)}. Flights whose aircraft are already on stand are not affected.`;
}

// The scenario as known at minute `upto` (-Infinity = before the shift, Infinity = everything).
function scenarioAt(sc, upto) {
  const s = JSON.parse(JSON.stringify(sc));
  for (const e of sc.events || []) if (e.at <= upto) {
    if (e.kind === 'late') { const f = s.flights.find(x => x.id === e.flight); f.dep += e.mins; f.late = true; }
    else if (e.kind === 'slot') { const f = s.flights.find(x => x.id === e.flight); f.dep += e.mins; f.slotMax = RULES.slotWindow; }
    else if (e.kind === 'crew') s.flights.find(x => x.id === e.flight).crew = e.limit;
    else if (e.kind === 'offload') { const f = s.flights.find(x => x.id === e.flight); f.dep += e.mins; f.offload = true; }
    else if (e.kind === 'surge') s.flights.find(x => x.id === e.flight).pax += e.extra;
    else { const fac = [...s.stands, ...s.gates].find(x => x.id === e.fac); (fac.shuts = fac.shuts || []).push([e.from, e.to, e.at, e.spare || []]); }
  }
  return s;
}
// A closure spares the flights whose aircraft were on stand, using that stand or gate, when it was announced (c[3],
// filled in by sparedBy at that moment from the plan as it then stood, holds included). Planned closures spare nobody.
const blockedBy = (fac, w, f) => (fac.shuts || []).find(c => w[0] < c[1] && c[0] < w[1] && !(c[3] && c[3].includes(f.id)));
function sparedBy(sc, e, plan) {
  const s = scenarioAt(sc, e.at - 1e-6);
  return s.flights.filter(f => { const p = plan[f.id] || {}; return (p.stand === e.fac || p.gate === e.fac) && p.stand && e.at >= f.dep + (p.delay || 0) - standBefore(f); }).map(f => f.id);
}

// Industry practice counts a departure within 15 minutes as on time, so the first 15 minutes of delay are free.
const delayCost = (f, delay) => Math.max(0, delay - RULES.grace) * (f.high ? RULES.delayHigh : RULES.delayNormal);
const minDesks = (sc, f, delay) => Math.max(1, Math.ceil(f.pax / (sc.rate * (f.dep + delay - closeBefore(f) - f.open))));

function evaluate(sc, plan) {
  const res = {}, load = new Uint16Array(24 * 60), teamLoad = new Uint16Array(24 * 60);
  const win = {};
  for (const f of sc.flights) {
    const p = plan[f.id] || {}, delay = p.delay || 0, dep = f.dep + delay, desks = p.desks || 0;
    const ciEnd = desks ? f.open + Math.ceil(f.pax / (sc.rate * desks)) : Infinity, close = dep - closeBefore(f);
    win[f.id] = { stand: [dep - standBefore(f), dep + RULES.after], gate: [dep - gateLead(sc, p.stand), dep + RULES.after] };
    res[f.id] = { dep, delay, close, ciEnd, desks, stand: p.stand || null, gate: p.gate || null, issues: [] };
    // A flight with no stand or gate is not operating, so it takes no desks or ground team.
    const operating = !!(p.stand && p.gate);
    if (desks && operating) for (let m = f.open; m < Math.min(ciEnd, close); m++) load[m] += desks;
    if (sc.teams && operating) for (let m = dep - f.svc; m < dep; m++) teamLoad[m]++;
  }
  const overMin = m => load[m] > deskCap(sc, m);
  // Fog: one departure every few minutes. Of two flights too close together, the later one must be held.
  const runway = {};
  if (sc.runway) { const ops = sc.flights.filter(f => res[f.id].stand && res[f.id].gate).sort((a, b) => res[a.id].dep - res[b.id].dep || (a.id < b.id ? -1 : 1));
    for (let i = 1; i < ops.length; i++) { const a = ops[i - 1], b = ops[i]; if (res[b.id].dep - res[a.id].dep < sc.runway) runway[b.id] = a.id; } }
  for (const f of sc.flights) {
    const r = res[f.id];
    if (runway[f.id]) r.issues.push(`Runway: only one departure every ${sc.runway} min in fog, and ${runway[f.id]} leaves at ${hhmm(res[runway[f.id]].dep)}`);
    for (const [kind, list] of [['stand', sc.stands], ['gate', sc.gates]]) {
      const Kind = kind[0].toUpperCase() + kind.slice(1), id = r[kind], w = win[f.id][kind];
      if (!id) { r.issues.push('No ' + kind + ' yet'); continue; }
      const fac = list.find(x => x.id === id);
      if (CLS[fac.cls] < CLS[f.cls]) r.issues.push(Kind + ' ' + id + ' is too small for a class ' + f.cls + ' aircraft');
      if (w[0] < fac.from) r.issues.push(Kind + ' ' + id + ' opens at ' + hhmm(fac.from) + ', but this flight needs it from ' + hhmm(w[0]));
      // End of the day: a flight may run up to 15 minutes past a stand's or gate's closing time, at a cost per minute.
      if (w[1] > fac.to + RULES.closeGrace) r.issues.push(Kind + ' ' + id + ' closes at ' + hhmm(fac.to) + ', and this flight would need it until ' + hhmm(w[1]) + ', more than ' + RULES.closeGrace + ' min past closing');
      else if (w[1] > fac.to) r.overrun = Math.max(r.overrun || 0, w[1] - fac.to);
      const c = blockedBy(fac, w, f); if (c) r.issues.push(Kind + ' ' + id + ' closed ' + hhmm(c[0]) + ' to ' + hhmm(c[1]));
      for (const g of sc.flights) if (g.id !== f.id && res[g.id][kind] && (kind === 'gate' ? res[g.id].gate === id : shares(sc, res[g.id].stand, id))) {
        const v = win[g.id][kind]; if (w[0] < v[1] && v[0] < w[1]) r.issues.push(Kind + ' ' + id + ' clashes with ' + g.id);
      }
    }
    if (sc.piers && r.stand && r.gate) { const a = sc.stands.find(x => x.id === r.stand), b = sc.gates.find(x => x.id === r.gate);
      if (!pierOk(sc, a, b)) r.issues.push(`Gate ${b.id} is on pier ${b.pier}, but stand ${a.id} is on pier ${a.pier}`); }
    if (f.crew !== undefined && r.delay > f.crew) r.issues.push('Crew out of hours: can be held ' + f.crew + ' min at most');
    if (f.slotMax !== undefined && r.delay > f.slotMax) r.issues.push('Misses its ATC slot: must leave by ' + hhmm(f.dep + f.slotMax));
    if (!r.desks) r.issues.push('No check-in desks');
    else if (r.ciEnd > r.close) r.issues.push('Check-in finishes ' + (r.ciEnd - r.close) + ' min after it closes');
    else { for (let m = f.open; m < r.ciEnd; m++) if (overMin(m)) { r.issues.push('Too many desks in use at ' + hhmm(m)); break; } }
    if (sc.teams && r.stand && r.gate) for (let m = r.dep - f.svc; m < r.dep; m++) if (teamLoad[m] > sc.teams) {
      const busy = sc.flights.filter(g => g.id !== f.id && res[g.id].stand && res[g.id].gate && m >= res[g.id].dep - g.svc && m < res[g.id].dep).map(g => g.id);
      r.issues.push(`Needs a turnaround crew at ${hhmm(m)}, but all ${sc.teams} are busy (${busy.join(', ')})`); break; }
    r.ok = r.issues.length === 0;
    r.remote = isRemote(sc, r.stand); r.overrun = r.overrun || 0;
    r.points = r.ok ? Math.max(0, (f.high ? RULES.ptsHigh : RULES.ptsNormal) - delayCost(f, r.delay) - (r.remote ? RULES.remoteCost : 0) - r.overrun * RULES.overrunCost) : -failCost(f);
  }
  const top = a => { let m = 0; for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i]; return m; };
  const peak = top(load), all = sc.flights.map(f => res[f.id]);
  const departed = all.filter(r => r.ok).length, onTime = all.filter(r => r.ok && r.delay <= RULES.grace).length;
  const bonus = departed === all.length ? Math.max(0, sc.desks - peak) * RULES.deskBonus : 0;
  const score = all.reduce((s, r) => s + r.points, 0) + bonus;
  return { flights: res, win, load, peak, teamLoad, teamPeak: top(teamLoad), departed, onTime, total: all.length, bonus, score,
    delayMin: all.reduce((s, r) => s + (r.ok ? r.delay : 0), 0) };
}

// House planner: works down the board in departure order and takes the first stand, gate, desk count and
// service slot that fit, adding delay a minute at a time when nothing does. Competent, never looks ahead.
function housePlan(sc, order, deskPref, fixed, most) {
  const plan = {}, used = { stand: [], gate: [] }, load = new Uint16Array(24 * 60), team = new Uint16Array(24 * 60), deps = [];
  fixed = fixed || {};
  for (const f of sc.flights) { const x = fixed[f.id]; if (!x || !x.all) continue; const p = x.plan, dep = f.dep + p.delay;
    plan[f.id] = Object.assign({}, p);
    if (p.stand) used.stand.push({ id: p.stand, w: [dep - standBefore(f), dep + RULES.after] });
    if (p.gate) used.gate.push({ id: p.gate, w: [dep - gateLead(sc, p.stand), dep + RULES.after] });
    if (!p.stand || !p.gate) continue;
    deps.push(dep);
    for (let m = f.open; m < f.open + Math.ceil(f.pax / (sc.rate * (p.desks || 1))); m++) load[m] += p.desks || 0;
    for (let m = dep - f.svc; m < dep; m++) team[m]++; }
  const free = (kind, fac, f, dep, standId) => {
    const w = [dep - (kind === 'stand' ? standBefore(f) : gateLead(sc, standId)), dep + RULES.after];
    return CLS[fac.cls] >= CLS[f.cls] && w[0] >= fac.from && w[1] <= fac.to + RULES.closeGrace && !blockedBy(fac, w, f) &&
      !used[kind].some(u => (kind === 'gate' ? u.id === fac.id : shares(sc, u.id, fac.id)) && w[0] < u.w[1] && u.w[0] < w[1]) && w;
  };
  for (const f of order || [...sc.flights].sort((a, b) => a.dep - b.dep)) {
    if (plan[f.id]) continue; const fx = fixed[f.id];
    for (let d = fx ? fx.minDelay : 0; d <= Math.min(maxDelayOf(f), most === undefined ? Infinity : most) && !plan[f.id]; d++) {
      const dep = f.dep + d;
      if (sc.runway && deps.some(x => Math.abs(x - dep) < sc.runway)) continue;
      // Remote stands come last in the list, so a contact stand is always preferred when one is free.
      let s, g; for (const x of sc.stands) { if ((fx && fx.stand && x.id !== fx.stand) || !free('stand', x, f, dep)) continue;
        g = sc.gates.find(y => pierOk(sc, x, y) && free('gate', y, f, dep, x.id)); if (g) { s = x; break; } if (!sc.piers) break; }
      if (!s || !g) continue;
      if (sc.teams) { let ok = true; for (let m = dep - f.svc; m < dep; m++) if (team[m] >= sc.teams) ok = false; if (!ok) continue; }
      const desks = (fx && fx.desks ? [fx.desks] : deskPref || [2, 3, 1, 4, 5, 6]).find(k => { const end = f.open + Math.ceil(f.pax / (sc.rate * k));
        if (end > dep - closeBefore(f)) return false; for (let m = f.open; m < end; m++) if (load[m] + k > deskCap(sc, m)) return false; return true; });
      if (!desks) continue;
      used.stand.push({ id: s.id, w: free('stand', s, f, dep) }); used.gate.push({ id: g.id, w: free('gate', g, f, dep, s.id) }); deps.push(dep);
      for (let m = f.open; m < f.open + Math.ceil(f.pax / (sc.rate * desks)); m++) load[m] += desks;
      for (let m = dep - f.svc; m < dep; m++) team[m]++;
      plan[f.id] = { stand: s.id, gate: g.id, delay: d, desks };
    }
    if (!plan[f.id]) plan[f.id] = { stand: null, gate: null, delay: fx ? fx.minDelay : 0, desks: fx && fx.desks || 1 };
  }
  return plan;
}

// Reference solver: annealing over delays and desk counts with best-fit stands and gates. Sets the silver and gold targets.
function assign(sc, delays, desks) {
  const plan = {};
  for (const f of sc.flights) plan[f.id] = { delay: delays[f.id], desks: desks[f.id], stand: null, gate: null };
  for (const [kind, list, before] of [['stand', sc.stands, standBefore], ['gate', sc.gates, f => gateLead(sc, plan[f.id].stand)]]) {
    const lastEnd = {}; list.forEach(x => lastEnd[x.id] = -1);
    const fl = sc.flights.map(f => ({ f, a: f.dep + delays[f.id] - before(f), b: f.dep + delays[f.id] + RULES.after })).sort((x, y) => x.a - y.a);
    for (const { f, a, b } of fl) {
      const st = kind === 'gate' && sc.stands.find(x => x.id === plan[f.id].stand);
      const ok = list.filter(x => (kind === 'stand' || pierOk(sc, st, x)) && CLS[x.cls] >= CLS[f.cls] && a >= x.from && b <= x.to + RULES.closeGrace && lastEnd[x.id] <= a && !blockedBy(x, [a, b], f))
        .sort((x, y) => (x.remote ? 1 : 0) - (y.remote ? 1 : 0) || CLS[x.cls] - CLS[y.cls] || lastEnd[y.id] - lastEnd[x.id]);
      if (ok[0]) { plan[f.id][kind] = ok[0].id; lastEnd[ok[0].id] = b; if (sc.shared && kind === 'stand') for (const x of sc.stands) if (x.id !== ok[0].id && shares(sc, x.id, ok[0].id)) lastEnd[x.id] = Math.max(lastEnd[x.id], b); }
    }
  }
  return plan;
}
// With `care` above 0 it also values the plan as it would score if every departure slipped 15 minutes on one flight in three,
// which leaves spare minutes between flights without knowing what will go wrong.
function solve(sc, iters, care) {
  const slip = care ? JSON.parse(JSON.stringify(sc)) : null; if (slip) slip.flights.forEach((f, i) => { if (i % 3 === 1) f.dep += 15; });
  const judge = plan => evaluate(sc, plan).score + (slip ? care * evaluate(slip, plan).score : 0);
  let s = 12345, best = -1e9, bestPlan = null; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  // 1) reorder the house planner's queue (who gets first pick) under three desk habits
  for (const pref of [[2, 3, 1, 4, 5, 6], [1, 2, 3, 4, 5, 6], [3, 2, 4, 1, 5, 6]]) {
    let order = [...sc.flights].sort((a, b) => a.dep - b.dep), cp = housePlan(sc, order, pref), cur = judge(cp);
    if (cur > best) { best = cur; bestPlan = cp; }
    for (let i = 0; i < iters / 10; i++) {
      const a = Math.floor(rnd() * order.length), b = Math.max(0, Math.min(order.length - 1, a + Math.round((rnd() - 0.5) * 6))), o = order.slice();
      [o[a], o[b]] = [o[b], o[a]]; const np = housePlan(sc, o, pref), v = judge(np);
      if (v >= cur) { cur = v; order = o; if (v > best) { best = v; bestPlan = np; } }
    }
  }
  // 2) anneal delays and desk counts directly
  const delays = {}, desks = {}, hp = housePlan(sc); sc.flights.forEach(f => { delays[f.id] = hp[f.id].delay; desks[f.id] = hp[f.id].desks; });
  let cur = judge(assign(sc, delays, desks));
  for (let i = 0; i < iters; i++) {
    const f = sc.flights[Math.floor(rnd() * sc.flights.length)], od = delays[f.id], ok = desks[f.id];
    if (rnd() < 0.6) delays[f.id] = Math.max(0, Math.min(maxDelayOf(f), od + Math.round((rnd() - 0.5) * 12)));
    else desks[f.id] = Math.max(1, Math.min(RULES.maxDesks, ok + (rnd() < 0.5 ? -1 : 1)));
    const ap = assign(sc, delays, desks), v = judge(ap), T = 60 * (1 - i / iters) + 1;
    if (v >= cur || rnd() < Math.exp((v - cur) / T)) { cur = v; if (cur > best) { best = cur; bestPlan = ap; } }
    else { delays[f.id] = od; desks[f.id] = ok; }
  }
  return { score: best, plan: bestPlan };
}

// What a planner may still change at minute c. Departed: nothing. On stand: hold it (more delay), and move it to
// another gate until boarding starts, as a real gate can be reassigned up to then. Otherwise anything, except desks
// once check-in has opened, and no delay that would put it on stand in the past.
function lockAt(f, p, c, sc) {
  const dep = f.dep + (p.delay || 0);
  if (c >= dep) return { state: 'gone' };
  if (c >= dep - standBefore(f)) return { state: 'stand', minDelay: p.delay || 0, desks: p.desks,
    gateFree: c < dep - (sc ? gateLead(sc, p.stand) : RULES.gateBefore) };
  return { state: 'free', minDelay: Math.max(0, c + 1 - (f.dep - standBefore(f))), desks: c >= f.open ? p.desks : 0 };
}

// Flights whose stand, gate or delay differ between two plans: what a planner would have to change by hand.
const changed = (a, b) => Object.keys(b).filter(id => { const x = a[id] || {}, y = b[id];
  return x.stand !== y.stand || x.gate !== y.gate || (x.delay || 0) !== (y.delay || 0); });

// Repair a plan at minute c the way a planner under the clock would: re-plan the flights that are now broken,
// plus a few others to make room, and never change more than `limit` flights. With iters 0 this is the house
// controller's repair (broken flights only, in departure order); with iters > 0 it searches which extra flights
// to free and in what order.
function repair(s, plan, c, iters, seed, limit) {
  let x = seed; const rnd = () => (x = (x * 1664525 + 1013904223) >>> 0) / 4294967296;
  const e = evaluate(s, plan), locks = {}, free = [], broken = [];
  // A flight on stand can still be re-planned before boarding, but only its gate and hold: its stand stays.
  for (const f of s.flights) { const L = locks[f.id] = lockAt(f, plan[f.id], c, s);
    if (L.state === 'free' || L.gateFree) { free.push(f); if (!e.flights[f.id].ok) broken.push(f); } }
  if (!broken.length) return plan;
  const byDep = a => a.slice().sort((p, q) => p.dep - q.dep), prefs = [[2, 3, 1, 4, 5, 6], [1, 2, 3, 4, 5, 6], [3, 2, 4, 1, 5, 6]];
  let best = plan, bestV = e.score;
  const tryOne = (sub, pref) => {
    const ids = new Set(sub.map(f => f.id)), fixed = {};
    for (const f of s.flights) { const L = locks[f.id];
      fixed[f.id] = !ids.has(f.id) ? { all: true, plan: plan[f.id] } : L.state === 'stand' ? { minDelay: L.minDelay, desks: L.desks, stand: plan[f.id].stand }
        : { minDelay: L.minDelay, desks: L.desks }; }
    const np = housePlan(s, sub, pref, fixed);
    if (changed(plan, np).length > limit) return;
    const v = evaluate(s, np).score; if (v > bestV) { bestV = v; best = np; }
  };
  const core = byDep(broken).slice(0, limit);
  tryOne(core, prefs[0]);
  for (let i = 0; i < iters; i++) {
    let sub = broken.length > limit ? broken.slice().sort(() => rnd() - 0.5).slice(0, limit) : broken.slice();
    const others = free.filter(f => !sub.includes(f)), k = Math.floor(rnd() * (limit - sub.length + 1));
    for (let j = 0; j < k && others.length; j++) sub.push(others.splice(Math.floor(rnd() * others.length), 1)[0]);
    sub = byDep(sub);
    for (let j = 0; j < 2; j++) { const a = Math.floor(rnd() * sub.length), b = Math.floor(rnd() * sub.length); [sub[a], sub[b]] = [sub[b], sub[a]]; }
    tryOne(sub, prefs[Math.floor(rnd() * prefs.length)]);
  }
  return best;
}

// Play a shift live from a starting plan, repairing it at each disruption with what is known then, and changing no
// more flights than a player could in the decision time. Returns the final plan and the plan after each step,
// so a debrief can show what changed and when.
function liveRun(sc, start, iters, seed) {
  sc = JSON.parse(JSON.stringify(sc));
  let plan = start; const steps = [{ at: null, plan: start }], limit = budget(sc.level || 0);
  (sc.events || []).forEach((e, i) => {
    if (e.kind === 'closure') e.spare = sparedBy(sc, e, plan);
    plan = repair(scenarioAt(sc, e.at), plan, e.at, iters, (seed || 777) + i, limit); steps.push({ at: e.at, event: e, plan }); });
  return { plan, steps, sc, score: evaluate(scenarioAt(sc, Infinity), plan).score };
}
// The live solver: a strong plan made before the shift, then a careful repair at each disruption, knowing no more
// than the player does at that moment. Three starting plans: the solver's tightest; one that
// leaves spare minutes between flights; and the house planner's.
function starts(sc, iters) { const base = scenarioAt(sc, -Infinity); return [solve(base, iters).plan, solve(base, iters, 0.25).plan, housePlan(base)]; }
function liveSolveRuns(sc, iters, from) {
  return (from || starts(sc, iters)).map((start, k) => liveRun(sc, start, Math.round(iters / 10), 777 + 100 * k));
}
const liveHouseRun = sc => liveRun(sc, housePlan(scenarioAt(sc, -Infinity)), 0);
const liveHouse = sc => liveHouseRun(sc).plan;
const bestOf = runs => runs.reduce((a, b) => b.score > a.score ? b : a);
// The best live play found for a wave: what the gold target is set from, and what a debrief shows as the gold plan.
function solution(sc, iters, from) { return bestOf([...liveSolveRuns(sc, iters || 4000, from), liveHouseRun(sc)]); }
// A plan that clears the shift (reaches silver) with as little change as possible: first the player's own plan,
// repaired before the shift and at each disruption; failing that, the lowest-scoring computer run that still
// reaches silver; failing that, gold. `kind` says which it is, so the page can label it honestly.
function clearingPlan(sc, mine, silver, iters) {
  iters = iters || 4000;
  if (mine) {
    const base = scenarioAt(sc, -Infinity), fixedStart = repair(base, mine, -Infinity, Math.round(iters / 10), 4242, Infinity);
    const r = liveRun(sc, fixedStart, Math.round(iters / 10), 999);
    if (r.score >= silver) return Object.assign(r, { kind: 'yours' });
  }
  const runs = [...liveSolveRuns(sc, iters), liveHouseRun(sc)].sort((a, b) => a.score - b.score), ok = runs.find(r => r.score >= silver);
  return Object.assign(ok || runs[runs.length - 1], { kind: 'computer' });
}

// Targets: bronze beats the live house controller. Gold is the live solver, which learns of each
// disruption only when it is announced, as the player does. Silver clears the shift: halfway to gold,
// but never less than 40 points above the house unless gold itself is closer.
function targets(sc, iters, sol) {
  const house = liveHouseRun(sc).score, gold = Math.max(house, (sol || solution(sc, iters)).score), gap = gold - house;
  return { house, silver: house + Math.max(Math.round(gap / 2), Math.min(gap, 40)), gold };
}

// Dealt waves come from a checked list (src/waves.json, made by tools/waves.js). Each wave has several sets of random
// disruptions, and each set has its own medal targets. A set is listed only if the reference player, who learns of each
// disruption when the player does, gets every flight away. So whatever is dealt can be solved.
// ladder[n] and daily[n]: [[roll, [[seed, house, silver, gold], ...]], ...]
const WAVES = typeof WAVE_LIST !== 'undefined' ? WAVE_LIST : (() => { try { return require('./waves.json'); } catch (e) { return { ladder: {}, daily: {} }; } })();
const TOP = 16; // Beyond this the ladder keeps drawing from the last four shifts.
function pack(level, entry, pickAt) {
  const sc = level ? shift(level, entry ? entry[0] : 0) : JSON.parse(JSON.stringify(TRAINING));
  const d = entry && entry[1][pickAt % entry[1].length];
  sc.draw = d ? d[0] : 1; sc.events = drawEvents(sc, sc.draw);
  if (d) sc.targets = { house: d[1], silver: d[2], gold: d[3] };
  return sc;
}
// Wave k of shift n, with its disruption set number `at` (any whole number; it wraps round).
function wave(n, k, at) { const lv = n > TOP ? TOP - 3 + (n - TOP - 1) % 4 : n, list = WAVES.ladder[lv] || [];
  return pack(lv, list.length ? list[(k + (n > TOP ? Math.floor((n - TOP - 1) / 4) + 1 : 0)) % list.length] : null, at || 0); }
const draws = (n, k) => { const lv = n > TOP ? TOP - 3 + (n - TOP - 1) % 4 : n, list = WAVES.ladder[lv] || []; return list.length ? list[k % list.length][1].length : 1; };
// The daily shift: the same wave and disruptions for everyone on a date, harder as the week goes on.
const DAILY_LEVELS = [14, 2, 4, 6, 8, 10, 12]; // Sunday first
function dailyFor(y, m, d) { const day = Math.floor(Date.UTC(y, m - 1, d) / 864e5), dow = new Date(day * 864e5).getUTCDay(); return { level: DAILY_LEVELS[dow], week: Math.floor((day + 3) / 7) }; }
function dailyWave(y, m, d) { const { level, week } = dailyFor(y, m, d), list = WAVES.daily[level] || []; return pack(level, list.length ? list[week % list.length] : null, 0); }

const Core = { pierOk, liveRun, starts, sparedBy, repair, liveHouseRun, wave, draws, drawEvents, dailyWave, dailyFor, AIRPORTS, airportOf, shares,  CLS, RULES, TRAINING, t, hhmm, shift, twist, evaluate, housePlan, minDesks, delayCost, targets, scenarioAt, describe, lockAt, liveHouse, solution, solve,
  clearingPlan, changed, standBefore, closeBefore, failCost, maxDelayOf, decideSecs, budget, LAST_TWIST, CONDITIONS, isRemote, gateLead, deskCap };
if (typeof module !== 'undefined') module.exports = Core;
