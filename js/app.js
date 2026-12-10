import { academic } from "./academic.js";
import { cvsForecastLine, showCvsLogger } from "./cvs.js";
import { activeDryStretch, describeDry, isDryDismissed } from "./dry.js";
import { applyScoreboard } from "./events.js";
import { EMPTY_LEARNING, assembleLearningShifts, deriveLearning, explainLearning, realizedFromShift, stretchesFrom } from "./learn.js";
import { buildOutlook, scoreWindow } from "./outlook.js";
import { PULSE_CHOICES, pulseChoice } from "./pulse.js";
import { scoreAt } from "./score.js";
import { SEED_OBSERVATIONS, builtinRecord, weatherForSeed } from "./seeds.js";
import { fetchArchiveWeather, fetchLiveWeather, fetchScoreboard } from "./sources.js";
import { HOME, esc, signed } from "./util.js";
import { exportPayload, loadLast, loadLog, loadPushRecord, mergeImport, saveLast, saveLog, savePushRecord } from "./storage.js";
import { formatTime, formatUpdated, formatWhen, hourKey, zonedParts, zonedTimeToUtc } from "./time.js";
import { REFRESH_STAMP, nextControllerState, refreshFeedback, requestAppUpdate } from "./update.js";
import { sunTimes } from "./sun.js";

function appRoot() {
  return new URL("../", import.meta.url);
}

function appUrl(path) {
  return new URL(path, appRoot());
}

const params = new URLSearchParams(location.search);
const demo = params.get("demo");
const C = 2 * Math.PI * 78;

const state = {
  view: "now",
  clock: new Date(),
  snapshot: null,
  weather: null,
  games: null,
  outlook: null,
  log: loadLog(),
  learning: null,
  offline: false,
  usingSnapshotWeather: false,
  lookup: null,
  form: null,
  editing: null,
  formError: "",
  confirmDelete: null,
  sourcesOpen: false,
  pushPublic: "",
  pushRecord: loadPushRecord(),
  pushStatus: "",
  lastVisual: "",
  refreshing: false,
  refreshNote: "",
  registration: null,
};

const THEME = {
  fire: "#2a0c08",
  hot: "#241608",
  good: "#14180f",
  okay: "#10141a",
  slow: "#0c1016",
  stop: "#1a1012",
  rough: "#1a1210",
};

function clearWx(temp) {
  return { tempF: temp, pop: 0, precipIn: 0, snowIn: 0, windMph: 6, gustMph: 8, rain: false, snow: false, ice: false, text: "Clear" };
}

function fillHours(center, wx, span = 80) {
  const hours = {};
  for (let i = -4; i < span; i++) hours[hourKey(new Date(center.getTime() + i * 3600000))] = wx;
  return hours;
}

function demoContext() {
  if (demo === "cvs") {
    const clock = zonedTimeToUtc(2026, 12, 10, 9, 30);
    return {
      clock,
      ctx: baseContext(clock, fillHours(clock, clearWx(40)), { events: [], games: [], holidays: [] }),
    };
  }
  if (demo === "slow") {
    const clock = zonedTimeToUtc(2026, 12, 22, 15, 0);
    return {
      clock,
      ctx: baseContext(clock, fillHours(clock, clearWx(52)), { events: [], games: [], holidays: [] }),
    };
  }
  const clock = zonedTimeToUtc(2026, 12, 11, 19, 5);
  const wx = { tempF: 38, pop: 90, precipIn: 0.1, snowIn: 0, windMph: 12, gustMph: 18, rain: true, snow: false, ice: false, text: "Rain" };
  const hours = {};
  for (let i = -4; i < 80; i++) {
    const t = new Date(clock.getTime() + i * 3600000);
    const hour = zonedParts(t).hour;
    hours[hourKey(t)] = hour >= 16 && hour <= 22 ? wx : clearWx(46);
  }
  const events = [{
    title: "Penn men's basketball",
    venue: "The Palestra",
    hint: "33rd & Walnut",
    weight: 1,
    allDay: false,
    start: zonedTimeToUtc(2026, 12, 11, 17, 0).toISOString(),
    end: zonedTimeToUtc(2026, 12, 11, 19, 0).toISOString(),
  }];
  return { clock, ctx: baseContext(clock, hours, { events }) };
}

function baseContext(now, weatherHours, extra = {}) {
  const shifts = learnable(state.log.shifts);
  return {
    now,
    academic,
    events: extra.events || state.snapshot?.events || [],
    games: extra.games || state.games || state.snapshot?.games || [],
    holidays: extra.holidays || state.snapshot?.holidays || [],
    headlines: state.snapshot?.headlines || [],
    closures: state.snapshot?.closures || [],
    alerts: state.weather?.alerts || state.snapshot?.alerts || [],
    aqi: state.weather?.aqi ?? state.snapshot?.aqi ?? null,
    learning: state.learning || deriveLearning(shifts),
    shiftsN: state.log.shifts.length,
    weatherLive: demo ? true : Boolean(state.weather?.live) && !state.usingSnapshotWeather,
    snapshotStale: demo ? false : snapshotStale(),
    usualRangeMi: Number(state.log.settings.usualRangeMi) || 18,
    cvsLogs: state.log.cvs || [],
    weatherHours,
  };
}

function learnable(shifts) {
  return (shifts || []).map((s) => {
    const realized = realizedFromShift(s);
    return {
      ...s,
      realized: Number.isFinite(s.realized) ? s.realized : realized.value,
      weight: Number.isFinite(s.weight) ? s.weight : realized.weight,
    };
  });
}

function mergedWeather() {
  const hours = { ...(state.snapshot?.weatherHours || {}) };
  if (state.weather?.hours) Object.assign(hours, state.weather.hours);
  return hours;
}

function learningFrom(weatherHours) {
  const bare = {
    now: state.clock,
    academic,
    events: state.snapshot?.events || [],
    games: state.games || state.snapshot?.games || [],
    holidays: state.snapshot?.holidays || [],
    headlines: state.snapshot?.headlines || [],
    closures: state.snapshot?.closures || [],
    alerts: state.weather?.alerts || state.snapshot?.alerts || [],
    aqi: state.weather?.aqi ?? state.snapshot?.aqi ?? null,
    learning: EMPTY_LEARNING,
    usualRangeMi: Number(state.log.settings?.usualRangeMi) || 18,
    weatherHours,
  };
  const builtins = SEED_OBSERVATIONS.map((seed) => {
    const hours = weatherForSeed(seed, weatherHours);
    const scored = scoreAt(new Date(seed.at), { ...bare, weatherHours: hours, learning: EMPTY_LEARNING });
    return builtinRecord(seed, scored);
  });
  const assembled = assembleLearningShifts(learnable(state.log.shifts), learnable(state.log.pulses), builtins);
  const learning = deriveLearning(assembled.rows);
  learning.seedActive = assembled.seedActive;
  learning.stretches = stretchesFrom(assembled.rows);
  return learning;
}

function currentContext() {
  const hours = mergedWeather();
  state.learning = learningFrom(hours);
  return baseContext(state.clock, hours);
}

function snapshotStale() {
  const t = Date.parse(state.snapshot?.generatedAt || "");
  if (!Number.isFinite(t)) return true;
  return Date.now() - t > 36 * 3600000;
}

