import { academic } from "./academic.js";
import { clockLabel, currentScoreFit, dollars, estimatePay, historyCount, historySpan, payHours, scoredPay } from "./earn.js";
import { cvsDoneLine } from "./cvs.js";
import { activeDryStretch, describeDry, isDryDismissed } from "./dry.js";
import { applyScoreboard } from "./events.js";
import { EMPTY_LEARNING, assembleLearningShifts, deriveLearning, explainLearning, realizedFromShift, resolveObservation, stretchesFrom } from "./learn.js";
import { buildOutlook, scoreWindow, sourceNote, windowHonesty } from "./outlook.js";
import { OUT_UNTIL_CHOICES, chargeReadout, clampBatteryPct, clampBreakMin, outUntilLabel, phoneReadout, recommendDash } from "./recommend.js";
import { loadDashGoalPrefs, parseGoalDollars, recommendGoal, saveDashGoalPrefs } from "./goal-plan.js";
import { parseOrderGoal, recommendOrders } from "./order-plan.js";
import { applyWeekChoice, dayLabel, goalForDate, hoursForDate, loadWeekPlan, ordersForDate, parseMaxHours, parseWeekHours, parseWeeklyGoal, planWeek, rebalanceWeeklyGoal, refreshWeekTotals, saveWeekPlan, scheduledDates, weekPlanIcs } from "./week-plan.js";
import { SCOOTERS, applyScooterChoice, mildRangeFor, saveRangeOverride, scooterById, scooterSpecLine, spareScooterIdFor } from "./scooters.js";
import { scooterLogo } from "./scooter-logos.js";
import { PULSE_CHOICES, pulseChoice } from "./pulse.js";
import { scoreAt } from "./score.js";
import { SEED_OBSERVATIONS, builtinRecord, weatherForSeed } from "./seeds.js";
import { fetchArchiveWeather, fetchLiveWeather, fetchScoreboard } from "./sources.js";
import { HOME, clamp, esc, signed } from "./util.js";
import { exportPayload, loadLast, loadLog, loadPushRecord, mergeImport, saveLast, saveLog, savePushRecord } from "./storage.js";
import { insightView } from "./insights.js";
import { DAY_NAMES, daypart, formatTime, formatUpdated, formatWhen, hourKey, zonedParts, zonedTimeToUtc } from "./time.js";
import { FAIL_NOTE, NETWORK_TIMEOUT_MS, REFRESH_STAMP, STALE_NOTE, abortAfter, nextControllerState, refreshFeedback, requestAppUpdate, startupOutcome, startupPaint, within } from "./update.js";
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
  heldScore: false,
  bootFailed: false,
  dashHours: loadDashGoalPrefs().hours,
  dashGoal: loadDashGoalPrefs().goal,
  dashOrders: loadDashGoalPrefs().orders || "10",
  dashUnit: loadDashGoalPrefs().unit,
  dashAsked: false,
  dashPlan: null,
  dashNotesOpen: false,
  dashSetupOpen: true,
  weekOpen: false,
  week: loadWeekPlan(),
  weekResult: null,
  weekError: "",
};

const THEME = {
  fire: "#2a1612",
  hot: "#241c12",
  good: "#122018",
  okay: "#15283f",
  slow: "#152433",
  stop: "#2a1618",
  rough: "#2a1c14",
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
    const clock = zonedTimeToUtc(2026, 12, 10, 9, 20);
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
  if (demo === "gust") {
    const clock = zonedTimeToUtc(2026, 12, 14, 20, 3);
    const hours = {};
    for (let i = -4; i < 80; i++) {
      const t = new Date(clock.getTime() + i * 3600000);
      const hard = i >= 0 && i < 3;
      hours[hourKey(t)] = {
        tempF: 61,
        pop: hard ? 75 : 10,
        precipIn: 0.02,
        snowIn: 0,
        windMph: 16,
        gustMph: hard ? 41 : 14,
        gustSource: "forecast",
        rain: hard,
        snow: false,
        ice: false,
        text: hard ? "Heavy Rain" : "Cloudy",
      };
    }
    return { clock, ctx: baseContext(clock, hours, { events: [], games: [], holidays: [] }) };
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
    usualRangeMi: mildRangeFor(state.log.settings),
    cvsLogs: state.log.cvs || [],
    weatherHours,
  };
}

function learnable(shifts) {
  return (shifts || []).map((s) => resolveObservation(s));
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
    usualRangeMi: mildRangeFor(state.log.settings || {}),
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
  const packed = demo ? demoContext() : null;
  if (packed) state.clock = packed.clock;
  const ctx = packed ? packed.ctx : currentContext();
  if (packed) state.learning = ctx.learning;
  state.outlook = buildOutlook(state.clock, ctx, 24 * 7 + 4);
  state.outlook.current.confidence = state.outlook.hours[0].confidence;
  if (state.dashAsked) {
    state.dashPlan = state.dashUnit === "goal"
      ? recommendGoal({
        now: state.clock,
        goal: state.dashGoal,
        ctx,
        shifts: state.log.shifts,
        options: dashOptions(),
        today: true,
      })
      : state.dashUnit === "orders"
      ? recommendOrders({
        now: state.clock,
        orders: state.dashOrders,
        ctx,
        options: dashOptions(),
        today: true,
      })
      : recommendDash({
        now: state.clock,
        hours: state.dashHours,
        ctx,
        shifts: state.log.shifts,
        options: dashOptions(),
      });
  }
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
    if (meta) meta.content = document.body.dataset.theme || THEME[state.outlook.current.visual] || "#15283f";
  } else {
    document.title = "Walnut";
  }
}

function paint() {
  const dashTyping = document.activeElement?.id === "dash-hours";
  const cur = state.outlook?.current;
  if (cur) {
    document.body.dataset.visual = cur.visual;
    applySky(cur);
    if ((cur.visual === "fire" || cur.visual === "hot") && state.lastVisual !== cur.visual) {
      queueMicrotask(() => document.querySelector(".hero")?.classList.add("bursting"));
    }
    state.lastVisual = cur.visual;
  }
  const typing = document.activeElement && ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName);
  const active = typing ? document.activeElement.closest("[data-view-root]")?.dataset.viewRoot : null;
  renderNow();
  if (dashTyping) {
    const input = document.getElementById("dash-hours");
    if (input) {
      try {
        input.focus({ preventScroll: true });
      } catch {
        input.focus();
      }
    }
  }
  if (active !== "hours") renderHours();
  if (active !== "scooter") renderScooter();
  if (active !== "log") renderLog();
  showView();
  renderStatus();
  if (state.weekOpen && state.week.built && !state.weekResult) buildWeekSchedule();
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
  } else if (hasForecast() || state.heldScore) {
    label.textContent = "Saved";
    dot.classList.add("snap");
  } else if (state.offline || state.bootFailed) {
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
      ? `<section class="vista" aria-label="Saved score ${esc(String(last.score))}"><div class="vista-copy"><div class="score">${esc(String(last.score))}</div><div class="verdict">${esc(last.verdict || "")}</div><p class="cmp">Saved ${esc(formatWhen(new Date(last.at)))}</p></div></section>`
      : `<p class="cmp">Loading the forecast…</p>`;
    return;
  }
  const hours = state.outlook.hours.slice(0, 12);
  const showPop = hours.some((h) => (h.wx?.pop || 0) >= 10 || h.wx?.rain || h.wx?.snow || h.wx?.ice);
  const go = state.outlook.go || {};
  const parts = cur.parts || zonedParts(state.clock);
  const when = `${DAY_NAMES[parts.dow] || ""} ${daypart(parts.hour) === "late" ? "late night" : daypart(parts.hour)}`.trim();
  const held = cur.safety?.level === "stop" || cur.safety?.level === "poor";
  root.innerHTML = `
    <section class="vista" data-band="${esc(cur.band || "")}" data-visual="${esc(cur.visual || "")}" data-hold="${held ? "yes" : "no"}" aria-label="Score ${cur.score} out of 100${held ? ", if it were safe" : ""}, ${esc(cur.verdict)}">
      <div class="vista-sky" aria-hidden="true">
        <i class="orb"></i>
        <i class="cloud a"></i>
        <i class="cloud b"></i>
        <svg class="skyline" viewBox="0 0 360 46" preserveAspectRatio="none"><path d="M0 46V28h18V16h16v12h14V8h22v18h16V14h18v16h24V10h20v18h22V6h18v20h28V12h16v14h22V18h24v12h18V20h22v8h18V46Z"/></svg>
      </div>
      <div class="vista-copy">
        <p class="vista-kicker">${esc(when)} · University City</p>
        <div class="score${held ? " held" : ""}">${cur.score}</div>
        ${held ? `<p class="score-note">if it were safe</p>` : ""}
        <div class="verdict">${esc(cur.verdict)}</div>
        <p class="cmp">${esc(cur.comparison || "")}</p>
        <p class="scene-line">${esc(sceneLine(cur))}</p>
      </div>
      ${wxRowHtml(cur.ride || {})}
      ${insightHtml(parts, cur.wx)}
    </section>
    ${go.title ? `<p class="call-strip ${esc(go.action || "")}">${esc(go.title)}</p>` : ""}
    ${dashHtml()}
    <section class="block hours-block">
      <header class="curve-head">
        <h2>Next hours</h2>
        ${bestPill()}
      </header>
      ${curveChart(hours, { weather: true, pop: showPop, id: "curve-now" })}
    </section>
    ${cityHtml(cur)}
    <section class="block">
      <h2>Coming days</h2>
      <div class="dayrow">${(state.outlook.days || []).slice(0, 5).map((d) => dayPill(d)).join("")}</div>
    </section>
    ${pulseHtml(cur)}
    <details class="fold">
      <summary>What went into ${cur.score}</summary>
      <div class="factors">${cur.breakdown.map(factorHtml).join("")}</div>
    </details>
    <details class="fold">
      <summary>About this score</summary>
      <p>${esc(sourceNote(cur, state.learning))}</p>
      ${go.detail ? `<p>${esc(go.detail)}</p>` : ""}
      <p class="tiny">On ${historyCount()} dashes here, ${dashSpanLabel()}, higher scores tended to pay better per hour. The per-hour tile is worked out from the score, so the two always agree. One hour can still miss.</p>
      <p class="tiny">Checked every minute. Weather about every 2 minutes. ${esc(formatUpdated(state.clock))}.</p>
      ${badgeHtml()}
    </details>
  `;
}

function dashOptions() {
  const settings = state.log.settings || {};
  return {
    mode: settings.dashMode === "recharge" ? "recharge" : settings.dashMode === "swap" ? "swap" : "one",
    scooterId: settings.scooterId || "gt06",
    spareScooterId: spareScooterIdFor(settings),
    phonePct: clampBatteryPct(settings.phonePct, 100),
    breakPhoneMin: clampBreakMin(settings.breakPhoneMin, 45),
    batteryPct: clampBatteryPct(settings.batteryPct, 100),
    spareBatteryPct: clampBatteryPct(settings.spareBatteryPct, 100),
    rangeOverrides: settings.rangeOverrides || {},
    outUntil: settings.outUntil || "23:59",
  };
}

function battTone(pct, max = 100) {
  const share = max > 0 ? (Number(pct) / max) * 100 : 0;
  if (share >= 70) return "high";
  if (share >= 35) return "mid";
  return "low";
}

function setupOpen(plan) {
  if (!plan?.ok) return true;
  return Boolean(state.dashSetupOpen);
}

