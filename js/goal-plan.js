import { currentScoreFit, payFromScore } from "./earn.js";
import {
  COMMUTE_ROUND_TRIP_MI,
  PHONE_DASH_HOURS,
  departureBatteryPct,
  endOfDashDay,
  outUntilLabel,
  planCutoffLabel,
  phoneAfterBreakCharge,
  phoneAfterDash,
  phoneRuntimeHours,
  leftoverBatteryPct,
  milesPaceFromShifts,
  milesPerHour,
  normalizeDashOptions,
  phoneChargeMinutes,
  remainingChargeMinutes,
  scooterLegHours,
  shortfallCap,
  turnaroundFor,
  usableMilesFor,
  dashStartAt,
  MIN_SPLIT_LEG_HOURS,
  closedHolidayError,
  holidayClampedEnd,
} from "./recommend.js";
import { holidayInfo } from "./holidays.js";
import { attachRideNotes } from "./skips.js";
import { bandFor, scoreAt, verdictFor, windPaceFactor, windPayFactor } from "./score.js";
import { formatTime, zonedParts } from "./time.js";

export const GOAL_STEP_HOURS = 0.25;
export const GOAL_RATE_FLOOR = 12;
export const DASH_GOAL_KEY = "walnut.dashGoal";
const MIN_GOAL = 10;

export function parseGoalDollars(raw) {
  if (raw == null || String(raw).trim() === "") return { error: "Enter a dollar goal." };
  const cleaned = String(raw).trim().replace(/^\$/, "");
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return { error: "That isn't a dollar amount. Try 100." };
  if (n < MIN_GOAL) return { error: `Ask for at least $${MIN_GOAL}.` };
  return { dollars: Math.round(n) };
}

export function goalRates(score) {
  const fit = currentScoreFit();
  const pay = payFromScore(score);
  return {
    mid: pay.perHour,
    low: Math.max(GOAL_RATE_FLOOR, pay.low),
    high: pay.high,
    band: pay.band ?? fit.band,
  };
}

export function loadDashGoalPrefs() {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(DASH_GOAL_KEY) : null;
    if (!raw) return { unit: "hrs", hours: "", goal: "100", orders: "10" };
    const parsed = JSON.parse(raw);
    return {
      unit: parsed.unit === "goal" ? "goal" : parsed.unit === "orders" ? "orders" : "hrs",
      hours: parsed.hours ?? "",
      goal: parsed.goal ?? "100",
      orders: parsed.orders ?? "10",
    };
  } catch {
    return { unit: "hrs", hours: "", goal: "100", orders: "10" };
  }
}

