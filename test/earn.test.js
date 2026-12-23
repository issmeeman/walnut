import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  SCORE_FIT,
  applyScoreFit,
  currentScoreFit,
  dollars,
  estimatePay,
  historyCount,
  historySpan,
  payFromScore,
  payHours,
  resetScoreFit,
  scoredPay,
} from "../js/earn.js";
import { INSIGHTS } from "../js/insights-data.js";
import { zonedTimeToUtc } from "../js/time.js";

test("the built-in history is 113 dashes, Oct 12 to Dec 23", () => {
  assert.equal(historyCount(), 113);
  assert.deepEqual(historySpan(), { first: "2026-10-12", last: "2026-12-23" });
  const sunday = estimatePay(0, 8 * 60 + 59);
  assert.ok(sunday.dates.includes("2026-12-13"));
  const combined = ((23 + 32.9) / (104 + 86)) * 60;
  assert.ok(Math.abs(combined - 17.65) < 0.02, combined);
  const morning = estimatePay(4, 8 * 60 + 33);
  assert.equal(morning.dates.filter((date) => date === "2026-12-10").length, 2);
  const early = (23 / 104) * 60;
  assert.ok(Math.abs(morning.floor - early) < 0.05, morning.floor);
});

test("Thursday at 5:03 PM is near the 3–6 PM dash-time check", () => {
  const est = estimatePay(4, 17 * 60 + 3);
  assert.equal(est.ok, true);
  assert.equal(est.thin, false);
  assert.equal(dollars(est.perHour), "$36");
  assert.ok(est.perHour > 34 && est.perHour < 38, est.perHour);
  assert.ok(est.low >= 31 && est.low <= 35, est.low);
  assert.ok(est.high >= 40 && est.high <= 45, est.high);
  assert.ok(est.n >= 20 && est.n <= 32, est.n);
  assert.ok(est.sameDow >= 4, est.sameDow);
  assert.ok(est.dates.some((date) => date < "2026-11-09"));
  assert.ok(est.dates.some((date) => date >= "2026-11-09"));
});

test("a bad morning can land under the usual range", () => {
  const morning = estimatePay(4, 8 * 60 + 30);
  assert.equal(dollars(morning.perHour), "$30");
  assert.equal(dollars(morning.low), "$23");
  assert.equal(dollars(morning.high), "$34");
  assert.equal(dollars(morning.floor), "$13");
  assert.ok(morning.floor < morning.low);
  const evening = estimatePay(4, 17 * 60 + 3);
  assert.equal(dollars(evening.perHour), "$36");
  assert.ok(evening.floor < evening.low);
  assert.equal(evening.dates.includes("2026-12-10"), false);
});

test("the estimate moves through the day and the week", () => {
  const thuDinner = estimatePay(4, 19 * 60);
  const thuMorning = estimatePay(4, 9 * 60);
  const thuFive = estimatePay(4, 17 * 60 + 3);
  assert.ok(thuDinner.perHour > thuFive.perHour);
  assert.ok(thuFive.perHour > thuMorning.perHour);
  assert.ok(estimatePay(6, 9 * 60).perHour > estimatePay(1, 9 * 60).perHour);
  const late = estimatePay(2, 2 * 60);
  assert.equal(late.ok, false);
  assert.equal(late.thin, true);
  const thinEvening = estimatePay(4, 21 * 60 + 30);
  assert.equal(thinEvening.thin, true);
  assert.ok(thinEvening.high - thinEvening.low > 15);
});

test("upcoming hours follow the same estimate", () => {
  const hours = payHours(4, 17 * 60 + 3, 8);
  assert.equal(hours[0].minute, 17 * 60 + 3);
  assert.equal(hours[1].minute, 18 * 60);
  assert.equal(dollars(hours[1].perHour), "$40");
  assert.ok(hours[1].perHour + hours[0].perHour > 70);
});

