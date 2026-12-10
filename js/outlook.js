import { scoreAt, estOrdersPerHour, bandFor, verdictFor } from "./score.js";
import { HOME, clamp } from "./util.js";
import { DAY_NAMES, daypart, formatTime, zonedParts } from "./time.js";
import { sunTimes } from "./sun.js";

export function leadFactor(hours) {
  const h = Math.max(0, hours);
  if (h <= 6) return 1;
  if (h <= 24) return 0.92;
  if (h <= 48) return 0.8;
  if (h <= 72) return 0.68;
  if (h <= 120) return 0.54;
  if (h <= 168) return 0.42;
  return 0.32;
}

export function baseConfidence(ctx, bucket) {
  const n = ctx?.learning?.n ?? ctx?.shiftsN ?? 0;
  const bucketN = bucket ? ctx?.learning?.bucketN?.[bucket] || 0 : 0;
  // Live weather is not live orders. A rating in this slot is the evidence that counts.
  let c = 0.12 + 0.3 * (1 - Math.exp(-bucketN / 2)) + 0.32 * (1 - Math.exp(-n / 14));
  if (ctx?.weatherLive === false) c -= 0.03;
  if (ctx?.snapshotStale) c -= 0.04;
  return clamp(c, 0.1, 0.78);
}

export function confidenceFor(ctx, leadHours, weatherMissing, bucket) {
  let c = baseConfidence(ctx, bucket) * leadFactor(leadHours);
  if (weatherMissing) c *= 0.72;
  return clamp(c, 0.08, 0.78);
}

export function slotPhrase(parts) {
  if (!parts) return "hour";
  const day = DAY_NAMES[parts.dow] || "This";
  const part = daypart(parts.hour);
  return `${day} ${part === "late" ? "late night" : part}`;
}

export function sourceNote(current, learning = {}) {
  const slot = slotPhrase(current?.parts);
  const bucket = current?.bucket;
  const rated = (learning.bucketN?.[bucket] || 0) >= 0.5;
  const paid = (learning.bucketPayN?.[bucket] || 0) >= 0.5;
  const seed = Boolean(learning.seedActive) && bucket === "4-lunch" && (learning.bucketN?.[bucket] || 0) < 1.5;
  if (seed) return "A note from you covers this Thursday lunch. DoorDash doesn't share live orders.";
  if (rated) return `You rated this ${slot} on this phone, and that rating is in the score. DoorDash doesn't share live orders.`;
  if (paid) return `You've logged pay for this ${slot}. The score is still mostly the usual ${slot}, today's weather, and the calendar. A quick rating changes this hour right away. DoorDash doesn't share live orders.`;
  return `You haven't rated this ${slot} on this phone. The score is still the usual ${slot}, today's weather, and the calendar. Worth using as a guide. DoorDash doesn't share live orders.`;
}

export function windowHonesty(result) {
  const bits = [];
  if (result.passed) bits.push("That window has already passed.");
  else if (result.leadHours > 1) bits.push(`About ${Math.round(result.leadHours)} hours out.`);
  else bits.push("Close in.");
  if (result.calendarOnly) bits.push("No hourly weather this far out. This is the usual pattern plus the calendar.");
  else if (result.leadHours > 48) bits.push("The weather forecast gets less sure with time.");
  else bits.push("Hourly forecast weather is in this.");
  bits.push("DoorDash doesn't share live orders.");
  return bits.join(" ");
}

export function uncertaintyPoints(leadHours, weatherMissing) {
  let u = 4;
  if (leadHours > 6) u = 6;
  if (leadHours > 24) u = 9;
  if (leadHours > 48) u = 12;
  if (leadHours > 96) u = 16;
  if (leadHours > 168) u = 20;
  if (weatherMissing) u += 6;
  return u;
}

export function buildOutlook(now, ctx, hoursAhead = 24 * 7) {
  const context = { ...ctx, now };
  const hours = [];
  for (let i = 0; i < hoursAhead; i++) {
    const t = new Date(now.getTime() + i * 3600000);
    const result = scoreAt(i === 0 ? now : t, context);
    const lead = i;
    result.leadHours = lead;
    result.confidence = confidenceFor(context, lead, result.weatherMissing, result.bucket);
    result.uncertainty = uncertaintyPoints(lead, result.weatherMissing);
    hours.push(result);
  }
  const current = hours[0];
  const windows = bestWindows(hours.slice(0, 48));
  const go = goCall(current, hours, windows, now);
  const headsUps = headsups(current, hours, ctx, now);
  const underserved = underservedBlocks(hours.slice(0, 36));
  const days = dayPeaks(hours, now, context);
  const rangePlan = planRange(go, current, context);
  return { current, hours, windows, go, headsUps, underserved, days, rangePlan };
}

