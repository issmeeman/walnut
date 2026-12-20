import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { academic } from "../js/academic.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { recommendGoal } from "../js/goal-plan.js";
import {
  endOfDashDay,
  phoneAfterBreakCharge,
  phoneAfterDash,
  phoneRuntimeHours,
  planFromSlots,
  recommendDash,
} from "../js/recommend.js";
import { baselinePoints, demandDow, scoreAt, shapeTrust } from "../js/score.js";
import { scooterById } from "../js/scooters.js";
import { hourKey, zonedParts, zonedTimeToUtc } from "../js/time.js";
import { dayBounds, daysFromToday, forecastLooseness, planWeek } from "../js/week-plan.js";

function at(y, m, d, h, mi = 0) {
  return zonedTimeToUtc(y, m, d, h, mi);
}

function slot(start, hours, score, extra = {}) {
  const end = new Date(start.getTime() + hours * 3600000);
  return {
    start, end, startMs: start.getTime(), endMs: end.getTime(), hours, score,
    rideable: true, safetyLevel: "good", safetyReason: "", rangeFactor: 1,
    unconfirmed: false, weatherMissing: false, ...extra,
  };
}

function halfHours(start, count, scoreOf) {
  const slots = [];
  for (let i = 0; i < count; i++) {
    const t = new Date(start.getTime() + i * 30 * 60000);
    const score = typeof scoreOf === "function" ? scoreOf(t, i) : scoreOf;
    const extra = typeof scoreOf === "function" ? {} : {};
    slots.push(slot(t, 0.5, score, extra));
  }
  return slots;
}

function ctxAt(now) {
  const weatherHours = {};
  for (let i = -2; i < 36; i++) {
    weatherHours[hourKey(new Date(now.getTime() + i * 3600000))] = {
      tempF: 58, pop: 0, precipIn: 0, snowIn: 0, windMph: 6, gustMph: 8,
      rain: false, snow: false, ice: false, text: "Clear",
    };
  }
  return {
    now, academic, events: [], games: [], holidays: [], headlines: [], closures: [],
    alerts: [], aqi: 30, learning: EMPTY_LEARNING, shiftsN: 0, weatherLive: true,
    usualRangeMi: 20, weatherHours,
  };
}

test("1 trip never plans past the phone runtime and capped fallback stays within the ask", () => {
  const start = at(2026, 12, 18, 12, 0);
  const slots = halfHours(start, 20, 70);
  const pace = { measured: true, mph: 4, n: 6, note: "measured" };
  const plan = planFromSlots(slots, 5, pace, start, { mode: "one", scooterId: "gt06", phonePct: 100, batteryPct: 100 });
  assert.ok(plan.plannedHours <= 3.55, `planned ${plan.plannedHours}`);
  assert.ok(plan.plannedHours <= 5.05);
  const capped = planFromSlots(slots, 3, pace, start, { mode: "one", scooterId: "v40", phonePct: 100, batteryPct: 40 });
  assert.ok((capped.plannedHours || 0) <= 3.05, `capped ${capped.plannedHours}`);
});

test("a cold late hour does not block a valid evening 1 trip", () => {
  const start = at(2026, 12, 18, 16, 0);
  const slots = [];
  for (let i = 0; i < 16; i++) {
    const t = new Date(start.getTime() + i * 30 * 60000);
    const hour = zonedParts(t).hour;
    slots.push(slot(t, 0.5, hour >= 17 && hour <= 20 ? 72 : 40, { rangeFactor: hour >= 22 ? 0.45 : 1 }));
  }
  const plan = planFromSlots(slots, 3, { measured: true, mph: 4, n: 6, note: "measured" }, start, {
    mode: "one", scooterId: "gt06", batteryPct: 100, phonePct: 100,
  });
  assert.equal(plan.split, false);
  assert.ok(plan.plannedHours >= 2.9, plan.summary);
  assert.ok(!plan.fallback, plan.summary);
});

test("partial phone charge trims the current hour instead of skipping it", () => {
  const start = at(2026, 12, 18, 17, 0);
  const slots = halfHours(start, 10, 70);
  const plan = planFromSlots(slots, 1, { measured: true, mph: 4, n: 6, note: "measured" }, start, {
    mode: "one", scooterId: "gt06", batteryPct: 100, phonePct: 95,
  });
  assert.ok(plan.stretches[0], plan.summary);
  const started = Date.parse(plan.stretches[0].start);
  assert.ok(started < start.getTime() + 20 * 60000, `started ${plan.stretches[0].start}`);
  assert.ok(started >= start.getTime() + 1 * 60000, `started ${plan.stretches[0].start}`);
});

test("breakPhoneMin 0 keeps total dash time inside remaining phone runtime", () => {
  const start = at(2026, 12, 18, 12, 0);
  const slots = halfHours(start, 20, 75);
  const plan = planFromSlots(slots, 4, { measured: true, mph: 4, n: 6, note: "measured" }, start, {
    mode: "swap", scooterId: "gt06", spareScooterId: "navee", batteryPct: 100, spareBatteryPct: 100,
    phonePct: 100, breakPhoneMin: 0,
  });
  if (plan.split) assert.ok(plan.plannedHours <= 3.55, `planned ${plan.plannedHours}`);
  assert.ok(phoneAfterDash(100, 2) < 50);
  assert.equal(phoneAfterBreakCharge(40, 45), 100);
  assert.ok(phoneRuntimeHours(100) === 3.5);
});

