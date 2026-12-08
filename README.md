# moisture_content

Wood moisture tool: a simple web page that gives sales staff the moisture content range
furniture should be built to for the place it is going.

Type the **country**, **state/province** and **town or city**. The page shows a 3-point range
(for example Vancouver Island → **10–13 %**) plus a month-by-month breakdown.

## How the number is worked out

1. Looks up the town and its elevation (Open-Meteo geocoding).
2. Pulls 10 years (2015–2024) of daily temperature and dew point for that spot, adjusted to the
   town's elevation (Open-Meteo historical weather, ERA5).
3. For each month, estimates conditions inside a home: heated to 21 °C, air conditioned to 24 °C,
   plus normal indoor moisture.
4. Converts to wood equilibrium moisture content with the Hailwood-Horrobin equation from the
   USDA *Wood Handbook*.
5. Calibrates against our reference: Vancouver Island (Victoria) = 10–13 %. Every other place is
   shifted from that by how much drier or damper its climate is.

The settings (reference place and range, band width, heating/cooling temperatures) are at the
top of `emc.js`.

## Files

- `index.html`: the page (open it in a browser, or host it, e.g. on GitHub Pages)
- `emc.js`: the calculation
- `test/emc.test.js`: checks, run with `node test/emc.test.js`

Climate data © Open-Meteo, CC BY 4.0. Open-Meteo's free service is for non-commercial use;
business use needs one of their paid API plans.
