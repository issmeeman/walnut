import { periodOn } from "./academic.js";
import { cvsAssessment } from "./cvs.js";
import { holidayInfo } from "./holidays.js";
import { applyLearning, EMPTY_LEARNING, stretchAdjust } from "./learn.js";
import { HOME, clamp, finite } from "./util.js";
import { bucketKey, DAY_NAMES, zonedParts } from "./time.js";
import { ridingFeelsLike, sunTimes } from "./sun.js";

const SHAPE = [
  26, 16, 9, 6, 6, 10,
  22, 32, 34, 32,
  40, 52, 56, 50,
  44, 33, 36, 54,
  70, 76, 72, 60,
  54, 40,
];

const NEUTRAL = {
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

export function demandDow(dow, hour) {
  return hour <= 1 ? (Number(dow) + 6) % 7 : dow;
}

export function baselinePoints(dow, hour) {
  dow = demandDow(dow, hour);
  let v = SHAPE[hour] ?? 20;
  if (dow === 1) v *= hour >= 21 ? 0.78 : 0.9;
  if (dow === 2) v *= 0.94;
  if (dow === 3) v *= 0.97;
  if (dow === 4 && hour >= 17 && hour <= 21) v *= 1.03;
  if (dow === 5) {
    if (hour >= 11 && hour <= 13) v *= 1.04;
    if (hour >= 17 && hour <= 20) v *= 1.05;
    if (hour >= 21 || hour <= 1) v *= 1.22;
  }
  if (dow === 6) {
    if (hour >= 11 && hour <= 13) v = Math.max(v, 66);
    if (hour >= 17 && hour <= 21) v *= 1.08;
    if (hour >= 22 || hour <= 1) v *= 1.32;
  }
  if (dow === 0) {
    if (hour >= 11 && hour <= 13) v = Math.max(v, 60);
    if (hour >= 21 || hour <= 1) v *= 0.78;
  }
  // Oct 12–Dec 6 dashes: Mon–Wed daytime ran about $7/hr under Thu–Sun,
  // and weekend mornings ran above weekday mornings. Lunch's old peak
  // sat above afternoons that paid as well or better.
  if (dow >= 1 && dow <= 3 && hour >= 6 && hour <= 16) v *= 0.85;
  if (dow === 4 && hour >= 7 && hour <= 16) v *= 1.08;
  // Friday daytime ran about $4/hr over the score on 12 dashes, so a small extra lift.
  if (dow === 5 && hour >= 7 && hour <= 16) v *= 1.12;
  if ((dow === 6 || dow === 0) && hour >= 7 && hour <= 10) v *= 1.15;
  return Math.round(v);
}

export function hospitalPoints(hour) {
  if (hour === 7 || hour === 15 || hour === 23) return 3;
  if (hour === 6 || hour === 8 || hour === 14 || hour === 16 || hour === 22) return 2;
  return 0;
}

function chance(wx) {
  return wx?.rainSource === "measured" ? 0 : finite(wx?.pop);
}

export function weatherDemand(wx, aqi) {
  if (!wx || !Number.isFinite(wx.tempF)) {
    return { points: 0, label: "Weather unavailable", missing: true };
  }
  let pts = 0;
  const reasons = [];
  const pop = chance(wx);
  const rain = Boolean(wx.rain) || finite(wx.precipIn) > 0.01 || /rain|shower|drizzle|thunder/i.test(wx.text || "");
  const snow = Boolean(wx.snow) || finite(wx.snowIn) > 0.01 || /snow|flurr/i.test(wx.text || "");
  const ice = Boolean(wx.ice) || /freezing rain|sleet|\bice\b|\bicy\b/i.test(wx.text || "");
  if (ice) {
    pts += 10;
    reasons.push("ice");
  } else if (snow) {
    pts += 12;
    reasons.push("snow");
  } else if (finite(wx.precipIn) >= 0.15 || (rain && pop >= 80)) {
    pts += 10;
    reasons.push("heavy rain");
  } else if (rain || pop >= 50) {
    pts += 6;
    reasons.push("rain");
  } else if (pop >= 30) {
    pts += 5;
    reasons.push("rain possible");
  }

  const t = wx.tempF;
  if (t <= 20) {
    pts += 8;
    reasons.push("very cold");
  } else if (t <= 32) {
    pts += 5;
    reasons.push("freezing");
  } else if (t >= 95) {
    pts += 6;
    reasons.push("extreme heat");
  } else if (t >= 88) {
    pts += 4;
    reasons.push("hot");
  }
  if (finite(aqi) >= 150) {
    pts += 2;
    reasons.push("smoky air");
  }
  pts = clamp(Math.round(pts), -6, 18);
  const label = reasons.length ? reasons.join(", ") : "neutral weather";
  return { points: pts, label, missing: false };
}

export function competitionPoints(wx, hour) {
  if (!wx || !Number.isFinite(wx.tempF)) return { points: 0, label: "" };
  let c = 0;
  const late = hour >= 22 || hour < 7;
  const nasty = wx.rain || wx.snow || wx.ice || wx.tempF < 36 || finite(wx.windMph) >= 20 || chance(wx) >= 50;
  if (wx.ice) c += 6;
  else if (nasty) c += 2;
  if (late) c += 3;
  if (wx.tempF < 28) c += 2;
  c = clamp(c, -6, 6);
  const label = c > 0 ? "Fewer dashers are likely out" : c < 0 ? "More dashers usually chase this hour" : "";
  return { points: c, label };
}

export function frictionPoints(wx) {
  if (!wx || !Number.isFinite(wx.tempF)) return { points: 0, label: "" };
  let f = 0;
  const bits = [];
  if (finite(wx.precipIn) >= 0.12 || (wx.rain && chance(wx) >= 70)) {
    f -= 2;
    bits.push("rain slows pickups");
  }
  if (wx.snow || finite(wx.snowIn) > 0.05) {
    f -= 4;
    bits.push("snow slows the scooter");
  }
  if (finite(wx.windMph) >= 18) {
    f -= 2;
    bits.push("wind");
  }
  if (finite(wx.gustMph) >= 30) {
    f -= 3;
    bits.push("strong gusts");
  }
  return { points: clamp(f, -8, 0), label: bits.join(", ") };
}

function schoolPoints(period, hour) {
  if (!period) return 0;
  const late = hour >= 20 || hour < 2;
  switch (period.kind) {
    case "finals":
      // Exams take the class-change rush off the street. Daytime is not a
      // demand boost. The part that holds up is late, when people are still
      // on campus studying and ordering in.
      return late ? 4 : 0;
    case "reading":
      return hour >= 18 ? 2 : 1;
    case "break":
      return -7;
    case "orientation":
      return 4;
    case "commencement":
      return 4;
    case "summer":
      return -3;
    default:
      return 0;
  }
}

export function campusPoints(parts, academic) {
  const penn = periodOn(academic?.penn, parts.isoDate);
  const drexel = periodOn(academic?.drexel, parts.isoDate);
  let points = schoolPoints(penn, parts.hour) + schoolPoints(drexel, parts.hour);
  points = clamp(points, -16, 10);
  const bits = [];
  if (penn) bits.push(`Penn ${penn.label}`);
  if (drexel) bits.push(`Drexel ${drexel.label}`);
  return {
    points,
    label: bits.join(" · "),
    penn,
    drexel,
  };
}

export function holidayPoints(parts, holidays) {
  const names = (holidays || []).filter((h) => h.date === parts.isoDate).map((h) => h.name);
  const info = holidayInfo(parts.isoDate);
  let pts = 0;
  const labels = [];
  if (info?.closed) {
    pts -= 36;
    labels.push(info.name);
  } else if (info?.kind === "early") {
    labels.push(info.name);
    if (parts.hour >= (info.closeHour ?? 20) - 1) pts -= 18;
    else if (parts.hour >= 16) pts -= 10;
    else pts -= 4;
  }
  if (!info && names.some((n) => /thanksgiving/i.test(n))) {
    pts -= 36;
    labels.push("Thanksgiving");
  }
  const known = [...new Set(labels)];
  const extra = names.filter((n) => !known.some((k) => n.toLowerCase().includes(k.toLowerCase().slice(0, 8))));
  return { points: pts, label: known.join(", "), names: [...known, ...extra], closed: Boolean(info?.closed), info };
}

export function paydayPoints(parts) {
  const weekday = parts.dow >= 1 && parts.dow <= 5;
  if ((parts.day === 1 || parts.day === 15) && weekday) {
    return { points: 4, label: parts.day === 1 ? "The 1st, a typical payday" : "The 15th, a typical payday" };
  }
  if (parts.dow === 5) {
    const sat = nextDay(parts.isoDate, 1);
    const sun = nextDay(parts.isoDate, 2);
    const hits = [sat, sun].map((iso) => Number(iso.slice(8))).some((d) => d === 1 || d === 15);
    if (hits) return { points: 3, label: "Payday lands this weekend" };
  }
  return { points: 0, label: "" };
}

function nextDay(iso, days) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${mm}-${dd}`;
}

const LOCAL_RE = /philly|philadelphia|university city|west phila|upenn|\bpenn\b|drexel|septa|schuylkill|walnut|center city/i;
const DISRUPT_RE = /strike|walkout|protest|shutdown|power outage|evacuation|\bemergency\b|road clos|streets? clos|closure/i;

export function newsPoints(headlines, date) {
  const t = date.getTime();
  let pts = 0;
  const hits = [];
  for (const h of headlines || []) {
    const pub = Date.parse(h.published);
    if (!Number.isFinite(pub)) continue;
    if (t - pub > 36 * 3600000 || pub - t > 6 * 3600000) continue;
    const title = h.title || "";
    if (!DISRUPT_RE.test(title) || !LOCAL_RE.test(`${title} ${h.source || ""}`)) continue;
    if (/snow|rain|storm|heat|cold|wind|ice/i.test(title) && !/strike|protest|shutdown|power|closure/i.test(title)) continue;
    pts += 2;
    hits.push(h);
  }
  return { points: Math.min(3, pts), hits };
}

function phaseOf(start, end, t, preMin, afterMin) {
  if (t >= end && t < end + afterMin * 60000) return "after";
  if (t >= start && t < end) return "during";
  if (t >= start - preMin * 60000 && t < start) return "pre";
  return null;
}

export function localEventPoints(events, date, parts) {
  let total = 0;
  const notes = [];
  for (const ev of events || []) {
    let phase = null;
    let pts = 0;
    if (ev.allDay) {
      if (parts.isoDate >= ev.startDate && parts.isoDate <= ev.endDate && parts.hour >= 11 && parts.hour <= 16) {
        phase = "allday";
        pts = 1 * finite(ev.weight, 1);
      }
    } else {
      const start = Date.parse(ev.start);
      const end = Date.parse(ev.end);
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
      phase = phaseOf(start, end, date.getTime(), 90, 75);
      if (phase === "after") pts = 7 * finite(ev.weight, 1);
      else if (phase === "pre") pts = 3 * finite(ev.weight, 1);
      else if (phase === "during") pts = 2 * finite(ev.weight, 1);
    }
    if (!pts) continue;
    total += pts;
    notes.push({ title: ev.title, phase, venue: ev.venue, hint: ev.hint, points: pts, end: ev.end, start: ev.start });
  }
  const points = Math.min(10, Math.round(total));
  return { points, notes };
}

export function proPoints(games, date) {
  let total = 0;
  const notes = [];
  const t = date.getTime();
  for (const g of games || []) {
    const start = Date.parse(g.start);
    const end = Date.parse(g.end);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const phase = phaseOf(start, end, t, 60, 50);
    if (!phase) continue;
    let pts = 0;
    const eagle = g.league === "nfl";
    const arena = g.league === "nba" || g.league === "nhl";
    if (phase === "during") {
      if (eagle) pts = g.phiHome ? 7 : 5;
      else if (arena) pts = g.phiHome ? 3 : 2;
      else pts = g.phiHome ? 2 : 1;
    } else if (phase === "after") {
      pts = eagle ? 3 : arena ? 2 : 1;
    } else if (phase === "pre") {
      pts = eagle ? 2 : 1;
    }
    if (!pts) continue;
    total += pts;
    notes.push({ name: g.name, league: g.league, phase, points: pts, phiHome: g.phiHome, start: g.start, end: g.end, opponent: g.opponent });
  }
  return { points: Math.min(8, Math.round(total)), notes };
}

const SAFETY_RANK = { unknown: 0, good: 0, caution: 1, poor: 2, stop: 3 };

export function joinReasons(phrases) {
  const clean = (phrases || []).filter(Boolean);
  if (!clean.length) return "";
  if (clean.length === 1) return clean[0];
  if (clean.length === 2) return `${clean[0]} and ${clean[1]}`;
  return `${clean.slice(0, -1).join(", ")} and ${clean[clean.length - 1]}`;
}

/** Plain line for a stop or poor override. Null when the demand verdict still stands. */
export function overrideCall(level, trips) {
  if (level !== "stop" && level !== "poor") return null;
  const serious = (trips || []).filter((t) => t.level === "stop" || t.level === "poor");
  const phrase = joinReasons(serious.map((t) => t.phrase));
  if (!phrase) return null;
  const lead = phrase.charAt(0).toUpperCase() + phrase.slice(1);
  return level === "stop" ? `${lead} · stay off the scooter` : `${lead} · the ride is rough`;
}

export function safetyFor(wx, aqi, alerts, date) {
  const notes = [];
  const trips = [];
  let level = wx && Number.isFinite(wx.tempF) ? "good" : "unknown";
  const bump = (lv, note, trip) => {
    if ((SAFETY_RANK[lv] || 0) > (SAFETY_RANK[level] || 0)) level = lv;
    if (note && !notes.includes(note)) notes.push(note);
    if (trip && !trips.some((t) => t.id === trip.id)) trips.push({ ...trip, level: lv });
  };
  if (!wx || !Number.isFinite(wx.tempF)) {
    return {
      level: "unknown",
      label: "No hourly weather for this hour.",
      notes: ["No hourly weather for this hour."],
      trips: [],
      call: null,
    };
  }
  const t = date.getTime();
  for (const a of alerts || []) {
    const on = a.onset ? Date.parse(a.onset) : -Infinity;
    const off = a.ends ? Date.parse(a.ends) : Infinity;
    if (Number.isFinite(on) && t < on) continue;
    if (Number.isFinite(off) && t > off) continue;
    const name = `${a.event || ""} ${a.headline || ""}`;
    const event = a.event || "Weather alert";
    if (/ice|freezing rain|sleet/i.test(name)) bump("stop", event, { id: "alert-ice", phrase: event });
    else if (/blizzard|snow squall|winter storm/i.test(name)) bump("stop", event, { id: "alert-snow", phrase: event });
    else if (/tornado|severe thunderstorm/i.test(name)) bump("stop", event, { id: "alert-storm", phrase: event });
    else if (/high wind|wind advisory|wind warning/i.test(name)) bump("caution", event, { id: "alert-wind", phrase: event });
    else if (/flood|excessive heat|extreme cold/i.test(name)) bump("caution", event, { id: "alert", phrase: event });
  }
  if (wx.ice) bump("stop", "Ice or freezing rain. Don't ride.", { id: "ice", phrase: "ice" });
  if (finite(wx.snowIn) >= 0.3 || /heavy snow|blizzard/i.test(wx.text || "")) {
    bump("stop", "Snow is sticking. Don't ride.", { id: "snow", phrase: "sticking snow" });
  } else if (wx.snow || finite(wx.snowIn) > 0.01) {
    bump("poor", "Snow. Traction will be bad.", { id: "snow", phrase: "snow" });
  }
  const gust = finite(wx.gustMph, finite(wx.windMph));
  if (gust >= 45) {
    bump("stop", `Gusts around ${Math.round(gust)} mph. Too much for a scooter.`, {
      id: "gust",
      phrase: `gusts to ${Math.round(gust)} mph`,
    });
  } else if (gust >= 25) {
    bump("caution", `Gusts around ${Math.round(gust)} mph. Rideable, with extra battery draw.`, {
      id: "gust",
      phrase: `gusts to ${Math.round(gust)} mph`,
    });
  } else if (finite(wx.windMph) >= 20) {
    bump("caution", `Wind around ${Math.round(wx.windMph)} mph.`, { id: "wind", phrase: `wind at ${Math.round(wx.windMph)} mph` });
  }
  if (wx.tempF <= 8) {
    bump("stop", `${Math.round(wx.tempF)}°F is too cold to ride.`, { id: "cold", phrase: `${Math.round(wx.tempF)}°F` });
  } else if (wx.tempF <= 18) {
    bump("poor", `${Math.round(wx.tempF)}°F. Range drops and hands go numb.`, { id: "cold", phrase: `${Math.round(wx.tempF)}°F` });
  } else if (wx.tempF <= 32) {
    bump("caution", "Below freezing. Battery range will be shorter.", { id: "cold", phrase: "below freezing" });
  }
  if (finite(wx.precipIn) >= 0.15 || /heavy rain|thunderstorm/i.test(wx.text || "")) {
    bump("poor", "Heavy rain. Brakes and sight lines get worse.", { id: "rain", phrase: "heavy rain" });
  } else if (wx.rain || chance(wx) >= 50) {
    bump("caution", "Wet pavement.", { id: "rain", phrase: "wet pavement" });
  }
  if (finite(aqi) >= 150) bump("caution", `Air quality is ${Math.round(aqi)}. A hard ride will feel it.`, { id: "aqi", phrase: `air quality ${Math.round(aqi)}` });
  else if (finite(aqi) >= 100) notes.push(`Air quality is ${Math.round(aqi)}, rough if you're sensitive.`);
  const base =
    level === "good" ? "Fine for the scooter." : level === "unknown" ? "Ride conditions unknown." : notes[0];
  const light = level === "unknown" ? "" : daylightLine(date);
  const label = light ? `${base} ${light}` : base;
  return { level, label, notes, trips, call: overrideCall(level, trips) };
}

