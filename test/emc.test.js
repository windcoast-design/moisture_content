// Run: node test/emc.test.js
const assert = require('assert');
const E = require('../emc.js');

// 1. EMC equation matches the Wood Handbook table (Table 4-2) at 70 °F.
const table = [[0.30, 6.2], [0.50, 9.2], [0.65, 12.0], [0.80, 16.0]];
for (const [rh, want] of table) {
  const got = E.emc(21.1, rh);
  assert(Math.abs(got - want) < 0.3, `EMC at 70F ${rh * 100}% RH: got ${got.toFixed(2)}, want ${want}`);
}

// 2. Approximate climate normals (monthly mean temperature, dew point, °C).
const normals = {
  'Victoria BC': [[5.6,3.5],[6.2,3.5],[7.6,3.8],[9.7,4.9],[12.5,7.2],[14.9,9.2],[16.6,10.6],[16.6,10.9],[14.6,9.7],[10.9,7.6],[7.6,4.9],[5.4,3.2]],
  'Kelowna BC':  [[-2.5,-5],[0,-4],[4.5,-3],[9,-1],[13.5,3],[17,6],[21,8],[20.5,7.5],[15,5],[8,2],[2,-1],[-2.5,-5]],
  'Calgary AB':  [[-7,-12],[-5,-11],[-1,-8],[5,-5],[10,0],[14,6],[17,9],[16,8],[11,3],[5,-3],[-2,-9],[-6,-12]],
  'Phoenix AZ':  [[12.9,-1],[14.9,-1],[18.1,0],[22.2,-1],[27.4,0],[32.6,3],[35.2,13],[34.5,15],[31.4,11],[24.7,3],[17.5,0],[12.3,-1]],
  'Miami FL':    [[20,15],[21,15],[22,16],[24,18],[26,21],[28,23],[29,23],[29,24],[28,23],[26,21],[23,18],[21,16]],
};
const toMonthly = rows => rows.map(([t, d]) => ({ tempC: t, dewPointC: d }));
const ref = E.modelLocation(toMonthly(normals['Victoria BC']));
const out = {};
for (const [name, rows] of Object.entries(normals)) {
  const m = E.modelLocation(toMonthly(rows));
  const r = E.recommend(m, ref);
  out[name] = r;
  console.log(`${name.padEnd(12)} model ${m.meanEMC.toFixed(1)}%  ->  ${r.low}-${r.high}%   (through the year ~${r.seasonalLow.toFixed(1)}-${r.seasonalHigh.toFixed(1)}%)`);
}

// 3. The reference location must give its known range.
assert.deepStrictEqual([out['Victoria BC'].low, out['Victoria BC'].high], [10, 13]);
// 4. Drier interior and desert places come out drier than the coast; Miami wetter than Phoenix.
assert(out['Kelowna BC'].low < 10 && out['Calgary AB'].low < out['Kelowna BC'].low + 1);
assert(out['Phoenix AZ'].low < out['Victoria BC'].low);
assert(out['Miami FL'].low > out['Phoenix AZ'].low);

// 5. Daily rows average into months correctly.
const months = E.monthlyAverages(
  ['2020-01-01', '2020-01-02', ...Array.from({ length: 11 }, (_, i) => `2020-${String(i + 2).padStart(2, '0')}-01`)],
  [0, 10, ...Array(11).fill(5)], [-2, -2, ...Array(11).fill(0)]);
assert(Math.abs(months[0].tempC - 5) < 1e-9 && Math.abs(months[0].dewPointC + 2) < 1e-6);

console.log('All tests passed.');
