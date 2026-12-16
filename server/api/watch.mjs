// GET /api/watch  ->  training numbers for the watch face, from Intervals.icu.
// Deploy the server/ folder to Vercel (see server/README.md). Env vars:
//   INTERVALS_API_KEY     Intervals.icu → Settings → Developer Settings → API key
//   INTERVALS_ATHLETE_ID  e.g. i123456 (same page)
//   WATCH_TOKEN           any long random string; the watch sends it as "Authorization: Bearer <token>"
import { timingSafeEqual } from "node:crypto";
import { addDays, buildWatchSummary, localDate, mondayOf } from "../lib/summary.mjs";

const API = "https://intervals.icu/api/v1";

function authorized(req, token) {
  const header = req.headers.authorization ?? "";
  const presented = header.startsWith("Bearer ") ? header.slice(7) : new URL(req.url, "http://x").searchParams.get("t") ?? "";
  const a = Buffer.from(presented);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function getSummary({ apiKey, athleteId, now = new Date() }) {
  const headers = { authorization: "Basic " + Buffer.from(`API_KEY:${apiKey}`).toString("base64") };
  const get = async (path) => {
    const res = await fetch(API + path, { headers });
    if (!res.ok) throw new Error(`Intervals.icu ${path.split("?")[0]} failed (${res.status})`);
    return res.json();
  };
  const athlete = await get(`/athlete/${athleteId}`);
  const today = localDate(now, athlete.timezone || "UTC");
  const monday = mondayOf(today);
  const sunday = addDays(monday, 6);
  const tomorrow = addDays(today, 1);
  const eventsTo = tomorrow > sunday ? tomorrow : sunday;
  const [weekActivities, weekEvents, wellness] = await Promise.all([
    get(`/athlete/${athleteId}/activities?oldest=${monday}&newest=${today}`),
    get(`/athlete/${athleteId}/events?oldest=${monday}&newest=${eventsTo}&category=WORKOUT`),
    get(`/athlete/${athleteId}/wellness?oldest=${addDays(today, -62)}&newest=${today}`),
  ]);
  return buildWatchSummary({ today, weekActivities, weekEvents, wellness });
}

export default async function handler(req, res) {
  const { INTERVALS_API_KEY: apiKey, INTERVALS_ATHLETE_ID: athleteId, WATCH_TOKEN: token } = process.env;
  res.setHeader("cache-control", "no-store");
  if (!apiKey || !athleteId || !token) return res.status(500).json({ error: "server misconfigured: set INTERVALS_API_KEY, INTERVALS_ATHLETE_ID, WATCH_TOKEN" });
  if (!authorized(req, token)) return res.status(401).json({ error: "unauthorized" });
  try {
    res.status(200).json(await getSummary({ apiKey, athleteId }));
  } catch (err) {
    res.status(502).json({ error: String(err?.message ?? err).slice(0, 120) });
  }
}
