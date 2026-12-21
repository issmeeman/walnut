import { payFromScore } from "./earn.js";
import { parseGoalDollars, recommendGoal } from "./goal-plan.js";
import { parseOrderGoal, recommendOrders } from "./order-plan.js";
import {
  DASH_START_HOUR,
  buildSlots,
  compactHours,
  endOfDashDay,
  holidayClampedEnd,
  maxDashHours,
  milesPaceFromShifts,
  normalizeDashOptions,
  planFromSlots,
} from "./recommend.js";
import { bandFor, verdictFor } from "./score.js";
import { holidayInfo, isClosedHoliday } from "./holidays.js";
import { attachRideNotes } from "./skips.js";
import { addDays, formatTime, zonedParts, zonedTimeToUtc } from "./time.js";
import { TZ } from "./util.js";

export const WEEK_PLAN_KEY = "walnut.weekPlan";
export { DASH_START_HOUR };
export const DEFAULT_WEEK_DAYS = 5;
export const DEFAULT_WEEK_HOURS = 3;
export const DEFAULT_WEEKLY_GOAL = 300;
export const MIN_WEEKLY_SHIFT_HOURS = 1;
export const LOOSE_NOTE = "Days 3+ use looser weather & demand estimates—best for blocking your calendar.";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function clampWeekDays(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_WEEK_DAYS;
  return Math.min(7, Math.max(1, n));
}

export function defaultWeekPlan() {
  return {
    days: DEFAULT_WEEK_DAYS,
    start: "today",
    hoursMode: "same",
    unit: "hrs",
    sameHours: DEFAULT_WEEK_HOURS,
    sameGoal: 100,
    sameOrders: 10,
    weeklyGoal: DEFAULT_WEEKLY_GOAL,
    maxHours: "",
    dayHours: {},
    dayGoals: {},
    dayOrders: {},
    built: false,
  };
}

export function normalizeWeekPlan(raw = {}) {
  const base = defaultWeekPlan();
  const days = clampWeekDays(raw.days ?? base.days);
  const start = raw.start === "tomorrow" ? "tomorrow" : "today";
  const hoursMode = raw.hoursMode === "custom" ? "custom" : raw.hoursMode === "weekly" ? "weekly" : "same";
  const unit = raw.unit === "goal" ? "goal" : raw.unit === "orders" ? "orders" : "hrs";
  const sameRaw = Number(raw.sameHours);
  const sameHours = Number.isFinite(sameRaw) ? sameRaw : DEFAULT_WEEK_HOURS;
  const goalRaw = Number(String(raw.sameGoal ?? "").toString().replace(/^\$/, ""));
  const sameGoal = Number.isFinite(goalRaw) ? goalRaw : 100;
  const ordersRaw = Number(raw.sameOrders);
  const sameOrders = Number.isFinite(ordersRaw) ? ordersRaw : 10;
  const weeklyText = raw.weeklyGoal == null ? "" : String(raw.weeklyGoal).replace(/^\$/, "").trim();
  const weeklyRaw = weeklyText === "" ? NaN : Number(weeklyText);
  const weeklyGoal = Number.isFinite(weeklyRaw) ? weeklyRaw : DEFAULT_WEEKLY_GOAL;
  const maxHours = raw.maxHours == null || String(raw.maxHours).trim() === "" ? "" : raw.maxHours;
  const dayHours = {};
  const dayGoals = {};
  const dayOrders = {};
  if (raw.dayHours && typeof raw.dayHours === "object") {
    for (const [key, value] of Object.entries(raw.dayHours)) {
      const n = Number(value);
      if (Number.isFinite(n)) dayHours[key] = n;
    }
  }
  if (raw.dayGoals && typeof raw.dayGoals === "object") {
    for (const [key, value] of Object.entries(raw.dayGoals)) {
      const n = Number(String(value).replace(/^\$/, ""));
      if (Number.isFinite(n)) dayGoals[key] = n;
    }
  }
  if (raw.dayOrders && typeof raw.dayOrders === "object") {
    for (const [key, value] of Object.entries(raw.dayOrders)) {
      const n = Number(value);
      if (Number.isFinite(n)) dayOrders[key] = n;
    }
  }
  return { days, start, hoursMode, unit, sameHours, sameGoal, sameOrders, weeklyGoal, maxHours, dayHours, dayGoals, dayOrders, built: Boolean(raw.built) };
}

export function loadWeekPlan() {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(WEEK_PLAN_KEY) : null;
    if (!raw) return defaultWeekPlan();
    return normalizeWeekPlan(JSON.parse(raw));
  } catch {
    return defaultWeekPlan();
  }
}

export function saveWeekPlan(plan) {
  const next = normalizeWeekPlan(plan);
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(WEEK_PLAN_KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
  return next;
}

/** Hours for a scheduled day. Custom mode allows 0 for a day off. */
export function parseWeekHours(raw, { allowZero = false } = {}) {
  if (raw == null || String(raw).trim() === "") {
    return allowZero ? { hours: 0 } : { error: "Enter how many hours you want to dash." };
  }
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n)) return { error: "That isn't a number of hours. Try 3 or 2.5." };
  if (n < 0) return { error: "Hours can't be negative." };
  if (n === 0) return allowZero ? { hours: 0 } : { error: "Enter more than zero hours." };
  if (n < 0.5) return { error: "Ask for at least 30 minutes, or 0 for a day off." };
  const hours = Math.round(n * 2) / 2;
  return { hours };
}

export function parseWeeklyGoal(raw) {
  if (raw == null || String(raw).trim() === "") return { error: "Enter a weekly dollar goal." };
  const n = Number(String(raw).trim().replace(/^\$/, ""));
  if (!Number.isFinite(n)) return { error: "That isn't a dollar amount. Try 300." };
  if (n < 10) return { error: "Ask for at least $10." };
  if (n > 5000) return { error: "Ask for $5000 or less." };
  return { dollars: Math.round(n) };
}

