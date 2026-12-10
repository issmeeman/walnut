import { hourKey } from "./time.js";

/**
 * One real observation, shipped in the app because the phone log starts empty.
 * Matthew was out dashing Thursday Dec 10, 2026, about 11:20 AM ET. The model
 * said 66. He rates it about 30. It is not written into his saved log. A shift
 * or a quick rating for that same Thursday lunch replaces it.
 */
export const SEED_ID = "builtin-2026-12-10-thu-lunch";

export const SEED_OBSERVATIONS = [
  {
    id: SEED_ID,
    builtin: true,
    label: "Built-in note",
    note: "Thursday Dec 10, 2026, about 11:20 AM ET. Out dashing near 40th & Walnut. The model said 66. Rated about 30. Very slow.",
    at: "2026-12-10T16:20:00.000Z",
    userScore: 30,
    wx: {
      tempF: 48,
      pop: 1,
      precipIn: 0,
      snowIn: 0,
      windMph: 5,
      gustMph: 9.4,
      rain: false,
      snow: false,
      ice: false,
      text: "Mostly Sunny",
    },
  },
];

export function weatherForSeed(seed, weatherHours) {
  const hours = { ...(weatherHours || {}) };
  const key = hourKey(new Date(seed.at));
  if (!hours[key] || !Number.isFinite(hours[key].tempF)) hours[key] = seed.wx;
  return hours;
}

export function builtinRecord(seed, scored) {
  return {
    id: seed.id,
    builtin: true,
    at: seed.at,
    isoDate: scored.parts.isoDate,
    bucket: scored.bucket,
    components: scored.components,
    structural: scored.structural,
    realized: seed.userScore,
    userScore: seed.userScore,
    weight: 1,
    label: seed.label,
    note: seed.note,
  };
}