function recompute() {
  const ctx = demo ? demoContext().ctx : currentContext();
  if (demo) state.clock = demoContext().clock;
  state.outlook = buildOutlook(state.clock, ctx, 24 * 7);
  state.outlook.current.confidence = state.outlook.hours[0].confidence;
  paint();
  if (!demo) {
    saveLast({
      score: state.outlook.current.score,
      verdict: state.outlook.current.verdict,
      why: state.outlook.current.why,
      visual: state.outlook.current.visual,
      at: state.outlook.current.at,
      comparison: state.outlook.current.comparison,
    });
    const score = state.outlook.current.score;
    document.title = "Walnut";
    drawFavicon(score, state.outlook.current.visual);
    setBadge(score);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = THEME[state.outlook.current.visual] || "#100c09";
  } else {
    document.title = "Walnut";
  }
}

function paint() {
  const cur = state.outlook?.current;
  if (cur) {
    document.body.dataset.visual = cur.visual;
    if ((cur.visual === "fire" || cur.visual === "hot") && state.lastVisual !== cur.visual) {
      queueMicrotask(() => document.querySelector(".hero")?.classList.add("bursting"));
    }
    state.lastVisual = cur.visual;
  }
  const typing = document.activeElement && ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName);
  const active = typing ? document.activeElement.closest("[data-view-root]")?.dataset.viewRoot : null;
  renderNow();
  if (active !== "hours") renderHours();
  if (active !== "scooter") renderScooter();
  if (active !== "log") renderLog();
  showView();
  renderStatus();
  const ring = document.querySelector(".value");
  if (ring && cur) {
    ring.style.strokeDasharray = `${C}`;
    ring.style.strokeDashoffset = `${C}`;
    requestAnimationFrame(() => {
      ring.style.strokeDashoffset = `${C * (1 - cur.score / 100)}`;
    });
  }
}

function showView() {
  for (const name of ["now", "hours", "scooter", "log"]) {
    const el = document.getElementById(`view-${name}`);
    if (el) el.hidden = state.view !== name;
  }
  document.querySelectorAll(".tabs button").forEach((btn) => {
    btn.classList.toggle("on", btn.dataset.view === state.view);
  });
}

function renderStatus() {
  const label = document.getElementById("status-label");
  const dot = document.getElementById("live-dot");
  if (!label || !dot) return;
  dot.className = "dot";
  const refreshBtn = document.querySelector(".refresh");
  if (refreshBtn) refreshBtn.classList.toggle("busy", state.refreshing);
  const note = document.getElementById("refresh-note");
  if (note) {
    note.textContent = state.refreshNote || "";
    note.hidden = !state.refreshNote;
  }
  if (demo) {
    label.textContent = "Preview";
    return;
  }
  if (state.weather?.live) {
    label.textContent = "Live";
    dot.classList.add("on");
  } else if (state.snapshot?.weatherHours && Object.keys(state.snapshot.weatherHours).length) {
    label.textContent = "Saved";
    dot.classList.add("snap");
  } else if (state.offline) {
    label.textContent = "Offline";
    dot.classList.add("off");
  } else {
    label.textContent = "Checking";
  }
}

function renderNow() {
  const root = document.getElementById("view-now");
  const cur = state.outlook?.current;
  if (!cur) {
    const last = loadLast();
    root.innerHTML = last
      ? `<p class="kicker">${esc(last.verdict)}</p><p class="why">${esc(last.why)}</p><p class="fine">Offline. Last score ${esc(String(last.score))} from ${esc(formatWhen(new Date(last.at)))}.</p>`
      : `<p class="why">Pulling the live forecast…</p>`;
    return;
  }
  const hours = state.outlook.hours.slice(0, 12);
  const conf = Math.round((cur.confidence || 0) * 100);
  const embers = Array.from({ length: 6 }, () => `<i class="ember"></i>`).join("");
  root.innerHTML = `
    ${dryHtml()}
    <section class="panel score-panel">
    <h2 class="section-title">Right now</h2>
    <div class="hero" aria-label="Score ${cur.score} out of 100, ${esc(cur.verdict)}">
      ${embers}
      <svg class="gauge" viewBox="0 0 200 200" aria-hidden="true">
        <defs>
          <linearGradient id="gaugeGrad" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stop-color="${visualColor(cur.visual, 0)}"/>
            <stop offset="100%" stop-color="${visualColor(cur.visual, 1)}"/>
          </linearGradient>
        </defs>
        <circle class="track" cx="100" cy="100" r="78"></circle>
        <circle class="value" cx="100" cy="100" r="78"></circle>
      </svg>
      <div class="readout">
        <div class="score">${cur.score}</div>
        <div class="outof">/100</div>
        <div class="verdict">${esc(cur.verdict)}</div>
      </div>
    </div>
    <p class="kicker">${esc(cur.kicker)}</p>
    <p class="why">${esc(cur.why)}</p>
    <div class="pill"><span>${esc(cur.comparison)}</span></div>
    </section>
    ${cvsHtml(cur)}
    ${pulseHtml(cur)}
    <section class="panel call ${esc(state.outlook.go.action)}">
      <h2 class="section-title">What to do</h2>
      <p class="call-title">${esc(state.outlook.go.title)}</p>
      <p>${esc(state.outlook.go.detail || "")}</p>
    </section>
    ${headsHtml(state.outlook.headsUps)}
    <section class="panel">
      <h2 class="section-title">Next hours</h2>
      <div class="chart mini">${hours.map((h) => barHtml(h)).join("")}</div>
    </section>
    <section class="panel">
      <h2 class="section-title">Confidence</h2>
      <div class="conf">
        <div class="conf-row"><span>Confidence ${conf}%</span><span>${esc(formatUpdated(state.clock))}</span></div>
        <div class="conf-bar"><span style="width:${conf}%"></span></div>
        <p class="tiny">${esc(confidenceNote(cur))}</p>
      </div>
      ${badgeHtml()}
    </section>
    <section class="panel">
      <h2 class="section-title">What went into this</h2>
      <div class="factors">${cur.breakdown.map(factorHtml).join("")}</div>
      <p class="fine">An estimate from public weather, calendars, and schedules. Not DoorDash’s own demand. Checked every minute. Weather is polled about every 2 minutes.</p>
    </section>
  `;
}

function currentDry() {
  const iso = zonedParts(state.clock).isoDate;
  const stretch = activeDryStretch(iso);
  if (!stretch || isDryDismissed(state.log.settings?.dryDismissed, stretch, iso)) return null;
  return describeDry(stretch, iso);
}

function dryHtml() {
  const dry = currentDry();
  if (!dry) return "";
  return `<section class="panel dry ${esc(dry.level)}" aria-label="${esc(dry.title)}">
    <p class="dry-kicker">${esc(dry.save)}</p>
    <h2>${esc(dry.title)}</h2>
    <p class="dry-when">${esc(dry.countdown)} ${esc(dry.dates)}.</p>
    <p>${esc(dry.reason)}</p>
    <button class="ghost" type="button" data-action="dismiss-dry" data-id="${esc(dry.id)}">Hide until tomorrow</button>
  </section>`;
}

