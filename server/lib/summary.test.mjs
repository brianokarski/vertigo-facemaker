// node --test server/lib
import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, buildWatchSummary, hrvStatus, mondayOf, tomorrowLabel, weeklyLabel } from "./summary.mjs";

const ev = (date, name, type, distance = 0) => ({ start_date_local: `${date}T08:00:00`, name, type, category: "WORKOUT", distance });
const act = (date, type, distance) => ({ start_date_local: `${date}T07:00:00`, type, distance });

test("mondayOf", () => {
  assert.equal(mondayOf("2026-12-15"), "2026-12-14");
  assert.equal(mondayOf("2026-12-20"), "2026-12-14");
});

test("tomorrowLabel", () => {
  assert.equal(tomorrowLabel([ev("d", "☀️ Sperti Vit D (5min)", "Workout"), ev("d", "GA Run (6mi)", "Run", 9656.04)]), "6mi GA");
  assert.equal(tomorrowLabel([ev("d", "Long Run (10mi)", "Run", 16093.4)]), "10mi LONG");
  assert.equal(tomorrowLabel([ev("d", "Easy Run (5mi)", "Run")]), "5mi EZ");
  assert.equal(tomorrowLabel([ev("d", "Climb (easy)", "Workout")]), "CLIMB");
  assert.equal(tomorrowLabel([ev("d", "Single-Leg Accessory (B)", "WeightTraining")]), "LIFT");
  assert.equal(tomorrowLabel([]), "REST");
});

test("weeklyLabel counts runs only", () => {
  const acts = [act("2026-12-15", "Run", 4866.9), act("2026-12-14", "Ride", 30000)];
  const plan = [ev("2026-12-15", "GA Run (3mi)", "Run", 4828.02), ev("2026-12-16", "GA Run (6mi)", "Run", 9656.04)];
  assert.equal(weeklyLabel(acts, plan), "3.0/9");
});

test("hrvStatus", () => {
  const series = (vals) => vals.map((v, i) => ({ id: addDays("2026-12-15", i - vals.length + 1), hrv: v }));
  const base = Array.from({ length: 40 }, (_, i) => 64 + (i % 5) - 2);
  assert.equal(hrvStatus(series([60, 61])), "--");
  assert.equal(hrvStatus(series([...base, 64, 65, 63, 64, 66, 63, 64])), "BAL");
  assert.equal(hrvStatus(series([...base, 55, 54, 56, 55, 53, 56, 54])), "LOW");
  assert.equal(hrvStatus(series([...base, 74, 75, 73, 76, 74, 75, 74])), "HIGH");
});

test("today is not done until a run is recorded", () => {
  const s = buildWatchSummary({ today: "2026-12-16", weekActivities: [act("2026-12-15", "Run", 4866.9), act("2026-12-16", "Ride", 20000)],
    weekEvents: [ev("2026-12-16", "Endurance Run (6mi)", "Run", 9656.04)], wellness: [] });
  assert.deepEqual([s.ty, s.td], ["6mi END", 0]);
});

test("buildWatchSummary", () => {
  const s = buildWatchSummary({
    today: "2026-12-15",
    weekActivities: [act("2026-12-15", "Run", 4866.9)],
    weekEvents: [ev("2026-12-15", "GA Run (3mi)", "Run", 4828.02), ev("2026-12-16", "GA Run (6mi)", "Run", 9656.04), ev("2026-12-21", "GA Run (5mi)", "Run", 8046.7)],
    wellness: [{ id: "2026-12-14", hrv: 66, restingHR: 51, atl: 30 }, { id: "2026-12-15", hrv: 58.4, restingHR: 50, atl: 29.04 }],
  });
  assert.deepEqual(s, { d: "2026-12-15", wk: "3.0/9", ty: "3mi GA", td: 1, tm: "6mi GA", rhr: 50, hrv: 58, hs: "--", atl: 29 });
});
