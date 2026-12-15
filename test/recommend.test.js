import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { academic } from "../js/academic.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { buildOutlook } from "../js/outlook.js";
import {
  CHARGE_BREAK_MIN,
  PACK_MILES,
  SAFE_MILES,
  dashVerdict,
  endOfDashDay,
  milesPaceFromShifts,
  planFromSlots,
  recommendDash,
  safeMilesFor,
} from "../js/recommend.js";
import { hourKey, zonedParts, zonedTimeToUtc } from "../js/time.js";
import { SHELL } from "../js/update.js";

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

function halfHours(start, count, scoreOf) {
  const slots = [];
  for (let i = 0; i < count; i++) {
    const t = new Date(start.getTime() + i * 30 * 60000);
    const score = typeof scoreOf === "function" ? scoreOf(t, i) : scoreOf;
    slots.push(slot(t, 0.5, score));
  }
  return slots;
}

function stretchMiles(plan) {
  return plan.stretches.map((s) => s.miles);
}

test("safe scooter range stays under the 25-mile pack", () => {
  assert.equal(PACK_MILES, 25);
  assert.equal(SAFE_MILES, 20);
  assert.ok(SAFE_MILES < PACK_MILES);
  assert.equal(safeMilesFor(null), 20);
  assert.equal(safeMilesFor(1), 20);
  assert.ok(safeMilesFor(0.8) < 20);
  assert.ok(safeMilesFor(0.8) < PACK_MILES);
  assert.ok(safeMilesFor(1) <= 20);
});

test("saved dashes without miles use a labeled assumption", () => {
  const none = milesPaceFromShifts([]);
  assert.equal(none.measured, false);
  assert.match(none.note, /not a measured pace/);
  assert.match(none.note, /1\.7/);

  const ordersOnly = milesPaceFromShifts([
    { hours: 2, orders: 8 },
    { hours: 1.5, orders: 6 },
    { hours: 3, orders: 10 },
    { hours: 2, orders: 7 },
    { hours: 2, orders: 9 },
  ]);
  assert.equal(ordersOnly.measured, false);

  const few = Array.from({ length: 4 }, () => ({ hours: 2, miles: 10 }));
  const thin = milesPaceFromShifts(few);
  assert.equal(thin.measured, false);
  assert.match(thin.note, /too few/);

  const enough = Array.from({ length: 6 }, () => ({ hours: 2, miles: 16 }));
  const measured = milesPaceFromShifts(enough);
  assert.equal(measured.measured, true);
  assert.equal(measured.mph, 8);
  assert.match(measured.note, /logged miles/);
});

test("the hours budget is spent on the highest scores and not past the ask", () => {
  const start = at(2026, 12, 18, 14, 0);
  const slots = [
    ...halfHours(start, 6, 40),
    ...halfHours(new Date(start.getTime() + 3 * 3600000), 6, 85),
    ...halfHours(new Date(start.getTime() + 6 * 3600000), 4, 55),
  ];
  const plan = planFromSlots(slots, 2, { measured: true, mph: 4, n: 6, note: "measured" });
  assert.ok(plan.plannedHours <= 2.05, `planned ${plan.plannedHours}`);
  assert.ok(plan.plannedHours >= 1.9, `planned ${plan.plannedHours}`);
  assert.ok(plan.stretches.every((s) => s.score >= 85));
  assert.ok(plan.stretches[0].start);
  const open = zonedParts(new Date(plan.stretches[0].start)).hour;
  const close = zonedParts(new Date(plan.stretches[plan.stretches.length - 1].end)).hour;
  assert.ok(open >= 17 && close <= 20, `${open}–${close}`);
  assert.equal(plan.lines.some((line) => line.kind === "charge"), false);
  assert.ok(stretchMiles(plan).every((m) => m <= 20.2));
});

