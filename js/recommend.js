import { payFromScore } from "./earn.js";
import { estOrdersPerHour, scoreAt, bandFor, verdictFor, windPaceFactor, windPayFactor } from "./score.js";
import { DEFAULT_SCOOTER_ID, formatChargeHours, scooterById, spareScooterIdFor } from "./scooters.js";
import { holidayCloseHour, holidayInfo, isClosedHoliday } from "./holidays.js";
import { cvsOverlapSample } from "./cvs.js";
import { attachRideNotes } from "./skips.js";
import { formatHour, formatTime, zonedParts, zonedTimeToUtc } from "./time.js";
import { TZ } from "./util.js";

/** Stated pack. The plan never treats all 25 as usable. */
export const PACK_MILES = 25;
/** Leave about 5 miles to get home. Always under the 25-mile pack. */
export const SAFE_MILES = 20;
/** Same trip length the rest of Walnut already uses. Not an odometer reading. */
export const MILES_PER_ORDER = 1.7;
/** Default iPhone charge during a mid-shift home stop. */
export const CHARGE_BREAK_MIN = 45;
export const PHONE_CHARGE_MIN = 45;
/** Stairs at 312 N 40th St plus the ride to 40th & Walnut, each home stop. */
export const STAIRS_TURNAROUND_MIN = 10;
export const COMMUTE_MILES_EACH_WAY = 0.5;
export const COMMUTE_ROUND_TRIP_MI = 1;
/**
 * Phone-on-dash assumption. DoorDash plus GPS usually needs a charge before a
 * long evening is over. Walnut uses 3.5 hours unless a plan turns phone charge off.
 */
export const PHONE_DASH_HOURS = 3.5;
export const DASH_START_HOUR = 8;
export const MIN_SPLIT_LEG_HOURS = 1;
const MIN_TAKE_HOURS = 10 / 60;
const MILE_FIELDS = ["miles", "mileage", "distanceMi", "distanceMiles"];
const MIN_MEASURED = 5;
const HOUR_STEP = 0.25;

export const OUT_UNTIL_CHOICES = [
  { id: "16:00", label: "4 PM" },
  { id: "17:00", label: "5 PM" },
  { id: "18:00", label: "6 PM" },
  { id: "19:00", label: "7 PM" },
  { id: "20:00", label: "8 PM" },
  { id: "21:00", label: "9 PM" },
  { id: "22:00", label: "10 PM" },
  { id: "23:00", label: "11 PM" },
  { id: "23:59", label: "Midnight" },
  { id: "01:00", label: "1 AM" },
  { id: "02:00", label: "2 AM" },
  { id: "03:00", label: "3 AM" },
];

export function normalizeOutUntil(value) {
  const raw = String(value || "23:59");
  return OUT_UNTIL_CHOICES.some((row) => row.id === raw) ? raw : "23:59";
}

export function outUntilLabel(value) {
  const id = normalizeOutUntil(value);
  return OUT_UNTIL_CHOICES.find((row) => row.id === id)?.label || "Midnight";
}

export function planCutoffLabel(isoDate, outUntil, end) {
  const closeHour = holidayCloseHour(isoDate);
  if (closeHour != null && end instanceof Date) {
    const parts = zonedParts(end);
    if (parts.hour === closeHour && parts.minute === 0) {
      const hour12 = closeHour % 12 || 12;
      return `${hour12} ${closeHour >= 12 ? "PM" : "AM"}`;
    }
  }
  return outUntilLabel(outUntil);
}

export function phoneRuntimeHours(phonePct) {
  return Math.max(0, Math.round(PHONE_DASH_HOURS * (clampBatteryPct(phonePct, 100) / 100) * 100) / 100);
}

export function phoneAfterDash(phonePct, hours) {
  const start = clampBatteryPct(phonePct, 100);
  const used = PHONE_DASH_HOURS > 0 ? Math.min(1, Math.max(0, Number(hours) || 0) / PHONE_DASH_HOURS) : 1;
  return clampBatteryPct(start * (1 - used), 0);
}

export function phoneAfterBreakCharge(phonePct, breakPhoneMin) {
  const pct = clampBatteryPct(phonePct, 0);
  const mins = Math.max(0, Number(breakPhoneMin) || 0);
  if (mins >= PHONE_CHARGE_MIN) return 100;
  if (mins <= 0) return pct;
  return clampBatteryPct(pct + (100 - pct) * (mins / PHONE_CHARGE_MIN), 0);
}

export function endOfDashDay(now, timeZone = TZ, outUntil = "23:59") {
  const p = zonedParts(now, timeZone);
  const until = normalizeOutUntil(outUntil);
  const [hour, minute] = until.split(":").map(Number);
  if (hour < 6) {
    const todayCut = zonedTimeToUtc(p.year, p.month, p.day, hour, minute, timeZone);
    if (now.getTime() < todayCut.getTime() && p.hour < 6) return todayCut;
    const next = new Date(Date.UTC(p.year, p.month - 1, p.day + 1));
    return zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), hour, minute, timeZone);
  }
  return zonedTimeToUtc(p.year, p.month, p.day, hour, minute, timeZone);
}

export function remainingDashHours(now, end = endOfDashDay(now)) {
  return Math.max(0, (end.getTime() - now.getTime()) / 3600000);
}

/** Matthew does not start a dash before 8:00 AM. */
export function dashStartAt(now, timeZone = TZ) {
  const parts = zonedParts(now, timeZone);
  const floor = zonedTimeToUtc(parts.year, parts.month, parts.day, DASH_START_HOUR, 0, timeZone);
  return now.getTime() < floor.getTime() ? floor : now;
}

export function holidayClampedEnd(isoDate, end, timeZone = TZ) {
  const closeHour = holidayCloseHour(isoDate);
  if (closeHour == null || !(end instanceof Date)) return end;
  const [y, m, d] = String(isoDate).split("-").map(Number);
  const close = zonedTimeToUtc(y, m, d, closeHour, 0, timeZone);
  return close.getTime() < end.getTime() ? close : end;
}

export function closedHolidayError(isoDate) {
  if (!isClosedHoliday(isoDate)) return "";
  return holidayInfo(isoDate)?.note || "Most places closed — skip";
}

export function scooterLegHours(scooter, phoneDashHours = PHONE_DASH_HOURS) {
  const phone = Number(phoneDashHours);
  const cap = Number.isFinite(phone) && phone > 0 ? phone : PHONE_DASH_HOURS;
  const runtime = Number(scooter?.steadyHours);
  if (runtime > 0) return Math.min(cap, runtime);
  return cap;
}

export function maxDashHours(opts = {}) {
  const first = scooterLegHours(opts.scooter, opts.phoneDashHours);
  if (opts.mode === "one") return first;
  const second = opts.mode === "swap" ? opts.spareScooter : opts.scooter;
  return first + scooterLegHours(second, opts.phoneDashHours);
}

function hourCapText(hours) {
  const n = Math.round(Number(hours) * 10) / 10;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/** Explain a missed $ / orders goal without blaming the cutoff unless the clock actually ran out. */
export function shortfallCap({
  reached,
  plannedHours,
  planEndMs,
  dayEndMs,
  slots,
  hoursLow,
  hoursHigh,
  goalLabel,
  opts,
  cutoff,
} = {}) {
  if (reached) return "";
  const rideableHours = (slots || [])
    .filter((slot) => slot && slot.rideable !== false && slot.safetyLevel !== "stop" && slot.safetyLevel !== "poor")
    .reduce((sum, slot) => sum + (Number(slot.hours) || 0), 0);
  const maxHours = maxDashHours(opts);
  const planned = Number(plannedHours) || 0;
  const needed = Number(hoursHigh) > 0 ? Number(hoursHigh) : Number(hoursLow) > 0 ? Number(hoursLow) : planned;
  const hitRuntime = planned >= maxHours - 0.2;
  const endsAtCutoff = Number.isFinite(planEndMs) && Number.isFinite(dayEndMs) && planEndMs >= dayEndMs - 12 * 60000;
  const battery = `Scooter battery cap (~${hourCapText(maxHours)} hr) — short of ${goalLabel}`;
  if (hitRuntime) return battery;
  if (endsAtCutoff && rideableHours + 0.25 >= needed) return `Not enough hours left before ${cutoff}.`;
  if (rideableHours + 0.25 < needed) return `Rideable hours too short for ${goalLabel}`;
  if (endsAtCutoff) return `Not enough hours left before ${cutoff}.`;
  return battery;
}

export function parseDashHours(raw) {
  if (raw == null || String(raw).trim() === "") return { error: "Enter how many hours you want to dash." };
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n)) return { error: "That isn't a number of hours. Try 3 or 2.5." };
  if (n <= 0) return { error: "Enter more than zero hours." };
  if (n < 0.5) return { error: "Ask for at least 30 minutes." };
  return { hours: Math.round(n * 100) / 100 };
}

