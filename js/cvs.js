import { zonedParts, zonedTimeToUtc } from "./time.js";
import { clamp } from "./util.js";

/** Matthew's report, Dec 10, 2026: CVS photo tasks, 9:00–9:50 AM. */
export const CVS_PAY = 10.8;
export const CVS_PRIOR_TASKS = 2.5;
export const CVS_PRIOR_N = 4;
export const CVS_STORES = 3;

export function inCvsWindow(parts) {
  return parts?.hour === 9 && parts.minute <= 50;
}

/**
 * A time inside 9:00–9:50 when [start, end) covers more than a minute of that window.
 * Planner slots that start at 8:52 still include 9:00–9:50, so they score from the overlap.
 */
export function cvsOverlapSample(start, end) {
  if (!(start instanceof Date) || !(end instanceof Date)) return null;
  const parts = zonedParts(start);
  const windowStart = zonedTimeToUtc(parts.year, parts.month, parts.day, 9, 0);
  const windowEnd = zonedTimeToUtc(parts.year, parts.month, parts.day, 9, 51);
  const from = Math.max(start.getTime(), windowStart.getTime());
  const to = Math.min(end.getTime(), windowEnd.getTime());
  if (to - from <= 60_000) return null;
  return new Date(from);
}

export function showCvsLogger(parts) {
  return parts?.hour === 9 || parts?.hour === 10;
}

/** Now-screen CVS panel: the 9:00–9:50 window, the hour before it, and the logging hour after. */
export function showCvsPanel(parts) {
  if (!parts) return false;
  if (showCvsLogger(parts)) return true;
  return parts.hour === 8 && parts.minute >= 15;
}

export function expectedCvsTasks(logs) {
  const rows = (logs || []).filter((row) => Number.isFinite(row?.count));
  const n = rows.length;
  const sum = rows.reduce((sum, row) => sum + clamp(row.count, 0, CVS_STORES), 0);
  return (CVS_PRIOR_N * CVS_PRIOR_TASKS + sum) / (CVS_PRIOR_N + n);
}

export function cvsPointsForTasks(tasks) {
  return clamp(Math.round(tasks * 10.4), 0, 36);
}

export function cvsRange(tasks) {
  const lowN = tasks >= 2.2 ? 2 : Math.max(0, Math.floor(tasks));
  const highN = tasks >= 2.2 ? 3 : Math.min(CVS_STORES, Math.max(lowN, Math.ceil(tasks)));
  const lowPay = Math.round(lowN * CVS_PAY);
  const highPay = Math.round(highN * CVS_PAY);
  return { lowN, highN, lowPay, highPay };
}

export function cvsAssessment(parts, logs) {
  const tasks = expectedCvsTasks(logs);
  const range = cvsRange(tasks);
  const active = inCvsWindow(parts);
  const points = active ? cvsPointsForTasks(tasks) : 0;
  const money =
    range.lowPay === range.highPay ? `about $${range.lowPay}` : `about $${range.lowPay}–$${range.highPay}`;
  const tasksLabel =
    range.lowN === range.highN ? `${range.lowN} task${range.lowN === 1 ? "" : "s"}` : `${range.lowN}–${range.highN} tasks`;
  const line = `${money.charAt(0).toUpperCase()}${money.slice(1)} from ${tasksLabel} at $10.80.`;
  const detail =
    "From your own report. You are usually selected for CVS photo tasks at the stores near 40th & Walnut, often all 3, and it has been a long time since none. This is only 9:00–9:50. It is not a guarantee, and it does not count after 9:50.";
  return { active, points, tasks, ...range, line, detail, logged: (logs || []).length };
}

/**
 * A short hint for 9:51–10:59 AM, every day of the week. CVS orders showed up
 * on 47 of 51 morning dashes, Sundays included (7 of 7 earlier Sundays), so the
 * window is not treated differently by day. What differs is the rest of the
 * morning: with about 11 minutes per CVS order taken out of the dash, the
 * non-CVS part paid about $19/hr on weekdays (35 dashes) and about $28/hr on
 * Saturday and Sunday (16 dashes). Rough, so it is worded as a hint.
 */
export function cvsDoneLine(parts) {
  if (!parts) return "";
  const after = (parts.hour === 9 && parts.minute > 50) || parts.hour === 10;
  if (!after) return "";
  const weekend = parts.dow === 0 || parts.dow === 6;
  return `CVS window's over — about $${weekend ? 28 : 20}/hr from here.`;
}

export function cvsForecastLine(logs) {
  const range = cvsRange(expectedCvsTasks(logs));
  const money = range.lowPay === range.highPay ? `$${range.lowPay}` : `$${range.lowPay}–$${range.highPay}`;
  return `Mornings 9:00–9:50 include CVS scans, ${money} from ${range.lowN}–${range.highN} tasks at $10.80, from your report. That pay does not carry past 9:50.`;
}
