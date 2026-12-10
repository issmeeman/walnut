import assert from "node:assert/strict";
import test from "node:test";
import { deriveLearning, earningsToScore, explainLearning, realizedFromShift } from "../js/learn.js";

function shift(partial) {
  return {
    weight: 1,
    bucket: "5-dinner",
    components: { baseline: 70, weather: 0, campus: 0, local: 0, pro: 0, holiday: 0, payday: 0, news: 0, competition: 0, hospital: 0, friction: 0 },
    ...partial,
  };
}

test("no shifts leaves the defaults alone", () => {
  const learned = deriveLearning([]);
  assert.equal(learned.n, 0);
  assert.equal(learned.globalOffset, 0);
  assert.deepEqual(learned.bucketBias, {});
  const text = explainLearning(learned).join(" ");
  assert.match(text, /Nothing in the log/);
});

test("one wild shift moves its slot and barely moves the weather scale", () => {
  const learned = deriveLearning([
    shift({
      components: { baseline: 50, weather: 10 },
      structural: 60,
      realized: 95,
    }),
  ]);
  const scale = learned.factorScale.weather;
  assert.ok(Math.abs(scale - 1) < 0.08, `scale ${scale}`);
  assert.ok((learned.bucketBias["5-dinner"] || 0) > 15, JSON.stringify(learned.bucketBias));
  assert.ok(Math.abs(learned.globalOffset) < 8);
});

test("repeated rainy misses turn the weather weight down", () => {
  const shifts = Array.from({ length: 10 }, () =>
    shift({
      components: { baseline: 60, weather: 10 },
      structural: 70,
      realized: 62,
      bucket: "2-dinner",
    })
  );
  const learned = deriveLearning(shifts);
  assert.ok(learned.factorScale.weather < 0.9, `scale ${learned.factorScale.weather}`);
  const text = explainLearning(learned).join(" ");
  assert.match(text, /Weather counts about/);
});

test("a repeated daypart bias shows up in plain language", () => {
  const shifts = Array.from({ length: 6 }, () =>
    shift({
      components: { baseline: 70 },
      structural: 70,
      realized: 80,
      bucket: "4-dinner",
    })
  );
  const learned = deriveLearning(shifts);
  assert.ok((learned.bucketBias["4-dinner"] || 0) >= 3, JSON.stringify(learned.bucketBias));
  assert.match(explainLearning(learned).join(" "), /Thursday dinner/);
});

test("earnings map and blended realized score stay in range", () => {
  assert.ok(earningsToScore(18) > earningsToScore(12));
  assert.ok(earningsToScore(32) > 80);
  const onlyScore = realizedFromShift({ hours: 4, userScore: 80 });
  assert.equal(onlyScore.value, 80);
  const both = realizedFromShift({ hours: 4, userScore: 80, earnings: 40 });
  assert.ok(both.value > 60 && both.value < 90);
  const none = realizedFromShift({ hours: 4 });
  assert.equal(none.weight, 0);
});
