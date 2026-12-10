import assert from "node:assert/strict";
import test from "node:test";
import { deriveLearning, earningsToScore, explainLearning, ordersToScore, realizedFromShift, resolveObservation } from "../js/learn.js";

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
  assert.ok(earningsToScore(33) > 45 && earningsToScore(33) < 60, `33/hr ${earningsToScore(33)}`);
  assert.ok(earningsToScore(55) > earningsToScore(33));
  const onlyScore = realizedFromShift({ hours: 4, userScore: 80 });
  assert.equal(onlyScore.value, 80);
  assert.equal(onlyScore.source, "rating");
  const both = realizedFromShift({ hours: 4, userScore: 80, earnings: 40 });
  assert.ok(both.value > 60 && both.value < 90);
  const none = realizedFromShift({ hours: 4 });
  assert.equal(none.weight, 0);
});

test("one earnings shift does not rewrite its slot, and a stale saved score is ignored", () => {
  const earned = resolveObservation({
    hours: 2,
    earnings: 66,
    bucket: "1-morning",
    components: { baseline: 40, weather: 8, campus: 0, competition: 0 },
    structural: 48,
    realized: 95,
    weight: 1,
  });
  assert.equal(earned.source, "earnings");
  assert.ok(earned.realized < 60, `realized ${earned.realized}`);
  const learned = deriveLearning([earned]);
  assert.ok(Math.abs(learned.bucketBias["1-morning"] || 0) < 4, JSON.stringify(learned.bucketBias));
  assert.ok((learned.bucketN["1-morning"] || 0) < 0.5);
  assert.equal(learned.globalOffset, 0);
  assert.ok(Math.abs((learned.factorScale.weather || 1) - 1) < 0.02);
  const text = explainLearning(learned).join(" ");
  assert.match(text, /quick rating/i);
  assert.doesNotMatch(text, /moves right away/);
});

test("logged pay sits beside a rating and does not take over its own slot", () => {
  const rated = shift({
    userScore: 30,
    realized: 30,
    structural: 62,
    bucket: "4-lunch",
    components: { baseline: 62 },
  });
  const paid = shift({
    hours: 2,
    earnings: 66,
    realized: 95,
    structural: 40,
    bucket: "2-afternoon",
    components: { baseline: 40 },
  });
  const learned = deriveLearning([rated, paid]);
  assert.ok((learned.bucketBias["4-lunch"] || 0) < -15, JSON.stringify(learned.bucketBias));
  assert.equal(learned.bucketBias["2-afternoon"] || 0, 0);
  const text = explainLearning(learned).join(" ");
  assert.match(text, /moves right away/);
  assert.match(text, /Pay you logged/);
});

test("a quick rating still moves its slot right away", () => {
  const learned = deriveLearning([
    shift({
      components: { baseline: 62, weather: 0 },
      structural: 62,
      realized: 30,
      userScore: 30,
      bucket: "4-lunch",
    }),
  ]);
  assert.ok((learned.bucketBias["4-lunch"] || 0) < -15, JSON.stringify(learned.bucketBias));
  assert.ok((learned.bucketN["4-lunch"] || 0) >= 0.5);
  assert.match(explainLearning(learned).join(" "), /moves right away/);
});

test("clear shifts do not count as evidence that the weather weight should move", () => {
  const rainy = shift({
    components: { baseline: 60, weather: 10 },
    structural: 70,
    realized: 50,
    bucket: "2-dinner",
  });
  const clear = shift({
    components: { baseline: 60, weather: 0 },
    structural: 60,
    realized: 60,
    bucket: "3-dinner",
  });
  const alone = deriveLearning([rainy]);
  const withClear = deriveLearning([rainy, ...Array.from({ length: 12 }, () => clear)]);
  assert.ok(
    Math.abs(withClear.factorScale.weather - alone.factorScale.weather) < 0.02,
    `${withClear.factorScale.weather} vs ${alone.factorScale.weather}`
  );
});

test("repeated pay in one slot can nudge it, and a short log cannot", () => {
  const row = () =>
    shift({
      hours: 2,
      earnings: 64,
      components: { baseline: 40 },
      structural: 40,
      realized: 95,
      bucket: "0-morning",
    });
  const few = deriveLearning(Array.from({ length: 4 }, row));
  assert.equal(few.bucketBias["0-morning"] || 0, 0);
  const many = deriveLearning(Array.from({ length: 24 }, row));
  assert.ok((many.bucketBias["0-morning"] || 0) >= 6, JSON.stringify(many.bucketBias));
  assert.ok((many.bucketN["0-morning"] || 0) < 0.5);
  assert.equal(many.payN, 24);
});

test("a normal delivery pace is not scored as on fire", () => {
  assert.ok(ordersToScore(3.3) > 45 && ordersToScore(3.3) < 60, `orders ${ordersToScore(3.3)}`);
  assert.ok(ordersToScore(2.5) < ordersToScore(3.3));
  assert.ok(ordersToScore(4.5) > ordersToScore(3.3));
  const onlyOrders = realizedFromShift({ hours: 2, orders: 7 });
  assert.equal(onlyOrders.source, "orders");
  assert.equal(onlyOrders.weight, 0.45);
  assert.ok(onlyOrders.value < 70, `value ${onlyOrders.value}`);
});
