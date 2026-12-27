import { INSIGHTS } from "./insights-data.js";
import { clamp } from "./util.js";
import { zonedParts } from "./time.js";

/**
 * Dollars per hour of dash time, from Matthew's Oct 12–Dec 13, 2026 dashes.
 *
 * The history picks which hours have enough dashes to talk about. The dollar
 * figure on the screen comes from the score (scoredPay below), because on
 * these dashes the score tracked pay per hour better than a lookup by clock
 * time did (MAE about $6.0 against $7.5; the $6.0 is partly in-sample).
 *
 * Each dash contributes pay / dash minutes. Dashes that started near the
 * clock time count more (Gaussian, 80 minutes). The same weekday counts more
 * than another weekday or weekend day, and a weekend day counts more than a
 * weekday when the target is a weekend. A longer dash counts a bit more,
 * because a 20-minute rate is noisier than a two-hour rate.
 *
 * Weeks are not weighted. Pay ran lower after about Nov 9, and that was
 * Matthew's pace, not a market change, so those dashes stay in the pool at
 * the same strength as October.
 *
 * offers.csv has no clock time on each offer. The dash pay already includes
 * those offers, so they are not a second estimate.
 *
 * Tuple: [date, start, pay, dashMin, dow] with dow 0 = Sunday.
 */
