import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { academic } from "../js/academic.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { buildOutlook } from "../js/outlook.js";
import {
  CHARGE_BREAK_MIN,
  COMMUTE_ROUND_TRIP_MI,
  PACK_MILES,
  PHONE_CHARGE_MIN,
  SAFE_MILES,
  STAIRS_TURNAROUND_MIN,
  dashVerdict,
  endOfDashDay,
  milesPaceFromShifts,
  planFromSlots,
  recommendDash,
  leftoverBatteryPct,
  phoneChargeMinutes,
  remainingChargeMinutes,
  safeMilesAtBattery,
  safeMilesFor,
  turnaroundFor,
  usableMilesFor,
} from "../js/recommend.js";
import { scooterById } from "../js/scooters.js";
import { hourKey, zonedParts, zonedTimeToUtc } from "../js/time.js";
import { SHELL } from "../js/update.js";

const clear = {
  tempF: 58, pop: 0, precipIn: 0, snowIn: 0, windMph: 6, gustMph: 8,
  rain: false, snow: false, ice: false, text: "Clear",
};

function ctxAt(now, wx = clear) {
  const weatherHours = {};
  for (let i = -2; i < 24 * 3; i++) {
    weatherHours[hourKey(new Date(now.getTime() + i * 3600000))] = { ...wx };
  }
  return {
    now,
    academic,
    events: [],
    games: [],
    holidays: [],
    headlines: [],
    closures: [],
    alerts: [],
    aqi: 30,
    learning: EMPTY_LEARNING,
    shiftsN: 0,
    weatherLive: true,
    usualRangeMi: 18,
    weatherHours,
  };
}

function at(y, m, d, h, mi = 0) {
  return zonedTimeToUtc(y, m, d, h, mi);
}

function slot(start, hours, score, extra = {}) {
  const end = new Date(start.getTime() + hours * 3600000);
  return {
    start,
    end,
    startMs: start.getTime(),
    endMs: end.getTime(),
    hours,
    score,
    rideable: true,
    safetyLevel: "good",
    safetyReason: "",
    rangeFactor: null,
    unconfirmed: false,
    weatherMissing: false,
    comparison: "In line with a typical Friday",
    verdict: "Hot",
    why: "",
    ...extra,
  };
}

function halfHours(start, count, scoreOf) {
  const slots = [];
  for (let i = 0; i < count; i++) {
    const t = new Date(start.getTime() + i * 30 * 60000);
    const score = typeof scoreOf === "function" ? scoreOf(t, i) : scoreOf;
    slots.push(slot(t, 0.5, score));
  }
  return slots;
}

function stretchMiles(plan) {
  return plan.stretches.map((s) => s.miles);
}

test("safe scooter range stays under the 25-mile pack", () => {
  assert.equal(PACK_MILES, 25);
  assert.equal(SAFE_MILES, 20);
  assert.ok(SAFE_MILES < PACK_MILES);
  assert.equal(safeMilesFor(null), 20);
  assert.equal(safeMilesFor(1), 20);
  assert.ok(safeMilesFor(0.8) < 20);
  assert.ok(safeMilesFor(0.8) < PACK_MILES);
  assert.ok(safeMilesFor(1) <= 20);
  assert.equal(COMMUTE_ROUND_TRIP_MI, 1);
  assert.equal(usableMilesFor(1), 19);
  assert.equal(usableMilesFor(0.8), 15);
});

test("battery percent scales range and remaining charge time", () => {
  assert.equal(remainingChargeMinutes(100, 6.5), 0);
  assert.equal(remainingChargeMinutes(60, 6.5), 156);
  assert.equal(remainingChargeMinutes(0, 6.5), 390);
  assert.equal(safeMilesAtBattery(1, 60), 12);
  assert.equal(usableMilesFor(1, 60), 11);
  assert.ok(usableMilesFor(1, 60) < usableMilesFor(1, 100));
  const start = at(2026, 12, 18, 12, 0);
  const slots = halfHours(start, 16, 80);
  const pace = { measured: true, mph: 8, n: 6, note: "measured" };
  const full = planFromSlots(slots, 1, pace, start, { mode: "swap", batteryPct: 100, phoneCharge: false });
  const low = planFromSlots(slots, 1, { measured: true, mph: 4, n: 6, note: "measured" }, start, { mode: "swap", batteryPct: 40, phoneCharge: false });
  assert.equal(full.split, false);
  assert.ok(low.stretches[0], low.summary);
  assert.ok(low.stretches[0].safeMiles < full.stretches[0].safeMiles);
  assert.ok(low.stretches[0].usableMiles <= 8.1, `usable ${low.stretches[0].usableMiles}`);
});