test("$ Goal 1 trip never silently renders a swap plan", () => {
  const now = at(2026, 12, 18, 16, 0);
  const plan = recommendGoal({
    now, goal: 180, ctx: ctxAt(now), shifts: [],
    options: { mode: "one", scooterId: "gt06", batteryPct: 100, phonePct: 100 },
  });
  assert.equal(plan.ok, true, plan.error);
  if (!plan.reached) {
    assert.equal(plan.split, false, plan.summary);
    assert.ok(!plan.lines.some((line) => String(line.tag || "").startsWith("LEG 2")));
  }
});

test("$ Goal swap can wait after the home break for a better Leg 2", () => {
  const now = at(2026, 12, 18, 12, 0);
  const plan = recommendGoal({
    now, goal: 140, ctx: ctxAt(now), shifts: [],
    options: { mode: "swap", scooterId: "gt06", spareScooterId: "navee", batteryPct: 100, spareBatteryPct: 70, phonePct: 100, breakPhoneMin: 45 },
  });
  assert.equal(plan.ok, true, plan.error);
  if (plan.split) {
    assert.ok(Date.parse(plan.stretches[1].start) > Date.parse(plan.stretches[0].end));
    assert.ok(plan.lines.some((line) => String(line.tag || "").startsWith("LEG 2")));
  }
});

test("post-midnight hours use the previous day's demand pattern", () => {
  assert.equal(demandDow(0, 1), 6);
  assert.equal(demandDow(5, 1), 4);
  assert.ok(baselinePoints(0, 1) > baselinePoints(1, 1), "Sunday 1 AM should keep Saturday night demand");
  assert.ok(baselinePoints(5, 1) < baselinePoints(6, 22), "Friday 1 AM should not keep Friday night boost");
  assert.equal(shapeTrust(0, 1), 0.82);
  const satNight = scoreAt(at(2026, 12, 20, 1, 0), ctxAt(at(2026, 12, 20, 1, 0)));
  const sunNight = scoreAt(at(2026, 12, 21, 1, 0), ctxAt(at(2026, 12, 21, 1, 0)));
  assert.ok(satNight.score !== sunNight.score || baselinePoints(0, 1) !== baselinePoints(1, 1));
});

test("Out until can end at 9 PM or extend past midnight to 2 AM", () => {
  const evening = at(2026, 12, 18, 18, 0);
  const nine = endOfDashDay(evening, undefined, "21:00");
  assert.equal(zonedParts(nine).hour, 21);
  const two = endOfDashDay(evening, undefined, "02:00");
  assert.equal(zonedParts(two).isoDate, "2026-12-19");
  assert.equal(zonedParts(two).hour, 2);
  const plan = recommendDash({
    now: evening, hours: 2, ctx: ctxAt(evening), shifts: [],
    options: { mode: "swap", outUntil: "21:00", scooterId: "gt06" },
  });
  assert.equal(plan.ok, true, plan.error);
  if (plan.stretches[0]) assert.ok(Date.parse(plan.stretches[plan.stretches.length - 1].end) <= nine.getTime() + 1000);
  const bounds = dayBounds(evening, "2026-12-18", undefined, "02:00");
  assert.equal(zonedParts(bounds.end).hour, 2);
});

test("range overrides flow into the recommender scooter pack", () => {
  const start = at(2026, 12, 18, 17, 0);
  const slots = halfHours(start, 8, 70);
  const stock = planFromSlots(slots, 2, { measured: true, mph: 6, n: 6, note: "measured" }, start, {
    mode: "one", scooterId: "gt06", batteryPct: 100, phonePct: 100,
  });
  const tight = planFromSlots(slots, 2, { measured: true, mph: 6, n: 6, note: "measured" }, start, {
    mode: "one", scooterId: "gt06", batteryPct: 100, phonePct: 100, rangeOverrides: { gt06: 8 },
  });
  assert.ok(stock.stretches[0]);
  assert.ok((tight.stretches[0]?.safeMiles || 0) < (stock.stretches[0]?.safeMiles || 99) || tight.fallback || !tight.stretches[0]);
  assert.equal(scooterById("gt06").safeMildMi, 20);
});

test("week plan tomorrow-start looseness and $ Goal bands use days from today", () => {
  const now = at(2026, 12, 20, 12, 0);
  assert.equal(daysFromToday(now, "2026-12-20"), 0);
  assert.equal(daysFromToday(now, "2026-12-21"), 1);
  assert.equal(forecastLooseness(2).id, "live");
  assert.equal(forecastLooseness(3).id, "loose");
  const week = planWeek({
    now, days: 3, start: "tomorrow", hoursMode: "same", unit: "goal", sameGoal: 80,
    ctx: ctxAt(now), shifts: [], options: { mode: "swap", scooterId: "gt06" },
  });
  assert.equal(week.days[0].date, "2026-12-21");
  assert.equal(week.days[0].looseness.id, "live");
  assert.equal(week.days[1].looseness.id, "loose");
  const liveBand = week.days[0].pay.high - week.days[0].pay.low;
  const looseBand = week.days[1].pay.high - week.days[1].pay.low;
  assert.ok(looseBand >= liveBand);
});

test("Out until picker and v30 shell are wired", () => {
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  assert.match(app, /Out until/);
  assert.match(app, /data-setting="outUntil"/);
  assert.match(app, /visibilitychange/);
  assert.match(app, /state.weekResult = null/);
  assert.match(sw, /walnut-shell-v30/);
});
