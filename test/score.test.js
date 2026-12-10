import assert from "node:assert/strict";
import test from "node:test";
import { academic } from "../js/academic.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { baselinePoints, competitionPoints, estOrdersPerHour, scoreAt, weatherDemand } from "../js/score.js";
import { windChillF } from "../js/sun.js";
import { hourKey, zonedParts, zonedTimeToUtc } from "../js/time.js";

const clear = {
  tempF: 58,
  pop: 0,
  precipIn: 0,
  snowIn: 0,
  windMph: 6,
  gustMph: 8,
  rain: false,
  snow: false,
  ice: false,
  text: "Clear",
};

function at(y, m, d, h, mi = 0) {
  return zonedTimeToUtc(y, m, d, h, mi);
}

function ctx(date, extra = {}) {
  const map = {};
  const base = extra.wx || clear;
  for (let i = -2; i < 8; i++) {
    map[hourKey(new Date(date.getTime() + i * 3600000))] = base;
  }
  return {
    now: date,
    academic,
    events: [],
    games: [],
    holidays: [
      { date: "2026-11-26", name: "Thanksgiving Day" },
      { date: "2026-12-25", name: "Christmas Day" },
    ],
    headlines: [],
    closures: [],
    alerts: [],
    aqi: 40,
    learning: EMPTY_LEARNING,
    shiftsN: 0,
    weatherLive: true,
    usualRangeMi: 18,
    weatherHours: map,
    ...extra,
    weatherHours: extra.weatherHours || map,
  };
}

test("Eastern Time conversion hits 7pm as midnight UTC", () => {
  const d = at(2026, 12, 11, 19, 0);
  assert.equal(d.toISOString(), "2026-12-12T00:00:00.000Z");
  const parts = zonedParts(d);
  assert.equal(parts.hour, 19);
  assert.equal(parts.dow, 5);
});

test("wind chill at 30F and 15 mph is about 19F", () => {
  const wc = windChillF(30, 15);
  assert.ok(Math.abs(wc - 19) < 0.4, `got ${wc}`);
  assert.equal(windChillF(60, 15), null);
});

test("Friday dinner in session beats a Tuesday afternoon", () => {
  const fri = scoreAt(at(2027, 1, 22, 19), ctx(at(2027, 1, 22, 19)));
  const tue = scoreAt(at(2027, 1, 26, 15), ctx(at(2027, 1, 26, 15)));
  assert.ok(fri.score > tue.score + 25, `${fri.score} vs ${tue.score}`);
  assert.equal(fri.band === "hot" || fri.band === "fire", true);
  assert.ok(tue.score < 50);
});

test("rain raises the score and ice blocks the ride", () => {
  const date = at(2027, 1, 22, 19);
  const dry = scoreAt(date, ctx(date));
  const rainWx = { ...clear, tempF: 40, pop: 80, precipIn: 0.08, rain: true, text: "Rain" };
  const wet = scoreAt(date, ctx(date, { wx: rainWx }));
  assert.ok(wet.score >= dry.score + 8, `${wet.score} vs ${dry.score}`);
  const iceWx = { ...rainWx, tempF: 30, ice: true, text: "Freezing rain" };
  const icy = scoreAt(date, ctx(date, { wx: iceWx }));
  assert.equal(icy.safety.level, "stop");
  assert.equal(icy.visual, "stop");
  assert.equal(icy.celebrate, false);
  assert.ok(icy.score >= 0 && icy.score <= 100);
});

test("winter break is softer than a normal Friday, and not zero", () => {
  const session = scoreAt(at(2027, 1, 22, 19), ctx(at(2027, 1, 22, 19)));
  const brk = scoreAt(at(2026, 12, 18, 19), ctx(at(2026, 12, 18, 19)));
  assert.ok(brk.score < session.score - 8, `${brk.score} vs ${session.score}`);
  assert.ok(brk.score > 20, `break still has the neighborhood: ${brk.score}`);
});

test("finals late night beats the same hour in the term", () => {
  const finals = scoreAt(at(2026, 12, 10, 23), ctx(at(2026, 12, 10, 23)));
  const term = scoreAt(at(2027, 1, 21, 23), ctx(at(2027, 1, 21, 23)));
  assert.ok(finals.score >= term.score + 5, `${finals.score} vs ${term.score}`);
  assert.match(finals.campusLabel, /finals|exams/i);
});

test("a Palestra letting-out is worth a real bump", () => {
  const date = at(2026, 12, 11, 19, 5);
  const event = {
    title: "Penn men's basketball",
    venue: "The Palestra",
    hint: "33rd & Walnut",
    weight: 1,
    allDay: false,
    start: at(2026, 12, 11, 17).toISOString(),
    end: at(2026, 12, 11, 19).toISOString(),
  };
  const withGame = scoreAt(date, ctx(date, { events: [event] }));
  const none = scoreAt(date, ctx(date));
  assert.ok(withGame.components.local >= 6);
  assert.ok(withGame.score > none.score);
});

test("an Eagles home game adds a citywide bump", () => {
  const date = at(2026, 12, 13, 13, 30);
  const game = {
    league: "nfl",
    name: "IND @ PHI",
    phiHome: true,
    start: at(2026, 12, 13, 13).toISOString(),
    end: at(2026, 12, 13, 16, 15).toISOString(),
  };
  const scored = scoreAt(date, ctx(date, { games: [game] }));
  assert.ok(scored.components.pro >= 5);
});