export function saveDashGoalPrefs(prefs) {
  const next = {
    unit: prefs?.unit === "goal" ? "goal" : prefs?.unit === "orders" ? "orders" : "hrs",
    hours: prefs?.hours ?? "",
    goal: prefs?.goal ?? "100",
    orders: prefs?.orders ?? "10",
  };
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(DASH_GOAL_KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
  return next;
}

function canRide(slot) {
  if (!slot || slot.rideable === false) return false;
  return slot.safetyLevel !== "stop" && slot.safetyLevel !== "poor";
}

export function buildQuarterSlots(start, end, ctx) {
  const slots = [];
  const endMs = end.getTime();
  const step = GOAL_STEP_HOURS * 3600000;
  for (let t = start.getTime(); t + 60_000 < endMs; t += step) {
    const endSlot = Math.min(endMs, t + step);
    const hours = (endSlot - t) / 3600000;
    if (hours < 0.1) break;
    const at = new Date(t);
    const scored = scoreAt(at, { ...(ctx || {}), now: ctx?.now || at, planning: true });
    const rates = goalRates(scored.score);
    const gust = scored.ride?.gustMph ?? scored.wx?.gustMph ?? null;
    const payFactor = windPayFactor(gust);
    const level = scored.safety?.level || "unknown";
    slots.push({
      start: at,
      end: new Date(endSlot),
      startMs: t,
      endMs: endSlot,
      hours,
      score: scored.score,
      rate: rates.mid * payFactor,
      rateLow: rates.low * payFactor,
      rateHigh: rates.high * payFactor,
      gustMph: gust,
      payFactor,
      paceFactor: windPaceFactor(gust),
      rideable: level === "good" || level === "caution" || level === "unknown",
      safetyLevel: level,
      rangeFactor: scored.ride?.rangeFactor ?? null,
    });
  }
  return slots;
}

function takeFrom(slots, startIdx, maxHours, pace, batteryPct, scooter, rateKey = "rate") {
  const pieces = [];
  let hours = 0;
  let miles = 0;
  let earned = 0;
  let usable = usableMilesFor(null, batteryPct, scooter);
  let prevEnd = null;
  for (let j = startIdx; j < slots.length && hours < maxHours - 1e-6; j++) {
    const slot = slots[j];
    if (prevEnd != null && slot.startMs - prevEnd > 60_000) break;
    if (!canRide(slot)) break;
    usable = Math.min(usable, usableMilesFor(slot.rangeFactor, batteryPct, scooter));
    const mph = milesPerHour(slot.score, pace, slot.gustMph);
    const roomHours = mph > 0 ? Math.max(0, (usable - miles) / mph) : maxHours - hours;
    const take = Math.min(slot.hours, maxHours - hours, roomHours);
    if (take < 0.1) break;
    const piece = {
      ...slot,
      take,
      hours: take,
      startMs: slot.startMs,
      endMs: slot.startMs + take * 3600000,
      miles: take * mph,
      earned: take * slot[rateKey],
    };
    pieces.push(piece);
    hours += take;
    miles += piece.miles;
    earned += piece.earned;
    prevEnd = piece.endMs;
    if (take + 1e-6 < slot.hours) break;
  }
  if (!pieces.length) return null;
  const score = hours ? pieces.reduce((sum, piece) => sum + piece.score * piece.hours, 0) / hours : 0;
  return {
    pieces,
    startMs: pieces[0].startMs,
    endMs: pieces[pieces.length - 1].endMs,
    hours,
    miles,
    earned,
    score,
    usableMiles: usable,
    batteryPct,
    scooterId: scooter?.id || null,
    scooterShort: scooter?.shortName || "",
  };
}

function growToGoal(slots, startIdx, goal, pace, batteryPct, scooter, maxHours, rateKey = "rate") {
  const pieces = [];
  let hours = 0;
  let miles = 0;
  let earned = 0;
  let usable = usableMilesFor(null, batteryPct, scooter);
  let prevEnd = null;
  for (let j = startIdx; j < slots.length && earned < goal - 0.05 && hours < maxHours - 1e-6; j++) {
    const slot = slots[j];
    if (prevEnd != null && slot.startMs - prevEnd > 60_000) break;
    if (!canRide(slot)) break;
    usable = Math.min(usable, usableMilesFor(slot.rangeFactor, batteryPct, scooter));
    const mph = milesPerHour(slot.score, pace, slot.gustMph);
    const roomHours = mph > 0 ? Math.max(0, (usable - miles) / mph) : maxHours - hours;
    const take = Math.min(slot.hours, maxHours - hours, roomHours);
    if (take < 0.1) break;
    const piece = {
      ...slot,
      take,
      hours: take,
      startMs: slot.startMs,
      endMs: slot.startMs + take * 3600000,
      miles: take * mph,
      earned: take * slot[rateKey],
    };
    pieces.push(piece);
    hours += take;
    miles += piece.miles;
    earned += piece.earned;
    prevEnd = piece.endMs;
    if (take + 1e-6 < slot.hours) break;
  }
  if (!pieces.length) return null;
  const score = hours ? pieces.reduce((sum, piece) => sum + piece.score * piece.hours, 0) / hours : 0;
  return {
    pieces,
    startMs: pieces[0].startMs,
    endMs: pieces[pieces.length - 1].endMs,
    hours,
    miles,
    earned,
    score,
    usableMiles: usable,
    batteryPct,
    reached: earned >= goal - 0.05,
    scooterId: scooter?.id || null,
    scooterShort: scooter?.shortName || "",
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
    const hours = (slot.endMs - readyMs) / 3600000;
    if (hours < 0.08) continue;
    out.push({ ...slot, start: new Date(readyMs), startMs: readyMs, hours });
  }
  return out;
}

function betterWindow(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a.reached !== b.reached) return a.reached ? a : b;
  if (a.reached && b.reached) {
    if (a.hours < b.hours - 0.02) return a;
    if (b.hours < a.hours - 0.02) return b;
    if (a.earned > b.earned + 0.5) return a;
    if (b.earned > a.earned + 0.5) return b;
    return a.startMs <= b.startMs ? a : b;
  }
  if (a.earned > b.earned + 0.5) return a;
  if (b.earned > a.earned + 0.5) return b;
  return a.hours <= b.hours ? a : b;
}

