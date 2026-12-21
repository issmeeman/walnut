import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { academic } from "../js/academic.js";
import { currentScoreFit, payFromScore } from "../js/earn.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import {
  GOAL_RATE_FLOOR,
  buildQuarterSlots,
  goalRates,
  integratedEarn,
  parseGoalDollars,
  recommendGoal,
} from "../js/goal-plan.js";
import { hourKey, zonedTimeToUtc } from "../js/time.js";
import { planWeek } from "../js/week-plan.js";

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
    usualRangeMi: 20,
    weatherHours,
  };
}

function at(y, m, d, h, mi = 0) {
  return zonedTimeToUtc(y, m, d, h, mi);
}

test("goal rates use the live 107-dash fit and a $12 floor", () => {
  const fit = currentScoreFit();
  assert.equal(fit.n, 107);
  const hot = goalRates(80);
  const pay = payFromScore(80);
  assert.ok(Math.abs(hot.mid - pay.perHour) < 1e-9);
  assert.equal(hot.high, pay.high);
  assert.equal(hot.low, Math.max(GOAL_RATE_FLOOR, pay.low));
  const slow = goalRates(10);
  assert.ok(slow.low >= GOAL_RATE_FLOOR);
  assert.equal(parseGoalDollars("$100").dollars, 100);
});

test("hot dinner hours take fewer hours to hit $100 than slower afternoon hours", () => {
  const dinnerNow = at(2026, 12, 18, 17, 0);
  const afternoonNow = at(2026, 12, 18, 14, 0);
  const dinner = recommendGoal({
    now: dinnerNow,
    goal: 100,
    ctx: ctxAt(dinnerNow),
    shifts: [],
    options: { mode: "swap", scooterId: "gt06", batteryPct: 100, phonePct: 100 },
  });
  const afternoonSlots = buildQuarterSlots(afternoonNow, at(2026, 12, 18, 16, 45), ctxAt(afternoonNow));
  const afternoonRate = afternoonSlots.reduce((sum, slot) => sum + slot.rate * slot.hours, 0)
    / afternoonSlots.reduce((sum, slot) => sum + slot.hours, 0);
  const dinnerRate = dinner.expectedEarn / dinner.plannedHours;
  assert.equal(dinner.ok, true, dinner.error);
  assert.ok(dinner.reached, dinner.summary);
  assert.ok(dinnerRate > afternoonRate, `dinner ${dinnerRate} vs afternoon ${afternoonRate}`);
  const afternoonHours = 100 / afternoonRate;
  assert.ok(dinner.plannedHours < afternoonHours, `dinner ${dinner.plannedHours}h should beat afternoon ${afternoonHours}h`);
});

test("the recommended $100 window integrates to at least $100 at the expected rate", () => {
  const now = at(2026, 12, 18, 11, 0);
  const plan = recommendGoal({
    now,
    goal: 100,
    ctx: ctxAt(now),
    shifts: [],
    options: { mode: "swap", scooterId: "gt06", batteryPct: 100, spareBatteryPct: 100, phonePct: 100 },
  });
  assert.equal(plan.ok, true, plan.error);
  assert.ok(plan.reached, plan.cap || plan.summary);
  assert.ok(plan.expectedEarn >= 100, `earned ${plan.expectedEarn}`);
  assert.ok(integratedEarn(plan) >= 99);
  const start = Date.parse(plan.stretches[0].start);
  const end = Date.parse(plan.stretches[plan.stretches.length - 1].end);
  const slots = buildQuarterSlots(new Date(start), new Date(end), ctxAt(now)).filter((slot) => slot.startMs >= start - 1000 && slot.endMs <= end + 1000);
  const integrated = slots.reduce((sum, slot) => sum + slot.rate * slot.hours, 0);
  assert.ok(integrated >= 99, `integrated ${integrated}`);
});