test("the 15th on a weekday is a payday and the day before is not", () => {
  const pay = scoreAt(at(2026, 4, 15, 12), ctx(at(2026, 4, 15, 12)));
  const before = scoreAt(at(2026, 4, 14, 12), ctx(at(2026, 4, 14, 12)));
  assert.equal(pay.components.payday, 4);
  assert.equal(before.components.payday, 0);
  assert.ok(pay.breakdown.some((row) => row.id === "payday" && row.points === 4));
});

test("Christmas dinner is weaker than a finals Friday", () => {
  const finals = scoreAt(at(2026, 12, 11, 18), ctx(at(2026, 12, 11, 18)));
  const xmas = scoreAt(at(2026, 12, 25, 18), ctx(at(2026, 12, 25, 18)));
  assert.ok(xmas.score < finals.score);
  assert.ok(xmas.components.holiday < 0);
});

test("missing weather does not invent a number", () => {
  const date = at(2027, 1, 22, 19);
  const scored = scoreAt(date, ctx(date, { weatherHours: {}, aqi: null }));
  assert.equal(scored.components.weather, 0);
  assert.equal(scored.weatherMissing, true);
  assert.equal(scored.safety.level, "unknown");
  assert.ok(Number.isFinite(scored.score));
});

test("breakdown adds up to the score", () => {
  const date = at(2026, 12, 11, 19, 5);
  const event = {
    title: "Penn men's basketball",
    venue: "The Palestra",
    hint: "33rd & Walnut",
    weight: 1,
    allDay: false,
    start: at(2026, 12, 11, 17).toISOString(),
    end: at(2026, 12, 11, 19).toISOString(),
  };
  const rainWx = { ...clear, tempF: 38, pop: 90, precipIn: 0.1, rain: true, text: "Rain" };
  const scored = scoreAt(date, ctx(date, { wx: rainWx, events: [event] }));
  const sum = scored.breakdown.reduce((s, row) => s + row.points, 0);
  assert.equal(sum, scored.score);
  assert.ok(scored.score >= 83, `expected a fire score, got ${scored.score}`);
  assert.equal(scored.celebrate, true);
});

test("weekday mornings follow the logged pay pattern", () => {
  const mon = baselinePoints(1, 9);
  const fri = baselinePoints(5, 9);
  const sat = baselinePoints(6, 9);
  assert.ok(mon < fri, `${mon} vs ${fri}`);
  assert.ok(sat > mon, `${sat} vs ${mon}`);
  assert.ok(baselinePoints(4, 12) < 62);
});

test("mild weather is not a penalty and a pleasant peak is not extra competition", () => {
  const nice = weatherDemand({ ...clear, tempF: 70, pop: 0 }, null);
  assert.ok(nice.points >= 0, nice.label);
  assert.equal(/easy walking/i.test(nice.label), false);
  const chilly = weatherDemand({ ...clear, tempF: 38, pop: 0 }, null);
  assert.equal(chilly.points, 0);
  const peak = competitionPoints({ ...clear, tempF: 70, pop: 0, rain: false, windMph: 6 }, 12);
  assert.ok(peak.points >= 0, `competition ${peak.points}`);
});

test("expected orders per hour track the logged delivery pace", () => {
  assert.ok(estOrdersPerHour(40) >= 2.4 && estOrdersPerHour(40) <= 2.8);
  assert.ok(estOrdersPerHour(52) >= 3.2 && estOrdersPerHour(52) <= 3.8);
  assert.ok(estOrdersPerHour(65) >= 4);
  assert.ok(estOrdersPerHour(70) > estOrdersPerHour(50));
  assert.ok(estOrdersPerHour(50) > estOrdersPerHour(20));
});

test("a nearby full closure does not change the score or the ride call", () => {
  const date = at(2026, 12, 10, 17, 3);
  const closure = {
    street: "LOCUST ST",
    full: true,
    distanceMi: 0.07,
    start: null,
    end: null,
  };
  const plain = scoreAt(date, ctx(date));
  const blocked = scoreAt(date, ctx(date, { closures: [closure] }));
  assert.equal(blocked.score, plain.score);
  assert.equal(blocked.safety.level, plain.safety.level);
  assert.equal(blocked.safety.level, "good");
  assert.match(plain.safety.label, /It's dark/);
  assert.doesNotMatch(`${blocked.safety.label} ${blocked.safety.notes.join(" ")}`, /closure|locust|lane/i);
});

test("daylight is part of the ride note and does not stop a clear afternoon", () => {
  const afternoon = scoreAt(at(2026, 12, 10, 14, 0), ctx(at(2026, 12, 10, 14, 0)));
  assert.equal(afternoon.safety.level, "good");
  assert.equal(afternoon.safety.label, "Fine for the scooter.");
  const evening = scoreAt(at(2026, 12, 10, 17, 3), ctx(at(2026, 12, 10, 17, 3)));
  assert.equal(evening.safety.level, "good");
  assert.match(evening.safety.label, /Fine for the scooter/);
  assert.match(evening.safety.label, /It's dark\. Use a light\./);
});

test("scores stay inside 0 to 100", () => {
  const date = at(2026, 12, 11, 19);
  const wild = {
    ...clear,
    tempF: 10,
    pop: 100,
    precipIn: 0.4,
    snowIn: 1,
    snow: true,
    ice: true,
    rain: true,
    windMph: 40,
    gustMph: 50,
    text: "Blizzard",
  };
  const scored = scoreAt(date, ctx(date, { wx: wild, aqi: 180 }));
  assert.ok(scored.score >= 0 && scored.score <= 100);
});