function daylightLine(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  const parts = zonedParts(date);
  const sun = sunTimes(parts.year, parts.month, parts.day, HOME.lat, HOME.lon);
  if (!sun?.sunrise || !sun?.sunset) return "";
  const t = date.getTime();
  const rise = sun.sunrise.getTime();
  const set = sun.sunset.getTime();
  if (t < rise - 25 * 60000) return "It's dark. Use a light.";
  if (t < rise) return "Sunrise is close.";
  if (set - t > 45 * 60000) return "";
  if (t < set) return "Sunset is close.";
  return "It's dark. Use a light.";
}

export const WIND_RIDE_GUST = 25;
export const WIND_STOP_GUST = 45;
export function windyGust(gustMph) {
  const gust = Number(gustMph);
  return Number.isFinite(gust) && gust >= WIND_RIDE_GUST && gust < WIND_STOP_GUST;
}

/** Pay and pace trim: 15% at 25–34 mph gusts, 25% at 35–44 mph. */
export function windPayFactor(gustMph) {
  const gust = Number(gustMph);
  if (!windyGust(gust)) return 1;
  return gust >= 35 ? 0.75 : 0.85;
}

export function windPaceFactor(gustMph) {
  return windPayFactor(gustMph);
}

export function rangeFactor(tempF, windMph, gustMph = null) {
  if (!Number.isFinite(tempF)) return null;
  let t;
  if (tempF >= 70) t = 1;
  else if (tempF >= 50) t = 0.95 + ((tempF - 50) / 20) * 0.05;
  else if (tempF >= 32) t = 0.8 + ((tempF - 32) / 18) * 0.15;
  else if (tempF >= 15) t = 0.65 + ((tempF - 15) / 17) * 0.15;
  else t = 0.55;
  const windCut = Math.min(0.18, Math.max(0, finite(windMph) - 8) * 0.008);
  const gust = Number(gustMph);
  const gustCut = windyGust(gust) ? Math.min(0.16, 0.08 + (gust - WIND_RIDE_GUST) * 0.004) : 0;
  return clamp(t * (1 - windCut) * (1 - gustCut), 0.4, 1);
}