test("saved dashes without miles use a labeled assumption", () => {
  const none = milesPaceFromShifts([]);
  assert.equal(none.measured, false);
  assert.match(none.note, /not a measured pace/);
  assert.match(none.note, /1\.7/);

  const ordersOnly = milesPaceFromShifts([
    { hours: 2, orders: 8 },
    { hours: 1.5, orders: 6 },
    { hours: 3, orders: 10 },
    { hours: 2, orders: 7 },
    { hours: 2, orders: 9 },
  ]);
  assert.equal(ordersOnly.measured, false);

  const few = Array.from({ length: 4 }, () => ({ hours: 2, miles: 10 }));
  const thin = milesPaceFromShifts(few);
  assert.equal(thin.measured, false);
  assert.match(thin.note, /too few/);

  const enough = Array.from({ length: 6 }, () => ({ hours: 2, miles: 16 }));
  const measured = milesPaceFromShifts(enough);
  assert.equal(measured.measured, true);
  assert.equal(measured.mph, 8);
  assert.match(measured.note, /logged miles/);
});

test("the hours budget is spent on the highest scores and not past the ask", () => {
  const start = at(2026, 12, 18, 14, 0);
  const slots = [
    ...halfHours(start, 6, 40),
    ...halfHours(new Date(start.getTime() + 3 * 3600000), 6, 85),
    ...halfHours(new Date(start.getTime() + 6 * 3600000), 4, 55),
  ];
  const plan = planFromSlots(slots, 2, { measured: true, mph: 4, n: 6, note: "measured" });
  assert.ok(plan.plannedHours <= 2.05, `planned ${plan.plannedHours}`);
  assert.ok(plan.plannedHours >= 1.9, `planned ${plan.plannedHours}`);
  assert.ok(plan.stretches.every((s) => s.score >= 85));
  assert.ok(plan.stretches[0].start);
  const open = zonedParts(new Date(plan.stretches[0].start)).hour;
  const close = zonedParts(new Date(plan.stretches[plan.stretches.length - 1].end)).hour;
  assert.ok(open >= 17 && close <= 20, `${open}–${close}`);
  assert.equal(plan.lines.some((line) => line.kind === "charge"), false);
  assert.ok(stretchMiles(plan).every((m) => m <= 20.2));
});

test("each scooter has its own safe mild range", () => {
  assert.equal(scooterById("gt06").safeMildMi, 20);
  assert.equal(scooterById("navee").safeMildMi, 18);
  assert.equal(scooterById("v40").safeMildMi, 11);
  assert.equal(safeMilesFor(1, scooterById("v40")), 11);
  assert.ok(safeMilesFor(0.87, scooterById("v40")) < 11);
  assert.equal(usableMilesFor(0.87, 50, scooterById("v40")) < 5, true);
});

test("waiting for a later window counts as charging time", () => {
  const start = at(2026, 12, 18, 14, 58);
  const slots = [
    ...halfHours(start, 4, 34),
    ...halfHours(new Date(start.getTime() + 4 * 3600000), 8, 72),
  ];
  const plan = planFromSlots(slots, 1.5, { measured: true, mph: 4, n: 6, note: "measured" }, start, {
    mode: "one",
    scooterId: "navee",
    batteryPct: 60,
    phonePct: 100,
  });
  assert.equal(plan.split, false);
  assert.ok(Date.parse(plan.stretches[0].start) > start.getTime() + 30 * 60000, plan.stretches[0].start);
  assert.equal(plan.departurePct, 100);
  const charge = plan.lines.find((line) => line.tag === "CHARGE FIRST");
  assert.ok(charge, "missing charge first");
  assert.match(charge.chips.join(" "), /60% → 100%/);
  assert.doesNotMatch(plan.notes.join(" "), /starts at 60%/);
});

