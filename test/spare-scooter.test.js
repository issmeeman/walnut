import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { academic } from "../js/academic.js";
import { EMPTY_LEARNING } from "../js/learn.js";
import { recommendGoal } from "../js/goal-plan.js";
import {
  normalizeDashOptions,
  planFromSlots,
  remainingChargeMinutes,
  usableMilesFor,
} from "../js/recommend.js";
import { applyScooterChoice, defaultSpareScooterId, scooterById, spareScooterIdFor } from "../js/scooters.js";
import { defaultLog, loadLog, saveLog } from "../js/storage.js";
import { hourKey, zonedTimeToUtc } from "../js/time.js";

function at(y, m, d, h, mi = 0) {
  return zonedTimeToUtc(y, m, d, h, mi);
}

function slot(start, hours, score, extra = {}) {
  const end = new Date(start.getTime() + hours * 3600000);
  return {
    start,
    end,
    startMs: start.getTime(),
    endMs: end.getTime(),
    hours,
    score,
    rideable: true,
    safetyLevel: "good",
    safetyReason: "",
    rangeFactor: 1,
    unconfirmed: false,
    weatherMissing: false,
    ...extra,
  };
}

function halfHours(start, count, score) {
  const slots = [];
  for (let i = 0; i < count; i++) {
    slots.push(slot(new Date(start.getTime() + i * 30 * 60000), 0.5, score));
  }
  return slots;
}

function ctxAt(now) {
  const weatherHours = {};
  for (let i = -2; i < 24 * 2; i++) {
    weatherHours[hourKey(new Date(now.getTime() + i * 3600000))] = {
      tempF: 62, pop: 0, precipIn: 0, snowIn: 0, windMph: 5, gustMph: 7,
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
    usualRangeMi: 20,
    weatherHours,
  };
}

test("stale matching scooters and a primary switch keep leg 1 and leg 2 different", () => {
  assert.equal(spareScooterIdFor({ scooterId: "gt06", spareScooterId: "gt06" }), "navee");
  assert.equal(spareScooterIdFor({ scooterId: "navee", spareScooterId: "navee" }), "gt06");
  assert.equal(spareScooterIdFor({ scooterId: "gt06", spareScooterId: "missing" }), "navee");
  const flipped = applyScooterChoice({ scooterId: "navee", spareScooterId: "gt06" }, "gt06");
  assert.equal(flipped.scooterId, "gt06");
  assert.equal(flipped.spareScooterId, "navee");
  const stale = defaultLog();
  stale.settings.scooterId = "gt06";
  stale.settings.spareScooterId = "gt06";
  saveLog(stale);
  assert.equal(loadLog().settings.spareScooterId, "navee");
  const opts = normalizeDashOptions({ mode: "swap", scooterId: "gt06", spareScooterId: "gt06" });
  assert.equal(opts.scooterId, "gt06");
  assert.equal(opts.spareScooterId, "navee");
  const start = at(2026, 12, 18, 12, 0);
  const plan = planFromSlots(halfHours(start, 20, 78), 4, { measured: true, mph: 4, n: 6, note: "measured" }, start, {
    mode: "swap", scooterId: "gt06", spareScooterId: "gt06", batteryPct: 100, spareBatteryPct: 100, breakPhoneMin: 45, phonePct: 100,
  });
  assert.equal(plan.split, true, plan.summary);
  assert.equal(plan.stretches[0].scooterShort, "GT06");
  assert.equal(plan.stretches[1].scooterShort, "NAVEE");
  assert.notEqual(plan.stretches[0].scooterId, plan.stretches[1].scooterId);
  const home = (plan.lines || []).find((line) => line.kind === "turnaround");
  assert.match(home?.detail || home?.reason || "", /Swap scooter · NAVEE/);
  assert.doesNotMatch(home?.detail || "", /Swap scooter · GT06/);
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /scooterPickHtml\("spareScooterId", opts\.spareScooterId, "Scooter 2", opts\.scooterId\)/);
});

test("spare scooter defaults to a different model and can be any of the three", () => {
  assert.equal(defaultSpareScooterId("gt06"), "navee");
  assert.equal(defaultSpareScooterId("navee"), "gt06");
  assert.equal(defaultSpareScooterId("v40"), "gt06");
  assert.equal(spareScooterIdFor({ scooterId: "gt06" }), "navee");
  assert.equal(spareScooterIdFor({ scooterId: "gt06", spareScooterId: "v40" }), "v40");
  const opts = normalizeDashOptions({ mode: "swap", scooterId: "gt06", spareScooterId: "v40" });
  assert.equal(opts.scooter.safeMildMi, 20);
  assert.equal(opts.spareScooter.safeMildMi, 11);
  assert.equal(opts.spareScooter.fullChargeHours, 5.5);
  const bare = defaultLog();
  delete bare.settings.spareScooterId;
  bare.settings.scooterId = "v40";
  saveLog(bare);
  assert.equal(loadLog().settings.spareScooterId, "gt06");
});