test("a long window stays one block and names the charge inside it", () => {
  const start = at(2026, 12, 18, 12, 0);
  const slots = halfHours(start, 20, 80);
  const pace = { measured: true, mph: 8, n: 6, note: "About 8 miles an hour, from dashes that logged miles." };
  const plan = planFromSlots(slots, 4, pace);
  assert.ok(Math.abs(plan.plannedHours - 4) < 0.05, `planned ${plan.plannedHours}`);
  assert.equal(plan.stretches.length, 1);
  assert.equal(plan.lines.filter((line) => line.kind === "go").length, 1);
  assert.doesNotMatch(plan.lines.find((line) => line.kind === "go").text, / and /);
  const span = Date.parse(plan.stretches[0].end) - Date.parse(plan.stretches[0].start);
  assert.ok(Math.abs(span / 3600000 - 4) < 0.05);
  assert.ok(plan.charge.miles <= plan.charge.safeMiles + 0.15);
  assert.ok(plan.charge.safeMiles < PACK_MILES);
  const charge = plan.lines.find((line) => line.kind === "charge");
  assert.match(charge.text, /finish this same window/);
  assert.doesNotMatch(charge.text, /Back out at/i);
  assert.match(charge.reason, /25-mile pack/);
  assert.match(plan.notes.join(" "), /45 minutes/);
  assert.equal(CHARGE_BREAK_MIN, 45);
});

test("cold weather names a charge inside the one window", () => {
  const start = at(2026, 12, 18, 12, 0);
  const slots = halfHours(start, 16, 80).map((s) => ({ ...s, rangeFactor: 0.5 }));
  const plan = planFromSlots(slots, 3, { measured: true, mph: 10, n: 6, note: "measured" });
  assert.equal(safeMilesFor(0.5), 10);
  assert.equal(plan.stretches.length, 1);
  assert.equal(plan.lines.filter((line) => line.kind === "go").length, 1);
  assert.ok(plan.charge.miles <= 10.2, `charge miles ${plan.charge.miles}`);
  assert.ok(plan.charge.safeMiles <= 10.1);
  assert.match(plan.notes.join(" "), /cuts the safe range/i);
});

test("a stop during a hot hour is skipped and the reason is named", () => {
  const start = at(2026, 12, 18, 16, 0);
  const slots = halfHours(start, 10, 70).map((s, i) => {
    if (i >= 4 && i < 8) {
      return {
        ...s,
        score: 90,
        rideable: false,
        safetyLevel: "stop",
        safetyReason: "Gusts to 41 mph · stay off the scooter",
      };
    }
    return s;
  });
  const plan = planFromSlots(slots, 2, { measured: true, mph: 4, n: 6, note: "measured" });
  const gustStart = start.getTime() + 2 * 3600000;
  const gustEnd = start.getTime() + 4 * 3600000;
  for (const stretch of plan.stretches) {
    const a = Date.parse(stretch.start);
    const b = Date.parse(stretch.end);
    assert.ok(!(a < gustEnd && b > gustStart), "planned through the gusts");
  }
  const skip = plan.lines.find((line) => line.kind === "skip");
  assert.ok(skip, "missing skip line");
  assert.match(`${skip.text} ${skip.reason}`, /Gusts to 41 mph · stay off the scooter/);
});

test("thin ratings are called out", () => {
  const start = at(2026, 12, 18, 17, 0);
  const slots = halfHours(start, 8, 80).map((s) => ({ ...s, unconfirmed: true }));
  const plan = planFromSlots(slots, 2, { measured: false, mph: null, n: 0, note: "No saved dash includes miles." });
  assert.equal(plan.thin, true);
  assert.match(plan.notes.join(" "), /Thin read/);
});

