import { DEFAULT_PREFS } from "./push-plan.js";
import { migrateRangeSettings, rangeOverridesFrom, spareScooterIdFor } from "./scooters.js";

const KEY = "walnut.v1";
const LAST = "walnut.last";
const PUSH = "walnut.push";

function clampStoredPct(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 100;
  return Math.min(100, Math.max(0, Math.round(n / 5) * 5));
}

function clampStoredBreak(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 45;
  return Math.min(45, Math.max(0, Math.round(n / 5) * 5));
}

export function defaultLog() {
  return {
    shifts: [],
    pulses: [],
    cvs: [],
    settings: {
      usualRangeMi: 20,
      scooterId: "gt06",
      spareScooterId: "navee",
      rangeOverrides: {},
      dashMode: "one",
      dashModeReady: true,
      phonePct: 100,
      breakPhoneMin: 45,
      batteryPct: 100,
      spareBatteryPct: 100,
      outUntil: "23:59",
      alerts: { ...DEFAULT_PREFS },
      dryDismissed: null,
    },
  };
}

function memory() {
  if (!globalThis.__walnutMemory) globalThis.__walnutMemory = {};
  return globalThis.__walnutMemory;
}

function read(key) {
  try {
    if (typeof localStorage !== "undefined") return localStorage.getItem(key);
  } catch {
    /* private mode */
  }
  return memory()[key] ?? null;
}

function write(key, value) {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(key, value);
      return;
    }
  } catch {
    /* private mode */
  }
  memory()[key] = value;
}

export function loadLog() {
  try {
    const raw = read(KEY);
    if (!raw) return defaultLog();
    const parsed = JSON.parse(raw);
    const base = defaultLog();
    return {
      shifts: Array.isArray(parsed.shifts) ? parsed.shifts : [],
      pulses: Array.isArray(parsed.pulses) ? parsed.pulses : [],
      cvs: Array.isArray(parsed.cvs) ? parsed.cvs.filter((row) => row?.date && Number.isFinite(row.count)) : [],
      settings: {
        ...migrateRangeSettings({
          usualRangeMi: Number(parsed.settings?.usualRangeMi) || 20,
          scooterId: parsed.settings?.scooterId || "gt06",
          rangeOverrides: rangeOverridesFrom(parsed.settings),
        }),
        dashMode: parsed.settings?.dashModeReady
          ? (parsed.settings?.dashMode === "recharge" ? "recharge" : parsed.settings?.dashMode === "swap" ? "swap" : "one")
          : "one",
        dashModeReady: true,
        phonePct: clampStoredPct(parsed.settings?.phonePct),
        breakPhoneMin: clampStoredBreak(parsed.settings?.breakPhoneMin),
        batteryPct: clampStoredPct(parsed.settings?.batteryPct),
        spareBatteryPct: clampStoredPct(parsed.settings?.spareBatteryPct),
        spareScooterId: spareScooterIdFor({
          scooterId: parsed.settings?.scooterId || "gt06",
          spareScooterId: parsed.settings?.spareScooterId,
        }),
        outUntil: ["16:00", "17:00", "18:00", "19:00", "20:00", "21:00", "22:00", "23:00", "23:59", "01:00", "02:00", "03:00"].includes(parsed.settings?.outUntil)
          ? parsed.settings.outUntil
          : "23:59",
        alerts: { ...base.settings.alerts, ...(parsed.settings?.alerts || {}) },
        dryDismissed: parsed.settings?.dryDismissed || null,
      },
    };
  } catch {
    return defaultLog();
  }
}

export function saveLog(log) {
  write(KEY, JSON.stringify(log));
}

export function loadLast() {
  try {
    const raw = read(LAST);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveLast(view) {
  write(LAST, JSON.stringify(view));
}

export function loadPushRecord() {
  try {
    const raw = read(PUSH);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function savePushRecord(record) {
  write(PUSH, JSON.stringify(record));
}

export function exportPayload(log) {
  return {
    app: "walnut",
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: log.settings,
    shifts: log.shifts,
    pulses: log.pulses || [],
    cvs: log.cvs || [],
  };
}

export function mergeImport(log, payload) {
  if (!payload || payload.app !== "walnut" || !Array.isArray(payload.shifts)) {
    throw new Error("That file is not a Walnut shift log.");
  }
  const byId = new Map(log.shifts.map((s) => [s.id, s]));
  for (const shift of payload.shifts) {
    if (!shift?.id || !shift.start || !shift.end) continue;
    byId.set(shift.id, shift);
  }
  const pulses = new Map((log.pulses || []).map((p) => [p.id, p]));
  for (const pulse of payload.pulses || []) {
    if (!pulse?.id || !pulse.at) continue;
    pulses.set(pulse.id, pulse);
  }
  const cvs = new Map((log.cvs || []).map((row) => [row.date, row]));
  for (const row of payload.cvs || []) {
    if (!row?.date || !Number.isFinite(row.count)) continue;
    cvs.set(row.date, { date: row.date, count: row.count });
  }
  const settings = {
    ...log.settings,
    ...(payload.settings || {}),
    alerts: { ...log.settings.alerts, ...(payload.settings?.alerts || {}) },
  };
  return { shifts: [...byId.values()], pulses: [...pulses.values()], cvs: [...cvs.values()], settings };
}
