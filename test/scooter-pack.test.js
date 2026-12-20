import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { scoreAt } from "../js/score.js";
import {
  applyScooterChoice,
  migrateRangeSettings,
  mildRangeFor,
  saveRangeOverride,
  scooterById,
  scooterSpecLine,
} from "../js/scooters.js";
import { defaultLog, loadLog, saveLog } from "../js/storage.js";
import { academic } from "../js/academic.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { hourKey, zonedTimeToUtc } from "../js/time.js";

const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");

function ctxFor(settings) {
  const now = zonedTimeToUtc(2026, 12, 20, 15, 0);
  const weatherHours = {};
  for (let i = -2; i < 8; i++) {
    weatherHours[hourKey(new Date(now.getTime() + i * 3600000))] = {
      tempF: 70, pop: 0, precipIn: 0, snowIn: 0, windMph: 4, gustMph: 6,
      rain: false, snow: false, ice: false, text: "Clear",
    };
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
    usualRangeMi: mildRangeFor(settings),
    weatherHours,
  };
}

test("scooter specs match the Dash Recommender packs", () => {
  assert.equal(scooterById("gt06").safeMildMi, 20);
  assert.equal(scooterById("gt06").fullChargeHours, 6.5);
  assert.equal(scooterById("navee").safeMildMi, 18);
  assert.equal(scooterById("navee").fullChargeHours, 10);
  assert.equal(scooterById("v40").safeMildMi, 11);
  assert.equal(scooterById("v40").fullChargeHours, 5.5);
  assert.equal(scooterSpecLine(scooterById("v40")), "5.5 hr full charge · 11 mi mild safe range");
  assert.equal(scooterSpecLine(scooterById("gt06")), "6.5 hr full charge · 20 mi mild safe range");
});

test("switching to 5th Wheel V40 Pro updates spec text and computed range", () => {
  const stale = { scooterId: "gt06", usualRangeMi: 25, rangeOverrides: {} };
  const migrated = migrateRangeSettings(stale);
  assert.equal(migrated.usualRangeMi, 20);
  const next = applyScooterChoice(migrated, "v40");
  assert.equal(next.scooterId, "v40");
  assert.equal(next.usualRangeMi, 11);
  assert.equal(scooterSpecLine(scooterById(next.scooterId)), "5.5 hr full charge · 11 mi mild safe range");

  const scored = scoreAt(zonedTimeToUtc(2026, 12, 20, 15, 0), ctxFor(next));
  assert.equal(scored.ride.usualRangeMi, 11);
  assert.ok(scored.ride.rangeMi <= 11);
  assert.ok(scored.ride.rangeMi >= 10, `range ${scored.ride.rangeMi} should stay near the 11-mile mild pack`);

  const custom = saveRangeOverride(next, 12);
  assert.equal(custom.usualRangeMi, 12);
  const back = applyScooterChoice(custom, "gt06");
  assert.equal(back.usualRangeMi, 20);
  const again = applyScooterChoice(back, "v40");
  assert.equal(again.usualRangeMi, 12);
});

test("legacy 25-mile pack does not stick after a scooter switch", () => {
  saveLog({
    ...defaultLog(),
    settings: { ...defaultLog().settings, scooterId: "gt06", usualRangeMi: 25, rangeOverrides: {} },
  });
  const loaded = loadLog();
  assert.equal(loaded.settings.usualRangeMi, 20);
  const switched = applyScooterChoice(loaded.settings, "v40");
  assert.equal(switched.usualRangeMi, 11);
});

test("Scooter tab PACK card uses the live scooter spec line and synced range", () => {
  assert.match(app, /scooterSpecLine/);
  assert.match(app, /data-scooter-spec/);
  assert.match(app, /applyScooterChoice/);
  assert.match(app, /mildRangeFor/);
  assert.match(app, /of \$\{mildRangeFor\(state\.log\.settings\)\} on a mild day/);
  assert.doesNotMatch(app, /chargeNote/);
  assert.doesNotMatch(app, /EOEOTWO lists 6 to 7 hours/);
  assert.match(app, /renderScooter\(\)/);
  assert.doesNotMatch(app, /hr full/);
  assert.match(app, /scooter-logos/);
});
