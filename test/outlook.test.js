import assert from "node:assert/strict";
import test from "node:test";
import { academic } from "../js/academic.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { buildOutlook, confidenceFor, goCall, scoreWindow, sourceNote, windowHonesty } from "../js/outlook.js";
import { hourKey, zonedParts, zonedTimeToUtc } from "../js/time.js";
import { sunTimes } from "../js/sun.js";

const clear = {
  tempF: 58, pop: 0, precipIn: 0, snowIn: 0, windMph: 6, gustMph: 8,
  rain: false, snow: false, ice: false, text: "Clear",
};

function ctxAt(now) {
  const weatherHours = {};
  for (let i = 0; i < 24 * 8; i++) {
    weatherHours[hourKey(new Date(now.getTime() + i * 3600000))] = clear;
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

test("sunset on Dec 10 2026 is close to 4:35pm", () => {
  const sun = sunTimes(2026, 12, 10, 39.954, -75.2036);
  const parts = zonedParts(sun.sunset);
  const minutes = parts.hour * 60 + parts.minute;
  assert.ok(Math.abs(minutes - (16 * 60 + 35)) < 12, `${parts.hour}:${parts.minute}`);
});

test("the best window is not the middle of the night", () => {
  const now = zonedTimeToUtc(2027, 1, 22, 9, 0);
  const outlook = buildOutlook(now, ctxAt(now), 36);
  assert.ok(outlook.windows.length >= 1);
  const bestHour = zonedParts(new Date(outlook.windows[0].start)).hour;
  assert.ok(bestHour >= 11 && bestHour <= 20, `best started at ${bestHour}`);
  assert.ok(outlook.current.score < outlook.windows[0].avg);
});

test("a future window reports a lower confidence than right now", () => {
  const now = zonedTimeToUtc(2027, 1, 22, 9, 0);
  const context = ctxAt(now);
  const near = scoreWindow(zonedTimeToUtc(2027, 1, 22, 18, 0), zonedTimeToUtc(2027, 1, 22, 20, 0), context);
  const far = scoreWindow(zonedTimeToUtc(2027, 1, 27, 18, 0), zonedTimeToUtc(2027, 1, 27, 20, 0), context);
  assert.ok(!near.error && !far.error, near.error || far.error);
  assert.ok(far.confidence < near.confidence, `${far.confidence} vs ${near.confidence}`);
  assert.ok(far.uncertainty > near.uncertainty);
  assert.ok(near.score > 60);
  const bare = confidenceFor(context, 0, false);
  assert.ok(bare < 0.2, `empty confidence ${bare}`);
});

test("a bare afternoon does not call itself 14 percent sure", () => {
  const now = zonedTimeToUtc(2026, 12, 10, 14, 41);
  const outlook = buildOutlook(now, ctxAt(now), 6);
  const call = outlook.go;
  assert.equal(call.action, "optional");
  assert.match(call.detail, /DoorDash doesn't share live orders/);
  assert.match(call.detail, /Worth using as a guide/);
  assert.match(call.detail, /You haven't rated this Thursday afternoon/);
  assert.doesNotMatch(`${call.title} ${call.detail}`, /confidence|14%|throw the number|make it a guess|only if you're already out/i);
  const note = sourceNote(outlook.current, {});
  assert.match(note, /haven't rated this Thursday afternoon/);
  assert.match(note, /usual Thursday afternoon, today's weather, and the calendar/);
  assert.match(note, /Worth using as a guide/);
  assert.doesNotMatch(note, /throw the number/);
  const far = scoreWindow(zonedTimeToUtc(2026, 12, 12, 18, 0), zonedTimeToUtc(2026, 12, 12, 20, 0), ctxAt(now));
  const honesty = windowHonesty(far);
  assert.doesNotMatch(honesty, /% confidence/);
  assert.match(honesty, /DoorDash doesn't share live orders/);
  assert.equal(goCall(outlook.current, outlook.hours, outlook.windows, now).title, call.title);
});

test("calendar-only hours past the forecast say the weather is missing", () => {
  const now = zonedTimeToUtc(2027, 1, 22, 9, 0);
  const context = ctxAt(now);
  context.weatherHours = {};
  const far = scoreWindow(zonedTimeToUtc(2027, 2, 2, 18, 0), zonedTimeToUtc(2027, 2, 2, 20, 0), context);
  assert.equal(far.weatherMissing, true);
  assert.equal(far.calendarOnly, true);
  assert.ok(Number.isFinite(far.score));
});
