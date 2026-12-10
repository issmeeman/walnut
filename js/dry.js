/**
 * Slow stretches when University City empties out.
 *
 * Penn dates checked Dec 10, 2026 against the Almanac calendar:
 * https://almanac.upenn.edu/penn-academic-calendar
 * Fall term ends Dec 17, 2026. Spring classes start Jan 20, 2027.
 * Spring break March 6–14, 2027 (classes resume March 15).
 * Spring term ends May 17, 2027. Summer session June 1–August 13, 2027.
 * Fall 2027 move-in and orientation start August 25. Classes start August 31.
 *
 * Drexel quarter boundaries checked Dec 10, 2026 against
 * https://www.online.drexel.edu/support/academic-calendars.aspx
 * and the gaps already transcribed from
 * https://drexel.edu/provost/policies-calendars/academic-calendars/
 * Fall exams end Dec 12, 2026. Winter classes start Jan 4, 2027.
 * Winter exams end March 20, 2027. Spring classes start March 29, 2027.
 * The Provost calendar lists spring break as March 22–28, 2027 (js/academic.js).
 * Spring exams end June 12, 2027. Summer classes June 21–August 7, 2027.
 * The Provost page says Drexel switches to semesters on August 23, 2027.
 * Summer 2027 is a shortened transition quarter (Provost announcement, Nov 5, 2025).
 */

export const LEAD_DAYS = 14;

export const DRY_SOURCES = [
  { name: "Penn Almanac", url: "https://almanac.upenn.edu/penn-academic-calendar" },
  { name: "Drexel Office of the Provost", url: "https://drexel.edu/provost/policies-calendars/academic-calendars/" },
  { name: "Drexel Online quarter dates", url: "https://www.online.drexel.edu/support/academic-calendars.aspx" },
];

export const DRY_STRETCHES = [
  {
    id: "winter-both-2026",
    level: "dead",
    start: "2026-12-18",
    end: "2027-01-03",
    title: "Winter break empties University City",
    reason:
      "Penn’s fall term ends December 17, 2026, and spring classes start January 20, 2027. Drexel’s fall exams end December 12, and winter classes start January 4. From December 18 through January 3 both campuses are out.",
  },
  {
    id: "winter-penn-2027",
    level: "thin",
    start: "2027-01-04",
    end: "2027-01-19",
    title: "Penn is still on winter break",
    reason:
      "Drexel winter classes start January 4, 2027. Penn stays out until classes resume January 20. 40th & Walnut stays thinner until Penn is back.",
  },
  {
    id: "penn-spring-2027",
    level: "thin",
    start: "2027-03-06",
    end: "2027-03-14",
    title: "Penn spring break",
    reason:
      "Penn spring break is March 6–14, 2027. Classes resume March 15. Drexel is still in its winter quarter, with classes through March 13 and exams March 15–20, so this is Penn leaving, not both schools.",
  },
  {
    id: "drexel-spring-2027",
    level: "thin",
    start: "2027-03-22",
    end: "2027-03-28",
    title: "Drexel spring break",
    reason:
      "Drexel’s spring break is March 22–28, 2027, after winter exams end March 20 and before spring classes start March 29. Penn is back in session.",
  },
  {
    id: "penn-leaves-2027",
    level: "thin",
    start: "2027-05-18",
    end: "2027-06-12",
    title: "Penn’s spring term is over",
    reason:
      "Penn’s spring term ends May 17, 2027. Drexel’s spring classes run through June 5 and exams through June 12. Campus thins as Penn leaves, before the summer stretch.",
  },
  {
    id: "summer-2027",
    level: "dead",
    start: "2027-06-13",
    end: "2027-08-24",
    title: "Summer empties the regular term",
    reason:
      "Drexel’s spring exams end June 12, 2027, then a short break and a shortened summer quarter June 21–August 7. Penn’s summer session, June 1–August 13, is much smaller than the fall and spring terms. Penn move-in starts August 25. Drexel switches to semesters on August 23.",
  },
];

export function dayDiff(fromIso, toIso) {
  const [ay, am, ad] = fromIso.split("-").map(Number);
  const [by, bm, bd] = toIso.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}

export function formatDryDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function activeDryStretch(isoDate, stretches = DRY_STRETCHES, leadDays = LEAD_DAYS) {
  const running = stretches.filter((stretch) => isoDate >= stretch.start && isoDate <= stretch.end);
  if (running.length) {
    return running.slice().sort((a, b) => (a.level === "dead" ? -1 : 1) - (b.level === "dead" ? -1 : 1))[0];
  }
  const upcoming = stretches
    .map((stretch) => ({ stretch, days: dayDiff(isoDate, stretch.start) }))
    .filter((item) => item.days > 0 && item.days <= leadDays)
    .sort((a, b) => a.days - b.days);
  return upcoming[0]?.stretch || null;
}

export function describeDry(stretch, isoDate) {
  const until = dayDiff(isoDate, stretch.start);
  const during = until <= 0 && isoDate <= stretch.end;
  const left = during ? dayDiff(isoDate, stretch.end) + 1 : 0;
  const dates = `${formatDryDate(stretch.start)} – ${formatDryDate(stretch.end)}`;
  const countdown = during
    ? left === 1
      ? "Last day of this stretch."
      : `${left} days left.`
    : `${until} day${until === 1 ? "" : "s"} until it starts.`;
  const save = during
    ? stretch.level === "dead"
      ? "This is the dead stretch. Keep spending tight."
      : "This quieter stretch is on. Keep spending tight."
    : stretch.level === "dead"
      ? "Start saving. This stretch gets dead."
      : "Start setting money aside. It gets quieter.";
  return { ...stretch, during, until: Math.max(0, until), left, dates, countdown, save };
}

export function isDryDismissed(dismissed, stretch, isoDate) {
  return Boolean(dismissed && stretch && dismissed.id === stretch.id && dismissed.on === isoDate);
}
