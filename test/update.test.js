import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  FAIL_NOTE,
  NETWORK_TIMEOUT_MS,
  PREFS_CACHE,
  SCRIPT_FAIL_NOTE,
  SHELL,
  STALE_NOTE,
  STARTUP_WATCHDOG_MS,
  UNTOUCHED_STORAGE_KEYS,
  nextControllerState,
  refreshFeedback,
  requestAppUpdate,
  responsePlan,
  startupOutcome,
  startupPaint,
  strategyFor,
  within,
} from "../js/update.js";
import { zonedTimeToUtc } from "../js/time.js";

const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");

function strategyFromWorker() {
  const match = sw.match(/function strategyFor\([\s\S]*?\n\}/);
  assert.ok(match, "sw.js is missing strategyFor");
  return new Function(`${match[0]}; return strategyFor;`)();
}

const cases = [
  [{ pathname: "/walnut/js/app.js", mode: "same-origin" }, "network"],
  [{ pathname: "/walnut/js/update.js", mode: "same-origin" }, "network"],
  [{ pathname: "/walnut/css/app.css", mode: "same-origin" }, "network"],
  [{ pathname: "/walnut/index.html", mode: "same-origin" }, "network"],
  [{ pathname: "/walnut/", mode: "navigate" }, "network"],
  [{ pathname: "/walnut/data/snapshot.json", mode: "same-origin" }, "network"],
  [{ pathname: "/walnut/data/push-public.json", mode: "same-origin" }, "network"],
  [{ pathname: "/walnut/manifest.webmanifest", mode: "same-origin" }, "network"],
  [{ pathname: "/walnut/fonts/outfit.woff2", mode: "same-origin" }, "cache"],
  [{ pathname: "/walnut/icons/apple-touch-icon.png", mode: "same-origin" }, "cache"],
  [{ pathname: "/walnut/sw.js", search: "?demo=slow", mode: "same-origin" }, "bypass"],
  [{ pathname: "/walnut/walnut-prefs", mode: "same-origin" }, "bypass"],
  [{ pathname: "/walnut/js/app.js", sameOrigin: false }, "bypass"],
];

test("app code and the snapshot are fetched from the network when online", () => {
  for (const [input, expected] of cases) {
    assert.equal(strategyFor(input), expected, JSON.stringify(input));
  }
});

