import { formatUpdated } from "./time.js";

export const SHELL = "walnut-shell-v11";
export const PREFS_CACHE = "walnut-prefs";
export const REFRESH_STAMP = "walnut.refreshedAt";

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

export async function requestAppUpdate(registration) {
  if (!registration || typeof registration.update !== "function") return { checked: false, nudged: false };
  await registration.update();
  if (registration.waiting && typeof registration.waiting.postMessage === "function") {
    registration.waiting.postMessage({ type: "SKIP_WAITING" });
    return { checked: true, nudged: true };
  }
  return { checked: true, nudged: false };
}
