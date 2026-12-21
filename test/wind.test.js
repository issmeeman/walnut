import assert from "node:assert/strict";
import test from "node:test";
import { academic } from "../js/academic.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { buildQuarterSlots } from "../js/goal-plan.js";
import { milesPerHour, recommendDash } from "../js/recommend.js";
import { rangeFactor, safetyFor, windPayFactor } from "../js/score.js";
import { daySkipNotes } from "../js/skips.js";
import { hourKey, zonedTimeToUtc } from "../js/time.js";
import { planWeek } from "../js/week-plan.js";

function at(y, m, d, h, mi = 0) {
  return zonedTimeToUtc(y, m, d, h, mi);
}

const clear = {
  tempF: 50, pop: 0, precipIn: 0, snowIn: 0, windMph: 12, gustMph: 16,
  rain: false, snow: false, ice: false, text: "Clear",
};

function ctxAt(now, gustMph = 16) {
  const weatherHours = {};
  for (let i = -2; i < 30; i++) {
    weatherHours[hourKey(new Date(now.getTime() + i * 3600000))] = { ...clear, gustMph };
  }
  return {
    now, academic, events: [], games: [], holidays: [], headlines: [], closures: [],
    alerts: [], aqi: 30, learning: EMPTY_LEARNING, weatherLive: true, weatherHours,
  };
}

test("wind pay trim is 15% at 28 mph gusts and 25% at 38 mph gusts", () => {
  assert.equal(windPayFactor(24), 1);
  assert.equal(windPayFactor(28), 0.85);
  assert.equal(windPayFactor(34), 0.85);
  assert.equal(windPayFactor(35), 0.75);
  assert.equal(windPayFactor(44), 0.75);
  assert.equal(windPayFactor(45), 1);
  const now = at(2026, 12, 21, 11, 0);
  const calmSlots = buildQuarterSlots(now, at(2026, 12, 21, 12, 0), ctxAt(now, 16));
  const windySlots = buildQuarterSlots(now, at(2026, 12, 21, 12, 0), ctxAt(now, 28));
  const strongSlots = buildQuarterSlots(now, at(2026, 12, 21, 12, 0), ctxAt(now, 38));
  assert.ok(calmSlots.length >= 1 && windySlots.length >= 1 && strongSlots.length >= 1);
  assert.equal(windySlots[0].payFactor, 0.85);
  assert.equal(strongSlots[0].payFactor, 0.75);
  assert.ok(windySlots[0].rate < calmSlots[0].rate, `windy rate ${windySlots[0].rate} vs ${calmSlots[0].rate}`);
  assert.ok(strongSlots[0].rate < windySlots[0].rate, `strong rate ${strongSlots[0].rate} vs ${windySlots[0].rate}`);
  const faster = milesPerHour(60, { measured: true, mph: 10 }, 16);
  const slower = milesPerHour(60, { measured: true, mph: 10 }, 38);
  assert.equal(faster, 10);
  assert.ok(Math.abs(slower - 7.5) < 1e-9, `pace ${slower}`);
});

test("28 mph gusts stay rideable and cost extra battery range", () => {
  const atHour = at(2026, 12, 21, 14, 0);
  const safety = safetyFor({ ...clear, gustMph: 28 }, null, [], atHour);
  assert.equal(safety.level, "caution");
  const calm = rangeFactor(50, 12, 16);
  const windy = rangeFactor(50, 12, 28);
  assert.ok(windy < calm, `${windy} vs ${calm}`);
  const plan = recommendDash({
    now: at(2026, 12, 21, 10, 0),
    hours: 2,
    ctx: ctxAt(at(2026, 12, 21, 10, 0), 28),
    shifts: [],
    options: { mode: "one", scooterId: "gt06", outUntil: "17:00" },
  });
  assert.equal(plan.ok, true, plan.error);
  assert.ok(plan.stretches.length >= 1);
  assert.match(plan.windNote || "", /Windy \(28 mph gusts — extra battery draw\)/);
});

test("extreme wind and rain skips name the reason and the normal score", () => {
  const now = at(2026, 12, 21, 10, 0);
  const ctx = ctxAt(now, 16);
  ctx.weatherHours[hourKey(at(2026, 12, 21, 18, 0))] = { ...clear, gustMph: 48, windMph: 28, text: "Windy" };
  ctx.weatherHours[hourKey(at(2026, 12, 21, 19, 0))] = { ...clear, gustMph: 12, rain: true, precipIn: 0.2, pop: 90, text: "Heavy Rain" };
  const notes = daySkipNotes({
    isoDate: "2026-12-21",
    start: at(2026, 12, 21, 17, 0),
    end: at(2026, 12, 21, 21, 0),
    ctx,
  });
  assert.ok(notes.some((note) => /Skipped .*extreme wind/.test(note) && /normally \d+ · /.test(note)), notes.join(" | "));
  assert.ok(notes.some((note) => /Skipped .*rain/.test(note) && /normally \d+ · /.test(note)), notes.join(" | "));
  const both = daySkipNotes({
    isoDate: "2026-12-21",
    start: at(2026, 12, 21, 16, 0),
    end: at(2026, 12, 21, 17, 0),
    ctx: (() => {
      const mixed = ctxAt(now, 16);
      mixed.weatherHours[hourKey(at(2026, 12, 21, 16, 0))] = {
        ...clear, gustMph: 52, windMph: 28, rain: true, precipIn: 0.2, pop: 90, text: "Heavy Rain",
      };
      return mixed;
    })(),
  });
  assert.ok(both.some((note) => /rain and extreme wind \(normally \d+ · /.test(note)), both.join(" | "));
  const rainNote = notes.find((note) => /rain/.test(note));
  const rainScore = Number((rainNote.match(/normally (\d+)/) || [])[1]);
  assert.ok(rainScore >= 30, `rain skip used the blocked score ${rainScore}: ${rainNote}`);
  const eve = daySkipNotes({
    isoDate: "2026-12-24",
    start: at(2026, 12, 24, 18, 0),
    end: at(2026, 12, 24, 19, 0),
    scanEnd: at(2026, 12, 24, 21, 0),
    ctx: ctxAt(at(2026, 12, 24, 18, 0), 16),
  });
  assert.ok(eve.some((note) => /Christmas Eve early close \(normally \d+ · /.test(note)), eve.join(" | "));
});

test("week plan reports a rain skip with the normal score", () => {
  const now = at(2026, 12, 20, 12, 0);
  const ctx = ctxAt(now, 16);
  for (const hour of [18, 19, 20]) {
    ctx.weatherHours[hourKey(at(2026, 12, 21, hour, 0))] = {
      ...clear, rain: true, precipIn: 0.22, pop: 90, text: "Heavy Rain", gustMph: 14,
    };
  }
  const week = planWeek({
    now, days: 1, start: "tomorrow", hoursMode: "same", sameHours: 3,
    ctx, shifts: [], options: { mode: "one", scooterId: "gt06", outUntil: "21:00" },
  });
  const notes = week.days[0].skipNotes || [];
  assert.ok(notes.some((note) => /Skipped .*rain/.test(note) && /normally \d+ · /.test(note)), notes.join(" | "));
});
