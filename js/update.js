import { formatUpdated } from "./time.js";

export const SHELL = "walnut-shell-v46";
export const PREFS_CACHE = "walnut-prefs";
export const REFRESH_STAMP = "walnut.refreshedAt";
export const NETWORK_TIMEOUT_MS = 8000;
export const STARTUP_WATCHDOG_MS = 12000;
export const OPENING_NOTE = "Opening the forecast…";
export const STALE_NOTE = "Couldn't refresh. The last score is still here.";
export const FAIL_NOTE = "Couldn't load the score. Tap refresh to try again.";
export const SCRIPT_FAIL_NOTE = "Couldn't load the score. Close Walnut and open it again.";

export const UNTOUCHED_STORAGE_KEYS = ["walnut.v1", "walnut.push", "walnut.last"];

export function strategyFor({ pathname, search = "", mode = "", sameOrigin = true }) {
  if (!sameOrigin) return "bypass";
  if (pathname.endsWith("/walnut-prefs") || pathname.endsWith("/__walnut_prefs")) return "bypass";
  if (search.includes("demo=")) return "bypass";
  if (mode === "navigate") return "network";
  if (
    pathname.endsWith(".js") ||
    pathname.endsWith(".mjs") ||
    pathname.endsWith(".css") ||
    pathname.endsWith(".webmanifest") ||
    pathname.endsWith(".html") ||
    pathname.endsWith("/")
  ) {
    return "network";
  }
  if (pathname.endsWith("/snapshot.json") || pathname.endsWith("/push-public.json")) return "network";
  return "cache";
}

export function nextControllerState(state) {
  const hadController = Boolean(state?.hadController);
  const reloading = Boolean(state?.reloading);
  if (!hadController) return { hadController: true, reloading: false, reload: false };
  if (reloading) return { hadController: true, reloading: true, reload: false };
  return { hadController: true, reloading: true, reload: true };
}

export function refreshFeedback(date) {
  return `Updated ${formatUpdated(date)}`;
}

export function savedScoreView(last) {
  const score = Number(last?.score);
  if (!Number.isFinite(score)) return null;
  return {
    score: Math.round(score),
    verdict: String(last.verdict || ""),
    visual: last.visual || "okay",
    at: last.at || "",
  };
}

/** What to put on screen before any network request. A hang must not leave the shell blank. */
export function startupPaint(last) {
  const saved = savedScoreView(last);
  if (!saved) return { kind: "message", status: "checking", text: OPENING_NOTE };
  return { kind: "saved", status: "saved", ...saved };
}

/**
 * How startup ends when the network succeeded, failed, or never settled.
 * paint "score" means recompute from live weather or the snapshot.
 * paint "saved" keeps the stored score. paint "message" is the empty-phone case.
 */
export function startupOutcome({ live = false, snapshotOk = false, saved = false } = {}) {
  if (live) return { status: "live", note: "", paint: "score" };
  if (snapshotOk) return { status: "saved", note: "", paint: "score" };
  if (saved) return { status: "saved", note: STALE_NOTE, paint: "saved" };
  return { status: "offline", note: FAIL_NOTE, paint: "message" };
}

/**
 * Network-first choice for one response. A timeout is a miss, not a reason to keep waiting.
 * A bad network response still loses to a stored copy.
 */
export function responsePlan({ network = null, cached = false, shell = false } = {}) {
  if (shell && cached) return "cache";
  if (network && network.ok) return "network";
  if (cached) return "cache";
  if (network) return "network";
  return "offline";
}

export function abortAfter(ms = NETWORK_TIMEOUT_MS) {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    try {
      return AbortSignal.timeout(ms);
    } catch {
      /* older engines */
    }
  }
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), ms);
  return ctrl.signal;
}

/** Settles even when `work` never resolves. That is the hung push-public / snapshot case. */
export async function within(work, ms = NETWORK_TIMEOUT_MS) {
  let timer;
  let settled = false;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      settled = true;
      resolve({ timedOut: true, value: undefined, error: null });
    }, ms);
  });
  const run = Promise.resolve()
    .then(() => (typeof work === "function" ? work() : work))
    .then(
      (value) => ({ timedOut: false, value, error: null }),
      (error) => ({ timedOut: false, value: undefined, error })
    );
  try {
    return await Promise.race([run, timeout]);
  } finally {
    if (!settled) clearTimeout(timer);
  }
}

export async function requestAppUpdate(registration) {
  if (!registration || typeof registration.update !== "function") return { checked: false, nudged: false };
  await registration.update();
  if (registration.waiting && typeof registration.waiting.postMessage === "function") {
    registration.waiting.postMessage({ type: "SKIP_WAITING" });
    return { checked: true, nudged: true };
  }
  return { checked: true, nudged: false };
}
