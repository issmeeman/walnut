import { clamp, finite } from "./util.js";
import { DAY_NAMES, daypart, zonedParts } from "./time.js";

export const FACTORS = [
  "weather",
  "campus",
  "local",
  "pro",
  "holiday",
  "payday",
  "news",
  "competition",
  "hospital",
  "friction",
  "cvs",
];

export const EMPTY_LEARNING = {
  n: 0,
  factorScale: {},
  factorN: {},
  bucketBias: {},
  bucketN: {},
  globalOffset: 0,
};

const PRIOR_SCALE = 12;
const PRIOR_BUCKET = 0.5;
const BUCKET_LIMIT = 36;
const PRIOR_OFFSET = 18;
const STRETCH_PULL = 0.75;
const STRETCH_MS = 3 * 3600000;

export function earningsToScore(perHour) {
  const anchors = [
    [8, 22],
    [12, 38],
    [18, 58],
    [24, 76],
    [32, 90],
    [42, 97],
  ];
  if (perHour <= anchors[0][0]) return anchors[0][1];
  const last = anchors[anchors.length - 1];
  if (perHour >= last[0]) return last[1];
  for (let i = 1; i < anchors.length; i++) {
    const [x0, y0] = anchors[i - 1];
    const [x1, y1] = anchors[i];
    if (perHour <= x1) {
      const t = (perHour - x0) / (x1 - x0);
      return y0 + t * (y1 - y0);
    }
  }
  return last[1];
}

export function realizedFromShift(shift) {
  const hours = finite(shift.hours, 0);
  const hasUser = Number.isFinite(shift.userScore);
  const hasPay = Number.isFinite(shift.earnings) && hours >= 0.25;
  const hasOrders = Number.isFinite(shift.orders) && hours >= 0.25;
  if (!hasUser && !hasPay && !hasOrders) return { value: null, weight: 0 };
  if (hasUser && hasPay) {
    const blended =
      0.7 * clamp(shift.userScore, 0, 100) + 0.3 * earningsToScore(shift.earnings / hours);
    return { value: blended, weight: 1 };
  }
  if (hasUser) return { value: clamp(shift.userScore, 0, 100), weight: 1 };
  if (hasPay) return { value: earningsToScore(shift.earnings / hours), weight: 1 };
  const oph = shift.orders / hours;
  const ordersScore = clamp(25 + ((oph - 0.5) / 2.5) * 60, 20, 85);
  return { value: ordersScore, weight: 0.45 };
}

function fitScale(pairs) {
  let sw = 0;
  let sxx = 0;
  let sxy = 0;
  for (const p of pairs) {
    const w = p.w;
    sw += w;
    sxx += w * p.x * p.x;
    sxy += w * p.x * p.y;
  }
  if (sw < 0.8 || sxx < 8) return { scale: 1, n: sw };
  const beta = clamp(sxy / sxx, -0.6, 0.6);
  const shrink = sw / (sw + PRIOR_SCALE);
  const scale = clamp(1 + shrink * beta, 0.65, 1.35);
  return { scale, n: sw };
}

function weightedMean(pairs) {
  let sw = 0;
  let sy = 0;
  for (const p of pairs) {
    sw += p.w;
    sy += p.w * p.y;
  }
  if (sw <= 0) return { mean: 0, n: 0 };
  return { mean: sy / sw, n: sw };
}