export function parseMaxHours(raw) {
  if (raw == null || String(raw).trim() === "") return { hours: null };
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n)) return { error: "Max hours needs a number, or leave it blank." };
  if (n < 1) return { error: "Max hours must be at least 1, or leave it blank." };
  if (n > 70) return { error: "Max hours must be 70 or fewer." };
  return { hours: Math.round(n * 2) / 2 };
}

export function forecastLooseness(dayNumber) {
  const day = Math.max(1, Math.round(Number(dayNumber) || 1));
  if (day <= 2) return { id: "live", label: "Live forecast", show: false, extraPerHour: 0 };
  if (day <= 4) return { id: "loose", label: "Loose est.", show: true, extraPerHour: 2 };
  return { id: "rough", label: "Rough est.", show: true, extraPerHour: 4 };
}

export function dayLabel(isoDate) {
  const [y, m, d] = String(isoDate).split("-").map(Number);
  const noon = zonedTimeToUtc(y, m, d, 12, 0);
  const parts = zonedParts(noon);
  return `${DOW[parts.dow]} ${MONTHS[parts.month - 1]} ${parts.day}`;
}

export function scheduledDates(now, days, start = "today", timeZone = TZ) {
  const count = clampWeekDays(days);
  const origin = zonedParts(now, timeZone).isoDate;
  const first = start === "tomorrow" ? addDays(origin, 1) : origin;
  return Array.from({ length: count }, (_, i) => addDays(first, i));
}

export function dayBounds(now, isoDate, timeZone = TZ, outUntil = "23:59") {
  const [y, m, d] = String(isoDate).split("-").map(Number);
  const six = zonedTimeToUtc(y, m, d, DASH_START_HOUR, 0, timeZone);
  const noon = zonedTimeToUtc(y, m, d, 12, 0, timeZone);
  const end = holidayClampedEnd(isoDate, endOfDashDay(noon, timeZone, outUntil), timeZone);
  const today = zonedParts(now, timeZone).isoDate === isoDate;
  const start = today && now.getTime() > six.getTime() ? now : six;
  return { start, end, today, six };
}

export function daysFromToday(now, isoDate) {
  const origin = zonedParts(now).isoDate;
  let n = 0;
  let cur = origin;
  while (cur < isoDate && n < 14) {
    cur = addDays(cur, 1);
    n += 1;
  }
  return n;
}

export function hoursForDate(plan, isoDate) {
  const prefs = normalizeWeekPlan(plan);
  if (prefs.hoursMode === "custom") {
    const parsed = parseWeekHours(prefs.dayHours[isoDate], { allowZero: true });
    return parsed.hours ?? 0;
  }
  return prefs.sameHours;
}

export function ordersForDate(plan, isoDate) {
  const prefs = normalizeWeekPlan(plan);
  if (prefs.hoursMode === "custom") {
    const n = Number(prefs.dayOrders[isoDate]);
    return Number.isFinite(n) ? n : 0;
  }
  return prefs.sameOrders;
}

export function goalForDate(plan, isoDate) {
  const prefs = normalizeWeekPlan(plan);
  if (prefs.hoursMode === "custom") {
    const n = Number(prefs.dayGoals[isoDate]);
    return Number.isFinite(n) ? n : 0;
  }
  return prefs.sameGoal;
}

function formatGoalWhen(startIso, endIso) {
  return spacedWhen(Date.parse(startIso), Date.parse(endIso));
}

function spacedWhen(startMs, endMs) {
  const startText = formatTime(new Date(startMs));
  const endText = formatTime(new Date(endMs));
  const a = splitClock(startText);
  const b = splitClock(endText);
  if (a.ap && a.ap === b.ap) return `${a.hm} – ${b.hm} ${b.ap}`;
  return `${startText} – ${endText}`;
}

function splitClock(text) {
  const parts = String(text).split(" ");
  if (parts.length < 2) return { hm: text, ap: "" };
  return { hm: parts.slice(0, -1).join(" "), ap: parts[parts.length - 1] };
}

function moneyFromPlan(plan, extraPerHour) {
  let low = 0;
  let high = 0;
  let hours = 0;
  for (const stretch of plan.stretches || []) {
    const pay = payFromScore(stretch.score);
    const factor = Number(stretch.payFactor) > 0 ? Number(stretch.payFactor) : 1;
    const h = Number(stretch.hours) || 0;
    low += pay.low * h * factor;
    high += pay.high * h * factor;
    hours += h;
  }
  const extra = extraPerHour * hours;
  const lo = Math.max(0, Math.round(low - extra));
  const hi = Math.max(lo, Math.round(high + extra));
  return { low: lo, high: hi, label: `~$${lo}–$${hi}` };
}

function windowsFromPlan(plan) {
  return (plan.stretches || []).map((stretch) => ({
    start: stretch.start,
    end: stretch.end,
    hours: stretch.hours,
    score: stretch.score,
    when: spacedWhen(Date.parse(stretch.start), Date.parse(stretch.end)),
  }));
}

function weightedScore(plan) {
  const stretches = plan.stretches || [];
  const hours = stretches.reduce((sum, row) => sum + (Number(row.hours) || 0), 0);
  if (!hours) return 0;
  return stretches.reduce((sum, row) => sum + (Number(row.score) || 0) * (Number(row.hours) || 0), 0) / hours;
}

function futureOptions(options, today) {
  const opts = normalizeDashOptions(options);
  if (today) return opts;
  return {
    ...opts,
    batteryPct: 100,
    spareBatteryPct: 100,
    phonePct: 100,
  };
}

function coversAsk(plan, hours) {
  if (!plan || !(plan.stretches || []).length) return false;
  if (plan.fallback) return false;
  const planned = plan.plannedHours || 0;
  return planned >= hours - 0.05 && planned <= hours + 0.12;
}

/** Plan the day in the mode the rider picked. 1 trip stays one leg. */
export function planDayHours(slots, hours, pace, now, options = {}) {
  const opts = futureOptions(options, Boolean(options.today));
  return planFromSlots(slots, hours, pace, now, opts);
}

