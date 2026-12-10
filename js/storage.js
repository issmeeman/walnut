import { DEFAULT_PREFS } from "./push-plan.js";

const KEY = "walnut.v1";
const LAST = "walnut.last";
const PUSH = "walnut.push";

export function defaultLog() {
  return {
    shifts: [],
    pulses: [],
    settings: {
      usualRangeMi: 18,
      alerts: { ...DEFAULT_PREFS },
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
      settings: {
        usualRangeMi: Number(parsed.settings?.usualRangeMi) || 18,
        alerts: { ...base.settings.alerts, ...(parsed.settings?.alerts || {}) },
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
  const settings = {
    ...log.settings,
    ...(payload.settings || {}),
    alerts: { ...log.settings.alerts, ...(payload.settings?.alerts || {}) },
  };
  return { shifts: [...byId.values()], pulses: [...pulses.values()], settings };
}
