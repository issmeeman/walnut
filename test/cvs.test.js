import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { academic } from "../js/academic.js";
import { CVS_PAY, CVS_STORES, cvsAssessment, cvsDoneLine, cvsPointsForTasks, expectedCvsTasks, inCvsWindow } from "../js/cvs.js";
import { EMPTY_LEARNING, assembleLearningShifts, deriveLearning, stretchesFrom } from "../js/learn.js";
import { scoreAt } from "../js/score.js";
import { SEED_OBSERVATIONS, builtinRecord, weatherForSeed } from "../js/seeds.js";
import { zonedParts, zonedTimeToUtc } from "../js/time.js";

const snap = JSON.parse(readFileSync(new URL("../data/snapshot.json", import.meta.url), "utf8"));

function at(y, m, d, h, mi = 0) {
  return zonedTimeToUtc(y, m, d, h, mi);
}

function context(date, extra = {}) {
  return {
    now: date,
    academic,
    events: snap.events,
    games: snap.games,
    holidays: snap.holidays,
    headlines: snap.headlines,
    closures: [],
    alerts: [],
    aqi: snap.aqi,
    learning: EMPTY_LEARNING,
    weatherLive: true,
    usualRangeMi: 18,
    weatherHours: snap.weatherHours,
    cvsLogs: [],
    ...extra,
  };
}

function seededLearning(date) {
  const bare = context(date);
  const builtins = SEED_OBSERVATIONS.map((seed) => {
    const hours = weatherForSeed(seed, snap.weatherHours);
    const scored = scoreAt(new Date(seed.at), { ...bare, weatherHours: hours, learning: EMPTY_LEARNING });
    return builtinRecord(seed, scored);
  });
  const assembled = assembleLearningShifts([], [], builtins);
  const learning = deriveLearning(assembled.rows);
  learning.seedActive = assembled.seedActive;
  learning.stretches = stretchesFrom(assembled.rows);
  return learning;
}

test("the CVS window is 9:00 through 9:50 only", () => {
  assert.equal(inCvsWindow(zonedParts(at(2026, 12, 10, 8, 59))), false);
  assert.equal(inCvsWindow(zonedParts(at(2026, 12, 10, 9, 0))), true);
  assert.equal(inCvsWindow(zonedParts(at(2026, 12, 10, 9, 30))), true);
  assert.equal(inCvsWindow(zonedParts(at(2026, 12, 10, 9, 50))), true);
  assert.equal(inCvsWindow(zonedParts(at(2026, 12, 10, 9, 51))), false);
  assert.equal(inCvsWindow(zonedParts(at(2026, 12, 10, 11, 20))), false);
});

test("with no log the prior is 2.5 tasks and about $22–$32", () => {
  assert.equal(expectedCvsTasks([]), 2.5);
  assert.equal(cvsPointsForTasks(2.5), 26);
  const offer = cvsAssessment(zonedParts(at(2026, 12, 10, 9, 30)), []);
  assert.equal(offer.lowPay, 22);
  assert.equal(offer.highPay, 32);
  assert.match(offer.line, /\$22–\$32/);
  assert.match(offer.detail, /your own report/i);
  assert.equal(cvsAssessment(zonedParts(at(2026, 12, 10, 11, 20)), []).points, 0);
});

test("logged mornings can pull the CVS estimate down", () => {
  const zeros = Array.from({ length: 4 }, (_, i) => ({ date: `2026-12-0${i + 1}`, count: 0 }));
  const tasks = expectedCvsTasks(zeros);
  assert.ok(tasks < 1.5, `tasks ${tasks}`);
  assert.ok(cvsPointsForTasks(tasks) < 20);
  const full = expectedCvsTasks([{ date: "2026-12-10", count: 3 }]);
  assert.ok(full > 2.5 && full < 2.7, `tasks ${full}`);
});

test("9:30 AM is lifted by CVS and 11:20 AM is not", () => {
  const morning = at(2026, 12, 10, 9, 30);
  const late = at(2026, 12, 10, 11, 20);
  const learning = seededLearning(late);
  const atNine = scoreAt(morning, context(morning, { learning }));
  const atEleven = scoreAt(late, context(late, { learning }));
  assert.ok(atNine.components.cvs >= 24, `cvs ${atNine.components.cvs}`);
  assert.equal(atEleven.components.cvs, 0);
  assert.ok(atNine.score >= 54 && atNine.score <= 70, `9:30 score ${atNine.score}`);
  assert.ok(atEleven.score <= 40, `11:20 score ${atEleven.score}`);
  assert.ok(atNine.score > atEleven.score + 20, `${atNine.score} vs ${atEleven.score}`);
  assert.equal(atNine.breakdown.find((row) => row.id === "cvs").points, atNine.components.cvs);
  assert.doesNotMatch(atNine.kicker, /CVS/);
  assert.doesNotMatch(atNine.why, /9:50/);
  assert.equal(atEleven.verdict === "Good", false);
  const sum = atNine.breakdown.reduce((total, row) => total + row.points, 0);
  assert.equal(sum, atNine.score);
});

test("CVS pay and store count stay at the reported prior", () => {
  assert.equal(CVS_PAY, 10.8);
  assert.equal(CVS_STORES, 3);
});

test("9:20 AM keeps the same CVS points and the screens do not remind", () => {
  for (const minute of [0, 20, 50]) {
    const when = at(2026, 12, 10, 9, minute);
    const scored = scoreAt(when, context(when));
    const offer = cvsAssessment(zonedParts(when), []);
    assert.equal(scored.components.cvs, offer.points);
    assert.equal(offer.points, 26);
    assert.equal(scored.breakdown.find((row) => row.id === "cvs").points, 26);
  }
  const after = at(2026, 12, 10, 9, 51);
  assert.equal(scoreAt(after, context(after)).components.cvs, 0);
  const before = at(2026, 12, 10, 8, 59);
  assert.equal(scoreAt(before, context(before)).components.cvs, 0);

  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const outlook = readFileSync(new URL("../js/outlook.js", import.meta.url), "utf8");
  assert.doesNotMatch(app, /cvs-box|CVS 9:00|Tasks today|Out for the CVS/);
  assert.doesNotMatch(outlook, /Out for the CVS/);
});

test("after 9:50 a short line says the CVS window is over, any day of the week", () => {
  assert.equal(cvsDoneLine(zonedParts(at(2026, 12, 10, 9, 50))), "");
  assert.equal(cvsDoneLine(zonedParts(at(2026, 12, 10, 8, 30))), "");
  assert.equal(cvsDoneLine(zonedParts(at(2026, 12, 10, 11, 0))), "");
  const thu = cvsDoneLine(zonedParts(at(2026, 12, 10, 9, 51)));
  assert.match(thu, /CVS window's over/);
  assert.match(thu, /\$20\/hr/);
  assert.match(cvsDoneLine(zonedParts(at(2026, 12, 10, 10, 30))), /\$20\/hr/);
  const sun = cvsDoneLine(zonedParts(at(2026, 12, 13, 10, 5)));
  assert.match(sun, /CVS window's over/);
  assert.match(sun, /\$28\/hr/);
  assert.match(cvsDoneLine(zonedParts(at(2026, 12, 12, 10, 5))), /\$28\/hr/);
  assert.ok(thu.length < 50, thu);
});