export function formatHours(hours) {
  const q = Math.round(Number(hours) * 10) / 10;
  if (!Number.isFinite(q) || q <= 0) return "0 hours";
  if (Math.abs(q - 0.5) < 0.05) return "30 minutes";
  if (Math.abs(q - Math.round(q)) < 0.05) {
    const n = Math.round(q);
    return n === 1 ? "1 hour" : `${n} hours`;
  }
  return `${q} hours`;
}

export function formatRemaining(hours) {
  const mins = Math.max(0, Math.round(Number(hours) * 60));
  if (mins <= 0) return "no time";
  const hh = Math.floor(mins / 60);
  const mm = mins % 60;
  if (hh <= 0) return `${mm} minute${mm === 1 ? "" : "s"}`;
  if (mm === 0) return hh === 1 ? "1 hour" : `${hh} hours`;
  return `${hh} hour${hh === 1 ? "" : "s"} ${mm} minute${mm === 1 ? "" : "s"}`;
}

export function formatMinutes(mins) {
  const n = Math.max(0, Math.round(Number(mins)));
  if (n < 60) return `${n} min`;
  const hh = Math.floor(n / 60);
  const mm = n % 60;
  if (mm === 0) return hh === 1 ? "1 hour" : `${hh} hours`;
  return `${hh} hour${hh === 1 ? "" : "s"} ${mm} min`;
}

export function compactHours(hours) {
  const q = Math.round(Number(hours) * 10) / 10;
  if (!Number.isFinite(q) || q <= 0) return "0 hr";
  if (Math.abs(q - Math.round(q)) < 0.05) return `${Math.round(q)} hr`;
  return `${q} hr`;
}

export function compactClock(hours) {
  const mins = Math.max(0, Math.round(Number(hours) * 60));
  const hh = Math.floor(mins / 60);
  const mm = mins % 60;
  if (hh <= 0) return `${mm}m`;
  if (mm === 0) return `${hh}h`;
  return `${hh}h ${mm}m`;
}

function shiftHours(shift) {
  const named = Number(shift?.hours);
  if (named > 0) return named;
  const a = Date.parse(shift?.start);
  const b = Date.parse(shift?.end);
  if (Number.isFinite(a) && Number.isFinite(b) && b > a) return (b - a) / 3600000;
  return 0;
}

function shiftMiles(shift) {
  for (const key of MILE_FIELDS) {
    const n = Number(shift?.[key]);
    if (n > 0) return n;
  }
  return 0;
}

/**
 * Miles per dash hour from saved shifts, when those shifts actually recorded miles.
 * Fewer than five is not enough. The figure used is the faster quartile, so a
 * stretch ends before the pack is empty. Orders are not miles.
 */
export function milesPaceFromShifts(shifts) {
  const samples = [];
  for (const shift of shifts || []) {
    const hours = shiftHours(shift);
    const miles = shiftMiles(shift);
    if (!(hours >= 0.25) || !(miles > 0)) continue;
    const mph = miles / hours;
    if (mph > PACK_MILES) continue;
    samples.push(mph);
  }
  if (samples.length < MIN_MEASURED) {
    const few = samples.length
      ? `Only ${samples.length} saved dash${samples.length === 1 ? "" : "es"} include miles, which is too few to measure a pace.`
      : "No saved dash includes miles, so this is not a measured pace.";
    return {
      measured: false,
      n: samples.length,
      mph: null,
      note: `${few} It uses Walnut's delivery pace, about 2.5 to 4.7 orders an hour, times 1.7 miles a delivery. That 1.7 is the usual trip, not your odometer.`,
    };
  }
  const sorted = samples.slice().sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.75) - 1));
  const mph = Math.round(sorted[idx] * 10) / 10;
  return {
    measured: true,
    n: samples.length,
    mph,
    note: `About ${mph} miles an hour, from the faster side of ${samples.length} dashes that logged miles, so a stretch ends with charge left.`,
  };
}

export function milesPerHour(score, pace, gustMph = null) {
  const base = pace?.measured && pace.mph > 0 ? pace.mph : estOrdersPerHour(score) * MILES_PER_ORDER;
  return base * windPaceFactor(gustMph);
}

export function safeMilesFor(rangeFactor, scooter = null) {
  const factor = Number.isFinite(rangeFactor) ? Math.min(1, Math.max(0.4, rangeFactor)) : 1;
  const mild = Number(scooter?.safeMildMi) > 0 ? Number(scooter.safeMildMi) : SAFE_MILES;
  const miles = mild * factor;
  return Math.round(miles * 10) / 10;
}

export function clampBatteryPct(value, fallback = 100) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(0, Math.round(n / 5) * 5));
}

/** Minutes to reach 100%, linear in the missing charge. */
export function remainingChargeMinutes(batteryPct, fullChargeHours) {
  const pct = clampBatteryPct(batteryPct);
  if (pct >= 100) return 0;
  const hours = Number(fullChargeHours);
  if (!Number.isFinite(hours) || hours <= 0) return 0;
  return Math.round((1 - pct / 100) * hours * 60);
}

export function chargeMinutesTo(fromPct, toPct, fullChargeHours) {
  const from = clampBatteryPct(fromPct);
  const to = clampBatteryPct(toPct);
  if (to <= from) return 0;
  const hours = Number(fullChargeHours);
  if (!Number.isFinite(hours) || hours <= 0) return 0;
  return Math.round(((to - from) / 100) * hours * 60);
}

export function chargeReadout(batteryPct, scooter) {
  const pct = clampBatteryPct(batteryPct);
  if (pct >= 100) return "Full";
  return `${pct}% · ${compactClock(remainingChargeMinutes(pct, scooter?.fullChargeHours) / 60)} to full`;
}

export function phoneChargeMinutes(phonePct) {
  const pct = clampBatteryPct(phonePct);
  if (pct >= 100) return 0;
  return Math.round((1 - pct / 100) * PHONE_CHARGE_MIN);
}

export function phoneReadout(phonePct) {
  const pct = clampBatteryPct(phonePct);
  if (pct >= 100) return "Full";
  return `${pct}% · ${phoneChargeMinutes(pct)}m to full`;
}

export function clampBreakMin(value, fallback = PHONE_CHARGE_MIN) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(PHONE_CHARGE_MIN, Math.max(0, Math.round(n / 5) * 5));
}

export function safeMilesAtBattery(rangeFactor, batteryPct = 100, scooter = null) {
  return Math.round(safeMilesFor(rangeFactor, scooter) * (clampBatteryPct(batteryPct) / 100) * 10) / 10;
}

/** Delivery miles left after the 1.0-mile home ↔ 40th & Walnut round trip. */
export function usableMilesFor(rangeFactor, batteryPct = 100, scooter = null) {
  return Math.max(0, Math.round((safeMilesAtBattery(rangeFactor, batteryPct, scooter) - COMMUTE_ROUND_TRIP_MI) * 10) / 10);
}

export function departureBatteryPct(startPct, waitHours, chargeHours) {
  const start = clampBatteryPct(startPct);
  const wait = Math.max(0, Number(waitHours) || 0);
  const hours = Number(chargeHours);
  if (!(hours > 0) || wait <= 0) return start;
  return Math.min(100, Math.round(start + (wait / hours) * 100));
}

export function minBatteryForMiles(requiredMiles, weatherSafeRange) {
  if (!(weatherSafeRange > 0)) return 100;
  return Math.min(100, Math.ceil((requiredMiles / weatherSafeRange) * 100));
}

