import { estOrdersPerHour, scoreAt, bandFor, verdictFor } from "./score.js";
import { formatTime, zonedParts, zonedTimeToUtc } from "./time.js";
import { TZ } from "./util.js";

/** Stated pack. The plan never treats all 25 as usable. */
export const PACK_MILES = 25;
/** Leave about 5 miles to get home. Always under the 25-mile pack. */
export const SAFE_MILES = 20;
/** Same trip length the rest of Walnut already uses. Not an odometer reading. */
export const MILES_PER_ORDER = 1.7;
export const CHARGE_BREAK_MIN = 45;
const MIN_TAKE_HOURS = 10 / 60;
const MILE_FIELDS = ["miles", "mileage", "distanceMi", "distanceMiles"];
const MIN_MEASURED = 5;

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

function takePiece(slot, take, pace) {
  const startMs = slot.startMs;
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

/** Every contiguous block that can cover the full hours asked, without a rough or stopped hour inside it. */
function windowsOf(slots, hoursWanted, pace) {
  const found = [];
  for (let i = 0; i < slots.length; i++) {
    const pieces = [];
    let acc = 0;
    let prevEnd = null;
    for (let j = i; j < slots.length && acc < hoursWanted - 0.02; j++) {
      const slot = slots[j];
      if (prevEnd != null && slot.startMs - prevEnd > 60000) break;
      if (!canRide(slot)) break;
      const take = Math.min(slot.hours, hoursWanted - acc);
      if (take < MIN_TAKE_HOURS - 1e-6) break;
      pieces.push(takePiece(slot, take, pace));
      acc += take;
      prevEnd = slot.endMs;
    }
    if (acc < hoursWanted - 0.02) continue;
    const hours = pieces.reduce((sum, piece) => sum + piece.take, 0);
    const score = pieces.reduce((sum, piece) => sum + piece.score * piece.take, 0) / hours;
    found.push({
      pieces,
      startMs: pieces[0].startMs,
      endMs: pieces[pieces.length - 1].endMs,
      hours,
      score,
    });
  }
  return found;
}

function chargeInside(pieces) {
  let miles = 0;
  let limit = SAFE_MILES;
  for (const piece of pieces) {
    const slotSafe = safeMilesFor(piece.rangeFactor);
    limit = Math.min(limit, slotSafe);
    const mph = piece.take > 0 ? piece.miles / piece.take : 0;
    const add = piece.miles;
    if (miles + add > limit + 0.05) {
      const room = Math.max(0, limit - miles);
      const hoursIn = mph > 0 ? Math.min(piece.take, room / mph) : 0;
      return {
        atMs: piece.startMs + hoursIn * 3600000,
        miles: Math.min(limit, miles + room),
        safeMiles: limit,
      };
    }
    miles += add;
  }
  return null;
}

function windowView(pieces, pace) {
  const hours = pieces.reduce((sum, piece) => sum + piece.take, 0);
  const score = hours ? pieces.reduce((sum, piece) => sum + piece.score * piece.take, 0) / hours : 0;
  const miles = pieces.reduce((sum, piece) => sum + piece.miles, 0);
  const factors = pieces.map((piece) => piece.rangeFactor).filter((n) => Number.isFinite(n));
  const limit = factors.length ? Math.min(...factors.map((factor) => safeMilesFor(factor))) : SAFE_MILES;
  return {
    pieces,
    startMs: pieces[0].startMs,
    endMs: pieces[pieces.length - 1].endMs,
    hours,
    score,
    miles,
    safeMiles: limit,
    rangeAdjusted: factors.length > 0 && Math.min(...factors) < 0.9,
    charge: chargeInside(pieces),
    pace,
  };
}

function chooseWindow(slots, hoursWanted, pace) {
  const all = windowsOf(slots, hoursWanted, pace);
  if (!all.length) return null;
  const later = slots[0] && sitOut(slots[0]) ? all.filter((win) => win.startMs > slots[0].startMs + 60000) : all;
  const pool = later.length ? later : all;
  pool.sort((a, b) => b.score - a.score || a.startMs - b.startMs);
  return windowView(pool[0].pieces, pace);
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

function describeWindow(win, slots, asked, pace, now) {
  const nowMs = now instanceof Date ? now.getTime() : null;
  const lines = [];
  const notes = [];
  const startsNow = nowMs != null && win.startMs - nowMs < 60000;
  const forcedNow = startsNow && sitOut(win.pieces[0]);
  const when = spanPhrase(win.startMs, win.endMs, forcedNow ? null : nowMs);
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
  if (forcedNow) {
    reason = `The Now screen says sit this one out, about ${Math.round(win.pieces[0].score)}. This is still the only ${hourWord(asked)} block left today. ${reason}`.trim();
  }
  const verdict = dashVerdict(win.score, win.pieces);
  lines.push({
    kind: "go",
    text: forcedNow ? `Best block left is ${when}` : `Go out ${when}`,
    detail: `About ${Math.round(win.score)} · ${verdict}`,
    reason,
  });
  if (win.charge) {
    lines.push({
      kind: "charge",
      text: `Around ${formatTime(new Date(win.charge.atMs))}, go home and charge, then finish this same window`,
      reason: `About ${milesLabel(win.charge.miles)} miles by then. Safe range is ${milesLabel(win.charge.safeMiles)} of the 25-mile pack. The pause stays inside this dash.`,
    });
  }
  const blocked = findBlocked(slots);
  if (blocked) {
    lines.push({
      kind: "skip",
      text: `Skip ${spanPhrase(blocked.startMs, blocked.endMs, null)}`,
      reason: `About ${Math.round(blocked.score)}. ${blocked.reason}`,
    });
  }
  if (slots[0] && sitOut(slots[0]) && !startsNow) {
    notes.push(`Not now. The Now screen says sit this one out, about ${Math.round(slots[0].score)}.`);
  }
  if (!win.charge) {
    notes.push(`No charge stop. About ${milesLabel(win.miles)} miles, inside the ${milesLabel(win.safeMiles)}-mile safe range.`);
  }
  notes.push(pace.note);
  if (win.rangeAdjusted) notes.push(`Cold or wind cuts the safe range to about ${milesLabel(win.safeMiles)} miles on this plan.`);
  else notes.push("Safe range is 20 miles of the 25-mile pack, leaving about 5 miles to get home.");
  if (win.charge) notes.push("A charge pause inside the window is 45 minutes. Walnut doesn't know how fast the pack fills.");
  const thinHours = win.pieces.filter((piece) => piece.unconfirmed).reduce((sum, piece) => sum + piece.take, 0);
  const missingHours = win.pieces.filter((piece) => piece.weatherMissing).reduce((sum, piece) => sum + piece.take, 0);
  const thin = win.hours > 0 && thinHours / win.hours >= 0.5;
  if (thin) {
    notes.push("Thin read. You haven't rated most of these hours on this phone, so this follows the usual pattern, today's weather, and the calendar.");
  }
  if (win.hours > 0 && missingHours / win.hours >= 0.5) {
    notes.push("Hourly weather isn't in for most of this, so it's the usual time of day plus the calendar.");
  }
  return {
    stretches: [publicStretch(win)],
    lines,
    notes,
    summary: `One ${hourWord(win.hours)} window, the best block before 11:59 PM.`,
    plannedHours: win.hours,
    thin,
    charge: win.charge
      ? { at: new Date(win.charge.atMs).toISOString(), miles: Math.round(win.charge.miles * 10) / 10, safeMiles: win.charge.safeMiles }
      : null,
    blocked: blocked
      ? { start: new Date(blocked.startMs).toISOString(), end: new Date(blocked.endMs).toISOString(), score: Math.round(blocked.score), reason: blocked.reason }
      : null,
  };
}

function publicStretch(win) {
  return {
    start: new Date(win.startMs).toISOString(),
    end: new Date(win.endMs).toISOString(),
    hours: win.hours,
    score: Math.round(win.score),
    miles: Math.round(win.miles * 10) / 10,
    packMiles: Math.round((win.charge ? win.charge.miles : win.miles) * 10) / 10,
    safeMiles: win.safeMiles,
    chargeAfter: Boolean(win.charge),
    segments: [
      {
        start: new Date(win.startMs).toISOString(),
        end: new Date(win.endMs).toISOString(),
        hours: win.hours,
      },
    ],
  };
}

export function planFromSlots(slots, hoursWanted, pace, now = null) {
  const normalized = (slots || []).map(normalizeSlot).filter((slot) => slot.endMs > slot.startMs && slot.hours > 0);
  const usedPace = pace || milesPaceFromShifts([]);
  const win = chooseWindow(normalized, hoursWanted, usedPace);
  if (!win) {
    const blocked = findBlocked(normalized);
    const why = blocked?.reason
      ? `There isn't one ${hourWord(hoursWanted)} block left today that stays rideable. ${blocked.reason}`
      : `There isn't one ${hourWord(hoursWanted)} block left today before 11:59 PM.`;
    return {
      asked: hoursWanted,
      pace: usedPace,
      stretches: [],
      lines: [{ kind: "empty", text: why }],
      notes: [usedPace.note],
      summary: why,
      plannedHours: 0,
      thin: false,
      charge: null,
      blocked: blocked
        ? { start: new Date(blocked.startMs).toISOString(), end: new Date(blocked.endMs).toISOString(), score: Math.round(blocked.score), reason: blocked.reason }
        : null,
    };
  }
  return { asked: hoursWanted, pace: usedPace, ...describeWindow(win, normalized, hoursWanted, usedPace, now) };
}

export function recommendDash({ now, hours, ctx, shifts } = {}) {
  const end = endOfDashDay(now);
  const remainingHours = remainingDashHours(now, end);
  const base = { remainingHours, end: end.toISOString(), stretches: [], lines: [], notes: [], plannedHours: 0 };
  const parsed = parseDashHours(hours);
  if (parsed.error) return { ok: false, ...base, error: parsed.error };
  if (remainingHours < parsed.hours - 1 / 120) {
    const why =
      remainingHours < MIN_TAKE_HOURS
        ? "Today's dash window ends at 11:59 PM, and there isn't time left for a dash."
        : `Only ${formatRemaining(remainingHours)} left before 11:59 PM. That's not enough for one ${hourWord(parsed.hours)} window.`;
    return { ok: false, ...base, error: why };
  }
  const pace = milesPaceFromShifts(shifts);
  const slots = buildSlots(now, end, ctx || {});
  const plan = planFromSlots(slots, parsed.hours, pace, now);
  return { ok: true, ...base, ...plan, asked: parsed.hours, remainingHours, end: end.toISOString() };
}