function bestWindows(hours) {
  const candidates = [];
  for (let len = 2; len <= 5; len++) {
    for (let i = 0; i + len <= hours.length; i++) {
      const block = hours.slice(i, i + len);
      if (block.some((h) => h.safety.level === "stop")) continue;
      const avg = block.reduce((s, h) => s + h.score, 0) / len;
      const poor = block.filter((h) => h.safety.level === "poor").length;
      const unknown = block.filter((h) => h.weatherMissing).length;
      const start = new Date(block[0].at);
      const end = new Date(new Date(block[len - 1].at).getTime() + 3600000);
      candidates.push({ start, end, avg, poor, unknown, len, scores: block.map((h) => h.score) });
    }
  }
  candidates.sort((a, b) => b.avg - a.avg || a.poor - b.poor || a.unknown - b.unknown || b.len - a.len);
  const origin = hours[0] ? new Date(hours[0].at).getTime() : 0;
  const soonest = candidates
    .filter((c) => c.start.getTime() >= origin - 60000 && c.start.getTime() - origin <= 3 * 3600000 && c.avg >= 60)
    .sort((a, b) => b.avg - a.avg || a.start - b.start);
  const picked = [];
  if (soonest[0]) picked.push(soonest[0]);
  for (const c of candidates) {
    if (picked.some((p) => overlaps(p, c))) continue;
    picked.push(c);
    if (picked.length === 3) break;
  }
  const originDay = hours[0] ? new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(new Date(hours[0].at)) : "";
  return picked.map((p) => {
    const day = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(p.start);
    const span = `${formatTime(p.start)}–${formatTime(p.end)}`;
    return {
      start: p.start.toISOString(),
      end: p.end.toISOString(),
      avg: Math.round(p.avg),
      band: bandFor(p.avg),
      verdict: verdictFor(bandFor(p.avg)),
      hours: p.len,
      label: day === originDay ? span : `${day} ${span}`,
    };
  });
}

function overlaps(a, b) {
  return a.start < b.end && b.start < a.end;
}

export function goCall(current, hours, windows, now) {
  if (current.safety.level === "stop") {
    return {
      action: "stop",
      title: "Stay off the scooter",
      detail: current.safety.label,
    };
  }
  const stopAt = planStop(hours);
  const stopDetail = stopAt ? `A natural stop is around ${formatTime(stopAt)}.` : "";
  if (current.safety.level === "poor" && current.score < 80) {
    return { action: "skip", title: "The ride is rough", detail: current.safety.label };
  }
  if (current.safety.level === "poor") {
    return {
      action: "rough",
      title: "The money is there. The ride is rough.",
      detail: `${current.safety.label} ${stopDetail}`.trim(),
    };
  }
  if (current.cvs?.active) {
    return {
      action: "go",
      title: "Out for the CVS window.",
      detail: `${current.cvs.line} From your report, and only until 9:50.`,
    };
  }
  if (!current.unconfirmed && current.score >= 83) {
    return { action: "go", title: "Go. This is the window.", detail: stopDetail || "Stay out while it holds." };
  }
  if (!current.unconfirmed && current.score >= 68) {
    return { action: "go", title: "Good time to be online.", detail: stopDetail || "Dinner-type demand is here." };
  }
  if (!current.unconfirmed && current.score >= 55 && (current.scaled?.competition || 0) >= 4) {
    return {
      action: "go",
      title: "Fewer people are likely out.",
      detail: "Demand is only decent, and the rough conditions usually park other scooters.",
    };
  }
  const soon = (windows || []).find((w) => {
    const start = new Date(w.start).getTime();
    const delta = start - now.getTime();
    return delta >= 10 * 60000 && delta <= 150 * 60000 && w.avg >= 68;
  });
  if (soon && current.score < 60) {
    const leave = new Date(new Date(soon.start).getTime() - 15 * 60000);
    return {
      action: "wait",
      title: `Head out at ${formatTime(leave)}`,
      detail: `The better block is ${soon.label}, averaging about ${soon.avg}.`,
    };
  }
  if (current.score < 35) {
    const later = (windows || []).find((w) => w.avg >= 60);
    return {
      action: "skip",
      title: "Sit this one out.",
      detail: later ? `Next decent block looks like ${later.label}.` : "Nothing strong is on the board yet.",
    };
  }
  if (current.unconfirmed) {
    const slot = slotPhrase(current.parts);
    return {
      action: "optional",
      title: current.score >= 60 ? "Usually a strong hour." : current.score >= 45 ? "A normal hour for now." : "Quieter than a dinner rush.",
      detail: `You haven't rated this ${slot}. It's still the usual ${slot}, today's weather, and the calendar. Worth using as a guide. DoorDash doesn't share live orders.`,
    };
  }
  return {
    action: "optional",
    title: "Only if you're already out.",
    detail: stopDetail || "It isn't a planned-shift hour.",
  };
}