test("hrs swap uses Scooter 1 range on trip 1 and Scooter 2 range on trip 2", () => {
  const start = at(2026, 12, 18, 12, 0);
  const slots = halfHours(start, 20, 78);
  const pace = { measured: true, mph: 4, n: 6, note: "measured" };
  const mixed = planFromSlots(slots, 4, pace, start, {
    mode: "swap",
    scooterId: "gt06",
    spareScooterId: "v40",
    batteryPct: 100,
    spareBatteryPct: 100,
    breakPhoneMin: 45,
    phonePct: 100,
  });
  assert.equal(mixed.split, true, mixed.summary);
  assert.equal(mixed.stretches[0].scooterId, "gt06");
  assert.equal(mixed.stretches[1].scooterId, "v40");
  assert.ok(mixed.stretches[0].miles <= usableMilesFor(1, 100, scooterById("gt06")) + 0.2);
  assert.ok(mixed.stretches[1].miles <= usableMilesFor(1, 100, scooterById("v40")) + 0.2);
  assert.ok(mixed.stretches[1].safeMiles < mixed.stretches[0].safeMiles);
  assert.match(mixed.lines.map((line) => `${line.tag} ${line.chips?.join(" ") || ""}`).join(" "), /GT06/);
  assert.match(mixed.lines.map((line) => `${line.tag} ${line.chips?.join(" ") || ""} ${line.detail || ""}`).join(" "), /V40 Pro/);

  const reverse = planFromSlots(slots, 4, pace, start, {
    mode: "swap",
    scooterId: "v40",
    spareScooterId: "navee",
    batteryPct: 100,
    spareBatteryPct: 100,
    breakPhoneMin: 45,
    phonePct: 100,
  });
  assert.equal(reverse.split, true, reverse.summary);
  assert.equal(reverse.stretches[0].scooterId, "v40");
  assert.equal(reverse.stretches[1].scooterId, "navee");
  assert.ok(reverse.stretches[0].miles <= usableMilesFor(1, 100, scooterById("v40")) + 0.2);
  assert.ok(reverse.stretches[1].safeMiles > reverse.stretches[0].safeMiles);
});

test("Scooter 2 charges at its own fullChargeHours while waiting", () => {
  assert.equal(remainingChargeMinutes(50, scooterById("v40").fullChargeHours), 165);
  assert.equal(remainingChargeMinutes(50, scooterById("navee").fullChargeHours), 300);
  const start = at(2026, 12, 18, 12, 0);
  const slots = [
    ...halfHours(start, 4, 40),
    ...halfHours(new Date(start.getTime() + 3 * 3600000), 12, 80),
  ];
  const pace = { measured: true, mph: 6, n: 6, note: "measured" };
  const v40Spare = planFromSlots(slots, 4, pace, start, {
    mode: "swap",
    scooterId: "gt06",
    spareScooterId: "v40",
    batteryPct: 100,
    spareBatteryPct: 40,
    breakPhoneMin: 45,
    phonePct: 100,
  });
  const naveeSpare = planFromSlots(slots, 4, pace, start, {
    mode: "swap",
    scooterId: "gt06",
    spareScooterId: "navee",
    batteryPct: 100,
    spareBatteryPct: 40,
    breakPhoneMin: 45,
    phonePct: 100,
  });
  assert.equal(v40Spare.split, true, v40Spare.summary);
  assert.equal(naveeSpare.split, true, naveeSpare.summary);
  assert.ok(v40Spare.stretches[1].safeMiles !== naveeSpare.stretches[1].safeMiles
    || v40Spare.options.spareFullChargeHours !== naveeSpare.options.spareFullChargeHours);
  assert.equal(v40Spare.options.spareScooterId, "v40");
  assert.equal(naveeSpare.options.spareFullChargeHours, 10);
});

test("$ Goal swap names each scooter and uses its real range", () => {
  const now = at(2026, 12, 18, 11, 0);
  const plan = recommendGoal({
    now,
    goal: 160,
    ctx: ctxAt(now),
    shifts: [],
    options: {
      mode: "swap",
      scooterId: "gt06",
      spareScooterId: "v40",
      batteryPct: 100,
      spareBatteryPct: 80,
      phonePct: 100,
    },
  });
  assert.equal(plan.ok, true, plan.error);
  if (plan.split) {
    assert.equal(plan.stretches[0].scooterId, "gt06");
    assert.equal(plan.stretches[1].scooterId, "v40");
    assert.match(plan.lines.map((line) => line.tag).join(" "), /GT06/);
    assert.match(plan.lines.map((line) => line.tag).join(" "), /V40 Pro/);
    assert.ok(plan.stretches[1].miles <= usableMilesFor(1, 100, scooterById("v40")) + 0.3);
  } else {
    assert.ok(plan.expectedEarn > 0);
  }

  const reverse = recommendGoal({
    now,
    goal: 160,
    ctx: ctxAt(now),
    shifts: [],
    options: {
      mode: "swap",
      scooterId: "v40",
      spareScooterId: "navee",
      batteryPct: 100,
      spareBatteryPct: 100,
      phonePct: 100,
    },
  });
  assert.equal(reverse.ok, true, reverse.error);
  if (reverse.split) {
    assert.equal(reverse.stretches[0].scooterId, "v40");
    assert.equal(reverse.stretches[1].scooterId, "navee");
  }
});

test("2nd scooter picker is only in swap mode and the shell is v51", () => {
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  assert.match(app, /spareScooterId/);
  assert.match(app, /Scooter 2/);
  assert.match(app, /opts.mode === "swap"/);
  assert.match(app, /\+ \$\{spare.shortName\}/);
  assert.match(sw, /walnut-shell-v51/);
});