function scooterPickHtml(setting, selected, label, excludeId = "") {
  return `<div class="scooter-pick">
    <span class="scooter-pick-label">${esc(label)}</span>
    <div class="scooter-logos${excludeId ? " spare" : ""}" role="group" aria-label="${esc(label)}">
      ${SCOOTERS.filter((row) => row.id !== excludeId).map((row) => {
        const logo = scooterLogo(row.id);
        const on = selected === row.id;
        return `<button type="button" class="scooter-logo${on ? " on" : ""}" data-action="scooter-pick" data-setting="${esc(setting)}" data-scooter="${esc(row.id)}" aria-pressed="${on ? "true" : "false"}" aria-label="${esc(logo.label)}">${logo.svg}</button>`;
      }).join("")}
    </div>
  </div>`;
}

function setupSummary(opts) {
  const scooter = scooterById(opts.scooterId);
  const spare = scooterById(opts.spareScooterId);
  const phone = opts.phonePct >= 100 ? "Full" : `${opts.phonePct}%`;
  const till = opts.outUntil && opts.outUntil !== "23:59" ? ` · Till ${outUntilLabel(opts.outUntil)}` : "";
  if (opts.mode === "swap") return `⚡ ${scooter.shortName} ${opts.batteryPct}% + ${spare.shortName} ${opts.spareBatteryPct}% · 📱 Phone ${phone}${till}`;
  return `⚡ ${scooter.shortName} ${opts.batteryPct}% · 📱 Phone ${phone}${till}`;
}

function persistDashPrefs() {
  saveDashGoalPrefs({ unit: state.dashUnit, hours: state.dashHours, goal: state.dashGoal, orders: state.dashOrders });
}

function dashHtml() {
  const goalMode = state.dashUnit === "goal";
  const ordersMode = state.dashUnit === "orders";
  const value = ordersMode ? (state.dashOrders ?? "") : goalMode ? (state.dashGoal ?? "") : (state.dashHours ?? "");
  const plan = state.dashPlan;
  const opts = dashOptions();
  const open = setupOpen(plan);
  let body = "";
  if (plan && !plan.ok) body = `<p class="err" role="alert">${esc(plan.error)}</p>`;
  else if (plan?.ok) body = dashPlanHtml(plan);
  const details = plan?.ok && (plan.assumptions || []).length
    ? `<button type="button" class="dash-details" data-action="dash-details" aria-expanded="${state.dashNotesOpen ? "true" : "false"}">Assumptions ${state.dashNotesOpen ? "▴" : "▾"}</button>`
    : "";
  return `<section class="block dash-rec" aria-label="Dash recommender">
    <div class="dash-top">
      <h2>Dash recommender</h2>
      ${details}
    </div>
    <form class="dash-form" id="dash-form">
      <div class="dash-ask">
        <input id="dash-hours" type="number" inputmode="decimal" min="${ordersMode ? "1" : goalMode ? "10" : "0.5"}" step="${ordersMode || goalMode ? "1" : "0.5"}" placeholder="${ordersMode ? "10" : goalMode ? "$100" : "Hours"}" aria-label="${ordersMode ? "Order goal" : goalMode ? "Dollar goal" : "Hours"}" enterkeyhint="go" autocomplete="off" value="${esc(value)}">
        <div class="dash-unit" role="group" aria-label="Plan by hours, dollars, or orders">
          <button type="button" class="dash-unit-btn${!goalMode && !ordersMode ? " on" : ""}" data-action="dash-unit" data-unit="hrs" aria-pressed="${!goalMode && !ordersMode ? "true" : "false"}">hrs</button>
          <button type="button" class="dash-unit-btn${goalMode ? " on" : ""}" data-action="dash-unit" data-unit="goal" aria-pressed="${goalMode ? "true" : "false"}">$</button>
          <button type="button" class="dash-unit-btn${ordersMode ? " on" : ""}" data-action="dash-unit" data-unit="orders" aria-pressed="${ordersMode ? "true" : "false"}">orders</button>
        </div>
      </div>
      <button class="primary dash-go" type="submit">Plan it</button>
    </form>
    <div class="dash-modes" role="group" aria-label="Dash mode">
      <button type="button" class="dash-mode${opts.mode === "one" ? " on" : ""}" data-action="dash-mode" data-mode="one" aria-pressed="${opts.mode === "one" ? "true" : "false"}">1 trip</button>
      <button type="button" class="dash-mode${opts.mode === "swap" ? " on" : ""}" data-action="dash-mode" data-mode="swap" aria-pressed="${opts.mode === "swap" ? "true" : "false"}">2nd scooter</button>
      <button type="button" class="dash-mode${opts.mode === "recharge" ? " on" : ""}" data-action="dash-mode" data-mode="recharge" aria-pressed="${opts.mode === "recharge" ? "true" : "false"}">Recharge same</button>
    </div>
    ${plan?.ok ? `<div class="dash-setup-bar">
      <span>${esc(setupSummary(opts))}</span>
      <button type="button" class="dash-adjust" data-action="dash-setup" aria-expanded="${open ? "true" : "false"}">Adjust ${open ? "▴" : "▾"}</button>
    </div>` : ""}
    <div class="dash-setup"${open ? "" : " hidden"}>
      <div class="dash-scooter-row">
        ${scooterPickHtml("scooterId", opts.scooterId, opts.mode === "swap" ? "Scooter 1" : "Scooter")}
        ${needsAllFull(opts) ? `<button type="button" class="dash-all-full" data-action="dash-all-full">All full</button>` : ""}
      </div>
      ${batteryRow("batteryPct", opts.mode === "swap" ? "Scooter 1" : "Battery", opts.batteryPct, scooterById(opts.scooterId))}
      ${opts.mode === "swap" ? `${scooterPickHtml("spareScooterId", opts.spareScooterId, "Scooter 2", opts.scooterId)}
        ${batteryRow("spareBatteryPct", "Scooter 2", opts.spareBatteryPct, scooterById(opts.spareScooterId))}` : ""}
      ${phoneRow(opts.phonePct)}
      ${opts.mode === "one" ? "" : breakPhoneRow(opts.breakPhoneMin)}
      <label class="dash-scooter-pick">Out until
        <select data-setting="outUntil">
          ${OUT_UNTIL_CHOICES.map((row) => `<option value="${esc(row.id)}"${(opts.outUntil || "23:59") === row.id ? " selected" : ""}>${esc(row.label)}</option>`).join("")}
        </select>
      </label>
    </div>
    ${body}
    <div class="dash-foot">
      <button type="button" class="week-link" data-action="week-open">Week plan ›</button>
    </div>
  </section>`;
}

function batteryRow(key, label, pct, scooter) {
  return `<label class="dash-batt" data-tone="${battTone(pct)}">
    <span>${esc(label)}</span>
    <input type="range" min="0" max="100" step="5" value="${esc(String(pct))}" style="--fill:${esc(String(pct))}%" data-setting="${esc(key)}" aria-label="${esc(label)} percent">
    <b data-batt-readout="${esc(key)}">${esc(chargeReadout(pct, scooter))}</b>
  </label>`;
}

function phoneRow(pct) {
  return `<label class="dash-batt" data-tone="${battTone(pct)}">
    <span>Phone</span>
    <input type="range" min="0" max="100" step="5" value="${esc(String(pct))}" style="--fill:${esc(String(pct))}%" data-setting="phonePct" aria-label="Phone percent">
    <b data-batt-readout="phonePct">${esc(phoneReadout(pct))}</b>
  </label>`;
}

function breakPhoneRow(mins) {
  const fill = Math.round((mins / 45) * 100);
  return `<label class="dash-batt" data-tone="${battTone(mins, 45)}">
    <span>Break phone</span>
    <input type="range" min="0" max="45" step="5" value="${esc(String(mins))}" style="--fill:${fill}%" data-setting="breakPhoneMin" aria-label="Break phone minutes">
    <b data-batt-readout="breakPhoneMin">${esc(`${mins}m`)}</b>
  </label>`;
}

function tintSlider(input) {
  const max = Number(input.max) || 100;
  const value = Number(input.value) || 0;
  input.style.setProperty("--fill", `${Math.round((value / max) * 100)}%`);
  const row = input.closest(".dash-batt");
  if (row) row.dataset.tone = battTone(value, max);
}

function needsAllFull(opts) {
  return opts.batteryPct < 100 || opts.spareBatteryPct < 100 || opts.phonePct < 100 || (opts.mode !== "one" && opts.breakPhoneMin !== 45);
}

function payChip(line) {
  return (line.chips || []).find((chip) => /^~\$/.test(chip)) || "";
}

function statChips(line) {
  return (line.chips || []).filter((chip) => !/^~\$/.test(chip));
}

function chargeSpan(line) {
  const hit = (line.chips || []).find((chip) => /^\d+% → \d+%$/.test(chip));
  if (!hit) return null;
  const [from, to] = hit.split("→").map((part) => Number(String(part).replace("%", "").trim()));
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return { from, to, label: hit };
}

function dashPlanHtml(plan) {
  const holiday = plan.holidayNote ? `<p class="week-holiday">${esc(plan.holidayNote)}</p>` : "";
  const wind = plan.windNote ? `<p class="week-callout wind">${esc(plan.windNote)}</p>` : "";
  const skips = (plan.skipNotes || []).map((note) => `<p class="week-callout skip">${esc(note)}</p>`).join("");
  const summary = plan.summary ? `<p class="dash-summary">${esc(plan.summary)}</p>` : "";
  const goalBits = plan.goal
    ? `<p class="dash-goalchip">${esc(plan.goalChip || "")}</p>${plan.payLabel ? `<p class="dash-pay">${esc(plan.payLabel)}</p>` : ""}${plan.cap ? `<p class="dash-goalcap">${esc(plan.cap)}</p>` : ""}`
    : "";
  const items = (plan.lines || []).map((line) => {
    if (line.kind === "go") {
      const pay = payChip(line);
      const chips = statChips(line).map((chip) => `<span>${esc(chip)}</span>`).join("");
      return `<li class="leg" data-band="${esc(line.band || "okay")}">
        <div class="dash-card-top">
          <span class="dash-tag">${esc(line.tag || "LEG")}</span>
          <span class="dash-score ${esc(line.band || "okay")}">${esc(String(line.score ?? ""))} · ${esc(line.verdict || "")}</span>
        </div>
        <div class="dash-head">
          <b class="dash-when">${esc(line.when || line.text)}</b>
          ${pay ? `<span class="dash-pay">${esc(pay)}</span>` : ""}
        </div>
        ${chips ? `<div class="dash-chips">${chips}</div>` : ""}
      </li>`;
    }
    if (line.kind === "charge") {
      const span = chargeSpan(line);
      const phone = (line.chips || []).find((chip) => chip.startsWith("Phone"));
      return `<li class="charge charge-first">
        <div class="dash-card-top">
          <span class="dash-tag home">⚡ ${esc(line.tag || "CHARGE FIRST")}</span>
          ${line.duration ? `<span class="dash-dur">${esc(line.duration)}</span>` : ""}
        </div>
        <b class="dash-when">${esc(line.when || line.text)}</b>
        ${span ? `<div class="dash-chargebar" aria-label="${esc(span.label)}"><em style="width:${span.to}%"></em><i style="width:${span.from}%"></i><span>${esc(span.label)}</span></div>` : ""}
        ${phone ? `<div class="dash-chips"><span>${esc(phone)}</span></div>` : ""}
      </li>`;
    }
    if (line.kind === "turnaround") {
      const chips = (line.chips || []).map((chip) => `<span>${esc(chip)}</span>`).join("");
      return `<li class="charge home-break">
        <div class="dash-card-top">
          <span class="dash-tag home">⌂ ${esc(line.tag || "HOME BREAK")}</span>
          ${line.duration ? `<span class="dash-dur">${esc(line.duration)}</span>` : ""}
        </div>
        <b class="dash-when">${esc(line.when || line.text)}</b>
        ${chips ? `<div class="dash-chips">${chips}</div>` : line.detail ? `<span class="when">${esc(line.detail)}</span>` : ""}
      </li>`;
    }
    if (line.kind === "need") {
      if (plan.cap && (line.text === plan.cap || line.detail === plan.cap)) return "";
      return `<li class="need">
        <div class="dash-card-top"><span class="dash-tag need">${esc(line.tag || "TO DO")}</span></div>
        <b class="dash-when">${esc(line.text)}</b>
        ${line.detail ? `<span class="when">${esc(line.detail)}</span>` : ""}
      </li>`;
    }
    if (line.kind === "skip" || line.kind === "empty") {
      return `<li class="skip"><b>${esc(line.text)}</b>${line.reason ? `<span class="when">${esc(line.reason)}</span>` : ""}</li>`;
    }
    return "";
  }).join("");
  const list = items ? `<ol class="dash-plan">${items}</ol>` : "";
  const rows = (plan.assumptions || []).map((row) => `<div class="dash-assume"><span>${esc(row.label)}</span><b>${esc(row.value)}</b></div>`).join("");
  const assumptions = rows && state.dashNotesOpen ? `<div class="dash-notes">${rows}</div>` : "";
  return `${holiday}${wind}${skips}${summary}${goalBits}${list}${assumptions}`;
}