function hourText(hours) {
  const n = Math.round(Number(hours) * 10) / 10;
  return `${n} hr`;
}

function cardWhen(startMs, endMs) {
  return spacedWhen(startMs, endMs).replace(" – ", "–");
}

export function weekDayCard(plan, options = {}) {
  const opts = normalizeDashOptions(options);
  const stretches = plan?.stretches || [];
  const ride = weekDayLines(plan, options);
  if (!stretches.length) {
    return { ...ride, split: false, timeOut: "", hoursText: "", scooter: "", span: "", legs: [] };
  }
  if (stretches.length < 2 || !plan.split) {
    const leg = stretches[0];
    return {
      ...ride,
      split: false,
      timeOut: cardWhen(Date.parse(leg.start), Date.parse(leg.end)),
      hoursText: hourText(leg.hours),
      scooter: scooterName(leg, opts.scooter.shortName),
      span: cardWhen(Date.parse(leg.start), Date.parse(leg.end)),
      legs: [],
    };
  }
  const recharge = opts.mode === "recharge";
  const leg1 = stretches[0];
  const leg2 = stretches[1];
  const phoneMin = plan.turnaround?.phoneMin ?? opts.breakPhoneMin;
  const hours = (Number(leg1.hours) || 0) + (Number(leg2.hours) || 0);
  return {
    ...ride,
    split: true,
    timeOut: cardWhen(Date.parse(leg1.start), Date.parse(leg2.end)),
    hoursText: hourText(hours),
    scooter: "",
    span: cardWhen(Date.parse(leg1.start), Date.parse(leg2.end)),
    legs: [
      {
        kind: "leg",
        label: "Leg 1",
        when: cardWhen(Date.parse(leg1.start), Date.parse(leg1.end)),
        hours: hourText(leg1.hours),
        scooter: scooterName(leg1, opts.scooter.shortName),
        orders: leg1.orders != null ? `~${Math.round(leg1.orders * 10) / 10} orders` : "",
      },
      {
        kind: "break",
        label: recharge ? "Recharge" : "Home swap",
        when: cardWhen(Date.parse(leg1.end), Date.parse(leg2.start)),
        hours: "",
        scooter: "",
        orders: phoneMin > 0 ? `${phoneMin}m phone` : "",
      },
      {
        kind: "leg",
        label: "Leg 2",
        when: cardWhen(Date.parse(leg2.start), Date.parse(leg2.end)),
        hours: hourText(leg2.hours),
        scooter: scooterName(leg2, recharge ? opts.scooter.shortName : opts.spareScooter.shortName),
        orders: leg2.orders != null ? `~${Math.round(leg2.orders * 10) / 10} orders` : "",
      },
    ],
  };
}

function scooterName(stretch, fallback) {
  return stretch?.scooterShort || fallback || "";
}

export function weekDayLines(plan, options = {}) {
  const opts = normalizeDashOptions(options);
  const stretches = plan?.stretches || [];
  if (!stretches.length) return { kit: "", lines: [] };
  if (stretches.length < 2 || !plan.split) {
    const leg = stretches[0];
    const name = scooterName(leg, opts.scooter.shortName);
    const orderBit = leg.orders != null ? ` · ~${Math.round(leg.orders * 10) / 10} orders` : "";
    return {
      kit: "1 scooter",
      lines: [`${spacedWhen(Date.parse(leg.start), Date.parse(leg.end))} · ${hourText(leg.hours)}${name ? ` · ${name}` : ""}${orderBit}`],
    };
  }
  const recharge = opts.mode === "recharge";
  const leg1 = stretches[0];
  const leg2 = stretches[1];
  const name1 = scooterName(leg1, opts.scooter.shortName);
  const name2 = scooterName(leg2, recharge ? opts.scooter.shortName : opts.spareScooter.shortName);
  const gapStart = Date.parse(leg1.end);
  const gapEnd = Date.parse(leg2.start);
  const phoneMin = plan.turnaround?.phoneMin ?? opts.breakPhoneMin;
  const breakLabel = recharge ? "Home recharge" : "Home swap";
  const phoneBit = phoneMin > 0 ? ` (${phoneMin}m phone)` : "";
  return {
    kit: recharge ? "1 scooter · recharge" : "2 scooters",
    lines: [
      `Leg 1 · ${name1}${leg1.orders != null ? ` · ~${Math.round(leg1.orders * 10) / 10} orders` : ""} · ${spacedWhen(Date.parse(leg1.start), Date.parse(leg1.end))} (${hourText(leg1.hours)})`,
      `${breakLabel} · ${spacedWhen(gapStart, gapEnd)}${phoneBit}`,
      `Leg 2 · ${name2}${leg2.orders != null ? ` · ~${Math.round(leg2.orders * 10) / 10} orders` : ""} · ${spacedWhen(Date.parse(leg2.start), Date.parse(leg2.end))} (${hourText(leg2.hours)})`,
    ],
  };
}

function planSpan(plan) {
  const stretches = plan?.stretches || [];
  if (!stretches.length) return null;
  return {
    startMs: Date.parse(stretches[0].start),
    endMs: Date.parse(stretches[stretches.length - 1].end),
  };
}

function spansOverlap(a, b) {
  return a && b && a.startMs < b.endMs && a.endMs > b.startMs;
}

function slotsOutside(slots, exclude) {
  if (!exclude?.length) return slots;
  return slots.filter((slot) => !exclude.some((block) => slot.startMs < block.endMs && slot.endMs > block.startMs));
}

