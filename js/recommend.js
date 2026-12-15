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
const CHARGE_MS = CHARGE_BREAK_MIN * 60000;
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

function nextHalfHour(ms) {
  const base = Math.floor(ms / 60000) * 60000;
  const minute = new Date(base).getUTCMinutes();
  if (minute === 0 || minute === 30) return base + 30 * 60000;
  const step = minute < 30 ? 30 - minute : 60 - minute;
  return base + step * 60000;
}

function safetyReasonFor(scored) {
  const level = scored.safety?.level;
  if (level === "stop" || level === "poor") return scored.safety.call || scored.safety.notes?.[0] || scored.safety.label || "";
  if (level === "caution") return scored.safety.notes?.[0] || "";
  return "";
}

export function buildSlots(now, end, ctx) {
  const slots = [];
  let t = now.getTime();
  const endMs = end.getTime();
  while (t < endMs - 1000) {
    const boundary = nextHalfHour(t);
    const slotEnd = Math.min(endMs, boundary);
    const dur = slotEnd - t;
    if (dur >= MIN_TAKE_HOURS * 3600000) {
      const start = new Date(t);
      const scored = scoreAt(start, { ...(ctx || {}), now });
      const level = scored.safety?.level || "unknown";
      slots.push({
        start,
        end: new Date(slotEnd),
        startMs: t,
        endMs: slotEnd,
        hours: dur / 3600000,
        score: scored.score,
        rideable: level === "good" || level === "caution" || level === "unknown",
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
    t = slotEnd;
  }
  return slots;
}

function subtractInterval(parts, block) {
  const [b0, b1] = block;
  const next = [];
  for (const [a0, a1] of parts) {
    if (b1 <= a0 || b0 >= a1) {
      next.push([a0, a1]);
      continue;
    }
    if (b0 > a0) next.push([a0, Math.min(a1, b0)]);
    if (b1 < a1) next.push([Math.max(a0, b1), a1]);
  }
  return next;
}

function freeFragments(pool, blocks) {
  const out = [];
  for (const slot of pool) {
    let parts = [[slot.startMs, slot.endMs]];
    for (const block of blocks) {
      if (!block || !(block[1] > block[0])) continue;
      parts = subtractInterval(parts, block);
    }
    for (const [a, b] of parts) {
      const hours = (b - a) / 3600000;
      if (hours < MIN_TAKE_HOURS) continue;
      out.push({ ...slot, startMs: a, endMs: b, take: hours, hours });
    }
  }
  return out;
}

export function clipPiece(frag, { budget, pace, roomMiles = null, minStart = null, maxEnd = null, anchor = "start" }) {
  let startMs = frag.startMs;
  let endMs = frag.endMs;
  if (minStart != null) startMs = Math.max(startMs, minStart);
  if (maxEnd != null) endMs = Math.min(endMs, maxEnd);
  const avail = (endMs - startMs) / 3600000;
  if (!(avail > 0) || !(budget > 0)) return null;
  let take = Math.min(avail, budget);
  const mph = milesPerHour(frag.score, pace);
  if (roomMiles != null) {
    if (!(mph > 0) || !(roomMiles > 0)) return null;
    take = Math.min(take, roomMiles / mph);
  }
  if (take < MIN_TAKE_HOURS - 1e-6) return null;
  if (anchor === "end") startMs = endMs - take * 3600000;
  else endMs = startMs + take * 3600000;
  return { ...frag, startMs, endMs, take, hours: take, miles: take * mph };
}

function pickWish(pool, blocks, budget, pace) {
  const frags = freeFragments(pool, blocks);
  if (!frags.length || budget < MIN_TAKE_HOURS) return [];
  const peak = frags.reduce((best, frag) => {
    if (frag.score > best.score) return frag;
    if (frag.score === best.score && frag.startMs < best.startMs) return frag;
    return best;
  });
  const ranked = frags.slice().sort((a, b) =>
    b.score - a.score ||
    Math.abs(a.startMs - peak.startMs) - Math.abs(b.startMs - peak.startMs) ||
    a.startMs - b.startMs
  );
  const chosen = [];
  const used = [];
  let left = budget;
  for (const frag of ranked) {
    if (left < MIN_TAKE_HOURS) break;
    let parts = [[frag.startMs, frag.endMs]];
    for (const block of used) parts = subtractInterval(parts, block);
    for (const [a, b] of parts) {
      if (left < MIN_TAKE_HOURS) break;
      const piece = clipPiece({ ...frag, startMs: a, endMs: b }, { budget: left, pace, anchor: "start" });
      if (!piece) continue;
      chosen.push(piece);
      used.push([piece.startMs, piece.endMs]);
      left -= piece.take;
    }
  }
  return chosen;
}

function makeStretch(pieces, chargeAfter, packMiles, limit) {
  const ordered = pieces.slice().sort((a, b) => a.startMs - b.startMs);
  const hours = ordered.reduce((sum, p) => sum + p.take, 0);
  const score = hours ? ordered.reduce((sum, p) => sum + p.score * p.take, 0) / hours : 0;
  const miles = ordered.reduce((sum, p) => sum + p.miles, 0);
  const factors = ordered.map((p) => p.rangeFactor).filter((n) => Number.isFinite(n));
  const segments = [];
  for (const piece of ordered) {
    const last = segments[segments.length - 1];
    if (last && piece.startMs - last.endMs <= 60000) {
      last.endMs = piece.endMs;
      last.hours += piece.take;
    } else {
      segments.push({ startMs: piece.startMs, endMs: piece.endMs, hours: piece.take });
    }
  }
  return {
    pieces: ordered,
    segments,
    startMs: ordered[0].startMs,
    endMs: ordered[ordered.length - 1].endMs,
    hours,
    score,
    miles,
    packMiles,
    safeMiles: limit,
    chargeAfter,
    rangeAdjusted: factors.length > 0 && Math.min(...factors) < 0.9,
  };
}

function simulate(pieces, pace) {
  const sorted = pieces.slice().sort((a, b) => a.startMs - b.startMs);
  const stretches = [];
  const chargeBlocks = [];
  let cur = [];
  let pack = 0;
  let limit = SAFE_MILES;
  let holdUntil = 0;

  function close(chargeAfter) {
    if (!cur.length) return null;
    const stretch = makeStretch(cur, chargeAfter, pack, limit);
    stretches.push(stretch);
    cur = [];
    if (chargeAfter) {
      holdUntil = stretch.endMs + CHARGE_MS;
      chargeBlocks.push([stretch.endMs, holdUntil]);
      pack = 0;
    }
    return stretch;
  }

  function forceCharge(prev) {
    if (!prev || prev.chargeAfter) return;
    prev.chargeAfter = true;
    holdUntil = prev.endMs + CHARGE_MS;
    chargeBlocks.push([prev.endMs, holdUntil]);
    pack = 0;
  }

  for (const raw of sorted) {
    let piece = raw;
    if (holdUntil && piece.endMs <= holdUntil + 1000) continue;
    if (holdUntil && piece.startMs < holdUntil) {
      piece = clipPiece(piece, { budget: piece.take, pace, minStart: holdUntil, anchor: "start" });
      if (!piece) continue;
    }
    const slotSafe = safeMilesFor(piece.rangeFactor);
    const mph = milesPerHour(piece.score, pace);

    if (!cur.length) {
      let room = slotSafe - pack;
      let fit = room > 0.05 ? clipPiece(piece, { budget: piece.take, pace, roomMiles: room }) : null;
      if (!fit && pack > 0.05 && stretches.length) {
        forceCharge(stretches[stretches.length - 1]);
        fit = clipPiece(piece, { budget: piece.take, pace, roomMiles: slotSafe, minStart: holdUntil });
      }
      if (!fit) continue;
      cur = [fit];
      pack += fit.miles;
      limit = slotSafe;
      continue;
    }

    const prevEnd = cur[cur.length - 1].endMs;
    const gapMin = (piece.startMs - prevEnd) / 60000;
    const nextLimit = Math.min(limit, slotSafe);
    const add = piece.take * mph;
    const over = pack + add > nextLimit + 0.05;

    if (!over && gapMin < CHARGE_BREAK_MIN) {
      const fit = clipPiece(piece, { budget: piece.take, pace, roomMiles: Math.max(0, nextLimit - pack) });
      if (!fit) continue;
      cur.push(fit);
      pack += fit.miles;
      limit = nextLimit;
      continue;
    }

    if (!over && gapMin >= CHARGE_BREAK_MIN) {
      close(false);
      const room = slotSafe - pack;
      const fit = room > 0.05 ? clipPiece(piece, { budget: piece.take, pace, roomMiles: room }) : null;
      if (!fit) continue;
      cur = [fit];
      pack += fit.miles;
      limit = slotSafe;
      continue;
    }

    if (gapMin >= CHARGE_BREAK_MIN - 0.01) {
      close(true);
      const fit = clipPiece(piece, { budget: piece.take, pace, roomMiles: slotSafe, minStart: holdUntil });
      if (!fit) continue;
      cur = [fit];
      pack = fit.miles;
      limit = slotSafe;
      continue;
    }

    const room = nextLimit - pack;
    const partial = clipPiece(piece, { budget: piece.take, pace, roomMiles: room, anchor: "start" });
    if (partial) {
      cur.push(partial);
      pack += partial.miles;
      limit = nextLimit;
      const fullEnd = piece.endMs;
      close(true);
      const tail = clipPiece(
        { ...piece, startMs: partial.endMs, endMs: fullEnd },
        { budget: (fullEnd - partial.endMs) / 3600000, pace, roomMiles: slotSafe, minStart: holdUntil }
      );
      if (tail) {
        cur = [tail];
        pack = tail.miles;
        limit = slotSafe;
      }
      continue;
    }

    close(true);
    const delayed = clipPiece(piece, { budget: piece.take, pace, roomMiles: slotSafe, minStart: holdUntil });
    if (!delayed) continue;
    cur = [delayed];
    pack = delayed.miles;
    limit = slotSafe;
  }
  close(false);
  const kept = stretches.flatMap((stretch) => stretch.pieces);
  const hours = kept.reduce((sum, p) => sum + p.take, 0);
  return { stretches, pieces: kept, chargeBlocks, hours };
}

function planValue(pieces) {
  return (pieces || []).reduce((sum, p) => sum + p.score * p.take, 0);
}

function allocate(pool, hoursWanted, pace) {
  let best = { stretches: [], pieces: [], chargeBlocks: [], hours: 0 };
  for (let guard = 0; guard < 5; guard++) {
    const need = hoursWanted - best.hours;
    if (need < MIN_TAKE_HOURS) break;
    const blocks = [
      ...best.pieces.map((p) => [p.startMs, p.endMs]),
      ...best.chargeBlocks,
    ];
    const more = pickWish(pool, blocks, need, pace);
    if (!more.length) break;
    const sim = simulate(best.pieces.concat(more), pace);
    if (sim.hours + 0.05 < best.hours) break;
    if (planValue(sim.pieces) + 0.5 < planValue(best.pieces)) break;
    if (sim.hours <= best.hours + 0.02 && guard > 0) break;
    best = sim;
    if (sim.hours >= hoursWanted - 0.08) break;
  }
  return best;
}

function normalizeSlot(slot) {
  const startMs = slot.startMs ?? (slot.start instanceof Date ? slot.start.getTime() : Date.parse(slot.start));
  const endMs = slot.endMs ?? (slot.end instanceof Date ? slot.end.getTime() : Date.parse(slot.end));
  const hours = slot.hours ?? (endMs - startMs) / 3600000;
  return { ...slot, startMs, endMs, hours, take: hours };
}

function findBlocked(slots, stretches) {
  const stopped = slots.filter((s) => !s.rideable).sort((a, b) => a.startMs - b.startMs);
  const groups = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    const hours = cur.reduce((sum, s) => sum + s.hours, 0);
    const score = hours ? cur.reduce((sum, s) => sum + s.score * s.hours, 0) / hours : 0;
    groups.push({
      startMs: cur[0].startMs,
      endMs: cur[cur.length - 1].endMs,
      score,
      reason: cur.find((s) => s.safetyReason)?.safetyReason || "The ride isn't safe.",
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
  const planBest = stretches.reduce((m, s) => Math.max(m, s.score), 0);
  if (best.score < 50) return null;
  if (stretches.length && best.score < planBest - 8) return null;
  return best;
}

function splitClock(text) {
  const parts = String(text).split(" ");
  if (parts.length < 2) return { hm: text, ap: "" };
  return { hm: parts.slice(0, -1).join(" "), ap: parts[parts.length - 1] };
}

function spanPhrase(startMs, endMs, nowMs) {
  const endText = formatTime(new Date(endMs));
  if (nowMs != null && startMs - nowMs < 8 * 60000 && startMs >= nowMs - 60000) return `now–${endText}`;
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

function stretchLine(stretch, nowMs) {
  const phrases = stretch.segments.map((seg) => spanPhrase(seg.startMs, seg.endMs, nowMs));
  const when = phrases.length === 1 ? phrases[0] : `${phrases.slice(0, -1).join(", ")} and ${phrases[phrases.length - 1]}`;
  const top = stretch.pieces.reduce((best, piece) => (piece.score > best.score ? piece : best), stretch.pieces[0]);
  let reason = top.comparison || top.why || "";
  if (stretch.pieces.every((p) => p.weatherMissing)) {
    reason = "No hourly weather, so this is the usual pattern and the calendar.";
  }
  const caution = stretch.pieces.find((p) => p.safetyLevel === "caution" && p.safetyReason);
  if (caution && !reason.includes(caution.safetyReason)) {
    const trimmed = reason.trim();
    const glue = !trimmed || /[.!?]$/.test(trimmed) ? " " : ". ";
    reason = trimmed ? `${trimmed}${glue}${caution.safetyReason}` : caution.safetyReason;
  }
  return {
    kind: "go",
    text: `Go out ${when}`,
    detail: `About ${Math.round(stretch.score)} · ${verdictFor(bandFor(stretch.score))}`,
    reason,
  };
}

function chargeLine(stretch, next) {
  const when = formatTime(new Date(stretch.endMs));
  const back = next ? ` Back out at ${formatTime(new Date(next.startMs))}.` : "";
  return {
    kind: "charge",
    text: `Home at ${when} to charge`,
    reason: `About ${milesLabel(stretch.packMiles)} miles. Safe range is ${milesLabel(stretch.safeMiles)} of the 25-mile pack.${back}`,
  };
}

function describe(sim, slots, asked, pace, now) {
  const stretches = sim.stretches;
  const nowMs = now instanceof Date ? now.getTime() : null;
  const lines = [];
  stretches.forEach((stretch, i) => {
    lines.push(stretchLine(stretch, nowMs));
    if (stretch.chargeAfter) lines.push(chargeLine(stretch, stretches[i + 1] && stretches[i + 1].startMs >= stretch.endMs ? stretches[i + 1] : null));
  });
  const blocked = findBlocked(slots, stretches);
  if (blocked) {
    lines.push({
      kind: "skip",
      text: `Skip ${spanPhrase(blocked.startMs, blocked.endMs, null)}`,
      reason: `About ${Math.round(blocked.score)}. ${blocked.reason}`,
    });
  }
  const plannedHours = stretches.reduce((sum, s) => sum + s.hours, 0);
  const notes = [];
  if (!stretches.length) {
    const why = blocked?.reason ? blocked.reason : "Nothing left today is safe to ride.";
    lines.unshift({ kind: "empty", text: why });
  }
  if (asked - plannedHours > 0.2) {
    notes.push(`This is ${formatHours(plannedHours)} of the ${formatHours(asked)} you asked for. The rest doesn't fit before 11:59 PM once unsafe hours and charge stops are in.`);
  }
  if (!stretches.some((s) => s.chargeAfter) && stretches.length) {
    const last = stretches[stretches.length - 1];
    const safe = Math.min(...stretches.map((s) => s.safeMiles));
    notes.push(`No charge stop. About ${milesLabel(last.packMiles)} miles, inside the ${milesLabel(safe)}-mile safe range.`);
  }
  notes.push(pace.note);
  const cold = stretches.filter((s) => s.rangeAdjusted);
  if (cold.length) {
    const tight = Math.min(...cold.map((s) => s.safeMiles));
    notes.push(`Cold or wind cuts the safe range to about ${milesLabel(tight)} miles on this plan.`);
  } else {
    notes.push("Safe range is 20 miles of the 25-mile pack, leaving about 5 miles to get home.");
  }
  if (stretches.some((s) => s.chargeAfter)) {
    notes.push("A charge stop is 45 minutes in this plan. Walnut doesn't know how fast the pack fills.");
  }
  const pieceHours = sim.pieces.reduce((sum, p) => sum + p.take, 0);
  const thinHours = sim.pieces.filter((p) => p.unconfirmed).reduce((sum, p) => sum + p.take, 0);
  const missingHours = sim.pieces.filter((p) => p.weatherMissing).reduce((sum, p) => sum + p.take, 0);
  const thin = pieceHours > 0 && thinHours / pieceHours >= 0.5;
  if (thin) {
    notes.push("Thin read. You haven't rated most of these hours on this phone, so this follows the usual pattern, today's weather, and the calendar.");
  }
  if (pieceHours > 0 && missingHours / pieceHours >= 0.5) {
    notes.push("Hourly weather isn't in for most of this, so it's the usual time of day plus the calendar.");
  }
  const summary = !stretches.length
    ? "No safe stretch left today."
    : asked - plannedHours > 0.2
      ? `${formatHours(plannedHours)} of the ${formatHours(asked)} you asked for, before 11:59 PM.`
      : `${formatHours(plannedHours)} across the best stretches before 11:59 PM.`;
  return {
    stretches: stretches.map(publicStretch),
    lines,
    notes,
    summary,
    plannedHours,
    thin,
    blocked: blocked
      ? { start: new Date(blocked.startMs).toISOString(), end: new Date(blocked.endMs).toISOString(), score: Math.round(blocked.score), reason: blocked.reason }
      : null,
  };
}

function publicStretch(stretch) {
  return {
    start: new Date(stretch.startMs).toISOString(),
    end: new Date(stretch.endMs).toISOString(),
    hours: stretch.hours,
    score: Math.round(stretch.score),
    miles: Math.round(stretch.miles * 10) / 10,
    packMiles: Math.round(stretch.packMiles * 10) / 10,
    safeMiles: stretch.safeMiles,
    chargeAfter: Boolean(stretch.chargeAfter),
    segments: stretch.segments.map((seg) => ({
      start: new Date(seg.startMs).toISOString(),
      end: new Date(seg.endMs).toISOString(),
      hours: seg.hours,
    })),
  };
}

export function planFromSlots(slots, hoursWanted, pace, now = null) {
  const normalized = (slots || []).map(normalizeSlot).filter((s) => s.endMs > s.startMs && s.hours >= MIN_TAKE_HOURS - 1e-6);
  const pool = normalized.filter((s) => s.rideable !== false);
  const usedPace = pace || milesPaceFromShifts([]);
  const sim = allocate(pool, hoursWanted, usedPace);
  return { asked: hoursWanted, pace: usedPace, ...describe(sim, normalized, hoursWanted, usedPace, now) };
}

export function recommendDash({ now, hours, ctx, shifts } = {}) {
  const end = endOfDashDay(now);
  const remainingHours = remainingDashHours(now, end);
  const base = { remainingHours, end: end.toISOString(), stretches: [], lines: [], notes: [], plannedHours: 0 };
  const parsed = parseDashHours(hours);
  if (parsed.error) return { ok: false, ...base, error: parsed.error };
  if (remainingHours < MIN_TAKE_HOURS) {
    return { ok: false, ...base, error: "Today's dash window ends at 11:59 PM, and there isn't time left for a dash." };
  }
  if (parsed.hours > remainingHours + 1 / 120) {
    return {
      ok: false,
      ...base,
      error: `Only ${formatRemaining(remainingHours)} left before 11:59 PM. Ask for that or less.`,
    };
  }
  const pace = milesPaceFromShifts(shifts);
  const slots = buildSlots(now, end, ctx || {});
  const plan = planFromSlots(slots, parsed.hours, pace, now);
  return { ok: true, ...base, ...plan, asked: parsed.hours, remainingHours, end: end.toISOString() };
}