test("a logged shift refines the pool and a repeat does not double-count", () => {
  const before = estimatePay(4, 17 * 60);
  const thursdays = [
    [2026, 12, 10],
    [2026, 12, 17],
    [2026, 12, 24],
    [2026, 12, 31],
    [2027, 1, 7],
    [2027, 1, 14],
    [2027, 1, 21],
    [2027, 1, 28],
  ];
  const shifts = thursdays.map(([y, m, d]) => {
    const start = zonedTimeToUtc(y, m, d, 17, 0);
    const end = zonedTimeToUtc(y, m, d, 18, 30);
    return { start: start.toISOString(), end: end.toISOString(), hours: 1.5, earnings: 150 };
  });
  const after = estimatePay(4, 17 * 60, shifts);
  assert.ok(after.n > before.n);
  assert.ok(after.perHour > before.perHour + 8, `${after.perHour} vs ${before.perHour}`);

  const start = zonedTimeToUtc(2026, 11, 19, 17, 9);
  const end = zonedTimeToUtc(2026, 11, 19, 18, 28);
  const replaced = estimatePay(4, 17 * 60, [
    { start: start.toISOString(), end: end.toISOString(), hours: 79 / 60, earnings: 53.25 },
  ]);
  assert.equal(replaced.n, before.n);

  const blank = estimatePay(4, 17 * 60, [
    { start: start.toISOString(), end: end.toISOString(), hours: 1.3, userScore: 40 },
  ]);
  assert.equal(blank.n, before.n);
  assert.equal(blank.perHour, before.perHour);
});

test("the phone UI and the refresh job do not surface lane closures", () => {
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const refresh = readFileSync(new URL("../scripts/refresh-snapshot.mjs", import.meta.url), "utf8");
  const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  assert.doesNotMatch(app, /lane closure/i);
  assert.doesNotMatch(app, /Closures/);
  assert.doesNotMatch(app, /cell streets/);
  assert.doesNotMatch(app, /cell cvs/);
  assert.match(app, /Per hour/);
  assert.match(app, /usually /);
  assert.doesNotMatch(app, /as low as/);
  assert.match(app, /from the score/);
  assert.match(app, /this hour \+/);
  assert.doesNotMatch(app, /payline/);
  assert.match(app, /Next 2 hr/);
  assert.doesNotMatch(refresh, /LaneClosure/);
  assert.doesNotMatch(refresh, /loadClosures/);
  assert.match(sw, /walnut-shell-v51/);
  assert.match(sw, /js\/earn\.js/);
});

test("the dollar figure comes from the score as a range about the fitted band either side", () => {
  const fit = currentScoreFit();
  const mid = payFromScore(50);
  assert.ok(Math.abs(mid.rawPerHour - (fit.intercept + fit.slope * 50)) < 1e-9);
  assert.ok(Math.abs(mid.perHour - mid.rawPerHour * 0.76) < 1e-9);
  assert.ok(Math.abs(mid.high - mid.perHour - fit.band * 0.76) < 1e-9);
  assert.ok(Math.abs(mid.perHour - mid.low - fit.band * 0.76) < 1e-9);
  assert.ok(payFromScore(70).perHour > payFromScore(45).perHour);
  assert.ok(payFromScore(5).perHour < payFromScore(fit.minScore).perHour);
  assert.ok(payFromScore(32).perHour > payFromScore(15).perHour);
  assert.equal(payFromScore(100).perHour, payFromScore(fit.maxScore).perHour);
  const est = estimatePay(4, 17 * 60 + 3);
  const scored = scoredPay(est, 68);
  assert.equal(scored.fromScore, true);
  assert.equal(scored.floor, null);
  assert.equal(scored.n, est.n);
  assert.equal(dollars(scored.perHour), dollars((fit.intercept + fit.slope * 68) * 0.76));
  const blank = estimatePay(2, 2 * 60);
  assert.equal(scoredPay(blank, 60).ok, false);
  assert.equal(scoredPay(est, null), est);
});