function persistWeek(patch = {}) {
  state.week = saveWeekPlan({ ...state.week, ...patch });
  return state.week;
}

function weekDates() {
  return scheduledDates(state.clock, state.week.days, state.week.start);
}

function seedCustomHours() {
  const dates = weekDates();
  const dayHours = { ...state.week.dayHours };
  const dayGoals = { ...state.week.dayGoals };
  const dayOrders = { ...(state.week.dayOrders || {}) };
  for (const iso of dates) {
    if (dayHours[iso] == null) dayHours[iso] = state.week.sameHours;
    if (dayGoals[iso] == null) dayGoals[iso] = state.week.sameGoal;
    if (dayOrders[iso] == null) dayOrders[iso] = state.week.sameOrders;
  }
  persistWeek({ dayHours, dayGoals, dayOrders });
}

function weekContext() {
  if (demo) return demoContext().ctx;
  return currentContext();
}

function buildWeekSchedule() {
  const prefs = persistWeek();
  if (prefs.hoursMode === "weekly") {
    const goal = parseWeeklyGoal(prefs.weeklyGoal);
    const cap = parseMaxHours(prefs.maxHours);
    if (goal.error || cap.error) {
      state.weekError = goal.error || cap.error;
      state.weekResult = null;
      renderWeekSheet();
      return;
    }
  } else if (prefs.unit === "orders") {
    if (prefs.hoursMode === "same") {
      const parsed = parseOrderGoal(prefs.sameOrders);
      if (parsed.error) {
        state.weekError = parsed.error;
        state.weekResult = null;
        renderWeekSheet();
        return;
      }
    } else {
      seedCustomHours();
      for (const iso of weekDates()) {
        const n = Number(state.week.dayOrders[iso]);
        if (!Number.isFinite(n) || n < 0) {
          state.weekError = "Enter an order goal, or 0 for a day off.";
          state.weekResult = null;
          renderWeekSheet();
          return;
        }
      }
    }
  } else if (prefs.unit === "goal") {
    if (prefs.hoursMode === "same") {
      const parsed = parseGoalDollars(prefs.sameGoal);
      if (parsed.error) {
        state.weekError = parsed.error;
        state.weekResult = null;
        renderWeekSheet();
        return;
      }
    } else {
      seedCustomHours();
      for (const iso of weekDates()) {
        const n = Number(state.week.dayGoals[iso]);
        if (!Number.isFinite(n) || n < 0) {
          state.weekError = "Enter a dollar goal, or 0 for a day off.";
          state.weekResult = null;
          renderWeekSheet();
          return;
        }
        if (n > 0 && n < 10) {
          state.weekError = "Ask for at least $10, or 0 for a day off.";
          state.weekResult = null;
          renderWeekSheet();
          return;
        }
      }
    }
  } else if (prefs.hoursMode === "same") {
    const parsed = parseWeekHours(prefs.sameHours, { allowZero: false });
    if (parsed.error) {
      state.weekError = parsed.error;
      state.weekResult = null;
      renderWeekSheet();
      return;
    }
  } else {
    seedCustomHours();
    const dates = weekDates();
    for (const iso of dates) {
      const parsed = parseWeekHours(state.week.dayHours[iso], { allowZero: true });
      if (parsed.error) {
        state.weekError = parsed.error;
        state.weekResult = null;
        renderWeekSheet();
        return;
      }
    }
  }
  state.weekError = "";
  const built = planWeek({
    now: state.clock,
    days: state.week.days,
    start: state.week.start,
    hoursMode: state.week.hoursMode,
    unit: state.week.unit,
    sameHours: state.week.sameHours,
    sameGoal: state.week.sameGoal,
    sameOrders: state.week.sameOrders,
    weeklyGoal: state.week.weeklyGoal,
    maxHours: state.week.maxHours,
    dayHours: state.week.dayHours,
    dayGoals: state.week.dayGoals,
    dayOrders: state.week.dayOrders,
    ctx: weekContext(),
    shifts: state.log.shifts,
    options: dashOptions(),
  });
  if (!built?.ok) {
    state.weekError = built?.error || "Could not build that week.";
    state.weekResult = null;
    renderWeekSheet();
    return;
  }
  state.weekResult = built;
  persistWeek({ built: true });
  renderWeekSheet();
}

function weekCardDate(label) {
  return String(label || "").replace(/^(\S+)\s+/, "$1, ");
}

function weekGoalText(chip) {
  return String(chip || "").replace(/^Goal\s+/, "");
}