test("the dash day ends at 11:59 PM Eastern", () => {
  const evening = at(2026, 12, 15, 22, 0);
  const end = endOfDashDay(evening);
  const parts = zonedParts(end);
  assert.equal(parts.isoDate, "2026-12-15");
  assert.equal(parts.hour, 23);
  assert.equal(parts.minute, 59);

  const summer = endOfDashDay(at(2026, 7, 4, 21, 0));
  const summerParts = zonedParts(summer);
  assert.equal(summerParts.isoDate, "2026-07-04");
  assert.equal(summerParts.hour, 23);
  assert.equal(summerParts.minute, 59);

  const tooMuch = recommendDash({ now: evening, hours: "3", ctx: ctxAt(evening), shifts: [] });
  assert.equal(tooMuch.ok, false);
  assert.match(tooMuch.error, /11:59 PM/);
  assert.match(tooMuch.error, /1 hour 59 minutes/);

  const fits = recommendDash({ now: evening, hours: "1", ctx: ctxAt(evening), shifts: [] });
  assert.equal(fits.ok, true, fits.error);
  assert.ok(fits.plannedHours <= 1.05);
  assert.ok(fits.plannedHours >= 0.9);
  for (const stretch of fits.stretches) {
    assert.ok(Date.parse(stretch.end) <= end.getTime());
    assert.ok(Date.parse(stretch.start) >= evening.getTime() - 1000);
    assert.equal(zonedParts(new Date(stretch.end)).isoDate, "2026-12-15");
  }

  const late = recommendDash({ now: at(2026, 12, 15, 23, 0), hours: "1.5", ctx: ctxAt(at(2026, 12, 15, 23, 0)), shifts: [] });
  assert.equal(late.ok, false);
  assert.match(late.error, /11:59 PM/);

  const over = recommendDash({ now: at(2026, 12, 15, 23, 59), hours: "0.5", ctx: ctxAt(at(2026, 12, 15, 23, 59)), shifts: [] });
  assert.equal(over.ok, false);
  assert.match(over.error, /11:59 PM/);
});

test("invalid hours are rejected", () => {
  const now = at(2026, 12, 15, 16, 0);
  for (const hours of ["", "   ", "abc", "0", "-2", "0.2", "nope"]) {
    const plan = recommendDash({ now, hours, ctx: ctxAt(now), shifts: [] });
    assert.equal(plan.ok, false, hours);
    assert.match(plan.error, /hours|30 minutes|number/i);
  }
});

test("a real Friday plan stays inside today and prefers later hours", () => {
  const now = at(2026, 12, 18, 14, 0);
  const plan = recommendDash({ now, hours: 2, ctx: ctxAt(now), shifts: [] });
  assert.equal(plan.ok, true, plan.error);
  assert.ok(plan.plannedHours > 1.7 && plan.plannedHours <= 2.05, `planned ${plan.plannedHours}`);
  const end = endOfDashDay(now);
  for (const stretch of plan.stretches) {
    assert.ok(Date.parse(stretch.end) <= end.getTime());
    assert.equal(zonedParts(new Date(stretch.start)).isoDate, "2026-12-18");
    assert.ok(stretch.miles < PACK_MILES);
  }
  const open = zonedParts(new Date(plan.stretches[0].start)).hour;
  assert.ok(open >= 16, `opened at ${open}`);
  assert.match(plan.notes.join(" "), /not a measured pace/);
  assert.match(plan.summary, /11:59 PM/);
});

test("gusts that stop the ride are left out of the plan", () => {
  const now = at(2026, 12, 18, 16, 0);
  const ctx = ctxAt(now);
  for (const hour of [18, 19]) {
    ctx.weatherHours[hourKey(at(2026, 12, 18, hour, 0))] = {
      ...clear,
      tempF: 50,
      windMph: 18,
      gustMph: 41,
      text: "Windy",
    };
  }
  const plan = recommendDash({ now, hours: 2, ctx, shifts: [] });
  assert.equal(plan.ok, true, plan.error);
  const badStart = at(2026, 12, 18, 18, 0).getTime();
  const badEnd = at(2026, 12, 18, 20, 0).getTime();
  for (const stretch of plan.stretches) {
    const a = Date.parse(stretch.start);
    const b = Date.parse(stretch.end);
    assert.ok(!(a < badEnd && b > badStart));
  }
  const text = plan.lines.map((line) => `${line.text} ${line.reason || ""}`).join(" ");
  assert.match(text, /stay off the scooter|Gusts to 41/);
});

