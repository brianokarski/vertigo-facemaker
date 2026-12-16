// Layer names the watch understands. A layer inside `live` whose name (first word) is one of
// these keys is redrawn with live data; every other layer is baked into the background image.
const DIGITS = "0123456789";
const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const LETTERS = UPPER + UPPER.toLowerCase();

// kind: "clock" | "date" | "number" (Figma text around the number is kept) | "text" (whole value is live)
// source: "watch" (read on the watch) | "web" (from vertigorunning.com/api/watch, refreshed ~30 min)
export const TEXT_KEYS = {
  time:      { kind: "clock",  chars: DIGITS + ":", source: "watch", desc: "10:42 (follows 12/24h setting)" },
  hour:      { kind: "clock",  chars: DIGITS, source: "watch", desc: "10" },
  minute:    { kind: "clock",  chars: DIGITS, source: "watch", desc: "42" },
  seconds:   { kind: "clock",  chars: DIGITS, source: "watch", desc: "07 (only updates when the watch is awake)" },
  ampm:      { kind: "clock",  chars: "AMP", source: "watch", desc: "AM / PM (blank in 24h mode)" },
  date:      { kind: "date",   chars: LETTERS + DIGITS + " .,/-", source: "watch", desc: "format copied from the placeholder: \"WEDNESDAY\", \"OCT. 15\", \"Mon 15\", \"15/10\"…" },
  weekday:   { kind: "date",   chars: LETTERS, source: "watch", desc: "same as date; \"WED\" or \"WEDNESDAY\"" },
  month:     { kind: "date",   chars: LETTERS + ".", source: "watch", desc: "same as date; \"OCT\" or \"OCTOBER\"" },
  day:       { kind: "date",   chars: DIGITS, source: "watch", desc: "same as date; \"15\"" },
  temp:      { kind: "number", chars: DIGITS + "-", source: "watch", desc: "72 (°F or °C from watch settings)" },
  battery:   { kind: "number", chars: DIGITS, source: "watch", desc: "85" },
  steps:     { kind: "number", chars: DIGITS + ",", source: "watch", desc: "8,432" },
  stepsK:    { kind: "number", chars: DIGITS + ".", source: "watch", desc: "8.4 (thousands)" },
  distance:  { kind: "number", chars: DIGITS + ".", source: "watch", desc: "3.2 (mi or km from watch settings)" },
  cal:       { kind: "number", chars: DIGITS + ",", source: "watch", desc: "420" },
  hr:        { kind: "number", chars: DIGITS, source: "watch", desc: "62 (current heart rate)" },
  // Garmin's own metrics (Complications API, API 4.2+). "--" if the watch doesn't have it.
  bodyBattery:    { kind: "number", chars: DIGITS + "-", source: "watch", desc: "78 (Body Battery)" },
  stress:         { kind: "number", chars: DIGITS + "-", source: "watch", desc: "25 (stress level)" },
  recovery:       { kind: "number", chars: DIGITS + "-", source: "watch", desc: "18 (recovery time left, hours). Placeholder \"18H\" keeps the H" },
  trainingStatus: { kind: "text",   chars: LETTERS + " -", source: "watch", desc: "PRODUCTIVE (training status). ALL CAPS placeholder → uppercase" },
  vo2max:         { kind: "number", chars: DIGITS + "-", source: "watch", desc: "54 (running VO2 max)" },
  weeklyRun:      { kind: "number", chars: DIGITS + ".-", source: "watch", desc: "34.6 (run distance this week, mi or km from watch settings; live, no server)" },
  intensityMin:   { kind: "number", chars: DIGITS + ",-", source: "watch", desc: "150 (intensity minutes this week)" },
  floors:         { kind: "number", chars: DIGITS + "-", source: "watch", desc: "12 (floors climbed today)" },
  pulseOx:        { kind: "number", chars: DIGITS + "-", source: "watch", desc: "97 (Pulse Ox %)" },
  respiration:    { kind: "number", chars: DIGITS + "-", source: "watch", desc: "14 (breaths per minute)" },
  sleepScore:     { kind: "number", chars: DIGITS + "-", source: "watch", desc: "82 (sleep score; newer watches only, API 6.0.2: not the 965)" },
  sunrise:        { kind: "number", chars: DIGITS + ":-", source: "watch", desc: "6:42 (follows 12/24h setting)" },
  sunset:         { kind: "number", chars: DIGITS + ":-", source: "watch", desc: "17:58 (follows 12/24h setting)" },
  notifications:  { kind: "number", chars: DIGITS + "-", source: "watch", desc: "3 (unread notifications)" },
  race5k:         { kind: "number", chars: DIGITS + ":-", source: "watch", desc: "19:42 (predicted 5K)" },
  race10k:        { kind: "number", chars: DIGITS + ":-", source: "watch", desc: "41:05 (predicted 10K)" },
  raceHalf:       { kind: "number", chars: DIGITS + ":-", source: "watch", desc: "1:31:20 (predicted half marathon)" },
  raceMarathon:   { kind: "number", chars: DIGITS + ":-", source: "watch", desc: "3:12:40 (predicted marathon)" },
  weeklyMi:  { kind: "text",   chars: DIGITS + "./-", source: "web", desc: "3.0/29: run miles Mon–today / planned run miles this week; without web data, the watch's weekly run distance" },
  today:     { kind: "text",   chars: LETTERS + DIGITS + " .-", source: "web", desc: "6mi GA: today's planned workout (REST if none). ALL CAPS placeholder → 6MI GA" },
  tomorrow:  { kind: "text",   chars: LETTERS + DIGITS + " .-", source: "web", desc: "6mi EZ: tomorrow's planned workout (REST if none). ALL CAPS placeholder → 6MI EZ" },
  restingHr: { kind: "number", chars: DIGITS + "-", source: "web", desc: "51: today's resting HR from Intervals.icu; without web data, the watch's 7-day average" },
  hrv:       { kind: "text",   chars: DIGITS + "/-BALOWHIG", source: "web", desc: "58/BAL: last night's HRV / status (BAL, LOW, HIGH)" },
  load:      { kind: "number", chars: DIGITS + "-", source: "web", desc: "29: Intervals.icu fatigue (ATL)" },
};

