/**
 * West Philly / US holiday rules for dash planning.
 * Closed days are sit-out holidays. Early-close days keep a daytime window
 * and stop before the evening shutdown.
 */

function pad(n) {
  return String(n).padStart(2, "0");
}

function iso(year, month, day) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function dowOf(year, month, day) {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Anonymous Gregorian computus. */
export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

export function thanksgivingDay(year) {
  const firstDow = dowOf(year, 11, 1);
  const firstThu = firstDow <= 4 ? 1 + (4 - firstDow) : 1 + (11 - firstDow);
  return { month: 11, day: firstThu + 21 };
}

const CLOSED = {
  noteSkip: (name) => `${name} · Most places closed — skip`,
};

const EARLY = {
  "12-24": { name: "Christmas Eve", closeHour: 19, note: "Christmas Eve · Many places close early" },
  "12-31": { name: "New Year's Eve", closeHour: 20, note: "New Year's Eve · Many places close early" },
  "01-01": { name: "New Year's Day", closeHour: 20, note: "New Year's Day · Many places close early" },
  "07-04": { name: "July 4th", closeHour: 20, note: "July 4th · Many places close early" },
};

export function holidayInfo(isoDate) {
  const [year, month, day] = String(isoDate || "").split("-").map(Number);
  if (!year || !month || !day) return null;
  const key = `${pad(month)}-${pad(day)}`;
  if (month === 12 && day === 25) {
    return { kind: "closed", name: "Christmas Day", closed: true, closeHour: null, note: CLOSED.noteSkip("Christmas Day") };
  }
  const thanks = thanksgivingDay(year);
  if (month === thanks.month && day === thanks.day) {
    return { kind: "closed", name: "Thanksgiving Day", closed: true, closeHour: null, note: CLOSED.noteSkip("Thanksgiving Day") };
  }
  const easter = easterSunday(year);
  if (month === easter.month && day === easter.day) {
    return { kind: "early", name: "Easter", closed: false, closeHour: 19, note: "Easter · Many places close early" };
  }
  const early = EARLY[key];
  if (early) return { kind: "early", closed: false, ...early };
  return null;
}

export function holidayNote(isoDate) {
  return holidayInfo(isoDate)?.note || "";
}

export function isClosedHoliday(isoDate) {
  return Boolean(holidayInfo(isoDate)?.closed);
}

export function holidayCloseHour(isoDate) {
  const info = holidayInfo(isoDate);
  return info && !info.closed && Number.isFinite(info.closeHour) ? info.closeHour : null;
}
