// Rule checks. Run with: node src/test.js
const C = require('./core.js'), assert = require('assert');
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('pass  ' + name); };

ok('training day has the brief data', () => {
  assert.strictEqual(C.TRAINING.flights.length, 18);
  assert.strictEqual(C.TRAINING.desks, 14);
  assert.deepStrictEqual(C.TRAINING.flights.filter(f => f.high).map(f => f.id), ['AL220', 'CJ339', 'EZ458']);
});
ok('a stand clash is reported', () => {
  const sc = C.TRAINING, plan = C.housePlan(sc), [a, b] = sc.flights;
  plan[b.id].stand = plan[a.id].stand; plan[b.id].delay = 0; plan[a.id].delay = 0;
  assert(C.evaluate(sc, plan).flights[b.id].issues.some(i => i.includes('clashes')));
});
ok('a small stand cannot take a large aircraft', () => {
  const sc = C.TRAINING, plan = C.housePlan(sc), f = sc.flights.find(x => x.cls === 'L');
  plan[f.id].stand = 'S1';
  assert(C.evaluate(sc, plan).flights[f.id].issues.some(i => i.includes('too small')));
});
ok('house plan gets every training flight away', () => {
  const e = C.evaluate(C.TRAINING, C.housePlan(C.TRAINING));
  assert.strictEqual(e.departed, 18);
});
ok('the same shift and roll always deal the same wave', () => {
  assert.deepStrictEqual(C.shift(4, 2), C.shift(4, 2));
  assert.notDeepStrictEqual(C.shift(4, 1).flights, C.shift(4, 2).flights);
});
ok('gold is never below the house planner', () => {
  for (const lv of [1, 3, 5, 7]) { const t = C.targets(C.wave(lv, 0, 0), 1500); assert(t.gold >= t.house && t.silver >= t.house); }
});
ok('cancelling costs more than the longest delay', () => {
  for (const f of C.TRAINING.flights) assert(C.failCost(f) + C.RULES.ptsNormal > C.RULES.maxDelay * C.RULES.delayHigh);
});
ok('disruptions only touch what can still be changed', () => {
  for (let lv = 1; lv <= 16; lv++) for (let k = 0; k < 3; k++) {
    const sc = C.wave(lv, k, k);
    assert(sc.events.length >= 1);
    for (const e of sc.events) {
      const f = e.flight && sc.flights.find(x => x.id === e.flight);
      if (['late', 'slot', 'crew'].includes(e.kind)) assert(e.at < f.dep - C.standBefore(f), e.kind + ' announced after stand time');
      if (e.kind === 'offload') assert(e.at < f.dep, 'offload announced after departure');
      if (e.kind === 'surge') assert(e.at < f.open, 'surge announced after check-in opened');
      if (e.kind === 'closure') assert(e.from > e.at, 'closure starts before it is announced');
    }
  }
});
ok('a closure spares a flight already on the stand when it is announced', () => {
  const sc = JSON.parse(JSON.stringify(C.TRAINING)), plan = C.housePlan(sc), f = sc.flights[5], p = plan[f.id], dep = f.dep + p.delay;
  sc.events = [{ at: dep - 30, kind: 'closure', fac: p.stand, from: dep - 20, to: dep + 30 }]; sc.events[0].spare = C.sparedBy(sc, sc.events[0], plan);
  assert(!C.evaluate(C.scenarioAt(sc, Infinity), plan).flights[f.id].issues.some(i => i.includes('closed')));
});
ok('the live house controller never scores above gold', () => {
  for (const lv of [2, 5, 8]) { const t = C.targets(C.wave(lv, 1, 1), 1500); assert(t.gold >= t.house); }
});
ok('a flight with no stand or gate takes no desks or ground team', () => {
  const sc = C.shift(4, 0), plan = C.housePlan(sc), f = sc.flights[3], before = C.evaluate(sc, plan).peak;
  plan[f.id] = { stand: null, gate: null, delay: 0, desks: 6 };
  assert(C.evaluate(sc, plan).peak <= before);
});
ok('silver is never below the house and never above gold', () => {
  for (const lv of [1, 4, 9]) { const t = C.targets(C.wave(lv, 0, 0), 1500); assert(t.house <= t.silver && t.silver <= t.gold); }
});
ok('stand time depends on aircraft size', () => {
  const sc = C.shift(1, 0), plan = C.housePlan(sc), e = C.evaluate(sc, plan);
  for (const f of sc.flights) { const w = e.win[f.id].stand; assert.strictEqual(e.flights[f.id].dep - w[0], C.RULES.stand[f.cls]); }
});
ok('check-in follows real timings', () => {
  const f = C.TRAINING.flights[0];
  assert.strictEqual(f.dep - f.open, 120);
  assert.strictEqual(C.closeBefore({ cls: 'M' }), 45); assert.strictEqual(C.closeBefore({ cls: 'L' }), 60);
});
ok('a cancellation costs more for a fuller flight', () => {
  assert(C.failCost({ pax: 280 }) > C.failCost({ pax: 90 }));
});
ok('shifts 6 to 8 open with their new disruption', () => {
  for (const [lv, kind] of [[6, 'slot'], [7, 'crew'], [8, 'offload']]) for (let roll = 0; roll < 3; roll++)
    assert(C.wave(lv, roll, roll).events.some(e => e.kind === kind), 'shift ' + lv + ' roll ' + roll + ' has no ' + kind);
});
ok('a flight held past its crew limit or ATC slot is flagged', () => {
  const sc = JSON.parse(JSON.stringify(C.TRAINING)), plan = C.housePlan(sc), f = sc.flights[8];
  f.crew = 10; plan[f.id].delay = 20;
  assert(C.evaluate(sc, plan).flights[f.id].issues.some(i => i.startsWith('Crew out of hours')));
  delete f.crew; f.slotMax = 15;
  assert(C.evaluate(sc, plan).flights[f.id].issues.some(i => i.startsWith('Misses its ATC slot')));
});
ok('the gold plan never changes more flights at a disruption than a player could', () => {
  for (const lv of [2, 6, 9]) { const sc = C.wave(lv, 0, 0), s = C.solution(sc, 1500), lim = C.budget(lv);
    for (let i = 1; i < s.steps.length; i++) assert(C.changed(s.steps[i - 1].plan, s.steps[i].plan).length <= lim); }
});
ok('a clearing plan reaches silver', () => {
  for (const lv of [1, 5]) { const sc = C.wave(lv, 0, 0), t = C.targets(sc, 1500), c = C.clearingPlan(sc, C.housePlan(sc), t.silver, 1500);
    assert(c.score >= t.silver || c.score === Math.max(t.gold, c.score)); }
});
ok('dealt waves can be solved: the reference player gets every flight away, learning of trouble as it happens', () => {
  for (const lv of [1, 4, 7, 10]) { const sc = C.wave(lv, 1, 2), s = C.solution(sc, 2500), e = C.evaluate(C.scenarioAt(s.sc || sc, Infinity), s.plan);
    assert.strictEqual(e.departed, e.total, 'shift ' + lv); }
});
ok('every shift has a checked list of waves, each with several sets of disruptions and fair medals', () => {
  for (let n = 1; n <= 20; n++) for (let k = 0; k < 6; k++) { const m = C.draws(n, k); assert(m >= 5, 'shift ' + n);
    const seen = new Set(); for (let at = 0; at < m; at++) { const sc = C.wave(n, k, at), t = sc.targets; seen.add(JSON.stringify(sc.events)); const gap = (t.gold - t.house) / t.gold; assert(gap >= 0.08 && gap <= 0.33 && t.silver < t.gold && t.silver > t.house); }
    assert.strictEqual(seen.size, m, 'two attempts share the same disruptions'); }
});
ok('the same attempt number always gives the same disruptions', () => {
  assert.deepStrictEqual(C.wave(5, 1, 2), C.wave(5, 1, 2)); assert.notDeepStrictEqual(C.wave(5, 1, 1).events, C.wave(5, 1, 2).events);
});
ok('airports grow with the shift number', () => {
  const size = [1, 4, 7, 10, 13].map(n => C.wave(n, 0, 0)); for (let i = 1; i < size.length; i++) { assert(size[i].stands.length > size[i - 1].stands.length); assert(size[i].gates.length > size[i - 1].gates.length); assert(size[i].flights.length > size[i - 1].flights.length); }
});
ok('with piers, a stand boards only through its own pier, and a coach stand through any', () => {
  const sc = C.wave(10, 0, 0), plan = C.housePlan(sc), f = sc.flights.find(x => x.cls === 'S'), bad = () => C.evaluate(sc, plan).flights[f.id].issues.some(i => i.includes('is on pier'));
  Object.assign(plan[f.id], { stand: 'S1', gate: 'B1' }); assert(bad()); plan[f.id].gate = 'A1'; assert(!bad()); Object.assign(plan[f.id], { stand: 'R1', gate: 'B1' }); assert(!bad());
});
ok('a shared stand takes one large aircraft or two smaller ones, never both', () => {
  const sc = C.wave(13, 0, 0), plan = {}, [a, b, c] = sc.flights; for (const f of sc.flights) plan[f.id] = { stand: null, gate: null, delay: 0, desks: 1 };
  for (const f of [a, b, c]) { f.cls = 'M'; f.dep = 600; } plan[a.id].stand = 'S9L'; plan[b.id].stand = 'S9R'; const hit = id => C.evaluate(sc, plan).flights[id].issues.some(i => i.includes('clashes'));
  assert(!hit(a.id)); plan[c.id].stand = 'S9'; assert(hit(a.id) && hit(b.id) && hit(c.id));
});
ok('a flight held before a closure is announced is not spared by its old time', () => {
  const sc = JSON.parse(JSON.stringify(C.TRAINING)), plan = C.housePlan(sc), f = sc.flights[13]; plan[f.id].delay = 35;
  const e = { at: f.dep - C.standBefore(f) + 10, kind: 'closure', fac: plan[f.id].gate, from: f.dep + 5, to: f.dep + 60 }; sc.events = [e]; e.spare = C.sparedBy(sc, e, plan);
  assert(C.evaluate(C.scenarioAt(sc, Infinity), plan).flights[f.id].issues.some(i => i.includes('closed')));
});
ok('a disruption never closes a remote or shared stand', () => {
  for (const n of [10, 13, 16]) for (let k = 0; k < 6; k++) for (let at = 0; at < 5; at++) for (const e of C.wave(n, k, at).events) assert(!/^(R|S9)/.test(e.fac || '') || n < 13 && e.fac === 'S9');
});
ok('the daily shift is the same for everyone on a date and harder at the weekend', () => {
  assert.deepStrictEqual(C.dailyWave(2026, 12, 25), C.dailyWave(2026, 12, 25)); assert(C.dailyFor(2026, 12, 27).level > C.dailyFor(2026, 12, 28).level); assert(C.dailyWave(2026, 12, 25).targets);
});
ok('a closure announced as an aircraft reaches its stand spares it, even if it is then held', () => {
  const sc = JSON.parse(JSON.stringify(C.TRAINING)), plan = C.housePlan(sc), f = sc.flights[6], p = plan[f.id];
  const start = f.dep + p.delay - C.standBefore(f);
  sc.events = [{ at: start, kind: 'closure', fac: p.stand, from: start + 5, to: start + 60 }]; sc.events[0].spare = C.sparedBy(sc, sc.events[0], plan);
  const lock = C.lockAt(f, p, start, sc);
  assert.strictEqual(lock.state, 'stand');
  plan[f.id] = Object.assign({}, p, { delay: p.delay + 10 });
  assert(!C.evaluate(C.scenarioAt(sc, Infinity), plan).flights[f.id].issues.some(i => i.includes('closed')));
});
ok('a flight on stand can change gate until boarding, not after', () => {
  const f = C.TRAINING.flights.find(x => x.cls === 'L'), p = { stand: 'S4', gate: 'B1', delay: 0, desks: 2 }, gs = f.dep - C.RULES.gateBefore;
  assert(C.lockAt(f, p, gs - 1, C.TRAINING).gateFree);
  assert(!C.lockAt(f, p, gs, C.TRAINING).gateFree);
});
ok('a flight may run up to 15 minutes past closing, at a cost, but no more', () => {
  const sc = JSON.parse(JSON.stringify(C.TRAINING)), plan = C.housePlan(sc), f = sc.flights[sc.flights.length - 1];
  const fac = sc.stands.find(x => x.id === plan[f.id].stand), at = over => { const q = JSON.parse(JSON.stringify(plan));
    q[f.id].delay = fac.to + over - C.RULES.after - f.dep; return C.evaluate(sc, q).flights[f.id]; };
  assert(at(10).ok && at(10).overrun === 10);
  assert(!at(C.RULES.closeGrace + 1).ok);
});
console.log(`\n${n} checks passed`);