export function estOrdersPerHour(score) {
  // Deliveries per dash hour on the Oct 12–Dec 6 log: about 2.5 when the
  // score is around 40, about 3.3 around 50, about 4.3 around 60, about 4.7
  // once the score is in the hot band. Below 30 is outside that log.
  if (score < 30) return 1.8;
  if (score < 42) return 2.5;
  if (score < 50) return 2.9;
  if (score < 58) return 3.5;
  if (score < 68) return 4.3;
  return 4.7;
}

export function bandFor(score) {
  if (score >= 88) return "fire";
  if (score >= 68) return "hot";
  if (score >= 50) return "good";
  if (score >= 30) return "okay";
  return "slow";
}

export function verdictFor(band) {
  return { fire: "On fire", hot: "Hot", good: "Good", okay: "Okay", slow: "Slow" }[band] || "Okay";
}

function visualFor(score, safetyLevel) {
  if (safetyLevel === "stop") return "stop";
  const band = bandFor(score);
  if (safetyLevel === "poor" && (band === "fire" || band === "hot")) return "rough";
  return band;
}

function seasonPhrase(penn, drexel) {
  const kinds = [penn?.kind, drexel?.kind].filter(Boolean);
  if (kinds.includes("finals") || kinds.includes("reading")) return "in finals week";
  if (kinds.length && kinds.every((k) => k === "break")) return "on break";
  if (kinds.includes("break")) return "with campus thinned out";
  if (kinds.includes("orientation")) return "during move-in";
  return "";
}

