import { estOrdersPerHour, scoreAt, bandFor, verdictFor } from "./score.js";
import { DEFAULT_SCOOTER_ID, formatChargeHours, scooterById } from "./scooters.js";
import { formatTime, zonedParts, zonedTimeToUtc } from "./time.js";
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
const MIN_TAKE_HOURS = 10 / 60;
const MILE_FIELDS = ["miles", "mileage", "distanceMi", "distanceMiles"];
const MIN_MEASURED = 5;
const HOUR_STEP = 0.25;

export function endOfDashDay(now, timeZone = TZ) {
  const p = zonedParts(now, timeZone);
  return zonedTimeToUtc(p.year, p.month, p.day, 23, 59, timeZone);
}

export function remainingDashHours(now, end = endOfDashDay(now)) {
  return Math.max(0, (end.getTime() - now.getTime()) / 3600000);
}

export function parseDashHours(raw) {
  if (raw == null || String(raw).trim() === "") return { error: "Enter how many hours you want to dash." };
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n)) return { error: "That isn't a number of hours. Try 3 or 2.5." };
  if (n <= 0) return { error: "Enter more than zero hours." };
  if (n < 0.5) return { error: "Ask for at least 30 minutes." };
  return { hours: Math.round(n * 100) / 100 };
}

function hourWord(hours) {
  const q = Math.round(Number(hours) * 10) / 10;
  if (Math.abs(q - Math.round(q)) < 0.05) return `${Math.round(q)}-hour`;
  return `${q}-hour`;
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

export function milesPerHour(score, pace) {
  if (pace?.measured && pace.mph > 0) return pace.mph;
  return estOrdersPerHour(score) * MILES_PER_ORDER;
}

export function safeMilesFor(rangeFactor) {
  const factor = Number.isFinite(rangeFactor) ? Math.min(1, Math.max(0.4, rangeFactor)) : 1;
  const miles = SAFE_MILES * factor;
  return Math.round(Math.min(miles, PACK_MILES - 1) * 10) / 10;
}

/** Delivery miles left after the 1.0-mile home ↔ 40th & Walnut round trip. */
export function usableMilesFor(rangeFactor) {
  return Math.max(0, Math.round((safeMilesFor(rangeFactor) - COMMUTE_ROUND_TRIP_MI) * 10) / 10);
}

export function normalizeDashOptions(raw = {}) {
  const scooter = scooterById(raw.scooterId || DEFAULT_SCOOTER_ID);
  const mode = raw.mode === "recharge" ? "recharge" : "swap";
  const phoneCharge = raw.phoneCharge !== false;
  const phoneChargeMin = clampNum(raw.phoneChargeMin, 0, 180, PHONE_CHARGE_MIN);
  const phoneDashHours = clampNum(raw.phoneDashHours, 1, 8, PHONE_DASH_HOURS);
  return {
    mode,
    scooterId: scooter.id,
    scooter,
    phoneCharge,
    phoneChargeMin: phoneCharge ? phoneChargeMin : 0,
    phoneDashHours: phoneCharge ? phoneDashHours : 12,
  };
}

export function turnaroundFor(options) {
  const opts = normalizeDashOptions(options);
  const phoneMin = opts.phoneChargeMin;
  const stairsMin = STAIRS_TURNAROUND_MIN;
  if (opts.mode === "swap") {
    const minutes = stairsMin + phoneMin;
    const bits = ["swap to the charged scooter"];
    if (phoneMin) bits.push(`${phoneMin} min phone charge`);
    bits.push(`${stairsMin} min stairs and the ride to 40th & Walnut`);
    return {
      minutes,
      hours: minutes / 60,
      kind: "swap",
      why: sentence(bits.join(" · ")),
      phoneMin,
      stairsMin,
      rechargeMin: 0,
    };
  }
  const rechargeMin = Math.round(opts.scooter.fullChargeHours * 60);
  const homeMin = Math.max(rechargeMin, phoneMin);
  const minutes = stairsMin + homeMin;
  const bits = [`full recharge of the ${opts.scooter.shortName}, about ${formatChargeHours(opts.scooter.fullChargeHours)}`];
  if (phoneMin) bits.push(`${phoneMin} min phone charge fits inside that`);
  bits.push(`${stairsMin} min stairs and the ride`);
  return {
    minutes,
    hours: minutes / 60,
    kind: "recharge",
    why: sentence(bits.join(" · ")),
    phoneMin,
    stairsMin,
    rechargeMin,
  };
}

function sentence(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return "";
  const capped = trimmed[0].toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capped) ? capped : `${capped}.`;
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
 * Scoring at :00 and :30 was picking the 9:00–9:50 CVS bump and labeling it "now"
 * while the chart, sampled at 8:55 and 9:55, still showed the mid-30s.
 */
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
    const scored = scoreAt(start, { ...(ctx || {}), now });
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
    miles: take * milesPerHour(slot.score, pace),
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

function windowView(pieces, pace) {
  const hours = pieces.reduce((sum, piece) => sum + piece.take, 0);
  const score = hours ? pieces.reduce((sum, piece) => sum + piece.score * piece.take, 0) / hours : 0;
  const miles = pieces.reduce((sum, piece) => sum + piece.miles, 0);
  const factors = pieces.map((piece) => piece.rangeFactor).filter((n) => Number.isFinite(n));
  const safeMiles = factors.length ? Math.min(...factors.map((factor) => safeMilesFor(factor))) : SAFE_MILES;
  const usableMiles = Math.max(0, Math.round((safeMiles - COMMUTE_ROUND_TRIP_MI) * 10) / 10);
  return {
    pieces,
    startMs: pieces[0].startMs,
    endMs: pieces[pieces.length - 1].endMs,
    hours,
    score,
    miles,
    safeMiles,
    usableMiles,
    rangeAdjusted: factors.length > 0 && Math.min(...factors) < 0.9,
    pace,
  };
}

function growWindow(slots, startIdx, hoursWanted, pace, phoneDashHours) {
  const pieces = [];
  let acc = 0;
  let miles = 0;
  let usable = usableMilesFor(null);
  let prevEnd = null;
  const capHours = Math.min(hoursWanted, phoneDashHours);
  for (let j = startIdx; j < slots.length && acc < capHours - 0.02; j++) {
    const slot = slots[j];
    if (prevEnd != null && slot.startMs - prevEnd > 60000) break;
    if (!canRide(slot)) break;
    usable = Math.min(usable, usableMilesFor(slot.rangeFactor));
    const mph = milesPerHour(slot.score, pace);
    const roomHours = mph > 0 ? Math.max(0, (usable - miles) / mph) : capHours - acc;
    const take = Math.min(slot.hours, capHours - acc, roomHours);
    if (take < MIN_TAKE_HOURS - 1e-6) break;
    pieces.push(takePiece(slot, take, pace, slot.startMs));
    acc += take;
    miles += take * mph;
    prevEnd = slot.startMs + take * 3600000;
    if (take + 1e-6 < slot.hours) break;
  }
  if (!pieces.length) return null;
  return windowView(pieces, pace);
}

function windowsCovering(slots, hoursWanted, pace, phoneDashHours) {
  const found = [];
  for (let i = 0; i < slots.length; i++) {
    const win = growWindow(slots, i, hoursWanted, pace, phoneDashHours);
    if (!win) continue;
    if (win.hours < hoursWanted - 0.02) continue;
    if (win.miles > win.usableMiles + 0.05) continue;
    found.push(win);
  }
  return found;
}

function preferLater(slots, windows) {
  if (!windows.length) return windows;
  const later = slots[0] && sitOut(slots[0]) ? windows.filter((win) => win.startMs > slots[0].startMs + 60000) : windows;
  return later.length ? later : windows;
}

function bestWindow(slots, windows) {
  const pool = preferLater(slots, windows).slice();
  pool.sort((a, b) => b.score - a.score || a.startMs - b.startMs);
  return pool[0] || null;
}

function chooseWindow(slots, hoursWanted, pace, phoneDashHours) {
  return bestWindow(slots, windowsCovering(slots, hoursWanted, pace, phoneDashHours));
}

function hourSplits(hoursWanted) {
  const splits = [];
  const minLeg = hoursWanted >= 2 ? 1 : 0.5;
  const maxFirst = hoursWanted - minLeg;
  for (let h1 = minLeg; h1 <= maxFirst + 1e-9; h1 = Math.round((h1 + HOUR_STEP) * 100) / 100) {
    splits.push([h1, Math.round((hoursWanted - h1) * 100) / 100]);
  }
  if (!splits.length && hoursWanted >= 1) splits.push([hoursWanted / 2, hoursWanted / 2]);
  return splits;
}

function chooseSplit(slots, hoursWanted, pace, opts, turnaround) {
  const readyGap = turnaround.minutes * 60000;
  let best = null;
  for (const [h1, h2] of hourSplits(hoursWanted)) {
    if (h1 > opts.phoneDashHours + 0.02 || h2 > opts.phoneDashHours + 0.02) continue;
    const firsts = preferLater(slots, windowsCovering(slots, h1, pace, opts.phoneDashHours));
    firsts.sort((a, b) => b.score - a.score || a.startMs - b.startMs);
    for (const leg1 of firsts) {
      const later = slotsAfter(slots, leg1.endMs + readyGap);
      const leg2 = chooseWindow(later, h2, pace, opts.phoneDashHours);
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

function longestOneBattery(slots, pace, opts) {
  let best = null;
  const maxHours = Math.min(opts.phoneDashHours, 8);
  for (let hours = maxHours; hours >= 0.5 - 1e-9; hours = Math.round((hours - HOUR_STEP) * 100) / 100) {
    const win = chooseWindow(slots, hours, pace, opts.phoneDashHours);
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

function legReason(win) {
  const top = win.pieces.reduce((best, piece) => (piece.score > best.score ? piece : best), win.pieces[0]);
  let reason = top.comparison || top.why || "";
  if (win.pieces.every((piece) => piece.weatherMissing)) {
    reason = "No hourly weather, so this is the usual pattern and the calendar.";
  }
  const caution = win.pieces.find((piece) => piece.safetyLevel === "caution" && piece.safetyReason);
  if (caution && !reason.includes(caution.safetyReason)) {
    const trimmed = reason.trim();
    const glue = !trimmed || /[.!?]$/.test(trimmed) ? " " : ". ";
    reason = trimmed ? `${trimmed}${glue}${caution.safetyReason}` : caution.safetyReason;
  }
  return reason;
}

function rangeNotes(win, pace, opts) {
  const notes = [];
  notes.push(pace.note);
  notes.push(
    `Each leg keeps ${milesLabel(COMMUTE_ROUND_TRIP_MI)} mile for the round trip from 312 N 40th St to 40th & Walnut. Delivery range on this plan is about ${milesLabel(win.usableMiles)} of the ${milesLabel(win.safeMiles)}-mile safe range.`,
  );
  if (win.rangeAdjusted) notes.push(`Cold or wind cuts the safe range to about ${milesLabel(win.safeMiles)} miles on this plan.`);
  else notes.push("Safe range is 20 miles of the 25-mile pack, leaving about 5 miles to get home.");
  if (opts.phoneCharge) {
    notes.push(`Home stops include a ${opts.phoneChargeMin}-minute iPhone charge. One phone charge is assumed to last about ${formatHours(opts.phoneDashHours)} of dash time.`);
  } else {
    notes.push("Phone charge is off, so a home stop is stairs, the ride, and the scooter swap or recharge.");
  }
  return notes;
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
      reason: `About ${Math.round(blocked.score)}. ${blocked.reason}`,
    },
  };
}

function publicStretch(win, extra = {}) {
  return {
    start: new Date(win.startMs).toISOString(),
    end: new Date(win.endMs).toISOString(),
    hours: win.hours,
    score: Math.round(win.score),
    miles: Math.round(win.miles * 10) / 10,
    packMiles: Math.round(win.miles * 10) / 10,
    safeMiles: win.safeMiles,
    usableMiles: win.usableMiles,
    commuteMiles: COMMUTE_ROUND_TRIP_MI,
    chargeAfter: Boolean(extra.chargeAfter),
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
  let reason = legReason(win);
  if (forcedNow) {
    reason = `The Now screen says sit this one out, about ${Math.round(win.pieces[0].score)}. This is still the only ${hourWord(asked)} block left today. ${reason}`.trim();
  }
  const verdict = dashVerdict(win.score, win.pieces);
  lines.push({
    kind: "go",
    leg: 1,
    text: extra.alt
      ? `Best 1-battery dash is ${when}`
      : forcedNow
        ? `Best block left is ${when}`
        : `Leg 1 · ${when}`,
    detail: `About ${Math.round(win.score)} · ${verdict} · ${formatHours(win.hours)}`,
    reason,
  });
  const skip = blockedLine(slots);
  if (skip.line) lines.push(skip.line);
  if (slots[0] && sitOut(slots[0]) && !startsNow) {
    notes.push(`Not now. The Now screen says sit this one out, about ${Math.round(slots[0].score)}.`);
  }
  notes.push(`No home stop. About ${milesLabel(win.miles)} delivery miles plus ${milesLabel(COMMUTE_ROUND_TRIP_MI)} mile commute, inside the ${milesLabel(win.safeMiles)}-mile safe range.`);
  notes.push(...rangeNotes(win, pace, opts));
  const thin = thinNotes(win.pieces, win.hours);
  notes.push(...thin.notes);
  const clockHours = win.hours;
  return {
    stretches: [publicStretch(win)],
    lines,
    notes,
    summary: extra.summary || `One ${hourWord(win.hours)} leg, the best block before 11:59 PM.`,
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
  lines.push({
    kind: "go",
    leg: 1,
    text: `Leg 1 · ${spanPhrase(leg1.startMs, leg1.endMs, firstNow ? nowMs : null)}`,
    detail: `About ${Math.round(leg1.score)} · ${dashVerdict(leg1.score, leg1.pieces)} · ${formatHours(leg1.hours)}`,
    reason: `${sentence(legReason(leg1))} About ${milesLabel(leg1.miles)} delivery miles, plus ${milesLabel(COMMUTE_ROUND_TRIP_MI)} mile to and from home.`.trim(),
  });
  const homeStart = leg1.endMs;
  const homeEnd = leg2.startMs;
  const homeMin = Math.max(turnaround.minutes, Math.round((homeEnd - homeStart) / 60000));
  const waitMin = Math.max(0, homeMin - turnaround.minutes);
  const homeReason = waitMin >= 8
    ? `${turnaround.why} Home ${formatMinutes(homeMin)}, including ${formatMinutes(waitMin)} until the next strong block.`
    : turnaround.why;
  lines.push({
    kind: "turnaround",
    text: `Home turnaround · ${formatMinutes(homeMin)}`,
    detail: `${formatTime(new Date(homeStart))}–${formatTime(new Date(homeEnd))}`,
    reason: homeReason,
  });
  lines.push({
    kind: "go",
    leg: 2,
    text: `Leg 2 · ${spanPhrase(leg2.startMs, leg2.endMs, null)}`,
    detail: `About ${Math.round(leg2.score)} · ${dashVerdict(leg2.score, leg2.pieces)} · ${formatHours(leg2.hours)}`,
    reason: `${sentence(legReason(leg2))} About ${milesLabel(leg2.miles)} delivery miles, plus ${milesLabel(COMMUTE_ROUND_TRIP_MI)} mile to and from home.`.trim(),
  });
  const skip = blockedLine(slots);
  if (skip.line) lines.push(skip.line);
  if (slots[0] && sitOut(slots[0]) && !firstNow) {
    notes.push(`Not now. The Now screen says sit this one out, about ${Math.round(slots[0].score)}.`);
  }
  const activeHours = leg1.hours + leg2.hours;
  const clockHours = (leg2.endMs - leg1.startMs) / 3600000;
  const tighter = leg1.usableMiles <= leg2.usableMiles ? leg1 : leg2;
  notes.push(...rangeNotes(tighter, pace, opts));
  if (opts.mode === "recharge") notes.push(opts.scooter.chargeNote);
  const pieces = [...leg1.pieces, ...leg2.pieces];
  const thin = thinNotes(pieces, activeHours);
  notes.push(...thin.notes);
  const modeWord = opts.mode === "swap" ? "swap scooters" : "recharge the same scooter";
  return {
    stretches: [publicStretch(leg1, { chargeAfter: true }), publicStretch(leg2)],
    lines,
    notes,
    summary: `Two legs, ${formatHours(activeHours)} of dash time. Home to ${modeWord}, then back out.`,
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
    phoneCharge: opts.phoneCharge,
    phoneChargeMin: opts.phoneChargeMin,
    phoneDashHours: opts.phoneDashHours,
    fullChargeHours: opts.scooter.fullChargeHours,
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

export function planFromSlots(slots, hoursWanted, pace, now = null, options = {}) {
  const normalized = (slots || []).map(normalizeSlot).filter((slot) => slot.endMs > slot.startMs && slot.hours > 0);
  const usedPace = pace || milesPaceFromShifts([]);
  const opts = normalizeDashOptions(options);
  const turnaround = turnaroundFor(opts);
  const single = chooseWindow(normalized, hoursWanted, usedPace, opts.phoneDashHours);
  if (single) {
    return { asked: hoursWanted, pace: usedPace, ...describeSingle(single, normalized, hoursWanted, usedPace, now, opts) };
  }

  const split = chooseSplit(normalized, hoursWanted, usedPace, opts, turnaround);
  if (split) {
    return { asked: hoursWanted, pace: usedPace, ...describeSplit(split, normalized, hoursWanted, usedPace, now, opts) };
  }

  const one = longestOneBattery(normalized, usedPace, opts);
  if (opts.mode === "recharge") {
    const why = `A full recharge of the ${opts.scooter.name} takes about ${formatChargeHours(opts.scooter.fullChargeHours)}, plus the home turnaround, and that does not fit before 11:59 PM.`;
    if (one) {
      const alt = describeSingle(one, normalized, one.hours, usedPace, now, opts, {
        alt: true,
        summary: `${why} Best 1-battery alternative is ${formatHours(one.hours)}.`,
      });
      alt.lines.unshift({ kind: "empty", text: why, reason: opts.scooter.chargeNote });
      alt.asked = hoursWanted;
      alt.fallback = "one-battery";
      return { asked: hoursWanted, pace: usedPace, ...alt };
    }
    return emptyPlan(hoursWanted, usedPace, normalized, why);
  }

  if (one) {
    const why = `Two legs with a ${formatMinutes(turnaround.minutes)} home turnaround do not fit before 11:59 PM.`;
    const alt = describeSingle(one, normalized, one.hours, usedPace, now, opts, {
      alt: true,
      summary: `${why} Best 1-battery alternative is ${formatHours(one.hours)}.`,
    });
    alt.lines.unshift({ kind: "empty", text: why });
    alt.asked = hoursWanted;
    alt.fallback = "one-battery";
    return { asked: hoursWanted, pace: usedPace, ...alt };
  }

  const blocked = findBlocked(normalized);
  const why = blocked?.reason
    ? `There isn't a rideable dash left today that covers ${formatHours(hoursWanted)}. ${blocked.reason}`
    : `There isn't enough rideable time left today before 11:59 PM for ${formatHours(hoursWanted)}.`;
  return emptyPlan(hoursWanted, usedPace, normalized, why);
}

export function recommendDash({ now, hours, ctx, shifts, options } = {}) {
  const end = endOfDashDay(now);
  const remainingHours = remainingDashHours(now, end);
  const base = { remainingHours, end: end.toISOString(), stretches: [], lines: [], notes: [], plannedHours: 0 };
  const parsed = parseDashHours(hours);
  if (parsed.error) return { ok: false, ...base, error: parsed.error };
  if (remainingHours < parsed.hours - 1 / 120) {
    const why =
      remainingHours < MIN_TAKE_HOURS
        ? "Today's dash window ends at 11:59 PM, and there isn't time left for a dash."
        : `Only ${formatRemaining(remainingHours)} left before 11:59 PM. That's not enough for ${formatHours(parsed.hours)} of dash time.`;
    return { ok: false, ...base, error: why };
  }
  const pace = milesPaceFromShifts(shifts);
  const slots = buildSlots(now, end, ctx || {});
  const plan = planFromSlots(slots, parsed.hours, pace, now, options);
  return { ok: true, ...base, ...plan, asked: parsed.hours, remainingHours, end: end.toISOString() };
}