function planOneDay({ origin, bounds, ordersMode, goalMode, orderGoal, goal, hours, pace, ctx, shifts, dayOptions, exclude = null }) {
  if (ordersMode) {
    return recommendOrders({
      now: origin,
      orders: orderGoal,
      ctx: { ...(ctx || {}), now: origin },
      options: dayOptions,
      start: bounds.start,
      end: bounds.end,
      today: bounds.today,
      exclude,
    });
  }
  if (goalMode) {
    return recommendGoal({
      now: origin,
      goal,
      ctx: { ...(ctx || {}), now: origin },
      shifts,
      options: dayOptions,
      start: bounds.start,
      end: bounds.end,
      today: bounds.today,
      exclude,
    });
  }
  const slots = slotsOutside(buildSlots(bounds.start, bounds.end, { ...(ctx || {}), now: origin }), exclude);
  const planNow = bounds.today ? origin : null;
  return planDayHours(slots, hours, pace, planNow, dayOptions);
}

function planUsable(plan, { ordersMode, goalMode, hours }) {
  if (ordersMode || goalMode) return Boolean(plan?.ok && (plan.stretches || []).length);
  return coversAsk(plan, hours) || Boolean((plan?.stretches || []).length);
}

function usableAlternate(plan, best, args) {
  if (!planUsable(plan, args)) return false;
  const hours = Number(plan.plannedHours) || 0;
  const bestHours = Number(best?.plannedHours) || 0;
  const stretches = plan.stretches || [];
  const stretchHours = stretches.reduce((sum, row) => sum + (Number(row.hours) || 0), 0);
  const score = Number(plan.score) || (stretchHours
    ? stretches.reduce((sum, row) => sum + (Number(row.score) || 0) * (Number(row.hours) || 0), 0) / stretchHours
    : 0);
  if (hours < 1.25) return false;
  if (score < 22) return false;
  if (bestHours >= 3 && hours < Math.max(2, bestHours * 0.55)) return false;
  if (args.goalMode) {
    const goal = Number(args.goal) || 0;
    const earned = Number(plan.expectedEarn) || 0;
    const needHours = Number(best?.hoursLow) || bestHours;
    if (!plan.reached && score < 30) return false;
    if (!plan.reached && earned < goal * 0.65 && hours < needHours * 0.7) return false;
  } else if (args.ordersMode) {
    const need = Number(args.orderGoal) || 0;
    if (!plan.reached && (Number(plan.plannedOrders) || 0) < need * 0.65) return false;
  } else if (!coversAsk(plan, args.hours)) {
    return false;
  }
  return true;
}

export function collectChoices(best, args, limit = 4) {
  const choices = [];
  const spans = [];
  if (planUsable(best, args)) {
    const span = planSpan(best);
    if (span) {
      choices.push(best);
      spans.push(span);
    }
  }
  let guard = 0;
  while (choices.length < limit && guard < 8) {
    guard += 1;
    const plan = planOneDay({ ...args, exclude: spans });
    if (!planUsable(plan, args)) break;
    const span = planSpan(plan);
    if (!span || spans.some((prev) => spansOverlap(prev, span))) break;
    spans.push(span);
    if (usableAlternate(plan, best, args)) choices.push(plan);
  }
  return choices;
}

export function weekPlanIcs(result) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Walnut//Week plan//EN", "CALSCALE:GREGORIAN"];
  for (const day of result?.days || []) {
    if (day.off || day.skipped || !(day.windows || []).length) continue;
    day.windows.forEach((win, i) => {
      const stamp = (iso) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
      lines.push("BEGIN:VEVENT");
      lines.push(`UID:walnut-${day.date}-${i}-${stamp(win.start)}@walnut`);
      lines.push(`DTSTART:${stamp(win.start)}`);
      lines.push(`DTEND:${stamp(win.end)}`);
      lines.push(`SUMMARY:Walnut dash · ${day.label}`);
      lines.push(`DESCRIPTION:${(day.lines || []).join(" | ") || day.when || ""}`);
      lines.push("END:VEVENT");
    });
  }
  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

function emptyDay(isoDate, hours, looseness, why) {
  return {
    date: isoDate,
    label: dayLabel(isoDate),
    hours,
    off: hours <= 0,
    ok: hours <= 0,
    error: hours <= 0 ? "" : why,
    windows: [],
    when: hours <= 0 ? "Day off" : why,
    score: null,
    band: "",
    verdict: "",
    pay: null,
    payLabel: "",
    split: false,
    looseness,
    tag: looseness.show ? looseness.label : "",
  };
}

function loosenessFor(origin, isoDate) {
  const offset = daysFromToday(origin, isoDate);
  const looseness = forecastLooseness(offset + 1);
  if (offset >= 7) {
    looseness.id = "rough";
    looseness.label = "Rough est.";
    looseness.show = true;
    looseness.extraPerHour = Math.max(looseness.extraPerHour, 4);
  }
  return looseness;
}

function dayPlanOptions(options, bounds, outUntil) {
  const dayOptions = { ...(options || {}), today: bounds.today, outUntil };
  if (!bounds.today) {
    dayOptions.batteryPct = 100;
    dayOptions.spareBatteryPct = 100;
    dayOptions.phonePct = 100;
  }
  return dayOptions;
}