function whyText(visual, scaled, campus, localNotes, proNotes, holidayLabel) {
  if (visual === "stop") return "Demand may be there, but this is not an hour to ride.";
  const bits = [];
  const letting = localNotes.find((n) => n.phase === "after");
  const pre = localNotes.find((n) => n.phase === "pre");
  if (letting) bits.push(`a game is letting out at ${letting.venue}`);
  else if (pre) bits.push(`a game is about to start at ${pre.venue}`);
  const eagle = proNotes.find((n) => n.league === "nfl" && (n.phase === "during" || n.phase === "pre"));
  if (eagle) bits.push(eagle.phase === "pre" ? "the Eagles are about to start" : "the Eagles are on");
  else if (proNotes.some((n) => n.phase === "during")) bits.push("a Philly team is playing");
  if (scaled.weather >= 8) bits.push("weather is pushing people to order in");
  else if (scaled.weather <= -3) bits.push("nice weather pulls people outside");
  if (scaled.campus <= -8) bits.push("campus is quiet");
  else if (scaled.campus >= 4 && campus.label) bits.push(campus.label);
  if (scaled.holiday <= -8) bits.push("a lot of kitchens are closed");
  else if (scaled.holiday >= 5 && holidayLabel) bits.push(holidayLabel.toLowerCase());
  if (scaled.payday >= 3) bits.push("it's a typical payday");
  const lead = {
    fire: "This is one of the stronger windows the public data can see.",
    hot: "This looks like a real shift.",
    good: "Solid enough to plan around.",
    okay: "You'll get orders, with quiet gaps.",
    slow: "Not much is moving.",
    rough: "Demand looks strong, and the ride looks rough.",
  }[visual];
  const clause = bits.slice(0, 2).join(", and ");
  if (!clause) return lead;
  return `${lead} ${clause.charAt(0).toUpperCase()}${clause.slice(1)}.`;
}

