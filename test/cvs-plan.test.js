import assert from "node:assert/strict";
import test from "node:test";
import { academic } from "../js/academic.js";
import { cvsOverlapSample } from "../js/cvs.js";
import { recommendGoal } from "../js/goal-plan.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { buildSlots, recommendDash, scorePlanSlot } from "../js/recommend.js";
import { hourKey, zonedParts, zonedTimeToUtc } from "../js/time.js";

const clear = {
  tempF: 58, pop: 0, precipIn: 0, snowIn: 0, windMph: 6, gustMph: 8,
  rain: false, snow: false, ice: false, text: "Clear",
};

function at(y, m, d, h, mi = 0) {
  return zonedTimeToUtc(y, m, d, h, mi);
}

function ctxAt(now) {
  const weatherHours = {};
  for (let i = -2; i < 24 * 3; i++) {
    weatherHours[hourKey(new Date(now.getTime() + i * 3600000))] = { ...clear };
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
    cvsLogs: [],
  };
}

function dashAt(now) {
  return recommendDash({
    now,
    hours: 4,
    ctx: ctxAt(now),
    shifts: [],
    options: { mode: "recharge", scooterId: "gt06", batteryPct: 100, phonePct: 100, breakPhoneMin: 45, outUntil: "17:00" },
  });
}

function coversCvs(plan) {
  const leg = plan.stretches?.[0];
  if (!leg) return false;
  const start = Date.parse(leg.start);
  const end = Date.parse(leg.end);
  const windowStart = at(2026, 12, 23, 9, 0).getTime();
  const windowEnd = at(2026, 12, 23, 9, 50).getTime();
  const startedInTime = start <= windowStart + 60_000 || (start >= windowStart && start < windowEnd);
  return startedInTime && end > windowStart && start < windowEnd;
}

test("a slot that starts before 9:00 still samples the CVS overlap", () => {
  const sample = cvsOverlapSample(at(2026, 12, 23, 8, 52), at(2026, 12, 23, 9, 52));
  assert.equal(sample.getTime(), at(2026, 12, 23, 9, 0).getTime());
  assert.equal(cvsOverlapSample(at(2026, 12, 23, 9, 52), at(2026, 12, 23, 10, 52)), null);
  assert.equal(cvsOverlapSample(at(2026, 12, 23, 8, 0), at(2026, 12, 23, 9, 0)), null);
  const scored = scorePlanSlot(at(2026, 12, 23, 8, 52), at(2026, 12, 23, 9, 52), ctxAt(at(2026, 12, 23, 8, 52)));
  assert.ok(scored.components.cvs >= 24, `cvs ${scored.components.cvs}`);
  assert.ok(scored.score >= 35, `score ${scored.score}`);
});

test("opening just before 9:00 starts the dash in time for CVS", () => {
  for (const minute of [30, 45, 52, 55, 59]) {
    const now = at(2026, 12, 23, 8, minute);
    const plan = dashAt(now);
    assert.equal(plan.ok, true, `${minute}: ${plan.error}`);
    const leg = plan.stretches[0];
    const start = zonedParts(new Date(leg.start));
    assert.ok(coversCvs(plan), `8:${minute} leg ${leg.start}–${leg.end}`);
    assert.ok(start.hour < 9 || (start.hour === 9 && start.minute === 0), `8:${minute} started ${start.hour}:${start.minute}`);
    assert.ok(Date.parse(leg.start) <= now.getTime() + 60_000 || start.hour === 9, `8:${minute} delayed to ${leg.start}`);
    const first = buildSlots(now, at(2026, 12, 23, 17, 0), ctxAt(now))[0];
    assert.ok(first.score >= 35, `8:${minute} first slot ${first.score}`);
  }
});

test("8:52 AM Wednesday recharge plan catches 9:00–9:50 instead of 9:52", () => {
  const now = at(2026, 12, 23, 8, 52);
  const plan = dashAt(now);
  assert.equal(plan.ok, true, plan.error);
  const leg = plan.stretches[0];
  const start = zonedParts(new Date(leg.start));
  assert.equal(start.hour, 8);
  assert.equal(start.minute, 52);
  assert.ok(coversCvs(plan), `${leg.start}–${leg.end}`);
  assert.ok(leg.score >= 35, `leg score ${leg.score}`);
  const later = buildSlots(now, at(2026, 12, 23, 17, 0), ctxAt(now))[1];
  assert.equal(zonedParts(later.start).minute, 52);
  assert.ok(later.score < 35, `9:52 slot ${later.score}`);
});

test("9:05 still catches the rest of the CVS window, and 9:52 does not invent it", () => {
  const during = dashAt(at(2026, 12, 23, 9, 5));
  assert.equal(during.ok, true, during.error);
  assert.ok(coversCvs(during), during.stretches[0]?.start);
  assert.ok(Date.parse(during.stretches[0].start) <= at(2026, 12, 23, 9, 5).getTime() + 60_000);

  const after = dashAt(at(2026, 12, 23, 9, 52));
  assert.equal(after.ok, true, after.error);
  const afterStart = zonedParts(new Date(after.stretches[0].start));
  assert.ok(afterStart.hour > 9 || afterStart.minute >= 52, after.stretches[0].start);
  assert.equal(coversCvs(after), false);
  const slot = buildSlots(at(2026, 12, 23, 9, 52), at(2026, 12, 23, 17, 0), ctxAt(at(2026, 12, 23, 9, 52)))[0];
  assert.ok(slot.score < 35, `9:52 slot ${slot.score}`);
});

test("the $ planner at 8:52 also starts in time for the CVS window", () => {
  const now = at(2026, 12, 23, 8, 52);
  const plan = recommendGoal({
    now,
    goal: 80,
    ctx: ctxAt(now),
    shifts: [],
    options: { mode: "recharge", scooterId: "gt06", batteryPct: 100, phonePct: 100, breakPhoneMin: 45, outUntil: "17:00" },
  });
  assert.equal(plan.ok, true, plan.error);
  assert.ok(coversCvs(plan), plan.stretches?.[0] ? `${plan.stretches[0].start}–${plan.stretches[0].end}` : plan.summary);
});
