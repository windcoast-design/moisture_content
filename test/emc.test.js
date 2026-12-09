// Run: node test/emc.test.js
// Uses real NASA POWER climate averages saved in test/fixtures/cells/ (one file per grid square).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const E = require('../emc.js');
const CELLS = path.join(__dirname, 'fixtures', 'cells');

// 1. EMC equation matches the Wood Handbook table (Table 4-2) at 70 °F.
for (const [rh, want] of [[0.30, 6.2], [0.50, 9.2], [0.65, 12.0], [0.80, 16.0]]) {
  const got = E.emc(21.1, rh);
  assert(Math.abs(got - want) < 0.3, `EMC at 70F ${rh * 100}% RH: got ${got.toFixed(2)}, want ${want}`);
}

// 2. Elevation correction: 1 km higher is 6.5 °C colder.
const adj = E.adjustForElevation([{ tempC: 10, dewPointC: 0 }], 500, 1500);
assert(Math.abs(adj[0].tempC - 3.5) < 1e-9 && Math.abs(adj[0].dewPointC + 2) < 1e-9);

// 3. Grid blending uses the 3 x 3 squares around a town, nearest weighted most.
const cells = E.gridCells(49.25, -123.119);
assert.strictEqual(cells.length, 9);
const top = cells.slice().sort((a, b) => b.weight - a.weight)[0];
assert(Math.abs(top.latitude - 49.5) < 1e-9 || Math.abs(top.latitude - 49.0) < 1e-9);

// 4. Real places, blended exactly as the page does it.
function model(lat, lon, elev) {
  const parts = E.gridCells(lat, lon).map(c => {
    const file = path.join(CELLS, `${c.latitude.toFixed(3)}_${c.longitude.toFixed(3)}.json`);
    return Object.assign(c, E.fromNasaPower(JSON.parse(fs.readFileSync(file, 'utf8'))));
  });
  return E.modelLocation(E.blendCells(parts, elev).monthly);
}
const refs = E.SETTINGS.references.map(r => Object.assign({}, r, { value: model(r.latitude, r.longitude, r.elevation).drySeasonEMC }));
const towns = require('./towns.json');
const range = n => { const [la, lo, el] = towns[n]; const r = E.recommend(model(la, lo, el), refs); return `${r.low}-${r.high}`; };
for (const n of Object.keys(towns)) console.log(n.padEnd(16), range(n) + ' %');

// Our known ranges.
for (const n of ['Victoria', 'Vancouver', 'Nanaimo', 'Honolulu', 'Hilo']) assert.strictEqual(range(n), '10-13', n);
for (const n of ['Edmonton', 'Santa Fe', 'Albuquerque', 'Banff', 'Calgary']) assert.strictEqual(range(n), '4-7', n);
// Neighbouring Lower Mainland towns agree.
for (const n of ['Surrey', 'Langley', 'Burnaby', 'Richmond', 'Coquitlam', 'Abbotsford', 'Chilliwack']) assert.strictEqual(range(n), '10-13', n);
// Interior BC sits between the coast and Edmonton.
const low = n => { const [la, lo, el] = towns[n]; return E.recommend(model(la, lo, el), refs).low; };
assert(low('Kelowna') > low('Edmonton') && low('Kelowna') < low('Victoria'));

// 5. Calibration is exact at references and in between otherwise.
const pts = [{ value: 5, low: 4, high: 7 }, { value: 8, low: 10, high: 13 }];
assert.strictEqual(E.calibrate(5, pts), 5.5);
assert.strictEqual(E.calibrate(8, pts), 11.5);
assert.strictEqual(E.calibrate(6.5, pts), 8.5);

console.log('All tests passed.');