const RAW = [
  ["2026-11-02", "08:43", 52.6, 101, 1],
  ["2026-11-02", "13:26", 61.4, 110, 1],
  ["2026-11-03", "08:54", 48.1, 100, 2],
  ["2026-11-03", "14:53", 90.81, 110, 2],
  ["2026-11-04", "08:49", 42.8, 103, 3],
  ["2026-11-04", "18:49", 102.3, 178, 3],
  ["2026-11-05", "08:47", 75.6, 137, 4],
  ["2026-11-05", "13:08", 30.7, 51, 4],
  ["2026-11-05", "18:04", 107.35, 184, 4],
  ["2026-11-06", "08:49", 98.56, 160, 5],
  ["2026-11-06", "19:12", 85.03, 112, 5],
  ["2026-11-07", "08:11", 119.74, 187, 6],
  ["2026-11-07", "18:37", 99.45, 131, 6],
  ["2026-11-08", "08:51", 85.8, 126, 0],
  ["2026-11-08", "11:03", 44.8, 64, 0],
  ["2026-11-08", "17:24", 121.5, 182, 0],
  ["2026-11-09", "08:56", 60.45, 120, 1],
  ["2026-11-09", "15:28", 36.84, 80, 1],
  ["2026-11-10", "08:29", 53.25, 87, 2],
  ["2026-11-10", "09:57", 15.75, 66, 2],
  ["2026-11-10", "15:50", 158.73, 268, 2],
  ["2026-11-11", "08:29", 49.55, 153, 3],
  ["2026-11-11", "14:32", 121.75, 278, 3],
  ["2026-11-12", "08:12", 80.55, 142, 4],
  ["2026-11-12", "17:39", 99.8, 136, 4],
  ["2026-11-12", "19:57", 19.15, 21, 4],
  ["2026-11-13", "11:51", 89.57, 127, 5],
  ["2026-11-14", "08:25", 80.01, 159, 6],
  ["2026-11-14", "16:08", 82.89, 168, 6],
  ["2026-11-15", "08:22", 52.7, 113, 0],
  ["2026-11-15", "16:09", 54.75, 84, 0],
  ["2026-11-16", "09:58", 29.85, 107, 1],
  ["2026-11-17", "08:04", 45.3, 137, 2],
  ["2026-11-18", "17:02", 74, 138, 3],
  ["2026-11-19", "08:54", 24.35, 70, 4],
  ["2026-11-19", "17:09", 53.25, 79, 4],
  ["2026-11-20", "08:15", 64.7, 120, 5],
  ["2026-11-20", "12:58", 24.45, 57, 5],
  ["2026-11-21", "08:15", 70.8, 118, 6],
  ["2026-11-21", "16:12", 57.8, 109, 6],
  ["2026-11-22", "08:19", 84.4, 114, 0],
  ["2026-11-22", "14:14", 71.64, 134, 0],
  ["2026-11-23", "08:47", 35.45, 79, 1],
  ["2026-11-24", "08:34", 28.3, 92, 2],
  ["2026-11-25", "08:38", 37.75, 93, 3],
  ["2026-11-28", "08:13", 49.6, 140, 6],
  ["2026-11-29", "08:14", 40.5, 110, 0],
  ["2026-11-30", "08:31", 46.8, 110, 1],
  ["2026-12-01", "08:18", 45.35, 95, 2],
  ["2026-12-01", "17:26", 28.3, 67, 2],
  ["2026-12-02", "08:25", 42.7, 102, 3],
  ["2026-12-02", "12:07", 42.25, 65, 3],
  ["2026-12-03", "08:21", 46.15, 87, 4],
  ["2026-12-04", "08:10", 49.6, 99, 5],
  ["2026-12-05", "08:26", 83.05, 131, 6],
  ["2026-12-05", "14:44", 63.15, 133, 6],
  ["2026-12-06", "08:57", 47.79, 80, 0],
  ["2026-12-06", "16:34", 60.55, 81, 0],
  ["2026-10-26", "15:45", 58.45, 107, 1],
  ["2026-10-27", "08:47", 47.8, 118, 2],
  ["2026-10-27", "17:23", 84.8, 124, 2],
  ["2026-10-28", "08:49", 40.25, 123, 3],
  ["2026-10-29", "08:54", 35.65, 60, 4],
  ["2026-10-29", "18:45", 72.08, 94, 4],
  ["2026-10-30", "08:50", 59.9, 98, 5],
  ["2026-10-30", "15:29", 59.3, 84, 5],
  ["2026-10-31", "08:52", 61.1, 128, 6],
  ["2026-10-31", "14:49", 52.53, 120, 6],
  ["2026-11-01", "08:47", 53.3, 91, 0],
  ["2026-11-01", "14:50", 65.6, 103, 0],
  ["2026-10-19", "11:42", 36.05, 86, 1],
  ["2026-10-19", "20:50", 32.85, 78, 1],
  ["2026-10-20", "11:29", 42.45, 106, 2],
  ["2026-10-20", "17:28", 40.85, 74, 2],
  ["2026-10-21", "08:33", 52.33, 68, 3],
  ["2026-10-21", "14:02", 20.45, 75, 3],
  ["2026-10-22", "10:12", 36.45, 72, 4],
  ["2026-10-22", "16:49", 42.2, 75, 4],
  ["2026-10-23", "08:43", 50.65, 79, 5],
  ["2026-10-23", "15:49", 79.8, 114, 5],
  ["2026-10-24", "08:48", 42.15, 58, 6],
  ["2026-10-24", "16:19", 77.62, 115, 6],
  ["2026-10-25", "08:46", 49.75, 84, 0],
  ["2026-10-25", "18:22", 46.75, 85, 0],
  ["2026-10-12", "13:56", 63.42, 146, 1],
  ["2026-10-14", "09:07", 17.1, 20, 3],
  ["2026-10-14", "12:18", 16.45, 31, 3],
  ["2026-10-15", "15:07", 21.95, 59, 4],
  ["2026-10-15", "20:26", 58.95, 98, 4],
  ["2026-10-16", "13:02", 38.6, 61, 5],
  ["2026-10-16", "17:10", 64.52, 86, 5],
  ["2026-10-17", "15:18", 55.45, 85, 6],
  ["2026-10-18", "16:30", 35.81, 64, 0],
  ["2026-12-10", "08:33", 23, 104, 4],
  ["2026-12-10", "10:18", 32.9, 86, 4],
  ["2026-12-07", "09:05", 39.95, 74, 1],
  ["2026-12-08", "09:05", 31.8, 36, 2],
  ["2026-12-09", "08:36", 32.6, 98, 3],
  ["2026-12-12", "09:00", 32.6, 85, 6],
  ["2026-12-13", "08:59", 64.66, 117, 0],
  ["2026-12-13", "17:00", 86.55, 112, 0],
  ["2026-12-13", "18:55", 9.10, 10, 0],
  ["2026-12-19", "12:28", 46.95, 127, 6],
  ["2026-12-19", "18:30", 44.50, 73, 6],
  ["2026-12-20", "09:00", 28.35, 52, 0],
  ["2026-12-20", "13:20", 37.65, 76, 0],
  ["2026-12-20", "19:01", 51.55, 94, 0],
  ["2026-12-21", "08:57", 21.3, 63, 1],
  ["2026-12-21", "12:07", 41.1, 54, 1],
  ["2026-12-22", "08:59", 31.6, 54, 2],
  ["2026-12-22", "11:44", 38, 87, 2],
  ["2026-12-23", "08:58", 28.6, 60, 3],
  ["2026-12-23", "11:41", 57.8, 93, 3],
  ["2026-12-27", "08:59", 38.3, 55, 0],
];

/** Oldest and newest dash in the built-in history, for the About text. */
export function historySpan() {
  const dates = RAW.map((row) => row[0]).sort();
  return { first: dates[0], last: dates[dates.length - 1] };
}

