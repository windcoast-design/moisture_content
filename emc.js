/*
 * Moisture content model for furniture.
 *
 * Pure functions only (no network, no page code), so they can be tested in Node:
 *   node test/emc.test.js
 *
 * How the number is worked out
 * ----------------------------
 * 1. For each calendar month we take the location's average outdoor temperature
 *    and dew point (NASA POWER, 2001-2020), corrected from the climate grid's
 *    height to the town's real elevation.
 * 2. We estimate the conditions INSIDE a home there: heated to 21 °C when it is
 *    cold out, air conditioned to 24 °C when it is warm, with the outdoor moisture
 *    plus the extra moisture people add indoors (cooking, showers, breathing).
 * 3. From indoor temperature and humidity we get the wood's equilibrium moisture
 *    content (EMC) for each month, using the Hailwood-Horrobin equation from the
 *    USDA Forest Products Laboratory Wood Handbook.
 * 4. Furniture fails (cracks, splits, opens joints) when it dries out, so we take
 *    the average of the 3 driest months: the "dry-season" value.
 * 5. That value is placed against our reference places, whose ranges we know
 *    from experience. A reference place gets exactly its range; a place whose
 *    dry season falls between two references gets a range in between.
 */
(function (root) {
  'use strict';

  // ---- Settings you can tune -------------------------------------------------
  // Bump this whenever the page or the numbers change (also add a line to README.md).
  var VERSION = { number: '1.7', date: '2026-12-11' };

  // Where "Report a problem" emails go. Leave '' to let staff type the address.
  var REPORT_EMAIL = 'jakeh@liveedgedesign.com';

  var SETTINGS = {
    // Places whose range we know works. Add more to sharpen the results.
    references: [
      { label: 'Vancouver Island (Victoria, BC)', latitude: 48.436, longitude: -123.352, elevation: 18, low: 10, high: 13 },
      { label: 'Lower Mainland (Vancouver, BC)', latitude: 49.25, longitude: -123.119, elevation: 70, low: 10, high: 13 },
      { label: 'Edmonton, AB', latitude: 53.551, longitude: -113.469, elevation: 668, low: 4, high: 7 },
      { label: 'Hawaii (Honolulu)', latitude: 21.307, longitude: -157.858, elevation: 18, low: 10, high: 13 },
      { label: 'New Mexico (Santa Fe)', latitude: 35.687, longitude: -105.938, elevation: 2134, low: 4, high: 7 }
    ],
    bandWidth: 3,          // width of the range given to sales staff, in % points
    minLow: 3,             // never recommend below this
    heatTo: 21,            // °C, homes are heated to at least this
    coolTo: 24,            // °C, air conditioning holds homes at this...
    acAbove: 20,           // ...in months averaging warmer than this outdoors
    acMaxRH: 0.50,         // air conditioning keeps indoor humidity at or below this
    // Moisture added indoors, in hPa of vapour pressure, when it is 0 °C or
    // colder outside. Falls to nothing at 20 °C outside.
    indoorMoistureHpa: 3,
    dryMonths: 3,          // how many of the driest months to average
    // NASA's climate data comes in grid squares of 0.5° latitude x 0.625° longitude
    // (about 55 x 45 km). We blend the 3 x 3 block of squares around the town
    // (about 165 km across) so neighbouring towns get the same answer, favouring
    // squares that are nearer and whose average height is close to the town's:
    // a sea-level city next to mountains takes its climate from the lowland
    // squares, not the mountain ones.
    gridLat: 0.5,
    gridLon: 0.625,
    blendSpread: 1.2,      // distance weighting, in grid squares (bigger = smoother)
    heightSimilarity: 300, // m: a square 300 m off the town's height counts ~37 % as much
    lapseRate: 6.5,        // °C per km: temperature drop with height
    dewLapseRate: 2.0      // °C per km: dew point drop with height
  };

  // ---- Physics ---------------------------------------------------------------

  // Saturation vapour pressure over water, hPa (Magnus formula).
  function satVapourPressure(tempC) {
    return 6.112 * Math.exp((17.62 * tempC) / (243.12 + tempC));
  }

  // Equilibrium moisture content of wood, % of oven-dry weight.
  // Hailwood-Horrobin equation, Wood Handbook (FPL-GTR-282) eq. 4-5.
  function emc(tempC, rh) {
    var h = Math.min(Math.max(rh, 0), 0.98);
    var T = tempC * 9 / 5 + 32; // the equation's constants are for °F
    var W = 330 + 0.452 * T + 0.00415 * T * T;
    var K = 0.791 + 0.000463 * T - 0.000000844 * T * T;
    var K1 = 6.34 + 0.000775 * T - 0.0000935 * T * T;
    var K2 = 1.09 + 0.0284 * T - 0.0000904 * T * T;
    var Kh = K * h;
    return (1800 / W) * (
      Kh / (1 - Kh) +
      (K1 * Kh + 2 * K1 * K2 * Kh * Kh) / (1 + K1 * Kh + K1 * K2 * Kh * Kh)
    );
  }

  // Indoor temperature and relative humidity for one month's outdoor averages.
  function indoorConditions(outTempC, outDewPointC, s) {
    s = s || SETTINGS;
    var vapour = satVapourPressure(outDewPointC);
    var cooled = outTempC > s.acAbove;
    var inTemp = cooled ? s.coolTo : Math.max(outTempC, s.heatTo);
    var share = Math.min(Math.max(1 - outTempC / 20, 0), 1);
    vapour += s.indoorMoistureHpa * share;
    var rh = vapour / satVapourPressure(inTemp);
    if (cooled) rh = Math.min(rh, s.acMaxRH);
    return { tempC: inTemp, rh: Math.min(rh, 0.95), cooled: cooled };
  }

  // Correct grid-cell climate to the town's elevation.
  // grid: 12 x { tempC, dewPointC } at gridElevation (m).
  function adjustForElevation(grid, gridElevation, townElevation, s) {
    s = s || SETTINGS;
    if (townElevation == null || gridElevation == null) return grid;
    var dz = (townElevation - gridElevation) / 1000;
    return grid.map(function (m) {
      var t = m.tempC - s.lapseRate * dz;
      return { tempC: t, dewPointC: Math.min(m.dewPointC - s.dewLapseRate * dz, t) };
    });
  }

  // The 3 x 3 grid squares around a point, with distance weights.
  function gridCells(lat, lon, s) {
    s = s || SETTINGS;
    var ci = Math.round(lat / s.gridLat), cj = Math.round(lon / s.gridLon), out = [];
    var r = function (v) { return Math.round(v * 1000) / 1000; };
    for (var i = -1; i <= 1; i++) {
      for (var j = -1; j <= 1; j++) {
        var la = (ci + i) * s.gridLat, lo = (cj + j) * s.gridLon;
        if (la > 90 || la < -90) continue;
        var d2 = Math.pow((lat - la) / s.gridLat, 2) + Math.pow((lon - lo) / s.gridLon, 2);
        out.push({ latitude: r(la), longitude: r(lo), weight: Math.exp(-d2 / (2 * s.blendSpread * s.blendSpread)) });
      }
    }
    return out;
  }

  // Blend grid squares into one climate for the town.
  // cells: [{ weight, monthly, gridElevation }] (weight from gridCells).
  // Each square is first corrected to the town's height, then weighted by distance
  // and by how close its average height is to the town's.
  function blendCells(cells, townElevation, s) {
    s = s || SETTINGS;
    var parts = cells.map(function (c) {
      var w = c.weight;
      if (townElevation != null && c.gridElevation != null) {
        w *= Math.exp(-Math.abs(c.gridElevation - townElevation) / s.heightSimilarity);
      }
      return { w: w, monthly: adjustForElevation(c.monthly, c.gridElevation, townElevation, s), gridElevation: c.gridElevation };
    });
    var total = parts.reduce(function (t, p) { return t + p.w; }, 0);
    if (!(total > 0)) { parts.forEach(function (p) { p.w = 1; }); total = parts.length; }
    var monthly = [];
    for (var m = 0; m < 12; m++) {
      var t = 0, v = 0;
      parts.forEach(function (p) {
        t += p.w * p.monthly[m].tempC;
        v += p.w * satVapourPressure(p.monthly[m].dewPointC); // blend moisture, not dew point
      });
      monthly.push({ tempC: t / total, dewPointC: Math.min(dewPointFromVapour(v / total), t / total) });
    }
    var gridElevation = parts.reduce(function (t, p) { return t + p.w * p.gridElevation; }, 0) / total;
    return {
      monthly: monthly,
      gridElevation: gridElevation,          // weighted average height of the squares used
      cells: parts.map(function (p, i) {
        return { latitude: cells[i].latitude, longitude: cells[i].longitude, gridElevation: p.gridElevation, share: p.w / total };
      })
    };
  }

  function dewPointFromVapour(hPa) {
    var g = Math.log(hPa / 6.112);
    return (243.12 * g) / (17.62 - g);
  }

  // monthly: array of 12 { tempC, dewPointC } outdoor averages.
  function modelLocation(monthly, s) {
    s = s || SETTINGS;
    var months = monthly.map(function (m) {
      var outRH = Math.min(satVapourPressure(m.dewPointC) / satVapourPressure(m.tempC), 1);
      var inside = indoorConditions(m.tempC, m.dewPointC, s);
      return {
        outTempC: m.tempC,
        outDewC: m.dewPointC,
        outRH: outRH,
        outEMC: emc(m.tempC, outRH),
        inTempC: inside.tempC,
        inRH: inside.rh,
        cooled: inside.cooled,
        inEMC: emc(inside.tempC, inside.rh)
      };
    });
    var order = months.map(function (m, i) { return i; })
      .sort(function (a, b) { return months[a].inEMC - months[b].inEMC; });
    var driest = order.slice(0, s.dryMonths);
    return {
      months: months,
      driestMonths: driest.slice().sort(function (a, b) { return a - b; }),
      drySeasonEMC: avg(driest.map(function (i) { return months[i].inEMC; })),
      minEMC: months[order[0]].inEMC,
      maxEMC: months[order[order.length - 1]].inEMC
    };
  }

  // Map a dry-season value onto the reference places' ranges.
  // refs: [{ value: drySeasonEMC, low, high, label }]
  function calibrate(value, refs) {
    var pts = refs.map(function (r) { return { x: r.value, y: (r.low + r.high) / 2 }; })
      .sort(function (a, b) { return a.x - b.x; });
    var first = pts[0], last = pts[pts.length - 1];
    // Beyond the references: follow the climate one-for-one.
    if (value <= first.x) return first.y + (value - first.x);
    if (value >= last.x) return last.y + (value - last.x);
    for (var i = 1; i < pts.length; i++) {
      if (value <= pts[i].x) {
        var a = pts[i - 1], b = pts[i];
        if (b.x === a.x) return (a.y + b.y) / 2;
        return a.y + (b.y - a.y) * (value - a.x) / (b.x - a.x);
      }
    }
    return last.y;
  }

  function recommend(model, refs, s) {
    s = s || SETTINGS;
    var centre = calibrate(model.drySeasonEMC, refs);
    var low = Math.max(Math.round(centre - s.bandWidth / 2), s.minLow);
    return { low: low, high: low + s.bandWidth, centre: centre };
  }

  // NASA POWER climatology JSON -> 12 x { tempC, dewPointC } and grid elevation.
  var MONTH_KEYS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  function fromNasaPower(json) {
    var p = json.properties.parameter;
    var monthly = MONTH_KEYS.map(function (k) {
      var t = p.T2M[k], d = p.T2MDEW[k];
      if (t == null || d == null || t <= -998 || d <= -998) throw new Error('No climate data for this location.');
      return { tempC: t, dewPointC: d };
    });
    return { monthly: monthly, gridElevation: json.geometry.coordinates[2] };
  }

  function avg(a) {
    return a.reduce(function (x, y) { return x + y; }, 0) / a.length;
  }

  var api = {
    VERSION: VERSION,
    REPORT_EMAIL: REPORT_EMAIL,
    SETTINGS: SETTINGS,
    satVapourPressure: satVapourPressure,
    emc: emc,
    indoorConditions: indoorConditions,
    adjustForElevation: adjustForElevation,
    gridCells: gridCells,
    blendCells: blendCells,
    modelLocation: modelLocation,
    calibrate: calibrate,
    recommend: recommend,
    fromNasaPower: fromNasaPower
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EMC = api;
})(this);
