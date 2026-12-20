/**
 * Matthew's scooters. Range math in the Dash Recommender still uses Walnut's
 * stated 25-mile pack, 20-mile safe range, and the same cold/wind factor as
 * the Scooter tab. Full-charge hours are the manufacturers' published times,
 * not a measurement of these packs.
 */
export const SCOOTERS = [
  {
    id: "gt06",
    name: "EOEOTWO GT06 23Ah",
    shortName: "GT06",
    packAh: 23.4,
    claimedMiles: 40,
    fullChargeHours: 6.5,
    chargeNote: "EOEOTWO lists 6 to 7 hours for a full GT06 23.4Ah charge. Walnut uses 6.5.",
  },
  {
    id: "navee",
    name: "NAVEE GT3 Max",
    shortName: "NAVEE",
    packAh: 12.75,
    claimedMiles: 34,
    fullChargeHours: 10,
    chargeNote: "NAVEE lists about 10 hours for a full GT3 Max charge.",
  },
  {
    id: "v40",
    name: "5th Wheel V40 Pro",
    shortName: "V40 Pro",
    packAh: 7.5,
    claimedMiles: 25,
    fullChargeHours: 5.5,
    chargeNote: "5th Wheel lists about 4 to 6 hours for a full V40 Pro charge. Walnut uses 5.5.",
  },
];

export const DEFAULT_SCOOTER_ID = "gt06";

export function scooterById(id) {
  return SCOOTERS.find((row) => row.id === id) || SCOOTERS[0];
}

export function formatChargeHours(hours) {
  const n = Number(hours);
  if (!Number.isFinite(n) || n <= 0) return "0 hours";
  if (Math.abs(n - Math.round(n)) < 0.05) {
    const whole = Math.round(n);
    return whole === 1 ? "1 hour" : `${whole} hours`;
  }
  return `${n} hours`;
}