function weekField(label, value) {
  if (!value) return "";
  return `<div class="week-field"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
}

function weekDayCards(result) {
  return (result.days || []).map((day) => {
    const date = weekCardDate(day.label);
    if (day.skipped) {
      return `<li class="week-day off skipped">
        <div class="week-day-top"><b>${esc(date)}</b><span class="week-skip-actions"><span class="week-off">Skipped</span><button type="button" class="week-restore" data-action="week-restore" data-date="${esc(day.date)}">Restore</button></span></div>
      </li>`;
    }
    if (day.off) {
      const holiday = day.holidayNote || (day.holiday ? day.when : "");
      return `<li class="week-day off${day.holiday ? " holiday" : ""}">
        <div class="week-day-top"><b>${esc(date)}</b><span class="week-off">${esc(holiday || "Day off")}</span></div>
      </li>`;
    }
    const pick = day.pick || 0;
    const choiceCount = day.choices?.length || 1;
    const score = day.score == null ? "" : `<span class="dash-score ${esc(day.band || "okay")}">${esc(String(day.score))} · ${esc(day.verdict || "")}</span>`;
    const confidence = day.tag ? `<span class="week-confidence">${esc(day.tag)}</span>` : "";
    const legs = day.legs || [];
    const split = Boolean(day.split && legs.length);
    const heroLabel = split ? "Total time" : "Time out";
    const heroTime = day.timeOut || day.when || "";
    const heroHours = day.hoursText || "";
    const hero = heroTime
      ? `<div class="week-hero">
          <div>
            <span>${esc(heroLabel)}</span>
            <b>${esc(heroTime)}</b>
            ${heroHours ? `<em>${esc(heroHours)}</em>` : ""}
          </div>
          ${day.payLabel ? `<div class="week-hero-pay"><span>Est. pay</span><b>${esc(day.payLabel)}</b></div>` : ""}
        </div>`
      : `<b class="week-when">${esc(day.when || day.error || "")}</b>`;
    const timeline = split
      ? `<ol class="week-legs">${legs.map((leg) => {
        const detail = [leg.hours ? `(${leg.hours})` : "", leg.scooter ? `Scooter: ${leg.scooter}` : "", leg.orders || ""].filter(Boolean).join(" · ");
        return `<li class="${leg.kind === "break" ? "break" : "leg"}"><span>${esc(leg.label)}</span><b>${esc(leg.when)}</b>${detail ? `<em>${esc(detail)}</em>` : ""}</li>`;
      }).join("")}</ol>`
      : weekField("Scooter", day.scooter || "");
    const goal = day.goalChip ? weekField("Goal", weekGoalText(day.goalChip)) : "";
    const notes = [
      day.holidayNote ? `<p class="week-callout holiday">${esc(day.holidayNote)}</p>` : "",
      day.windNote ? `<p class="week-callout wind">${esc(day.windNote)}</p>` : "",
      ...(day.skipNotes || []).map((note) => `<p class="week-callout skip">${esc(note)}</p>`),
      day.cap && !(day.skipNotes || []).includes(day.cap) ? `<p class="week-callout warn">${esc(day.cap)}</p>` : "",
    ].join("");
    const weekly = Boolean(result.weekly);
    const showFoot = weekly || choiceCount > 1;
    const other = showFoot
      ? `<div class="week-foot">
          ${pick > 0 ? `<span class="week-pick">${pick + 1} of ${choiceCount}</span>` : `<span></span>`}
          <span class="week-foot-actions">
            ${choiceCount > 1 ? `<button type="button" class="week-other" data-action="week-other" data-date="${esc(day.date)}">Other hours</button>` : ""}
            ${weekly ? `<button type="button" class="week-skip" data-action="week-skip" data-date="${esc(day.date)}">Skip day</button>` : ""}
          </span>
        </div>`
      : "";
    return `<li class="week-day" data-band="${esc(day.band || "okay")}">
      <div class="week-day-top">
        <b>${esc(date)}</b>
        <span class="week-pills">${confidence}${score}</span>
      </div>
      ${hero}
      ${timeline}
      ${goal}
      ${notes}
      ${other}
    </li>`;
  }).join("");
}

function renderWeekSheet() {
  const overlay = document.getElementById("week-overlay");
  if (!overlay) return;
  if (!state.weekOpen) {
    overlay.hidden = true;
    overlay.innerHTML = "";
    document.body.classList.remove("week-lock");
    return;
  }
  const prefs = state.week;
  const dates = weekDates();
  const dayPills = [1, 2, 3, 4, 5, 6, 7].map((n) =>
    `<button type="button" class="week-pill${prefs.days === n ? " on" : ""}" data-action="week-days" data-days="${n}" aria-pressed="${prefs.days === n ? "true" : "false"}">${n}</button>`
  ).join("");
  const weeklyMode = prefs.hoursMode === "weekly";
  const goalMode = prefs.unit === "goal";
  const ordersMode = prefs.unit === "orders";
  const customRows = weeklyMode
    ? `<div class="week-goal-inputs">
        <label class="week-hours">Weekly $ goal
          <input id="week-weekly-goal" type="number" inputmode="decimal" min="10" step="10" value="${esc(String(prefs.weeklyGoal ?? 300))}" aria-label="Weekly dollar goal">
        </label>
        <label class="week-hours">Max hours
          <input id="week-max-hours" type="number" inputmode="decimal" min="1" step="0.5" placeholder="Optional" value="${esc(prefs.maxHours === "" || prefs.maxHours == null ? "" : String(prefs.maxHours))}" aria-label="Max hours this week">
        </label>
      </div>`
    : prefs.hoursMode === "custom"
    ? `<div class="week-custom">${dates.map((iso) => {
      const amount = ordersMode ? ordersForDate(prefs, iso) : goalMode ? goalForDate(prefs, iso) : hoursForDate(prefs, iso);
      const label = dayLabel(iso);
      const kind = ordersMode ? "Order goal" : goalMode ? "Dollar goal" : "Hours";
      return `<label class="week-custom-row"><span>${esc(label)}</span><input type="number" inputmode="decimal" min="0" step="${goalMode || ordersMode ? "1" : "0.5"}" data-week-day="${esc(iso)}" value="${esc(String(amount))}" aria-label="${kind} for ${esc(label)}"></label>`;
    }).join("")}</div>`
    : `<label class="week-hours">${ordersMode ? "Orders each day" : goalMode ? "Dollars each day" : "Hours each day"}
        <input id="week-same-hours" type="number" inputmode="decimal" min="${ordersMode || goalMode ? "0" : "0.5"}" step="${ordersMode || goalMode ? "1" : "0.5"}" value="${esc(String(ordersMode ? prefs.sameOrders : goalMode ? prefs.sameGoal : prefs.sameHours))}" aria-label="${ordersMode ? "Orders each day" : goalMode ? "Dollars each day" : "Hours each day"}">
      </label>`;
  const result = state.weekResult;
  const resultHtml = result
    ? `<div class="week-result">
        <p class="week-summary">${esc(result.summary)}</p>
        ${result.note ? `<p class="week-note">${esc(result.note)}</p>` : ""}
        <ol class="week-days">${weekDayCards(result)}</ol>
      </div>`
    : "";
  overlay.hidden = false;
  document.body.classList.add("week-lock");
  overlay.innerHTML = `<button type="button" class="week-backdrop" data-action="week-close" aria-label="Close week plan"></button>
    <div class="week-sheet" role="dialog" aria-modal="true" aria-labelledby="week-title">
      <header class="week-head">
        <h2 id="week-title">Week plan</h2>
        <button type="button" class="week-x" data-action="week-close" aria-label="Close">×</button>
      </header>
      <p class="week-kicker">Best hours for the days you pick. Later days are looser estimates.</p>
      <div class="week-label">Days ahead</div>
      <div class="week-pills-row" role="group" aria-label="Days ahead">${dayPills}</div>
      <div class="week-seg" role="group" aria-label="Start day">
        <button type="button" class="week-seg-btn${prefs.start === "today" ? " on" : ""}" data-action="week-start" data-start="today" aria-pressed="${prefs.start === "today" ? "true" : "false"}">Start today</button>
        <button type="button" class="week-seg-btn${prefs.start === "tomorrow" ? " on" : ""}" data-action="week-start" data-start="tomorrow" aria-pressed="${prefs.start === "tomorrow" ? "true" : "false"}">Start tomorrow</button>
      </div>
      <div class="week-seg modes" role="group" aria-label="Hours mode">
        <button type="button" class="week-seg-btn${prefs.hoursMode === "same" ? " on" : ""}" data-action="week-mode" data-mode="same" aria-pressed="${prefs.hoursMode === "same" ? "true" : "false"}">Same each day</button>
        <button type="button" class="week-seg-btn${prefs.hoursMode === "custom" ? " on" : ""}" data-action="week-mode" data-mode="custom" aria-pressed="${prefs.hoursMode === "custom" ? "true" : "false"}">Custom per day</button>
        <button type="button" class="week-seg-btn${weeklyMode ? " on" : ""}" data-action="week-mode" data-mode="weekly" aria-pressed="${weeklyMode ? "true" : "false"}">Weekly $ Goal</button>
      </div>
      ${weeklyMode ? "" : `<div class="week-seg week-unit" role="group" aria-label="Plan by hours, dollars, or orders">
        <button type="button" class="week-seg-btn${!goalMode && !ordersMode ? " on" : ""}" data-action="week-unit" data-unit="hrs" aria-pressed="${!goalMode && !ordersMode ? "true" : "false"}">hrs</button>
        <button type="button" class="week-seg-btn${goalMode ? " on" : ""}" data-action="week-unit" data-unit="goal" aria-pressed="${goalMode ? "true" : "false"}">$</button>
        <button type="button" class="week-seg-btn${ordersMode ? " on" : ""}" data-action="week-unit" data-unit="orders" aria-pressed="${ordersMode ? "true" : "false"}">orders</button>
      </div>`}
      ${customRows}
      <button type="button" class="primary dash-go week-build" data-action="week-build">Build schedule</button>
      ${result ? `<button type="button" class="week-export" data-action="week-export">Add to calendar</button>` : ""}
      ${state.weekError ? `<p class="err" role="alert">${esc(state.weekError)}</p>` : ""}
      ${resultHtml}
    </div>`;
}

const SKY_THEME = { night: "#070b16", dawn: "#2a2444", day: "#1a4f86", golden: "#3a4038", dusk: "#241c28" };

function applySky(cur) {
  const model = daylightModel();
  const phase = skyPhase(model);
  const wx = skyWeather(cur?.wx);
  document.body.dataset.sky = phase;
  document.body.dataset.wx = wx;
  document.body.dataset.theme = SKY_THEME[phase] || "#15283f";
  const x = 8 + model.frac * 78;
  const y = phase === "night" ? 16 : 40 - Math.sin(Math.min(1, Math.max(0, model.frac)) * Math.PI) * 26;
  document.documentElement.style.setProperty("--sun-x", `${x}%`);
  document.documentElement.style.setProperty("--sun-y", `${y}%`);
}

function daylightModel() {
  const sun = todaySun();
  const rise = sun.sunrise ? sun.sunrise.getTime() : null;
  const set = sun.sunset ? sun.sunset.getTime() : null;
  const now = state.clock.getTime();
  const frac = rise != null && set != null && set > rise ? clamp((now - rise) / (set - rise), 0, 1) : 0.5;
  const u = 1 - frac;
  const x = u * u * 14 + 2 * u * frac * 60 + frac * frac * 106;
  const y = u * u * 50 + 2 * u * frac * 6 + frac * frac * 50;
  return { frac, x, y, rise: splitClock(sun.sunrise), set: splitClock(sun.sunset), before: rise != null && now < rise, after: set != null && now > set };
}

function skyPhase(model) {
  const sun = todaySun();
  const now = state.clock.getTime();
  if (sun.sunrise && now < sun.sunrise.getTime()) {
    return sun.sunrise.getTime() - now < 50 * 60000 ? "dawn" : "night";
  }
  if (sun.sunset && now > sun.sunset.getTime()) {
    return now - sun.sunset.getTime() < 45 * 60000 ? "dusk" : "night";
  }
  if (model.frac < 0.16) return "dawn";
  if (model.frac < 0.62) return "day";
  if (model.frac < 0.9) return "golden";
  return "dusk";
}

function skyWeather(wx) {
  if (!wx) return "clear";
  if (wx.snow || wx.ice || (wx.snowIn || 0) > 0) return "snow";
  if (wx.rain || (wx.pop || 0) >= 45) return "rain";
  if ((wx.pop || 0) >= 18 || /cloud|overcast|fog/i.test(wx.text || "")) return "cloud";
  return "clear";
}

function arcSvg(model) {
  return `<svg class="arc" viewBox="0 0 120 58" aria-hidden="true"><path d="M14 50 Q60 6 106 50" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="3" stroke-linecap="round"/><circle cx="${model.x.toFixed(1)}" cy="${model.y.toFixed(1)}" r="5" fill="#ffe7c2" stroke="#fff6e8" stroke-width="1.2"/></svg>`;
}

function sceneLine(cur) {
  const campus = campusGlance(cur);
  const sun = daylightModel();
  const bits = [];
  if (campus.sub && campus.sub !== "No term dates") bits.push(campus.sub);
  if (sun.set.hm !== "—") bits.push(`sunset ${sun.set.hm}${sun.set.ap ? sun.set.ap[0].toLowerCase() : ""}`);
  const crowd = nextCrowd();
  if (crowd.primary) bits.push(crowd.primary.short);
  return bits.slice(0, 3).join(" · ");
}

function schoolWord(period) {
  if (!period?.label && !period?.kind) return "—";
  const raw = String(period.label || period.kind).replace(/^(fall|spring|winter|summer) /, "");
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function whenShort(date) {
  const when = new Date(date);
  const p = zonedParts(when);
  const today = zonedParts(state.clock);
  const clock = shortClock(when);
  if (p.isoDate === today.isoDate) return clock;
  return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][p.dow]} ${clock}`;
}

function teamName(league) {
  return { nhl: "Flyers", nfl: "Eagles", nba: "Sixers", mlb: "Phillies" }[league] || "Philly";
}

function nextCrowd() {
  const now = state.clock.getTime();
  const horizon = now + 36 * 3600000;
  const events = (state.snapshot?.events || [])
    .filter((e) => !e.allDay && Date.parse(e.end || e.start) > now - 3600000 && Date.parse(e.start) < horizon)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const games = (state.games || state.snapshot?.games || [])
    .filter((g) => Date.parse(g.end || g.start) > now - 3600000 && Date.parse(g.start) < horizon)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const event = events[0];
  const game = games[0];
  const eventBit = event
    ? {
        word: event.venue || "Campus",
        note: `${String(event.title).replace(/^University of Pennsylvania\s+/i, "")} · ${whenShort(event.start)}`,
        short: `${(event.venue || "Campus").replace(/^The /, "")} ${whenShort(event.start)}`,
        tag: "Campus",
      }
    : null;
  const gameBit = game
    ? {
        word: teamName(game.league),
        note: `${game.phiHome ? "Home" : "Away"} ${whenShort(game.start)} · citywide`,
        short: `${teamName(game.league)} ${game.phiHome ? "home" : "away"} ${whenShort(game.start)}`,
        tag: "Pro",
      }
    : null;
  let primary = null;
  let secondary = null;
  if (eventBit && gameBit) {
    const eventFirst = Date.parse(event.start) <= Date.parse(game.start);
    primary = eventFirst ? eventBit : gameBit;
    secondary = eventFirst ? gameBit : eventBit;
  } else {
    primary = eventBit || gameBit;
  }
  return { primary, secondary };
}

function dashSpanLabel() {
  const { first, last } = historySpan();
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const short = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
  return `${short(first)}–${short(last)}`;
}

/** Score for the k-th pay hour: this hour, then each top of the hour after it. */
function scoreForPayHour(k) {
  const outlook = state.outlook;
  if (!outlook?.hours?.length) return null;
  if (k === 0) return outlook.current?.score ?? outlook.hours[0].score;
  const base = Math.floor(state.clock.getTime() / 3600000) + 1 + (k - 1);
  const want = zonedParts(new Date(base * 3600000));
  const hit = outlook.hours.find((h, i) => {
    if (i === 0) return false;
    const p = zonedParts(new Date(h.at));
    return p.isoDate === want.isoDate && p.hour === want.hour;
  });
  return hit ? hit.score : null;
}

function payNow(parts) {
  const minute = parts.hour * 60 + parts.minute;
  return payHours(parts.dow, minute, 8, state.log.shifts).map((h, k) => scoredPay(h, scoreForPayHour(k)));
}

function payLines(est, parts) {
  if (!est?.ok) return { usual: "Too few dashes near this hour", low: "" };
  const usual = `${est.thin ? "Thin · " : ""}usually ${dollars(est.low)}–${dollars(est.high)}`;
  const hint = cvsDoneLine(parts);
  const low = hint || "from the score";
  return { usual, low };
}

