import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { INSIGHTS } from "../js/insights-data.js";
import { insightView } from "../js/insights.js";
import { passesGate } from "../js/insight-gate.js";
import { daypart } from "../js/time.js";

const baked = JSON.parse(readFileSync(new URL("../data/insights.json", import.meta.url), "utf8"));
const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const clientSrc = readFileSync(new URL("../js/insights-data.js", import.meta.url), "utf8");

const rain = { tempF: 38, rain: true, pop: 90, windMph: 12, precipIn: 0.1 };
const coldDry = { tempF: 38, rain: false, pop: 0, windMph: 6, precipIn: 0 };
const mild = { tempF: 62, rain: false, pop: 0, windMph: 8, precipIn: 0 };

test("the baked cards are the only lines, and each one clears the gate", () => {
  assert.deepEqual(INSIGHTS.cards, baked.cards);
  assert.deepEqual(INSIGHTS.cards.map((c) => c.id), ["dinner", "weekday-morning", "late-morning-start"]);
  for (const card of INSIGHTS.cards) {
    assert.equal(passesGate(card), true, card.id);
    assert.equal(card.weather, undefined);
  }
  for (const entry of baked.audit) {
    if (!entry.shown) assert.equal(INSIGHTS.cards.some((c) => c.id === entry.id), false, entry.id);
  }
});

test("dinner and weekday-morning hours match the app's dayparts", () => {
  const dinner = INSIGHTS.cards.find((c) => c.id === "dinner");
  const morning = INSIGHTS.cards.find((c) => c.id === "weekday-morning");
  assert.ok(dinner.hours.every((h) => daypart(h) === "dinner"));
  assert.ok(morning.hours.every((h) => daypart(h) === "morning"));
  assert.deepEqual(morning.dow, [1, 2, 3, 4, 5]);
  assert.equal(dinner.dow, null);
});

test("Friday evening rain shows the dinner line, not a weather or $45 claim", () => {
  const rainy = insightView({ dow: 5, hour: 19, minute: 5 }, rain);
  const clear = insightView({ dow: 5, hour: 19, minute: 5 }, mild);
  assert.equal(rainy.id, "dinner");
  assert.equal(clear.headline, rainy.headline);
  assert.equal(clear.detail, rainy.detail);
  assert.match(rainy.headline, /Dinners run hotter/);
  assert.match(rainy.headline, /\$38\/dash hr/);
  assert.match(rainy.detail, /21 dashes/);
  assert.match(rainy.detail, /\$8 over/);
  assert.match(rainy.detail, /this hour is thin/);
  assert.doesNotMatch(rainy.detail, /waiting/);
  assert.doesNotMatch(`${rainy.headline} ${rainy.detail}`, /45|rain|cold|snow|wind|CVS|Supremo|best slot/i);
});

test("a cold dry weekday morning uses the morning line and does not mention the cold", () => {
  const early = insightView({ dow: 2, hour: 8, minute: 40 }, coldDry);
  assert.equal(early.id, "weekday-morning");
  assert.match(early.headline, /Weekday mornings run cooler/);
  assert.match(early.headline, /\$28\/dash hr/);
  assert.match(early.detail, /36 dashes/);
  assert.match(early.detail, /from more waiting/);
  assert.equal(early.thin, false);
  const late = insightView({ dow: 4, hour: 9, minute: 20 }, coldDry);
  assert.equal(late.id, "weekday-morning");
  assert.match(late.detail, /this hour is thin/);
  assert.doesNotMatch(late.detail, /waiting/);
  assert.doesNotMatch(`${early.headline} ${early.detail} ${late.detail}`, /cold|dry|rain|CVS|\$15/i);
});

test("ordinary hours and weekend mornings stay quiet", () => {
  assert.equal(insightView({ dow: 2, hour: 15 }, mild), null);
  assert.equal(insightView({ dow: 6, hour: 9 }, mild).id, "late-morning-start");
  assert.equal(insightView({ dow: 0, hour: 9 }, coldDry).id, "late-morning-start");
  assert.equal(insightView({ dow: 0, hour: 22 }, mild), null);
});

test("Sunday dinner uses the evening line, and 5pm is not called thin", () => {
  const view = insightView({ dow: 0, hour: 17 }, mild);
  assert.equal(view.id, "dinner");
  assert.equal(view.thin, false);
  assert.match(view.detail, /from less waiting/);
  assert.doesNotMatch(view.detail, /thin/);
});

test("a weather-specific card yields to the broader slice when the weather does not match", () => {
  const dinner = INSIGHTS.cards.find((c) => c.id === "dinner");
  const data = {
    cards: [
      dinner,
      {
        id: "cold-dinner",
        dow: null,
        hours: [17, 18, 19, 20],
        specificity: 4,
        weather: { cold: true, wet: false },
        headline: "Cold dry dinners",
        detail: "not enough to show",
        diff: 12,
        hourN: { 19: 1 },
      },
    ],
  };
  const rainy = insightView({ dow: 5, hour: 19 }, rain, data);
  assert.equal(rainy.id, "dinner");
  assert.match(rainy.detail, /this hour is thin/);
  const cold = insightView({ dow: 5, hour: 19 }, coldDry, data);
  assert.equal(cold.id, "cold-dinner");
});

test("the gate rejects a two-dash Friday and a borderline late start", () => {
  assert.equal(passesGate({ n: 2, diff: 12.36, p: 0.0565, pooledDiff: 13 }), false);
  assert.equal(passesGate({ n: 8, diff: -6.43, p: 0.0541, pooledDiff: -5.36 }), false);
  assert.equal(passesGate({ n: 24, diff: -3.73, p: 0.0611, pooledDiff: -3.73 }), false);
  assert.equal(INSIGHTS.cards.some((c) => /friday|cold|wet|wind|cvs|supremo/i.test(c.id)), false);
});

test("a blank active_min stays out of the active-hour average", () => {
  const csv = readFileSync(new URL("../data/playbook/dashes.csv", import.meta.url), "utf8").trim().split("\n");
  const morning = csv.find((line) => line.startsWith("2026-12-21,Mon,08:57,")).split(",");
  assert.equal(morning[5], "");
  assert.equal(morning[6], "63");
  assert.equal(baked.generatedFrom.dashes, 112);
  assert.equal(baked.baseline.n, 112);
  assert.equal(baked.baseline.activeN, 111);
  assert.ok(Number.isFinite(baked.baseline.activeHr));
  assert.ok(baked.baseline.activeHr > 20 && baked.baseline.activeHr < 80);
  assert.ok(Number.isFinite(baked.baseline.dashHr));
});

test("insights.json carries the rebuilt scoreFit for the dash log", () => {
  assert.equal(baked.generatedFrom.dashes, 112);
  assert.equal(baked.generatedFrom.last, "2026-12-23");
  assert.equal(baked.scoreFit.n, 112);
  assert.equal(INSIGHTS.scoreFit.n, 112);
  assert.ok(Number.isFinite(baked.scoreFit.intercept));
  assert.ok(Number.isFinite(baked.scoreFit.slope));
  assert.ok(baked.scoreFit.band > 0);
  assert.ok(baked.scoreFit.minScore <= baked.scoreFit.maxScore);
});

test("the glance screen renders one playbook line and nothing about roads or Indego", () => {
  assert.match(app, /insightHtml\(parts, cur\.wx\)/);
  assert.match(app, /class="playbook"/);
  assert.match(sw, /js\/insights-data\.js/);
  assert.doesNotMatch(clientSrc, /Indego|lane closure|Supremo|as low as|CVS/i);
  assert.doesNotMatch(app, /Indego/i);
});
