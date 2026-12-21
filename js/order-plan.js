import { currentDeliveryStats, payForOrders } from "./delivery.js";
import { buildQuarterSlots } from "./goal-plan.js";
import {
  COMMUTE_ROUND_TRIP_MI,
  MILES_PER_ORDER,
  departureBatteryPct,
  endOfDashDay,
  leftoverBatteryPct,
  normalizeDashOptions,
  outUntilLabel,
  planCutoffLabel,
  phoneAfterBreakCharge,
  phoneAfterDash,
  phoneChargeMinutes,
  phoneRuntimeHours,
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
import { formatTime, zonedParts } from "./time.js";
import { bandFor, estOrdersPerHour, verdictFor, windPaceFactor } from "./score.js";

const STEP = 0.25;

export function parseOrderGoal(raw) {
  if (raw == null || String(raw).trim() === "") return { error: "Enter how many orders you want." };
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n)) return { error: "That isn't a number of orders. Try 10." };
  if (n < 1) return { error: "Ask for at least 1 order." };
  if (n > 40) return { error: "Ask for 40 orders or fewer." };
  return { orders: Math.round(n) };
}

function canRide(slot) {
  if (!slot || slot.rideable === false) return false;
  return slot.safetyLevel !== "stop" && slot.safetyLevel !== "poor";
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

function growOrders(slots, startIdx, need, batteryPct, scooter, maxHours) {
  const pieces = [];
  let hours = 0;
  let orders = 0;
  let miles = 0;
  let usable = usableMilesFor(null, batteryPct, scooter);
  let prevEnd = null;
  for (let j = startIdx; j < slots.length && orders < need - 0.02 && hours < maxHours - 1e-6; j++) {
    const slot = slots[j];
    if (prevEnd != null && slot.startMs - prevEnd > 60_000) break;
    if (!canRide(slot)) break;
    usable = Math.min(usable, usableMilesFor(slot.rangeFactor, batteryPct, scooter));
    const rate = estOrdersPerHour(slot.score) * windPaceFactor(slot.gustMph);
    const roomOrders = rate > 0 ? Math.max(0, (usable - miles) / MILES_PER_ORDER) : 0;
    const roomHours = rate > 0 ? roomOrders / rate : 0;
    const take = Math.min(slot.hours, maxHours - hours, roomHours, (need - orders) / Math.max(rate, 0.01));
    if (take < 0.08) break;
    const pieceOrders = take * rate;
    pieces.push({
      ...slot,
      hours: take,
      startMs: slot.startMs,
      endMs: slot.startMs + take * 3600000,
      orders: pieceOrders,
      miles: pieceOrders * MILES_PER_ORDER,
    });
    hours += take;
    orders += pieceOrders;
    miles += pieceOrders * MILES_PER_ORDER;
    prevEnd = slot.startMs + take * 3600000;
    if (take + 1e-6 < slot.hours) break;
  }
  if (!pieces.length) return null;
  const score = hours ? pieces.reduce((sum, piece) => sum + piece.score * piece.hours, 0) / hours : 0;
  return {
    pieces,
    startMs: pieces[0].startMs,
    endMs: pieces[pieces.length - 1].endMs,
    hours,
    orders,
    miles,
    score,
    usableMiles: usable,
    batteryPct,
    reached: orders >= need - 0.05,
    scooterId: scooter?.id || null,
    scooterShort: scooter?.shortName || "",
  };
}

function better(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a.reached !== b.reached) return a.reached ? a : b;
  if (a.reached && b.reached) {
    if (a.hours < b.hours - 0.02) return a;
    if (b.hours < a.hours - 0.02) return b;
    if (a.score > b.score + 0.4) return a;
    if (b.score > a.score + 0.4) return b;
    return a.startMs <= b.startMs ? a : b;
  }
  if (a.orders > b.orders + 0.05) return a;
  if (b.orders > a.orders + 0.05) return b;
  return a.hours <= b.hours ? a : b;
}