function payNote(est, parts) {
  const day = DAY_NAMES[parts.dow] || "this day";
  const weekend = parts.dow === 0 || parts.dow === 6;
  const kin = weekend ? "weekend days" : "weekdays";
  const mix =
    est.sameDow >= 4
      ? `${est.sameDow} ${day} dashes are in this.`
      : est.sameDow === 0
        ? `This leans on other ${kin}.`
        : `${est.sameDow} ${day} dash${est.sameDow === 1 ? "" : "es"}, so other ${kin} fill in.`;
  const thin = est.thin ? " Thin sample, so the range is wide." : "";
  return `${mix}${thin} The dollars are worked out from the score, fit on ${historyCount()} dashes, ${dashSpanLabel()}, including after Nov 9. Usually is about $${currentScoreFit().band} either side of the middle, and a bad hour can land lower. Dash time. Logged shifts feed the score.`;
}

function upcomingPayLine(hours) {
  const bits = [];
  for (const h of hours.slice(1, 6)) {
    if (!h.ok) {
      bits.push(`${clockLabel(h.minute)} —`);
      break;
    }
    if (h.thin) {
      bits.push("later hours are thin");
      break;
    }
    bits.push(`${clockLabel(h.minute)} ${dollars(h.perHour)}`);
  }
  return bits.join(" · ");
}

function twoHourCell(hours) {
  const now = hours[0];
  const next = hours[1];
  if (!now?.ok || !next?.ok) {
    return `<article class="cell outing"><header><span>Next 2 hr</span><span>Est.</span></header><b>—</b><p>Too few dashes</p></article>`;
  }
  const sum = dollars(now.perHour + next.perHour);
  const thin = now.thin || next.thin ? "Thin. " : "";
  const line = `${dollars(now.perHour)} this hour + ${dollars(next.perHour)} at ${clockLabel(next.minute)}`;
  return `<article class="cell outing"><header><span>Next 2 hr</span><span>Est.</span></header><b>${sum}</b><p>${thin}${esc(line)}</p></article>`;
}

function earnCell(parts, hours) {
  const est = hours[0];
  if (!est?.ok) {
    return `<article class="cell earn"><header><span>Per hour</span><span>Est.</span></header><b>—</b><p>Too few dashes near this hour</p></article>`;
  }
  const value = dollars(est.perHour);
  const lines = payLines(est, parts);
  const label = `Estimated ${value} per hour, ${lines.usual}, ${lines.low}`;
  return `<details class="cell earn">
    <summary aria-label="${esc(label)}">
      <header><span>Per hour</span><span>Est.</span></header>
      <b>${value}<small>/hr</small></b>
      <p>${esc(lines.usual)}</p>
      <p>${esc(lines.low)}</p>
    </summary>
    <p>${esc(upcomingPayLine(hours))}</p>
    <p class="tiny">${esc(payNote(est, parts))}</p>
  </details>`;
}

function cityHtml(cur) {
  const campus = campusGlance(cur);
  const dry = currentDry();
  const model = daylightModel();
  const crowd = nextCrowd();
  const comp = cur.scaled?.competition || 0;
  const compWord = comp > 0 ? "Fewer out" : comp < 0 ? "More out" : "Usual";
  const parts = cur.parts || zonedParts(state.clock);
  const breakFill = dry ? (dry.during ? 100 : clamp(((14 - dry.until) / 14) * 100, 6, 100)) : 0;
  const campusBody = `
    <div class="schools">
      <div class="school penn"><b>Penn</b><em>${esc(schoolWord(cur.penn))}</em></div>
      <div class="school drexel"><b>Drexel</b><em>${esc(schoolWord(cur.drexel))}</em></div>
    </div>
    ${dry ? `<div class="breakbar" title="Campus calendar"><i style="width:${breakFill.toFixed(0)}%"></i></div><p>${dry.during ? `${dry.left}d left` : `${dry.until}d to`} ${esc(shortDryTitle(dry))}</p>` : `<p>${esc(campus.sub)}</p>`}`;
  const campusCard = dry
    ? `<details class="cell campus"><summary><header><span>Campus</span><button class="texty" type="button" data-action="dismiss-dry" data-id="${esc(dry.id)}">Hide</button></header>${campusBody}</summary><p>${esc(dry.title)}. ${esc(dry.reason)}</p></details>`
    : `<article class="cell campus"><header><span>Campus</span><span>Calendars</span></header>${campusBody}</article>`;
  const hours = payNow(parts);
  const crowdBody = crowd.primary
    ? `<p class="tag">${esc(crowd.primary.tag)}</p><b>${esc(crowd.primary.word)}</b><p>${esc(crowd.primary.note)}</p>${crowd.secondary ? `<p class="tiny">${esc(crowd.secondary.short)}</p>` : ""}`
    : `<b>Quiet</b><p>No campus let-out or pro game in the next 36 hours</p>`;
  return `<section class="city" aria-label="University City right now">
    ${campusCard}
    <article class="cell light"><header><span>Daylight</span></header>${arcSvg(model)}<p class="arc-labels"><span>${esc(model.rise.hm)}</span><span>set ${esc(model.set.hm)}${esc(model.set.ap.toLowerCase())}</span></p></article>
    ${earnCell(parts, hours)}
    <article class="cell crowd"><header><span>Out there</span></header>${crowdBody}</article>
    ${twoHourCell(hours)}
    <article class="cell scooters"><header><span>Other scooters</span><span>Est.</span></header><b>${esc(compWord)}</b></article>
  </section>`;
}

function spanLabel(startIso, endIso) {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const today = zonedParts(state.clock).isoDate;
  const day = zonedParts(start).isoDate === today ? "" : `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][zonedParts(start).dow]} `;
  return `${day}${shortClock(start)}–${shortClock(end)}`;
}

function bestPill() {
  const best = state.outlook.windows?.[0];
  if (!best) return "";
  return `<button type="button" class="best-pill" data-action="bar" data-iso="${esc(best.start)}" data-band="${esc(best.band || "")}">Best ${best.avg} · ${esc(spanLabel(best.start, best.end))}</button>`;
}

function curveChart(hours, opts) {
  const col = opts.weather ? 50 : 46;
  const track = opts.weather ? 48 : 64;
  const w = Math.max(1, hours.length) * col;
  const coords = hours.map((h, i) => {
    const x = i * col + col / 2;
    const y = track - Math.max(4, Math.min(track, (h.score / 100) * track));
    return [x, y];
  });
  const line = coords.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
  const area = `${line} L${(w - col / 2).toFixed(1)},${track} L${(col / 2).toFixed(1)},${track} Z`;
  const id = opts.id || "curve-fill";
  return `<div class="chart-scroll"><div class="chart-inner" style="width:${w}px">
    <svg class="curve-svg" viewBox="0 0 ${w} ${track}" width="${w}" height="${track}" aria-hidden="true">
      <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="rgba(255,214,160,0.42)"/><stop offset="100%" stop-color="rgba(255,214,160,0)"/></linearGradient></defs>
      <path d="${area}" fill="url(#${id})"/>
      <path d="${line}" fill="none" stroke="rgba(255,236,210,0.95)" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round"/>
    </svg>
    <div class="chart${opts.weather ? " mini" : ""}">${hours.map((h) => barHtml(h, opts)).join("")}</div>
  </div></div>`;
}

function todaySun() {
  const parts = zonedParts(state.clock);
  return sunTimes(parts.year, parts.month, parts.day, HOME.lat, HOME.lon);
}

function splitClock(date) {
  if (!date) return { hm: "—", ap: "" };
  const [hm, ap] = formatTime(date).split(" ");
  return { hm: hm || "—", ap: ap || "" };
}

function shortClock(date) {
  const [hm, ap] = formatTime(date).split(" ");
  const compact = (hm || "").replace(":00", "");
  const mark = ap === "PM" ? "p" : ap === "AM" ? "a" : "";
  return `${compact}${mark}`;
}

function shortDryTitle(dry) {
  const known = {
    "winter-both-2026": "Winter break",
    "winter-penn-2027": "Penn still out",
    "penn-spring-2027": "Penn spring break",
    "drexel-spring-2027": "Drexel break",
    "penn-leaves-2027": "Penn term over",
    "summer-2027": "Summer lull",
  };
  return known[dry.id] || dry.title;
}

function windBits(ride) {
  const windN = Number.isFinite(ride?.windMph) ? Math.round(ride.windMph) : null;
  const gustN = Number.isFinite(ride?.gustMph) ? Math.round(ride.gustMph) : null;
  const gusty = gustN != null && windN != null && gustN >= 12 && gustN >= windN + 6;
  const source = ride?.gustSource === "measured" ? "measured" : ride?.gustSource === "forecast" ? "forecast" : "";
  const gustNamed = ride?.gustReported !== false && gustN != null && (gusty || source);
  let sub = "wind";
  if (gustNamed) sub = source ? `${source} gust ${gustN}` : `gust ${gustN}`;
  else if (source) sub = `${source} wind`;
  return {
    value: windN == null ? "—" : `${windN}<small> mph</small>`,
    sub,
  };
}

function insightHtml(parts, wx) {
  const view = insightView(parts, wx);
  if (!view) return "";
  return `<p class="playbook"><b>${esc(view.headline)}</b><span>${esc(view.detail)}</span></p>`;
}

function rainBits(ride) {
  if (ride?.rainSource === "measured") return { value: ride.rainWord || "—", sub: "measured" };
  const pop = ride?.pop == null ? "—" : `${Math.round(ride.pop)}%`;
  return { value: pop, sub: ride?.rainSource === "forecast" ? "forecast" : "rain" };
}

function wxRowHtml(ride) {
  const temp = ride.tempF == null ? "—" : `${Math.round(ride.tempF)}°`;
  const wind = windBits(ride);
  const rain = rainBits(ride);
  const set = splitClock(todaySun().sunset);
  const sunset = set.hm === "—" ? "—" : `${set.hm}<small>${esc(set.ap)}</small>`;
  return `<div class="wx-row">
    <div><b>${esc(temp)}</b><span>temp</span></div>
    <div><b>${wind.value}</b><span>${esc(wind.sub)}</span></div>
    <div><b>${esc(rain.value)}</b><span>${esc(rain.sub)}</span></div>
    <button type="button" data-action="view" data-view="scooter"><b>${sunset}</b><span>sunset</span></button>
  </div>`;
}

function campusGlance(cur) {
  const penn = cur.penn;
  const drexel = cur.drexel;
  const rank = { finals: 5, reading: 4, break: 3, commencement: 3, summer: 2, orientation: 2, session: 1 };
  const top = [penn, drexel].filter(Boolean).sort((a, b) => (rank[b.kind] || 0) - (rank[a.kind] || 0))[0];
  const headline = {
    finals: "Finals",
    reading: "Reading",
    break: "Break",
    summer: "Summer",
    orientation: "Move-in",
    session: "In session",
    commencement: "Graduation",
  }[top?.kind] || "Campus";
  const bit = (school, period) => (period?.label ? `${school} ${String(period.label).replace(/^(fall|spring|winter|summer) /, "")}` : "");
  const sub = [bit("Penn", penn), bit("Drexel", drexel)].filter(Boolean).join(" · ") || "No term dates";
  return { headline, sub };
}

function rainGlance(hours) {
  const hit = (hours || []).slice(0, 12).find((h) => h.wx && (h.wx.ice || h.wx.snow || h.wx.rain || (h.wx.pop || 0) >= 30));
  if (!hit) return { value: "None", sub: "next 12 hours", band: "" };
  const sub = hit.leadHours ? shortClock(new Date(hit.at)) : "right now";
  if (hit.wx.ice) return { value: "Ice", sub, band: "fire" };
  if (hit.wx.snow) return { value: "Snow", sub, band: "hot" };
  const pop = Number.isFinite(hit.wx.pop) ? `${Math.round(hit.wx.pop)}%` : "Rain";
  return { value: pop, sub, band: (hit.wx.pop || 0) >= 50 ? "hot" : "" };
}

