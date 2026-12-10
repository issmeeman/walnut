import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { academic } from "../js/academic.js";
import { EMPTY_LEARNING, assembleLearningShifts, deriveLearning, explainLearning, stretchesFrom } from "../js/learn.js";
import { buildOutlook, confidenceFor } from "../js/outlook.js";
import { PULSE_CHOICES } from "../js/pulse.js";
import { scoreAt } from "../js/score.js";
import { SEED_ID, SEED_OBSERVATIONS, builtinRecord, weatherForSeed } from "../js/seeds.js";
import { mergeImport, defaultLog } from "../js/storage.js";
import { hourKey, zonedParts, zonedTimeToUtc } from "../js/time.js";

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
    closures: snap.closures,
    alerts: [],
    aqi: snap.aqi,
    learning: EMPTY_LEARNING,
    shiftsN: 0,
    weatherLive: true,
    usualRangeMi: 18,
    weatherHours: snap.weatherHours,
    ...extra,
  };
}

function withSeed(date, shifts = [], pulses = []) {
  const bare = context(date);
  const builtins = SEED_OBSERVATIONS.map((seed) => {
    const hours = weatherForSeed(seed, snap.weatherHours);
    const scored = scoreAt(new Date(seed.at), { ...bare, weatherHours: hours, learning: EMPTY_LEARNING });
    return builtinRecord(seed, scored);
  });
  const assembled = assembleLearningShifts(shifts, pulses, builtins);
  const learning = deriveLearning(assembled.rows);
  learning.seedActive = assembled.seedActive;
  learning.stretches = stretchesFrom(assembled.rows);
  return learning;
}

test("daytime finals add nothing and late finals still do", () => {
  const day = scoreAt(at(2026, 12, 10, 11, 20), context(at(2026, 12, 10, 11, 20)));
  const night = scoreAt(at(2026, 12, 10, 23), context(at(2026, 12, 10, 23)));
  assert.equal(day.components.campus, 0);
  assert.ok(night.components.campus >= 6, `late campus ${night.components.campus}`);
  assert.ok(night.score > day.score);
});

