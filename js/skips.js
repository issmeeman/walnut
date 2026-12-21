import { holidayCloseHour, holidayInfo } from "./holidays.js";
import { bandFor, scoreAt, verdictFor } from "./score.js";
import { formatTime, zonedParts } from "./time.js";

const CALM_WX = {
  tempF: 58,
  pop: 0,
  precipIn: 0,
  snowIn: 0,
  windMph: 6,
  gustMph: 8,
  rain: false,
  snow: false,
  ice: false,
  text: "Clear",
};

function normalScoreAt(date, ctx) {
  const parts = zonedParts(date);
  const key = `${parts.isoDate}T${String(parts.hour).padStart(2, "0")}`;
  const weatherHours = { ...(ctx?.weatherHours || {}), [key]: { ...CALM_WX } };
  return scoreAt(date, { ...(ctx || {}), now: date, planning: true, weatherHours, alerts: [] }).score;
}

function hourLabel(startMs, endMs) {
  const start = formatTime(new Date(startMs)).replace(":00", "");
  const endDate = new Date(endMs);
  const end = formatTime(endDate).replace(":00", "").replace(/11:59 PM/, "midnight");
  const a = start.split(" ");
  const b = end.split(" ");
  if (a[1] && a[1] === b[1]) return `${a[0]}–${b[0]} ${b[1]}`;
  return `${start}–${end}`;
}

function reasonForHour(date, ctx, isoDate, closeHour) {
  const parts = zonedParts(date);
  if (closeHour != null && parts.hour >= closeHour) {
    const name = holidayInfo(isoDate)?.name || "Holiday";
    return `${name} early close`;
  }
  const scored = scoreAt(date, { ...(ctx || {}), now: date, planning: true });
  const level = scored.safety?.level;
  if (level !== "stop" && level !== "poor") return null;
  const trips = (scored.safety?.trips || []).filter((trip) => trip.level === "stop" || trip.level === "poor");
  const reasons = [];
  if (trips.some((trip) => trip.id === "ice" || trip.id === "alert-ice")) reasons.push("ice");
  if (trips.some((trip) => trip.id === "snow" || trip.id === "alert-snow")) reasons.push("snow");
  if (trips.some((trip) => trip.id === "rain" || trip.id === "alert-storm")) reasons.push("rain");
  if (trips.some((trip) => trip.id === "gust")) reasons.push("extreme wind");
  if (trips.some((trip) => trip.id === "cold")) reasons.push("cold");
  if (reasons.length) return reasons.join(" and ");
  return scored.safety?.call || scored.safety?.notes?.[0] || "unsafe ride";
}

export function daySkipNotes({ isoDate, start, end, scanEnd = end, ctx } = {}) {
  if (!(start instanceof Date) || !(end instanceof Date)) return [];
  const closeHour = holidayCloseHour(isoDate);
  const scanUntil = scanEnd instanceof Date && scanEnd.getTime() > end.getTime() ? scanEnd : end;
  const notes = [];
  let group = null;
  const flush = () => {
    if (!group) return;
    const score = Math.round(group.score / group.n);
    const band = verdictFor(bandFor(score));
    const order = ["ice", "snow", "rain", "extreme wind", "cold"];
    const reasons = [...group.reasons].sort((a, b) => {
      const ai = order.indexOf(a);
      const bi = order.indexOf(b);
      return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    });
    notes.push(`Skipped ${hourLabel(group.startMs, group.endMs)}: ${reasons.join(" and ")} (normally ${score} · ${band})`);
    group = null;
  };
  for (let t = start.getTime(); t < scanUntil.getTime() - 60_000; t += 3600000) {
    const at = new Date(t);
    const reason = reasonForHour(at, ctx, isoDate, closeHour);
    if (!reason) {
      flush();
      continue;
    }
    const normal = normalScoreAt(at, ctx);
    if (group && group.endMs === t) {
      group.endMs = Math.min(scanUntil.getTime(), t + 3600000);
      group.score += normal;
      group.n += 1;
      for (const bit of reason.split(" and ")) {
        if (!group.reasons.includes(bit)) group.reasons.push(bit);
      }
    } else {
      flush();
      group = {
        reasons: reason.split(" and "),
        startMs: t,
        endMs: Math.min(scanUntil.getTime(), t + 3600000),
        score: normal,
        n: 1,
      };
    }
  }
  flush();
  return notes;
}

export function attachRideNotes(plan, { isoDate, start, end, scanEnd, ctx, slots } = {}) {
  if (!plan) return plan;
  const skipNotes = daySkipNotes({ isoDate, start, end, scanEnd, ctx });
  const windNote = windNoteFromSlots(slots, plan.stretches);
  const vague = /Rideable hours too short|Not enough hours left|Not enough time left/;
  let cap = plan.cap || "";
  if (skipNotes.length && (!cap || vague.test(cap))) cap = skipNotes[0];
  return { ...plan, skipNotes, windNote, cap: cap || plan.cap || "" };
}

export function windNoteFromSlots(slots, stretches) {
  let gust = 0;
  const windows = stretches || [];
  for (const slot of slots || []) {
    const hit = windows.some((win) => {
      const a = Date.parse(win.start);
      const b = Date.parse(win.end);
      return slot.startMs < b && slot.endMs > a;
    });
    if (!hit) continue;
    if (Number(slot.gustMph) > gust) gust = Number(slot.gustMph);
  }
  if (!(gust >= 25 && gust < 45)) return "";
  return `Windy (${Math.round(gust)} mph gusts — extra battery draw)`;
}