function glanceTiles(cur) {
  const best = state.outlook.windows?.[0];
  const campus = campusGlance(cur);
  const ride = cur.ride || {};
  const plan = state.outlook.rangePlan || {};
  const rain = rainGlance(state.outlook.hours);
  const safety = safetyShort(cur.safety?.level);
  const rideBand = cur.safety?.level === "stop" || cur.safety?.level === "poor" ? "fire" : cur.safety?.level === "caution" ? "hot" : "";
  const feels = ride.feelsLikeF == null ? "" : `feels ${ride.feelsLikeF}°`;
  const rangeBit = plan.rangeMi == null ? feels || "range" : `${plan.rangeMi} mi${feels ? ` · ${feels}` : ""}`;
  const pace = plan.pace == null ? "—" : String(plan.pace);
  const paceSub = plan.miles == null ? "orders / hour" : `${plan.miles} mi · ${plan.hours}h`;
  return [
    tile("Best window", best ? String(best.avg) : "—", best ? `${best.label} · ${best.verdict}` : "Nothing strong soon", best ? { iso: best.start, band: best.band } : { view: "hours" }),
    tile("Campus", campus.headline, campus.sub, {}),
    tile("Ride", safety, rangeBit, { view: "scooter", band: rideBand }),
    tile("Rain", rain.value, rain.sub, { view: "scooter", band: rain.band }),
    tile("Pace", pace, paceSub, { view: "scooter" }),
  ].join("");
}

function tile(kicker, value, sub, { view = "", band = "", iso = "" } = {}) {
  const action = iso ? ` data-action="bar" data-iso="${esc(iso)}"` : view ? ` data-action="view" data-view="${esc(view)}"` : "";
  const tag = action ? "button" : "div";
  const type = action ? ` type="button"` : "";
  const bandAttr = band ? ` data-band="${esc(band)}"` : "";
  return `<${tag} class="tile"${type}${action}${bandAttr}><span>${esc(kicker)}</span><b>${esc(value)}</b><em>${esc(sub)}</em></${tag}>`;
}

function dayPill(d) {
  const name = (d.label || "").split(",")[0];
  const when = shortClock(new Date(d.at));
  return `<button type="button" class="daypill" data-action="bar" data-iso="${esc(d.at)}" data-band="${esc(d.band || "")}"><span>${esc(name)}</span><b>${d.peak}</b><em>${esc(when)}</em></button>`;
}

function flagHtml(items) {
  const kept = (items || []).filter((item) => item.type !== "sunset" && item.type !== "spike");
  if (!kept.length) return "";
  return `<div class="flags">${kept.map((item) => {
    const extra = item.type === "weather" ? "" : item.detail;
    return `<p class="flag ${esc(item.type)}"><strong>${esc(item.title)}</strong>${extra ? `<span>${esc(extra)}</span>` : ""}</p>`;
  }).join("")}</div>`;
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
  const n = dry.during ? dry.left : dry.until;
  const unit = dry.during ? (n === 1 ? "day left" : "days left") : n === 1 ? "day away" : "days away";
  return `<details class="dry-chip ${esc(dry.level)}">
    <summary aria-label="${esc(dry.title)}">
      <span class="dry-num"><b>${n}</b><span>${esc(unit)}</span></span>
      <span class="dry-copy"><strong>${esc(shortDryTitle(dry))}</strong><span>${esc(dry.dates)}</span></span>
      <button class="texty" type="button" data-action="dismiss-dry" data-id="${esc(dry.id)}">Hide</button>
    </summary>
    <p>${esc(dry.title)}. ${esc(dry.reason)}</p>
    <p class="tiny">${esc(dry.save)}</p>
  </details>`;
}

function pulseHtml(cur) {
  const current = activePulse(cur);
  const buttons = PULSE_CHOICES.map((choice) => {
    const on = current?.choice === choice.id;
    return `<button type="button" class="pulse-btn${on ? " on" : ""}" data-action="pulse" data-choice="${choice.id}" aria-pressed="${on ? "true" : "false"}">${choice.label}</button>`;
  }).join("");
  const saved = current
    ? `<p class="tiny">Saved ${esc(current.label || "")} · ${Math.round(current.userScore)}</p>`
    : "";
  return `<section class="pulse" aria-label="How is it right now">
    <h2>Rate this hour</h2>
    <div class="pulse-row">${buttons}</div>
    ${saved}
  </section>`;
}

function activePulse(cur) {
  const matches = (state.log.pulses || []).filter((p) => p.isoDate === cur.parts.isoDate && p.bucket === cur.bucket);
  matches.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return matches[0] || null;
}

function badgeHtml() {
  if (typeof navigator === "undefined" || !("setAppBadge" in navigator) || typeof Notification === "undefined") return "";
  if (Notification.permission === "granted") return "";
  if (Notification.permission === "denied") return `<p class="fine">The icon badge is off in Settings.</p>`;
  return `<button class="ghost badge-btn" type="button" data-action="badge">Show the score on the icon</button>`;
}

function hoursDryNote() {
  const iso = zonedParts(state.clock).isoDate;
  const stretch = activeDryStretch(iso);
  if (!stretch) return "";
  const dry = describeDry(stretch, iso);
  const n = dry.during ? dry.left : dry.until;
  const when = dry.during ? `${n}d left` : `${n}d away`;
  return `<details class="fold dry-fold ${esc(dry.level)}"><summary>${esc(when)} · ${esc(shortDryTitle(dry))}</summary><p>${esc(dry.title)}. ${esc(dry.dates)}. ${esc(dry.reason)}</p><p class="tiny">${esc(dry.save)}</p></details>`;
}

function barHtml(h, opts = {}) {
  const on = state.lookup?.anchor === h.at ? " on" : "";
  const when = shortClock(new Date(h.at));
  const tempN = h.wx?.tempF;
  const temp = Number.isFinite(tempN) ? `${Math.round(tempN)}°` : "—";
  const popN = Number.isFinite(h.wx?.pop) ? Math.round(h.wx.pop) : null;
  const weather = opts.weather
    ? `<small class="bar-temp">${esc(temp)}</small>${opts.pop ? `<small class="bar-pop${popN >= 40 ? " wet" : ""}">${popN == null ? "" : `${popN}%`}</small>` : ""}`
    : "";
  const bits = [`${when}`, `score ${h.score}`];
  if (opts.weather && temp !== "—") bits.push(temp);
  if (opts.pop && popN != null) bits.push(`rain ${popN}%`);
  const pay = payAt(h.at, h.score);
  if (pay) bits.push(pay);
  const mark = holdMark(h);
  if (mark) bits.push(h.safety.call || "ride override");
  return `<button type="button" class="bar${on}" data-action="bar" data-iso="${esc(h.at)}" data-band="${esc(h.band)}" style="--h:${h.score}" aria-label="${esc(bits.join(", "))}"><b class="bar-score">${h.score}</b>${weather}${mark}<span class="bar-track"><i></i></span><em>${esc(when)}</em></button>`;
}