test("late V40 ask shows a short go-now and the charge needed for the full trip", () => {
  const start = at(2026, 12, 18, 21, 0);
  const end = at(2026, 12, 18, 23, 59);
  const slots = [];
  for (let t = start.getTime(); t < end.getTime() - 10 * 60000; t += 30 * 60000) {
    slots.push(slot(new Date(t), 0.5, 70, { rangeFactor: 0.87 }));
  }
  const plan = planFromSlots(slots, 2, { measured: true, mph: 4, n: 6, note: "measured" }, start, {
    mode: "one",
    scooterId: "v40",
    batteryPct: 50,
    phonePct: 100,
  });
  assert.equal(plan.split, false);
  const trip = plan.lines.find((line) => line.kind === "go");
  assert.equal(trip.tag, "GO NOW · SHORT");
  assert.match(trip.chips.join(" "), /orders/);
  assert.match(trip.chips.join(" "), /\$/);
  const need = plan.lines.find((line) => line.kind === "need");
  assert.ok(need, "missing full-trip callout");
  assert.match(`${need.text} ${need.detail}`, /Needs ≥|2nd scooter|charge|11:59|past/i);
  assert.ok(plan.assumptions.length >= 4);
  assert.ok(plan.assumptions.every((row) => row.label && row.value && row.value.length < 80));
  assert.ok(plan.assumptions.every((row) => !/[.!?].+[.!?]/.test(row.value)));
});

test("partial phone battery waits in parallel with a scooter charge", () => {
  assert.equal(phoneChargeMinutes(100), 0);
  assert.equal(phoneChargeMinutes(50), 23);
  const start = at(2026, 12, 18, 12, 0);
  const slots = halfHours(start, 16, 80);
  const pace = { measured: true, mph: 4, n: 6, note: "measured" };
  const full = planFromSlots(slots, 1.5, pace, start, { mode: "one", batteryPct: 100, phonePct: 100 });
  assert.ok(Date.parse(full.stretches[0].start) - start.getTime() < 60000);
  const phoneOnly = planFromSlots(slots, 1.5, pace, start, { mode: "one", batteryPct: 100, phonePct: 50 });
  const phoneWait = Date.parse(phoneOnly.stretches[0].start) - start.getTime();
  assert.ok(phoneWait >= 22 * 60000 && phoneWait <= 35 * 60000, `phone wait ${phoneWait}`);
  assert.match(`${phoneOnly.summary} ${phoneOnly.lines.map((line) => (line.chips || []).join(" ")).join(" ")}`, /Phone 50% → 100%/);
  const both = planFromSlots(slots, 2, { measured: true, mph: 8, n: 6, note: "measured" }, start, {
    mode: "one",
    scooterId: "gt06",
    batteryPct: 20,
    phonePct: 50,
  });
  const bothWait = Date.parse(both.stretches[0].start) - start.getTime();
  assert.ok(bothWait > 23 * 60000, `parallel wait ${bothWait}`);
});

test("break phone minutes change the home turnaround", () => {
  const start = at(2026, 12, 18, 12, 0);
  const slots = halfHours(start, 24, 80);
  const pace = { measured: true, mph: 8, n: 6, note: "measured" };
  const full = planFromSlots(slots, 3, pace, start, { mode: "swap", breakPhoneMin: 45, phonePct: 100 });
  const half = planFromSlots(slots, 3, pace, start, { mode: "swap", breakPhoneMin: 20, phonePct: 100 });
  const none = planFromSlots(slots, 3, pace, start, { mode: "swap", breakPhoneMin: 0, phonePct: 100 });
  assert.equal(full.turnaround.neededMinutes, 55);
  assert.equal(half.turnaround.neededMinutes, 30);
  assert.equal(none.turnaround.neededMinutes, 10);
  assert.match(half.lines.find((line) => line.kind === "turnaround").reason, /20m phone/);
  assert.doesNotMatch(none.lines.find((line) => line.kind === "turnaround").reason, /phone/);
});

