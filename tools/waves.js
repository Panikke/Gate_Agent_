// Finds the waves the game deals and writes them to src/waves.json, which the build script puts into the page.
// Run after any rule change:  node tools/waves.js   (about 10 minutes on 4 cores)
// A set of disruptions is kept only when the reference player gets every flight away, gold is a fair distance above
// the house controller (GAP, as a share of gold), and at least half of the disruptions would break its plan if ignored.
const { fork } = require('child_process'), fs = require('fs'), path = require('path');
const C = require('../src/core.js'), GAP = [0.08, 0.32];
function measure(sc, seed, need, from) {
  sc.events = C.drawEvents(sc, seed); if (sc.events.length < need) return null;
  const house = C.liveHouseRun(sc).score, most = sc.flights.reduce((a, f) => a + (f.high ? 150 : 100), 0) + 40;
  if (house > most * (1 - GAP[0])) return null;
  const sol = C.solution(sc, 2500, from()), end = C.evaluate(C.scenarioAt(sol.sc || sc, Infinity), sol.plan);
  if (end.departed < end.total) return null;
  const hits = sol.steps.slice(1).filter((s, i) => { const p = sol.steps[i].plan, live = sol.sc, a = C.evaluate(C.scenarioAt(live, s.at - 1e-6), p), b = C.evaluate(C.scenarioAt(live, s.at), p);
    return sc.flights.some(f => a.flights[f.id].ok && !b.flights[f.id].ok); }).length;
  if (hits * 2 < sc.events.length) return null;
  const t = C.targets(sc, 0, sol), gap = (t.gold - t.house) / t.gold;
  return gap >= GAP[0] && gap <= GAP[1] ? [seed, t.house, t.silver, t.gold] : null;
}
function find({ n, from: first, want, sets }) {
  const out = [], seen = { waves: 0, draws: 0 };
  for (let r = first; out.length < want && r < first + 200; r++) {
    const sc = n ? C.shift(n, r) : JSON.parse(JSON.stringify(C.TRAINING)), ap = C.airportOf(n), got = []; let st = null; const from = () => st = st || C.starts(sc, 2500);
    if (n && sc.flights.length < ap.count - 1) continue;
    seen.waves++;
    for (let seed = 1; got.length < sets && seed <= Math.max(sets * 4, 6) && !(seed > 5 && !got.length); seed++) { seen.draws++; const m = measure(sc, seed, n ? 1 : 2, from); if (m) got.push(m); }
    if (got.length === sets) out.push([r, got]);
  }
  return { out, seen };
}
if (process.argv[2] === 'worker') process.on('message', j => process.send(Object.assign(j, find(j))));
else {
  const only = process.argv[2] && process.argv[2].split(',').map(Number), file = path.join(__dirname, '../src/waves.json');
  const res = only && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : { ladder: {}, daily: {} }, jobs = [];
  for (let n = 0; n <= 16; n++) if (!only || only.includes(n)) for (let h = 0; h < (n ? 2 : 1); h++) jobs.push({ kind: 'ladder', n, from: 100 * h * 3, want: n ? 3 : 1, sets: n ? 5 : 6, h });
  for (const n of [2, 4, 6, 8, 10, 12, 14]) if (!only || only.includes(n)) for (let h = 0; h < 2; h++) jobs.push({ kind: 'daily', n, from: 1000 + 300 * h, want: 5, sets: 1, h });
  for (const j of jobs) delete res[j.kind][j.n];
  jobs.sort((a, b) => b.n * b.want * b.sets - a.n * a.want * a.sets); let left = jobs.length; const t0 = Date.now();
  for (let i = 0; i < Math.min(4, require('os').cpus().length); i++) {
    const w = fork(__filename, ['worker']), next = () => { const j = jobs.shift(); if (j) w.send(j); else w.disconnect(); };
    w.on('message', m => { res[m.kind][m.n] = (res[m.kind][m.n] || []).concat(m.out).sort((a, b) => a[0] - b[0]); left--;
      console.log(m.kind, m.n, 'found', m.out.length, 'of', m.want, JSON.stringify(m.seen), Math.round((Date.now() - t0) / 1000) + 's');
      fs.writeFileSync(file, JSON.stringify(res)); next(); }); next();
  }
}