function bestOneTrip(slots, goal, pace, opts, now, maxHours) {
  const origin = now instanceof Date ? now.getTime() : slots[0]?.startMs;
  const phoneWait = phoneChargeMinutes(opts.phonePct);
  const readySlots = origin != null && phoneWait > 0 ? slotsAfter(slots, origin + phoneWait * 60_000) : slots;
  let best = null;
  for (let i = 0; i < readySlots.length; i++) {
    const startMs = readySlots[i].startMs;
    const waitHours = origin != null ? Math.max(0, (startMs - origin) / 3600000) : 0;
    const depPct = departureBatteryPct(opts.batteryPct, waitHours, opts.scooter.fullChargeHours);
    const win = growToGoal(readySlots, i, goal, pace, depPct, opts.scooter, maxHours);
    if (!win) continue;
    win.departurePct = depPct;
    win.waitHours = waitHours;
    best = betterWindow(best, win);
  }
  return best;
}

function bestSplit(slots, goal, pace, opts, now) {
  const origin = now instanceof Date ? now.getTime() : slots[0]?.startMs;
  const phoneWait = phoneChargeMinutes(opts.phonePct);
  const readySlots = origin != null && phoneWait > 0 ? slotsAfter(slots, origin + phoneWait * 60_000) : slots;
  const leg2Scooter = opts.mode === "swap" ? opts.spareScooter : opts.scooter;
  const leg2StartPct = opts.mode === "swap" ? opts.spareBatteryPct : 100;
  let best = null;
  for (let i = 0; i < readySlots.length; i++) {
    const startMs = readySlots[i].startMs;
    const waitHours = origin != null ? Math.max(0, (startMs - origin) / 3600000) : 0;
    const depPct = departureBatteryPct(opts.batteryPct, waitHours, opts.scooter.fullChargeHours);
    const firstMax = takeFrom(readySlots, i, scooterLegHours(opts.scooter, opts.phoneDashHours), pace, depPct, opts.scooter);
    if (!firstMax) continue;
    for (let h1 = MIN_SPLIT_LEG_HOURS; h1 <= firstMax.hours + 1e-9; h1 = Math.round((h1 + GOAL_STEP_HOURS) * 100) / 100) {
      const leg1 = growToGoal(readySlots, i, 1e9, pace, depPct, opts.scooter, h1);
      if (!leg1 || leg1.hours < h1 - 0.02) continue;
      if (leg1.hours < MIN_SPLIT_LEG_HOURS - 0.02) continue;
      if (leg1.earned >= goal - 0.05) {
        best = betterWindow(best, { ...leg1, split: false, departurePct: depPct });
        continue;
      }
      const leftover = leftoverBatteryPct(depPct, leg1.miles, leg1.usableMiles);
      const turnaround = turnaroundFor({ ...opts, batteryPct: depPct }, leftover);
      const later = slotsAfter(slots, leg1.endMs + turnaround.minutes * 60_000);
      if (!later.length) continue;
      const need = Math.max(0, goal - leg1.earned);
      const phoneLeg2 = scooterLegHours(leg2Scooter, phoneRuntimeHours(phoneAfterBreakCharge(phoneAfterDash(opts.phonePct, leg1.hours), opts.breakPhoneMin)));
      let leg2 = null;
      for (let j = 0; j < later.length; j++) {
        if (later[j].safetyLevel === "stop" || later[j].safetyLevel === "poor" || later[j].rideable === false) continue;
        const laterWait = origin != null ? Math.max(0, (later[j].startMs - origin) / 3600000) : 0;
        const leg2Pct = departureBatteryPct(leg2StartPct, laterWait, leg2Scooter.fullChargeHours);
        const cand2 = growToGoal(later, j, need, pace, leg2Pct, leg2Scooter, phoneLeg2);
        if (!cand2) continue;
        if (cand2.hours < MIN_SPLIT_LEG_HOURS - 0.02) continue;
        if (!leg2 || (cand2.reached && !leg2.reached) || (cand2.reached === leg2.reached && cand2.earned > leg2.earned + 0.4) || (Math.abs(cand2.earned - leg2.earned) <= 0.4 && cand2.hours < leg2.hours)) {
          leg2 = cand2;
        }
      }
      if (!leg2) continue;
      const hours = leg1.hours + leg2.hours;
      const earned = leg1.earned + leg2.earned;
      const score = hours ? (leg1.score * leg1.hours + leg2.score * leg2.hours) / hours : 0;
      const cand = {
        split: true,
        reached: earned >= goal - 0.05,
        hours,
        earned,
        score,
        startMs: leg1.startMs,
        endMs: leg2.endMs,
        leg1,
        leg2,
        turnaround,
        departurePct: depPct,
      };
      best = betterWindow(best, cand);
    }
  }
  return best;
}