function kickerFor(visual) {
  return {
    fire: "Go make the night.",
    hot: "This is a shift.",
    good: "Worth heading out.",
    okay: "There will be gaps.",
    slow: "No rush to leave.",
    rough: "The money is there. The ride is not friendly.",
    stop: "Park the scooter.",
  }[visual];
}

function lookupWeather(date, ctx, typical) {
  if (typical) return NEUTRAL;
  const parts = zonedParts(date);
  const key = `${parts.isoDate}T${String(parts.hour).padStart(2, "0")}`;
  const wx = ctx.weatherHours?.[key];
  if (wx && Number.isFinite(wx.tempF)) return wx;
  return null;
}

function contextPlanningCvs(ctx, parts) {
  if (ctx?.planning) return { active: false, points: 0 };
  return cvsAssessment(parts, ctx.cvsLogs);
}

function rawComponents(date, ctx, typical) {
  const parts = zonedParts(date);
  const wx = lookupWeather(date, ctx, typical);
  const campus = campusPoints(parts, ctx.academic);
  const holiday = holidayPoints(parts, ctx.holidays);
  let campusPts = campus.points;
  let holidayPts = holiday.points;
  let softened = false;
  if (!holiday.closed && campusPts + holidayPts < -22 && campusPts + holidayPts !== 0) {
    const s = -22 / (campusPts + holidayPts);
    campusPts *= s;
    holidayPts *= s;
    softened = true;
  }
  const weather = weatherDemand(wx, typical ? null : ctx.aqi);
  const competition = competitionPoints(wx, parts.hour);
  const friction = frictionPoints(wx);
  const local = typical ? { points: 0, notes: [] } : localEventPoints(ctx.events, date, parts);
  const pro = typical ? { points: 0, notes: [] } : proPoints(ctx.games, date);
  const news = typical ? { points: 0, hits: [] } : newsPoints(ctx.headlines, date);
  const pay = paydayPoints(parts);
  const cvs = contextPlanningCvs(ctx, parts);
  const components = {
    baseline: baselinePoints(parts.dow, parts.hour),
    hospital: hospitalPoints(parts.hour),
    weather: weather.points,
    campus: Math.round(campusPts),
    local: local.points,
    pro: pro.points,
    holiday: Math.round(holidayPts),
    payday: pay.points,
    news: news.points,
    competition: competition.points,
    friction: friction.points,
    cvs: cvs.points,
  };
  return { parts, wx, campus, holiday, weather, competition, friction, local, pro, news, pay, cvs, components, softened };
}