function cvsHtml(cur) {
  const offer = cur.cvs;
  const logger = showCvsLogger(cur.parts);
  if (!offer?.active && !logger) return "";
  const today = cur.parts.isoDate;
  const saved = (state.log.cvs || []).find((row) => row.date === today);
  const buttons = [0, 1, 2, 3]
    .map((count) => {
      const on = saved?.count === count;
      return `<button type="button" class="cvs-btn${on ? " on" : ""}" data-action="cvs" data-count="${count}" aria-pressed="${on ? "true" : "false"}">${count}</button>`;
    })
    .join("");
  return `<section class="panel cvs" aria-label="CVS scans">
    <h2>CVS scans</h2>
    ${offer?.active ? `<p class="cvs-pay">${esc(offer.line)}</p><p>${esc(offer.detail)}</p>` : `<p>The 9:00–9:50 window is over. The score no longer includes those tasks.</p>`}
    ${logger ? `<div class="cvs-log"><span>How many today?</span><div class="cvs-row">${buttons}</div></div>` : ""}
  </section>`;
}

function pulseHtml(cur) {
  const current = activePulse(cur);
  const buttons = PULSE_CHOICES.map((choice) => {
    const on = current?.choice === choice.id;
    return `<button type="button" class="pulse-btn${on ? " on" : ""}" data-action="pulse" data-choice="${choice.id}" aria-pressed="${on ? "true" : "false"}">${choice.label}</button>`;
  }).join("");
  const saved = current
    ? `<p class="tiny">Saved ${esc(current.label || "")} · ${Math.round(current.userScore)} for this ${(cur.bucket || "").split("-")[1] || "slot"}.</p>`
    : `<p class="tiny">One tap. Saved on this phone, and this stretch moves.</p>`;
  return `<section class="panel pulse" aria-label="How is it right now">
    <h2>How is it right now?</h2>
    <div class="pulse-row">${buttons}</div>
    ${saved}
  </section>`;
}

function activePulse(cur) {
  const matches = (state.log.pulses || []).filter((p) => p.isoDate === cur.parts.isoDate && p.bucket === cur.bucket);
  matches.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return matches[0] || null;
}

function confidenceNote(cur) {
  const bucketN = state.learning?.bucketN?.[cur.bucket] || 0;
  if (state.learning?.seedActive && cur.bucket === "4-lunch" && bucketN < 1.5) {
    return "Built-in note for this slot. Still no live DoorDash orders.";
  }
  if (bucketN >= 0.5) return "A rating covers this slot. Still no live DoorDash orders.";
  return "No live orders, and nothing saved for this slot.";
}

function badgeHtml() {
  if (typeof navigator === "undefined" || !("setAppBadge" in navigator) || typeof Notification === "undefined") return "";
  if (Notification.permission === "granted") return "";
  if (Notification.permission === "denied") return `<p class="fine">The icon badge is off in Settings.</p>`;
  return `<button class="ghost badge-btn" type="button" data-action="badge">Show the score on the icon</button>`;
}

function hoursCvsNote() {
  const hit = (state.outlook?.hours || []).some((hour) => (hour.components?.cvs || 0) > 0);
  if (!hit) return "";
  return `<section class="panel"><h2 class="section-title">CVS mornings</h2><p>${esc(cvsForecastLine(state.log.cvs))}</p></section>`;
}

function hoursDryNote() {
  const iso = zonedParts(state.clock).isoDate;
  const stretch = activeDryStretch(iso);
  if (!stretch) return "";
  const dry = describeDry(stretch, iso);
  return `<section class="panel"><h2 class="section-title">${esc(dry.title)}</h2><p>${esc(dry.countdown)} ${esc(dry.dates)}. ${esc(dry.reason)}</p></section>`;
}

function headsHtml(items) {
  if (!items?.length) return "";
  return `<section class="panel"><h2 class="section-title">Heads up</h2><div class="heads">${items.map((h) => `<article class="note"><strong>${esc(h.title)}</strong><p>${esc(h.detail)}</p></article>`).join("")}</div></section>`;
}

function barHtml(h) {
  const on = state.lookup?.anchor === h.at ? " on" : "";
  return `<button type="button" class="bar${on}" data-action="bar" data-iso="${esc(h.at)}" data-band="${esc(h.band)}" style="--h:${h.score}"><i></i><em>${esc(formatTime(new Date(h.at)).replace(":00", "").replace(" ", ""))}</em></button>`;
}

function factorHtml(row) {
  const cls = row.points > 0 ? "up" : "down";
  return `<details class="factor"><summary><b class="${cls}">${esc(signed(row.points))}</b><span>${esc(row.label)}</span></summary><p>${esc(row.detail || "")}</p></details>`;
}

function renderHours() {
  const root = document.getElementById("view-hours");
  if (!state.outlook) {
    root.innerHTML = "";
    return;
  }
  if (!state.lookup) state.lookup = defaultLookup(state.clock);
  const result = state.lookup.result;
  const windows = state.outlook.windows || [];
  const light = state.outlook.underserved || [];
  const days = state.outlook.days || [];
  root.innerHTML = `
    ${hoursCvsNote()}
    ${hoursDryNote()}
    <section class="panel">
    <h2 class="section-title">Check a window</h2>
    <form class="form" id="lookup-form">
      <label>Date<input type="date" data-lookup="date" value="${esc(state.lookup.date)}"></label>
      <div class="row">
        <label>Start<input type="time" data-lookup="start" value="${esc(state.lookup.start)}"></label>
        <label>End<input type="time" data-lookup="end" value="${esc(state.lookup.end)}"></label>
      </div>
      <button class="primary" type="button" data-action="lookup">See this window</button>
      ${state.lookup.error ? `<p class="err">${esc(state.lookup.error)}</p>` : ""}
    </form>
    </section>
    ${result ? lookupHtml(result) : ""}
    <section class="panel">
    <h2 class="section-title">Best blocks</h2>
    ${windows.length ? windows.map((w) => `<article class="window"><strong>${esc(w.label)} · ${w.avg}</strong><p>${esc(w.verdict)} · ${w.hours} hours</p></article>`).join("") : `<p class="why">No strong block in the next two days.</p>`}
    </section>
    ${light.length ? `<section class="panel"><h2 class="section-title">Lighter competition</h2>${light.map((w) => `<article class="note"><strong>${esc(w.label)} · about ${w.avg}</strong><p>${esc(w.detail)}</p></article>`).join("")}</section>` : ""}
    <section class="panel">
    <h2 class="section-title">48 hours</h2>
    <div class="chart" id="hour-chart">${state.outlook.hours.slice(0, 48).map((h) => barHtml(h)).join("")}</div>
    </section>
    <section class="panel">
    <h2 class="section-title">Coming days</h2>
    <div class="days">${days.map((d) => `<article class="card day"><span>${esc(d.label)}</span><b>${d.peak}</b><p>${esc(d.hourLabel)}${d.calendarOnly ? " · calendar only" : ""} · ${Math.round(d.confidence * 100)}%</p></article>`).join("")}</div>
    </section>
    ${upcomingHtml()}
    ${cityDeskHtml()}
  `;
}