function bestOne(slots, need, opts, now) {
  const origin = now instanceof Date ? now.getTime() : slots[0]?.startMs;
  const phoneWait = phoneChargeMinutes(opts.phonePct);
  const ready = origin != null && phoneWait > 0 ? slotsAfter(slots, origin + phoneWait * 60000) : slots;
  let best = null;
  for (let i = 0; i < ready.length; i++) {
    const waitHours = origin != null ? Math.max(0, (ready[i].startMs - origin) / 3600000) : 0;
    const dep = departureBatteryPct(opts.batteryPct, waitHours, opts.scooter.fullChargeHours);
    const win = growOrders(ready, i, need, dep, opts.scooter, scooterLegHours(opts.scooter, opts.phoneDashHours));
    if (!win) continue;
    win.departurePct = dep;
    best = better(best, win);
  }
  return best;
}

function bestSplit(slots, need, opts, now) {
  const origin = now instanceof Date ? now.getTime() : slots[0]?.startMs;
  const phoneWait = phoneChargeMinutes(opts.phonePct);
  const ready = origin != null && phoneWait > 0 ? slotsAfter(slots, origin + phoneWait * 60000) : slots;
  const leg2Scooter = opts.mode === "swap" ? opts.spareScooter : opts.scooter;
  const leg2Start = opts.mode === "swap" ? opts.spareBatteryPct : 100;
  let best = null;
  for (let i = 0; i < ready.length; i++) {
    const waitHours = origin != null ? Math.max(0, (ready[i].startMs - origin) / 3600000) : 0;
    const dep = departureBatteryPct(opts.batteryPct, waitHours, opts.scooter.fullChargeHours);
    const firstMax = growOrders(ready, i, 99, dep, opts.scooter, scooterLegHours(opts.scooter, opts.phoneDashHours));
    if (!firstMax) continue;
    for (let h1 = MIN_SPLIT_LEG_HOURS; h1 <= firstMax.hours + 1e-9; h1 = Math.round((h1 + STEP) * 100) / 100) {
      const leg1 = growOrders(ready, i, 99, dep, opts.scooter, h1);
      if (!leg1 || leg1.hours < h1 - 0.05) continue;
      if (leg1.hours < MIN_SPLIT_LEG_HOURS - 0.02) continue;
      if (leg1.orders >= need - 0.05) {
        best = better(best, { ...leg1, split: false, departurePct: dep });
        continue;
      }
      const leftover = leftoverBatteryPct(dep, leg1.miles + COMMUTE_ROUND_TRIP_MI, leg1.usableMiles + COMMUTE_ROUND_TRIP_MI);
      const turnaround = turnaroundFor({ ...opts, batteryPct: dep }, leftover);
      const later = slotsAfter(slots, leg1.endMs + turnaround.minutes * 60000);
      if (!later.length) continue;
      const phoneLeg2 = scooterLegHours(leg2Scooter, phoneRuntimeHours(phoneAfterBreakCharge(phoneAfterDash(opts.phonePct, leg1.hours), opts.breakPhoneMin)));
      const still = Math.max(0, need - leg1.orders);
      let leg2 = null;
      for (let j = 0; j < later.length; j++) {
        if (!canRide(later[j])) continue;
        const laterWait = origin != null ? Math.max(0, (later[j].startMs - origin) / 3600000) : 0;
        const pct = departureBatteryPct(leg2Start, laterWait, leg2Scooter.fullChargeHours);
        const cand = growOrders(later, j, still, pct, leg2Scooter, phoneLeg2);
        if (!cand) continue;
        if (cand.hours < MIN_SPLIT_LEG_HOURS - 0.02) continue;
        if (!leg2 || (cand.reached && !leg2.reached) || (cand.reached === leg2.reached && cand.orders > leg2.orders + 0.05) || (Math.abs(cand.orders - leg2.orders) <= 0.05 && cand.hours < leg2.hours)) {
          leg2 = cand;
        }
      }
      if (!leg2) continue;
      const hours = leg1.hours + leg2.hours;
      const orders = leg1.orders + leg2.orders;
      const cand = {
        split: true,
        reached: orders >= need - 0.05,
        hours,
        orders,
        score: hours ? (leg1.score * leg1.hours + leg2.score * leg2.hours) / hours : 0,
        startMs: leg1.startMs,
        endMs: leg2.endMs,
        leg1,
        leg2,
        turnaround,
        departurePct: dep,
      };
      best = better(best, cand);
    }
  }
  return best;
}

