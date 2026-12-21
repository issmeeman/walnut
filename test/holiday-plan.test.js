import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { academic } from "../js/academic.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { easterSunday, holidayInfo, thanksgivingDay } from "../js/holidays.js";
import { recommendGoal } from "../js/goal-plan.js";
import { recommendDash, scooterLegHours, dashStartAt } from "../js/recommend.js";
import { scoreAt } from "../js/score.js";
import { scooterById } from "../js/scooters.js";
import { hourKey, zonedParts, zonedTimeToUtc } from "../js/time.js";
import { dayBounds, planWeek } from "../js/week-plan.js";

const clear = {
  tempF: 58, pop: 0, precipIn: 0, snowIn: 0, windMph: 6, gustMph: 8,
  rain: false, snow: false, ice: false, text: "Clear",
};

function at(y, m, d, h, mi = 0) {
  return zonedTimeToUtc(y, m, d, h, mi);
}

function ctxAt(now, wx = clear) {
  const weatherHours = {};
  for (let i = -2; i < 24 * 10; i++) {
    weatherHours[hourKey(new Date(now.getTime() + i * 3600000))] = { ...wx };
  }
  return {
    now, academic, events: [], games: [], holidays: [], headlines: [], closures: [],
    alerts: [], aqi: 30, learning: EMPTY_LEARNING, shiftsN: 0, weatherLive: true,
    usualRangeMi: 18, weatherHours, cvsLogs: [],
  };
}

function hourOf(iso) {
  return zonedParts(new Date(iso)).hour + zonedParts(new Date(iso)).minute / 60;
}

test("holiday calendar marks closed and early-close days", () => {
  assert.equal(holidayInfo("2026-12-25").note, "Christmas Day · Most places closed — skip");
  assert.equal(holidayInfo("2026-11-26").note, "Thanksgiving Day · Most places closed — skip");
  assert.equal(holidayInfo("2026-12-24").note, "Christmas Eve · Many places close early");
  assert.equal(holidayInfo("2026-12-24").closeHour, 19);
  assert.equal(holidayInfo("2026-12-31").note, "New Year's Eve · Many places close early");
  assert.equal(holidayInfo("2027-01-01").note, "New Year's Day · Many places close early");
  assert.equal(holidayInfo("2026-07-04").note, "July 4th · Many places close early");
  const easter = easterSunday(2026);
  assert.equal(easter.month, 4);
  assert.equal(easter.day, 5);
  assert.equal(holidayInfo("2026-04-05").note, "Easter · Many places close early");
  assert.deepEqual(thanksgivingDay(2026), { month: 11, day: 26 });
});

test("recommendations never start before 8 AM", () => {
  assert.equal(dashStartAt(at(2026, 12, 23, 6, 30)).getTime(), at(2026, 12, 23, 8, 0).getTime());
  const now = at(2026, 12, 23, 6, 40);
  const dash = recommendDash({
    now, hours: 2, ctx: ctxAt(now), shifts: [],
    options: { mode: "one", scooterId: "gt06", batteryPct: 100, phonePct: 100 },
  });
  assert.equal(dash.ok, true, dash.error);
  assert.ok(hourOf(dash.stretches[0].start) >= 8, dash.stretches[0].start);
  const goal = recommendGoal({
    now, goal: 80, ctx: ctxAt(now), shifts: [],
    options: { mode: "swap", scooterId: "navee", spareScooterId: "gt06", batteryPct: 100, spareBatteryPct: 100, phonePct: 100 },
  });
  assert.equal(goal.ok, true, goal.error);
  assert.ok(hourOf(goal.stretches[0].start) >= 8, goal.stretches[0].start);
});

test("closed holiday cards show the skip note once", () => {
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const card = app.slice(app.indexOf("if (day.off)"), app.indexOf("const pick = day.pick"));
  assert.match(card, /week-off/);
  assert.doesNotMatch(card, /week-when/);
});

test("week plan cards label time, pay, scooter, and legs", () => {
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /Time out/);
  assert.match(app, /Est\. pay/);
  assert.match(app, /Total time/);
  assert.match(app, /week-hero/);
  assert.match(app, /Scooter:/);
  assert.match(app, /week-callout/);
  assert.match(app, /week-foot/);
});