export const ALIASES = { miles: "distance", km: "distance", calories: "cal", heartRate: "hr", rhr: "restingHr", atl: "load", weekly: "weeklyMi", bb: "bodyBattery", vo2: "vo2max", spo2: "pulseOx" };

// Ellipses (stroke only) drawn as progress arcs. Optional `sweep=270` in the layer name.
export const ARC_KEYS = { stepsRing: "steps / step goal", batteryRing: "battery %", bodyBatteryRing: "Body Battery %" };

// Groups of stroke-only ellipse arcs drawn as a segmented gauge. Segments fill in angle order
// (clockwise); the first segment's color is "on", the last one's is "off".
export const SEGMENT_KEYS = { batteryBar: "battery %", stepsBar: "steps / step goal", bodyBatteryBar: "Body Battery %" };

// Layers shown only when something is true. Any layer type: a text layer ("×", "DONE") is drawn in its font,
// anything else (a vector check mark, a group) is exported as a small image.
export const FLAG_KEYS = {
  todayDone: "shown once you've run today (from the watch's own activity history, instantly)",
  todayPending: "shown while today has a planned run that isn't done yet",
};

export const keyOf = (name) => {
  const k = String(name).trim().split(/\s+/)[0];
  return ALIASES[k] ?? k;
};
export const isDataKey = (name) => { const k = keyOf(name); return k in TEXT_KEYS || k in ARC_KEYS || k in SEGMENT_KEYS || k in FLAG_KEYS; };
export const ALL_KEYS = [...Object.keys(TEXT_KEYS), ...Object.keys(ARC_KEYS), ...Object.keys(ALIASES)];
