/**
 * Rebuild the glance-screen insights from Matthew's dash CSVs.
 *
 *   node scripts/build-insights.mjs           # cached hourly weather
 *   node scripts/build-insights.mjs --fetch   # refresh the Open-Meteo archive
 *
 * Weather is the free archive at 39.96, -75.20 (Philadelphia), joined on the
 * dash's start hour in America/New_York. A card is written only when a
 * pre-specified slice clears js/insight-gate.js. Weather is tested after
 * removing the time-of-day pattern; a raw hot/cold gap that is really just
 * "mornings are cold" does not become a line.
 *
 * The same run scores every dash with Walnut's scoreAt and refits the
 * score-to-$/hr line written as scoreFit in data/insights.json.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { academic } from "../js/academic.js";
import { passesGate } from "../js/insight-gate.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { scoreAt } from "../js/score.js";
import { zonedTimeToUtc } from "../js/time.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const playbook = join(root, "data", "playbook");
const cachePath = join(playbook, "weather.json");
const LAT = 39.96;
const LON = -75.2;
const ITERS = 10000;
const SEED = 20261214;

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cur);
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      if (cur.length || row.length) {
        row.push(cur);
        rows.push(row);
      }
      row = [];
      cur = "";
    } else cur += c;
  }
  if (cur.length || row.length) {
    row.push(cur);
    rows.push(row);
  }
  const [head, ...body] = rows.filter((r) => r.some((cell) => cell !== ""));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

function readCsv(name) {
  return parseCsv(readFileSync(join(playbook, name), "utf8"));
}

function mean(xs) {
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}

function finiteValues(xs) {
  return xs.filter((n) => Number.isFinite(n));
}

function meanFinite(xs) {
  const vals = finiteValues(xs);
  return vals.length ? mean(vals) : null;
}

/** Blank active_min stays missing. Number("") is 0 and would make $/active-hr infinite. */
function optionalMinutes(value) {
  if (value == null || String(value).trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function pooled(rows) {
  const minutes = rows.reduce((s, r) => s + r.dash, 0);
  return rows.reduce((s, r) => s + r.pay, 0) / minutes * 60;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function permP(slice, rest) {
  if (slice.length < 2 || rest.length < 2) return 1;
  const all = slice.concat(rest);
  const n = slice.length;
  const obs = Math.abs(mean(slice) - mean(rest));
  const rand = rng(SEED);
  const idx = all.map((_, i) => i);
  let ge = 0;
  for (let k = 0; k < ITERS; k++) {
    for (let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < n; i++) s1 += all[idx[i]];
    for (let i = n; i < all.length; i++) s2 += all[idx[i]];
    const diff = Math.abs(s1 / n - s2 / (all.length - n));
    if (diff >= obs - 1e-9) ge++;
  }
  return (ge + 1) / (ITERS + 1);
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function dollars(n) {
  return `$${Math.round(n)}`;
}

function emptyWeather() {
  return {
    latitude: LAT,
    longitude: LON,
    timezone: "America/New_York",
    hourly: {
      time: [],
      temperature_2m: [],
      precipitation: [],
      snowfall: [],
      wind_speed_10m: [],
      weather_code: [],
    },
  };
}

function cacheCovers(weather, start, end) {
  const times = weather?.hourly?.time;
  if (!times?.length) return false;
  const first = String(times[0]).slice(0, 10);
  const last = String(times[times.length - 1]).slice(0, 10);
  return first <= start && last >= end;
}

function slimWeather(data) {
  return {
    latitude: LAT,
    longitude: LON,
    timezone: "America/New_York",
    hourly_units: data.hourly_units,
    hourly: data.hourly,
  };
}

async function fetchArchive(start, end) {
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${LAT}&longitude=${LON}&start_date=${start}&end_date=${end}&hourly=temperature_2m,precipitation,snowfall,wind_speed_10m,weather_code&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=America%2FNew_York`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  return slimWeather(await res.json());
}

async function loadWeather() {
  const dashes = readCsv("dashes.csv");
  const dates = dashes.map((d) => d.date).sort();
  const start = dates[0];
  const end = dates[dates.length - 1];
  let cached = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, "utf8")) : null;
  const needFetch = process.argv.includes("--fetch") || !cached || !cacheCovers(cached, start, end);
  if (needFetch) {
    try {
      cached = await fetchArchive(start, end);
      writeFileSync(cachePath, JSON.stringify(cached));
    } catch (err) {
      const why = err?.message || "failed";
      if (!cached) {
        console.warn(`Weather fetch failed (${why}); continuing without archive weather`);
        return emptyWeather();
      }
      console.warn(`Weather fetch failed (${why}); using cached weather`);
    }
  }
  return cached;
}

function weatherHoursFromArchive(weather) {
  const hours = {};
  const h = weather?.hourly || {};
  (h.time || []).forEach((stamp, i) => {
    const key = String(stamp).slice(0, 13);
    const code = Number(h.weather_code?.[i]);
    const precip = Number(h.precipitation?.[i]) || 0;
    const snow = Number(h.snowfall?.[i]) || 0;
    const rainy = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95 && code <= 99);
    const snowy = (code >= 71 && code <= 77) || (code >= 85 && code <= 86);
    hours[key] = {
      tempF: Number(h.temperature_2m?.[i]),
      pop: precip > 0.01 ? 60 : 0,
      precipIn: precip,
      snowIn: snow,
      windMph: Number(h.wind_speed_10m?.[i]),
      gustMph: Number(h.wind_speed_10m?.[i]),
      rain: Boolean(rainy || precip > 0.01),
      snow: Boolean(snowy || snow > 0.01),
      ice: [56, 57, 66, 67].includes(code),
      text: "",
      rainSource: "measured",
    };
  });
  return hours;
}

function readSnapshot() {
  try {
    return JSON.parse(readFileSync(join(root, "data", "snapshot.json"), "utf8"));
  } catch {
    return {};
  }
}

function overlaySnapshotHours(hours, snapshot) {
  for (const [key, wx] of Object.entries(snapshot?.weatherHours || {})) {
    if (hours[key] || !wx || !Number.isFinite(Number(wx.tempF))) continue;
    hours[key] = wx;
  }
  return hours;
}

function insightHourFromScoreWx(wx) {
  if (!wx || !Number.isFinite(Number(wx.tempF))) return null;
  return {
    temp: Number(wx.tempF),
    precip: Number(wx.precipIn) || 0,
    snow: Number(wx.snowIn) || 0,
    wind: Number(wx.windMph) || 0,
    code: wx.rain ? 61 : wx.snow ? 71 : 0,
  };
}

function scoreDash(dash, ctx) {
  const [y, m, day] = dash.date.split("-").map(Number);
  const [hh, mi] = dash.start.split(":").map(Number);
  const at = zonedTimeToUtc(y, m, day, hh, mi);
  return scoreAt(at, ctx);
}

function fitScore(points) {
  const n = points.length;
  if (n < 3) return null;
  const mx = mean(points.map((p) => p.score));
  const my = mean(points.map((p) => p.rate));
  let num = 0;
  let den = 0;
  for (const p of points) {
    num += (p.score - mx) * (p.rate - my);
    den += (p.score - mx) ** 2;
  }
  if (!(den > 0)) return null;
  const slope = num / den;
  const intercept = my - slope * mx;
  const resid = points.map((p) => p.rate - (intercept + slope * p.score));
  const sd = Math.sqrt(resid.reduce((s, e) => s + e * e, 0) / (n - 2));
  const scores = points.map((p) => p.score);
  return {
    intercept: Math.round(intercept * 10) / 10,
    slope: Math.round(slope * 100) / 100,
    band: Math.max(1, Math.round(sd)),
    minScore: Math.round(Math.min(...scores)),
    maxScore: Math.round(Math.max(...scores)),
    n,
  };
}

function wetHour(w) {
  const code = w.code;
  const rainy = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95 && code <= 99);
  const snowy = (code >= 71 && code <= 77) || (code >= 85 && code <= 86);
  return w.precip >= 0.01 || w.snow > 0 || rainy || snowy;
}

function hourOf(hm) {
  return Number(hm.slice(0, 2));
}

function minuteOf(hm) {
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + m;
}

function daypart(hour) {
  if (hour >= 5 && hour < 10) return "morning";
  if (hour >= 10 && hour < 14) return "lunch";
  if (hour >= 14 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "dinner";
  if (hour >= 21 || hour < 2) return "late";
  return "overnight";
}

function stat(slice, rest) {
  const diff = mean(slice.map((r) => r.dashHr)) - mean(rest.map((r) => r.dashHr));
  const pooledDiff = pooled(slice) - pooled(rest);
  const p = permP(slice.map((r) => r.dashHr), rest.map((r) => r.dashHr));
  const long = slice.filter((r) => r.dash >= 30);
  const longRest = rest.filter((r) => r.dash >= 30);
  const longDiff = long.length && longRest.length
    ? mean(long.map((r) => r.dashHr)) - mean(longRest.map((r) => r.dashHr))
    : 0;
  const base = {
    n: slice.length,
    mean: round2(mean(slice.map((r) => r.dashHr))),
    pooled: round2(pooled(slice)),
    diff: round2(diff),
    pooledDiff: round2(pooledDiff),
    p: round4(p),
    longN: long.length,
    longDiff: round2(longDiff),
  };
  const gate = passesGate({ n: base.n, diff, p, pooledDiff });
  const robust = long.length >= 8 && Math.sign(longDiff) === Math.sign(diff) && Math.abs(longDiff) >= 4;
  return { ...base, gate: gate && robust, gateOnly: gate, robust };
}

function contrast(rows, pred) {
  return stat(rows.filter(pred), rows.filter((r) => !pred(r)));
}

function hourCounts(slice, hours) {
  const out = {};
  for (const h of hours) out[String(h)] = slice.filter((r) => r.hour === h).length;
  return out;
}

function waitingWord(slice, rest, dashDiff) {
  const sliceUtil = finiteValues(slice.map((r) => r.util));
  const restUtil = finiteValues(rest.map((r) => r.util));
  const sliceAct = finiteValues(slice.map((r) => r.actHr));
  const restAct = finiteValues(rest.map((r) => r.actHr));
  const utilDiff = meanFinite(sliceUtil) - meanFinite(restUtil);
  const utilP = permP(sliceUtil, restUtil);
  const actDiff = meanFinite(sliceAct) - meanFinite(restAct);
  const actP = permP(sliceAct, restAct);
  if (!(utilP < 0.05 && Math.abs(utilDiff) >= 0.1)) return null;
  if (actP < 0.05 && Math.sign(actDiff) === Math.sign(dashDiff) && Math.abs(actDiff) >= 5) return null;
  return utilDiff > 0 ? "less" : "more";
}

function cardFrom(id, label, hours, dow, slice, rest, rows) {
  const s = stat(slice, rest);
  if (!s.gate) return { card: null, audit: { id, ...s, shown: false } };
  const dir = s.diff > 0 ? "over" : "under";
  const heat = s.diff > 0 ? `${label} run hotter` : `${label} run cooler`;
  const wait = waitingWord(slice, rest, s.diff);
  const detail = `${s.n} dashes · ${dollars(Math.abs(s.pooledDiff))} ${dir} your other hours`;
  return {
    card: {
      id,
      dow,
      hours,
      specificity: (dow ? 1 : 0) + 1,
      headline: `${heat} · about ${dollars(s.pooled)}/dash hr`,
      detail,
      n: s.n,
      mean: s.mean,
      pooled: s.pooled,
      diff: s.diff,
      pooledDiff: s.pooledDiff,
      p: s.p,
      hourN: hourCounts(slice, hours),
      waiting: wait,
    },
    audit: { id, ...s, shown: true, label, waiting: wait },
  };
}

function itemCount(text) {
  const m = String(text).match(/(\d+)\s*items?/i);
  return m ? Number(m[1]) : null;
}

const weather = await loadWeather();
const snapshot = readSnapshot();
const scoreHours = overlaySnapshotHours(weatherHoursFromArchive(weather), snapshot);
const byHour = new Map();
(weather.hourly?.time || []).forEach((stamp, i) => {
  byHour.set(String(stamp).slice(0, 13), {
    temp: weather.hourly.temperature_2m[i],
    precip: weather.hourly.precipitation[i],
    snow: weather.hourly.snowfall[i],
    wind: weather.hourly.wind_speed_10m[i],
    code: weather.hourly.weather_code[i],
  });
});
for (const [key, wx] of Object.entries(scoreHours)) {
  if (byHour.has(key)) continue;
  const hour = insightHourFromScoreWx(wx);
  if (hour) byHour.set(key, hour);
}

const dashCsv = readCsv("dashes.csv");
const scoredJoin = new Map(
  readCsv("scored-dashes.csv").map((s) => [`${s.date}T${s.start}`, s]),
);
const scoreCtx = {
  academic,
  events: snapshot.events || [],
  games: snapshot.games || [],
  holidays: snapshot.holidays || [],
  headlines: [],
  learning: EMPTY_LEARNING,
  weatherHours: scoreHours,
  cvsLogs: [],
};

const rows = dashCsv.map((d) => {
  const hour = hourOf(d.start);
  const w = byHour.get(`${d.date}T${String(hour).padStart(2, "0")}`) || null;
  const pay = Number(d.pay);
  const dash = Number(d.dash_min);
  const active = optionalMinutes(d.active_min);
  const joined = scoredJoin.get(`${d.date}T${d.start}`);
  let score = null;
  try {
    score = scoreDash(d, scoreCtx).score;
  } catch {
    score = joined && joined.score !== "" ? Number(joined.score) : null;
  }
  if (!Number.isFinite(score) && joined && joined.score !== "") score = Number(joined.score);
  return {
    date: d.date,
    dow: d.dow,
    dowN: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(d.dow),
    start: d.start,
    hour,
    minute: minuteOf(d.start),
    part: daypart(hour),
    pay,
    deliveries: Number(d.deliveries) || 0,
    dash,
    active,
    tasks: Number(d.tasks),
    dashHr: (pay / dash) * 60,
    actHr: active == null ? null : (pay / active) * 60,
    util: active == null ? null : active / dash,
    temp: w ? w.temp : null,
    wind: w ? w.wind : null,
    wet: w ? wetHour(w) : false,
    cold: w ? w.temp < 45 : false,
    hasWeather: Boolean(w),
    weekend: d.dow === "Sat" || d.dow === "Sun",
    score,
  };
});

const scored = readCsv("scored-dashes.csv");
const tempGaps = [];
for (const s of scored) {
  const hit = rows.find((r) => r.date === s.date && r.start === s.start);
  if (!hit || !hit.hasWeather || s.tempF === "") continue;
  tempGaps.push(Math.abs(hit.temp - Number(s.tempF)));
}
const tempMae = tempGaps.length ? mean(tempGaps) : null;
if (tempGaps.length && tempMae > 8) {
  throw new Error(`Weather join looks wrong (matched ${tempGaps.length}, mae ${tempMae})`);
}
if (!tempGaps.length) {
  console.warn("Weather join skipped; no scored dashes had archive weather");
}

const weatherRows = rows.filter((r) => r.hasWeather);

const partMean = {};
for (const part of ["morning", "lunch", "afternoon", "dinner", "late", "overnight"]) {
  const slice = rows.filter((r) => r.part === part);
  if (slice.length) partMean[part] = mean(slice.map((r) => r.dashHr));
}
for (const r of rows) r.resid = r.dashHr - partMean[r.part];

const audit = [];
const cards = [];

function consider(id, label, hours, dow, pred) {
  const slice = rows.filter(pred);
  const rest = rows.filter((r) => !pred(r));
  const built = cardFrom(id, label, hours, dow, slice, rest, rows);
  audit.push(built.audit);
  if (built.card) cards.push(built.card);
  return built;
}

const dinnerHours = [17, 18, 19, 20];
const morningHours = [5, 6, 7, 8, 9];
const weekday = [1, 2, 3, 4, 5];

consider("dinner", "Dinners", dinnerHours, null, (r) => r.part === "dinner");
consider(
  "weekday-morning",
  "Weekday mornings",
  morningHours,
  weekday,
  (r) => !r.weekend && r.part === "morning",
);
consider(
  "weekend-morning",
  "Weekend mornings",
  morningHours,
  [0, 6],
  (r) => r.weekend && r.part === "morning",
);
consider("afternoon", "Afternoons", [14, 15, 16], null, (r) => r.part === "afternoon");
consider("lunch", "Lunch", [10, 11, 12, 13], null, (r) => r.part === "lunch");
consider(
  "friday-dinner",
  "Friday dinner",
  dinnerHours,
  [5],
  (r) => r.dow === "Fri" && r.part === "dinner",
);
consider(
  "friday-morning",
  "Friday mornings",
  morningHours,
  [5],
  (r) => r.dow === "Fri" && r.part === "morning",
);
consider(
  "late-morning-start",
  "Starts after 9:15",
  [9, 10, 11],
  null,
  (r) => r.hour < 12 && r.minute > 9 * 60 + 15,
);

function residContrast(id, pred) {
  const slice = weatherRows.filter(pred);
  const rest = weatherRows.filter((r) => !pred(r));
  const diff = mean(slice.map((r) => r.resid)) - mean(rest.map((r) => r.resid));
  const p = permP(slice.map((r) => r.resid), rest.map((r) => r.resid));
  const entry = {
    id,
    n: slice.length,
    diff: round2(diff),
    p: round4(p),
    shown: false,
    reason: "time-of-day adjusted",
  };
  // A weather line has to clear the same bar on the residual, with a real dollar gap.
  entry.wouldPass = passesGate({ n: slice.length, diff, p, pooledDiff: diff });
  if (entry.wouldPass) entry.reason = "adjusted effect cleared the bar";
  audit.push(entry);
  return entry;
}

const coldAdj = residContrast("cold-adjusted", (r) => r.cold);
const wetAdj = residContrast("wet-adjusted", (r) => r.wet);
audit.push({
  id: "wind",
  n: weatherRows.filter((r) => r.wind >= 12).length,
  shown: false,
  reason: "fewer than 8 dashes started in a 12 mph wind",
});
audit.push({
  id: "cold-vs-not-raw",
  ...contrast(weatherRows, (r) => r.cold),
  shown: false,
  reason: "raw cold gap is mostly the morning pattern; see cold-adjusted",
});
audit.push({
  id: "wet-vs-dry-raw",
  ...contrast(weatherRows, (r) => r.wet),
  shown: false,
  reason: "rain does not clear the bar",
});

if (coldAdj.wouldPass || wetAdj.wouldPass) {
  throw new Error("A weather effect cleared the bar; add an explicit card before shipping");
}

const mornings = rows.filter((r) => r.part === "morning");
const withTasks = mornings.filter((r) => r.tasks > 0).length;
const under15 = mornings.filter((r) => r.dashHr < 15).length;
audit.push({
  id: "morning-tasks",
  n: mornings.length,
  withTasks,
  under15,
  shown: false,
  reason: "task rate is high, but mornings did go under $15, and the CVS window is already on the score",
});

const offers = readCsv("offers.csv");
const sup = offers.filter((o) => /supremo/i.test(o.store_text));
const otherOffers = offers.filter((o) => !/supremo/i.test(o.store_text));
audit.push({
  id: "supremo",
  n: sup.length,
  meanPay: sup.length ? round2(mean(sup.map((o) => Number(o.offer_pay)))) : null,
  otherMeanPay: round2(mean(otherOffers.map((o) => Number(o.offer_pay)))),
  shown: false,
  reason: "too few Supremo offers, and their pay is not lower than other offers",
});

const declined = readCsv("declined-offers.csv");
const items = declined.map((d) => itemCount(d.items_units)).filter((n) => n != null);
audit.push({
  id: "shop-size",
  n: declined.length,
  itemCounts: items,
  shown: false,
  reason: "eight declined offers, both under and over 12 items, is not a rule",
});

const sun = rows.filter((r) => r.dow === "Sun");
audit.push({
  id: "sunday",
  ...contrast(rows, (r) => r.dow === "Sun"),
  shown: false,
  reason: "a whole-Sunday average would overclaim Sunday morning, which is ordinary",
});
audit.push({
  id: "best-sunday-note",
  shown: false,
  reason: "Dec 13 5:00pm is $46/dash hr, but the 10-minute dash after it rates higher and one evening is not a pattern",
  n: sun.length,
});

const dates = rows.map((r) => r.date).sort();
const fitPoints = rows
  .filter((r) => Number.isFinite(r.score) && r.dash > 0)
  .map((r) => ({ score: r.score, rate: r.dashHr }));
const scoreFit = fitScore(fitPoints);
function percentile(values, p) {
  const xs = values.filter((n) => Number.isFinite(n)).slice().sort((a, b) => a - b);
  if (!xs.length) return null;
  const i = (xs.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.min(xs.length - 1, lo + 1);
  return xs[lo] * (1 - (i - lo)) + xs[hi] * (i - lo);
}
const deliveryPays = rows.filter((r) => r.deliveries > 0).map((r) => r.pay / r.deliveries);
const deliveryCount = rows.reduce((sum, r) => sum + r.deliveries, 0);
const deliveryPay = rows.reduce((sum, r) => sum + r.pay, 0);
const deliveryStats = {
  avgPay: round2(deliveryCount ? deliveryPay / deliveryCount : 9.92),
  lowPay: round2(percentile(deliveryPays, 0.25) ?? 8.21),
  highPay: round2(percentile(deliveryPays, 0.75) ?? 12.6),
  deliveries: deliveryCount,
  dashes: rows.length,
};
const payload = {
  generatedFrom: { dashes: rows.length, first: dates[0], last: dates[dates.length - 1] },
  baseline: {
    n: rows.length,
    dashHr: round2(mean(rows.map((r) => r.dashHr))),
    pooled: round2(pooled(rows)),
    activeHr: round2(meanFinite(rows.map((r) => r.actHr))),
    activeN: rows.filter((r) => Number.isFinite(r.actHr)).length,
  },
  weatherJoin: {
    source: "open-meteo-archive",
    latitude: LAT,
    longitude: LON,
    scoredMatches: tempGaps.length,
    tempMaeF: tempMae == null ? null : round2(tempMae),
    missing: rows.filter((r) => !r.hasWeather).length,
  },
  scoreFit,
  deliveryStats,
  payKeep: 0.76,
  cards,
  audit,
};

const client = { cards, scoreFit, deliveryStats, payKeep: 0.76 };
writeFileSync(join(root, "data", "insights.json"), `${JSON.stringify(payload, null, 2)}\n`);
writeFileSync(
  join(root, "js", "insights-data.js"),
  `// Generated by scripts/build-insights.mjs. Do not edit by hand.\nexport const INSIGHTS = ${JSON.stringify(client, null, 2)};\n`,
);

const shown = cards.map((c) => c.id).join(", ") || "(none)";
console.log(`Wrote ${cards.length} card(s): ${shown}`);
if (tempMae == null) console.log("Weather join mae n/a");
else console.log(`Weather join mae ${round2(tempMae)}°F on ${tempGaps.length} scored dashes`);
if (scoreFit) {
  console.log(
    `Score fit n=${scoreFit.n} intercept ${scoreFit.intercept} slope ${scoreFit.slope} band ${scoreFit.band} scores ${scoreFit.minScore}–${scoreFit.maxScore}`,
  );
} else {
  console.warn("Score fit skipped; not enough scored dashes");
}