function scheduledRow({ isoDate, plan, choices, hours, looseness, dayOptions, holiday }) {
  const score = Math.round(weightedScore(plan));
  const band = bandFor(score);
  const money = moneyFromPlan(plan, looseness.extraPerHour);
  const windows = windowsFromPlan(plan);
  const ride = weekDayCard(plan, dayOptions);
  const viewFor = (choicePlan) => {
    const choiceScore = Math.round(weightedScore(choicePlan));
    const choiceBand = bandFor(choiceScore);
    const choiceMoney = moneyFromPlan(choicePlan, looseness.extraPerHour);
    const choiceWindows = windowsFromPlan(choicePlan);
    const choiceRide = weekDayCard(choicePlan, dayOptions);
    return {
      hours: choicePlan.plannedHours || hours,
      goalChip: "",
      cap: choicePlan.cap || "",
      skipNotes: choicePlan.skipNotes || [],
      windNote: choicePlan.windNote || "",
      ok: coversAsk(choicePlan, hours),
      windows: choiceWindows,
      when: choiceWindows.map((win) => win.when).join(" + ") || choicePlan.summary || "",
      score: choiceScore,
      band: choiceBand,
      verdict: verdictFor(choiceBand),
      pay: choiceMoney,
      payLabel: choiceMoney.label,
      split: Boolean(choicePlan.split),
      kit: choiceRide.kit,
      lines: choiceRide.lines,
      timeOut: choiceRide.timeOut,
      hoursText: choiceRide.hoursText,
      scooter: choiceRide.scooter,
      span: choiceRide.span,
      legs: choiceRide.legs,
      turnaround: choicePlan.turnaround || null,
      plan: choicePlan,
    };
  };
  return {
    date: isoDate,
    label: dayLabel(isoDate),
    holidayNote: holiday?.note || "",
    hours: plan.plannedHours || hours,
    asked: hours,
    goal: null,
    goalChip: "",
    cap: plan.cap || (coversAsk(plan, hours) ? "" : (plan.summary || "")),
    skipNotes: plan.skipNotes || [],
    windNote: plan.windNote || "",
    off: false,
    ok: coversAsk(plan, hours),
    error: coversAsk(plan, hours) ? "" : (plan.cap || plan.summary || ""),
    windows,
    when: windows.map((win) => win.when).join(" + ") || plan.summary || "",
    score,
    band,
    verdict: verdictFor(band),
    pay: money,
    payLabel: money.label,
    split: Boolean(plan.split),
    kit: ride.kit,
    lines: ride.lines,
    timeOut: ride.timeOut,
    hoursText: ride.hoursText,
    scooter: ride.scooter,
    span: ride.span,
    legs: ride.legs,
    turnaround: plan.turnaround || null,
    looseness,
    tag: looseness.show ? looseness.label : "",
    plan,
    choices: choices.map(viewFor),
    pick: 0,
  };
}

function weeklyCandidates(day) {
  const opts = normalizeDashOptions(day.dayOptions);
  const spanHours = Math.max(0, (day.bounds.end.getTime() - day.bounds.start.getTime()) / 3600000);
  const cap = Math.min(maxDashHours(opts), spanHours);
  const candidates = [];
  for (let hours = MIN_WEEKLY_SHIFT_HOURS; hours <= cap + 1e-9; hours = Math.round((hours + 0.5) * 2) / 2) {
    const args = {
      origin: day.origin,
      bounds: day.bounds,
      ordersMode: false,
      goalMode: false,
      orderGoal: 0,
      goal: 0,
      hours,
      pace: day.pace,
      ctx: day.ctx,
      shifts: day.shifts,
      dayOptions: day.dayOptions,
    };
    let plan = planOneDay(args);
    if (!coversAsk(plan, hours)) continue;
    const scanEnd = endOfDashDay(day.bounds.start, undefined, day.dayOptions.outUntil);
    const noteSlots = buildSlots(day.bounds.start, scanEnd, { ...(day.ctx || {}), now: day.origin });
    plan = attachRideNotes(plan, { isoDate: day.isoDate, start: day.bounds.start, end: day.bounds.end, scanEnd, ctx: day.ctx || {}, slots: noteSlots });
    const money = moneyFromPlan(plan, day.looseness.extraPerHour);
    candidates.push({
      hours: plan.plannedHours || hours,
      plan,
      args,
      noteSlots,
      scanEnd,
      money,
      mid: (money.low + money.high) / 2,
      score: weightedScore(plan),
    });
  }
  if (!candidates.length) return candidates;
  const bestScore = Math.max(...candidates.map((cand) => cand.score));
  // Drop padded shifts whose extra hours are the slow ones. Keep the meal-rush lengths.
  return candidates.filter((cand) => cand.score + 1e-6 >= bestScore - 5);
}

function betterWeeklyState(prev, next) {
  if (!prev) return true;
  if (next.mid > prev.mid + 0.5) return true;
  if (prev.mid > next.mid + 0.5) return false;
  if ((next.quality || 0) > (prev.quality || 0) + 0.05) return true;
  if ((prev.quality || 0) > (next.quality || 0) + 0.05) return false;
  if (Math.abs(next.mid - prev.mid) <= 0.5 && next.hours < prev.hours - 1e-6) return true;
  return false;
}

function chooseWeeklyPlan(dayRows, goal, maxHours) {
  const maxHalf = maxHours == null ? null : Math.round(maxHours * 2);
  let states = new Map([[0, { mid: 0, low: 0, high: 0, hours: 0, quality: 0, choice: [] }]]);
  for (const day of dayRows) {
    const next = new Map();
    for (const state of states.values()) {
      const off = { ...state, choice: [...state.choice, -1] };
      const offKey = Math.round(off.hours * 2);
      if (betterWeeklyState(next.get(offKey), off)) next.set(offKey, off);
      day.candidates.forEach((cand, index) => {
        const hours = Math.round((state.hours + cand.hours) * 2) / 2;
        const half = Math.round(hours * 2);
        if (maxHalf != null && half > maxHalf) return;
        const grown = {
          mid: state.mid + cand.mid,
          low: state.low + cand.money.low,
          high: state.high + cand.money.high,
          hours,
          quality: (state.quality || 0) + (Number(cand.score) || 0) * cand.hours,
          choice: [...state.choice, index],
        };
        if (betterWeeklyState(next.get(half), grown)) next.set(half, grown);
      });
    }
    states = next;
  }
  const ranked = [...states.values()].sort((a, b) => a.hours - b.hours || b.mid - a.mid || (b.quality || 0) - (a.quality || 0));
  const hit = ranked.find((state) => state.mid + 1e-6 >= goal);
  if (hit) return { state: hit, reached: true, capped: false };
  let best = null;
  for (const state of ranked) {
    if (!best || state.mid > best.mid + 0.5 || (Math.abs(state.mid - best.mid) <= 0.5 && (state.quality || 0) > (best.quality || 0) + 0.05) || (Math.abs(state.mid - best.mid) <= 0.5 && Math.abs((state.quality || 0) - (best.quality || 0)) <= 0.05 && state.hours > best.hours + 1e-6)) best = state;
  }
  const capped = maxHours != null && best && best.hours + 1e-6 >= Math.min(maxHours, best.hours) && best.hours > 0
    && ranked.every((state) => state.hours <= best.hours + 1e-6);
  return { state: best || { mid: 0, low: 0, high: 0, hours: 0, choice: dayRows.map(() => -1) }, reached: false, capped: Boolean(maxHours != null && best && best.hours >= maxHours - 0.05) };
}