function planStop(hours) {
  let last = null;
  for (let i = 0; i < Math.min(hours.length, 8); i++) {
    const h = hours[i];
    const ok = h.score >= 58 && h.safety.level !== "stop" && h.safety.level !== "poor";
    if (ok) last = h;
    else if (i > 0) break;
  }
  if (!last) return null;
  return new Date(new Date(last.at).getTime() + 3600000);
}

function headsups(current, hours, ctx, now) {
  const items = [];
  const soon = hours.filter((h) => {
    const dt = new Date(h.at).getTime() - now.getTime();
    return dt > 10 * 60000 && dt <= 150 * 60000;
  });
  const wetSoon = soon.find((h) => h.wx && (h.wx.rain || h.wx.snow || h.wx.ice || finitePop(h) >= 55));
  const dryNow = !(current.wx && (current.wx.rain || current.wx.snow || finitePop(current) >= 40));
  if (dryNow && wetSoon) {
    items.push({
      type: "weather",
      title: `Weather turns around ${formatTime(new Date(wetSoon.at))}`,
      detail: "Orders usually jump when the rain starts. The scooter gets worse at the same time.",
      priority: 3,
    });
  }
  const jump = soon.find((h) => h.score >= Math.max(current.score + 12, 58) && h.safety.level !== "stop");
  if (jump) {
    items.push({
      type: "spike",
      title: `Around ${formatTime(new Date(jump.at))} this jumps to about ${jump.score}`,
      detail: "That's the demand ramp showing up in the hourly forecast.",
      priority: 2,
    });
  }
  for (const ev of ctx.events || []) {
    if (ev.allDay || !ev.end) continue;
    const end = Date.parse(ev.end);
    const dt = end - now.getTime();
    if (dt >= 10 * 60000 && dt <= 100 * 60000) {
      const where = ev.hint ? `${ev.venue}, ${ev.hint}` : ev.venue;
      items.push({
        type: "letout",
        title: `${ev.venue} lets out around ${formatTime(new Date(end))}`,
        detail: `${ev.title}. Being near ${where} is the move.`,
        priority: 4,
      });
    }
  }
  const parts = zonedParts(now);
  const sun = sunTimes(parts.year, parts.month, parts.day, HOME.lat, HOME.lon);
  if (sun.sunset) {
    const dt = sun.sunset.getTime() - now.getTime();
    if (dt >= 15 * 60000 && dt <= 70 * 60000) {
      items.push({
        type: "sunset",
        title: `Sunset at ${formatTime(sun.sunset)}`,
        detail: "Lights on before the next rush. Dinner is in the dark this time of year.",
        priority: 1,
      });
    }
  }
  const danger = soon.find((h) => h.safety.level === "stop");
  if (danger && current.safety.level !== "stop") {
    items.push({
      type: "safety",
      title: `Riding turns bad around ${formatTime(new Date(danger.at))}`,
      detail: danger.safety.label,
      priority: 5,
    });
  }
  items.sort((a, b) => b.priority - a.priority);
  const seen = new Set();
  return items.filter((item) => (seen.has(item.type) ? false : seen.add(item.type))).slice(0, 2);
}

function finitePop(h) {
  return Number.isFinite(h.wx?.pop) ? h.wx.pop : 0;
}

function underservedBlocks(hours) {
  const blocks = [];
  let cur = [];
  const flush = () => {
    if (cur.length >= 2) blocks.push(cur);
    cur = [];
  };
  for (const h of hours) {
    const light = (h.scaled?.competition || 0) >= 4 && h.score >= 50 && (h.safety.level === "good" || h.safety.level === "caution");
    if (light) cur.push(h);
    else flush();
  }
  flush();
  return blocks
    .map((block) => {
      const avg = Math.round(block.reduce((s, h) => s + h.score, 0) / block.length);
      const start = new Date(block[0].at);
      const end = new Date(new Date(block[block.length - 1].at).getTime() + 3600000);
      return {
        start: start.toISOString(),
        end: end.toISOString(),
        avg,
        label: `${formatTime(start)}–${formatTime(end)}`,
        detail: "Estimated. Bad weather or a late hour usually parks other scooters while some orders remain. We can't see the Dasher map.",
      };
    })
    .sort((a, b) => b.avg - a.avg)
    .slice(0, 2);
}