test("1 trip stays one continuous window and never splits", () => {
  const start = at(2026, 12, 18, 12, 0);
  const slots = halfHours(start, 20, 80);
  const pace = { measured: true, mph: 4, n: 6, note: "measured" };
  const plan = planFromSlots(slots, 1.5, pace, start, { mode: "one", scooterId: "navee", batteryPct: 60 });
  assert.equal(plan.split, false);
  assert.equal(plan.stretches.length, 1);
  assert.equal(plan.lines.filter((line) => line.kind === "go").length, 1);
  assert.equal(plan.lines.some((line) => line.kind === "turnaround"), false);
  assert.equal(plan.lines.find((line) => line.kind === "go").tag, "1 TRIP");
  assert.doesNotMatch(plan.lines.map((line) => line.tag || "").join(" "), /LEG 1/);
  assert.ok(Math.abs(plan.plannedHours - 1.5) < 0.05, `planned ${plan.plannedHours}`);
  assert.match(plan.summary, /1 trip · 1\.5 hr/);
});

test("1 trip waits to charge when the current battery cannot cover the ask", () => {
  const start = at(2026, 12, 18, 12, 0);
  const slots = halfHours(start, 24, 80);
  const pace = { measured: true, mph: 8, n: 6, note: "measured" };
  const plan = planFromSlots(slots, 2, pace, start, { mode: "one", scooterId: "gt06", batteryPct: 20 });
  assert.equal(plan.split, false);
  assert.equal(plan.stretches.length, 1);
  assert.ok(Date.parse(plan.stretches[0].start) > start.getTime() + 20 * 60000, plan.stretches[0].start);
  const charge = plan.lines.find((line) => line.tag === "CHARGE FIRST");
  assert.ok(charge, "missing charge first");
  assert.match(`${plan.summary} ${(charge.chips || []).join(" ")}`, /Charge first|20% →/);
});

test("1 trip caps to the battery when charging cannot finish in time", () => {
  const start = at(2026, 12, 18, 21, 0);
  const end = at(2026, 12, 18, 23, 59);
  const slots = [];
  for (let t = start.getTime(); t < end.getTime() - 10 * 60000; t += 30 * 60000) {
    slots.push(slot(new Date(t), 0.5, 80));
  }
  const plan = planFromSlots(slots, 4, { measured: true, mph: 8, n: 6, note: "measured" }, start, {
    mode: "one",
    scooterId: "navee",
    batteryPct: 40,
  });
  assert.equal(plan.split, false);
  assert.ok(plan.plannedHours < 3.6, `planned ${plan.plannedHours}`);
  assert.ok(plan.plannedHours >= 0.5, `planned ${plan.plannedHours}`);
  const text = `${plan.summary} ${(plan.lines.find((line) => line.kind === "go")?.chips || []).join(" ")}`;
  assert.match(`${text} ${plan.lines.map((line) => line.tag || "").join(" ")}`, /capped|GO NOW · SHORT|TO DO FULL/);
});

test("a short dash stays one leg when range and phone both cover it", () => {
  const start = at(2026, 12, 18, 12, 0);
  const slots = halfHours(start, 16, 80);
  const pace = { measured: true, mph: 4, n: 6, note: "measured" };
  const plan = planFromSlots(slots, 2, pace, start, { mode: "swap", phoneCharge: true });
  assert.ok(Math.abs(plan.plannedHours - 2) < 0.05, `planned ${plan.plannedHours}`);
  assert.equal(plan.split, false);
  assert.equal(plan.stretches.length, 1);
  assert.equal(plan.lines.filter((line) => line.kind === "go").length, 1);
  assert.equal(plan.lines.some((line) => line.kind === "turnaround" || line.kind === "charge"), false);
  assert.ok(plan.stretches[0].miles + COMMUTE_ROUND_TRIP_MI <= plan.stretches[0].safeMiles + 0.15);
  assert.match(plan.notes.join(" "), /1\.0 mi/);
});