test("a bare Thursday lunch is not Good and does not say to head out", () => {
  const date = at(2026, 12, 10, 11, 20);
  const scored = scoreAt(date, context(date));
  assert.ok(scored.score < 50, `bare score ${scored.score}`);
  assert.notEqual(scored.verdict, "Good");
  assert.equal(scored.unconfirmed, true);
  assert.doesNotMatch(scored.kicker, /worth heading out/i);
  assert.match(scored.why, /haven't rated this Thursday lunch/);
  assert.match(scored.why, /usual Thursday lunch, today's weather, and the calendar/);
  assert.equal(scored.kicker, "Use this as a guide.");
  assert.doesNotMatch(scored.why, /throw the number|still counts|bare guess/i);
  assert.ok(scored.breakdown.some((row) => row.id === "unconfirmed" && row.label === "No rating yet"));
  assert.ok(scored.breakdown.some((row) => row.id === "unconfirmed" && row.points < 0));
  const sum = scored.breakdown.reduce((s, row) => s + row.points, 0);
  assert.equal(sum, scored.score);
});

test("the Dec 10 late-morning note pulls 11:20 toward 30", () => {
  const date = at(2026, 12, 10, 11, 20);
  const learning = withSeed(date);
  assert.equal(learning.seedActive, true);
  const scored = scoreAt(date, context(date, { learning }));
  assert.ok(scored.score >= 28 && scored.score <= 40, `seeded score ${scored.score}`);
  assert.ok(Math.abs(scored.score - 30) < Math.abs(scored.score - 66));
  assert.notEqual(scored.verdict, "Good");
  assert.equal(scored.components.campus, 0);
  assert.equal(scored.components.baseline, 56);
  assert.ok(scored.bucketPoints <= -15, `bucket ${scored.bucketPoints}`);
  const conf = confidenceFor({ learning, weatherLive: true }, 0, false, scored.bucket);
  assert.ok(conf < 0.4, `confidence ${conf}`);
  assert.ok(conf > 0.15, `confidence ${conf}`);
  const text = explainLearning(learning).join(" ");
  assert.match(text, /built-in note/i);
  assert.match(text, /Thursday lunch/);
});

test("Thursday outlook keeps lunch down and does not call the bare morning Good", () => {
  const date = at(2026, 12, 10, 11, 20);
  const learning = withSeed(date);
  const outlook = buildOutlook(date, context(date, { learning }), 13);
  const byHour = Object.fromEntries(outlook.hours.map((h) => [h.parts.hour, h]));
  assert.ok(byHour[11].score <= 40, `11 ${byHour[11].score}`);
  assert.ok(byHour[12].score < 55, `12 ${byHour[12].score}`);
  assert.ok(byHour[13].score < 50, `13 ${byHour[13].score}`);
  assert.equal(byHour[11].components.campus, 0);
  assert.ok(byHour[19].score > byHour[11].score + 20, `${byHour[19].score} vs ${byHour[11].score}`);
});

test("a same-slot quick rating replaces the built-in note", () => {
  const date = at(2026, 12, 10, 11, 20);
  const pulse = {
    id: "pulse-1",
    at: date.toISOString(),
    isoDate: "2026-12-10",
    bucket: "4-lunch",
    userScore: 90,
    choice: "slammed",
    components: { baseline: 62, hospital: 0, weather: 0, campus: 0, local: 0, pro: 0, holiday: 0, payday: 0, news: 0, competition: 0, friction: 0 },
    structural: 62,
    realized: 90,
    weight: 1,
  };
  const learning = withSeed(date, [], [pulse]);
  assert.equal(learning.seedActive, false);
  const scored = scoreAt(date, context(date, { learning }));
  assert.ok(scored.score > 70, `pulse score ${scored.score}`);
  assert.ok(!scored.breakdown.some((row) => /built-in note/i.test(row.detail)));
});

test("a shift that covers the note wins, and a later Thursday can sit beside it", () => {
  const date = at(2026, 12, 10, 11, 20);
  const shift = {
    id: "shift-1",
    start: at(2026, 12, 10, 10, 30).toISOString(),
    end: at(2026, 12, 10, 12, 30).toISOString(),
    bucket: "4-lunch",
    isoDate: "2026-12-10",
    userScore: 28,
    components: { baseline: 62, weather: 0, campus: 0 },
    structural: 62,
    realized: 28,
    weight: 1,
  };
  const covered = withSeed(date, [shift], []);
  assert.equal(covered.seedActive, false);
  assert.ok(!covered.stretches?.some((s) => s.builtin));

  const later = {
    ...shift,
    id: "shift-2",
    start: at(2026, 12, 17, 11).toISOString(),
    end: at(2026, 12, 17, 13).toISOString(),
    isoDate: "2026-12-17",
    userScore: 40,
    realized: 40,
  };
  const both = withSeed(date, [later], []);
  assert.equal(both.seedActive, true);
  assert.ok((both.bucketN["4-lunch"] || 0) >= 1.5);
});

test("quick rating choices stay inside the bands", () => {
  const scores = Object.fromEntries(PULSE_CHOICES.map((c) => [c.id, c.score]));
  assert.deepEqual(Object.keys(scores), ["dead", "slow", "okay", "busy", "slammed"]);
  assert.ok(scores.dead < 30);
  assert.equal(scores.slow, 30);
  assert.ok(scores.okay >= 30 && scores.okay < 50);
  assert.ok(scores.busy >= 68 && scores.busy < 88);
  assert.ok(scores.slammed >= 88);
});

test("import merges pulses and does not require them", () => {
  const log = defaultLog();
  log.pulses = [{ id: "p1", at: "2026-12-10T16:00:00.000Z", userScore: 30 }];
  const merged = mergeImport(log, {
    app: "walnut",
    shifts: [],
    pulses: [{ id: "p2", at: "2026-12-10T17:00:00.000Z", userScore: 70 }],
  });
  assert.equal(merged.pulses.length, 2);
  const legacy = mergeImport(defaultLog(), { app: "walnut", shifts: [] });
  assert.deepEqual(legacy.pulses, []);
  assert.equal(SEED_ID, "builtin-2026-12-10-thu-lunch");
  assert.ok(!merged.pulses.some((p) => p.id === SEED_ID));
});

test("empty confidence stays low even with live weather", () => {
  const date = at(2026, 12, 10, 11, 20);
  const bare = confidenceFor(context(date), 0, false, "4-lunch");
  assert.ok(bare < 0.2, `bare ${bare}`);
  const parts = zonedParts(date);
  assert.equal(parts.hour, 11);
  assert.equal(hourKey(date), "2026-12-10T11");
});