const CAUTION = 40;

export function externalSignal(components) {
  const campus = components.campus || 0;
  // A campus boost is still a prior. A campus drop (break, summer) is evidence
  // the neighborhood is thinner. Weather, games, holidays, and news are evidence.
  return (
    Math.abs(components.weather || 0) +
    Math.abs(components.local || 0) +
    Math.abs(components.pro || 0) +
    Math.abs(components.holiday || 0) +
    Math.abs(components.news || 0) +
    Math.abs(components.cvs || 0) +
    Math.max(0, -campus)
  );
}

export function shapeTrust(dow, hour) {
  dow = demandDow(dow, hour);
  if (hour >= 17 && hour <= 20) return dow === 5 || dow === 6 ? 0.9 : 0.78;
  if ((dow === 5 || dow === 6) && (hour >= 21 || hour < 2)) return 0.82;
  if (hour >= 2 && hour <= 5) return 0.88;
  if (hour >= 11 && hour <= 13) return 0.22;
  if (hour >= 14 && hour < 17) return 0.4;
  if (hour >= 7 && hour < 10) return 0.5;
  return 0.45;
}

export function unconfirmedAdjustment(parts, components, learning) {
  const personal = learning?.bucketN?.[bucketKey(parts)] || 0;
  if (personal >= 0.5) return { points: 0, trust: 1, thin: false };
  const signal = externalSignal(components);
  if (signal >= 10) return { points: 0, trust: 1, thin: false };
  const shape = shapeTrust(parts.dow, parts.hour);
  const trust = shape + (1 - shape) * Math.min(1, signal / 10);
  const baseline = components.baseline || 0;
  const adjusted = Math.round(CAUTION + (baseline - CAUTION) * trust);
  const points = adjusted - baseline;
  return { points, trust, thin: points !== 0 };
}

