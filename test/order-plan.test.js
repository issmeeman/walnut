import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { academic } from "../js/academic.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { DELIVERY_FALLBACK, currentDeliveryStats, payForOrders } from "../js/delivery.js";
import { parseOrderGoal, recommendOrders } from "../js/order-plan.js";
import { recommendGoal } from "../js/goal-plan.js";
import { planWeek } from "../js/week-plan.js";
import { hourKey, zonedTimeToUtc } from "../js/time.js";

function at(y, m, d, h, mi = 0) {
  return zonedTimeToUtc(y, m, d, h, mi);
}

function ctxAt(now, tempF = 58) {
  const weatherHours = {};
  for (let i = -2; i < 40; i++) {
    weatherHours[hourKey(new Date(now.getTime() + i * 3600000))] = {
      tempF, pop: 0, precipIn: 0, snowIn: 0, windMph: 6, gustMph: 8,
      rain: false, snow: false, ice: false, text: "Clear",
    };
  }
  return {
    now, academic, events: [], games: [], holidays: [], headlines: [], closures: [],
    alerts: [], aqi: 30, learning: EMPTY_LEARNING, shiftsN: 0, weatherLive: true,
    usualRangeMi: 20, weatherHours,
  };
}

test("delivery stats fall back to the 106-dash per-delivery distribution", () => {
  assert.deepEqual(DELIVERY_FALLBACK, { avgPay: 9.92, lowPay: 8.21, highPay: 12.6, deliveries: 594, dashes: 106 });
  const stats = currentDeliveryStats();
  assert.equal(stats.deliveries, 610);
  assert.equal(stats.dashes, 112);
  assert.ok(Math.abs(stats.avgPay - 10.01) < 0.02);
  const ten = payForOrders(10, DELIVERY_FALLBACK);
  assert.equal(ten.low, 82);
  assert.equal(ten.high, 126);
  assert.equal(parseOrderGoal("10").orders, 10);
});

test("orders mode plans 1 trip, swap, and recharge within phone and battery limits", () => {
  const now = at(2026, 12, 18, 16, 0);
  const one = recommendOrders({
    now, orders: 8, ctx: ctxAt(now), today: true,
    options: { mode: "one", scooterId: "navee", batteryPct: 100, phonePct: 100 },
  });
  assert.equal(one.ok, true, one.error);
  assert.ok(one.plannedOrders <= 11, `1 trip orders ${one.plannedOrders}`);
  assert.ok(one.plannedHours <= 3.55, `hours ${one.plannedHours}`);
  assert.match(one.goalChip, /Goal 8 orders/);

  const swap = recommendOrders({
    now, orders: 15, ctx: ctxAt(now), today: true,
    options: { mode: "swap", scooterId: "navee", spareScooterId: "gt06", batteryPct: 100, spareBatteryPct: 100, phonePct: 100, breakPhoneMin: 45 },
  });
  assert.equal(swap.ok, true, swap.error);
  if (swap.reached) {
    assert.equal(swap.split, true, swap.summary);
    assert.ok(swap.stretches[0].scooterShort);
    assert.ok(swap.stretches[1].scooterShort);
  }

  const recharge = recommendOrders({
    now, orders: 14, ctx: ctxAt(now), today: true,
    options: { mode: "recharge", scooterId: "gt06", batteryPct: 100, phonePct: 100, breakPhoneMin: 45 },
  });
  assert.equal(recharge.ok, true, recharge.error);
  assert.ok(recharge.plannedOrders > 0);
});

test("cold weather and Out until cap an orders trip", () => {
  const now = at(2026, 12, 18, 16, 0);
  const mild = recommendOrders({
    now, orders: 12, ctx: ctxAt(now, 62), today: true,
    options: { mode: "one", scooterId: "v40", batteryPct: 100, phonePct: 100 },
  });
  const cold = recommendOrders({
    now, orders: 12, ctx: ctxAt(now, 28), today: true,
    options: { mode: "one", scooterId: "v40", batteryPct: 100, phonePct: 100 },
  });
  assert.equal(mild.ok, true, mild.error);
  assert.equal(cold.ok, true, cold.error);
  assert.ok(cold.plannedOrders <= mild.plannedOrders + 0.2, `cold ${cold.plannedOrders} mild ${mild.plannedOrders}`);
  assert.equal(cold.reached, false);
  assert.match(cold.cap, /Max ~/);

  const cutoff = recommendOrders({
    now: at(2026, 12, 18, 19, 0), orders: 10, ctx: ctxAt(at(2026, 12, 18, 19, 0)), today: true,
    options: { mode: "swap", scooterId: "gt06", spareScooterId: "navee", outUntil: "21:00", batteryPct: 100, spareBatteryPct: 100, phonePct: 100 },
  });
  assert.equal(cutoff.ok, true, cutoff.error);
  const end = Date.parse(cutoff.stretches[cutoff.stretches.length - 1].end);
  assert.ok(end <= at(2026, 12, 18, 21, 0).getTime() + 1000, cutoff.stretches.at(-1).end);
});

test("week plan orders mode works for same and custom days", () => {
  const now = at(2026, 12, 20, 12, 0);
  const same = planWeek({
    now, days: 2, start: "tomorrow", hoursMode: "same", unit: "orders", sameOrders: 10,
    ctx: ctxAt(now), shifts: [],
    options: { mode: "swap", scooterId: "navee", spareScooterId: "gt06", outUntil: "23:59" },
  });
  assert.equal(same.days.length, 2);
  assert.match(same.days[0].goalChip, /Goal 10 orders/);
  assert.ok(same.days[0].lines.length >= 1);
  assert.match(same.days[0].lines.join(" "), /NAVEE|GT06/);
  const dates = same.dates;
  const custom = planWeek({
    now, days: 2, start: "tomorrow", hoursMode: "custom", unit: "orders", sameOrders: 10,
    dayOrders: { [dates[0]]: 8, [dates[1]]: 0 },
    ctx: ctxAt(now), shifts: [],
    options: { mode: "one", scooterId: "gt06" },
  });
  assert.equal(custom.days[1].off, true);
  assert.match(custom.days[0].goalChip, /Goal 8 orders/);
});

test("shortfall notes are day-aware and do not repeat the dollar range", () => {
  const future = recommendGoal({
    now: at(2026, 12, 20, 12, 0),
    goal: 180,
    ctx: ctxAt(at(2026, 12, 20, 12, 0)),
    shifts: [],
    options: { mode: "swap", scooterId: "gt06", outUntil: "21:00" },
    start: at(2026, 12, 23, 18, 30),
    end: at(2026, 12, 23, 21, 0),
    today: false,
  });
  assert.equal(future.ok, true, future.error);
  if (!future.reached) {
    assert.match(`${future.summary} ${future.cap}`, /Best that day|Not enough hours left before 9 PM|Switch to 2nd scooter/);
    assert.doesNotMatch(`${future.summary} ${future.cap}`, /Best tonight|11:59/);
    assert.doesNotMatch(future.cap || "", /\$\d+–\$\d+/);
  }
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /data-unit="orders"/);
  assert.match(app, /recommendOrders/);
});
