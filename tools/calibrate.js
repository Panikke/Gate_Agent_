// Prints the medal targets of every wave the game can deal, from src/waves.json. Takes a few seconds.
const C = require('../src/core.js'), W = require('../src/waves.json');
for (const [name, list] of [['shift', W.ladder], ['daily', W.daily]]) for (const n of Object.keys(list)) {
  const sets = list[n].flatMap(w => w[1]), gaps = sets.map(([, h, , g]) => (g - h) / g).sort((a, b) => a - b), pc = x => Math.round(x * 100) + '%';
  const sc = +n ? C.shift(+n, list[n][0][0]) : C.TRAINING, avg = i => Math.round(sets.reduce((a, s) => a + s[i], 0) / sets.length);
  console.log(`${name} ${n}`.padEnd(9), `${list[n].length} waves, ${sets.length} disruption sets, about ${sc.flights.length} flights | house ${avg(1)} silver ${avg(2)} gold ${avg(3)} | gold above house: ${pc(gaps[0])} to ${pc(gaps[gaps.length - 1])}`);
}