export function normalizeDashOptions(raw = {}) {
  const scooter = scooterById(raw.scooterId || DEFAULT_SCOOTER_ID);
  const spareScooter = scooterById(spareScooterIdFor({ scooterId: scooter.id, spareScooterId: raw.spareScooterId }));
  const mode = raw.mode === "recharge" ? "recharge" : raw.mode === "swap" ? "swap" : "one";
  const phonePct = raw.phonePct != null ? clampBatteryPct(raw.phonePct, 100) : raw.phoneCharge === false ? 100 : 100;
  const breakPhoneMin = raw.breakPhoneMin != null
    ? clampBreakMin(raw.breakPhoneMin)
    : raw.phoneCharge === false
      ? 0
      : clampBreakMin(raw.phoneChargeMin, PHONE_CHARGE_MIN);
  const overrides = raw.rangeOverrides && typeof raw.rangeOverrides === "object" ? raw.rangeOverrides : {};
  const withRange = (row) => {
    const n = Number(overrides[row.id]);
    return Number.isFinite(n) && n >= 5 ? { ...row, safeMildMi: n } : row;
  };
  const phoneDashHours = raw.phoneDashHours != null
    ? clampNum(raw.phoneDashHours, 0.25, 8, PHONE_DASH_HOURS)
    : Math.max(0.25, phoneRuntimeHours(phonePct));
  return {
    mode,
    scooterId: scooter.id,
    scooter: withRange(scooter),
    spareScooterId: spareScooter.id,
    spareScooter: withRange(spareScooter),
    rangeOverrides: overrides,
    outUntil: normalizeOutUntil(raw.outUntil),
    phonePct,
    phoneCharge: breakPhoneMin > 0,
    phoneChargeMin: breakPhoneMin,
    breakPhoneMin,
    phoneDashHours,
    batteryPct: clampBatteryPct(raw.batteryPct, 100),
    spareBatteryPct: clampBatteryPct(raw.spareBatteryPct, 100),
  };
}

export function leftoverBatteryPct(startPct, miles, usableMiles) {
  const start = clampBatteryPct(startPct);
  if (!(usableMiles > 0)) return 0;
  const used = Math.min(1, Math.max(0, Number(miles) / usableMiles));
  return clampBatteryPct(start * (1 - used), 0);
}

export function turnaroundFor(options, leftoverPct = 0) {
  const opts = normalizeDashOptions(options);
  const phoneMin = opts.breakPhoneMin;
  const stairsMin = STAIRS_TURNAROUND_MIN;
  if (opts.mode === "swap") {
    const minutes = stairsMin + phoneMin;
    const bits = [`Swap scooter · ${opts.spareScooter.shortName}`];
    if (phoneMin) bits.push(`${phoneMin}m phone`);
    bits.push(`${stairsMin}m stairs/ride`);
    if (opts.spareBatteryPct < 100) bits.push(`2nd ${chargeReadout(opts.spareBatteryPct, opts.spareScooter)}`);
    return {
      minutes,
      hours: minutes / 60,
      kind: "swap",
      why: bits.join(" · "),
      phoneMin,
      stairsMin,
      rechargeMin: 0,
    };
  }
  const startPct = leftoverPct == null ? 0 : clampBatteryPct(leftoverPct, 0);
  const rechargeMin = remainingChargeMinutes(startPct, opts.scooter.fullChargeHours) || (startPct >= 100 ? 0 : Math.round(opts.scooter.fullChargeHours * 60));
  const homeMin = Math.max(rechargeMin, phoneMin);
  const minutes = stairsMin + homeMin;
  const chargeLabel = startPct <= 0
    ? `~${opts.scooter.fullChargeHours}h`
    : compactClock(rechargeMin / 60);
  const bits = [`Recharge ${opts.scooter.shortName} (${chargeLabel})`];
  bits.push(`${stairsMin}m stairs/ride`);
  return {
    minutes,
    hours: minutes / 60,
    kind: "recharge",
    why: bits.join(" · "),
    phoneMin,
    stairsMin,
    rechargeMin,
    leftoverPct: startPct,
  };
}

