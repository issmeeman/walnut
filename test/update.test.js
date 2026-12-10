import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  PREFS_CACHE,
  SHELL,
  UNTOUCHED_STORAGE_KEYS,
  nextControllerState,
  refreshFeedback,
  requestAppUpdate,
  strategyFor,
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
  assert.doesNotMatch(sw, /walnut-shell-v3/);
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
