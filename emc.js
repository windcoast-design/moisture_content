/*
 * Moisture content model for furniture.
 *
 * Pure functions only (no network, no page code), so they can be tested in Node:
 *   node test/emc.test.js
 *
 * How the number is worked out
 * ----------------------------
 * 1. For each calendar month we take the location's average outdoor temperature
 *    and dew point (10 years of data, adjusted to the town's elevation).
 * 2. We estimate the conditions INSIDE a home there: heated to 21 °C when it is
 *    cold out, cooled to 24 °C when it is hot, with the outdoor moisture plus the
 *    extra moisture people add indoors (cooking, showers, breathing).
 * 3. From indoor temperature and humidity we get the wood's equilibrium moisture
 *    content (EMC) for that month, using the Hailwood-Horrobin equation from the
 *    USDA Forest Products Laboratory Wood Handbook.
 * 4. The 12 monthly values are averaged. That average is compared with the same
 *    calculation for our reference location (Victoria, Vancouver Island), whose
 *    range we know from experience is 10-13 %. The difference shifts the range.
 */
(function (root) {
  'use strict';

  // ---- Settings you can tune -------------------------------------------------
  var SETTINGS = {
    // The range we know works, and the place it works for.
    reference: {
      label: 'Vancouver Island (Victoria, BC)',
      latitude: 48.4359,
      longitude: -123.35155,
      elevation: 18,
      low: 10,
      high: 13
    },
    bandWidth: 3,          // width of the range given to sales staff, in % points
    heatTo: 21,            // °C, homes are heated to at least this
    coolTo: 24,            // °C, homes are air conditioned to at most this
    acMaxRH: 0.55,         // air conditioning keeps indoor humidity below this
    // Moisture added indoors, in hPa of vapour pressure, when it is 0 °C or
    // colder outside. Falls to nothing at 20 °C outside (ISO 13788 dwellings).
    indoorMoistureHpa: 5.4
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
    var inTemp = Math.min(Math.max(outTempC, s.heatTo), s.coolTo);
    var share = Math.min(Math.max(1 - outTempC / 20, 0), 1);
    vapour += s.indoorMoistureHpa * share;
    var rh = vapour / satVapourPressure(inTemp);
    if (outTempC > s.coolTo) rh = Math.min(rh, s.acMaxRH);
    return { tempC: inTemp, rh: Math.min(rh, 0.95) };
  }

  // monthly: array of 12 { tempC, dewPointC } outdoor averages.
  function modelLocation(monthly, s) {
    s = s || SETTINGS;
    var months = monthly.map(function (m) {
      var outRH = Math.min(satVapourPressure(m.dewPointC) / satVapourPressure(m.tempC), 1);
      var inside = indoorConditions(m.tempC, m.dewPointC, s);
      return {
        outTempC: m.tempC,
        outRH: outRH,
        outEMC: emc(m.tempC, outRH),
        inTempC: inside.tempC,
        inRH: inside.rh,
        inEMC: emc(inside.tempC, inside.rh)
      };
    });
    var inside = months.map(function (m) { return m.inEMC; });
    return {
      months: months,
      meanEMC: avg(inside),
      minEMC: Math.min.apply(null, inside),
      maxEMC: Math.max.apply(null, inside)
    };
  }

  // Turn a location's model into the range given to sales staff, shifted from
  // the reference location's known-good range.
  function recommend(model, referenceModel, s) {
    s = s || SETTINGS;
    var refCentre = (s.reference.low + s.reference.high) / 2;
    var shift = refCentre - referenceModel.meanEMC;
    var centre = model.meanEMC + shift;
    var low = Math.max(Math.round(centre - s.bandWidth / 2), 3);
    return {
      low: low,
      high: low + s.bandWidth,
      centre: centre,
      seasonalLow: model.minEMC + shift,
      seasonalHigh: model.maxEMC + shift
    };
  }

  // Average daily rows into 12 calendar months.
  // dates: ['2015-01-01', ...]; temps and dews: daily °C (nulls allowed).
  function monthlyAverages(dates, temps, dews) {
    var sums = [];
    for (var i = 0; i < 12; i++) sums.push({ t: 0, v: 0, n: 0 });
    for (var d = 0; d < dates.length; d++) {
      if (temps[d] == null || dews[d] == null) continue;
      var m = parseInt(dates[d].slice(5, 7), 10) - 1;
      sums[m].t += temps[d];
      sums[m].v += satVapourPressure(dews[d]); // average vapour pressure, not dew point
      sums[m].n += 1;
    }
    return sums.map(function (s) {
      if (!s.n) throw new Error('Not enough climate data for this location.');
      return { tempC: s.t / s.n, dewPointC: dewPointFromVapour(s.v / s.n) };
    });
  }

  function dewPointFromVapour(hPa) {
    var g = Math.log(hPa / 6.112);
    return (243.12 * g) / (17.62 - g);
  }

  function avg(a) {
    return a.reduce(function (x, y) { return x + y; }, 0) / a.length;
  }

  var api = {
    SETTINGS: SETTINGS,
    satVapourPressure: satVapourPressure,
    emc: emc,
    indoorConditions: indoorConditions,
    modelLocation: modelLocation,
    recommend: recommend,
    monthlyAverages: monthlyAverages
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EMC = api;
})(this);