function lookupHtml(result) {
  const pct = Math.round(result.confidence * 100);
  const lead = result.leadHours > 1 ? `${Math.round(result.leadHours)} hours out` : "close in";
  const range = `About ${result.score}, give or take ${result.uncertainty}.`;
  let honesty = `${pct}% confidence, ${lead}.`;
  if (result.calendarOnly) honesty += " No hourly weather this far out. This is the usual pattern plus the calendar.";
  else if (result.leadHours > 48) honesty += " The weather forecast gets less sure with time.";
  else honesty += " Hourly forecast weather is in this.";
  if (result.passed) honesty += " That window has already passed.";
  return `<article class="panel lookup-result">
    <h2 class="section-title">This window</h2>
    <div class="big">${result.score}</div>
    <p class="kicker">${esc(result.verdict)}</p>
    <p>${esc(range)}</p>
    <p>${esc(result.why || "")}</p>
    <p>${esc(result.comparison || "")}</p>
    <p>${esc(honesty)}</p>
    ${result.campusLabel ? `<p>${esc(result.campusLabel)}</p>` : ""}
    <div class="factors">${(result.breakdown || []).map(factorHtml).join("")}</div>
  </article>`;
}

function cityDeskHtml() {
  const items = state.snapshot?.headlines || [];
  const local = items.filter((h) => /Triangle|Billy Penn|WHYY/i.test(h.source || ""));
  const picked = (local.length ? local : items).slice(0, 3);
  if (!picked.length) return "";
  return `<section class="panel"><h2 class="section-title">Around town</h2>${picked.map((h) => `<article class="note"><strong>${esc(h.source)}</strong><p>${esc(h.title)}</p></article>`).join("")}<p class="fine">Headlines only move the score when they describe a local disruption. Most of them are just context.</p></section>`;
}

function upcomingHtml() {
  const events = (state.snapshot?.events || []).filter((e) => !e.allDay && Date.parse(e.start) > Date.now() - 3600000).slice(0, 4);
  const games = (state.games || state.snapshot?.games || []).filter((g) => Date.parse(g.start) > Date.now() - 3600000).slice(0, 4);
  if (demo === "fire") {
    return `<section class="panel"><h2 class="section-title">Nearby</h2><article class="note"><strong>The Palestra · 33rd & Walnut</strong><p>Penn men's basketball lets out around 7:00 PM in this preview.</p></article></section>`;
  }
  const rows = [
    ...events.map((e) => `<article class="note"><strong>${esc(e.venue)}</strong><p>${esc(e.title)} · ${esc(formatWhen(new Date(e.start)))}${e.hint ? ` · ${esc(e.hint)}` : ""}</p></article>`),
    ...games.map((g) => `<article class="note"><strong>${esc(g.name)}</strong><p>${esc(formatWhen(new Date(g.start)))} · ${g.phiHome ? "home" : "away"} · citywide, not a campus crowd</p></article>`),
  ];
  if (!rows.length) return "";
  return `<section class="panel"><h2 class="section-title">On the calendar</h2>${rows.join("")}</section>`;
}

function renderScooter() {
  const root = document.getElementById("view-scooter");
  const cur = state.outlook?.current;
  if (!cur) {
    root.innerHTML = "";
    return;
  }
  const parts = zonedParts(state.clock);
  const sun = sunTimes(parts.year, parts.month, parts.day, HOME.lat, HOME.lon);
  const ride = cur.ride || {};
  const plan = state.outlook.rangePlan || {};
  const closures = (state.snapshot?.closures || []).slice(0, 6);
  const alerts = (state.weather?.alerts || state.snapshot?.alerts || []).slice(0, 3);
  const aqi = state.weather?.aqi ?? state.snapshot?.aqi;
  root.innerHTML = `
    <section class="panel">
      <h2 class="section-title">The ride</h2>
      <p class="safety-word">${esc(safetyWord(cur.safety.level))}</p>
      <p class="why">${esc(cur.safety.label || "")}</p>
    </section>
    <section class="panel">
      <h2 class="section-title">Conditions</h2>
    <div class="grid2">
      <article class="card metric"><b>${ride.tempF == null ? "—" : Math.round(ride.tempF) + "°"}</b><span>Air temp</span></article>
      <article class="card metric"><b>${ride.feelsLikeF == null ? "—" : ride.feelsLikeF + "°"}</b><span>Feels like while riding</span></article>
      <article class="card metric"><b>${ride.windMph == null ? "—" : Math.round(ride.windMph) + " mph"}</b><span>Wind${ride.gustMph ? `, gusts ${Math.round(ride.gustMph)}` : ""}</span></article>
      <article class="card metric"><b>${aqi == null ? "—" : Math.round(aqi)}</b><span>Air quality</span></article>
    </div>
    </section>
    <article class="card">
      <h2>Range</h2>
      <p>${esc(plan.advice || "")}</p>
      <label>Mild-day range, miles
        <input type="number" min="5" max="60" step="1" data-setting="usualRangeMi" value="${esc(String(state.log.settings.usualRangeMi || 18))}">
      </label>
      <p class="tiny">Cold-weather loss is an estimate from published lithium-ion behavior, not a test of your scooter. A typical order is counted as about 1.7 miles ridden.</p>
    </article>
    <article class="card">
      <h2>Light</h2>
      <p>Sunrise ${sun.sunrise ? esc(formatTime(sun.sunrise)) : "—"} · Sunset ${sun.sunset ? esc(formatTime(sun.sunset)) : "—"}. Dinner is after dark through the winter.</p>
    </article>
    ${alerts.length ? `<section class="panel"><h2 class="section-title">Weather alerts</h2>${alerts.map((a) => `<article class="note"><strong>${esc(a.event)}</strong><p>${esc(a.headline || "")}</p></article>`).join("")}</section>` : ""}
    <section class="panel">
    <h2 class="section-title">Closures within 2 miles</h2>
    ${closures.length ? closures.map((c) => `<article class="note"><strong>${esc(c.street)}</strong><p>${c.full ? "Full closure" : esc(c.occupancy || "Closure")} · ${c.distanceMi} mi${c.purpose ? ` · ${esc(c.purpose)}` : ""}</p></article>`).join("") : `<p class="why">${state.snapshot ? "No current closures in the filtered list." : "Closure feed hasn’t loaded."}</p>`}
    <p class="fine">Closures affect the ride, not the demand score. Hospital demand around Civic Center is a standing guess, not a live map.</p>
    </section>
  `;
}

function safetyWord(level) {
  return { good: "Good to ride", caution: "Caution", poor: "Rough", stop: "Don't ride", unknown: "Unknown" }[level] || "Unknown";
}