function weeklySummary({ worked, hours, low, high, goal, maxHours, reached, capped }) {
  const hourLabel = compactHours(hours);
  if (reached) return `${worked} day${worked === 1 ? "" : "s"} · ${hourLabel} total · ~$${Math.round(low)}–$${Math.round(high)} est.`;
  if (capped && maxHours != null) {
    return `Max ${compactHours(maxHours).replace(" hr", "")} hr reached — est. ~$${Math.round(low)}–$${Math.round(high)} (short of $${goal} goal)`;
  }
  return `Best rideable fit: ${hourLabel} · ~$${Math.round(low)}–$${Math.round(high)} (short of $${goal} goal)`;
}

export function refreshWeekTotals(result) {
  if (!result) return result;
  let hours = 0;
  let low = 0;
  let high = 0;
  let worked = 0;
  for (const day of result.days || []) {
    if (day.off || !(day.windows || []).length) continue;
    worked += 1;
    hours += Number(day.hours) || 0;
    low += Number(day.pay?.low) || 0;
    high += Number(day.pay?.high) || 0;
  }
  if (!result.weekly) {
    const dayCount = (result.days || []).length;
    return {
      ...result,
      totalHours: hours,
      payLow: Math.round(low),
      payHigh: Math.round(high),
      summary: `${dayCount} day${dayCount === 1 ? "" : "s"} · ${compactHours(hours)} total · ~$${Math.round(low)}–$${Math.round(high)} est.`,
    };
  }
  const mid = (low + high) / 2;
  const reached = mid + 1e-6 >= result.weeklyGoal;
  const capped = result.maxHours != null && hours + 1e-6 >= result.maxHours && !reached;
  return {
    ...result,
    totalHours: hours,
    payLow: Math.round(low),
    payHigh: Math.round(high),
    reached,
    summary: weeklySummary({
      worked,
      hours,
      low,
      high,
      goal: result.weeklyGoal,
      maxHours: result.maxHours,
      reached,
      capped,
    }),
  };
}

function skippedDay(isoDate, looseness) {
  return {
    ...emptyDay(isoDate, 0, looseness, "Skipped"),
    off: true,
    skipped: true,
    ok: true,
    when: "Skipped",
    error: "",
  };
}

function planWeeklyGoal({ prefs, dates, origin, pace, ctx, shifts, options, skipped = [], locks = {} }) {
  const goalParsed = parseWeeklyGoal(prefs.weeklyGoal);
  const maxParsed = parseMaxHours(prefs.maxHours);
  if (goalParsed.error) return { ok: false, error: goalParsed.error, days: [], summary: "", prefs, dates };
  if (maxParsed.error) return { ok: false, error: maxParsed.error, days: [], summary: "", prefs, dates };
  const goal = goalParsed.dollars;
  const maxHours = maxParsed.hours;
  const outUntil = options?.outUntil || "23:59";
  const skipSet = new Set(skipped || []);
  const lockMap = locks && typeof locks === "object" ? locks : {};
  const prepared = [];
  const rows = [];
  let anyLoose = false;
  let lockedHours = 0;
  let lockedLow = 0;
  let lockedHigh = 0;

  for (const isoDate of dates) {
    const bounds = dayBounds(origin, isoDate, undefined, outUntil);
    const looseness = loosenessFor(origin, isoDate);
    if (looseness.show) anyLoose = true;
    const holiday = holidayInfo(isoDate);
    if (skipSet.has(isoDate) && !isClosedHoliday(isoDate)) {
      rows.push(skippedDay(isoDate, looseness));
      prepared.push(null);
      continue;
    }
    if (isClosedHoliday(isoDate)) {
      rows.push({
        ...emptyDay(isoDate, 0, looseness, holiday.note),
        off: true,
        ok: true,
        holiday: true,
        holidayNote: holiday.note,
        when: holiday.note,
        error: "",
      });
      prepared.push(null);
      continue;
    }
    if (bounds.start.getTime() >= bounds.end.getTime() - 10 * 60000) {
      rows.push(emptyDay(isoDate, 1, looseness, bounds.today ? "Too late today" : "Not enough time left today"));
      prepared.push(null);
      continue;
    }
    const dayOptions = dayPlanOptions(options, bounds, outUntil);
    const day = { isoDate, origin, bounds, looseness, dayOptions, pace, ctx, shifts, holiday };
    day.candidates = weeklyCandidates(day);
    if (!day.candidates.length) {
      rows.push(emptyDay(isoDate, 1, looseness, "No rideable window that day."));
      prepared.push(null);
      continue;
    }
    const locked = lockMap[isoDate];
    if (locked && (locked.windows || []).length) {
      rows.push({ ...locked, locked: true, skipped: false, off: false });
      prepared.push(null);
      lockedHours += Number(locked.hours) || 0;
      lockedLow += Number(locked.pay?.low) || 0;
      lockedHigh += Number(locked.pay?.high) || 0;
      continue;
    }
    rows.push(null);
    prepared.push(day);
  }

  const openDays = prepared.filter(Boolean);
  const lockedMid = (lockedLow + lockedHigh) / 2;
  const remainGoal = Math.max(0, goal - lockedMid);
  const remainMax = maxHours == null ? null : Math.max(0, Math.round((maxHours - lockedHours) * 2) / 2);
  const picked = chooseWeeklyPlan(openDays, remainGoal, remainMax);
  let openIndex = 0;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i]) continue;
    const day = prepared[i];
    const choiceIndex = picked.state.choice[openIndex++];
    if (choiceIndex == null || choiceIndex < 0) {
      rows[i] = emptyDay(day.isoDate, 0, day.looseness, "Day off");
      continue;
    }
    const cand = day.candidates[choiceIndex];
    const choices = collectChoices(cand.plan, cand.args).map((choice) => attachRideNotes(choice, {
      isoDate: day.isoDate,
      start: day.bounds.start,
      end: day.bounds.end,
      scanEnd: cand.scanEnd,
      ctx: ctx || {},
      slots: cand.noteSlots,
    }));
    rows[i] = scheduledRow({
      isoDate: day.isoDate,
      plan: cand.plan,
      choices: choices.length ? choices : [cand.plan],
      hours: cand.hours,
      looseness: day.looseness,
      dayOptions: day.dayOptions,
      holiday: day.holiday,
    });
  }

  const result = refreshWeekTotals({
    ok: true,
    weekly: true,
    weeklyGoal: goal,
    maxHours,
    reached: picked.reached,
    prefs,
    dates,
    days: rows,
    note: anyLoose ? LOOSE_NOTE : "",
    pace,
    skipped: [...skipSet],
    locks: lockMap,
    planInput: { prefs, dates, origin, pace, ctx, shifts, options },
  });
  return result;
}