test("four hours with a second scooter splits around phone charge and stairs", () => {
  const start = at(2026, 12, 18, 12, 0);
  const slots = halfHours(start, 24, 80);
  const pace = { measured: true, mph: 8, n: 6, note: "About 8 miles an hour, from dashes that logged miles." };
  const plan = planFromSlots(slots, 4, pace, start, { mode: "swap", phoneCharge: true, phoneChargeMin: 45 });
  assert.equal(plan.split, true);
  assert.equal(plan.stretches.length, 2);
  assert.ok(Math.abs(plan.plannedHours - 4) < 0.08, `planned ${plan.plannedHours}`);
  assert.equal(plan.lines.filter((line) => line.kind === "go").length, 2);
  const turnaround = plan.lines.find((line) => line.kind === "turnaround");
  assert.ok(turnaround, "missing home turnaround");
  assert.match(turnaround.text, /Home ·/);
  assert.match(turnaround.reason, /45m phone/);
  assert.match(turnaround.reason, /10m stairs\/ride/);
  assert.match(turnaround.reason, /Swap scooter/);
  assert.match(plan.summary, /2 legs · 4 hr dashing/);
  assert.ok(plan.stretches[0].hours >= 0.99, `leg 1 ${plan.stretches[0].hours}`);
  assert.ok(plan.stretches[1].hours >= 0.99, `leg 2 ${plan.stretches[1].hours}`);
  const gapMin = (Date.parse(plan.stretches[1].start) - Date.parse(plan.stretches[0].end)) / 60000;
  assert.ok(gapMin >= 54.5, `gap ${gapMin}`);
  assert.ok(plan.clockHours > plan.activeHours + 0.8, `clock ${plan.clockHours} active ${plan.activeHours}`);
  for (const stretch of plan.stretches) {
    assert.ok(stretch.miles <= stretch.usableMiles + 0.15, `miles ${stretch.miles} usable ${stretch.usableMiles}`);
    assert.equal(stretch.commuteMiles, 1);
  }
  assert.equal(turnaroundFor({ mode: "swap", phoneCharge: true }).minutes, PHONE_CHARGE_MIN + STAIRS_TURNAROUND_MIN);
  assert.equal(CHARGE_BREAK_MIN, 45);
  assert.doesNotMatch(plan.lines.map((line) => line.text).join(" "), /finish this same window/);
});

test("recharging the same scooter splits the day around a full charge", () => {
  const start = at(2026, 12, 18, 10, 0);
  const slots = halfHours(start, 28, 78);
  const pace = { measured: true, mph: 8, n: 6, note: "measured" };
  const plan = planFromSlots(slots, 4, pace, start, { mode: "recharge", scooterId: "gt06", phoneCharge: true });
  assert.equal(plan.split, true, plan.summary);
  assert.equal(plan.stretches.length, 2);
  const gapHours = (Date.parse(plan.stretches[1].start) - Date.parse(plan.stretches[0].end)) / 3600000;
  const leftover = leftoverBatteryPct(100, plan.stretches[0].miles, plan.stretches[0].usableMiles);
  const need = remainingChargeMinutes(leftover, scooterById("gt06").fullChargeHours) / 60 + STAIRS_TURNAROUND_MIN / 60;
  assert.ok(gapHours >= need - 0.05, `gap ${gapHours} need ${need}`);
  assert.ok(need < scooterById("gt06").fullChargeHours + STAIRS_TURNAROUND_MIN / 60 || leftover <= 5);
  const turnaround = plan.lines.find((line) => line.kind === "turnaround");
  assert.match(`${turnaround.text} ${turnaround.reason}`, /Recharge GT06/);
  assert.match(plan.notes.join(" "), /GT06|6\.5/);
  assert.ok(plan.clockHours > 4 + 3, `clock ${plan.clockHours}`);
});

test("a late recharge ask keeps the longest split instead of a shorter one-battery fallback", () => {
  const start = at(2026, 12, 18, 17, 0);
  const end = at(2026, 12, 18, 23, 59);
  const slots = [];
  for (let t = start.getTime(); t < end.getTime() - 10 * 60000; t += 30 * 60000) {
    slots.push(slot(new Date(t), 0.5, 80));
  }
  const plan = planFromSlots(slots, 4, { measured: true, mph: 8, n: 6, note: "measured" }, start, {
    mode: "recharge",
    scooterId: "gt06",
    phoneCharge: true,
  });
  assert.equal(plan.split, true, plan.summary);
  assert.ok(plan.plannedHours >= 3.1, `planned ${plan.plannedHours}`);
  assert.ok(Date.parse(plan.stretches[plan.stretches.length - 1].end) <= end.getTime() + 1000);
  if (plan.plannedHours < 3.95) assert.match(`${plan.cap || ""} ${plan.lines.map((line) => line.text).join(" ")}`, /best fit|Midnight|Recharge|Battery/i);
});