test("the service worker uses those same fetch rules", () => {
  const workerStrategy = strategyFromWorker();
  for (const [input, expected] of cases) {
    assert.equal(workerStrategy(input), expected, JSON.stringify(input));
  }
  assert.match(sw, new RegExp(SHELL));
  assert.match(sw, new RegExp(PREFS_CACHE));
  assert.match(sw, /await self\.skipWaiting\(\)/);
  assert.match(sw, /clients\.claim\(\)/);
  assert.match(sw, /SKIP_WAITING/);
  assert.doesNotMatch(sw, /walnut-shell-v3"/);
});

test("a new service worker reloads once, and the first install does not", () => {
  const first = nextControllerState({ hadController: false, reloading: false });
  assert.equal(first.reload, false);
  assert.equal(first.hadController, true);

  const update = nextControllerState(first);
  assert.equal(update.reload, true);
  assert.equal(update.reloading, true);

  const again = nextControllerState(update);
  assert.equal(again.reload, false);
  assert.equal(again.reloading, true);
});

test("refresh says Updated at the Eastern Time it finished", () => {
  const at = zonedTimeToUtc(2026, 12, 10, 11, 47);
  assert.equal(refreshFeedback(at), "Updated 11:47 AM");
});

test("an update check nudges a waiting worker and does not touch the saved log", () => {
  const messages = [];
  let updates = 0;
  const registration = {
    update() {
      updates += 1;
      return Promise.resolve();
    },
    waiting: {
      postMessage(body) {
        messages.push(body);
      },
    },
  };
  return requestAppUpdate(registration).then((result) => {
    assert.equal(updates, 1);
    assert.equal(result.nudged, true);
    assert.deepEqual(messages, [{ type: "SKIP_WAITING" }]);
    assert.deepEqual(UNTOUCHED_STORAGE_KEYS, ["walnut.v1", "walnut.push", "walnut.last"]);
  });
});

test("a missing registration is a no-op", async () => {
  const result = await requestAppUpdate(undefined);
  assert.deepEqual(result, { checked: false, nudged: false });
  const idle = await requestAppUpdate({ update() { return Promise.resolve(); } });
  assert.deepEqual(idle, { checked: true, nudged: false });
});

test("a hung startup fetch still shows the saved score", async () => {
  const started = Date.now();
  const hung = await within(new Promise(() => {}), 40);
  assert.equal(hung.timedOut, true);
  assert.equal(hung.value, undefined);
  assert.ok(Date.now() - started < 1000);

  const opening = startupPaint({ score: 34, verdict: "Okay", visual: "okay", at: "2026-12-15T13:07:00.000Z" });
  assert.equal(opening.kind, "saved");
  assert.equal(opening.status, "saved");
  assert.equal(opening.score, 34);
  assert.equal(opening.verdict, "Okay");
  assert.equal(startupPaint(null).kind, "message");
  assert.equal(startupPaint({ score: "nope" }).text, "Opening the forecast…");

  const held = startupOutcome({ live: false, snapshotOk: false, saved: true });
  assert.equal(held.paint, "saved");
  assert.equal(held.status, "saved");
  assert.equal(held.note, STALE_NOTE);

  const snap = startupOutcome({ live: false, snapshotOk: true, saved: true });
  assert.equal(snap.paint, "score");
  assert.equal(snap.status, "saved");
  assert.equal(snap.note, "");

  const live = startupOutcome({ live: true, snapshotOk: false, saved: false });
  assert.equal(live.paint, "score");
  assert.equal(live.status, "live");

  const empty = startupOutcome({ live: false, snapshotOk: false, saved: false });
  assert.equal(empty.paint, "message");
  assert.equal(empty.status, "offline");
  assert.equal(empty.note, FAIL_NOTE);
});

test("a finished fetch is not treated as a hang", async () => {
  const ok = await within(() => Promise.resolve({ publicKey: "abc" }), 1000);
  assert.equal(ok.timedOut, false);
  assert.equal(ok.value.publicKey, "abc");
  const bad = await within(() => Promise.reject(new Error("503")), 1000);
  assert.equal(bad.timedOut, false);
  assert.equal(bad.error.message, "503");
});

test("a stalled network response falls back to the stored copy", () => {
  assert.equal(responsePlan({ network: { ok: true }, cached: true, shell: true }), "cache");
  assert.equal(responsePlan({ network: { ok: true }, cached: true }), "network");
  assert.equal(responsePlan({ network: null, cached: true }), "cache");
  assert.equal(responsePlan({ network: { ok: false, status: 503 }, cached: true }), "cache");
  assert.equal(responsePlan({ network: { ok: false, status: 500 }, cached: false }), "network");
  assert.equal(responsePlan({ network: null, cached: false }), "offline");

  assert.equal(NETWORK_TIMEOUT_MS, 8000);
  assert.equal(SHELL, "walnut-shell-v31");
  const fn = sw.slice(sw.indexOf("async function networkFirst"), sw.indexOf("async function seedPreviousShell"));
  assert.match(fn, /fetchFresh\(request\)/);
  assert.doesNotMatch(fn, /fetch\(request\)/);
  assert.doesNotMatch(fn, /await cache\.put/);
  assert.match(fn, /shellRequest\(request\)/);
  assert.match(fn, /if \(fresh && fresh\.ok\)/);
  assert.ok(fn.indexOf("shellRequest(request)") < fn.indexOf("fetchFresh(request)"));
  assert.ok(fn.indexOf("if (fresh && fresh.ok)") < fn.lastIndexOf("if (cached)"));
  assert.match(sw, /cache:\s*"no-store"/);
  assert.match(sw, /new Error\("timeout"\)/);
  assert.match(sw, new RegExp(String(NETWORK_TIMEOUT_MS)));
  assert.match(sw, /seedPreviousShell/);
});

test("boot paints a stored score before it waits on the network", () => {
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const boot = app.slice(app.indexOf("async function boot"), app.lastIndexOf("\nboot();"));
  const live = boot.indexOf("const opening");
  const paint = boot.indexOf("paintOpening", live);
  const ready = boot.indexOf("__walnutReady = true", paint);
  const firstAwait = boot.indexOf("await ", live);
  assert.ok(live > 0 && paint > live && paint < firstAwait, "saved score is painted before the first await");
  assert.ok(ready > paint && ready < firstAwait);
  assert.match(boot, /startupPaint\(loadLast\(\)\)/);
  assert.match(boot, /within\(/);
  assert.doesNotMatch(boot, /cache:\s*"no-cache"/);
  assert.match(app, /state\.heldScore/);
  assert.match(app, /state\.bootFailed/);

  assert.ok(html.includes("walnut.last"));
  assert.ok(html.includes("Opening the forecast"));
  assert.ok(html.includes(String(STARTUP_WATCHDOG_MS)));
  assert.ok(html.includes(SCRIPT_FAIL_NOTE));
  assert.match(html, /<script type="module" src="\.\/js\/app\.js"><\/script>\s*<script>\s*\(function \(\) \{/);
});