export function rebalanceWeeklyGoal(result, { skipped = result?.skipped || [], locks = result?.locks || {} } = {}) {
  if (!result?.weekly || !result.planInput) return result;
  return planWeeklyGoal({ ...result.planInput, skipped, locks });
}

export function planWeek({ now, days, start, hoursMode, unit, sameHours, sameGoal, sameOrders, weeklyGoal, maxHours, dayHours, dayGoals, dayOrders, ctx, shifts, options } = {}) {
  const prefs = normalizeWeekPlan({ days, start, hoursMode, unit, sameHours, sameGoal, sameOrders, weeklyGoal, maxHours, dayHours, dayGoals, dayOrders });
  if (prefs.hoursMode === "weekly") {
    const origin = now instanceof Date ? now : new Date();
    return planWeeklyGoal({
      prefs,
      dates: scheduledDates(now, prefs.days, prefs.start),
      origin,
      pace: milesPaceFromShifts(shifts),
      ctx,
      shifts,
      options,
    });
  }
  const dates = scheduledDates(now, prefs.days, prefs.start);
  const pace = milesPaceFromShifts(shifts);
  const origin = now instanceof Date ? now : new Date();
  const rows = [];
  let totalHours = 0;
  let payLow = 0;
  let payHigh = 0;
  let anyLoose = false;
  const goalMode = prefs.unit === "goal";
  const ordersMode = prefs.unit === "orders";
  const outUntil = options?.outUntil || "23:59";

  for (const isoDate of dates) {
    const hours = goalMode || ordersMode ? 0 : hoursForDate(prefs, isoDate);
    const goal = goalMode ? goalForDate(prefs, isoDate) : 0;
    const orderGoal = ordersMode ? ordersForDate(prefs, isoDate) : 0;
    const bounds = dayBounds(origin, isoDate, undefined, outUntil);
    const offset = daysFromToday(origin, isoDate);
    const looseness = forecastLooseness(offset + 1);
    if (offset >= 7) {
      looseness.id = "rough";
      looseness.label = "Rough est.";
      looseness.show = true;
      looseness.extraPerHour = Math.max(looseness.extraPerHour, 4);
    }
    if (looseness.show) anyLoose = true;

    if ((!goalMode && !ordersMode && hours <= 0) || (goalMode && goal <= 0) || (ordersMode && orderGoal <= 0)) {
      rows.push(emptyDay(isoDate, 0, looseness, "Day off"));
      continue;
    }

    const holiday = holidayInfo(isoDate);
    if (isClosedHoliday(isoDate)) {
      rows.push({
        ...emptyDay(isoDate, 0, looseness, holiday.note),
        off: true,
        ok: true,
        holiday: true,
        holidayNote: holiday.note,
        when: holiday.note,
        error: "",
      });
      continue;
    }

    if (bounds.start.getTime() >= bounds.end.getTime() - 10 * 60000) {
      rows.push(emptyDay(isoDate, ordersMode ? orderGoal : goalMode ? goal : hours, looseness, bounds.today ? "Too late today" : "Not enough time left today"));
      continue;
    }

    const dayOptions = { ...(options || {}), today: bounds.today, outUntil };
    if (!bounds.today) {
      dayOptions.batteryPct = 100;
      dayOptions.spareBatteryPct = 100;
      dayOptions.phonePct = 100;
    }
    const planArgs = {
      origin,
      bounds,
      ordersMode,
      goalMode,
      orderGoal,
      goal,
      hours,
      pace,
      ctx,
      shifts,
      dayOptions,
    };
    let plan = planOneDay(planArgs);
    const scanEnd = endOfDashDay(bounds.start, undefined, outUntil);
    const noteSlots = buildSlots(bounds.start, scanEnd, { ...(ctx || {}), now: origin });
    plan = attachRideNotes(plan, { isoDate, start: bounds.start, end: bounds.end, scanEnd, ctx: ctx || {}, slots: noteSlots });
    const choices = collectChoices(plan, planArgs).map((choice) => attachRideNotes(choice, { isoDate, start: bounds.start, end: bounds.end, scanEnd, ctx: ctx || {}, slots: noteSlots }));
    if (goalMode || ordersMode) {
      if (!plan.ok || !(plan.stretches || []).length) {
        rows.push(emptyDay(isoDate, ordersMode ? orderGoal : goal, looseness, plan.error || plan.summary || "No rideable window that day."));
        continue;
      }
    } else if (!coversAsk(plan, hours) && !(plan.stretches || []).length) {
      const why = plan.lines?.find((line) => line.kind === "empty")?.text || plan.summary || "No rideable window that day.";
      rows.push(emptyDay(isoDate, hours, looseness, why));
      continue;
    }

    const score = Math.round(goalMode || ordersMode ? plan.score : weightedScore(plan));
    const band = bandFor(score);
    const money = goalMode || ordersMode
      ? (() => {
        const extra = looseness.extraPerHour * (plan.plannedHours || 0);
        const low = Math.max(0, Math.round((plan.earnedLow || 0) - extra));
        const high = Math.max(low, Math.round((plan.earnedHigh || 0) + extra));
        return { low, high, label: `~$${low}–$${high}` };
      })()
      : moneyFromPlan(plan, looseness.extraPerHour);
    const windows = goalMode || ordersMode
      ? (plan.stretches || []).map((stretch) => ({
        start: stretch.start,
        end: stretch.end,
        hours: stretch.hours,
        score: stretch.score,
        scooterShort: stretch.scooterShort || "",
        when: `${formatGoalWhen(stretch.start, stretch.end)} · ~${Math.round(stretch.hours * 10) / 10} hr`,
      }))
      : windowsFromPlan(plan);
    const ride = weekDayCard(plan, dayOptions);
    const planned = plan.plannedHours || hours;
    totalHours += planned;
    payLow += money.low;
    payHigh += money.high;
    const viewFor = (choicePlan) => {
      const choiceScore = Math.round(goalMode || ordersMode ? choicePlan.score : weightedScore(choicePlan));
      const choiceBand = bandFor(choiceScore);
      const choiceMoney = goalMode || ordersMode
        ? (() => {
          const extra = looseness.extraPerHour * (choicePlan.plannedHours || 0);
          const low = Math.max(0, Math.round((choicePlan.earnedLow || 0) - extra));
          const high = Math.max(low, Math.round((choicePlan.earnedHigh || 0) + extra));
          return { low, high, label: `~$${low}–$${high}` };
        })()
        : moneyFromPlan(choicePlan, looseness.extraPerHour);
      const choiceWindows = goalMode || ordersMode
        ? (choicePlan.stretches || []).map((stretch) => ({
          start: stretch.start,
          end: stretch.end,
          hours: stretch.hours,
          score: stretch.score,
          scooterShort: stretch.scooterShort || "",
          when: `${formatGoalWhen(stretch.start, stretch.end)} · ~${Math.round(stretch.hours * 10) / 10} hr`,
        }))
        : windowsFromPlan(choicePlan);
      const choiceRide = weekDayCard(choicePlan, dayOptions);
      return {
        hours: choicePlan.plannedHours || hours,
        goalChip: goalMode || ordersMode ? choicePlan.goalChip : "",
        cap: choicePlan.cap || "",
        skipNotes: choicePlan.skipNotes || [],
        windNote: choicePlan.windNote || "",
        ok: goalMode || ordersMode ? Boolean(choicePlan.reached) : coversAsk(choicePlan, hours),
        windows: choiceWindows,
        when: choiceWindows.map((win) => win.when).join(" + ") || choicePlan.summary || "",
        score: choiceScore,
        band: choiceBand,
        verdict: verdictFor(choiceBand),
        pay: choiceMoney,
        payLabel: choiceMoney.label,
        split: Boolean(choicePlan.split),
        kit: choiceRide.kit,
        lines: choiceRide.lines,
        timeOut: choiceRide.timeOut,
        hoursText: choiceRide.hoursText,
        scooter: choiceRide.scooter,
        span: choiceRide.span,
        legs: choiceRide.legs,
        turnaround: choicePlan.turnaround || null,
        plan: choicePlan,
      };
    };
    const choiceViews = choices.map(viewFor);
    rows.push({
      date: isoDate,
      label: dayLabel(isoDate),
      holidayNote: holiday?.note || "",
      hours: planned,
      asked: ordersMode ? orderGoal : goalMode ? goal : hours,
      goal: goalMode ? goal : null,
      goalChip: goalMode || ordersMode ? plan.goalChip : "",
      cap: plan.cap || (goalMode || ordersMode || coversAsk(plan, hours) ? "" : (plan.summary || "")),
      skipNotes: plan.skipNotes || [],
      windNote: plan.windNote || "",
      off: false,
      ok: goalMode || ordersMode ? Boolean(plan.reached) : coversAsk(plan, hours),
      error: goalMode || ordersMode ? (plan.cap || "") : (coversAsk(plan, hours) ? "" : (plan.cap || plan.summary || "")),
      windows,
      when: windows.map((win) => win.when).join(" + ") || plan.summary || "",
      score,
      band,
      verdict: verdictFor(band),
      pay: money,
      payLabel: money.label,
      split: Boolean(plan.split),
      kit: ride.kit,
      lines: ride.lines,
      timeOut: ride.timeOut,
      hoursText: ride.hoursText,
      scooter: ride.scooter,
      span: ride.span,
      legs: ride.legs,
      turnaround: plan.turnaround || null,
      looseness,
      tag: looseness.show ? looseness.label : "",
      plan,
      choices: choiceViews,
      pick: 0,
    });
  }

  const dayCount = rows.length;
  const hourLabel = compactHours(totalHours).replace(" hr", " hr");
  const summary = `${dayCount} day${dayCount === 1 ? "" : "s"} · ${hourLabel} total · ~$${Math.round(payLow)}–$${Math.round(payHigh)} est.`;
  return {
    ok: true,
    prefs,
    dates,
    days: rows,
    totalHours,
    payLow: Math.round(payLow),
    payHigh: Math.round(payHigh),
    summary,
    note: anyLoose ? LOOSE_NOTE : "",
    pace,
  };
}

export function applyWeekChoice(day, pick) {
  const choices = day?.choices || [];
  if (!choices.length) return day;
  const index = ((Number(pick) || 0) % choices.length + choices.length) % choices.length;
  return { ...day, ...choices[index], choices, pick: index };
}

export function remainingTodayHours(now) {
  const end = endOfDashDay(now);
  return Math.max(0, (end.getTime() - now.getTime()) / 3600000);
}