export function scoreAt(date, ctx) {
  const context = ctx || {};
  const learning = context.learning || EMPTY_LEARNING;
  const actual = rawComponents(date, context, false);
  const typical = rawComponents(date, context, true);
  const bucket = bucketKey(actual.parts);
  const applied = applyLearning(actual.components, bucket, learning);
  const typicalApplied = applyLearning(typical.components, bucket, learning);
  const unconfirmed = unconfirmedAdjustment(actual.parts, actual.components, learning);
  const typicalUnconfirmed = unconfirmedAdjustment(typical.parts, typical.components, learning);
  const preStretch = applied.sum + unconfirmed.points;
  const typicalPre = typicalApplied.sum + typicalUnconfirmed.points;
  const stretch = stretchAdjust(date, actual.parts, learning.stretches, preStretch);
  const typicalStretch = stretchAdjust(date, typical.parts, learning.stretches, typicalPre);
  const rawSum = preStretch + stretch.points;
  const typicalRaw = typicalPre + typicalStretch.points;
  const closedHoliday = Boolean(actual.holiday?.closed);
  const score = closedHoliday ? clamp(Math.min(rawSum, 16), 0, 100) : clamp(rawSum, 0, 100);
  const typicalScore = closedHoliday ? clamp(Math.min(typicalRaw, 16), 0, 100) : clamp(typicalRaw, 0, 100);
  const safety = safetyFor(actual.wx, context.aqi, context.alerts, date);
  const visual = visualFor(score, safety.level);
  const band = bandFor(score);
  const rows = breakdownRows(applied, actual, learning);
  if (unconfirmed.points) {
    rows.push({
      id: "unconfirmed",
      label: "No rating yet",
      points: unconfirmed.points,
      detail: "You haven't rated this day and time on this phone. Today's weather and the calendar are still in the score.",
    });
  }
  if (stretch.points) {
    rows.push({
      id: "stretch",
      label: stretch.builtin ? "Built-in note, this stretch" : "Your read, this stretch",
      points: stretch.points,
      detail: stretch.builtin
        ? "Thursday Dec 10, 2026, about 11:20 AM ET, rated about 30. It is not in the saved log, and it steps aside when you log this slot."
        : "From the quick rating or shift score you saved for this stretch.",
    });
  }
  if (rawSum !== score) {
    rows.push({
      id: "cap",
      label: rawSum > 100 ? "Capped at 100" : "Held at 0",
      points: score - rawSum,
      detail: "The pieces add past the 0–100 scale.",
    });
  }
  const season = seasonPhrase(actual.campus.penn, actual.campus.drexel);
  const day = DAY_NAMES[actual.parts.dow];
  let why = whyText(visual, applied.scaled, actual.campus, actual.local.notes, actual.pro.notes, actual.holiday.label);
  let kicker = kickerFor(visual);
  let celebrate = visual === "fire" || visual === "hot";
  if (unconfirmed.thin) {
    celebrate = false;
    const slot = `${day} ${daypartLabel(actual.parts.hour)}`;
    why = `You haven't rated this ${slot}. It's still the usual ${slot}, today's weather, and the calendar.`;
    kicker = "Use this as a guide.";
  } else if (stretch.points && stretch.builtin) {
    why = "Built-in note from Thursday Dec 10, about 11:20 AM: this stretch was about 30. It counts until you log the slot yourself.";
  } else if (stretch.points) {
    why = "Your rating for this stretch is in the number.";
  }
  const delta = score - typicalScore;
  const roundedDelta = Math.round(delta);
  const when = season ? `${day} ${season}` : day;
  const comparison =
    Math.abs(roundedDelta) < 6
      ? `In line with a typical ${when}`
      : roundedDelta > 0
        ? `${roundedDelta} above a typical ${when}`
        : `${Math.abs(roundedDelta)} below a typical ${when}`;
  const usualRange = finite(context.usualRangeMi, 18);
  const factor = actual.wx ? rangeFactor(actual.wx.tempF, actual.wx.windMph, actual.wx.gustMph) : null;
  const structural = Object.values(actual.components).reduce((s, v) => s + v, 0);
  return {
    at: date.toISOString(),
    score,
    structural,
    typicalScore,
    delta: roundedDelta,
    comparison,
    band,
    visual,
    verdict: safety.call || (visual === "rough" ? "Rough ride" : verdictFor(band)),
    kicker,
    why,
    celebrate,
    unconfirmed: unconfirmed.thin,
    cvs: actual.cvs?.active ? actual.cvs : null,
    confidence: null,
    weatherMissing: !actual.wx,
    safety,
    breakdown: rows,
    components: actual.components,
    scaled: applied.scaled,
    bucket,
    bucketPoints: applied.bucketPoints,
    offset: applied.offset,
    campusLabel: actual.campus.label,
    penn: actual.campus.penn,
    drexel: actual.campus.drexel,
    wx: actual.wx,
    localNotes: actual.local.notes,
    proNotes: actual.pro.notes,
    newsHits: actual.news.hits,
    holidayNames: actual.holiday.names,
    ride: {
      feelsLikeF: actual.wx ? ridingFeelsLike(actual.wx.tempF, actual.wx.windMph) : null,
      rangeFactor: factor,
      rangeMi: factor == null ? null : Math.round(usualRange * factor * 10) / 10,
      usualRangeMi: usualRange,
      tempF: actual.wx?.tempF ?? null,
      windMph: actual.wx?.windMph ?? null,
      gustMph: actual.wx?.gustMph ?? null,
      gustSource: actual.wx?.gustSource || "",
      gustReported: actual.wx?.gustReported !== false,
      rainSource: actual.wx?.rainSource || "",
      rainWord: actual.wx?.rainWord || "",
      pop: actual.wx?.pop ?? null,
      text: actual.wx?.text || "",
    },
    parts: actual.parts,
  };
}

