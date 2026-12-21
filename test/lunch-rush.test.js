import assert from "node:assert/strict";
import test from "node:test";
import { academic } from "../js/academic.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { payFromScore } from "../js/earn.js";
import { buildSlots, planFromSlots } from "../js/recommend.js";
import { hourKey, zonedParts, zonedTimeToUtc } from "../js/time.js";
import { dayBounds, planWeek } from "../js/week-plan.js";

function at(y, m, d, h, mi = 0) {
  return zonedTimeToUtc(y, m, d, h, mi);
}

const clear = {
  tempF: 42, pop: 5, precipIn: 0, snowIn: 0, windMph: 8, gustMph: 12,
  rain: false, snow: false, ice: false, text: "Clear",
};

function ctxAt(now) {
  const weatherHours = {};
  for (let i = -2; i < 24 * 8; i++) {
    weatherHours[hourKey(new Date(now.getTime() + i * 3600000))] = { ...clear };
  }
  return {
    now, academic, events: [], games: [], holidays: [], headlines: [], closures: [],
    alerts: [], aqi: 30, learning: EMPTY_LEARNING, weatherLive: true, weatherHours,
  };
}

function hourOf(iso) {
  return zonedParts(new Date(iso)).hour + zonedParts(new Date(iso)).minute / 60;
}

test("future-day NAVEE recharge catches lunch instead of charging across it", () => {
  const now = at(2026, 12, 21, 8, 15);
  const ctx = ctxAt(now);
  const bounds = dayBounds(now, "2026-12-22", undefined, "17:00");
  const slots = buildSlots(bounds.start, bounds.end, { ...ctx, now });
  const plan = planFromSlots(slots, 3.5, null, null, {
    mode: "recharge", scooterId: "navee", outUntil: "17:00", today: false,
  });
  const legs = plan.stretches || [];
  assert.equal(legs.length, 2, plan.summary || plan.cap);
  const leg1Start = hourOf(legs[0].start);
  const leg2Start = hourOf(legs[1].start);
  const leg2End = hourOf(legs[1].end);
  assert.ok(leg1Start <= 8.1, `leg 1 started at ${leg1Start}`);
  assert.ok(leg2Start < 13.1, `leg 2 started at ${leg2Start}, recharge covered lunch`);
  assert.ok(leg2End <= 15.3, `leg 2 ended at ${leg2End}`);
  assert.ok(leg2Start <= 13 && leg2End >= 14.5, `leg 2 ${leg2Start}-${leg2End} missed lunch`);
});

test("post-recharge leg 2 starts in the stronger 1-2 PM hour instead of waiting for 3 PM", () => {
  const now = at(2026, 12, 21, 8, 15);
  const ctx = ctxAt(now);
  const bounds = dayBounds(now, "2026-12-22", undefined, "17:00");
  const slots = buildSlots(bounds.start, bounds.end, { ...ctx, now });
  const plan = planFromSlots(slots, 3.5, null, null, {
    mode: "recharge", scooterId: "navee", outUntil: "17:00",
  });
  const leg2 = plan.stretches?.[1];
  assert.ok(leg2, plan.summary);
  assert.ok(hourOf(leg2.start) < 15, `leg 2 waited until ${leg2.start}`);
  assert.ok((leg2.score || 0) > 20, `leg 2 score ${leg2.score}`);
});

test("weekly goal prefers higher-scoring lunch shifts over flat slow hours", () => {
  assert.ok(payFromScore(32).perHour > payFromScore(15).perHour + 1);
  const now = at(2026, 12, 21, 8, 15);
  const week = planWeek({
    now, days: 2, start: "tomorrow", hoursMode: "weekly", weeklyGoal: 70, maxHours: "",
    ctx: ctxAt(now), shifts: [],
    options: { mode: "recharge", scooterId: "navee", outUntil: "17:00" },
  });
  const worked = week.days.filter((day) => !day.off && (day.windows || []).length);
  assert.ok(worked.length >= 1, week.summary);
  for (const day of worked) {
    const coversLunch = (day.windows || []).some((win) => hourOf(win.start) < 13.5 && hourOf(win.end) > 11.5);
    assert.ok(coversLunch, `${day.date} ${day.when} missed lunch`);
    assert.ok((day.score || 0) >= 24, `${day.date} score ${day.score}`);
    assert.ok(day.hours <= 3.1, `${day.date} padded to ${day.hours} hr`);
  }
});
