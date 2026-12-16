// Turns Intervals.icu data into the tiny JSON the watch face reads.
// Pure functions (tested in summary.test.mjs); api/watch.mjs does the fetching.
//
// { d: "2026-12-15", wk: "3.0/29", ty: "3mi GA", td: 1, tm: "6mi GA", rhr: 51, hrv: 58, hs: "BAL", atl: 29 }

const METERS_PER_MILE = 1609.344;
const RUN_TYPES = new Set(["Run", "TrailRun", "VirtualRun", "TreadmillRun"]);

export const isRun = (type) => !!type && RUN_TYPES.has(type);

/** YYYY-MM-DD for `date` in `timeZone`. */
export function localDate(date, timeZone) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function addDays(ymd, days) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Monday of the week containing `ymd`. */
export function mondayOf(ymd) {
  const dow = new Date(`${ymd}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(ymd, -((dow + 6) % 7));
}

/** Planned distance in miles: event distance, else "(6mi)" / "(10km)" in the name. */
export function plannedMiles(e) {
  if (e.distance && e.distance > 0) return e.distance / METERS_PER_MILE;
  const m = (e.name ?? "").match(/(\d+(?:\.\d+)?)\s*(mi|km)\b/i);
  if (!m) return 0;
  const v = parseFloat(m[1]);
  return m[2].toLowerCase() === "km" ? v / 1.609344 : v;
}

// Workout name -> short tag. First match wins.
const TAGS = [
  [/recovery/i, "REC"],
  [/\b(easy|ez)\b/i, "EZ"],
  [/\bGA\b|general aerobic/i, "GA"],
  [/endurance/i, "END"],
  [/\blong\b/i, "LONG"],
  [/medium[- ]long|\bMLR\b/i, "MLR"],
  [/marathon pace|\bMP\b/i, "MP"],
  [/half marathon pace|\bHMP\b/i, "HMP"],
  [/lactate|threshold|\bLT\b/i, "LT"],
  [/tempo/i, "TEMPO"],
  [/vo2/i, "VO2"],
  [/interval/i, "INT"],
  [/hill/i, "HILLS"],
  [/fartlek/i, "FART"],
  [/race/i, "RACE"],
  [/stride/i, "STR"],
];
const firstWord = (name) => (name.replace(/\(.*?\)/g, "").trim().split(/\s+/)[0] ?? "").toUpperCase();
function tagFor(name) {
  for (const [re, tag] of TAGS) if (re.test(name)) return tag;
  return firstWord(name).slice(0, 5);
}

// Calendar entries that aren't really workouts. Edit to taste.
const IGNORE = /sperti|vit d|lamp/i;

/** "6mi GA". Runs win; otherwise the first other workout ("CLIMB", "LIFT"); else "REST".
 * Lowercase "mi" on purpose: an ALL CAPS placeholder on the watch face uppercases it. */
export function workoutLabel(events) {
  const workouts = events.filter((e) => (e.category ?? "WORKOUT") === "WORKOUT");
  const run = workouts.find((e) => isRun(e.type));
  if (run) {
    const mi = plannedMiles(run);
    const half = Math.round(mi * 2) / 2;
    const dist = mi > 0 ? `${Number.isInteger(half) ? half : half.toFixed(1)}mi` : "";
    return [dist, tagFor(run.name ?? "")].filter(Boolean).join(" ").slice(0, 10) || "RUN";
  }
  const other = workouts.find((e) => !IGNORE.test(e.name ?? ""));
  if (!other) return "REST";
  if (other.type === "WeightTraining") return "LIFT";
  return firstWord(other.name ?? "").slice(0, 10) || "XT";
}

export const tomorrowLabel = workoutLabel;

/** True if a run was recorded on `day` (YYYY-MM-DD). */
export const ranOn = (activities, day) => activities.some((a) => isRun(a.type) && a.start_date_local.slice(0, 10) === day);

/** "3.0/29": run miles done this week / planned run miles this week. */
export function weeklyLabel(activities, weekEvents) {
  const done = activities.filter((a) => isRun(a.type)).reduce((s, a) => s + (a.distance ?? 0), 0) / METERS_PER_MILE;
  const planned = weekEvents
    .filter((e) => (e.category ?? "WORKOUT") === "WORKOUT" && isRun(e.type))
    .reduce((s, e) => s + plannedMiles(e), 0);
  return `${done.toFixed(1)}/${Math.round(planned)}`;
}

/**
 * HRV status, Garmin-style: 7-day average of nightly HRV vs a personal baseline
 * (mean ± max(SD, 5%) of the previous ~8 weeks). Needs 14+ nights.
 */
export function hrvStatus(wellness) {
  const nights = wellness.filter((w) => typeof w.hrv === "number" && w.hrv > 0).map((w) => ({ id: w.id, hrv: w.hrv }));
  if (nights.length < 14) return "--";
  const weekStart = addDays(nights[nights.length - 1].id, -6);
  const week = nights.filter((n) => n.id >= weekStart).map((n) => n.hrv);
  const base = nights.filter((n) => n.id < weekStart).map((n) => n.hrv);
  if (week.length < 3 || base.length < 10) return "--";
  const mean = base.reduce((s, v) => s + v, 0) / base.length;
  const sd = Math.sqrt(base.reduce((s, v) => s + (v - mean) ** 2, 0) / base.length);
  const avg7 = week.reduce((s, v) => s + v, 0) / week.length;
  const band = Math.max(sd, mean * 0.05);
  if (avg7 < mean - band) return "LOW";
  if (avg7 > mean + band) return "HIGH";
  return "BAL";
}

export function buildWatchSummary({ today, weekActivities, weekEvents, wellness }) {
  const tomorrow = addDays(today, 1);
  const weekEnd = addDays(mondayOf(today), 6);
  const latest = (k) => {
    for (let i = wellness.length - 1; i >= 0; i--) {
      const v = wellness[i][k];
      if (typeof v === "number" && v > 0) return v;
    }
    return null;
  };
  const day = wellness.find((w) => w.id === today);
  const atl = typeof day?.atl === "number" ? day.atl : latest("atl");
  return {
    d: today,
    wk: weeklyLabel(weekActivities, weekEvents.filter((e) => e.start_date_local.slice(0, 10) <= weekEnd)),
    ty: workoutLabel(weekEvents.filter((e) => e.start_date_local.slice(0, 10) === today)),
    td: ranOn(weekActivities, today) ? 1 : 0,
    tm: workoutLabel(weekEvents.filter((e) => e.start_date_local.slice(0, 10) === tomorrow)),
    rhr: latest("restingHR"),
    hrv: typeof day?.hrv === "number" ? Math.round(day.hrv) : null,
    hs: hrvStatus(wellness),
    atl: atl == null ? null : Math.round(atl),
  };
}