function clampNum(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** Same cutoff as the Now strip's "Sit this one out." */
const SIT_OUT_SCORE = 35;

function safetyReasonFor(scored) {
  const level = scored.safety?.level;
  if (level === "stop" || level === "poor") return scored.safety.call || scored.safety.notes?.[0] || scored.safety.label || "";
  if (level === "caution") return scored.safety.notes?.[0] || "";
  return "";
}

/**
 * One slot per Next-hours bar: now, then now + 1 hour, and so on, through 11:59 PM.
 * A slot that starts at 8:52 still covers 9:00–9:50, so it is scored from that overlap.
 */
/** Score a planner slot from the CVS overlap when that slot still covers 9:00–9:50. */
export function scorePlanSlot(start, end, ctx, now = null) {
  const clock = ctx?.now instanceof Date ? ctx.now : now || start;
  const clockParts = zonedParts(clock);
  const sameDay = zonedParts(start).isoDate === clockParts.isoDate;
  const windowStillOpen = clockParts.hour < 9 || (clockParts.hour === 9 && clockParts.minute <= 50);
  const cvsAt = sameDay && windowStillOpen ? cvsOverlapSample(start, end) : null;
  return scoreAt(cvsAt || start, { ...(ctx || {}), now: clock, planning: !cvsAt });
}

export function buildSlots(now, end, ctx) {
  const slots = [];
  const endMs = end.getTime();
  const origin = now.getTime();
  for (let i = 0; origin + i * 3600000 < endMs - 1000; i++) {
    const startMs = origin + i * 3600000;
    const endSlot = Math.min(endMs, startMs + 3600000);
    const dur = endSlot - startMs;
    if (dur < MIN_TAKE_HOURS * 3600000) break;
    const start = new Date(startMs);
    const scored = scorePlanSlot(start, new Date(endSlot), ctx, now);
    const level = scored.safety?.level || "unknown";
    const rideable = level === "good" || level === "caution" || level === "unknown";
    slots.push({
      start,
      end: new Date(endSlot),
      startMs,
      endMs: endSlot,
      hours: dur / 3600000,
      score: scored.score,
      rideable,
      safetyLevel: level,
      safetyReason: safetyReasonFor(scored),
      rangeFactor: scored.ride?.rangeFactor ?? null,
      gustMph: scored.ride?.gustMph ?? scored.wx?.gustMph ?? null,
      payFactor: windPayFactor(scored.ride?.gustMph ?? scored.wx?.gustMph),
      paceFactor: windPaceFactor(scored.ride?.gustMph ?? scored.wx?.gustMph),
      unconfirmed: Boolean(scored.unconfirmed),
      weatherMissing: Boolean(scored.weatherMissing),
      why: scored.why || "",
      verdict: scored.verdict || "",
      comparison: scored.comparison || "",
    });
  }
  return slots;
}

function canRide(slot) {
  if (!slot || slot.rideable === false) return false;
  return slot.safetyLevel !== "stop" && slot.safetyLevel !== "poor";
}

function sitOut(slot) {
  return Boolean(slot) && (slot.score < SIT_OUT_SCORE || !canRide(slot));
}

/** Demand band, unless this ride is rough or unsafe. Then the ride call wins. */
export function dashVerdict(score, pieces) {
  const rough = (pieces || []).find((piece) => piece.safetyLevel === "poor" || piece.safetyLevel === "stop");
  if (rough) return rough.safetyReason || (rough.safetyLevel === "stop" ? "Don't ride" : "Rough ride");
  return verdictFor(bandFor(Math.round(score)));
}

function normalizeSlot(slot) {
  const startMs = slot.startMs ?? (slot.start instanceof Date ? slot.start.getTime() : Date.parse(slot.start));
  const endMs = slot.endMs ?? (slot.end instanceof Date ? slot.end.getTime() : Date.parse(slot.end));
  const hours = slot.hours ?? (endMs - startMs) / 3600000;
  return { ...slot, startMs, endMs, hours };
}

function takePiece(slot, take, pace, startMs = slot.startMs) {
  const endMs = startMs + take * 3600000;
  return {
    ...slot,
    take,
    hours: take,
    startMs,
    endMs,
    miles: take * milesPerHour(slot.score, pace, slot.gustMph),
  };
}

function slotsAfter(slots, readyMs) {
  if (readyMs == null) return slots;
  const out = [];
  for (const slot of slots) {
    if (slot.endMs <= readyMs + 1000) continue;
    if (slot.startMs >= readyMs - 1000) {
      out.push(slot);
      continue;
    }
    const startMs = readyMs;
    const hours = (slot.endMs - startMs) / 3600000;
    if (hours < MIN_TAKE_HOURS - 1e-6) continue;
    out.push({
      ...slot,
      start: new Date(startMs),
      startMs,
      hours,
    });
  }
  return out;
}

function windowView(pieces, pace, batteryPct = 100, scooter = null) {
  const hours = pieces.reduce((sum, piece) => sum + piece.take, 0);
  const score = hours ? pieces.reduce((sum, piece) => sum + piece.score * piece.take, 0) / hours : 0;
  const miles = pieces.reduce((sum, piece) => sum + piece.miles, 0);
  const factors = pieces.map((piece) => piece.rangeFactor).filter((n) => Number.isFinite(n));
  const packSafe = factors.length ? Math.min(...factors.map((factor) => safeMilesFor(factor, scooter))) : safeMilesFor(1, scooter);
  const safeMiles = safeMilesAtBattery(factors.length ? Math.min(...factors) : 1, batteryPct, scooter);
  const usableMiles = Math.max(0, Math.round((safeMiles - COMMUTE_ROUND_TRIP_MI) * 10) / 10);
  return {
    pieces,
    startMs: pieces[0].startMs,
    endMs: pieces[pieces.length - 1].endMs,
    hours,
    score,
    miles,
    safeMiles,
    packSafeMiles: packSafe,
    usableMiles,
    batteryPct: clampBatteryPct(batteryPct),
    rangeAdjusted: factors.length > 0 && Math.min(...factors) < 0.9,
    pace,
  };
}

function growWindow(slots, startIdx, hoursWanted, pace, phoneDashHours, batteryPct = 100, scooter = null) {
  const pieces = [];
  let acc = 0;
  let miles = 0;
  let usable = usableMilesFor(null, batteryPct, scooter);
  let prevEnd = null;
  const capHours = Math.min(hoursWanted, scooterLegHours(scooter, phoneDashHours));
  for (let j = startIdx; j < slots.length && acc < capHours - 0.02; j++) {
    const slot = slots[j];
    if (prevEnd != null && slot.startMs - prevEnd > 60000) break;
    if (!canRide(slot)) break;
    usable = Math.min(usable, usableMilesFor(slot.rangeFactor, batteryPct, scooter));
    const mph = milesPerHour(slot.score, pace, slot.gustMph);
    const roomHours = mph > 0 ? Math.max(0, (usable - miles) / mph) : capHours - acc;
    const take = Math.min(slot.hours, capHours - acc, roomHours);
    if (take <= 1e-6) break;
    if (take < MIN_TAKE_HOURS - 1e-6 && capHours - acc >= MIN_TAKE_HOURS - 1e-6) break;
    pieces.push(takePiece(slot, take, pace, slot.startMs));
    acc += take;
    miles += take * mph;
    prevEnd = slot.startMs + take * 3600000;
    if (take + 1e-6 < slot.hours) break;
  }
  if (!pieces.length) return null;
  const view = windowView(pieces, pace, batteryPct, scooter);
  view.scooterId = scooter?.id || null;
  view.scooterShort = scooter?.shortName || "";
  return view;
}

function chargedPct(startPct, now, startMs, fullChargeHours) {
  if (!(now instanceof Date)) return clampBatteryPct(startPct, 100);
  const waitHours = Math.max(0, (startMs - now.getTime()) / 3600000);
  return departureBatteryPct(startPct, waitHours, fullChargeHours);
}

function windowsCovering(slots, hoursWanted, pace, phoneDashHours, batteryPct = 100, scooter = null, now = null) {
  const found = [];
  for (let i = 0; i < slots.length; i++) {
    const depPct = chargedPct(batteryPct, now, slots[i].startMs, scooter?.fullChargeHours);
    const win = growWindow(slots, i, hoursWanted, pace, phoneDashHours, depPct, scooter);
    if (!win) continue;
    if (win.hours < hoursWanted - 0.02) continue;
    if (win.miles > win.usableMiles + 0.05) continue;
    found.push({ ...win, departurePct: depPct });
  }
  return found;
}

function preferLater(slots, windows, now = null) {
  if (!windows.length || !(now instanceof Date)) return windows;
  const first = slots[0];
  // Only delay an immediate start. Future days and post-recharge legs keep every window.
  if (!first || first.startMs > now.getTime() + 2 * 60000) return windows;
  const later = sitOut(first) ? windows.filter((win) => win.startMs > first.startMs + 60000) : windows;
  return later.length ? later : windows;
}

function bestWindow(slots, windows, now = null) {
  const pool = preferLater(slots, windows, now).slice();
  pool.sort((a, b) => (Math.abs(b.score - a.score) <= 0.05 ? 0 : b.score - a.score) || a.startMs - b.startMs);
  return pool[0] || null;
}

function chooseWindow(slots, hoursWanted, pace, phoneDashHours, batteryPct = 100, scooter = null, now = null) {
  return bestWindow(slots, windowsCovering(slots, hoursWanted, pace, phoneDashHours, batteryPct, scooter, now), now);
}

function hourSplits(hoursWanted) {
  const splits = [];
  if (hoursWanted < MIN_SPLIT_LEG_HOURS * 2 - 1e-9) return splits;
  const minLeg = MIN_SPLIT_LEG_HOURS;
  const maxFirst = hoursWanted - minLeg;
  for (let h1 = minLeg; h1 <= maxFirst + 1e-9; h1 = Math.round((h1 + HOUR_STEP) * 100) / 100) {
    splits.push([h1, Math.round((hoursWanted - h1) * 100) / 100]);
  }
  return splits;
}

function chooseSplit(slots, hoursWanted, pace, opts, now = null) {
  let best = null;
  const leg2Scooter = opts.mode === "swap" ? opts.spareScooter : opts.scooter;
  const leg2StartPct = opts.mode === "swap" ? opts.spareBatteryPct : 100;
  for (const [h1, h2] of hourSplits(hoursWanted)) {
    const phoneAfter1 = phoneAfterDash(opts.phonePct, h1);
    const phoneLeg2 = phoneRuntimeHours(phoneAfterBreakCharge(phoneAfter1, opts.mode === "one" ? 0 : opts.breakPhoneMin));
    const leg1Cap = scooterLegHours(opts.scooter, opts.phoneDashHours);
    const leg2Cap = scooterLegHours(leg2Scooter, phoneLeg2);
    if (h1 > leg1Cap + 0.02 || h2 > leg2Cap + 0.02) continue;
    const firsts = preferLater(slots, windowsCovering(slots, h1, pace, leg1Cap, opts.batteryPct, opts.scooter, now), now);
    firsts.sort((a, b) => b.score - a.score || a.startMs - b.startMs);
    for (const leg1 of firsts) {
      const dep1 = leg1.departurePct ?? opts.batteryPct;
      const leftover = leftoverBatteryPct(dep1, leg1.miles, leg1.usableMiles);
      const turnaround = turnaroundFor({ ...opts, batteryPct: dep1 }, leftover);
      const later = slotsAfter(slots, leg1.endMs + turnaround.minutes * 60000);
      // Keep `now` so a spare can charge while waiting. preferLater ignores this
      // ready time because it is not an immediate start.
      const leg2 = chooseWindow(later, h2, pace, leg2Cap, leg2StartPct, leg2Scooter, now);
      if (!leg2) continue;
      const hours = leg1.hours + leg2.hours;
      const score = (leg1.score * leg1.hours + leg2.score * leg2.hours) / hours;
      const cand = { leg1, leg2, hours, score, turnaround };
      if (
        !best ||
        cand.score > best.score + 0.05 ||
        (Math.abs(cand.score - best.score) <= 0.05 && cand.leg1.startMs < best.leg1.startMs)
      ) {
        best = cand;
      }
    }
  }
  return best;
}

function longestFittingSplit(slots, hoursWanted, pace, opts, now = null) {
  const exact = chooseSplit(slots, hoursWanted, pace, opts, now);
  if (exact) return exact;
  for (let hours = Math.round((hoursWanted - HOUR_STEP) * 100) / 100; hours >= MIN_SPLIT_LEG_HOURS * 2 - 1e-9; hours = Math.round((hours - HOUR_STEP) * 100) / 100) {
    const split = chooseSplit(slots, hours, pace, opts, now);
    if (split && split.hours >= hours - 0.05) return split;
  }
  return null;
}

function hoursShortfallNote(asked, plan, opts, slots) {
  const planned = Number(plan?.plannedHours) || 0;
  if (!(asked > 0) || planned >= asked - 0.05) return "";
  const endMs = slots?.length ? slots[slots.length - 1].endMs : null;
  const stretches = plan?.stretches || [];
  const planEnd = stretches.length ? Date.parse(stretches[stretches.length - 1].end) : null;
  const fit = `${Math.round(planned * 10) / 10} hr`;
  if (endMs != null && planEnd != null && planEnd >= endMs - 15 * 60000) {
    const iso = slots[0]?.start ? zonedParts(slots[0].start).isoDate : "";
    const cutoff = planCutoffLabel(iso, opts.outUntil, endMs ? new Date(endMs) : null);
    return `Not enough hours left before ${cutoff} — best fit ${fit}`;
  }
  if (opts.mode === "recharge") return `Recharge limit — best fit ${fit}`;
  return `Battery limit — best fit ${fit}`;
}

function longestOneBattery(slots, pace, opts, now = null) {
  let best = null;
  const maxHours = Math.min(scooterLegHours(opts.scooter, opts.phoneDashHours), 8);
  for (let hours = maxHours; hours >= 0.5 - 1e-9; hours = Math.round((hours - HOUR_STEP) * 100) / 100) {
    const win = chooseWindow(slots, hours, pace, scooterLegHours(opts.scooter, opts.phoneDashHours), opts.batteryPct, opts.scooter, now);
    if (!win) continue;
    if (!best || win.hours > best.hours + 0.02 || (Math.abs(win.hours - best.hours) <= 0.02 && win.score > best.score)) {
      best = win;
    }
    if (win.hours >= hours - 0.02) break;
  }
  return best;
}

function findBlocked(slots) {
  const stopped = slots.filter((slot) => !canRide(slot));
  const groups = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    const hours = cur.reduce((sum, slot) => sum + slot.hours, 0);
    const score = hours ? cur.reduce((sum, slot) => sum + slot.score * slot.hours, 0) / hours : 0;
    groups.push({
      startMs: cur[0].startMs,
      endMs: cur[cur.length - 1].endMs,
      score,
      reason: cur.find((slot) => slot.safetyReason)?.safetyReason || "The ride isn't safe.",
    });
    cur = [];
  };
  for (const slot of stopped) {
    if (cur.length && slot.startMs - cur[cur.length - 1].endMs > 60000) flush();
    cur.push(slot);
  }
  flush();
  if (!groups.length) return null;
  groups.sort((a, b) => b.score - a.score);
  const best = groups[0];
  if (best.score < 50) return null;
  return best;
}

