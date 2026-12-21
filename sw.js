const SHELL = "walnut-shell-v41";
const PREFS_CACHE = "walnut-prefs";
const NETWORK_TIMEOUT_MS = 8000;
const SHELL_PREFIX = "walnut-shell-";

function scopeUrl(path) {
  return new URL(path, self.registration.scope);
}

function strategyFor({ pathname, search = "", mode = "", sameOrigin = true }) {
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

const PRECACHE = [
  "./",
  "./index.html",
  "./css/app.css",
  "./manifest.webmanifest",
  "./icons/favicon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/icon-maskable-512.png",
  "./fonts/fraunces.woff2",
  "./fonts/fraunces-italic.woff2",
  "./fonts/outfit.woff2",
  "./data/snapshot.json",
  "./data/push-public.json",
  "./js/app.js",
  "./js/score.js",
  "./js/outlook.js",
  "./js/recommend.js",
  "./js/week-plan.js",
  "./js/goal-plan.js",
  "./js/order-plan.js",
  "./js/delivery.js",
  "./js/scooters.js",
  "./js/scooter-logos.js",
  "./js/learn.js",
  "./js/seeds.js",
  "./js/pulse.js",
  "./js/update.js",
  "./js/cvs.js",
  "./js/earn.js",
  "./js/insights.js",
  "./js/insights-data.js",
  "./js/insight-gate.js",
  "./js/dry.js",
  "./js/time.js",
  "./js/sun.js",
  "./js/util.js",
  "./js/academic.js",
  "./js/holidays.js",
  "./js/skips.js",
  "./js/sources.js",
  "./js/storage.js",
  "./js/events.js",
  "./js/ics.js",
  "./js/push-plan.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      // Copy the previous shell first so a stalled precache cannot skipWaiting into an empty cache.
      await Promise.race([
        seedPreviousShell(cache),
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
      await Promise.race([
        Promise.all(PRECACHE.map((url) => refreshPrecache(cache, url))),
        new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS + 4000)),
      ]);
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      const ready = await cache.match(scopeUrl("./js/app.js"));
      if (ready) {
        const keys = await caches.keys();
        await Promise.all(keys.filter((k) => k !== SHELL && k !== PREFS_CACHE).map((k) => caches.delete(k)));
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const plan = strategyFor({
    pathname: url.pathname,
    search: url.search,
    mode: event.request.mode,
    sameOrigin: url.origin === self.location.origin,
  });
  if (plan === "bypass") return;
  if (plan === "network") {
    event.respondWith(networkFirst(event, event.request));
    return;
  }
  event.respondWith(cacheFirst(event.request));
});

// iOS leaves fetch(event.request) pending forever on some no-cache and stalled
// requests. Fetch the URL with our own timeout, and never block the response on cache.put.
async function fetchFresh(request) {
  const url = typeof request === "string" ? request : request.url;
  const ctrl = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      ctrl.abort();
      reject(new Error("timeout"));
    }, NETWORK_TIMEOUT_MS);
  });
  try {
    return await Promise.race([
      fetch(url, {
        cache: "no-store",
        credentials: "same-origin",
        redirect: "follow",
        signal: ctrl.signal,
      }),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function shellRequest(request) {
  if (request.mode === "navigate") return true;
  const path = new URL(request.url).pathname;
  return (
    path.endsWith(".js") ||
    path.endsWith(".mjs") ||
    path.endsWith(".css") ||
    path.endsWith(".html") ||
    path.endsWith(".webmanifest") ||
    path.endsWith("/")
  );
}

async function openCache() {
  return Promise.race([
    caches.open(SHELL).catch(() => null),
    new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
  ]);
}

async function revalidate(cache, request) {
  try {
    const fresh = await fetchFresh(request);
    if (fresh && fresh.ok && cache) await cache.put(request, fresh.clone());
  } catch {
    /* keep the stored copy */
  }
}

async function networkFirst(event, request) {
  const cache = await openCache();
  const cached = (cache && (await cache.match(request))) || (await matchStored(request));
  // A stored script or page has to win immediately. Waiting on a stalled radio
  // here is what left the iPhone on the blank Checking shell.
  if (cached && shellRequest(request)) {
    event.waitUntil(revalidate(cache, request));
    return cached.clone();
  }
  let fresh = null;
  try {
    fresh = await fetchFresh(request);
  } catch {
    fresh = null;
  }
  if (fresh && fresh.ok) {
    if (cache) {
      try {
        const copy = fresh.clone();
        event.waitUntil(cache.put(request, copy).catch(() => {}));
      } catch {
        /* returning the body matters more than storing it */
      }
    }
    return fresh;
  }
  if (cached) return cached.clone();
  if (fresh) return fresh;
  if (request.mode === "navigate") {
    const shell = (await matchStored(scopeUrl("./index.html"))) || (await matchStored(scopeUrl("./")));
    if (shell) return shell;
  }
  return new Response("Offline. Open Walnut once online so the last score can be saved on this phone.", {
    status: 503,
    headers: { "Content-Type": "text/plain" },
  });
}

async function seedPreviousShell(cache) {
  try {
    const keys = await caches.keys();
    const previous = keys.filter((k) => k.startsWith(SHELL_PREFIX) && k !== SHELL);
    for (const name of previous) {
      const old = await caches.open(name);
      const reqs = await old.keys();
      await Promise.all(reqs.map(async (req) => {
        try {
          const res = await old.match(req);
          if (res) await cache.put(req, res.clone());
        } catch {
          /* skip a bad entry */
        }
      }));
    }
  } catch {
    /* install still calls skipWaiting */
  }
}

async function refreshPrecache(cache, url) {
  try {
    const href = scopeUrl(url).href;
    const res = await fetchFresh(href);
    if (res && res.ok) await cache.put(href, res);
  } catch {
    /* the seeded copy stays */
  }
}

async function matchStored(request) {
  try {
    const keys = await caches.keys();
    const names = [SHELL, ...keys.filter((k) => k.startsWith(SHELL_PREFIX) && k !== SHELL)];
    for (const name of names) {
      const cache = await caches.open(name);
      const hit = await cache.match(request);
      if (hit) return hit;
    }
  } catch {
    return null;
  }
  return null;
}

async function cacheFirst(request) {
  const cache = await caches.open(SHELL);
  const cached = await cache.match(request);
  if (cached) return cached;
  const fresh = await fetch(request);
  if (fresh.ok) await cache.put(request, fresh.clone());
  return fresh;
}

self.addEventListener("push", (event) => {
  event.waitUntil(onPush(event));
});

async function onPush(event) {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const score = Math.round(Number(data.score));
  if (Number.isFinite(score) && self.navigator?.setAppBadge) {
    try {
      await self.navigator.setAppBadge(score);
    } catch {
      /* badge needs permission on iOS */
    }
  }
  const prefs = await loadPrefs();
  if (prefs && data.type && prefs[typeKey(data.type)] === false) return;
  if (prefs && isQuietNow(prefs) && data.type !== "safety") return;
  await self.registration.showNotification(data.title || "Walnut", {
    body: data.body || (Number.isFinite(score) ? `Score ${score}` : ""),
    tag: "walnut",
    icon: scopeUrl("icons/icon-192.png").href,
    data: { url: "./" },
  });
}

function typeKey(type) {
  if (type === "high-score") return "highScore";
  return type;
}

async function loadPrefs() {
  try {
    const cache = await caches.open(PREFS_CACHE);
    const res = await cache.match(scopeUrl("walnut-prefs"));
    if (!res) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function isQuietNow(prefs) {
  if (!prefs.quietEnabled) return false;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const bag = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  let hour = Number(bag.hour);
  if (hour === 24) hour = 0;
  const now = hour * 60 + Number(bag.minute);
  const [sh, sm] = String(prefs.quietStart || "0:0").split(":").map(Number);
  const [eh, em] = String(prefs.quietEnd || "0:0").split(":").map(Number);
  const start = sh * 60 + sm;
  const end = eh * 60 + em;
  if (start === end) return false;
  if (start < end) return now >= start && now < end;
  return now >= start || now < end;
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) return client.focus();
      }
      return self.clients.openWindow(self.registration.scope);
    })
  );
});