function dayPeaks(hours, now, ctx) {
  const groups = new Map();
  for (const h of hours) {
    const key = h.parts.isoDate;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(h);
  }
  const days = [];
  for (const [iso, list] of groups) {
    if (days.length >= 7) break;
    let best = list[0];
    for (const h of list) if (h.score > best.score) best = h;
    const missing = list.filter((h) => h.weatherMissing).length / list.length;
    days.push({
      iso,
      label: new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" }).format(new Date(best.at)),
      peak: best.score,
      at: best.at,
      hourLabel: formatTime(new Date(best.at)),
      band: bandFor(best.score),
      confidence: confidenceFor(ctx, best.leadHours, missing > 0.5, best.bucket),
      rated: (ctx?.learning?.bucketN?.[best.bucket] || 0) >= 0.5,
      calendarOnly: missing > 0.5,
    });
  }
  return days;
}

function planRange(go, current, ctx) {
  const usual = current.ride?.usualRangeMi || 18;
  const factor = current.ride?.rangeFactor;
  const rangeMi = current.ride?.rangeMi;
  if (factor == null || rangeMi == null) {
    return { advice: "No temperature yet, so the range estimate is off.", rangeMi: null, miles: null };
  }
  const hours = go?.action === "go" || go?.action === "rough" ? 4 : 3;
  const pace = estOrdersPerHour(current.score);
  const miles = Math.round(hours * pace * 1.7 * 10) / 10;
  let advice;
  if (miles > rangeMi * 0.85) {
    advice = `A ${hours}-hour stretch at this pace is about ${miles} miles of riding. In this weather a pack that does ${usual} miles on a mild day may only give you about ${rangeMi}. Charge first or plan a plug-in.`;
  } else {
    advice = `A ${hours}-hour stretch at this pace is about ${miles} miles. Cold and wind leave roughly ${rangeMi} of a ${usual}-mile mild-day pack. A full charge should cover it.`;
  }
  return { advice, rangeMi, miles, pace, hours, factor };
}

export function scoreWindow(start, end, ctx) {
  if (!(end instanceof Date) || !(start instanceof Date) || Number.isNaN(+start) || Number.isNaN(+end)) {
    return { error: "That time didn't parse." };
  }
  if (end <= start) return { error: "End time has to be after the start." };
  const minutes = (end - start) / 60000;
  if (minutes < 30) return { error: "Pick at least a 30 minute window." };
  if (minutes > 18 * 60) return { error: "Keep a window to 18 hours or less." };
  const now = ctx.now instanceof Date ? ctx.now : new Date();
  const pieces = [];
  let t = start.getTime();
  while (t < end.getTime() - 1000) {
    const next = Math.min(end.getTime(), t + 3600000);
    const result = scoreAt(new Date(t), { ...ctx, now });
    pieces.push({ result, dur: next - t });
    t = next;
  }
  if (!pieces.length) return { error: "That window is empty." };
  const total = pieces.reduce((s, p) => s + p.dur, 0);
  const score = Math.round(pieces.reduce((s, p) => s + p.result.score * p.dur, 0) / total);
  const map = new Map();
  for (const p of pieces) {
    for (const row of p.result.breakdown) {
      const cur = map.get(row.id) || { id: row.id, label: row.label, points: 0, detail: row.detail };
      cur.points += row.points * p.dur;
      cur.weight = (cur.weight || 0) + p.dur;
      map.set(row.id, cur);
    }
  }
  const breakdown = [...map.values()]
    .map((r) => ({ id: r.id, label: r.label, detail: r.detail, points: Math.round(r.points / r.weight) }))
    .filter((r) => r.points);
  const leadHours = Math.max(0, (end.getTime() - now.getTime()) / 3600000);
  const weatherMissing = pieces.some((p) => p.result.weatherMissing);
  const mid = pieces[Math.floor(pieces.length / 2)].result;
  const passed = end.getTime() < now.getTime();
  return {
    score,
    band: bandFor(score),
    verdict: verdictFor(bandFor(score)),
    breakdown,
    why: mid.why,
    comparison: mid.comparison,
    confidence: confidenceFor(ctx, passed ? 0 : leadHours, weatherMissing, mid.bucket),
    uncertainty: uncertaintyPoints(passed ? 0 : leadHours, weatherMissing),
    leadHours: passed ? 0 : leadHours,
    weatherMissing,
    passed,
    calendarOnly: weatherMissing,
    campusLabel: mid.campusLabel,
    safety: worstSafety(pieces.map((p) => p.result.safety)),
    start: start.toISOString(),
    end: end.toISOString(),
    kicker: mid.kicker,
  };
}

function worstSafety(list) {
  const rank = { unknown: 0, good: 0, caution: 1, poor: 2, stop: 3 };
  return list.slice().sort((a, b) => (rank[b.level] || 0) - (rank[a.level] || 0))[0];
}