test("scoreFit from insights.json is applied on load", () => {
  const baked = JSON.parse(readFileSync(new URL("../data/insights.json", import.meta.url), "utf8"));
  assert.ok(baked.scoreFit);
  assert.deepEqual(INSIGHTS.scoreFit, baked.scoreFit);
  assert.equal(baked.generatedFrom.dashes, 113);
  assert.equal(baked.scoreFit.n, 113);
  const fit = currentScoreFit();
  assert.equal(fit.intercept, baked.scoreFit.intercept);
  assert.equal(fit.slope, baked.scoreFit.slope);
  assert.equal(fit.band, baked.scoreFit.band);
  assert.equal(fit.minScore, baked.scoreFit.minScore);
  assert.equal(fit.maxScore, baked.scoreFit.maxScore);
  assert.equal(fit.n, baked.scoreFit.n);
  const mid = payFromScore(50);
  assert.ok(Math.abs(mid.rawPerHour - (baked.scoreFit.intercept + baked.scoreFit.slope * 50)) < 1e-9);
  assert.ok(Math.abs(mid.perHour - mid.rawPerHour * 0.76) < 1e-9);
});

test("Slow and Okay scores pay about a quarter under the semester fit", () => {
  const okay = payFromScore(44);
  const slow = payFromScore(30);
  const good = payFromScore(60);
  const busy = payFromScore(75);
  assert.ok(okay.perHour >= 24 && okay.perHour <= 26, `okay ${okay.perHour}`);
  const fitNow = currentScoreFit();
  assert.ok(Math.abs(slow.perHour - (fitNow.intercept + fitNow.slope * 30) * 0.76) < 1e-6, `slow ${slow.perHour}`);
  assert.ok(payFromScore(5).perHour < payFromScore(15).perHour);
  assert.ok(payFromScore(32).perHour > payFromScore(15).perHour);
  assert.ok(fitNow.minScore <= 15);
  assert.ok(good.perHour >= 28 && good.perHour <= 31, `good ${good.perHour}`);
  assert.ok(busy.perHour >= 32.4 && busy.perHour <= 36, `busy ${busy.perHour}`);
  assert.ok(okay.perHour < okay.rawPerHour * 0.8);
  assert.ok(busy.perHour < busy.rawPerHour);
});

test("a custom scoreFit applies cleanly and bad input falls back", () => {
  const live = currentScoreFit();
  try {
    assert.equal(applyScoreFit({ intercept: 10, slope: 0.5, band: 4, minScore: 30, maxScore: 80, n: 12 }), true);
    const custom = payFromScore(40);
    assert.ok(Math.abs(custom.rawPerHour - 30) < 1e-9);
    assert.ok(Math.abs(custom.perHour - 30 * 0.76) < 1e-9);
    assert.ok(Math.abs(custom.high - custom.low - 8 * 0.76) < 1e-9);
    assert.ok(payFromScore(10).perHour < payFromScore(30).perHour);
    assert.equal(applyScoreFit(null), false);
    assert.equal(applyScoreFit({ intercept: "nope", slope: 0.4, band: 7, minScore: 34, maxScore: 90 }), false);
    assert.equal(applyScoreFit({ intercept: 10, slope: 0.5, band: 4, minScore: 90, maxScore: 30 }), false);
    assert.deepEqual(currentScoreFit(), { intercept: 10, slope: 0.5, band: 4, minScore: 30, maxScore: 80, n: 12 });
    resetScoreFit();
    assert.deepEqual(currentScoreFit(), { ...SCORE_FIT });
    const fallback = payFromScore(50);
    assert.ok(Math.abs(fallback.rawPerHour - (SCORE_FIT.intercept + SCORE_FIT.slope * 50)) < 1e-9);
    assert.ok(Math.abs(fallback.perHour - fallback.rawPerHour * 0.76) < 1e-9);
    assert.ok(Math.abs(fallback.high - fallback.perHour - SCORE_FIT.band * 0.76) < 1e-9);
  } finally {
    applyScoreFit(live);
  }
});
