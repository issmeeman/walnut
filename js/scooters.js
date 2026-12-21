/**
 * Matthew's scooters. Safe mild-day range is the Dash Recommender pack after
 * leaving a reserve. Cold and wind still scale it with Walnut's range factor.
 * Full-charge hours are the manufacturers' published times.
 */
export const SCOOTERS = [
  {
    id: "gt06",
    name: "EOEOTWO GT06 23Ah",
    shortName: "GT06",
    packAh: 23.4,
    claimedMiles: 40,
    safeMildMi: 20,
    fullChargeHours: 6.5,
    chargeNote: "EOEOTWO lists 6 to 7 hours for a full GT06 23.4Ah charge. Walnut uses 6.5.",
  },
  {
    id: "navee",
    name: "NAVEE GT3 Max",
    shortName: "NAVEE",
    packAh: 12.75,
    claimedMiles: 34,
    safeMildMi: 18,
    fullChargeHours: 10,
    steadyHours: 2,
    chargeNote: "NAVEE lists about 10 hours for a full GT3 Max charge. Steady orders last about 2 hours.",
  },
  {
    id: "v40",
    name: "5th Wheel V40 Pro",
    shortName: "V40 Pro",
    packAh: 7.5,
    claimedMiles: 25,
    safeMildMi: 11,
    fullChargeHours: 5.5,
    chargeNote: "5th Wheel lists about 4 to 6 hours for a full V40 Pro charge. Walnut uses 5.5.",
  },
];

export const DEFAULT_SCOOTER_ID = "gt06";

export function scooterById(id) {
  return SCOOTERS.find((row) => row.id === id) || SCOOTERS[0];
}

export function defaultSpareScooterId(scooterId) {
  return scooterById(scooterId).id === "gt06" ? "navee" : "gt06";
}

export function spareScooterIdFor(settings = {}) {
  const primary = scooterById(settings.scooterId).id;
  const spare = SCOOTERS.some((row) => row.id === settings.spareScooterId) ? settings.spareScooterId : "";
  if (spare && spare !== primary) return spare;
  return defaultSpareScooterId(primary);
}

/** Crisp PACK line for the scooter currently selected. */
export function scooterSpecLine(scooter) {
  const row = scooter && scooter.safeMildMi ? scooter : scooterById(scooter);
  return `${row.fullChargeHours} hr full charge · ${row.safeMildMi} mi mild safe range`;
}

const LEGACY_RANGE_DEFAULTS = new Set([18, 25]);

function clampRangeMi(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  if (n < 5 || n > 60) return null;
  return Math.round(n);
}

export function rangeOverridesFrom(settings = {}) {
  const raw = settings.rangeOverrides && typeof settings.rangeOverrides === "object" ? settings.rangeOverrides : {};
  const out = {};
  for (const scooter of SCOOTERS) {
    const n = clampRangeMi(raw[scooter.id]);
    if (n != null) out[scooter.id] = n;
  }
  return out;
}

/**
 * Mild-day miles for the selected scooter. A saved per-scooter override wins.
 * Otherwise the scooter's own mild safe range is used.
 */
export function mildRangeFor(settings = {}, scooterId = settings.scooterId) {
  const scooter = scooterById(scooterId);
  const overrides = rangeOverridesFrom(settings);
  if (overrides[scooter.id] != null) return overrides[scooter.id];
  return scooter.safeMildMi;
}

/** Adopt a real custom global range once. Ignore leftover 18 / 25 defaults. */
export function migrateRangeSettings(settings = {}) {
  const scooter = scooterById(settings.scooterId);
  const rangeOverrides = rangeOverridesFrom(settings);
  const stored = clampRangeMi(settings.usualRangeMi);
  if (
    rangeOverrides[scooter.id] == null &&
    stored != null &&
    stored !== scooter.safeMildMi &&
    !LEGACY_RANGE_DEFAULTS.has(stored)
  ) {
    rangeOverrides[scooter.id] = stored;
  }
  return applyScooterChoice({ ...settings, scooterId: scooter.id, rangeOverrides }, scooter.id);
}

export function applyScooterChoice(settings = {}, scooterId) {
  const scooter = scooterById(scooterId);
  const previous = scooterById(settings.scooterId).id;
  const spare = spareScooterIdFor(settings);
  const next = { ...settings, scooterId: scooter.id, rangeOverrides: rangeOverridesFrom(settings) };
  next.spareScooterId = spare === scooter.id
    ? (previous !== scooter.id ? previous : defaultSpareScooterId(scooter.id))
    : spare;
  next.usualRangeMi = mildRangeFor(next, scooter.id);
  return next;
}

export function saveRangeOverride(settings = {}, miles) {
  const scooter = scooterById(settings.scooterId);
  const n = clampRangeMi(miles);
  const rangeOverrides = rangeOverridesFrom(settings);
  if (n == null) return applyScooterChoice(settings, scooter.id);
  if (n === scooter.safeMildMi) delete rangeOverrides[scooter.id];
  else rangeOverrides[scooter.id] = n;
  return { ...settings, scooterId: scooter.id, rangeOverrides, usualRangeMi: n };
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