function renderLog() {
  const root = document.getElementById("view-log");
  const shifts = [...state.log.shifts].sort((a, b) => Date.parse(b.end) - Date.parse(a.end));
  const lines = explainLearning(state.learning || deriveLearning([]));
  const rates = shifts.map(perHour).filter((n) => n != null).slice(0, 8).reverse();
  const best = shifts.reduce((m, s) => {
    const r = perHour(s);
    return r != null && (m == null || r > m) ? r : m;
  }, null);
  const streak = currentStreak(shifts);
  if (!state.form) state.form = defaultForm(state.clock);
  root.innerHTML = `
    <section class="panel">
    <h2 class="section-title">Your log</h2>
    <div class="grid2">
      <article class="card metric"><b>${streak || "—"}</b><span>Good-shift streak</span></article>
      <article class="card metric"><b>${best == null ? "—" : "$" + best.toFixed(0)}</b><span>Best $/hour</span></article>
    </div>
    </section>
    ${rates.length >= 2 ? `<section class="panel"><h2 class="section-title">Recent $/hour</h2>${spark(rates)}</section>` : ""}
    ${daypartStats(shifts)}
    <section class="panel">
    <h2 class="section-title">${state.editing ? "Edit shift" : "Log a shift"}</h2>
    <form class="form" id="shift-form">
      <label>Started<input type="datetime-local" data-field="start" value="${esc(state.form.start)}"></label>
      <label>Finished<input type="datetime-local" data-field="end" value="${esc(state.form.end)}"></label>
      <div class="row">
        <label>Earnings $<input type="number" min="0" step="0.01" inputmode="decimal" data-field="earnings" value="${esc(state.form.earnings)}" placeholder="optional"></label>
        <label>Orders<input type="number" min="0" step="1" inputmode="numeric" data-field="orders" value="${esc(state.form.orders)}" placeholder="optional"></label>
      </div>
      <label>Your score, 0–100<input type="number" min="0" max="100" step="1" inputmode="numeric" data-field="userScore" value="${esc(state.form.userScore)}" placeholder="optional"></label>
      <label>Note<input type="text" data-field="note" value="${esc(state.form.note)}" maxlength="140"></label>
      ${state.formError ? `<p class="err">${esc(state.formError)}</p>` : ""}
      <button class="primary" type="button" data-action="save-shift">${state.editing ? "Update shift" : "Save shift"}</button>
      ${state.editing ? `<button class="ghost" type="button" data-action="cancel-edit">Cancel</button>` : ""}
    </form>
    </section>
    ${seedHtml()}
    ${pulseListHtml()}
    <section class="panel">
    <h2 class="section-title">Shifts</h2>
    ${shifts.length ? shifts.map(shiftHtml).join("") : `<p class="why">No shifts yet. After a dash, log what you made, or rate the hour from Now.</p>`}
    </section>
    <section class="panel">
    <h2 class="section-title">What it learned</h2>
    ${lines.map((l) => `<p>${esc(l)}</p>`).join("")}
    </section>
    ${alertsHtml()}
    <section class="panel">
    <h2 class="section-title">Backup</h2>
    <div class="row">
      <button class="ghost" type="button" data-action="export">Export log</button>
      <label class="ghost" style="display:grid;place-items:center">Import<input id="import-file" type="file" accept="application/json" hidden></label>
    </div>
    <p class="fine">The log stays on this phone. Export a file if you want a backup. Nothing here is uploaded.</p>
    </section>
  `;
}

function shiftHtml(s) {
  const rate = perHour(s);
  const when = `${formatWhen(new Date(s.start))} – ${formatTime(new Date(s.end))}`;
  const bits = [];
  if (rate != null) bits.push(`$${rate.toFixed(0)}/hr`);
  if (Number.isFinite(s.userScore)) bits.push(`you said ${Math.round(s.userScore)}`);
  if (Number.isFinite(s.shownScore)) bits.push(`forecast was ${Math.round(s.shownScore)}`);
  if (!s.components) bits.push("not used for learning");
  const confirm = state.confirmDelete === s.id;
  return `<article class="shift">
    <header><strong>${esc(when)}</strong><span>${s.hours ? `${s.hours.toFixed(1)} h` : ""}</span></header>
    <p>${esc(bits.join(" · ") || "Logged")}</p>
    <div class="row">
      <button class="ghost" type="button" data-action="edit-shift" data-id="${esc(s.id)}">Edit</button>
      ${confirm
        ? `<button class="ghost" type="button" data-action="confirm-delete" data-id="${esc(s.id)}">Delete</button>`
        : `<button class="ghost" type="button" data-action="ask-delete" data-id="${esc(s.id)}">Remove</button>`}
    </div>
  </article>`;
}

function seedHtml() {
  const active = Boolean(state.learning?.seedActive);
  const body = active
    ? "In the score. Thursday Dec 10, 2026, about 11:20 AM ET, rated about 30 while out dashing. The model had said 66. This is not one of your saved shifts. A shift or a quick rating for that Thursday lunch replaces it."
    : "Set aside. You already logged that Thursday lunch, so your number is the one in the score. The note stays here and does not overwrite what you saved.";
  return `<section class="panel"><h2 class="section-title">Built-in note</h2><p>${body}</p></section>`;
}

function pulseListHtml() {
  const pulses = [...(state.log.pulses || [])].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  if (!pulses.length) return "";
  return `<section class="panel"><h2 class="section-title">Quick ratings</h2>${pulses.map(pulseRow).join("")}</section>`;
}

function pulseRow(p) {
  return `<article class="shift">
    <header><strong>${esc(formatWhen(new Date(p.at)))}</strong><span>${esc(p.label || "")}</span></header>
    <p>You said ${Math.round(p.userScore)} · quick check</p>
    <div class="row"><button class="ghost" type="button" data-action="delete-pulse" data-id="${esc(p.id)}">Remove</button></div>
  </article>`;
}

function alertsHtml() {
  const a = state.log.settings.alerts;
  const key = state.pushPublic;
  return `<section class="panel"><h2 class="section-title">Alerts</h2>
    <form class="form">
      ${key ? `<button class="primary" type="button" data-action="allow-alerts">Allow alerts</button>` : `<p class="tiny">Background alerts aren’t configured.</p>`}
      ${state.pushStatus ? `<p class="tiny">${esc(state.pushStatus)}</p>` : ""}
      ${state.pushRecord ? `<button class="ghost" type="button" data-action="copy-sub">Copy subscription</button>` : ""}
      <label class="check">High score <input type="checkbox" data-alert="highScore" ${a.highScore ? "checked" : ""}></label>
      <label>High score at or above<input type="number" min="60" max="95" data-alert="threshold" value="${esc(String(a.threshold))}"></label>
      <label class="check">Before a spike <input type="checkbox" data-alert="spike" ${a.spike ? "checked" : ""}></label>
      <label class="check">Best upcoming window <input type="checkbox" data-alert="window" ${a.window ? "checked" : ""}></label>
      <label class="check">Unsafe riding <input type="checkbox" data-alert="safety" ${a.safety ? "checked" : ""}></label>
      <label class="check">Quiet hours <input type="checkbox" data-alert="quietEnabled" ${a.quietEnabled ? "checked" : ""}></label>
      <div class="row">
        <label>From<input type="time" data-alert="quietStart" value="${esc(a.quietStart)}"></label>
        <label>To<input type="time" data-alert="quietEnd" value="${esc(a.quietEnd)}"></label>
      </div>
    </form></section>`;
}

function daypartStats(shifts) {
  const groups = new Map();
  for (const s of shifts) {
    const rate = perHour(s);
    if (rate == null || !s.bucket) continue;
    if (!groups.has(s.bucket)) groups.set(s.bucket, []);
    groups.get(s.bucket).push(rate);
  }
  const rows = [...groups.entries()]
    .map(([bucket, rates]) => {
      const avg = rates.reduce((s, n) => s + n, 0) / rates.length;
      return { bucket, avg, n: rates.length };
    })
    .sort((a, b) => b.avg - a.avg)
    .slice(0, 3);
  if (!rows.length) return "";
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return `<section class="panel"><h2 class="section-title">Your stronger slots</h2>${rows.map((r) => {
    const [dow, part] = r.bucket.split("-");
    return `<p>${esc(names[dow] || "Slot")} ${esc(part)} · $${r.avg.toFixed(0)}/hr · ${r.n} shift${r.n === 1 ? "" : "s"}</p>`;
  }).join("")}</section>`;
}

