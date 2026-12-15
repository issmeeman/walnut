import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { goCall } from "../js/outlook.js";
import { overrideCall, safetyFor } from "../js/score.js";
import { applyObservedGust, applyObservedSky, pickFreshObs, readStationObs } from "../js/sources.js";
import { weatherDemand } from "../js/score.js";
import { zonedTimeToUtc } from "../js/time.js";

const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
const outlook = readFileSync(new URL("../js/outlook.js", import.meta.url), "utf8");

function wx(extra) {
  return {
    tempF: 61,
    pop: 75,
    precipIn: 0.02,
    snowIn: 0,
    windMph: 16,
    gustMph: 41,
    rain: true,
    snow: false,
    ice: false,
    text: "Rain",
    ...extra,
  };
}

test("41 mph gusts are the stop, and 75% rain alone is not", () => {
  const at = zonedTimeToUtc(2026, 12, 14, 20, 3);
  const gust = safetyFor(wx(), null, [], at);
  assert.equal(gust.level, "stop");
  assert.equal(gust.call, "Gusts to 41 mph · stay off the scooter");
  const rain = safetyFor(wx({ gustMph: 12, text: "Rain" }), null, [], at);
  assert.equal(rain.level, "caution");
  assert.equal(rain.call, null);
  const heavy = safetyFor(wx({ text: "Heavy Rain" }), null, [], at);
  assert.equal(heavy.level, "stop");
  assert.equal(heavy.call, "Gusts to 41 mph and heavy rain · stay off the scooter");
  const rough = safetyFor(wx({ gustMph: 31, text: "Cloudy", pop: 10, rain: false }), null, [], at);
  assert.equal(rough.level, "poor");
  assert.equal(rough.call, "Gusts to 31 mph · the ride is rough");
});

test("the banner uses the reason and is never a bare stay-off line", () => {
  const title = goCall(
    { safety: { level: "stop", call: "Gusts to 41 mph · stay off the scooter", label: "Gusts around 41 mph." }, score: 70, unconfirmed: true },
    [],
    [],
    new Date(),
  ).title;
  assert.match(title, /Gusts to 41 mph/);
  assert.match(title, /stay off the scooter/);
  assert.doesNotMatch(outlook, /Stay off the scooter/);
  assert.match(app, /if it were safe/);
  assert.match(app, /bar-gust/);
  assert.match(app, /gustSource === "measured"/);
});

test("a fresh KPHL gust replaces the model and damps the rest of the evening", () => {
  const now = zonedTimeToUtc(2026, 12, 14, 20, 30);
  const fresh = readStationObs({
    properties: {
      station: "https://api.weather.gov/stations/KPHL",
      timestamp: new Date(now.getTime() - 25 * 60000).toISOString(),
      windSpeed: { unitCode: "wmoUnit:km_h-1", value: 25.92 },
      windGust: { unitCode: "wmoUnit:km_h-1", value: 42.588 },
    },
  }, now.getTime());
  assert.equal(fresh.station, "KPHL");
  assert.equal(fresh.gustMph, 26);
  assert.equal(fresh.windMph, 16);
  const stale = readStationObs({
    properties: {
      station: "https://api.weather.gov/stations/KPHL",
      timestamp: new Date(now.getTime() - 100 * 60000).toISOString(),
      windSpeed: { unitCode: "wmoUnit:m_s-1", value: 5 },
      windGust: { unitCode: "wmoUnit:m_s-1", value: 12 },
    },
  }, now.getTime());
  assert.equal(stale, null);
  const kpne = readStationObs({
    properties: {
      station: "https://api.weather.gov/stations/KPNE",
      timestamp: new Date(now.getTime() - 10 * 60000).toISOString(),
      windSpeed: { unitCode: "wmoUnit:km_h-1", value: 16.56 },
      windGust: { unitCode: "wmoUnit:km_h-1", value: null },
    },
  }, now.getTime());
  assert.equal(kpne.gustMph, 10);
  assert.equal(kpne.gustReported, false);
  assert.equal(pickFreshObs([kpne, fresh]).station, "KPHL");

  const hours = {
    "2026-12-14T20": { gustMph: 40.7, windMph: 18, gustSource: "forecast" },
    "2026-12-14T21": { gustMph: 47.4, windMph: 20, gustSource: "forecast" },
    "2026-12-14T22": { gustMph: 37.6, windMph: 16, gustSource: "forecast" },
  };
  const report = applyObservedGust(hours, fresh, now);
  assert.equal(report.used, true);
  assert.equal(report.dampened, true);
  assert.equal(hours["2026-12-14T20"].gustMph, 26);
  assert.equal(hours["2026-12-14T20"].gustSource, "measured");
  assert.ok(hours["2026-12-14T21"].gustMph < 38, String(hours["2026-12-14T21"].gustMph));
  assert.equal(hours["2026-12-14T21"].gustSource, "forecast");
  assert.ok(hours["2026-12-14T22"].gustMph < 28);
  const mild = {
    "2026-12-14T20": { gustMph: 30, windMph: 16, gustSource: "forecast" },
    "2026-12-14T21": { gustMph: 32, windMph: 16, gustSource: "forecast" },
  };
  const small = applyObservedGust(mild, fresh, now);
  assert.equal(small.dampened, false);
  assert.equal(mild["2026-12-14T21"].gustMph, 32);
});

