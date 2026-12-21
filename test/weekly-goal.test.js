import assert from "node:assert/strict";
import test from "node:test";
import { academic } from "../js/academic.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { hourKey, zonedTimeToUtc } from "../js/time.js";
import {
  applyWeekChoice,
  normalizeWeekPlan,
  parseMaxHours,
  parseWeeklyGoal,
  planWeek,
  rebalanceWeeklyGoal,
  refreshWeekTotals,
  weekPlanIcs,
} from "../js/week-plan.js";

function at(y, m, d, h, mi = 0) {
  return zonedTimeToUtc(y, m, d, h, mi);
}

const clear = {
  tempF: 58, pop: 0, precipIn: 0, snowIn: 0, windMph: 6, gustMph: 8,
  rain: false, snow: false, ice: false, text: "Clear",
};

function ctxAt(now, paint) {
  const weatherHours = {};
  for (let i = -2; i < 24 * 8; i++) {
    const date = new Date(now.getTime() + i * 3600000);
    weatherHours[hourKey(date)] = paint ? paint(date, { ...clear }) : { ...clear };
  }
  return {
    now, academic, events: [], games: [], holidays: [], headlines: [], closures: [],
    alerts: [], aqi: 30, learning: EMPTY_LEARNING, weatherLive: true, weatherHours,
  };
}

function weekly(args) {
  return planWeek({
    hoursMode: "weekly",
    unit: "hrs",
    shifts: [],
    options: { mode: "one", scooterId: "gt06", outUntil: "23:59" },
    ...args,
  });
}

function worked(week) {
  return (week.days || []).filter((day) => !day.off && (day.windows || []).length);
}

test("weekly goal defaults and blank max hours stay optional", () => {
  const prefs = normalizeWeekPlan({});
  assert.equal(prefs.weeklyGoal, 300);
  assert.equal(prefs.maxHours, "");
  assert.equal(parseWeeklyGoal("300").dollars, 300);
  assert.equal(parseMaxHours("").hours, null);
  assert.equal(parseMaxHours("15").hours, 15);
});

test("weekly goal uses the fewest high-paying hours and leaves slower days off", () => {
  const now = at(2026, 12, 20, 12, 0);
  const week = weekly({
    now, days: 5, start: "tomorrow", weeklyGoal: 80, maxHours: "",
    ctx: ctxAt(now),
  });
  assert.equal(week.ok, true, week.error);
  const days = worked(week);
  assert.ok(days.length >= 1, week.summary);
  assert.ok(days.length < 5, `scheduled every day: ${week.days.map((day) => `${day.date}:${day.off ? "off" : day.hours}`).join(", ")}`);
  assert.ok(week.days.some((day) => day.off && day.when === "Day off"));
  const mid = (week.payLow + week.payHigh) / 2;
  assert.ok(mid + 1e-6 >= 80, `mid ${mid} short of 80: ${week.summary}`);
  for (const day of days) {
    assert.ok(day.hours >= 1 - 1e-6, `${day.date} scheduled ${day.hours} hr`);
    for (const win of day.windows) assert.ok(win.hours >= 1 - 1e-6, `${day.date} leg ${win.hours}`);
  }
  const again = weekly({
    now, days: 5, start: "tomorrow", weeklyGoal: 80, maxHours: "",
    ctx: ctxAt(now),
  });
  assert.equal(again.totalHours, week.totalHours);
  const bigger = weekly({
    now, days: 5, start: "tomorrow", weeklyGoal: 160, maxHours: "",
    ctx: ctxAt(now),
  });
  assert.ok(bigger.totalHours + 1e-6 >= week.totalHours, `higher goal used ${bigger.totalHours} hr vs ${week.totalHours}`);
});

test("max hours caps the week and reports an honest shortfall", () => {
  const now = at(2026, 12, 20, 12, 0);
  const week = weekly({
    now, days: 5, start: "tomorrow", weeklyGoal: 500, maxHours: 4,
    ctx: ctxAt(now),
  });
  assert.equal(week.ok, true, week.error);
  assert.ok(week.totalHours <= 4 + 1e-6, `planned ${week.totalHours}`);
  assert.ok(week.totalHours >= 1, week.summary);
  assert.match(week.summary, /Max 4 hr reached/);
  assert.match(week.summary, /short of \$500 goal/);
  assert.match(week.summary, /~\$\d+–\$\d+/);
});

test("weekly goal skips Christmas Day and keeps early-close days inside the holiday window", () => {
  const now = at(2026, 12, 21, 9, 0);
  const week = weekly({
    now, days: 7, start: "today", weeklyGoal: 120, maxHours: "",
    ctx: ctxAt(now),
    options: { mode: "recharge", scooterId: "gt06", outUntil: "23:59" },
  });
  const xmas = week.days.find((day) => day.date === "2026-12-25");
  assert.equal(xmas.off, true);
  assert.equal(xmas.holiday, true);
  assert.match(xmas.when, /Christmas Day/);
  const eve = week.days.find((day) => day.date === "2026-12-24");
  if (eve && !eve.off) {
    for (const win of eve.windows) {
      assert.ok(Date.parse(win.end) <= at(2026, 12, 24, 19, 0).getTime() + 1000, win.end);
    }
  }
});