function holdMark(h) {
  const level = h.safety?.level;
  if (level !== "stop" && level !== "poor") return "";
  const gust = (h.safety.trips || []).some((t) => t.id === "gust");
  if (gust) {
    return `<svg class="bar-gust" viewBox="0 0 16 12" aria-hidden="true"><path d="M1 3.2h8.2a1.8 1.8 0 1 0-1.5-1.8M1 6.2h12a1.8 1.8 0 1 1-1.5 1.8M1 9.2h6.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
  }
  return `<i class="bar-hold" aria-hidden="true"></i>`;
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
  const days = state.outlook.days || [];
  root.innerHTML = `
    ${hoursDryNote()}
    ${result ? lookupHtml(result) : ""}
    <section class="block">
      <h2>48 hours</h2>
      ${curveChart(state.outlook.hours.slice(0, 48), { id: "curve-hours" })}
    </section>
    <section class="block">
      <h2>Best blocks</h2>
      ${windows.length ? `<div class="tiles">${windows.map(windowTile).join("")}</div>` : `<p class="cmp">No strong block in the next two days.</p>`}
    </section>
    <section class="block">
      <h2>Coming days</h2>
      <div class="dayrow">${days.map((d) => dayPill(d)).join("")}</div>
    </section>
    <details class="fold" ${state.lookup.error ? "open" : ""}>
      <summary>Check a window</summary>
      <form class="form" id="lookup-form">
        <label>Date<input type="date" data-lookup="date" value="${esc(state.lookup.date)}"></label>
        <div class="row">
          <label>Start<input type="time" data-lookup="start" value="${esc(state.lookup.start)}"></label>
          <label>End<input type="time" data-lookup="end" value="${esc(state.lookup.end)}"></label>
        </div>
        <button class="primary" type="button" data-action="lookup">See this window</button>
        ${state.lookup.error ? `<p class="err">${esc(state.lookup.error)}</p>` : ""}
      </form>
    </details>
    ${lightFold()}
    ${upcomingHtml()}
    ${cityDeskHtml()}
  `;
}

function windowTile(w) {
  return tile(`${w.verdict} · ${w.hours}h`, String(w.avg), spanLabel(w.start, w.end), { iso: w.start, band: w.band });
}

function lightFold() {
  const light = state.outlook.underserved || [];
  if (!light.length) return "";
  return `<details class="fold"><summary>Lighter competition</summary>${light.map((w) => `<p><strong>${esc(w.label)} · ${w.avg}</strong></p><p class="tiny">${esc(w.detail)}</p>`).join("")}</details>`;
}

function payAt(iso, score) {
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return "";
  const parts = zonedParts(when);
  const est = scoredPay(estimatePay(parts.dow, parts.hour * 60 + parts.minute, state.log.shifts), score);
  if (!est.ok) return "";
  const thin = est.thin ? ", thin sample" : "";
  return `about ${dollars(est.perHour)} per hour estimate, usually ${dollars(est.low)} to ${dollars(est.high)}${thin}`;
}

function lookupPayLine(result) {
  const start = new Date(result.start);
  if (Number.isNaN(start.getTime())) return "";
  const parts = zonedParts(start);
  const est = scoredPay(estimatePay(parts.dow, parts.hour * 60 + parts.minute, state.log.shifts), result.score);
  if (!est.ok) return `<p>Too few past dashes started near this window to estimate pay.</p>`;
  const basis = `${est.thin ? "Thin sample. " : ""}Usually ${dollars(est.low)}–${dollars(est.high)}, worked out from the score.`;
  return `<p>Estimate, dash time: ${esc(`${dollars(est.perHour)}/hr`)}. ${esc(basis)}</p>`;
}

function lookupHtml(result) {
  const range = `About ${result.score}, ±${result.uncertainty}`;
  const span = `${formatTime(new Date(result.start))}–${formatTime(new Date(result.end))}`;
  const honesty = windowHonesty(result);
  return `<article class="lookup-result" data-band="${esc(result.band || "")}">
    <div class="lookup-head">
      <div class="lookup-score">${result.score}</div>
      <div>
        <div class="verdict">${esc(result.verdict)}</div>
        <p class="cmp">${esc(span)}</p>
        <p class="tiny">${esc(range)}</p>
      </div>
    </div>
    ${lookupPayLine(result)}
    <details class="fold flat">
      <summary>Why this window</summary>
      <p>${esc(result.why || "")}</p>
      <p>${esc(result.comparison || "")}</p>
      <p>${esc(honesty)}</p>
      ${result.campusLabel ? `<p>${esc(result.campusLabel)}</p>` : ""}
      <div class="factors">${(result.breakdown || []).map(factorHtml).join("")}</div>
    </details>
  </article>`;
}

function cityDeskHtml() {
  const items = state.snapshot?.headlines || [];
  const local = items.filter((h) => /Triangle|Billy Penn|WHYY/i.test(h.source || ""));
  const picked = (local.length ? local : items).slice(0, 3);
  if (!picked.length) return "";
  return `<details class="fold"><summary>Around town</summary>${picked.map((h) => `<p><strong>${esc(h.source)}</strong> ${esc(h.title)}</p>`).join("")}<p class="tiny">Headlines move the score only for a local disruption.</p></details>`;
}

function upcomingHtml() {
  const events = (state.snapshot?.events || []).filter((e) => !e.allDay && Date.parse(e.start) > Date.now() - 3600000).slice(0, 4);
  const games = (state.games || state.snapshot?.games || []).filter((g) => Date.parse(g.start) > Date.now() - 3600000).slice(0, 4);
  if (demo === "fire") {
    return `<details class="fold" open><summary>On the calendar</summary><p><strong>The Palestra · 33rd & Walnut</strong> Penn men's basketball lets out around 7:00 PM in this preview.</p></details>`;
  }
  const rows = [
    ...events.map((e) => `<p><strong>${esc(e.venue)}</strong> ${esc(e.title)} · ${esc(formatWhen(new Date(e.start)))}${e.hint ? ` · ${esc(e.hint)}` : ""}</p>`),
    ...games.map((g) => `<p><strong>${esc(g.name)}</strong> ${esc(formatWhen(new Date(g.start)))} · ${g.phiHome ? "home" : "away"}</p>`),
  ];
  if (!rows.length) return "";
  return `<details class="fold"><summary>On the calendar</summary>${rows.join("")}</details>`;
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
  const alerts = (state.weather?.alerts || state.snapshot?.alerts || []).slice(0, 3);
  const aqi = state.weather?.aqi ?? state.snapshot?.aqi;
  const set = splitClock(sun.sunset);
  const rise = splitClock(sun.sunrise);
  const wind = windBits(ride);
  root.innerHTML = `
    <section class="vista slim" data-visual="${esc(cur.visual || "")}">
      <div class="vista-sky" aria-hidden="true"><i class="orb"></i><svg class="skyline" viewBox="0 0 360 46" preserveAspectRatio="none"><path d="M0 46V28h18V16h16v12h14V8h22v18h16V14h18v16h24V10h20v18h22V6h18v20h28V12h16v14h22V18h24v12h18V20h22v8h18V46Z"/></svg></div>
      <div class="vista-copy">
        <div class="safety-word">${esc(cur.safety.call || safetyWord(cur.safety.level))}</div>
        <p class="cmp">${esc(cur.safety.label || "")}</p>
        ${arcSvg(daylightModel())}
      </div>
    </section>
    <div class="wx-row">
      <div><b>${ride.tempF == null ? "—" : Math.round(ride.tempF) + "°"}</b><span>temp</span></div>
      <div><b>${ride.feelsLikeF == null ? "—" : ride.feelsLikeF + "°"}</b><span>feels like</span></div>
      <div><b>${wind.value}</b><span>${esc(wind.sub)}</span></div>
      <div><b>${aqi == null ? "—" : Math.round(aqi)}</b><span>air quality</span></div>
    </div>
    <div class="tiles">
      ${tile("Sunset", set.hm, set.ap || "today")}
      ${tile("Sunrise", rise.hm, rise.ap || "today")}
      ${tile("Range", plan.rangeMi == null ? "—" : `${plan.rangeMi} mi`, `of ${mildRangeFor(state.log.settings)} on a mild day`)}
      ${tile("This dash", plan.miles == null ? "—" : `${plan.miles} mi`, plan.pace == null ? "riding" : `${plan.pace}/hr · ${plan.hours}h`)}
    </div>
    <section class="block">
      <h2>Pack</h2>
      ${scooterPickHtml("scooterId", state.log.settings.scooterId || "gt06", "This scooter")}
      <p class="tiny" data-scooter-spec>${esc(scooterSpecLine(scooterById(state.log.settings.scooterId)))}</p>
      <label>Mild-day range, miles
        <input type="number" min="5" max="60" step="1" data-setting="usualRangeMi" value="${esc(String(mildRangeFor(state.log.settings)))}">
      </label>
    </section>
    <details class="fold">
      <summary>Range note</summary>
      <p>${esc(plan.advice || "No temperature yet, so the range estimate is off.")}</p>
      <p class="tiny">Cold-weather loss is an estimate from published lithium-ion behavior, not a test of your scooter. A typical order is about 1.7 miles ridden.</p>
    </details>
    ${alerts.length ? `<section class="block"><h2>Weather alerts</h2>${alerts.map((a) => `<p class="flag"><strong>${esc(a.event)}</strong>${a.headline ? `<span>${esc(a.headline)}</span>` : ""}</p>`).join("")}</section>` : ""}
  `;
}

function safetyWord(level) {
  return { good: "Good to ride", caution: "Caution", poor: "Rough", stop: "Don't ride", unknown: "Unknown" }[level] || "Unknown";
}