test("realistic min-max duration comes from the scoreFit band", () => {
  const now = at(2026, 12, 18, 16, 30);
  const plan = recommendGoal({
    now,
    goal: 100,
    ctx: ctxAt(now),
    shifts: [],
    options: { mode: "swap", scooterId: "gt06" },
  });
  assert.equal(plan.ok, true, plan.error);
  assert.ok(plan.hoursLow < plan.plannedHours + 0.05, `${plan.hoursLow} vs ${plan.plannedHours}`);
  assert.ok(plan.hoursHigh > plan.plannedHours - 0.05, `${plan.hoursHigh} vs ${plan.plannedHours}`);
  assert.ok(plan.hoursHigh > plan.hoursLow);
  assert.match(plan.goalChip, /Goal \$100 · typically \d+\.\d–\d+\.\d hr/);
});

test("battery, charge first, 2-leg split, and unreachable caps work in $ mode", () => {
  const now = at(2026, 12, 18, 16, 0);
  const ctx = ctxAt(now);
  const lowBatt = recommendGoal({
    now,
    goal: 80,
    ctx,
    shifts: [],
    options: { mode: "one", scooterId: "gt06", batteryPct: 25, phonePct: 40 },
  });
  assert.equal(lowBatt.ok, true, lowBatt.error);
  const charge = (lowBatt.lines || []).find((line) => line.kind === "charge" || line.tag === "CHARGE FIRST");
  assert.ok(charge || Date.parse(lowBatt.stretches[0].start) > now.getTime() + 5 * 60000, "expected a charge-first delay");

  const split = recommendGoal({
    now: at(2026, 12, 18, 11, 0),
    goal: 160,
    ctx: ctxAt(at(2026, 12, 18, 11, 0)),
    shifts: [],
    options: { mode: "swap", scooterId: "gt06", batteryPct: 100, spareBatteryPct: 100, phonePct: 100 },
  });
  assert.equal(split.ok, true, split.error);
  assert.ok(split.reached || split.expectedEarn > 80, split.summary);
  if (split.reached) assert.equal(split.split, true, split.summary);

  const late = recommendGoal({
    now: at(2026, 12, 18, 22, 40),
    goal: 150,
    ctx: ctxAt(at(2026, 12, 18, 22, 40)),
    shifts: [],
    options: { mode: "one", scooterId: "gt06", batteryPct: 100, phonePct: 100 },
  });
  assert.equal(late.ok, true, late.error);
  assert.equal(late.reached, false);
  assert.match(`${late.cap} ${late.summary}`, /Best today|2nd scooter|Midnight/i);
  assert.doesNotMatch(`${late.cap} ${late.summary}`, /Best tonight|11:59/);
  assert.doesNotMatch(late.cap, /~\$.+–/);
});

test("week plan $ mode supports same-each-day and custom day-off goals", () => {
  const now = at(2026, 12, 20, 12, 0);
  const ctx = ctxAt(now);
  const same = planWeek({
    now,
    days: 3,
    start: "tomorrow",
    hoursMode: "same",
    unit: "goal",
    sameGoal: 100,
    ctx,
    shifts: [],
    options: { mode: "swap", scooterId: "gt06" },
  });
  assert.equal(same.days.length, 3);
  for (const day of same.days) {
    assert.equal(day.goal, 100);
    assert.ok(day.windows.length >= 1, day.label);
    assert.match(day.goalChip, /Goal \$100/);
  }
  const dates = same.dates;
  const custom = planWeek({
    now,
    days: 3,
    start: "tomorrow",
    hoursMode: "custom",
    unit: "goal",
    sameGoal: 100,
    dayGoals: { [dates[0]]: 80, [dates[1]]: 0, [dates[2]]: 120 },
    ctx,
    shifts: [],
    options: { mode: "swap", scooterId: "gt06" },
  });
  assert.equal(custom.days[1].off, true);
  assert.equal(custom.days[0].goal, 80);
  assert.equal(custom.days[2].goal, 120);
});

test("the $ toggle is on the Now card and Week Plan sheet", () => {
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  assert.match(app, /dash-unit/);
  assert.match(app, /recommendGoal/);
  assert.match(app, /data-unit="goal"/);
  assert.match(app, /week-unit/);
  assert.match(sw, /js\/goal-plan\.js/);
});
