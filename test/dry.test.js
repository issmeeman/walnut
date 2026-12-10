import assert from "node:assert/strict";
import test from "node:test";
import {
  activeDryStretch,
  describeDry,
  isDryDismissed,
  DRY_STRETCHES,
} from "../js/dry.js";

test("winter break warns within two weeks and names both schools", () => {
  assert.equal(activeDryStretch("2026-12-03"), null);
  const coming = activeDryStretch("2026-12-10");
  assert.equal(coming.id, "winter-both-2026");
  const text = describeDry(coming, "2026-12-10");
  assert.equal(text.until, 8);
  assert.match(text.countdown, /8 days/);
  assert.match(text.save, /Start saving/);
  assert.match(text.reason, /December 18/);
  assert.match(text.reason, /January 3/);
  assert.match(text.reason, /Penn/);
  assert.match(text.reason, /Drexel/);
  assert.equal(text.level, "dead");
});

test("the warning stays up during the stretch and changes when Drexel returns", () => {
  const during = describeDry(activeDryStretch("2026-12-20"), "2026-12-20");
  assert.equal(during.id, "winter-both-2026");
  assert.equal(during.during, true);
  assert.match(during.save, /dead stretch/);
  const later = activeDryStretch("2027-01-10");
  assert.equal(later.id, "winter-penn-2027");
  assert.match(later.reason, /January 20/);
});

test("a dismissal lasts one day", () => {
  const stretch = DRY_STRETCHES[0];
  const dismissed = { id: stretch.id, on: "2026-12-10" };
  assert.equal(isDryDismissed(dismissed, stretch, "2026-12-10"), true);
  assert.equal(isDryDismissed(dismissed, stretch, "2026-12-11"), false);
  assert.equal(isDryDismissed(dismissed, DRY_STRETCHES[1], "2026-12-10"), false);
});

test("spring break and summer use the published dates", () => {
  assert.equal(activeDryStretch("2027-03-01").id, "penn-spring-2027");
  assert.equal(activeDryStretch("2027-03-10").id, "penn-spring-2027");
  assert.equal(activeDryStretch("2027-03-22").id, "drexel-spring-2027");
  assert.equal(activeDryStretch("2027-05-18").id, "penn-leaves-2027");
  assert.equal(activeDryStretch("2027-06-20").id, "summer-2027");
  assert.equal(activeDryStretch("2027-08-24").id, "summer-2027");
  assert.equal(activeDryStretch("2027-08-25"), null);
  const summer = DRY_STRETCHES.find((stretch) => stretch.id === "summer-2027");
  assert.match(summer.reason, /June 12/);
  assert.match(summer.reason, /August 23/);
  assert.match(summer.reason, /August 25/);
});