test("cold weather shortens each battery and still splits a long dash", () => {
  const start = at(2026, 12, 18, 12, 0);
  const slots = halfHours(start, 20, 80).map((s) => ({ ...s, rangeFactor: 0.5 }));
  const plan = planFromSlots(slots, 2, { measured: true, mph: 8, n: 6, note: "measured" }, start, { mode: "swap" });
  assert.equal(safeMilesFor(0.5), 10);
  assert.equal(usableMilesFor(0.5), 9);
  assert.equal(plan.split, true, plan.summary);
  assert.equal(plan.stretches.length, 2);
  for (const stretch of plan.stretches) {
    assert.ok(stretch.miles <= 9.2, `miles ${stretch.miles}`);
    assert.ok(stretch.safeMiles <= 10.1);
  }
  assert.match(plan.notes.join(" "), /Cold or wind|mi today/);
});

test("a stop during a hot hour is skipped and the reason is named", () => {
  const start = at(2026, 12, 18, 16, 0);
  const slots = halfHours(start, 10, 70).map((s, i) => {
    if (i >= 4 && i < 8) {
      return {
        ...s,
        score: 90,
        rideable: false,
        safetyLevel: "stop",
        safetyReason: "Gusts to 41 mph · stay off the scooter",
      };
    }
    return s;
  });
  const plan = planFromSlots(slots, 2, { measured: true, mph: 4, n: 6, note: "measured" });
  const gustStart = start.getTime() + 2 * 3600000;
  const gustEnd = start.getTime() + 4 * 3600000;
  for (const stretch of plan.stretches) {
    const a = Date.parse(stretch.start);
    const b = Date.parse(stretch.end);
    assert.ok(!(a < gustEnd && b > gustStart), "planned through the gusts");
  }
  const skip = plan.lines.find((line) => line.kind === "skip");
  assert.ok(skip, "missing skip line");
  assert.match(`${skip.text} ${skip.reason}`, /Gusts to 41 mph · stay off the scooter/);
});

test("thin ratings are called out", () => {
  const start = at(2026, 12, 18, 17, 0);
  const slots = halfHours(start, 8, 80).map((s) => ({ ...s, unconfirmed: true }));
  const plan = planFromSlots(slots, 2, { measured: false, mph: null, n: 0, note: "No saved dash includes miles." });
  assert.equal(plan.thin, true);
  assert.match(plan.notes.join(" "), /Thin/);
});

test("the dash day ends at 11:59 PM Eastern", () => {
  const evening = at(2026, 12, 15, 22, 0);
  const end = endOfDashDay(evening);
  const parts = zonedParts(end);
  assert.equal(parts.isoDate, "2026-12-15");
  assert.equal(parts.hour, 23);
  assert.equal(parts.minute, 59);

  const summer = endOfDashDay(at(2026, 7, 4, 21, 0));
  const summerParts = zonedParts(summer);
  assert.equal(summerParts.isoDate, "2026-07-04");
  assert.equal(summerParts.hour, 23);
  assert.equal(summerParts.minute, 59);

  const tooMuch = recommendDash({ now: evening, hours: "3", ctx: ctxAt(evening), shifts: [] });
  assert.equal(tooMuch.ok, true, tooMuch.error);
  assert.ok(tooMuch.plannedHours <= 2.05, `planned ${tooMuch.plannedHours}`);
  assert.equal(tooMuch.split, false);
  for (const stretch of tooMuch.stretches) {
    assert.ok(Date.parse(stretch.end) <= end.getTime());
  }

  const fits = recommendDash({ now: evening, hours: "1", ctx: ctxAt(evening), shifts: [] });
  assert.equal(fits.ok, true, fits.error);
  assert.ok(fits.plannedHours <= 1.05);
  assert.ok(fits.plannedHours >= 0.9);
  for (const stretch of fits.stretches) {
    assert.ok(Date.parse(stretch.end) <= end.getTime());
    assert.ok(Date.parse(stretch.start) >= evening.getTime() - 1000);
    assert.equal(zonedParts(new Date(stretch.end)).isoDate, "2026-12-15");
  }

  const lateNow = at(2026, 12, 15, 23, 0);
  const late = recommendDash({ now: lateNow, hours: "1.5", ctx: ctxAt(lateNow), shifts: [] });
  assert.equal(late.ok, true, late.error);
  assert.ok(late.plannedHours <= 1.05, `planned ${late.plannedHours}`);
  assert.equal(late.split, false);
  assert.ok(Date.parse(late.stretches[0].end) <= endOfDashDay(lateNow).getTime());

  const over = recommendDash({ now: at(2026, 12, 15, 23, 59), hours: "0.5", ctx: ctxAt(at(2026, 12, 15, 23, 59)), shifts: [] });
  assert.equal(over.ok, false);
  assert.match(over.error, /Midnight|11:59 PM/);
});