function spanPhrase(startMs, endMs) {
  const startText = formatTime(new Date(startMs));
  const endText = formatTime(new Date(endMs));
  const a = startText.split(" ");
  const b = endText.split(" ");
  if (a.length > 1 && b.length > 1 && a[a.length - 1] === b[b.length - 1]) {
    return `${a.slice(0, -1).join(" ")} – ${b.slice(0, -1).join(" ")} ${b[b.length - 1]}`;
  }
  return `${startText} – ${endText}`;
}

function moneyLabel(low, high) {
  return `~$${Math.max(0, Math.round(low))}–$${Math.max(0, Math.round(high))}`;
}

function hourLabel(hours) {
  const q = Math.round(Number(hours) * 10) / 10;
  return `~${q} hr`;
}

function publicStretch(win) {
  return {
    start: new Date(win.startMs).toISOString(),
    end: new Date(win.endMs).toISOString(),
    hours: win.hours,
    score: Math.round(win.score),
    earned: Math.round(win.earned * 10) / 10,
    miles: Math.round(win.miles * 10) / 10,
    scooterId: win.scooterId || null,
    scooterShort: win.scooterShort || "",
    safeMiles: win.usableMiles,
  };
}

function describeGoal(win, slots, goal, opts, now, pace, meta = {}) {
  const reached = Boolean(win?.reached);
  const stretches = win.split ? [publicStretch(win.leg1), publicStretch(win.leg2)] : [publicStretch(win)];
  const hours = win.hours;
  const score = Math.round(win.score);
  const band = bandFor(score);
  const earnedLow = win.split
    ? win.leg1.pieces.reduce((s, p) => s + p.hours * p.rateLow, 0) + win.leg2.pieces.reduce((s, p) => s + p.hours * p.rateLow, 0)
    : win.pieces.reduce((s, p) => s + p.hours * p.rateLow, 0);
  const earnedHigh = win.split
    ? win.leg1.pieces.reduce((s, p) => s + p.hours * p.rateHigh, 0) + win.leg2.pieces.reduce((s, p) => s + p.hours * p.rateHigh, 0)
    : win.pieces.reduce((s, p) => s + p.hours * p.rateHigh, 0);

  const avgLow = hours ? earnedLow / hours : GOAL_RATE_FLOOR;
  const avgHigh = hours ? earnedHigh / hours : avgLow;
  const hoursLow = Math.max(GOAL_STEP_HOURS, Math.round((goal / Math.max(avgHigh, GOAL_RATE_FLOOR)) * 10) / 10);
  const hoursHigh = Math.max(hoursLow, Math.round((goal / Math.max(avgLow, GOAL_RATE_FLOOR)) * 10) / 10);
  const when = win.split
    ? `${spanPhrase(win.leg1.startMs, win.leg1.endMs)} + ${spanPhrase(win.leg2.startMs, win.leg2.endMs)}`
    : spanPhrase(win.startMs, win.endMs);
  const goalChip = `Goal $${goal} · typically ${hoursLow.toFixed(1)}–${hoursHigh.toFixed(1)} hr`;
  const lines = [];
  if (now instanceof Date && win.startMs - now.getTime() > 60_000 && (opts.batteryPct < 100 || opts.phonePct < 100)) {
    lines.push({
      kind: "charge",
      tag: "CHARGE FIRST",
      duration: `${Math.max(0, Math.round((win.startMs - now.getTime()) / 60000))}m`,
      when: spanPhrase(now.getTime(), win.startMs),
      chips: opts.batteryPct < 100
        ? [`${opts.batteryPct}% → ${win.departurePct ?? opts.batteryPct}%`, ...(opts.phonePct < 100 ? [`Phone ${opts.phonePct}% → 100%`] : [])]
        : [`Phone ${opts.phonePct}% → 100%`],
      text: `Charge first · ${spanPhrase(now.getTime(), win.startMs)}`,
    });
  }
  const windows = win.split ? [win.leg1, win.leg2] : [win];
  windows.forEach((leg, i) => {
    lines.push({
      kind: "go",
      tag: win.split ? `LEG ${i + 1}${leg.scooterShort ? ` · ${leg.scooterShort}` : ""}` : opts.mode === "one" ? "1 TRIP" : "1 LEG",
      when: `${spanPhrase(leg.startMs, leg.endMs)} · ${hourLabel(leg.hours)}`,
      score: Math.round(leg.score),
      band: bandFor(Math.round(leg.score)),
      verdict: verdictFor(bandFor(Math.round(leg.score))),
      chips: [hourLabel(leg.hours), moneyLabel(
        leg.pieces.reduce((s, p) => s + p.hours * p.rateLow, 0),
        leg.pieces.reduce((s, p) => s + p.hours * p.rateHigh, 0),
      )],
    });
  });
  if (win.split) {
    lines.splice(lines.findIndex((line) => String(line.tag || "").startsWith("LEG 2")), 0, {
      kind: "turnaround",
      tag: "HOME BREAK",
      when: spanPhrase(win.leg1.endMs, win.leg2.startMs),
      duration: `${win.turnaround.minutes}m`,
      chips: [win.turnaround.why],
      text: `Home · ${spanPhrase(win.leg1.endMs, win.leg2.startMs)}`,
    });
  }
  const cutoff = meta.cutoff || outUntilLabel(opts.outUntil);
  const bestWord = meta.today === false ? "Best that day" : "Best today";
  let cap = "";
  if (!reached) {
    cap = opts.mode === "one"
      ? `Switch to 2nd scooter or Recharge same for $${goal}.`
      : shortfallCap({
        reached,
        plannedHours: hours,
        planEndMs: win.split ? win.leg2.endMs : win.endMs,
        dayEndMs: meta.dayEndMs,
        slots,
        hoursLow,
        hoursHigh,
        goalLabel: `$${goal} goal`,
        opts,
        cutoff,
      });
    lines.push({ kind: "need", tag: "GOAL CAP", text: bestWord, detail: cap, reason: cap });
  }
  return {
    ok: true,
    goal: true,
    asked: goal,
    goalDollars: goal,
    reached,
    stretches,
    lines,
    notes: [],
    assumptions: [
      { label: "Goal", value: `$${goal} from live hourly scores` },
      { label: "Fit", value: `${currentScoreFit().n || 106} dashes · ±$${currentScoreFit().band}/hr` },
    ],
    summary: reached
      ? `${when} · ${hourLabel(hours)}`
      : bestWord,
    plannedHours: hours,
    clockHours: win.split ? (win.leg2.endMs - win.leg1.startMs) / 3600000 : hours,
    activeHours: hours,
    expectedEarn: Math.round(win.earned),
    earnedLow: Math.round(earnedLow),
    earnedHigh: Math.round(earnedHigh),
    hoursLow,
    hoursHigh,
    goalChip,
    cap,
    split: Boolean(win.split),
    thin: false,
    score,
    band,
    when,
  };
}

