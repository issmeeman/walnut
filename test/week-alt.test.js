import assert from "node:assert/strict";
import test from "node:test";
import { academic } from "../js/academic.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { endOfDashDay, OUT_UNTIL_CHOICES, recommendDash } from "../js/recommend.js";
import { hourKey, zonedParts, zonedTimeToUtc } from "../js/time.js";
import { applyWeekChoice, planWeek, weekPlanIcs } from "../js/week-plan.js";

function at(y, m, d, h, mi = 0) {
  return zonedTimeToUtc(y, m, d, h, mi);
}

function ctxAt(now) {
  const weatherHours = {};
  for (let i = -2; i < 48; i++) {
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

function span(day) {
  const windows = day.windows || [];
  return {
    start: Date.parse(windows[0].start),
    end: Date.parse(windows[windows.length - 1].end),
  };
}

test("Out until includes 4 PM through 3 AM and a 7 PM cutoff is respected", () => {
  assert.deepEqual(OUT_UNTIL_CHOICES.map((row) => row.label), [
    "4 PM", "5 PM", "6 PM", "7 PM", "8 PM", "9 PM", "10 PM", "11 PM", "Midnight", "1 AM", "2 AM", "3 AM",
  ]);
  const evening = at(2026, 12, 21, 16, 0);
  const seven = endOfDashDay(evening, undefined, "19:00");
  assert.equal(zonedParts(seven).hour, 19);
  const plan = recommendDash({
    now: evening, hours: 2, ctx: ctxAt(evening), shifts: [],
    options: { mode: "one", scooterId: "gt06", outUntil: "19:00" },
  });
  assert.equal(plan.ok, true, plan.error);
  if (plan.stretches?.[0]) assert.ok(Date.parse(plan.stretches[plan.stretches.length - 1].end) <= seven.getTime() + 1000);
  const week = planWeek({
    now: at(2026, 12, 20, 12, 0), days: 1, start: "tomorrow", hoursMode: "same", sameHours: 2,
    ctx: ctxAt(at(2026, 12, 20, 12, 0)), shifts: [],
    options: { mode: "one", scooterId: "navee", outUntil: "19:00" },
  });
  assert.ok(Date.parse(week.days[0].windows[0].end) <= at(2026, 12, 21, 19, 0).getTime() + 1000);
});

test("Other hours cycles distinct non-overlapping windows and wraps to Best", () => {
  const now = at(2026, 12, 20, 12, 0);
  const week = planWeek({
    now, days: 1, start: "tomorrow", hoursMode: "same", sameHours: 2,
    ctx: ctxAt(now), shifts: [],
    options: { mode: "one", scooterId: "navee", outUntil: "23:59" },
  });
  const day = week.days[0];
  assert.ok(day.choices.length >= 2, `choices ${day.choices.length}`);
  const best = span(day);
  const alt = applyWeekChoice(day, 1);
  const next = span(alt);
  assert.equal(alt.pick, 1);
  assert.ok(next.end <= best.start || next.start >= best.end, `${alt.when} overlaps ${day.when}`);
  assert.ok(Math.abs(next.start - best.start) >= 45 * 60000, "alternate slid by less than 45 minutes");
  let cur = day;
  for (let i = 0; i < day.choices.length; i++) cur = applyWeekChoice(cur, cur.pick + 1);
  assert.equal(cur.pick, 0);
  assert.equal(cur.when, day.when);
});

test("rebuilding the week plan resets alternate picks, and calendar export uses the selected window", () => {
  const now = at(2026, 12, 20, 12, 0);
  const args = {
    now, days: 1, start: "tomorrow", hoursMode: "same", unit: "goal", sameGoal: 40,
    ctx: ctxAt(now), shifts: [],
    options: { mode: "swap", scooterId: "navee", spareScooterId: "gt06", outUntil: "21:00" },
  };
  const week = planWeek(args);
  const day = week.days[0];
  assert.equal(day.pick, 0);
  const chosen = day.choices.length > 1 ? applyWeekChoice(day, 1) : day;
  const ics = weekPlanIcs({ days: [chosen] });
  assert.match(ics, /BEGIN:VCALENDAR/);
  const stamp = new Date(chosen.windows[0].start).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  assert.match(ics, new RegExp(stamp));
  if (day.choices.length > 1) {
    const bestStamp = new Date(day.windows[0].start).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    assert.doesNotMatch(ics, new RegExp(`DTSTART:${bestStamp}`));
  }
  const rebuilt = planWeek(args);
  assert.equal(rebuilt.days[0].pick, 0);
  assert.equal(rebuilt.days[0].when, day.when);
});