test("invalid hours are rejected", () => {
  const now = at(2026, 12, 15, 16, 0);
  for (const hours of ["", "   ", "abc", "0", "-2", "0.2", "nope"]) {
    const plan = recommendDash({ now, hours, ctx: ctxAt(now), shifts: [] });
    assert.equal(plan.ok, false, hours);
    assert.match(plan.error, /hours|30 minutes|number/i);
  }
});

test("a real Friday plan stays inside today and prefers later hours", () => {
  const now = at(2026, 12, 18, 14, 0);
  const plan = recommendDash({ now, hours: 2, ctx: ctxAt(now), shifts: [] });
  assert.equal(plan.ok, true, plan.error);
  assert.ok(plan.plannedHours > 1.7 && plan.plannedHours <= 2.05, `planned ${plan.plannedHours}`);
  const end = endOfDashDay(now);
  for (const stretch of plan.stretches) {
    assert.ok(Date.parse(stretch.end) <= end.getTime());
    assert.equal(zonedParts(new Date(stretch.start)).isoDate, "2026-12-18");
    assert.ok(stretch.miles < PACK_MILES);
  }
  const open = zonedParts(new Date(plan.stretches[0].start)).hour;
  assert.ok(open >= 16, `opened at ${open}`);
  assert.match(plan.notes.join(" "), /estimated, not odometer/);
  assert.match(plan.summary, /1 trip · 2 hr|1 leg · 2 hr dashing|2 legs/);
});

test("gusts that stop the ride are left out of the plan", () => {
  const now = at(2026, 12, 18, 16, 0);
  const ctx = ctxAt(now);
  for (const hour of [18, 19]) {
    ctx.weatherHours[hourKey(at(2026, 12, 18, hour, 0))] = {
      ...clear,
      tempF: 50,
      windMph: 18,
      gustMph: 48,
      text: "Windy",
    };
  }
  const plan = recommendDash({ now, hours: 2, ctx, shifts: [] });
  assert.equal(plan.ok, true, plan.error);
  const badStart = at(2026, 12, 18, 18, 0).getTime();
  const badEnd = at(2026, 12, 18, 20, 0).getTime();
  for (const stretch of plan.stretches) {
    const a = Date.parse(stretch.start);
    const b = Date.parse(stretch.end);
    assert.ok(!(a < badEnd && b > badStart));
  }
  const text = `${(plan.skipNotes || []).join(" ")} ${plan.lines.map((line) => `${line.text} ${line.reason || ""}`).join(" ")}`;
  assert.match(text, /extreme wind|Gusts to 48|stay off the scooter/);
  assert.match(text, /normally \d+ · /);
});

test("a wind caution on the recommended hours names the reason", () => {
  const now = at(2026, 12, 18, 17, 0);
  const windy = { ...clear, tempF: 50, windMph: 22, gustMph: 24, text: "Breezy" };
  const plan = recommendDash({ now, hours: 1, ctx: ctxAt(now, windy), shifts: [] });
  assert.equal(plan.ok, true, plan.error);
  const text = plan.lines.map((line) => `${line.detail || ""} ${line.reason || ""}`).join(" ");
  assert.match(text, /Wind around 22/);
});