function safetyShort(level) {
  return { good: "Good", caution: "Caution", poor: "Rough", stop: "Stop", unknown: "—" }[level] || "—";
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
    <h2 class="section-title">Shifts</h2>
    ${shifts.length ? shifts.map(shiftHtml).join("") : `<p class="why">No shifts yet. After a dash, log what you made, or rate the hour from Now.</p>`}
    </section>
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
    <details class="fold">
      <summary>What it learned</summary>
      ${lines.map((l) => `<p>${esc(l)}</p>`).join("")}
    </details>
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
    const fresh = realizedFromShift(ordered[i]);
    const realized = fresh.weight > 0 ? fresh.value : ordered[i].realized;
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
  g.fillStyle = THEME[visual] || "#15283f";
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

function hasForecast() {
  return Boolean(state.snapshot?.weatherHours && Object.keys(state.snapshot.weatherHours).length);
}

function paintOpening(opening) {
  const root = document.getElementById("view-now");
  if (!root || !opening) return;
  if (opening.kind === "saved") {
    document.body.dataset.visual = opening.visual || "okay";
    const when = opening.at ? `Saved ${formatWhen(new Date(opening.at))}` : "Saved on this phone";
    root.innerHTML = `<section class="vista" data-visual="${esc(opening.visual || "okay")}" aria-label="Saved score ${esc(String(opening.score))}"><div class="vista-copy"><div class="score">${esc(String(opening.score))}</div><div class="verdict">${esc(opening.verdict || "")}</div><p class="cmp">${esc(when)}</p></div></section>`;
    state.heldScore = true;
    state.bootFailed = false;
  } else {
    state.heldScore = false;
    root.innerHTML = `<p class="cmp">${esc(opening.text || "Opening the forecast…")}</p>`;
  }
  renderStatus();
}

async function loadSnapshot() {
  const res = await fetch(appUrl("data/snapshot.json"), { cache: "no-store", signal: abortAfter(NETWORK_TIMEOUT_MS) });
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
      window.scrollTo(0, 0);
    } else if (action === "refresh") {
      await refreshNow();
    } else if (action === "dash-all-full") {
      state.log.settings.batteryPct = 100;
      state.log.settings.spareBatteryPct = 100;
      state.log.settings.phonePct = 100;
      state.log.settings.breakPhoneMin = 45;
      saveLog(state.log);
      if (state.dashAsked) recompute();
      else renderNow();
    } else if (action === "dash-setup") {
      state.dashSetupOpen = !state.dashSetupOpen;
      renderNow();
    } else if (action === "dash-details") {
      state.dashNotesOpen = !state.dashNotesOpen;
      renderNow();
    } else if (action === "scooter-pick") {
      const id = scooterById(el.dataset.scooter).id;
      if (el.dataset.setting === "spareScooterId") {
        if (id === scooterById(state.log.settings.scooterId).id) return;
        state.log.settings.spareScooterId = spareScooterIdFor({ scooterId: state.log.settings.scooterId, spareScooterId: id });
        saveLog(state.log);
        state.weekResult = null;
        if (state.dashAsked) recompute();
        else renderNow();
      } else {
        state.log.settings = { ...state.log.settings, ...applyScooterChoice(state.log.settings, id) };
        state.log.settings.spareScooterId = spareScooterIdFor(state.log.settings);
        saveLog(state.log);
        state.weekResult = null;
        recompute();
        renderScooter();
        renderNow();
      }
    } else if (action === "dash-mode") {
      state.log.settings.dashMode = el.dataset.mode === "recharge" ? "recharge" : el.dataset.mode === "swap" ? "swap" : "one";
      state.log.settings.dashModeReady = true;
      saveLog(state.log);
      if (state.dashAsked) recompute();
      else renderNow();
    } else if (action === "dismiss-dry") {
      const iso = zonedParts(state.clock).isoDate;
      state.log.settings.dryDismissed = { id: el.dataset.id, on: iso };
      saveLog(state.log);
      recompute();
    } else if (action === "week-open") {
      state.weekOpen = true;
      if (state.week.hoursMode === "custom") seedCustomHours();
      if (state.week.built) buildWeekSchedule();
      else renderWeekSheet();
    } else if (action === "week-close") {
      state.weekOpen = false;
      renderWeekSheet();
    } else if (action === "week-days") {
      persistWeek({ days: Number(el.dataset.days) });
      if (state.week.hoursMode === "custom") seedCustomHours();
      if (state.week.built) buildWeekSchedule();
      else renderWeekSheet();
    } else if (action === "week-start") {
      persistWeek({ start: el.dataset.start === "tomorrow" ? "tomorrow" : "today" });
      if (state.week.hoursMode === "custom") seedCustomHours();
      if (state.week.built) buildWeekSchedule();
      else renderWeekSheet();
    } else if (action === "week-mode") {
      persistWeek({ hoursMode: el.dataset.mode === "custom" ? "custom" : el.dataset.mode === "weekly" ? "weekly" : "same" });
      if (state.week.hoursMode === "custom") seedCustomHours();
      if (state.week.built) buildWeekSchedule();
      else renderWeekSheet();
    } else if (action === "week-unit") {
      persistWeek({ unit: el.dataset.unit === "goal" ? "goal" : el.dataset.unit === "orders" ? "orders" : "hrs" });
      if (state.week.hoursMode === "custom") seedCustomHours();
      if (state.week.built) buildWeekSchedule();
      else renderWeekSheet();
    } else if (action === "dash-unit") {
      const input = document.getElementById("dash-hours");
      if (input) {
        if (state.dashUnit === "goal") state.dashGoal = input.value;
        else if (state.dashUnit === "orders") state.dashOrders = input.value;
        else state.dashHours = input.value;
      }
      state.dashUnit = el.dataset.unit === "goal" ? "goal" : el.dataset.unit === "orders" ? "orders" : "hrs";
      persistDashPrefs();
      if (state.dashAsked) recompute();
      else renderNow();
    } else if (action === "week-other") {
      const day = state.weekResult?.days?.find((row) => row.date === el.dataset.date);
      if (day?.choices?.length > 1) {
        const next = applyWeekChoice(day, (day.pick || 0) + 1);
        if (state.weekResult.weekly) {
          const locks = { ...(state.weekResult.locks || {}), [day.date]: next };
          state.weekResult = rebalanceWeeklyGoal(state.weekResult, {
            skipped: state.weekResult.skipped || [],
            locks,
          });
        } else {
          state.weekResult = refreshWeekTotals({
            ...state.weekResult,
            days: state.weekResult.days.map((row) => (row.date === day.date ? next : row)),
          });
        }
        renderWeekSheet();
      }
    } else if (action === "week-skip") {
      if (!state.weekResult?.weekly) return;
      const locks = { ...(state.weekResult.locks || {}) };
      delete locks[el.dataset.date];
      const skipped = [...new Set([...(state.weekResult.skipped || []), el.dataset.date])];
      state.weekResult = rebalanceWeeklyGoal(state.weekResult, { skipped, locks });
      renderWeekSheet();
    } else if (action === "week-restore") {
      if (!state.weekResult?.weekly) return;
      const skipped = (state.weekResult.skipped || []).filter((date) => date !== el.dataset.date);
      state.weekResult = rebalanceWeeklyGoal(state.weekResult, {
        skipped,
        locks: state.weekResult.locks || {},
      });
      renderWeekSheet();
    } else if (action === "week-export") {
      if (!state.weekResult) return;
      const blob = new Blob([weekPlanIcs(state.weekResult)], { type: "text/calendar" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "walnut-week.ics";
      link.click();
      URL.revokeObjectURL(url);
    } else if (action === "week-build") {
      const weeklyGoalInput = document.getElementById("week-weekly-goal");
      const maxHoursInput = document.getElementById("week-max-hours");
      if (weeklyGoalInput || maxHoursInput) {
        persistWeek({
          weeklyGoal: weeklyGoalInput ? weeklyGoalInput.value : state.week.weeklyGoal,
          maxHours: maxHoursInput ? maxHoursInput.value : state.week.maxHours,
        });
      }
      const same = document.getElementById("week-same-hours");
      if (same) {
        persistWeek(state.week.unit === "goal" ? { sameGoal: same.value } : state.week.unit === "orders" ? { sameOrders: same.value } : { sameHours: same.value });
      }
      document.querySelectorAll("[data-week-day]").forEach((input) => {
        if (state.week.unit === "goal") persistWeek({ dayGoals: { ...state.week.dayGoals, [input.dataset.weekDay]: input.value } });
        else if (state.week.unit === "orders") persistWeek({ dayOrders: { ...state.week.dayOrders, [input.dataset.weekDay]: input.value } });
        else persistWeek({ dayHours: { ...state.week.dayHours, [input.dataset.weekDay]: input.value } });
      });
      buildWeekSchedule();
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
      window.scrollTo(0, 0);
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

  document.body.addEventListener("submit", (event) => {
    const form = event.target;
    if (!form || form.id !== "dash-form") return;
    event.preventDefault();
    const input = form.querySelector("#dash-hours");
    if (input) {
      if (state.dashUnit === "goal") state.dashGoal = input.value;
      else if (state.dashUnit === "orders") state.dashOrders = input.value;
      else state.dashHours = input.value;
    }
    persistDashPrefs();
    state.dashAsked = true;
    state.dashSetupOpen = false;
    recompute();
  });

  document.body.addEventListener("input", (event) => {
    if (event.target?.id === "dash-hours") {
      if (state.dashUnit === "goal") state.dashGoal = event.target.value;
      else if (state.dashUnit === "orders") state.dashOrders = event.target.value;
      else state.dashHours = event.target.value;
      persistDashPrefs();
    }
    if (event.target?.id === "week-weekly-goal") {
      persistWeek({ weeklyGoal: event.target.value, built: state.week.built });
    }
    if (event.target?.id === "week-max-hours") {
      persistWeek({ maxHours: event.target.value, built: state.week.built });
    }
    if (event.target?.id === "week-same-hours") {
      persistWeek(state.week.unit === "goal"
        ? { sameGoal: event.target.value, built: state.week.built }
        : state.week.unit === "orders"
          ? { sameOrders: event.target.value, built: state.week.built }
          : { sameHours: event.target.value, built: state.week.built });
    }
    if (event.target?.dataset?.weekDay) {
      if (state.week.unit === "goal") persistWeek({ dayGoals: { ...state.week.dayGoals, [event.target.dataset.weekDay]: event.target.value } });
      else persistWeek({ dayHours: { ...state.week.dayHours, [event.target.dataset.weekDay]: event.target.value } });
    }
    const key = event.target?.dataset?.setting;
    if (key === "batteryPct" || key === "spareBatteryPct" || key === "phonePct" || key === "breakPhoneMin") {
      tintSlider(event.target);
    }
    if (key === "batteryPct" || key === "spareBatteryPct") {
      const pct = clampBatteryPct(event.target.value, 100);
      const readout = document.querySelector(`[data-batt-readout="${key}"]`);
      const scooter = key === "spareBatteryPct"
        ? scooterById(spareScooterIdFor(state.log.settings))
        : scooterById(state.log.settings.scooterId);
      if (readout) readout.textContent = chargeReadout(pct, scooter);
    }
    if (key === "phonePct") {
      const pct = clampBatteryPct(event.target.value, 100);
      const readout = document.querySelector(`[data-batt-readout="phonePct"]`);
      if (readout) readout.textContent = phoneReadout(pct);
    }
    if (key === "breakPhoneMin") {
      const mins = clampBreakMin(event.target.value, 45);
      const readout = document.querySelector(`[data-batt-readout="breakPhoneMin"]`);
      if (readout) readout.textContent = `${mins}m`;
    }
  });

  document.body.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.weekOpen) {
      state.weekOpen = false;
      renderWeekSheet();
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
        state.log.settings = { ...state.log.settings, ...saveRangeOverride(state.log.settings, n) };
        saveLog(state.log);
        state.weekResult = null;
        recompute();
        renderScooter();
      }
    }
    if (t.dataset.setting === "scooterId") {
      state.log.settings = { ...state.log.settings, ...applyScooterChoice(state.log.settings, t.value) };
      state.log.settings.spareScooterId = spareScooterIdFor(state.log.settings);
      saveLog(state.log);
      state.weekResult = null;
      recompute();
      renderScooter();
      renderNow();
    }
    if (t.dataset.setting === "spareScooterId") {
      state.log.settings.spareScooterId = spareScooterIdFor({ scooterId: state.log.settings.scooterId, spareScooterId: t.value });
      saveLog(state.log);
      state.weekResult = null;
      if (state.dashAsked) recompute();
      else renderNow();
    }
    if (t.dataset.setting === "outUntil") {
      state.log.settings.outUntil = t.value;
      saveLog(state.log);
      state.weekResult = null;
      if (state.dashAsked) recompute();
      else renderNow();
    }
    if (t.dataset.setting === "batteryPct" || t.dataset.setting === "spareBatteryPct" || t.dataset.setting === "phonePct") {
      state.log.settings[t.dataset.setting] = clampBatteryPct(t.value, 100);
      saveLog(state.log);
      if (state.dashAsked) recompute();
      else renderNow();
    }
    if (t.dataset.setting === "breakPhoneMin") {
      state.log.settings.breakPhoneMin = clampBreakMin(t.value, 45);
      saveLog(state.log);
      if (state.dashAsked) recompute();
      else renderNow();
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
  const snap = await within(() => loadSnapshot(), NETWORK_TIMEOUT_MS);
  const weather = await within(() => loadWeather(), NETWORK_TIMEOUT_MS);
  await within(() => refreshBoards(), NETWORK_TIMEOUT_MS);
  await within(() => requestAppUpdate(state.registration), NETWORK_TIMEOUT_MS);
  state.refreshing = false;
  const snapshotOk = !snap.timedOut && !snap.error && hasForecast();
  const live = !weather.timedOut && !weather.error && Boolean(state.weather?.live);
  if (!snapshotOk && !live) {
    state.refreshNote = state.outlook || state.heldScore ? STALE_NOTE : FAIL_NOTE;
    if (!state.outlook && !state.heldScore) state.bootFailed = true;
  } else {
    state.bootFailed = false;
    state.heldScore = false;
    const at = new Date();
    state.refreshNote = refreshFeedback(at);
    try {
      sessionStorage.setItem(REFRESH_STAMP, at.toISOString());
    } catch {
      /* private mode */
    }
  }
  if (state.outlook || hasForecast() || state.weather) recompute();
  else renderStatus();
}

async function boot() {
  bind();
  state.form = defaultForm(new Date());
  state.lookup = defaultLookup(new Date());
  state.refreshNote = storedRefreshNote();
  if (demo) {
    window.__walnutReady = true;
    recompute();
    return;
  }
  const opening = startupPaint(loadLast());
  paintOpening(opening);
  window.__walnutReady = true;
  watchUpdates();
  const cfgPromise = within(
    () => fetch(appUrl("data/push-public.json"), { cache: "no-store", signal: abortAfter(NETWORK_TIMEOUT_MS) }).then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    }),
    NETWORK_TIMEOUT_MS
  );
  cfgPromise.then((cfg) => {
    state.pushPublic = cfg.value?.publicKey || "";
  }).catch(() => {
    state.pushPublic = "";
  });
  const snapPromise = loadSnapshot().catch(() => {});
  const weatherPromise = loadWeather();
  const snapWait = within(snapPromise, NETWORK_TIMEOUT_MS);
  const weatherWait = within(weatherPromise, NETWORK_TIMEOUT_MS);
  await new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearInterval(tick);
      resolve();
    };
    const tick = setInterval(() => {
      if (state.weather?.live || hasForecast()) finish();
    }, 150);
    Promise.all([snapWait, weatherWait]).then(finish);
  });
  const boardPromise = refreshBoards().catch(() => {});
  const outcome = startupOutcome({
    live: Boolean(state.weather?.live),
    snapshotOk: hasForecast(),
    saved: opening.kind === "saved",
  });
  if (outcome.paint === "score") {
    state.heldScore = false;
    state.bootFailed = false;
    state.refreshNote = state.refreshNote || outcome.note;
    recompute();
  } else if (outcome.paint === "saved") {
    state.heldScore = true;
    state.bootFailed = false;
    state.refreshNote = outcome.note;
    renderStatus();
  } else {
    state.heldScore = false;
    state.bootFailed = true;
    state.offline = true;
    state.refreshNote = outcome.note;
    const root = document.getElementById("view-now");
    if (root) root.innerHTML = `<p class="cmp">${esc(outcome.note || FAIL_NOTE)}</p>`;
    renderStatus();
  }
  const finishLate = () => {
    if (!hasForecast() && !state.weather?.live) return;
    state.heldScore = false;
    state.bootFailed = false;
    state.offline = false;
    recompute();
  };
  Promise.allSettled([snapPromise, weatherPromise]).then(finishLate);
  boardPromise.then(() => {
    if (state.outlook || hasForecast() || state.weather?.live) recompute();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (!demo) state.clock = new Date();
    state.weekResult = null;
    if (state.outlook) setBadge(state.outlook.current.score);
    requestAppUpdate(state.registration).catch(() => {});
    if (state.outlook) recompute();
  });
  setInterval(() => {
    state.clock = new Date();
    if (state.outlook) recompute();
  }, 60000);
  setInterval(() => {
    loadWeather().then(() => {
      if (state.weather?.live || hasForecast()) {
        state.heldScore = false;
        state.bootFailed = false;
        recompute();
      }
    });
  }, 120000);
  setInterval(() => {
    loadSnapshot()
      .then(() => refreshBoards())
      .then(() => {
        if (hasForecast() || state.weather?.live) {
          state.heldScore = false;
          state.bootFailed = false;
          recompute();
        }
      })
      .catch(() => {});
  }, 10 * 60000);
}

boot();