function slotOpen(slot, exclude) {
  if (!exclude?.length) return true;
  return !exclude.some((block) => slot.startMs < block.endMs && slot.endMs > block.startMs);
}

export function recommendGoal({ now, goal, ctx, shifts, options, start = null, end = null, today = true, exclude = null } = {}) {
  const parsed = parseGoalDollars(goal);
  const optsPreview = normalizeDashOptions(options);
  const isoDate = zonedParts(start || now).isoDate;
  const dayEnd = holidayClampedEnd(isoDate, end || endOfDashDay(now, undefined, optsPreview.outUntil));
  const origin = start || dashStartAt(now);
  const cutoff = planCutoffLabel(isoDate, optsPreview.outUntil, dayEnd);
  const holiday = holidayInfo(isoDate);
  const base = { remainingHours: Math.max(0, (dayEnd.getTime() - origin.getTime()) / 3600000), end: dayEnd.toISOString(), stretches: [], lines: [], notes: [], plannedHours: 0, goal: true, holidayNote: holiday?.note || "" };
  if (parsed.error) return { ok: false, ...base, error: parsed.error };
  const closed = closedHolidayError(isoDate);
  if (closed) return { ok: false, ...base, error: closed };
  if (base.remainingHours < 0.25) {
    return { ok: false, ...base, error: `There isn't time left before ${cutoff} for a dollar goal.` };
  }
  const opts = normalizeDashOptions(options);
  const pace = milesPaceFromShifts(shifts);
  const slots = buildQuarterSlots(origin, dayEnd, { ...(ctx || {}), now }).filter((slot) => slotOpen(slot, exclude));
  if (!slots.length) return { ok: false, ...base, error: `No rideable quarter-hours left before ${cutoff}.` };

  const maxOne = scooterLegHours(opts.scooter, opts.phoneDashHours);
  let win = bestOneTrip(slots, parsed.dollars, pace, opts, start ? null : now, maxOne);
  if ((!win || !win.reached) && opts.mode !== "one") {
    const split = bestSplit(slots, parsed.dollars, pace, opts, start ? null : now);
    win = betterWindow(win, split);
  }
  if (!win) return { ok: false, ...base, error: `No rideable window left before ${cutoff}.` };
  const plan = describeGoal(win, slots, parsed.dollars, opts, start ? null : now, pace, { today, cutoff, dayEndMs: dayEnd.getTime() });
  if (opts.mode === "one" && !plan.reached) {
    const split = bestSplit(slots, parsed.dollars, pace, { ...opts, mode: "swap", spareBatteryPct: opts.spareBatteryPct ?? 100 }, start ? null : now);
    if (split?.reached) {
      plan.cap = `Switch to 2nd scooter or Recharge same for $${parsed.dollars}`;
      plan.lines.push({ kind: "need", tag: "TO DO", text: plan.cap, detail: plan.cap, reason: plan.cap });
      plan.needsSwap = true;
    }
  }
  return {
    ...base,
    ...attachRideNotes(plan, {
      isoDate,
      start: origin,
      end: dayEnd,
      scanEnd: endOfDashDay(now, undefined, opts.outUntil),
      ctx: ctx || {},
      slots,
    }),
  };
}

export function integratedEarn(plan) {
  return (plan?.stretches || []).reduce((sum, row) => sum + (Number(row.earned) || 0), 0);
}