function breakdownRows(applied, actual, learning) {
  const s = applied.scaled;
  const scaleNote = (id) => {
    const scale = learning.factorScale?.[id];
    if (!scale || Math.abs(scale - 1) < 0.05) return "";
    return ` Your log ×${scale.toFixed(2)}.`;
  };
  const rows = [
    {
      id: "baseline",
      label: `${DAY_NAMES[actual.parts.dow]} ${daypartLabel(actual.parts.hour)} pattern`,
      points: s.baseline,
      detail: "The usual shape for this hour and weekday, before today's weather and events.",
    },
  ];
  const extra = [
    ["hospital", "Hospital shift change", s.hospital, "Estimated from 7–3–11 shift changes at HUP, CHOP, and Penn Presbyterian. Not a live census."],
    ["weather", weatherLabel(actual), s.weather, `${actual.weather.label}. Public forecast, not DoorDash.`],
    ["campus", "Campus calendar", s.campus, `${actual.campus.label || "No term dates for this day."}${actual.softened ? " Softened so the hospitals and neighbors still count." : ""}`],
    ["local", "Nearby game", s.local, localDetail(actual.local.notes)],
    ["pro", "Philly pro sports", s.pro, proDetail(actual.pro.notes)],
    ["holiday", "Holiday", s.holiday, actual.holiday.label || "Holiday"],
    ["payday", "Payday", s.payday, `${actual.pay.label}. A typical calendar payday, not your employer's.`],
    ["news", "Local news", s.news, actual.news.hits.map((h) => h.title).slice(0, 2).join(" · ")],
    ["competition", "Likely competition", s.competition, `${actual.competition.label}. Estimated. We can't see how many Dashers are online.`],
    ["friction", "Scooter pace", s.friction, actual.friction.label || "Weather slowing trips."],
    ["cvs", "CVS scans", s.cvs, actual.cvs?.detail || "From your own report. Only 9:00–9:50."],
  ];
  for (const [id, label, points, detail] of extra) {
    if (!points) continue;
    rows.push({ id, label, points, detail: `${detail || ""}${scaleNote(id)}`.trim() });
  }
  if (applied.bucketPoints) {
    rows.push({
      id: "bucket",
      label: learning.seedActive ? "This slot's correction" : "Your history this slot",
      points: applied.bucketPoints,
      detail: learning.seedActive
        ? "Includes a built-in note from Thursday Dec 10, 2026, about 11:20 AM ET, rated about 30. It is not a saved shift, and it drops out of any Thursday lunch you log yourself."
        : "Learned from shifts and quick ratings you saved for this day and daypart.",
    });
  }
  if (applied.offset) {
    rows.push({
      id: "offset",
      label: "Your overall calibration",
      points: applied.offset,
      detail: "A small nudge from how your shifts have compared with the forecast.",
    });
  }
  const head = rows[0];
  const rest = rows.slice(1).sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
  return [head, ...rest];
}

function daypartLabel(hour) {
  if (hour >= 5 && hour < 10) return "morning";
  if (hour >= 10 && hour < 14) return "lunch";
  if (hour >= 14 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "dinner";
  if (hour >= 21 || hour < 2) return "late night";
  return "overnight";
}

function weatherLabel(actual) {
  if (!actual.wx) return "Weather missing";
  const t = Math.round(actual.wx.tempF);
  return `${t}°F ${actual.weather.label}`;
}

function localDetail(notes) {
  if (!notes.length) return "";
  return notes
    .map((n) => {
      const where = n.hint ? `${n.venue} (${n.hint})` : n.venue;
      if (n.phase === "after") return `${n.title} letting out at ${where}`;
      if (n.phase === "pre") return `${n.title} starting soon at ${where}`;
      if (n.phase === "during") return `${n.title} underway at ${where}`;
      return `${n.title} at ${where}`;
    })
    .join(" · ");
}

function proDetail(notes) {
  if (!notes.length) return "";
  return notes
    .map((n) => {
      if (n.phase === "after") return `${n.name} just ended`;
      if (n.phase === "pre") return `${n.name} about to start`;
      return `${n.name} is on`;
    })
    .join(" · ");
}

export { HOME };