test("three hours is one continuous window, not separate short dashes", () => {
  const start = at(2026, 12, 18, 14, 0);
  const slots = [
    ...halfHours(start, 6, 34),
    ...halfHours(new Date(start.getTime() + 3 * 3600000), 8, 70),
    ...halfHours(new Date(start.getTime() + 7 * 3600000), 4, 40),
  ];
  const plan = planFromSlots(slots, 3, { measured: true, mph: 4, n: 6, note: "measured" }, start, {
    mode: "swap",
    phoneCharge: false,
  });
  assert.equal(plan.lines.filter((line) => line.kind === "go").length, 1);
  assert.ok(Math.abs(plan.plannedHours - 3) < 0.05);
  assert.equal(plan.stretches.length, 1);
  assert.ok(plan.stretches[0].score >= 70);
  const open = zonedParts(new Date(plan.stretches[0].start)).hour;
  assert.ok(open >= 17, `opened at ${open}`);
  assert.match(plan.summary, /1 leg · 3 hr dashing/);
});

test("a rough ride is not labeled Good", () => {
  const verdict = dashVerdict(74, [{ safetyLevel: "poor", safetyReason: "Heavy rain · the ride is rough" }]);
  assert.match(verdict, /rough/i);
  assert.doesNotMatch(verdict, /^Good$/);
  assert.equal(dashVerdict(67, [{ safetyLevel: "good" }]), "Good");
});

test("the window score matches the Now hours, including a Tuesday morning", () => {
  const now = at(2026, 12, 15, 8, 55);
  const ctx = ctxAt(now);
  const outlook = buildOutlook(now, ctx, 16);
  const plan = recommendDash({ now, hours: 3, ctx, shifts: [], options: { mode: "swap", phoneCharge: false } });
  assert.equal(plan.ok, true, plan.error);
  assert.ok(plan.plannedHours > 1.4, `planned ${plan.plannedHours}`);
  const start = Date.parse(plan.stretches[0].start);
  const end = Date.parse(plan.stretches[0].end);
  const covered = outlook.hours.filter((hour) => {
    const t = Date.parse(hour.at);
    return t >= start - 1000 && t < end - 1000;
  });
  assert.ok(covered.length >= 1, `covered ${covered.length}`);
  if (!plan.split && Math.abs(plan.plannedHours - 3) < 0.05) {
    assert.equal(plan.lines.filter((line) => line.kind === "go").length, 1);
  }
  assert.equal(outlook.hours[0].score, outlook.current.score);
  const morning = recommendDash({
    now, hours: 4, ctx, shifts: [],
    options: { mode: "recharge", scooterId: "gt06", batteryPct: 100, phonePct: 100, outUntil: "17:00" },
  });
  assert.equal(morning.ok, true, morning.error);
  const morningStart = Date.parse(morning.stretches[0].start);
  const morningEnd = Date.parse(morning.stretches[0].end);
  assert.ok(morningStart <= now.getTime() + 60_000, "8:55 recharge should head out for CVS");
  assert.ok(morningEnd > at(2026, 12, 15, 9, 0).getTime(), "the first leg should still cover 9:00");
});

test("the widget is on the Now screen and the shell cache includes it", () => {
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  assert.match(app, /Dash recommender/);
  assert.match(app, /recommendDash/);
  assert.match(app, /1 trip/);
  assert.match(app, /data-setting="phonePct"/);
  assert.match(app, /Break phone/);
  assert.doesNotMatch(app, /Phone charge ·/);
  assert.match(app, /2nd scooter/);
  assert.match(app, /Recharge same/);
  assert.match(app, /opts.mode === "one"/);
  assert.match(app, /Assumptions/);
  assert.match(app, /dash-setup/);
  assert.match(app, /Adjust/);
  assert.match(app, /dashSetupOpen/);
  assert.match(sw, /js\/recommend\.js/);
  assert.match(sw, /js\/scooters\.js/);
  assert.match(sw, new RegExp(SHELL));
  assert.doesNotMatch(app, /lane closure/i);
  assert.doesNotMatch(app, /Indego/i);
});