function splitClock(text) {
  const parts = String(text).split(" ");
  if (parts.length < 2) return { hm: text, ap: "" };
  return { hm: parts.slice(0, -1).join(" "), ap: parts[parts.length - 1] };
}

function spanPhrase(startMs, endMs, nowMs) {
  const endText = formatTime(new Date(endMs));
  const startsNow = nowMs != null && startMs - nowMs < 60000 && startMs >= nowMs - 60000;
  if (startsNow) return `now–${endText}`;
  const startText = formatTime(new Date(startMs));
  const a = splitClock(startText);
  const b = splitClock(endText);
  if (a.ap && a.ap === b.ap) return `${a.hm}–${b.hm} ${b.ap}`;
  return `${startText}–${endText}`;
}

function milesLabel(n) {
  const r = Math.round(Number(n) * 10) / 10;
  if (Math.abs(r - Math.round(r)) < 0.05) return String(Math.round(r));
  return String(r);
}

function notableLeg(win, forcedNow = false) {
  if (forcedNow) return "Sit this out";
  const rough = win.pieces.find((piece) => piece.safetyLevel === "poor" || piece.safetyLevel === "stop");
  if (rough) return rough.safetyReason || "Rough ride";
  const caution = win.pieces.find((piece) => piece.safetyLevel === "caution" && piece.safetyReason);
  if (caution) return caution.safetyReason;
  if (win.pieces.every((piece) => piece.weatherMissing)) return "No hourly weather";
  return "";
}

function packMiles(win) {
  return Math.round((win.miles + COMMUTE_ROUND_TRIP_MI) * 10) / 10;
}

function spacedWhen(text) {
  return String(text || "").replace(/–/g, " – ");
}

function legDetail(win, extra = "") {
  const verdict = dashVerdict(win.score, win.pieces);
  const bits = [`Score ${Math.round(win.score)} (${verdict})`, compactHours(win.hours), `~${milesLabel(packMiles(win))} mi`];
  if (extra) bits.push(extra);
  return bits.join(" · ");
}

function tripPay(win) {
  const pay = payFromScore(win.score);
  const factor = win.hours
    ? (win.pieces || []).reduce((sum, piece) => sum + (Number(piece.payFactor) || 1) * (Number(piece.take) || Number(piece.hours) || 0), 0) / win.hours
    : 1;
  const low = Math.max(0, Math.round(pay.low * win.hours * factor));
  const high = Math.max(low, Math.round(pay.high * win.hours * factor));
  const orders = estOrdersPerHour(win.score) * win.hours * factor;
  const orderLow = Math.max(1, Math.round(orders - 0.4));
  const orderHigh = Math.max(orderLow, Math.round(orders + 0.4));
  return {
    payChip: `~$${low}–$${high}`,
    orderChip: orderLow === orderHigh ? `~${orderLow} orders` : `~${orderLow}–${orderHigh} orders`,
    orders: Math.round(orders * 10) / 10,
  };
}

function legCard(win, { leg, when, alt = false, forcedNow = false, oneTrip = false, short = false, extraChips = [] }) {
  const notable = notableLeg(win, forcedNow);
  const score = Math.round(win.score);
  const verdict = dashVerdict(win.score, win.pieces);
  const band = bandFor(score);
  const money = tripPay(win);
  const scooterBit = win.scooterShort || "";
  const tag = short ? "GO NOW · SHORT" : oneTrip ? "1 TRIP" : alt ? "1 BATTERY" : scooterBit ? `LEG ${leg} · ${scooterBit}` : `LEG ${leg}`;
  return {
    kind: "go",
    leg,
    tag,
    when: spacedWhen(when),
    score,
    band,
    verdict,
    hoursLabel: compactHours(win.hours),
    milesLabel: `~${milesLabel(packMiles(win))} mi`,
    chips: [scooterBit, compactHours(win.hours), `~${milesLabel(packMiles(win))} mi`, money.orderChip, money.payChip, notable, ...extraChips].filter(Boolean),
    text: `${short ? "Go now" : oneTrip ? "1 trip" : alt ? "1 battery" : forcedNow ? "Best left" : `Leg ${leg}`} · ${when}`,
    detail: legDetail(win, notable),
    reason: notable,
  };
}

function planSummary({ split, fallback, oneTrip, activeHours, clockHours, note }) {
  if (oneTrip) {
    const base = `1 trip · ${compactHours(activeHours)}`;
    return note ? `${base} · ${note}` : base;
  }
  if (fallback) return `1 battery · ${compactHours(activeHours)} dashing`;
  if (split) return `2 legs · ${compactHours(activeHours)} dashing · ${compactClock(clockHours)} total`;
  return `1 leg · ${compactHours(activeHours)} dashing`;
}

function weatherFactor(slots) {
  const factors = (slots || []).map((slot) => slot.rangeFactor).filter((n) => Number.isFinite(n));
  return factors.length ? Math.min(...factors) : 1;
}