export function deriveLearning(shifts) {
  const usable = (shifts || []).filter(
    (s) => s && Number.isFinite(s.structural) && Number.isFinite(s.realized) && (s.weight || 0) > 0 && s.components
  );
  if (!usable.length) return { ...EMPTY_LEARNING, factorScale: {}, factorN: {}, bucketBias: {}, bucketN: {} };

  const factorScale = {};
  const factorN = {};
  for (const factor of FACTORS) {
    const pairs = usable.map((s) => ({
      x: finite(s.components[factor], 0),
      y: s.realized - s.structural,
      w: s.weight,
    }));
    const fit = fitScale(pairs);
    factorScale[factor] = Math.round(fit.scale * 1000) / 1000;
    factorN[factor] = Math.round(fit.n * 10) / 10;
  }

  const afterScale = usable.map((s) => {
    let predicted = 0;
    for (const [k, v] of Object.entries(s.components)) {
      const scale = k === "baseline" ? 1 : factorScale[k] ?? 1;
      predicted += Math.round(finite(v) * scale);
    }
    return { ...s, residual: s.realized - predicted };
  });

  const byBucket = new Map();
  for (const s of afterScale) {
    const key = s.bucket || "unknown";
    if (!byBucket.has(key)) byBucket.set(key, []);
    byBucket.get(key).push({ y: s.residual, w: s.weight });
  }
  const bucketBias = {};
  const bucketN = {};
  for (const [key, pairs] of byBucket) {
    const { mean, n } = weightedMean(pairs);
    const shrink = n / (n + PRIOR_BUCKET);
    bucketBias[key] = Math.round(clamp(shrink * mean, -BUCKET_LIMIT, BUCKET_LIMIT) * 10) / 10;
    bucketN[key] = Math.round(n * 10) / 10;
  }

  const offsetPairs = afterScale.map((s) => ({
    y: s.residual - (bucketBias[s.bucket] || 0),
    w: s.weight,
  }));
  const offsetMean = weightedMean(offsetPairs);
  const offsetShrink = offsetMean.n / (offsetMean.n + PRIOR_OFFSET);
  const globalOffset = Math.round(clamp(offsetShrink * offsetMean.mean, -8, 8) * 10) / 10;
  const n = Math.round(usable.reduce((sum, s) => sum + s.weight, 0) * 10) / 10;

  return { n, factorScale, factorN, bucketBias, bucketN, globalOffset };
}

export function applyLearning(components, bucket, learning = EMPTY_LEARNING) {
  const scaled = {};
  let sum = 0;
  for (const [k, v] of Object.entries(components)) {
    const scale = k === "baseline" ? 1 : learning.factorScale?.[k] ?? 1;
    const adj = Math.round(finite(v) * scale);
    scaled[k] = adj;
    sum += adj;
  }
  const bucketPoints = Math.round(learning.bucketBias?.[bucket] || 0);
  const offset = Math.round(learning.globalOffset || 0);
  sum += bucketPoints + offset;
  return { scaled, bucketPoints, offset, sum };
}

const FACTOR_WORDS = {
  weather: "Weather",
  campus: "The campus calendar",
  local: "Nearby games",
  pro: "Pro sports",
  holiday: "Holidays",
  payday: "Payday",
  news: "Local news",
  competition: "The competition guess",
  hospital: "Hospital shift changes",
  friction: "Scooter slowdowns",
  cvs: "CVS scans",
};

export function explainLearning(learning) {
  const lines = [];
  const n = learning?.n || 0;
  if (n < 1) {
    lines.push("Nothing in the log yet. A shift with your score or your earnings, or a quick rating on Now, gives the model something to learn.");
    return lines;
  }
  if (learning.seedActive && n < 2) {
    lines.push("A built-in note is in the fit. It is not a shift saved on this phone. Rate the slot, or log it, and your number replaces that note.");
  } else if (n < 4) {
    const shown = n === 1 ? "1 rating is" : `${n} ratings are`;
    lines.push(`${shown} in the fit. That day and time slot moves right away. Weather weights stay near the defaults until the log is deeper.`);
  } else {
    const shown = `${n} ratings are`;
    lines.push(`${shown} in the fit. Your log moves the score, still pulled a little toward the defaults so one odd tap can't take over every hour.`);
  }
  if (learning.seedActive && n >= 2) {
    lines.push("The built-in Thursday Dec 10 late-morning note is still in the Thursday lunch slot, beside anything else you saved for other Thursdays.");
  }
  for (const [k, scale] of Object.entries(learning.factorScale || {})) {
    if (!Number.isFinite(scale) || Math.abs(scale - 1) < 0.08) continue;
    if ((learning.factorN?.[k] || 0) < 3) continue;
    const pct = Math.round(Math.abs(scale - 1) * 100);
    const dir = scale < 1 ? "less" : "more";
    lines.push(`${FACTOR_WORDS[k] || k} counts about ${pct}% ${dir} than the default, from your log.`);
  }
  for (const [bucket, bias] of Object.entries(learning.bucketBias || {})) {
    if (!Number.isFinite(bias) || Math.abs(bias) < 3) continue;
    if ((learning.bucketN?.[bucket] || 0) < 0.5) continue;
    const [dow, part] = bucket.split("-");
    const day = DAY_NAMES[Number(dow)] || "That slot";
    const dir = bias > 0 ? "higher" : "lower";
    lines.push(`${day} ${part} runs about ${Math.abs(Math.round(bias))} points ${dir} than the default curve.`);
  }
  if (Math.abs(learning.globalOffset || 0) >= 2 && n >= 6) {
    const o = Math.round(learning.globalOffset);
    lines.push(
      o > 0
        ? `Overall your shifts ran hotter than the forecast, so scores are nudged up ${o}.`
        : `Overall your shifts ran cooler than the forecast, so scores are nudged down ${Math.abs(o)}.`
    );
  }
  return lines;
}