test("Christmas Day and Thanksgiving are sit-out holidays", () => {
  const now = at(2026, 12, 21, 9, 0);
  const plan = planWeek({
    now, days: 7, start: "today", hoursMode: "same", unit: "goal", sameGoal: 110,
    ctx: ctxAt(now), shifts: [],
    options: { mode: "swap", scooterId: "navee", spareScooterId: "gt06", outUntil: "21:00" },
  });
  const xmas = plan.days.find((day) => day.date === "2026-12-25");
  assert.equal(xmas.off, true);
  assert.equal(xmas.holiday, true);
  assert.match(xmas.when, /Christmas Day · Most places closed — skip/);
  assert.equal(xmas.windows.length, 0);
  const dash = recommendDash({
    now: at(2026, 12, 25, 10, 0), hours: 3, ctx: ctxAt(at(2026, 12, 25, 10, 0)), shifts: [],
    options: { mode: "swap", scooterId: "navee", spareScooterId: "gt06" },
  });
  assert.equal(dash.ok, false);
  assert.match(dash.error, /Christmas Day · Most places closed — skip/);
  const thanks = recommendGoal({
    now: at(2026, 11, 26, 11, 0), goal: 100, ctx: ctxAt(at(2026, 11, 26, 11, 0)), shifts: [],
    options: { mode: "swap", scooterId: "gt06" },
  });
  assert.equal(thanks.ok, false);
  assert.match(thanks.error, /Thanksgiving Day · Most places closed — skip/);
});

test("Christmas Eve shows an early-close note and stops by 7 PM", () => {
  const now = at(2026, 12, 21, 9, 0);
  const plan = planWeek({
    now, days: 5, start: "today", hoursMode: "same", unit: "goal", sameGoal: 80,
    ctx: ctxAt(now), shifts: [],
    options: { mode: "swap", scooterId: "gt06", spareScooterId: "navee", outUntil: "23:59" },
  });
  const eve = plan.days.find((day) => day.date === "2026-12-24");
  assert.equal(eve.holidayNote, "Christmas Eve · Many places close early");
  if (eve.cap) assert.match(eve.cap, /7 PM|early close/);
  assert.ok((eve.skipNotes || []).some((note) => /Christmas Eve early close/.test(note) && /normally \d+ · /.test(note)), (eve.skipNotes || []).join(" | "));
  assert.ok(eve.windows.length >= 1, eve.error || eve.when);
  for (const win of eve.windows) {
    assert.ok(Date.parse(win.end) <= at(2026, 12, 24, 19, 0).getTime() + 1000, win.end);
  }
  const bounds = dayBounds(now, "2026-12-24", undefined, "23:59");
  assert.equal(bounds.end.getTime(), at(2026, 12, 24, 19, 0).getTime());
});

test("split legs stay at least 1 hour and NAVEE stays near a 2 hour runtime", () => {
  assert.equal(scooterById("navee").steadyHours, 2);
  assert.equal(scooterLegHours(scooterById("navee"), 3.5), 2);
  const now = at(2026, 12, 18, 11, 0);
  const goal = recommendGoal({
    now, goal: 160, ctx: ctxAt(now), shifts: [],
    options: { mode: "swap", scooterId: "navee", spareScooterId: "gt06", batteryPct: 100, spareBatteryPct: 100, phonePct: 100 },
  });
  assert.equal(goal.ok, true, goal.error);
  if (goal.split) {
    assert.ok(goal.stretches[0].hours >= 1 - 0.05, `leg1 ${goal.stretches[0].hours}`);
    assert.ok(goal.stretches[1].hours >= 1 - 0.05, `leg2 ${goal.stretches[1].hours}`);
  }
  assert.ok(goal.stretches[0].hours <= 2.05, `NAVEE leg ${goal.stretches[0].hours}`);
  const hours = recommendDash({
    now, hours: 3, ctx: ctxAt(now), shifts: [],
    options: { mode: "swap", scooterId: "navee", spareScooterId: "gt06", batteryPct: 100, spareBatteryPct: 100, phonePct: 100 },
  });
  assert.equal(hours.ok, true, hours.error);
  assert.ok(hours.stretches[0].hours <= 2.05, `hrs NAVEE ${hours.stretches[0].hours}`);
});

test("planning scores keep dinner ahead of the 9 AM CVS bump", () => {
  const dinner = scoreAt(at(2026, 12, 23, 19), { ...ctxAt(at(2026, 12, 23, 19)), planning: true });
  const nine = scoreAt(at(2026, 12, 23, 9), { ...ctxAt(at(2026, 12, 23, 9)), planning: true });
  const nineNow = scoreAt(at(2026, 12, 23, 9), ctxAt(at(2026, 12, 23, 9)));
  assert.equal(nine.components.cvs, 0);
  assert.ok(nineNow.components.cvs >= 24);
  assert.ok(dinner.score > nine.score + 10, `dinner ${dinner.score} vs 9 AM planning ${nine.score}`);
});