function assumptionRows({ slots, pace, opts, win, now, charge, need }) {
  const rows = [];
  if (slots?.[0] && sitOut(slots[0])) rows.push({ label: "Now", value: `${Math.round(slots[0].score)} · Sit it out` });
  else if (slots?.[0]) rows.push({ label: "Now", value: `${Math.round(slots[0].score)} · ${dashVerdict(slots[0].score, [slots[0]])}` });
  const mild = opts.scooter.safeMildMi;
  const today = win?.packSafeMiles ?? safeMilesFor(weatherFactor(slots), opts.scooter);
  rows.push({ label: "Scooter", value: `${opts.scooter.shortName} · ${mild} mi mild → ${milesLabel(today)} mi today` });
  if (opts.mode === "swap") {
    const spareToday = safeMilesFor(weatherFactor(slots), opts.spareScooter);
    rows.push({ label: "2nd scooter", value: `${opts.spareScooter.shortName} · ${opts.spareScooter.safeMildMi} mi mild → ${milesLabel(spareToday)} mi today` });
  }
  if (charge) rows.push({ label: "Charge", value: charge });
  else if (need) rows.push({ label: "Charge", value: need });
  else if (opts.mode === "swap") rows.push({ label: "Charge", value: `${opts.scooter.shortName} ${opts.batteryPct}% · ${opts.spareScooter.shortName} ${opts.spareBatteryPct}%` });
  else rows.push({ label: "Charge", value: `${opts.batteryPct}% now` });
  rows.push({ label: "Commute", value: "1.0 mi round trip (312 N 40th ↔ 40th & Walnut)" });
  rows.push({
    label: "Pace est.",
    value: pace?.measured ? `${pace.mph} mi/hr measured` : "2.5–4.7 orders/hr · ~1.7 mi/order (estimated, not odometer)",
  });
  if (win?.rangeAdjusted) rows.push({ label: "Weather", value: `Cold or wind · ${milesLabel(win.packSafeMiles)} mi safe today` });
  return rows;
}

function rangeNotes(win, pace, opts) {
  return assumptionRows({ slots: win?.pieces, pace, opts, win }).map((row) => `${row.label}: ${row.value}`);
}

function thinNotes(pieces, hours) {
  const notes = [];
  const thinHours = pieces.filter((piece) => piece.unconfirmed).reduce((sum, piece) => sum + piece.take, 0);
  const missingHours = pieces.filter((piece) => piece.weatherMissing).reduce((sum, piece) => sum + piece.take, 0);
  const thin = hours > 0 && thinHours / hours >= 0.5;
  if (thin) {
    notes.push("Thin read. You haven't rated most of these hours on this phone, so this follows the usual pattern, today's weather, and the calendar.");
  }
  if (hours > 0 && missingHours / hours >= 0.5) {
    notes.push("Hourly weather isn't in for most of this, so it's the usual time of day plus the calendar.");
  }
  return { notes, thin };
}

function blockedLine(slots) {
  const blocked = findBlocked(slots);
  if (!blocked) return { blocked: null, line: null };
  return {
    blocked: {
      start: new Date(blocked.startMs).toISOString(),
      end: new Date(blocked.endMs).toISOString(),
      score: Math.round(blocked.score),
      reason: blocked.reason,
    },
    line: {
      kind: "skip",
      text: `Skip ${spanPhrase(blocked.startMs, blocked.endMs, null)}`,
      reason: blocked.reason,
    },
  };
}

function publicStretch(win, extra = {}) {
  return {
    start: new Date(win.startMs).toISOString(),
    end: new Date(win.endMs).toISOString(),
    hours: win.hours,
    score: Math.round(win.score),
    payFactor: win.hours
      ? (win.pieces || []).reduce((sum, piece) => sum + (Number(piece.payFactor) || 1) * (Number(piece.take) || Number(piece.hours) || 0), 0) / win.hours
      : 1,
    miles: Math.round(win.miles * 10) / 10,
    packMiles: Math.round((win.miles + COMMUTE_ROUND_TRIP_MI) * 10) / 10,
    safeMiles: win.safeMiles,
    usableMiles: win.usableMiles,
    commuteMiles: COMMUTE_ROUND_TRIP_MI,
    chargeAfter: Boolean(extra.chargeAfter),
    scooterId: win.scooterId || null,
    scooterShort: win.scooterShort || "",
    segments: [
      {
        start: new Date(win.startMs).toISOString(),
        end: new Date(win.endMs).toISOString(),
        hours: win.hours,
      },
    ],
    ...extra.fields,
  };
}

function describeSingle(win, slots, asked, pace, now, opts, extra = {}) {
  const nowMs = now instanceof Date ? now.getTime() : null;
  const lines = [];
  const notes = [];
  const startsNow = nowMs != null && win.startMs - nowMs < 60000;
  const forcedNow = startsNow && sitOut(win.pieces[0]);
  const when = spanPhrase(win.startMs, win.endMs, forcedNow ? null : nowMs);
  lines.push(legCard(win, { leg: 1, when, alt: Boolean(extra.alt), forcedNow, oneTrip: Boolean(extra.oneTrip), short: Boolean(extra.short), extraChips: extra.chips || [] }));
  const skip = blockedLine(slots);
  if (skip.line) lines.push(skip.line);
  const assumptions = assumptionRows({ slots, pace, opts, win, now });
  const thin = thinNotes(win.pieces, win.hours);
  if (thin.thin) assumptions.push({ label: "Read", value: "Thin · usual pattern + weather" });
  notes.push(...assumptions.map((row) => `${row.label}: ${row.value}`));
  const clockHours = win.hours;
  return {
    stretches: [publicStretch(win)],
    lines,
    notes,
    assumptions,
    summary: extra.summary || planSummary({ split: false, fallback: Boolean(extra.alt), oneTrip: Boolean(extra.oneTrip), activeHours: win.hours, clockHours: win.hours, note: extra.note }),
    plannedHours: win.hours,
    clockHours,
    activeHours: win.hours,
    thin: thin.thin,
    charge: null,
    turnaround: null,
    split: false,
    blocked: skip.blocked,
    options: publicOptions(opts),
  };
}

function describeSplit(split, slots, asked, pace, now, opts) {
  const { leg1, leg2, turnaround } = split;
  const nowMs = now instanceof Date ? now.getTime() : null;
  const lines = [];
  const notes = [];
  const firstNow = nowMs != null && leg1.startMs - nowMs < 60000;
  lines.push(legCard(leg1, { leg: 1, when: spanPhrase(leg1.startMs, leg1.endMs, firstNow ? nowMs : null) }));
  const homeStart = leg1.endMs;
  const homeEnd = leg2.startMs;
  const homeMin = Math.max(turnaround.minutes, Math.round((homeEnd - homeStart) / 60000));
  const waitMin = Math.max(0, homeMin - turnaround.minutes);
  const homeReason = waitMin >= 8 ? `${turnaround.why} · Waits for ${formatHour(new Date(homeEnd))}` : turnaround.why;
  const homeWhen = spacedWhen(spanPhrase(homeStart, homeEnd, null));
  lines.push({
    kind: "turnaround",
    tag: "HOME BREAK",
    when: homeWhen,
    duration: compactClock(homeMin / 60),
    chips: homeReason.split(" · "),
    text: `Home · ${spanPhrase(homeStart, homeEnd, null)} (${compactClock(homeMin / 60)})`,
    detail: homeReason,
    reason: homeReason,
  });
  lines.push(legCard(leg2, { leg: 2, when: spanPhrase(leg2.startMs, leg2.endMs, null) }));
  const skip = blockedLine(slots);
  if (skip.line) lines.push(skip.line);
  const activeHours = leg1.hours + leg2.hours;
  const clockHours = (leg2.endMs - leg1.startMs) / 3600000;
  const tighter = leg1.usableMiles <= leg2.usableMiles ? leg1 : leg2;
  const assumptions = assumptionRows({ slots, pace, opts, win: tighter, now });
  notes.push(...assumptions.map((row) => `${row.label}: ${row.value}`));
  const pieces = [...leg1.pieces, ...leg2.pieces];
  const thin = thinNotes(pieces, activeHours);
  notes.push(...thin.notes);
  return {
    stretches: [publicStretch(leg1, { chargeAfter: true }), publicStretch(leg2)],
    lines,
    notes,
    assumptions,
    summary: planSummary({ split: true, activeHours, clockHours }),
    plannedHours: activeHours,
    clockHours,
    activeHours,
    thin: thin.thin,
    charge: {
      at: new Date(leg1.endMs).toISOString(),
      minutes: homeMin,
      neededMinutes: turnaround.minutes,
      miles: Math.round(leg1.miles * 10) / 10,
      safeMiles: leg1.safeMiles,
    },
    turnaround: {
      start: new Date(homeStart).toISOString(),
      end: new Date(homeEnd).toISOString(),
      minutes: homeMin,
      neededMinutes: turnaround.minutes,
      why: homeReason,
      kind: turnaround.kind,
    },
    split: true,
    blocked: skip.blocked,
    options: publicOptions(opts),
  };
}