function span(startMs, endMs) {
  return `${formatTime(new Date(startMs))}–${formatTime(new Date(endMs))}`;
}

function hourText(hours) {
  return `${Math.round(hours * 10) / 10} hr`;
}

function describe(win, need, opts, meta) {
  const stats = currentDeliveryStats();
  const orders = win.split ? win.orders : win.orders;
  const pay = payForOrders(Math.min(need, orders), stats);
  const hours = win.hours;
  const rate = hours > 0 ? orders / hours : 3.5;
  const hoursLow = Math.max(0.3, Math.round((need / Math.max(rate * 1.12, 2.2)) * 10) / 10);
  const hoursHigh = Math.max(hoursLow, Math.round((need / Math.max(rate * 0.82, 1.6)) * 10) / 10);
  const reached = orders >= need - 0.05;
  const shownOrders = reached ? need : Math.max(0, Math.round(orders * 10) / 10);
  const stretches = win.split
    ? [win.leg1, win.leg2].map((leg) => ({
      start: new Date(leg.startMs).toISOString(),
      end: new Date(leg.endMs).toISOString(),
      hours: leg.hours,
      orders: Math.round(leg.orders * 10) / 10,
      score: Math.round(leg.score),
      scooterId: leg.scooterId,
      scooterShort: leg.scooterShort,
    }))
    : [{
      start: new Date(win.startMs).toISOString(),
      end: new Date(win.endMs).toISOString(),
      hours: win.hours,
      orders: Math.round(win.orders * 10) / 10,
      score: Math.round(win.score),
      scooterId: win.scooterId,
      scooterShort: win.scooterShort,
    }];
  const lines = [];
  const legs = win.split ? [win.leg1, win.leg2] : [win];
  legs.forEach((leg, i) => {
    lines.push({
      kind: "go",
      tag: win.split ? `LEG ${i + 1} · ${leg.scooterShort}` : opts.mode === "one" ? "1 TRIP" : "1 LEG",
      when: `${span(leg.startMs, leg.endMs)} · ~${Math.round(leg.orders * 10) / 10} orders`,
      score: Math.round(leg.score),
      band: bandFor(Math.round(leg.score)),
      verdict: verdictFor(bandFor(Math.round(leg.score))),
      chips: [`~${Math.round(leg.orders * 10) / 10} orders`, hourText(leg.hours)],
    });
  });
  if (win.split) {
    lines.splice(1, 0, {
      kind: "turnaround",
      tag: "HOME BREAK",
      when: span(win.leg1.endMs, win.leg2.startMs),
      duration: `${win.turnaround.minutes}m`,
      chips: [win.turnaround.why],
      text: `Home · ${span(win.leg1.endMs, win.leg2.startMs)}`,
    });
  }
  let cap = "";
  if (!reached) {
    const maxOrders = Math.max(0, Math.round(orders * 10) / 10);
    const scooter = opts.scooter.shortName;
    cap = opts.mode === "one"
      ? `Max ~${maxOrders} orders on 1 ${scooter} charge · Switch to 2nd scooter or Recharge same for ${need}`
      : shortfallCap({
        reached,
        plannedHours: hours,
        planEndMs: win.split ? win.leg2.endMs : win.endMs,
        dayEndMs: meta.dayEndMs,
        slots: meta.slots,
        hoursLow,
        hoursHigh,
        goalLabel: `${need} orders`,
        opts,
        cutoff: meta.cutoff,
      });
    lines.push({ kind: "need", tag: "ORDER CAP", text: cap, detail: cap, reason: cap });
  }
  const score = Math.round(win.score);
  return {
    ok: true,
    ordersMode: true,
    goal: true,
    asked: need,
    reached,
    stretches,
    lines,
    notes: [],
    assumptions: [
      { label: "Orders", value: `${need} deliveries · ${stats.avgPay.toFixed(2)} avg · $${stats.lowPay.toFixed(2)}–$${stats.highPay.toFixed(2)}` },
      { label: "Pack", value: `${MILES_PER_ORDER} mi per order · ${COMMUTE_ROUND_TRIP_MI} mi home trip` },
    ],
    summary: reached
      ? `${span(win.split ? win.leg1.startMs : win.startMs, win.split ? win.leg2.endMs : win.endMs)} · ${hourText(hours)}`
      : `${meta.today ? "Best today" : "Best that day"}`,
    plannedHours: hours,
    plannedOrders: Math.round(orders * 10) / 10,
    expectedEarn: Math.round(Math.min(need, orders) * stats.avgPay),
    earnedLow: pay.low,
    earnedHigh: pay.high,
    goalChip: reached
      ? `Goal ${need} orders · ~${Math.round(hours * 10) / 10} hr (typically ${hoursLow.toFixed(1)}–${hoursHigh.toFixed(1)} hr)`
      : `Goal ${need} orders · best ~${shownOrders} orders in ~${Math.round(hours * 10) / 10} hr`,
    cap,
    split: Boolean(win.split),
    turnaround: win.turnaround || null,
    score,
    band: bandFor(score),
    payLabel: pay.label,
  };
}