test("a wind caution on the recommended hours names the reason", () => {
  const now = at(2026, 12, 18, 17, 0);
  const windy = { ...clear, tempF: 50, windMph: 22, gustMph: 24, text: "Breezy" };
  const plan = recommendDash({ now, hours: 1, ctx: ctxAt(now, windy), shifts: [] });
  assert.equal(plan.ok, true, plan.error);
  const text = plan.lines.map((line) => line.reason || "").join(" ");
  assert.match(text, /Wind around 22/);
});

test("three hours is one continuous window, not separate short dashes", () => {
  const start = at(2026, 12, 18, 14, 0);
  const slots = [
    ...halfHours(start, 6, 34),
    ...halfHours(new Date(start.getTime() + 3 * 3600000), 8, 70),
    ...halfHours(new Date(start.getTime() + 7 * 3600000), 4, 40),
  ];
  const plan = planFromSlots(slots, 3, { measured: true, mph: 4, n: 6, note: "measured" });
  assert.equal(plan.lines.filter((line) => line.kind === "go").length, 1);
  assert.ok(Math.abs(plan.plannedHours - 3) < 0.05);
  assert.equal(plan.stretches.length, 1);
  assert.ok(plan.stretches[0].score >= 70);
  const open = zonedParts(new Date(plan.stretches[0].start)).hour;
  assert.ok(open >= 17, `opened at ${open}`);
  assert.match(plan.summary, /One 3-hour window/);
});

test("a rough ride is not labeled Good", () => {
  const verdict = dashVerdict(74, [{ safetyLevel: "poor", safetyReason: "Heavy rain · the ride is rough" }]);
  assert.match(verdict, /rough/i);
  assert.doesNotMatch(verdict, /^Good$/);
  assert.equal(dashVerdict(67, [{ safetyLevel: "good" }]), "Good");
});

test("the window score matches the Now hours, including a Tuesday morning", () => {
  const now = at(2026, 12, 15, 8, 55);
  const ctx = ctxAt(now);
  const outlook = buildOutlook(now, ctx, 16);
  const plan = recommendDash({ now, hours: 3, ctx, shifts: [] });
  assert.equal(plan.ok, true, plan.error);
  assert.equal(plan.lines.filter((line) => line.kind === "go").length, 1);
  assert.ok(Math.abs(plan.plannedHours - 3) < 0.05, `planned ${plan.plannedHours}`);
  const start = Date.parse(plan.stretches[0].start);
  const end = Date.parse(plan.stretches[0].end);
  const covered = outlook.hours.filter((hour) => {
    const t = Date.parse(hour.at);
    return t >= start - 1000 && t < end - 1000;
  });
  assert.ok(covered.length >= 3, `covered ${covered.length}`);
  const avg = covered.reduce((sum, hour) => sum + hour.score, 0) / covered.length;
  assert.equal(plan.stretches[0].score, Math.round(avg));
  assert.equal(outlook.hours[0].score, outlook.current.score);
  if (outlook.current.score < 35) {
    assert.ok(start > now.getTime() + 30 * 60000, "started during a sit-this-one-out hour");
    assert.match(plan.notes.join(" "), /sit this one out/i);
  }
  assert.notEqual(plan.stretches[0].score, 59);
});

test("the widget is on the Now screen and the shell cache includes it", () => {
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  assert.match(app, /Dash recommender/);
  assert.match(app, /recommendDash/);
  assert.match(sw, /js\/recommend\.js/);
  assert.match(sw, new RegExp(SHELL));
  assert.doesNotMatch(app, /lane closure/i);
  assert.doesNotMatch(app, /Indego/i);
});