function publicOptions(opts) {
  return {
    mode: opts.mode,
    scooterId: opts.scooterId,
    scooterName: opts.scooter.name,
    spareScooterId: opts.spareScooterId,
    spareScooterName: opts.spareScooter.name,
    phonePct: opts.phonePct,
    breakPhoneMin: opts.breakPhoneMin,
    phoneCharge: opts.phoneCharge,
    phoneChargeMin: opts.phoneChargeMin,
    phoneDashHours: opts.phoneDashHours,
    fullChargeHours: opts.scooter.fullChargeHours,
    batteryPct: opts.batteryPct,
    spareBatteryPct: opts.spareBatteryPct,
    spareFullChargeHours: opts.spareScooter.fullChargeHours,
  };
}

function emptyPlan(hoursWanted, pace, slots, why) {
  const skip = blockedLine(slots);
  return {
    asked: hoursWanted,
    pace,
    stretches: [],
    lines: [{ kind: "empty", text: why }, skip.line].filter(Boolean),
    notes: [pace.note],
    summary: why,
    plannedHours: 0,
    clockHours: 0,
    activeHours: 0,
    thin: false,
    charge: null,
    turnaround: null,
    split: false,
    blocked: skip.blocked,
  };
}

function waitNote(scooterMin, phoneMin) {
  const wait = Math.max(scooterMin, phoneMin);
  if (wait <= 0) return "";
  if (scooterMin >= phoneMin && scooterMin > 0) return `Charge ${compactClock(scooterMin / 60)} first`;
  return `Phone ${phoneMin}m first`;
}

function windowsWithCharging(slots, hoursWanted, pace, opts, now) {
  const origin = now instanceof Date ? now.getTime() : slots[0]?.startMs;
  const phoneWait = phoneChargeMinutes(opts.phonePct);
  const readySlots = origin != null && phoneWait > 0 ? slotsAfter(slots, origin + phoneWait * 60000) : slots;
  const found = [];
  for (let i = 0; i < readySlots.length; i++) {
    const startMs = readySlots[i].startMs;
    const waitHours = origin != null ? Math.max(0, (startMs - origin) / 3600000) : 0;
    const depPct = departureBatteryPct(opts.batteryPct, waitHours, opts.scooter.fullChargeHours);
    const win = growWindow(readySlots, i, hoursWanted, pace, scooterLegHours(opts.scooter, opts.phoneDashHours), depPct, opts.scooter);
    if (!win || win.hours < hoursWanted - 0.02) continue;
    if (win.miles > win.usableMiles + 0.05) continue;
    found.push({ ...win, departurePct: depPct, waitHours });
  }
  return found;
}

function windowFitsOneCharge(win, pace, opts) {
  if (!win) return false;
  const factors = (win.pieces || []).map((piece) => piece.rangeFactor).filter((n) => Number.isFinite(n));
  const factor = factors.length ? Math.min(...factors) : 1;
  const depPct = win.departurePct ?? opts.batteryPct;
  const usable = usableMilesFor(factor, depPct, opts.scooter);
  const mph = pace?.measured && pace.mph > 0 ? pace.mph : milesPerHour(win.score, pace);
  return win.miles <= usable + 0.05 && win.hours * mph <= usable + 0.05;
}

function chargeFirstLine(now, startMs, fromPct, toPct, phonePct) {
  const chips = [`${fromPct}% → ${toPct}%`];
  if (phonePct < 100) chips.push(`Phone ${phonePct}% → 100%`);
  const mins = Math.max(0, Math.round((startMs - now.getTime()) / 60000));
  return {
    kind: "charge",
    tag: "CHARGE FIRST",
    duration: compactClock(mins / 60),
    when: spacedWhen(spanPhrase(now.getTime(), startMs, now.getTime())),
    chips,
    text: `Charge first · ${spanPhrase(now.getTime(), startMs, now.getTime())}`,
    detail: chips.join(" · "),
    reason: chips.join(" · "),
  };
}

function planOneTrip(slots, hoursWanted, pace, now, opts) {
  const origin = now instanceof Date ? now.getTime() : slots[0]?.startMs;
  const found = windowsWithCharging(slots, hoursWanted, pace, opts, now);
  const fit = bestWindow(slots, found, now);
  const fitsOneCharge = windowFitsOneCharge(fit, pace, opts);
  const factor = fit ? Math.min(...(fit.pieces || []).map((piece) => piece.rangeFactor).filter((n) => Number.isFinite(n)), 1) : 1;
  const todaySafe = safeMilesFor(Number.isFinite(factor) ? factor : 1, opts.scooter);
  const mph = pace?.measured && pace.mph > 0 ? pace.mph : milesPerHour(fit?.score || 50, pace);
  const requiredMiles = hoursWanted * mph + COMMUTE_ROUND_TRIP_MI;
  const minPct = Math.ceil((requiredMiles / Math.max(todaySafe, 0.1)) * 100);
  if (fit && fitsOneCharge) {
    const depPct = fit.departurePct ?? opts.batteryPct;
    const charged = { ...opts, batteryPct: depPct };
    const plan = describeSingle(fit, slots, hoursWanted, pace, now, charged, {
      oneTrip: true,
      summary: planSummary({ oneTrip: true, activeHours: fit.hours, clockHours: fit.hours }),
    });
    if (now instanceof Date && fit.startMs - now.getTime() > 60000 && (opts.batteryPct < 100 || opts.phonePct < 100)) {
      const line = chargeFirstLine(now, fit.startMs, opts.batteryPct, depPct, opts.phonePct);
      plan.lines.unshift(line);
      plan.summary = `1 trip · ${compactHours(fit.hours)} · Charge first`;
      plan.assumptions = assumptionRows({
        slots,
        pace,
        opts,
        win: fit,
        now,
        charge: `${opts.batteryPct}% → ${depPct}% by ${formatTime(new Date(fit.startMs))} (${compactClock((fit.startMs - now.getTime()) / 3600000)})`,
      });
      plan.notes = plan.assumptions.map((row) => `${row.label}: ${row.value}`);
    }
    plan.departurePct = depPct;
    return plan;
  }

  const phoneWait = phoneChargeMinutes(opts.phonePct);
  const readySlots = origin != null && phoneWait > 0 ? slotsAfter(slots, origin + phoneWait * 60000) : slots;
  const capHours = Math.min(hoursWanted, scooterLegHours(opts.scooter, opts.phoneDashHours));
  const capped = growWindow(readySlots, 0, capHours, pace, capHours, opts.batteryPct, opts.scooter)
    || longestOneBattery(readySlots, pace, opts, now);
  const chargeMin = fitsOneCharge ? chargeMinutesTo(opts.batteryPct, Math.max(opts.batteryPct, minPct), opts.scooter.fullChargeHours) : remainingChargeMinutes(opts.batteryPct, opts.scooter.fullChargeHours);
  const readyMs = origin != null ? origin + chargeMin * 60000 : null;
  const endMs = slots.length ? slots[slots.length - 1].endMs : null;
  const missesCutoff = readyMs != null && endMs != null && readyMs + hoursWanted * 3600000 > endMs + 60000;
  const needLine = !fitsOneCharge
    ? `Needs 2nd scooter — exceeds 100% ${opts.scooter.shortName} range`
    : `Needs ≥ ${minPct}% battery · +${compactClock(chargeMin / 60)} charge`;
  const whyLine = !fitsOneCharge
    ? `${compactHours(hoursWanted)} is more than one ${opts.scooter.shortName} charge`
    : missesCutoff && readyMs
      ? `Ready at ${formatTime(new Date(readyMs))} (past 11:59 PM cutoff)`
      : `Charge does not leave ${compactHours(hoursWanted)} before 11:59 PM`;

  if (capped) {
    const plan = describeSingle(capped, slots, hoursWanted, pace, now, opts, {
      oneTrip: true,
      short: true,
      summary: `1 trip · ${compactHours(capped.hours)} · capped`,
    });
    const go = plan.lines.find((line) => line.kind === "go");
    const startsNow = origin != null && capped.startMs - origin < 60000;
    go.tag = startsNow ? "GO NOW · SHORT" : "1 TRIP · CAPPED";
    plan.lines.push({
      kind: "need",
      tag: `TO DO FULL ${compactHours(hoursWanted).toUpperCase()}`,
      text: needLine,
      detail: whyLine,
      reason: whyLine,
    });
    plan.assumptions = assumptionRows({
      slots,
      pace,
      opts,
      win: capped,
      now,
      need: fitsOneCharge ? `${opts.batteryPct}% now · needs ≥${minPct}% for ${compactHours(hoursWanted)}` : `${opts.batteryPct}% now · needs 2nd scooter`,
    });
    plan.notes = plan.assumptions.map((row) => `${row.label}: ${row.value}`);
    plan.fallback = "short";
    return plan;
  }

  const blocked = findBlocked(slots);
  const why = blocked?.reason ? `No rideable window left today. ${blocked.reason}` : "No rideable window left today before 11:59 PM.";
  return emptyPlan(hoursWanted, pace, slots, why);
}