function isoOf(row) {
  if (row.isoDate) return row.isoDate;
  const raw = row.at || row.start;
  if (!raw) return "";
  const t = new Date(raw);
  if (Number.isNaN(t.getTime())) return "";
  return zonedParts(t).isoDate;
}

function slotKey(row) {
  return `${isoOf(row)}|${row.bucket || ""}`;
}

function timeCovered(shifts, isoAt) {
  const t = Date.parse(isoAt);
  if (!Number.isFinite(t)) return false;
  return shifts.some((s) => {
    const a = Date.parse(s.start);
    const b = Date.parse(s.end);
    return Number.isFinite(a) && Number.isFinite(b) && t >= a && t < b;
  });
}

export function assembleLearningShifts(shifts, pulses, builtins) {
  const usableShifts = (shifts || []).filter(
    (s) => s && s.components && Number.isFinite(s.structural) && (s.weight || 0) > 0
  );
  const shiftSlots = new Set(usableShifts.map(slotKey));
  const bySlot = new Map();
  const sortedPulses = [...(pulses || [])]
    .filter((p) => p && p.components && Number.isFinite(p.structural) && (p.weight || 0) > 0 && p.at)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const pulse of sortedPulses) {
    if (shiftSlots.has(slotKey(pulse))) continue;
    if (timeCovered(usableShifts, pulse.at)) continue;
    bySlot.set(slotKey(pulse), { ...pulse, builtin: false });
  }
  const rows = [...usableShifts.map((s) => ({ ...s, builtin: false })), ...bySlot.values()];
  const covered = new Set(rows.map(slotKey));
  const builtinRows = [];
  for (const seed of builtins || []) {
    if (!seed?.components || !(seed.weight > 0) || !seed.at) continue;
    if (covered.has(slotKey(seed))) continue;
    if (rows.some((row) => row.id && row.id === seed.id)) continue;
    if (timeCovered(usableShifts, seed.at)) continue;
    builtinRows.push({ ...seed, builtin: true });
    covered.add(slotKey(seed));
  }
  return {
    rows: [...rows, ...builtinRows],
    seedActive: builtinRows.length > 0,
  };
}

export function stretchesFrom(rows) {
  return (rows || [])
    .filter((row) => Number.isFinite(row.userScore))
    .map((row) => ({
      at: row.at || row.start,
      end: row.end || null,
      bucket: row.bucket,
      isoDate: isoOf(row),
      userScore: row.userScore,
      builtin: Boolean(row.builtin),
    }));
}

export function stretchAdjust(date, parts, stretches, currentSum) {
  const bucket = `${parts.dow}-${daypart(parts.hour)}`;
  const hit = (stretches || [])
    .filter((stretch) => {
      if (stretch.bucket !== bucket || stretch.isoDate !== parts.isoDate) return false;
      const at = Date.parse(stretch.at);
      if (!Number.isFinite(at) || !Number.isFinite(stretch.userScore)) return false;
      const end = stretch.end ? Date.parse(stretch.end) : at + STRETCH_MS;
      const start = stretch.end ? Date.parse(stretch.start || stretch.at) : at - 20 * 60000;
      const t = date.getTime();
      return t >= start && t <= end;
    })
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .pop();
  if (!hit) return { points: 0, builtin: false };
  return { points: Math.round((hit.userScore - currentSum) * STRETCH_PULL), builtin: Boolean(hit.builtin) };
}
