const SHELL = "walnut-shell-v3";

function scopeUrl(path) {
  return new URL(path, self.registration.scope);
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
  "./js/learn.js",
  "./js/seeds.js",
  "./js/pulse.js",
  "./js/time.js",
  "./js/sun.js",
  "./js/util.js",
  "./js/academic.js",
  "./js/sources.js",
  "./js/storage.js",
  "./js/events.js",
  "./js/ics.js",
  "./js/push-plan.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL).then(async (cache) => {
      await Promise.all(PRECACHE.map((url) => cache.add(scopeUrl(url).href).catch(() => null)));
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== "walnut-prefs").map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith("/walnut-prefs") || url.pathname.endsWith("/__walnut_prefs")) return;
  if (url.searchParams.has("demo")) return;
  if (event.request.mode === "navigate" || url.pathname.endsWith("/snapshot.json") || url.pathname.endsWith("/push-public.json")) {
    event.respondWith(networkFirst(event.request));
    return;
  }
  event.respondWith(cacheFirst(event.request));
});

async function networkFirst(request) {
  const cache = await caches.open(SHELL);
  try {
    const fresh = await fetch(request);
    if (fresh.ok) cache.put(request, fresh.clone());
    return fresh;
  } catch {
    const cached =
      (await cache.match(request)) ||
      (await cache.match(scopeUrl("./index.html"))) ||
      (await cache.match(scopeUrl("./")));
    if (cached) return cached;
    return new Response("Offline. Open Walnut once online so the last score can be saved on this phone.", {
      status: 503,
      headers: { "Content-Type": "text/plain" },
    });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(SHELL);
  const cached = await cache.match(request);
  if (cached) return cached;
  const fresh = await fetch(request);
  if (fresh.ok) cache.put(request, fresh.clone());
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
    const cache = await caches.open("walnut-prefs");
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