export function planFromSlots(slots, hoursWanted, pace, now = null, options = {}) {
  const normalized = (slots || []).map(normalizeSlot).filter((slot) => slot.endMs > slot.startMs && slot.hours > 0);
  const usedPace = pace || milesPaceFromShifts([]);
  let opts = normalizeDashOptions(options);
  let planSlots = normalized;
  if (opts.mode === "one") {
    return { asked: hoursWanted, pace: usedPace, ...planOneTrip(planSlots, hoursWanted, usedPace, now, opts) };
  }
  const origin = now instanceof Date ? now.getTime() : planSlots[0]?.startMs;
  const phoneWait = phoneChargeMinutes(opts.phonePct);
  let scooterWait = 0;
  if (usableMilesFor(1, opts.batteryPct, opts.scooter) <= 0.2) {
    scooterWait = remainingChargeMinutes(opts.batteryPct, opts.scooter.fullChargeHours);
    opts = { ...opts, batteryPct: 100 };
  }
  const delayMin = Math.max(scooterWait, phoneWait);
  if (origin != null && delayMin > 0) planSlots = slotsAfter(planSlots, origin + delayMin * 60000);
  const single = chooseWindow(planSlots, hoursWanted, usedPace, scooterLegHours(opts.scooter, opts.phoneDashHours), opts.batteryPct, opts.scooter, now);
  if (single) {
    const plan = describeSingle(single, planSlots, hoursWanted, usedPace, now, opts);
    if (now instanceof Date && single.startMs - now.getTime() > 60000 && (opts.batteryPct < 100 || opts.phonePct < 100)) {
      const depPct = single.departurePct ?? opts.batteryPct;
      plan.lines.unshift(chargeFirstLine(now, single.startMs, opts.batteryPct, depPct, opts.phonePct));
    }
    return { asked: hoursWanted, pace: usedPace, ...plan };
  }

  const split = longestFittingSplit(planSlots, hoursWanted, usedPace, opts, now);
  const one = longestOneBattery(planSlots, usedPace, opts, now);
  if (split && (!one || split.hours > one.hours + 0.05 || split.hours >= hoursWanted - 0.05)) {
    const plan = describeSplit(split, normalized, hoursWanted, usedPace, now, opts);
    if (now instanceof Date && split.leg1.startMs - now.getTime() > 60000 && (opts.batteryPct < 100 || opts.phonePct < 100)) {
      const depPct = split.leg1.departurePct ?? opts.batteryPct;
      plan.lines.unshift(chargeFirstLine(now, split.leg1.startMs, opts.batteryPct, depPct, opts.phonePct));
    }
    const short = hoursShortfallNote(hoursWanted, plan, opts, planSlots);
    if (short) {
      plan.cap = short;
      plan.lines.push({ kind: "need", tag: "SHORT", text: short, detail: short, reason: short });
    }
    return { asked: hoursWanted, pace: usedPace, ...plan };
  }

  if (opts.mode === "recharge") {
    const why = hoursShortfallNote(hoursWanted, { plannedHours: one?.hours || 0, stretches: one ? [{ end: new Date(one.endMs).toISOString() }] : [] }, opts, planSlots) || `Recharge won't fit before ${outUntilLabel(opts.outUntil)}.`;
    if (one) {
      const alt = describeSingle(one, planSlots, one.hours, usedPace, now, opts, {
        alt: true,
        summary: planSummary({ split: false, fallback: true, activeHours: one.hours, clockHours: one.hours }),
      });
      alt.lines.unshift({ kind: "empty", text: why });
      alt.notes.unshift(opts.scooter.chargeNote);
      alt.notes.unshift(`A full ${opts.scooter.shortName} charge is about ${formatChargeHours(opts.scooter.fullChargeHours)}, plus the home turnaround.`);
      alt.asked = hoursWanted;
      alt.cap = why;
      alt.fallback = "one-battery";
      return { asked: hoursWanted, pace: usedPace, ...alt };
    }
    return emptyPlan(hoursWanted, usedPace, planSlots, why);
  }

  if (one) {
    const why = hoursShortfallNote(hoursWanted, { plannedHours: one.hours, stretches: [{ end: new Date(one.endMs).toISOString() }] }, opts, planSlots) || `Two legs won't fit before ${outUntilLabel(opts.outUntil)}.`;
    const alt = describeSingle(one, planSlots, one.hours, usedPace, now, opts, {
      alt: true,
      summary: planSummary({ split: false, fallback: true, activeHours: one.hours, clockHours: one.hours }),
    });
    alt.lines.unshift({ kind: "empty", text: why });
    alt.asked = hoursWanted;
    alt.cap = why;
    alt.fallback = "one-battery";
    return { asked: hoursWanted, pace: usedPace, ...alt };
  }

  const blocked = findBlocked(planSlots);
  const why = blocked?.reason
    ? `There isn't a rideable dash left today that covers ${formatHours(hoursWanted)}. ${blocked.reason}`
    : `There isn't enough rideable time left today before 11:59 PM for ${formatHours(hoursWanted)}.`;
  return emptyPlan(hoursWanted, usedPace, planSlots, why);
}

export function recommendDash({ now, hours, ctx, shifts, options } = {}) {
  const opts0 = normalizeDashOptions(options);
  const start = dashStartAt(now);
  const isoDate = zonedParts(now).isoDate;
  const closed = closedHolidayError(isoDate);
  const end = holidayClampedEnd(isoDate, endOfDashDay(now, TZ, opts0.outUntil));
  const remainingHours = remainingDashHours(start, end);
  const cutoff = planCutoffLabel(isoDate, opts0.outUntil, end);
  const holiday = holidayInfo(isoDate);
  const base = { remainingHours, end: end.toISOString(), stretches: [], lines: [], notes: [], plannedHours: 0, holidayNote: holiday?.note || "" };
  if (closed) return { ok: false, ...base, error: closed };
  const parsed = parseDashHours(hours);
  if (parsed.error) return { ok: false, ...base, error: parsed.error };
  const mode = opts0.mode;
  if (remainingHours < parsed.hours - 1 / 120) {
    const canCap = mode === "one" && remainingHours >= 0.5 - 1 / 120;
    if (!canCap) {
      const why =
        remainingHours < MIN_TAKE_HOURS
          ? `Today's dash window ends at ${cutoff}, and there isn't time left for a dash.`
          : `Only ${formatRemaining(remainingHours)} left before ${cutoff}. That's not enough for ${formatHours(parsed.hours)} of dash time.`;
      return { ok: false, ...base, error: why };
    }
  }
  const pace = milesPaceFromShifts(shifts);
  const slots = buildSlots(start, end, ctx || {});
  const plan = planFromSlots(slots, parsed.hours, pace, start, options);
  const scanEnd = endOfDashDay(now, TZ, opts0.outUntil);
  return {
    ok: true,
    ...base,
    ...attachRideNotes(plan, { isoDate, start, end, scanEnd, ctx: ctx || {}, slots }),
    asked: parsed.hours,
    remainingHours,
    end: end.toISOString(),
  };
}
