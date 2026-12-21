import assert from "node:assert/strict";
import test from "node:test";
import { academic } from "../js/academic.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { recommendDash } from "../js/recommend.js";
import { recommendGoal } from "../js/goal-plan.js";
import { recommendOrders } from "../js/order-plan.js";
import { hourKey, zonedTimeToUtc } from "../js/time.js";
import { planWeek } from "../js/week-plan.js";

function at(y, m, d, h, mi = 0) {
  return zonedTimeToUtc(y, m, d, h, mi);
}

function gustyMonday(now) {
  const weatherHours = {};
  for (let i = -2; i < 48; i++) {
    const t = new Date(now.getTime() + i * 3600000);
    const key = hourKey(t);
    const hour = Number(key.slice(11, 13));
    const day = key.slice(0, 10);
    const poor = day === "2026-12-21" && (hour === 9 || hour === 14);
    weatherHours[key] = {
      tempF: 46,
      pop: 0,
      precipIn: 0,
      snowIn: 0,
      windMph: 12,
      gustMph: poor ? 48 : 18,
      rain: false,
      snow: false,
      ice: false,
      text: "Clear",
    };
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
    weatherLive: true,
    weatherHours,
  };
}

const recharge = { mode: "recharge", scooterId: "gt06", outUntil: "17:00", batteryPct: 100, phonePct: 100, breakPhoneMin: 45 };

test("Mon Dec 21 GT06 recharge does not drop below the 4 hr plan when asked for 5 hr", () => {
  const now = at(2026, 12, 20, 22, 21);
  const ctx = gustyMonday(now);
  const four = planWeek({
    now, days: 1, start: "tomorrow", hoursMode: "custom", dayHours: { "2026-12-21": 4 },
    ctx, shifts: [], options: recharge,
  }).days[0];
  const five = planWeek({
    now, days: 1, start: "tomorrow", hoursMode: "custom", dayHours: { "2026-12-21": 5 },
    ctx, shifts: [], options: recharge,
  }).days[0];
  assert.ok(four.hours >= 3.9, `4 hr plan only ${four.hours}`);
  assert.equal(four.split, true, four.lines?.join(" | "));
  assert.ok(five.hours + 1e-6 >= four.hours, `5 hr ask planned ${five.hours}, 4 hr ask planned ${four.hours}`);
  assert.ok(five.hours >= 3.9, `5 hr ask fell back to ${five.hours}`);
  assert.equal(five.split, true, five.lines?.join(" | "));
  if (five.hours < 4.9) assert.match(`${five.cap || ""} ${(five.skipNotes || []).join(" ")}`, /5 PM|best fit|Recharge|Battery|extreme wind|normally \d+/i);
});

test("Dash Recommender recharge hours stay monotonic from 4 to 5", () => {
  const now = at(2026, 12, 21, 8, 0);
  const ctx = gustyMonday(now);
  const four = recommendDash({ now, hours: 4, ctx, shifts: [], options: recharge });
  const five = recommendDash({ now, hours: 5, ctx, shifts: [], options: recharge });
  assert.equal(four.ok, true, four.error);
  assert.equal(five.ok, true, five.error);
  assert.ok(five.plannedHours + 1e-6 >= four.plannedHours, `${five.plannedHours} < ${four.plannedHours}`);
  assert.ok(five.plannedHours >= 3.9, `dash 5 hr fell back to ${five.plannedHours}`);
});

test("swap, dollar, and orders plans do not shrink when the ask goes up", () => {
  const now = at(2026, 12, 21, 8, 0);
  const ctx = gustyMonday(now);
  const swap = { mode: "swap", scooterId: "gt06", spareScooterId: "navee", outUntil: "17:00", batteryPct: 100, spareBatteryPct: 100, phonePct: 100 };
  const swap4 = recommendDash({ now, hours: 4, ctx, shifts: [], options: swap });
  const swap5 = recommendDash({ now, hours: 5, ctx, shifts: [], options: swap });
  assert.ok(swap5.plannedHours + 1e-6 >= swap4.plannedHours, `swap ${swap5.plannedHours} < ${swap4.plannedHours}`);

  const goal80 = recommendGoal({ now, goal: 80, ctx, shifts: [], options: { ...recharge }, today: true });
  const goal120 = recommendGoal({ now, goal: 120, ctx, shifts: [], options: { ...recharge }, today: true });
  assert.equal(goal80.ok, true, goal80.error);
  assert.equal(goal120.ok, true, goal120.error);
  assert.ok(goal120.plannedHours + 1e-6 >= goal80.plannedHours, `goal hours ${goal120.plannedHours} < ${goal80.plannedHours}`);

  const ord8 = recommendOrders({ now, orders: 8, ctx, options: { ...recharge }, today: true });
  const ord14 = recommendOrders({ now, orders: 14, ctx, options: { ...recharge }, today: true });
  assert.equal(ord8.ok, true, ord8.error);
  assert.equal(ord14.ok, true, ord14.error);
  assert.ok(ord14.plannedHours + 1e-6 >= ord8.plannedHours, `orders hours ${ord14.plannedHours} < ${ord8.plannedHours}`);
});