function slotOpen(slot, exclude) {
  if (!exclude?.length) return true;
  return !exclude.some((block) => slot.startMs < block.endMs && slot.endMs > block.startMs);
}

export function recommendOrders({ now, orders, ctx, options, start = null, end = null, today = true, exclude = null } = {}) {
  const parsed = parseOrderGoal(orders);
  const opts = normalizeDashOptions(options);
  const isoDate = zonedParts(start || now).isoDate;
  const dayEnd = holidayClampedEnd(isoDate, end || endOfDashDay(now, undefined, opts.outUntil));
  const origin = start || dashStartAt(now);
  const cutoff = planCutoffLabel(isoDate, opts.outUntil, dayEnd);
  const holiday = holidayInfo(isoDate);
  const base = {
    remainingHours: Math.max(0, (dayEnd.getTime() - origin.getTime()) / 3600000),
    end: dayEnd.toISOString(),
    stretches: [],
    lines: [],
    notes: [],
    plannedHours: 0,
    ordersMode: true,
    holidayNote: holiday?.note || "",
  };
  if (parsed.error) return { ok: false, ...base, error: parsed.error };
  const closed = closedHolidayError(isoDate);
  if (closed) return { ok: false, ...base, error: closed };
  if (base.remainingHours < 0.25) {
    return { ok: false, ...base, error: `There isn't time left before ${cutoff} for an orders goal.` };
  }
  const slots = buildQuarterSlots(origin, dayEnd, { ...(ctx || {}), now }).filter((slot) => slotOpen(slot, exclude));
  if (!slots.length) return { ok: false, ...base, error: `No rideable quarter-hours left before ${cutoff}.` };
  let win = bestOne(slots, parsed.orders, opts, start ? null : now);
  if ((!win || !win.reached) && opts.mode !== "one") {
    win = better(win, bestSplit(slots, parsed.orders, opts, start ? null : now));
  }
  if (!win) return { ok: false, ...base, error: `No rideable window left before ${cutoff}.` };
  const plan = describe(win, parsed.orders, opts, { today, cutoff, dayEndMs: dayEnd.getTime(), slots });
  if (opts.mode === "one" && !plan.reached) {
    const split = bestSplit(slots, parsed.orders, { ...opts, mode: "swap", spareBatteryPct: opts.spareBatteryPct ?? 100 }, start ? null : now);
    if (split?.reached) {
      plan.cap = `Max ~${plan.plannedOrders} orders on 1 ${opts.scooter.shortName} charge · Switch to 2nd scooter or Recharge same for ${parsed.orders}`;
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