/**
 * Pay per dash hour as a straight line in the score, fit on the 100 dashes
 * scored with this code (r 0.50, residual SD about $7.6). Scores outside
 * the range of those dashes are clamped, not extended.
 *
 * SCORE_FIT is the fallback. When insights.json / insights-data.js carries a
 * rebuilt scoreFit, that line is used instead.
 */
export const SCORE_FIT = { intercept: 11.5, slope: 0.42, band: 7, minScore: 34, maxScore: 90 };

/**
 * Semester dashes were mostly cherry-picked. Keep 76% of the fitted line so
 * Slow/Okay hours land near real Monday pay, and peak hours stay at or under
 * the old estimate. Rebuilds of scoreFit keep this factor in payFromScore.
 */
export const PAY_KEEP = 0.76;

let activeFit = { ...SCORE_FIT };

function finiteFit(fit) {
  if (!fit || typeof fit !== "object") return null;
  const intercept = Number(fit.intercept);
  const slope = Number(fit.slope);
  const band = Number(fit.band);
  const minScore = Number(fit.minScore);
  const maxScore = Number(fit.maxScore);
  if (![intercept, slope, band, minScore, maxScore].every(Number.isFinite)) return null;
  if (band < 0 || minScore > maxScore) return null;
  const next = { intercept, slope, band, minScore, maxScore };
  const n = Number(fit.n);
  if (Number.isFinite(n)) next.n = n;
  return next;
}

export function currentScoreFit() {
  return { ...activeFit };
}

/** Apply a rebuilt scoreFit. Invalid input leaves the current line in place. */
export function applyScoreFit(fit) {
  const next = finiteFit(fit);
  if (!next) return false;
  activeFit = next;
  return true;
}

export function resetScoreFit() {
  activeFit = { ...SCORE_FIT };
}

applyScoreFit(INSIGHTS?.scoreFit);

export function payFromScore(score) {
  const fit = activeFit;
  // Scores below the fitted floor still follow the same slope, so a 15 stays
  // cheaper than a 32. High scores stay capped at maxScore.
  const s = clamp(Number(score), 0, fit.maxScore);
  const raw = fit.intercept + fit.slope * s;
  const perHour = raw * PAY_KEEP;
  const band = fit.band * PAY_KEEP;
  return { perHour, low: perHour - band, high: perHour + band, band, rawPerHour: raw };
}

/**
 * Swap the dollar figure in a history estimate for the score-based one. Hours
 * with no dashes near them stay blank, since the line was only fit on hours
 * Matthew has dashed.
 */
export function scoredPay(est, score) {
  if (!est?.ok || score == null || !Number.isFinite(Number(score))) return est;
  return { ...est, ...payFromScore(score), floor: null, fromScore: true };
}

const SIGMA_MIN = 80;
const COUNT_AT = 0.15;
const THIN_EFF = 8;
const MATCH_MIN = 25;

const HISTORY = RAW.map(([date, start, pay, dashMin, dow]) => {
  const [hh, mm] = start.split(":").map(Number);
  return { date, startMin: hh * 60 + mm, pay, dashMin, dow, logged: false };
});

export function historyCount() {
  return HISTORY.length;
}

function weekend(dow) {
  return dow === 0 || dow === 6;
}

function dayWeight(target, dash) {
  if (target === dash) return 1;
  if (weekend(target) === weekend(dash)) return 0.58;
  return 0.2;
}

function durationWeight(min) {
  return Math.sqrt(Math.min(Math.max(min, 15), 160) / 90);
}

function minuteDelta(a, b) {
  const d = Math.abs(a - b);
  return Math.min(d, 1440 - d);
}

function weightedQuantile(items, p) {
  const rows = items.filter((row) => row.w > 0).sort((a, b) => a.value - b.value);
  if (!rows.length) return null;
  const total = rows.reduce((sum, row) => sum + row.w, 0);
  let acc = 0;
  const target = p * total;
  for (const row of rows) {
    acc += row.w;
    if (acc >= target) return row.value;
  }
  return rows[rows.length - 1].value;
}

export function dashesFromShifts(shifts) {
  const out = [];
  for (const shift of shifts || []) {
    const pay = Number(shift?.earnings);
    const start = shift?.start ? new Date(shift.start) : null;
    if (!start || Number.isNaN(start.getTime()) || !Number.isFinite(pay) || pay < 0) continue;
    const end = shift?.end ? new Date(shift.end) : null;
    let minutes = Number(shift.hours) > 0 ? Number(shift.hours) * 60 : null;
    if (!(minutes >= 15) && end && !Number.isNaN(end.getTime())) minutes = (end.getTime() - start.getTime()) / 60000;
    if (!(minutes >= 15) || minutes > 16 * 60) continue;
    const parts = zonedParts(start);
    out.push({
      date: parts.isoDate,
      startMin: parts.hour * 60 + parts.minute,
      pay,
      dashMin: minutes,
      dow: parts.dow,
      logged: true,
    });
  }
  return out;
}

