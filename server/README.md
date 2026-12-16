# Training data server (optional)

The watch face can show **weekly miles vs plan, tomorrow's workout, resting HR, HRV (+ status) and load** from
[Intervals.icu](https://intervals.icu). Garmin doesn't let watch faces read most of these, so a tiny server reads
Intervals.icu and the watch fetches the result through the Garmin Connect app on your phone (about every 30 minutes).

```json
{ "d": "2026-12-15", "wk": "3.0/29", "ty": "3mi GA", "td": 1, "tm": "6mi GA", "rhr": 51, "hrv": 58, "hs": "BAL", "atl": 29 }
```

Skip this and the face still works. Those rows just show `--`.

## What each number means

| Field | Shows |
|---|---|
| `wk` | Run miles Monday → today / planned run miles this week (Mon–Sun), runs only |
| `ty` | Today's planned run, same format as `tm` |
| `td` | `1` once a run is recorded today (the watch also checks its own activity history, so the check shows right away) |
| `tm` | Tomorrow's planned run, e.g. `6mi GA` (distance + tag from the workout name). No run → the other workout (`CLIMB`, `LIFT`), else `REST` |
| `rhr` | Latest resting HR |
| `hrv` + `hs` | Last night's HRV, and a status: 7-day average vs your previous ~8 weeks → `BAL`, `LOW`, `HIGH` (`--` until there are 14 nights) |
| `atl` | Intervals.icu Fatigue (ATL) |

Tweak the logic in [`lib/summary.mjs`](lib/summary.mjs) (tests: `npm test`).

## Deploy to Vercel (free)

1. Intervals.icu → **Settings → Developer Settings**: copy your **API key** and **athlete ID** (looks like `i123456`).
   For "garmin → intervals" sync, connect Garmin under Settings → Connections.
2. Make up a long random token: `openssl rand -hex 16`
3. Deploy this folder:
   ```sh
   cd server
   npx vercel deploy --prod
   npx vercel env add INTERVALS_API_KEY      # paste the API key
   npx vercel env add INTERVALS_ATHLETE_ID   # paste the athlete ID
   npx vercel env add WATCH_TOKEN            # paste the token
   npx vercel deploy --prod                  # redeploy with the env vars
   ```
4. Test it (replace the URL and token):
   ```sh
   curl -H "Authorization: Bearer YOUR_TOKEN" https://YOUR-PROJECT.vercel.app/api/watch
   ```
5. In the repo root: `cp .env.example .env`, fill in `WATCH_URL` and `WATCH_TOKEN`, then `npm run secret && npm run build`.

Any host that runs a Node 20 function works; [`api/watch.mjs`](api/watch.mjs) is a standard `(req, res)` handler, and
`getSummary()` can be called from anything else.
