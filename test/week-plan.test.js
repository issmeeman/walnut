import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { academic } from "../js/academic.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { PHONE_DASH_HOURS } from "../js/recommend.js";
import { hourKey, zonedTimeToUtc } from "../js/time.js";
import {
  LOOSE_NOTE,
  dayBounds,
  forecastLooseness,
  hoursForDate,
  normalizeWeekPlan,
  parseWeekHours,
  planDayHours,
  planWeek,
  scheduledDates,
} from "../js/week-plan.js";
import { milesPaceFromShifts } from "../js/recommend.js";

const clear = {
  tempF: 58, pop: 0, precipIn: 0, snowIn: 0, windMph: 6, gustMph: 8,
  rain: false, snow: false, ice: false, text: "Clear",
};

function ctxAt(now, wx = clear) {
  const weatherHours = {};
  for (let i = -2; i < 24 * 8; i++) {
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

function daySlots(iso, scoreOf) {
  const [y, m, d] = iso.split("-").map(Number);
  const slots = [];
  for (let hour = 6; hour < 24; hour++) {
    const start = zonedTimeToUtc(y, m, d, hour, 0);
    const endHour = hour === 23 ? 23 : hour + 1;
    const endMin = hour === 23 ? 59 : 0;
    const end = zonedTimeToUtc(y, m, d, endHour, endMin);
    const hours = (end.getTime() - start.getTime()) / 3600000;
    const score = typeof scoreOf === "function" ? scoreOf(hour) : scoreOf;
    slots.push(slot(start, hours, score));
  }
  return slots;
}

test("same-each-day builds 1 to 7 scored days from the live model", () => {
  const now = at(2026, 12, 20, 10, 0);
  const ctx = ctxAt(now);
  for (const days of [1, 3, 5, 7]) {
    const plan = planWeek({
      now,
      days,
      start: "today",
      hoursMode: "same",
      sameHours: 3,
      ctx,
      shifts: [],
      options: { mode: "swap", scooterId: "gt06" },
    });
    assert.equal(plan.ok, true);
    assert.equal(plan.days.length, days);
    assert.equal(plan.dates.length, days);
    for (const day of plan.days) {
      if (day.holiday) {
        assert.equal(day.off, true);
        assert.match(day.when, /closed — skip/);
        continue;
      }
      assert.equal(day.off, false);
      assert.ok(day.windows.length >= 1, `${day.label} missing a window`);
      assert.ok(day.score >= 0 && day.score <= 100);
      assert.match(day.payLabel, /^~\$\d+–\$\d+$/);
      assert.ok(Math.abs(day.hours - 3) < 0.15, `${day.label} planned ${day.hours}`);
    }
    assert.match(plan.summary, new RegExp(`${days} day`));
    assert.match(plan.summary, /hr total/);
    assert.match(plan.summary, /est\./);
  }
});

test("custom hours can mark a day off and keep the rest", () => {
  const now = at(2026, 12, 20, 11, 0);
  const ctx = ctxAt(now);
  const dates = scheduledDates(now, 5, "today");
  const dayHours = Object.fromEntries(dates.map((iso, i) => [iso, i === 2 ? 0 : 2.5]));
  const plan = planWeek({
    now,
    days: 5,
    start: "today",
    hoursMode: "custom",
    sameHours: 3,
    dayHours,
    ctx,
    shifts: [],
    options: { mode: "one", scooterId: "gt06" },
  });
  assert.equal(plan.days.length, 5);
  assert.equal(plan.days[2].off, true);
  assert.equal(plan.days[2].when, "Day off");
  assert.equal(plan.days[2].windows.length, 0);
  for (const i of [0, 1, 3, 4]) {
    assert.equal(plan.days[i].off, false);
    assert.ok(plan.days[i].windows.length >= 1);
    assert.ok(Math.abs(plan.days[i].asked - 2.5) < 0.05);
  }
  assert.ok(plan.totalHours >= 9.5);
  assert.equal(hoursForDate({ hoursMode: "custom", dayHours, days: 5 }, dates[2]), 0);
});

test("start tomorrow skips today and still covers the asked days", () => {
  const now = at(2026, 12, 20, 18, 0);
  const dates = scheduledDates(now, 3, "tomorrow");
  assert.deepEqual(dates, ["2026-12-21", "2026-12-22", "2026-12-23"]);
  const plan = planWeek({
    now,
    days: 3,
    start: "tomorrow",
    hoursMode: "same",
    sameHours: 3,
    ctx: ctxAt(now),
    shifts: [],
    options: { mode: "swap" },
  });
  assert.equal(plan.days[0].date, "2026-12-21");
  assert.equal(plan.days[0].label, "Mon Dec 21");
});

test("today only uses remaining hours from now, later days start at 8 AM", () => {
  const now = at(2026, 12, 20, 16, 20);
  const today = dayBounds(now, "2026-12-20");
  const later = dayBounds(now, "2026-12-21");
  assert.equal(today.today, true);
  assert.equal(today.start.getTime(), now.getTime());
  assert.equal(later.today, false);
  assert.equal(later.start.getTime(), at(2026, 12, 21, 8, 0).getTime());
  const early = dayBounds(at(2026, 12, 20, 4, 10), "2026-12-20");
  assert.equal(early.start.getTime(), at(2026, 12, 20, 8, 0).getTime());
  const beforeEight = dayBounds(at(2026, 12, 20, 7, 15), "2026-12-20");
  assert.equal(beforeEight.start.getTime(), at(2026, 12, 20, 8, 0).getTime());
});

test("best window picks the highest-scoring stretch for that day's hours", () => {
  const slots = daySlots("2026-12-21", (hour) => (hour >= 17 && hour <= 20 ? 82 : hour >= 11 && hour <= 13 ? 58 : 36));
  const pace = milesPaceFromShifts([]);
  const plan = planDayHours(slots, 2, pace, null, { mode: "swap", today: false });
  assert.ok(plan.stretches.length >= 1);
  const start = new Date(plan.stretches[0].start);
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(start));
  assert.ok(hour >= 17 && hour <= 19, `expected dinner, got hour ${hour}`);
  assert.ok(plan.stretches[0].score >= 75);
});

test("days 1-2 stay live and days 3-7 get looser tags", () => {
  assert.equal(forecastLooseness(1).id, "live");
  assert.equal(forecastLooseness(2).show, false);
  assert.equal(forecastLooseness(2).id, "live");
  assert.equal(forecastLooseness(3).label, "Loose est.");
  assert.equal(forecastLooseness(4).id, "loose");
  assert.equal(forecastLooseness(5).label, "Rough est.");
  assert.equal(forecastLooseness(7).id, "rough");

  const now = at(2026, 12, 20, 8, 0);
  const plan = planWeek({
    now,
    days: 7,
    start: "today",
    hoursMode: "same",
    sameHours: 3,
    ctx: ctxAt(now),
    shifts: [],
    options: { mode: "swap" },
  });
  assert.equal(plan.days[0].tag, "");
  assert.equal(plan.days[1].tag, "");
  assert.equal(plan.days[0].looseness.id, "live");
  assert.equal(plan.days[1].looseness.id, "live");
  assert.equal(plan.days[2].tag, "Loose est.");
  assert.equal(plan.days[3].tag, "Loose est.");
  assert.equal(plan.days[4].tag, "Rough est.");
  assert.equal(plan.days[6].tag, "Rough est.");
  assert.equal(plan.note, LOOSE_NOTE);
  const liveBand = plan.days[0].pay.high - plan.days[0].pay.low;
  const roughBand = plan.days[6].pay.high - plan.days[6].pay.low;
  assert.ok(roughBand > liveBand, `rough band ${roughBand} should exceed live ${liveBand}`);
});

test("a 4 hour day splits into two legs around a home break", () => {
  assert.ok(4 > PHONE_DASH_HOURS);
  const slots = daySlots("2026-12-22", (hour) => (hour >= 11 && hour <= 13 ? 70 : hour >= 17 && hour <= 20 ? 84 : 40));
  const pace = milesPaceFromShifts([]);
  const one = planDayHours(slots, 4, pace, null, { mode: "one", today: false, scooterId: "gt06" });
  assert.equal(one.split, false, one.summary);
  const plan = planDayHours(slots, 4, pace, null, { mode: "swap", today: false, scooterId: "gt06", spareScooterId: "navee" });
  assert.equal(plan.split, true, plan.summary);
  assert.equal(plan.stretches.length, 2);
  assert.ok(plan.turnaround);
  assert.ok(plan.plannedHours >= 3.9);

  const now = at(2026, 12, 20, 9, 0);
  const week = planWeek({
    now,
    days: 2,
    start: "tomorrow",
    hoursMode: "same",
    sameHours: 4,
    ctx: ctxAt(now),
    shifts: [],
    options: { mode: "swap", scooterId: "navee", spareScooterId: "gt06", breakPhoneMin: 45 },
  });
  for (const day of week.days) {
    assert.equal(day.split, true, `${day.label} ${day.when}`);
    assert.equal(day.windows.length, 2);
    assert.equal(day.kit, "2 scooters");
    assert.match(day.lines[0], /^Leg 1 · NAVEE · /);
    assert.match(day.lines[1], /^Home swap · .+ \(45m phone\)$/);
    assert.match(day.lines[2], /^Leg 2 · GT06 · /);
  }
});

test("week plan day cards name the scooter and keep 1 trip to one leg", () => {
  const now = at(2026, 12, 20, 9, 0);
  const one = planWeek({
    now,
    days: 1,
    start: "tomorrow",
    hoursMode: "same",
    sameHours: 3,
    ctx: ctxAt(now),
    shifts: [],
    options: { mode: "one", scooterId: "navee", outUntil: "21:00" },
  });
  assert.equal(one.days[0].kit, "1 scooter");
  assert.equal(one.days[0].split, false);
  assert.match(one.days[0].lines[0], /NAVEE/);
  assert.ok(Date.parse(one.days[0].windows[0].end) <= at(2026, 12, 21, 21, 0).getTime() + 1000);

  const recharge = planWeek({
    now,
    days: 1,
    start: "tomorrow",
    hoursMode: "same",
    sameHours: 4,
    ctx: ctxAt(now),
    shifts: [],
    options: { mode: "recharge", scooterId: "navee", breakPhoneMin: 45 },
  });
  if (recharge.days[0].split) {
    assert.equal(recharge.days[0].kit, "1 scooter · recharge");
    assert.match(recharge.days[0].lines[1], /^Home recharge · /);
    assert.match(recharge.days[0].lines[2], /NAVEE/);
  }
});

test("a $130 Monday goal is not promised in about 4 Okay hours", () => {
  const now = at(2026, 12, 20, 12, 0);
  const week = planWeek({
    now,
    days: 1,
    start: "tomorrow",
    hoursMode: "same",
    unit: "goal",
    sameGoal: 130,
    ctx: ctxAt(now),
    shifts: [],
    options: { mode: "swap", scooterId: "gt06", spareScooterId: "navee" },
  });
  const day = week.days[0];
  assert.equal(day.date, "2026-12-21");
  assert.ok(day.hours > 4.2, `planned ${day.hours} hr for $130`);
  assert.match(day.goalChip, /Goal \$130/);
  assert.ok(day.kit);
  assert.ok(day.lines.length >= 1);
});

test("week hours parse 0.5 steps and reject a blank same-each-day ask", () => {
  assert.equal(parseWeekHours("3").hours, 3);
  assert.equal(parseWeekHours("2.5").hours, 2.5);
  assert.equal(parseWeekHours("0", { allowZero: true }).hours, 0);
  assert.ok(parseWeekHours("0").error);
  assert.ok(parseWeekHours("").error);
  const prefs = normalizeWeekPlan({ days: 9, start: "yesterday", hoursMode: "weird", sameHours: 4 });
  assert.equal(prefs.days, 7);
  assert.equal(prefs.start, "today");
  assert.equal(prefs.hoursMode, "same");
});

test("Open-Meteo already asks for 7 forecast days and the week planner is wired in", () => {
  const sources = readFileSync(new URL("../js/sources.js", import.meta.url), "utf8");
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  assert.match(sources, /forecast_days=7/);
  assert.match(app, /Week plan ›/);
  assert.match(app, /planWeek/);
  assert.match(app, /Same each day/);
  assert.match(app, /Custom per day/);
  assert.match(app, /Build schedule/);
  assert.match(sw, /js\/week-plan\.js/);
});