export function poolFor(shifts) {
  const pool = HISTORY.map((row) => ({ ...row }));
  const used = new Set();
  for (const shift of dashesFromShifts(shifts)) {
    let match = -1;
    for (let i = 0; i < pool.length; i++) {
      if (used.has(i) || pool[i].logged) continue;
      if (pool[i].date !== shift.date) continue;
      const delta = Math.abs(pool[i].startMin - shift.startMin);
      if (delta <= MATCH_MIN) {
        match = i;
        break;
      }
    }
    if (match >= 0) {
      used.add(match);
      pool[match] = shift;
    } else {
      pool.push(shift);
    }
  }
  return pool;
}

export function estimatePay(dow, minute, shifts) {
  const targetMin = ((Math.round(minute) % 1440) + 1440) % 1440;
  const targetDow = ((dow % 7) + 7) % 7;
  const weighted = [];
  for (const row of poolFor(shifts)) {
    const tw = Math.exp(-0.5 * (minuteDelta(row.startMin, targetMin) / SIGMA_MIN) ** 2);
    const dw = dayWeight(targetDow, row.dow);
    if (tw * dw < COUNT_AT) continue;
    const w = tw * dw * durationWeight(row.dashMin);
    weighted.push({ ...row, w, rate: (row.pay / row.dashMin) * 60 });
  }
  if (!weighted.length) {
    return {
      ok: false,
      perHour: null,
      low: null,
      high: null,
      n: 0,
      nEff: 0,
      sameDow: 0,
      thin: true,
      borrowed: false,
      outingPay: null,
      outingMin: null,
      floor: null,
      dates: [],
    };
  }
  const sumW = weighted.reduce((sum, row) => sum + row.w, 0);
  const sumW2 = weighted.reduce((sum, row) => sum + row.w * row.w, 0);
  const nEff = sumW2 > 0 ? (sumW * sumW) / sumW2 : 0;
  const rates = weighted.map((row) => ({ value: row.rate, w: row.w }));
  const p10 = weightedQuantile(rates, 0.1);
  const p25 = weightedQuantile(rates, 0.25);
  const perHour = weightedQuantile(rates, 0.5);
  const p75 = weightedQuantile(rates, 0.75);
  const p90 = weightedQuantile(rates, 0.9);
  const thin = nEff < THIN_EFF || weighted.length < 6;
  const widen = thin ? clamp((THIN_EFF - Math.min(nEff, weighted.length)) / THIN_EFF, 0, 1) : 0;
  const low = p25 - widen * (p25 - p10);
  const high = p75 + widen * (p90 - p75);
  const sameDow = weighted.filter((row) => row.dow === targetDow).length;
  const floor = Math.min(...weighted.map((row) => row.rate));
  return {
    ok: true,
    perHour,
    low,
    high,
    floor,
    n: weighted.length,
    nEff,
    sameDow,
    thin,
    borrowed: !thin && sameDow < 4,
    outingPay: weightedQuantile(weighted.map((row) => ({ value: row.pay, w: row.w })), 0.5),
    outingMin: weightedQuantile(weighted.map((row) => ({ value: row.dashMin, w: row.w })), 0.5),
    dates: weighted.map((row) => row.date),
  };
}

export function payHours(dow, minute, count = 8, shifts) {
  const hours = [];
  const push = (day, min) => {
    const wrapped = ((min % 1440) + 1440) % 1440;
    const dayAdd = Math.floor(min / 1440);
    const nextDow = (((day + dayAdd) % 7) + 7) % 7;
    hours.push({ dow: nextDow, minute: wrapped, ...estimatePay(nextDow, wrapped, shifts) });
  };
  push(dow, minute);
  let top = minute % 60 === 0 ? minute + 60 : Math.ceil(minute / 60) * 60;
  while (hours.length < count) {
    const dayAdd = Math.floor(top / 1440);
    push(dow + dayAdd, top - dayAdd * 1440);
    top += 60;
  }
  return hours;
}

export function clockLabel(minute) {
  const h24 = Math.floor(minute / 60) % 24;
  const m = Math.round(minute % 60) % 60;
  const ap = h24 >= 12 ? "p" : "a";
  const h = h24 % 12 || 12;
  return m ? `${h}:${String(m).padStart(2, "0")}${ap}` : `${h}${ap}`;
}

export function dollars(n) {
  if (!Number.isFinite(n)) return "—";
  return `$${Math.round(n)}`;
}