test("Other hours updates the weekly totals, and calendar export skips days off", () => {
  const now = at(2026, 12, 20, 12, 0);
  const week = weekly({
    now, days: 4, start: "tomorrow", weeklyGoal: 90, maxHours: "",
    ctx: ctxAt(now),
  });
  const day = worked(week).find((row) => (row.choices || []).length > 1) || worked(week)[0];
  assert.ok(day, week.summary);
  const before = week.summary;
  const chosen = (day.choices || []).length > 1 ? applyWeekChoice(day, 1) : day;
  const updated = refreshWeekTotals({
    ...week,
    days: week.days.map((row) => (row.date === day.date ? chosen : row)),
  });
  const low = updated.days.filter((row) => !row.off && row.pay).reduce((sum, row) => sum + row.pay.low, 0);
  const high = updated.days.filter((row) => !row.off && row.pay).reduce((sum, row) => sum + row.pay.high, 0);
  assert.equal(updated.payLow, Math.round(low));
  assert.equal(updated.payHigh, Math.round(high));
  assert.match(updated.summary, /\$\d+–\$\d+/);
  if ((day.choices || []).length > 1) {
    assert.notEqual(chosen.when, day.when);
    assert.ok(updated.summary !== before || updated.payLow !== week.payLow || updated.payHigh !== week.payHigh || chosen.payLabel !== day.payLabel);
  }
  const ics = weekPlanIcs(updated);
  for (const row of updated.days) {
    if (row.off || !(row.windows || []).length) {
      assert.doesNotMatch(ics, new RegExp(`SUMMARY:Walnut dash · ${row.label}`));
    }
  }
  const stamp = new Date(chosen.windows[0].start).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  assert.match(ics, new RegExp(`DTSTART:${stamp}`));
});

test("Skip day rebalances onto a day off, and Restore puts the week back", () => {
  const now = at(2026, 12, 20, 12, 0);
  const week = weekly({
    now, days: 4, start: "tomorrow", weeklyGoal: 90, maxHours: "",
    ctx: ctxAt(now),
  });
  const scheduled = worked(week);
  const off = week.days.find((day) => day.off && !day.holiday);
  assert.ok(scheduled.length >= 1 && off, week.days.map((day) => `${day.date}:${day.off ? day.when : day.hours}`).join(", "));
  const skippedDate = scheduled[0].date;
  const skipped = rebalanceWeeklyGoal(week, { skipped: [skippedDate], locks: {} });
  const skippedRow = skipped.days.find((day) => day.date === skippedDate);
  assert.equal(skippedRow.skipped, true);
  assert.equal(skippedRow.when, "Skipped");
  assert.equal((skippedRow.windows || []).length, 0);
  const pulled = skipped.days.find((day) => day.date === off.date);
  assert.equal(pulled.off, false, `expected ${off.date} to come back on: ${skipped.days.map((day) => `${day.date}:${day.skipped ? "skipped" : day.off ? "off" : day.hours}`).join(", ")}`);
  const mid = (skipped.payLow + skipped.payHigh) / 2;
  assert.ok(mid + 1e-6 >= 90, skipped.summary);
  const ics = weekPlanIcs(skipped);
  assert.doesNotMatch(ics, new RegExp(`SUMMARY:Walnut dash · ${skippedRow.label}`));
  const restored = rebalanceWeeklyGoal(skipped, { skipped: [], locks: {} });
  assert.equal(restored.days.find((day) => day.date === skippedDate).skipped, undefined);
  assert.ok(worked(restored).some((day) => day.date === skippedDate));
  assert.ok((restored.payLow + restored.payHigh) / 2 + 1e-6 >= 90, restored.summary);
});

test("Other hours locks that window and rebalances the other days within max hours", () => {
  const now = at(2026, 12, 20, 12, 0);
  const week = weekly({
    now, days: 4, start: "tomorrow", weeklyGoal: 120, maxHours: 6,
    ctx: ctxAt(now),
  });
  assert.ok(week.totalHours <= 6 + 1e-6, week.summary);
  const day = worked(week).find((row) => (row.choices || []).length > 1);
  assert.ok(day, week.days.map((row) => `${row.date}:${row.choices?.length || 0}`).join(", "));
  const chosen = applyWeekChoice(day, 1);
  assert.notEqual(chosen.when, day.when);
  const next = rebalanceWeeklyGoal(week, { skipped: [], locks: { [day.date]: chosen } });
  const locked = next.days.find((row) => row.date === day.date);
  assert.equal(locked.when, chosen.when);
  assert.equal(locked.locked, true);
  assert.ok(next.totalHours <= 6 + 1e-6, `rebalanced to ${next.totalHours} hr: ${next.summary}`);
  if (week.reached) assert.equal(next.reached, true, next.summary);
  const ics = weekPlanIcs(next);
  const stamp = new Date(chosen.windows[0].start).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  assert.match(ics, new RegExp(`DTSTART:${stamp}`));
});

test("a rain-blocked day stays unscheduled while a clear day can carry the weekly goal", () => {
  const now = at(2026, 12, 20, 12, 0);
  const week = weekly({
    now, days: 2, start: "tomorrow", weeklyGoal: 40, maxHours: "",
    ctx: ctxAt(now, (date, wx) => {
      const key = hourKey(date);
      if (key.startsWith("2026-12-21")) return { ...wx, rain: true, precipIn: 0.3, pop: 90, text: "Heavy Rain" };
      return wx;
    }),
  });
  const rainy = week.days.find((day) => day.date === "2026-12-21");
  assert.ok(rainy.off || !(rainy.windows || []).length, rainy.when);
  assert.ok(worked(week).every((day) => day.date !== "2026-12-21"));
});