test("a fresh light-rain observation beats a heavy-rain forecast", () => {
  const now = zonedTimeToUtc(2026, 12, 14, 20, 30);
  const obs = readStationObs({
    properties: {
      station: "https://api.weather.gov/stations/KPHL",
      timestamp: new Date(now.getTime() - 20 * 60000).toISOString(),
      textDescription: "Light Rain and Fog/Mist",
      presentWeather: [
        { intensity: "light", weather: "rain", rawString: "-RA" },
        { intensity: null, weather: "fog_mist", rawString: "BR" },
      ],
      precipitationLastHour: { unitCode: "wmoUnit:mm", value: null },
      windSpeed: { unitCode: "wmoUnit:km_h-1", value: 27.792 },
      windGust: { unitCode: "wmoUnit:km_h-1", value: null },
    },
  }, now.getTime());
  assert.equal(obs.sky.rainWord, "Light");
  assert.equal(obs.sky.intensity, "light");
  assert.equal(obs.gustReported, false);
  const hours = {
    "2026-12-14T20": {
      tempF: 61, pop: 75, precipIn: 0.22, text: "Heavy Rain", rain: true,
      snow: false, ice: false, snowIn: 0, windMph: 15, gustMph: 41, gustSource: "forecast",
    },
  };
  applyObservedGust(hours, obs, now);
  const sky = applyObservedSky(hours, obs, now);
  assert.equal(sky.used, true);
  const hour = hours["2026-12-14T20"];
  assert.equal(hour.rainSource, "measured");
  assert.equal(hour.rainWord, "Light");
  assert.equal(hour.pop, null);
  assert.ok(hour.precipIn < 0.15);
  assert.doesNotMatch(hour.text, /heavy rain/i);
  const safety = safetyFor(hour, null, [], now);
  assert.equal(safety.level, "caution");
  assert.equal(safety.call, null);
  const demand = weatherDemand({ ...hour, pop: 95 }, null);
  assert.equal(/heavy/i.test(demand.label), false);
  const dry = readStationObs({
    properties: {
      station: "https://api.weather.gov/stations/KPNE",
      timestamp: new Date(now.getTime() - 5 * 60000).toISOString(),
      textDescription: "Cloudy",
      presentWeather: [],
      precipitationLastHour: { unitCode: "wmoUnit:mm", value: 0 },
      windSpeed: { unitCode: "wmoUnit:km_h-1", value: 16.56 },
      windGust: { unitCode: "wmoUnit:km_h-1", value: null },
    },
  }, now.getTime());
  assert.equal(dry.sky.rain, false);
  assert.equal(dry.sky.rainWord, "None");
});

test("the hour bars keep one track, and the wind mark is taken out of the flow", () => {
  const css = readFileSync(new URL("../css/app.css", import.meta.url), "utf8");
  assert.match(css, /\.bar-track > i \{/);
  assert.match(css, /\.bar-gust, \.bar-hold \{[^}]*position:\s*absolute/);
  assert.doesNotMatch(css, /\.bar i \{/);
});

test("override copy names every serious condition", () => {
  assert.equal(overrideCall("stop", [
    { level: "stop", phrase: "gusts to 41 mph" },
    { level: "poor", phrase: "heavy rain" },
    { level: "caution", phrase: "wet pavement" },
  ]), "Gusts to 41 mph and heavy rain · stay off the scooter");
  assert.equal(overrideCall("good", [{ level: "caution", phrase: "wet pavement" }]), null);
});