test("Other hours drops tiny Slow leftovers and full future days do not blame the cutoff", () => {
  const snap = JSON.parse(readFileSync(new URL("../data/snapshot.json", import.meta.url), "utf8"));
  const now = at(2026, 12, 21, 9, 50);
  const ctx = {
    now, academic, events: snap.events, games: snap.games, holidays: snap.holidays,
    headlines: snap.headlines, closures: snap.closures, alerts: snap.alerts, aqi: snap.aqi,
    learning: EMPTY_LEARNING, weatherLive: true, usualRangeMi: 18, weatherHours: snap.weatherHours, cvsLogs: [],
  };
  const week = planWeek({
    now, days: 7, start: "today", hoursMode: "custom", unit: "goal",
    dayGoals: {
      "2026-12-21": 110, "2026-12-22": 110, "2026-12-23": 110,
      "2026-12-24": 130, "2026-12-25": 150, "2026-12-26": 150, "2026-12-27": 150,
    },
    ctx, shifts: [],
    options: { mode: "swap", scooterId: "navee", spareScooterId: "gt06", outUntil: "22:00", batteryPct: 100, spareBatteryPct: 100, phonePct: 100 },
  });
  for (const day of week.days) {
    for (const choice of day.choices || []) {
      if (choice === day.choices[0]) continue;
      assert.ok((choice.hours || 0) >= 1.25, `${day.label} junk hours ${choice.hours}`);
      assert.ok((choice.score || 0) >= 22, `${day.label} junk score ${choice.score}`);
      if (!choice.ok) assert.ok((choice.score || 0) >= 30, `${day.label} slow leftover ${choice.score}`);
    }
    if ((day.choices || []).length < 2) assert.equal((day.choices || []).length <= 1, true);
  }
  const sat = week.days.find((day) => day.date === "2026-12-26");
  const sun = week.days.find((day) => day.date === "2026-12-27");
  for (const day of [sat, sun]) {
    if (!day || day.ok) continue;
    const lastEnd = Date.parse(day.windows[day.windows.length - 1].end);
    if (lastEnd < at(2026, 12, day.date.slice(-2) * 1, 21, 30).getTime()) {
      assert.doesNotMatch(day.cap || "", /Not enough hours left before 10 PM/);
      assert.match(day.cap || "", /Scooter battery cap|Rideable hours too short/);
    }
  }
});

test("the live Dec 23-27 snapshot no longer starts before 8 or works Christmas", () => {
  const snap = JSON.parse(readFileSync(new URL("../data/snapshot.json", import.meta.url), "utf8"));
  const now = at(2026, 12, 21, 9, 41);
  const ctx = {
    now, academic, events: snap.events, games: snap.games, holidays: snap.holidays,
    headlines: snap.headlines, closures: snap.closures, alerts: snap.alerts, aqi: snap.aqi,
    learning: EMPTY_LEARNING, weatherLive: true, usualRangeMi: 18, weatherHours: snap.weatherHours, cvsLogs: [],
  };
  const week = planWeek({
    now, days: 7, start: "today", hoursMode: "custom", unit: "goal",
    dayGoals: {
      "2026-12-21": 110, "2026-12-22": 110, "2026-12-23": 110,
      "2026-12-24": 130, "2026-12-25": 150, "2026-12-26": 150, "2026-12-27": 150,
    },
    ctx, shifts: [],
    options: { mode: "swap", scooterId: "navee", spareScooterId: "gt06", outUntil: "21:00", batteryPct: 100, spareBatteryPct: 100, phonePct: 100 },
  });
  for (const day of week.days) {
    if (day.date === "2026-12-25") {
      assert.equal(day.holiday, true);
      assert.match(day.when, /Christmas Day/);
      continue;
    }
    for (const win of day.windows || []) {
      assert.ok(hourOf(win.start) >= 8 - 1e-6, `${day.label} starts ${win.start}`);
      if (day.split !== false && win.hours != null && day.windows.length > 1) {
        assert.ok(win.hours >= 1 - 0.05, `${day.label} tiny leg ${win.hours}`);
      }
    }
    if (day.date === "2026-12-24") {
      assert.match(day.holidayNote, /Christmas Eve/);
      for (const win of day.windows || []) {
        assert.ok(Date.parse(win.end) <= at(2026, 12, 24, 19, 0).getTime() + 1000, win.end);
      }
    }
    const navee = (day.windows || []).find((win) => win.scooterShort === "NAVEE");
    if (navee) assert.ok(navee.hours <= 2.05, `${day.label} NAVEE ${navee.hours}`);
  }
});
