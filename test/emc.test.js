// Run: node test/emc.test.js
// Uses real NASA POWER climate averages saved in test/fixtures/.
const assert = require('assert');
const path = require('path');
const E = require('../emc.js');

// 1. EMC equation matches the Wood Handbook table (Table 4-2) at 70 °F.
for (const [rh, want] of [[0.30, 6.2], [0.50, 9.2], [0.65, 12.0], [0.80, 16.0]]) {
  const got = E.emc(21.1, rh);
  assert(Math.abs(got - want) < 0.3, `EMC at 70F ${rh * 100}% RH: got ${got.toFixed(2)}, want ${want}`);
}

// 2. Elevation correction: 1 km higher is 6.5 °C colder.
const adj = E.adjustForElevation([{ tempC: 10, dewPointC: 0 }], 500, 1500);
assert(Math.abs(adj[0].tempC - 3.5) < 1e-9 && Math.abs(adj[0].dewPointC + 2) < 1e-9);

// 3. Real places.
const elevations = { Victoria: 18, Edmonton: 668, Honolulu: 18, SantaFe: 2134, Albuquerque: 1511, Taos: 2124,
  Nanaimo: 16, Calgary: 1045, Kelowna: 350, Winnipeg: 239, Phoenix: 331, Miami: 10 };
const model = {};
for (const [name, elev] of Object.entries(elevations)) {
  const c = E.fromNasaPower(require(path.join(__dirname, 'fixtures', name + '.json')));
  model[name] = E.modelLocation(E.adjustForElevation(c.monthly, c.gridElevation, elev));
}
const refName = { 'Vancouver Island (Victoria, BC)': 'Victoria', 'Edmonton, AB': 'Edmonton',
  'Hawaii (Honolulu)': 'Honolulu', 'New Mexico (Santa Fe)': 'SantaFe' };
const refs = E.SETTINGS.references.map(r => Object.assign({}, r, { value: model[refName[r.label]].drySeasonEMC }));
const range = n => { const r = E.recommend(model[n], refs); return `${r.low}-${r.high}`; };
for (const n of Object.keys(model)) console.log(n.padEnd(12), range(n) + ' %');

// Our known ranges.
assert.strictEqual(range('Victoria'), '10-13');
assert.strictEqual(range('Nanaimo'), '10-13');
assert.strictEqual(range('Edmonton'), '4-7');
assert.strictEqual(range('Honolulu'), '10-13');
assert.strictEqual(range('SantaFe'), '4-7');
// Other New Mexico towns follow without being references.
assert.strictEqual(range('Albuquerque'), '4-7');
assert.strictEqual(range('Taos'), '4-7');
// Sanity: interior BC drier than the coast, wetter than Edmonton; Miami like Hawaii.
const low = n => E.recommend(model[n], refs).low;
assert(low('Kelowna') > low('Edmonton') && low('Kelowna') < low('Victoria'));
assert.strictEqual(range('Miami'), '10-13');

// 4. Calibration is exact at references and in between otherwise.
const pts = [{ value: 5, low: 4, high: 7 }, { value: 8, low: 10, high: 13 }];
assert.strictEqual(E.calibrate(5, pts), 5.5);
assert.strictEqual(E.calibrate(8, pts), 11.5);
assert.strictEqual(E.calibrate(6.5, pts), 8.5);

console.log('All tests passed.');