function spark(values) {
  const w = 280;
  const h = 64;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * (w - 8) + 4;
    const y = h - 8 - ((v - min) / span) * (h - 16);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts}"/></svg>`;
}

function currentStreak(shifts) {
  const ordered = [...shifts].sort((a, b) => Date.parse(a.end) - Date.parse(b.end));
  let n = 0;
  for (let i = ordered.length - 1; i >= 0; i--) {
    const realized = Number.isFinite(ordered[i].realized) ? ordered[i].realized : realizedFromShift(ordered[i]).value;
    if (realized >= 70) n += 1;
    else break;
  }
  return n;
}

function perHour(shift) {
  if (!Number.isFinite(Number(shift.earnings)) || !(Number(shift.hours) > 0)) return null;
  return Number(shift.earnings) / Number(shift.hours);
}

function defaultForm(date) {
  const end = date;
  const start = new Date(date.getTime() - 4 * 3600000);
  return { start: inputValue(start), end: inputValue(end), earnings: "", orders: "", userScore: "", note: "" };
}

function defaultLookup(date) {
  const p = zonedParts(date);
  return { date: p.isoDate, start: "19:00", end: "21:00", result: null, error: "", anchor: "" };
}

function inputValue(date) {
  const p = zonedParts(date);
  return `${p.isoDate}T${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

function parseEt(value) {
  const [date, time] = String(value || "").split("T");
  if (!date || !time) return null;
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  if (![y, m, d, h, mi].every(Number.isFinite)) return null;
  return zonedTimeToUtc(y, m, d, h, mi);
}

function visualColor(visual, stop) {
  const map = {
    fire: ["#ffd7a8", "#ff4b1f"],
    hot: ["#ffe3a8", "#ff8a1e"],
    good: ["#fff1cf", "#e0b15a"],
    okay: ["#f6efe4", "#c4a27a"],
    slow: ["#e7d7c4", "#8d6b4a"],
    stop: ["#ffd0cc", "#c45050"],
    rough: ["#ffd0b0", "#d06a3a"],
  };
  return (map[visual] || map.okay)[stop];
}

async function saveShift() {
  readForm();
  const start = parseEt(state.form.start);
  const end = parseEt(state.form.end);
  if (!start || !end || end <= start) {
    state.formError = "End time has to be after the start.";
    renderLog();
    return;
  }
  const hours = (end - start) / 3600000;
  if (hours > 16) {
    state.formError = "That’s longer than 16 hours. Split it if you took a real break.";
    renderLog();
    return;
  }
  const earnings = state.form.earnings === "" ? null : Number(state.form.earnings);
  const orders = state.form.orders === "" ? null : Number(state.form.orders);
  const userScore = state.form.userScore === "" ? null : Number(state.form.userScore);
  if (earnings != null && (!Number.isFinite(earnings) || earnings < 0)) {
    state.formError = "Earnings should be a number, or left blank.";
    renderLog();
    return;
  }
  if (userScore != null && (!Number.isFinite(userScore) || userScore < 0 || userScore > 100)) {
    state.formError = "Your score is 0–100, or blank.";
    renderLog();
    return;
  }
  let weatherHours = demo ? demoContext().ctx.weatherHours : mergedWeather();
  const missing = !hourKeyCovered(start, end, weatherHours);
  if (missing && end.getTime() < Date.now() && !demo) {
    try {
      const archived = await fetchArchiveWeather(zonedParts(start).isoDate, zonedParts(end).isoDate);
      weatherHours = { ...weatherHours, ...archived };
    } catch {
      /* shift still saves */
    }
  }
  const trace = averageTrace(start, end, weatherHours, true);
  const shown = averageTrace(start, end, weatherHours, false);
  const shift = {
    id: state.editing || crypto.randomUUID(),
    start: start.toISOString(),
    end: end.toISOString(),
    hours: Math.round(hours * 100) / 100,
    earnings,
    orders,
    userScore,
    note: state.form.note.slice(0, 140),
    components: trace?.components || null,
    structural: trace?.structural ?? null,
    bucket: trace?.bucket || null,
    shownScore: shown?.score ?? null,
    createdAt: state.log.shifts.find((s) => s.id === state.editing)?.createdAt || new Date().toISOString(),
  };
  const realized = realizedFromShift(shift);
  shift.realized = realized.value;
  shift.weight = realized.weight;
  const rest = state.log.shifts.filter((s) => s.id !== shift.id);
  state.log.shifts = [...rest, shift];
  saveLog(state.log);
  state.editing = null;
  state.form = defaultForm(new Date());
  state.formError = "";
  recompute();
}

function hourKeyCovered(start, end, hours) {
  return hours && hours[hourKey(start)] && Number.isFinite(hours[hourKey(start)].tempF);
}

function averageTrace(start, end, weatherHours, structuralOnly) {
  const ctx = {
    ...(demo ? demoContext().ctx : currentContext()),
    weatherHours,
    learning: structuralOnly ? { n: 0, factorScale: {}, factorN: {}, bucketBias: {}, bucketN: {}, globalOffset: 0 } : state.learning,
  };
  const pieces = [];
  let t = start.getTime();
  while (t < end.getTime() - 1000) {
    pieces.push(new Date(t));
    t += 3600000;
  }
  if (!pieces.length) pieces.push(start);
  return finishTrace(pieces, ctx);
}

function finishTrace(times, ctx) {
  const scored = times.map((t) => scoreAt(t, ctx));
  if (!scored.length || scored.every((s) => s.weatherMissing && !s.components)) return null;
  const components = {};
  for (const key of Object.keys(scored[0].components)) {
    components[key] = Math.round(scored.reduce((sum, s) => sum + (s.components[key] || 0), 0) / scored.length);
  }
  const structural = Object.values(components).reduce((s, n) => s + n, 0);
  const score = Math.round(scored.reduce((s, row) => s + row.score, 0) / scored.length);
  const mid = scored[Math.floor(scored.length / 2)];
  return { components, structural, score, bucket: mid.bucket };
}

function savePulse(choiceId) {
  const choice = pulseChoice(choiceId);
  if (!choice) return;
  const weatherHours = demo ? demoContext().ctx.weatherHours : mergedWeather();
  const base = demo ? demoContext().ctx : currentContext();
  const scored = scoreAt(state.clock, { ...base, weatherHours, learning: EMPTY_LEARNING });
  const pulse = {
    id: crypto.randomUUID(),
    at: state.clock.toISOString(),
    isoDate: scored.parts.isoDate,
    userScore: choice.score,
    choice: choice.id,
    label: choice.label,
    bucket: scored.bucket,
    components: scored.components,
    structural: scored.structural,
    realized: choice.score,
    weight: 1,
    kind: "pulse",
  };
  state.log.pulses = [...(state.log.pulses || []), pulse];
  saveLog(state.log);
  recompute();
}

async function enableBadge() {
  if (typeof Notification === "undefined") return;
  try {
    const perm = await Notification.requestPermission();
    if (perm === "granted" && state.outlook) await setBadge(state.outlook.current.score);
  } catch {
    /* the badge needs a gesture and, on iOS, an installed app */
  }
  renderNow();
}

function readForm() {
  document.querySelectorAll("[data-field]").forEach((el) => {
    state.form[el.dataset.field] = el.value;
  });
}

function readLookup() {
  if (!state.lookup) state.lookup = defaultLookup(state.clock);
  document.querySelectorAll("[data-lookup]").forEach((el) => {
    state.lookup[el.dataset.lookup] = el.value;
  });
}

function runLookup(fromDom = true) {
  if (fromDom) readLookup();
  const start = zonedTimeToUtc(...splitDate(state.lookup.date, state.lookup.start));
  const end = zonedTimeToUtc(...splitDate(state.lookup.date, state.lookup.end));
  const ctx = demo ? demoContext().ctx : currentContext();
  ctx.now = state.clock;
  const result = scoreWindow(start, end, ctx);
  if (result.error) {
    state.lookup.error = result.error;
    state.lookup.result = null;
  } else {
    state.lookup.error = "";
    state.lookup.result = result;
  }
  renderHours();
  document.getElementById("view-hours").hidden = false;
}

function splitDate(date, time) {
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = (time || "0:0").split(":").map(Number);
  return [y, m, d, h, mi || 0];
}

function drawFavicon(score, visual) {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const g = canvas.getContext("2d");
  g.fillStyle = THEME[visual] || "#100c09";
  g.beginPath();
  if (g.roundRect) g.roundRect(0, 0, 64, 64, 14);
  else g.rect(0, 0, 64, 64);
  g.fill();
  g.fillStyle = visualColor(visual, 1);
  g.font = "700 26px Outfit, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(String(score), 32, 35);
  let link = document.querySelector("link[data-dynamic]");
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    link.dataset.dynamic = "1";
    document.head.appendChild(link);
  }
  link.href = canvas.toDataURL("image/png");
}

async function setBadge(score) {
  if (!("setAppBadge" in navigator)) return;
  try {
    await navigator.setAppBadge(Math.round(score));
  } catch {
    /* iOS shows a badge only after notification permission */
  }
}

async function syncPrefs() {
  if (!("caches" in window)) return;
  const cache = await caches.open("walnut-prefs");
  await cache.put(appUrl("walnut-prefs"), new Response(JSON.stringify(state.log.settings.alerts), { headers: { "Content-Type": "application/json" } }));
  if (state.pushRecord) {
    state.pushRecord.prefs = state.log.settings.alerts;
    savePushRecord(state.pushRecord);
  }
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function enablePush() {
  if (!state.pushPublic || !("serviceWorker" in navigator) || !("Notification" in window)) return;
  const perm = await Notification.requestPermission();
  if (perm !== "granted") {
    state.pushStatus = perm === "denied" ? "Alerts blocked" : "Alerts off";
    renderLog();
    return;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(state.pushPublic),
    });
    state.pushRecord = { subscription: sub.toJSON(), prefs: state.log.settings.alerts };
    savePushRecord(state.pushRecord);
    state.pushStatus = "Alerts on";
    await syncPrefs();
  } catch (err) {
    state.pushStatus = "Couldn’t subscribe";
  }
  renderLog();
}

async function copySub() {
  if (!state.pushRecord) return;
  const payload = JSON.stringify([{ subscription: state.pushRecord.subscription, prefs: state.log.settings.alerts }], null, 2);
  try {
    await navigator.clipboard.writeText(payload);
    state.pushStatus = "Subscription copied";
  } catch {
    state.pushStatus = "Copy failed";
  }
  renderLog();
}

function exportLog() {
  const blob = new Blob([JSON.stringify(exportPayload(state.log), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "walnut-shifts.json";
  a.click();
  URL.revokeObjectURL(a.href);
}

async function importFile(file) {
  if (!file) return;
  try {
    const payload = JSON.parse(await file.text());
    state.log = mergeImport(state.log, payload);
    saveLog(state.log);
    state.formError = "";
    recompute();
  } catch (err) {
    state.formError = err?.message || "Couldn’t read that file.";
    renderLog();
  }
}

function renderSheet() {
  const sheet = document.getElementById("sheet");
  if (!state.sourcesOpen) {
    sheet.hidden = true;
    return;
  }
  const rows = sourceRows();
  sheet.hidden = false;
  sheet.innerHTML = `<h2 class="section-title">Sources</h2>${rows.join("")}<button class="ghost" type="button" data-action="sources">Close</button><p class="fine">Academic dates were checked ${esc(academic.verified)} against the Penn Almanac and Drexel’s provost calendar.</p>`;
}

function sourceRows() {
  const w = state.weather?.sources || {};
  const snap = state.snapshot;
  const rows = [
    sourceLine("NWS hourly", w.nwsHourly),
    sourceLine("NWS grid", w.nwsGrid),
    sourceLine("NWS alerts", w.nwsAlerts),
    sourceLine("Open-Meteo", w.openMeteo),
    sourceLine("Air quality", w.aqi),
    sourceLine("Campus sports", snap ? { ok: !(snap.errors || []).some((e) => /athletics/.test(e.source)), error: errOf(snap, "athletics"), at: snap.generatedAt } : null),
    sourceLine("Pro schedules", snap ? { ok: (snap.games || []).length > 0, at: snap.generatedAt } : null),
    sourceLine("Holidays", snap ? { ok: (snap.holidays || []).length > 0, at: snap.generatedAt } : null),
    sourceLine("Local news", snap ? { ok: !(snap.errors || []).some((e) => /Billy|Triangle|WHYY|6abc|Inquirer/.test(e.source)), at: snap.generatedAt } : null),
    sourceLine("Street closures", snap ? { ok: !(snap.errors || []).some((e) => e.source === "street-closures"), error: errOf(snap, "street-closures"), at: snap.generatedAt } : null),
  ];
  return rows;
}

function errOf(snap, name) {
  return (snap?.errors || []).find((e) => String(e.source).includes(name))?.error || "";
}

function sourceLine(name, status) {
  if (!status) return `<div class="source"><b>${esc(name)}</b><span>Unavailable</span></div>`;
  const when = status.at || status.updatedAt;
  const label = status.ok ? `Live${when ? ` · ${formatUpdated(new Date(when))}` : ""}` : `Unavailable${status.error ? ` · ${status.error}` : ""}`;
  return `<div class="source"><b>${esc(name)}</b><span>${esc(label)}</span></div>`;
}

async function loadSnapshot() {
  const res = await fetch(appUrl("data/snapshot.json"), { cache: "no-cache" });
  if (!res.ok) throw new Error(String(res.status));
  state.snapshot = await res.json();
  state.games = state.snapshot.games || [];
}

async function loadWeather() {
  try {
    state.weather = await fetchLiveWeather();
    state.offline = false;
    state.usingSnapshotWeather = !state.weather.live;
  } catch {
    state.weather = null;
    state.offline = !navigator.onLine;
    state.usingSnapshotWeather = true;
  }
}

async function refreshBoards() {
  const games = state.snapshot?.games || [];
  const now = Date.now();
  const leagues = [...new Set(games.filter((g) => {
    const start = Date.parse(g.start);
    const end = Date.parse(g.end);
    return start - now < 2 * 3600000 && end + 3600000 > now;
  }).map((g) => g.league))];
  let next = games;
  for (const league of leagues) {
    try {
      const board = await fetchScoreboard(league);
      next = applyScoreboard(next, board, league, new Date());
    } catch {
      /* keep the scheduled time */
    }
  }
  state.games = next;
}

function bind() {
  document.body.addEventListener("click", async (event) => {
    const el = event.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;
    if (action === "view") {
      state.view = el.dataset.view;
      showView();
      if (state.view === "hours") renderHours();
      if (state.view === "log") renderLog();
      if (state.view === "scooter") renderScooter();
    } else if (action === "refresh") {
      await refreshNow();
    } else if (action === "dismiss-dry") {
      const iso = zonedParts(state.clock).isoDate;
      state.log.settings.dryDismissed = { id: el.dataset.id, on: iso };
      saveLog(state.log);
      recompute();
    } else if (action === "cvs") {
      const count = Number(el.dataset.count);
      const iso = zonedParts(state.clock).isoDate;
      const rest = (state.log.cvs || []).filter((row) => row.date !== iso);
      state.log.cvs = [...rest, { date: iso, count }];
      saveLog(state.log);
      recompute();
    } else if (action === "sources") {
      state.sourcesOpen = !state.sourcesOpen;
      renderSheet();
    } else if (action === "bar") {
      const start = new Date(el.dataset.iso);
      const end = new Date(start.getTime() + 2 * 3600000);
      const p = zonedParts(start);
      const pe = zonedParts(end);
      state.lookup = {
        date: p.isoDate,
        start: `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`,
        end: `${String(pe.hour).padStart(2, "0")}:${String(pe.minute).padStart(2, "0")}`,
        anchor: el.dataset.iso,
        result: null,
        error: "",
      };
      state.view = "hours";
      runLookup(false);
      showView();
    } else if (action === "lookup") {
      runLookup();
    } else if (action === "save-shift") {
      await saveShift();
    } else if (action === "pulse") {
      savePulse(el.dataset.choice);
    } else if (action === "delete-pulse") {
      state.log.pulses = (state.log.pulses || []).filter((p) => p.id !== el.dataset.id);
      saveLog(state.log);
      recompute();
    } else if (action === "badge") {
      await enableBadge();
    } else if (action === "edit-shift") {
      const shift = state.log.shifts.find((s) => s.id === el.dataset.id);
      if (!shift) return;
      state.editing = shift.id;
      state.form = {
        start: inputValue(new Date(shift.start)),
        end: inputValue(new Date(shift.end)),
        earnings: shift.earnings ?? "",
        orders: shift.orders ?? "",
        userScore: shift.userScore ?? "",
        note: shift.note || "",
      };
      state.formError = "";
      renderLog();
    } else if (action === "cancel-edit") {
      state.editing = null;
      state.form = defaultForm(new Date());
      renderLog();
    } else if (action === "ask-delete") {
      state.confirmDelete = el.dataset.id;
      renderLog();
    } else if (action === "confirm-delete") {
      state.log.shifts = state.log.shifts.filter((s) => s.id !== el.dataset.id);
      saveLog(state.log);
      state.confirmDelete = null;
      recompute();
    } else if (action === "export") {
      exportLog();
    } else if (action === "allow-alerts") {
      await enablePush();
    } else if (action === "copy-sub") {
      await copySub();
    }
  });

  document.body.addEventListener("change", async (event) => {
    const t = event.target;
    if (t.id === "import-file") {
      await importFile(t.files?.[0]);
      return;
    }
    if (t.dataset.field) state.form[t.dataset.field] = t.value;
    if (t.dataset.lookup) state.lookup[t.dataset.lookup] = t.value;
    if (t.dataset.setting === "usualRangeMi") {
      const n = Number(t.value);
      if (n >= 5 && n <= 60) {
        state.log.settings.usualRangeMi = n;
        saveLog(state.log);
        recompute();
      }
    }
    if (t.dataset.alert) {
      const key = t.dataset.alert;
      const alerts = state.log.settings.alerts;
      if (t.type === "checkbox") alerts[key] = t.checked;
      else alerts[key] = key === "threshold" ? Number(t.value) : t.value;
      saveLog(state.log);
      syncPrefs();
    }
  });
}

function storedRefreshNote() {
  try {
    const raw = sessionStorage.getItem(REFRESH_STAMP);
    if (!raw) return "";
    const at = new Date(raw);
    if (!Number.isFinite(at.getTime()) || Date.now() - at.getTime() > 10 * 60 * 1000) return "";
    return refreshFeedback(at);
  } catch {
    return "";
  }
}

async function watchUpdates() {
  if (!("serviceWorker" in navigator)) return;
  let gate = { hadController: Boolean(navigator.serviceWorker.controller), reloading: false };
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    gate = nextControllerState(gate);
    if (gate.reload) location.reload();
  });
  try {
    const scope = appRoot().href;
    const script = appUrl("sw.js");
    let reg;
    try {
      reg = await navigator.serviceWorker.register(script, { scope, updateViaCache: "none" });
    } catch {
      reg = await navigator.serviceWorker.register(script, { scope });
    }
    state.registration = reg;
    await requestAppUpdate(reg);
  } catch {
    /* the page still runs from the network */
  }
}

async function refreshNow() {
  if (state.refreshing) return;
  state.refreshing = true;
  state.refreshNote = "Updating";
  renderStatus();
  if (demo) {
    state.clock = demoContext().clock;
    state.refreshing = false;
    state.refreshNote = refreshFeedback(state.clock);
    recompute();
    return;
  }
  state.clock = new Date();
  let snapshotOk = true;
  try {
    await loadSnapshot();
  } catch {
    snapshotOk = false;
  }
  await loadWeather();
  await refreshBoards().catch(() => {});
  await requestAppUpdate(state.registration).catch(() => {});
  state.refreshing = false;
  if (!snapshotOk && !state.weather?.live) {
    state.refreshNote = "Couldn't refresh. The last score is still here.";
  } else {
    const at = new Date();
    state.refreshNote = refreshFeedback(at);
    try {
      sessionStorage.setItem(REFRESH_STAMP, at.toISOString());
    } catch {
      /* private mode */
    }
  }
  recompute();
}

async function boot() {
  bind();
  state.form = defaultForm(new Date());
  state.lookup = defaultLookup(new Date());
  state.refreshNote = storedRefreshNote();
  if (demo) {
    recompute();
    return;
  }
  watchUpdates();
  try {
    const cfg = await fetch(appUrl("data/push-public.json"), { cache: "no-cache" }).then((r) => r.json());
    state.pushPublic = cfg.publicKey || "";
  } catch {
    state.pushPublic = "";
  }
  const last = loadLast();
  if (last) {
    document.body.dataset.visual = last.visual || "okay";
    document.getElementById("view-now").innerHTML = `<p class="kicker">${esc(last.verdict || "")}</p><div class="score" style="text-align:center">${esc(String(last.score))}</div><p class="why">${esc(last.why || "")}</p><p class="fine">Last saved ${esc(formatWhen(new Date(last.at)))}.</p>`;
  }
  await Promise.allSettled([loadSnapshot().catch(() => { state.snapshot = null; }), loadWeather()]);
  await refreshBoards().catch(() => {});
  recompute();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (state.outlook) setBadge(state.outlook.current.score);
    requestAppUpdate(state.registration).catch(() => {});
  });
  setInterval(() => {
    state.clock = new Date();
    recompute();
  }, 60000);
  setInterval(() => {
    loadWeather().then(() => recompute());
  }, 120000);
  setInterval(() => {
    loadSnapshot().then(() => refreshBoards()).then(() => recompute()).catch(() => {});
  }, 10 * 60000);
}

boot();
