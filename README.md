# Walnut

A phone-first score for whether DoorDashing around **40th & Walnut, University City** looks lucrative right now. It is for a courier on an electric scooter. Open it on an iPhone, add it to the Home Screen, and the big number is the answer.

The score is an **estimate from public proxies**. DoorDash does not publish live demand, busyness, or pay for this area. If a source fails, that row says unavailable. Nothing here is invented to fill a gap.

## What you see

- **Now.** A 0–100 gauge, a verdict (Slow, Okay, Good, Hot, On fire), a plain-English why, and how it compares with a typical hour like this. A separate call says go, wait, sit it out, or stay off the scooter. High scores glow. Low scores stay quiet.
- **What went into it.** Each factor is a signed chip. The chips add up to the number.
- **Hours.** A curve for the next two days, the best blocks today and tomorrow, and a lookup: pick a date and a start and end time (or tap an hour) and see that window’s score, the drivers, and a confidence that falls the further out you look.
- **Scooter.** Ride conditions are separate from demand: rain, ice, wind, cold, air quality, sunset, nearby closures, and a battery-range estimate.
- **Log.** Start, end, optional earnings, optional order count, and your own 0–100. Edit, delete, export, and import. The log stays on the phone.

Checked about every minute. Weather is polled about every two minutes.

## Score

Bands: **0–29 Slow, 30–49 Okay, 50–67 Good, 68–87 Hot, 88–100 On fire.** An 80 is a real shift. On fire is stacked conditions, not a normal clear evening.

The number is the usual shape for this weekday and hour, plus adjustments:

| Piece | What it does |
|---|---|
| Weekday and hour | Lunch and dinner are the base. Friday and Saturday evenings run hotter. Mid-afternoon and deep night run cold. University City Saturdays get a late bump. Mon–Wed daytime is lighter than Thu–Fri, and weekend mornings run a bit hotter than weekday mornings, from dashes logged Oct 12–Dec 6, 2026. |
| Hospital shift change | Small bumps at 7 AM, 3 PM, and 11 PM. This is a prior for HUP, CHOP, and Penn Presbyterian. It is not a live census. |
| Weather | Rain, snow, freezing cold, and extreme heat raise ordering. A chilly hour (above freezing) or a pleasant dry hour does not move the score on its own. Capped around +18 / −6. |
| Campus | Penn and Drexel term dates. Finals add a little after 8 PM, when people are still on campus studying. Daytime exams are not a demand boost. Reading days add a little, more in the evening. Break subtracts. Both schools on break is the big drop, and it is capped so the hospitals and the neighbors still count. Summer is a smaller dip. |
| CVS scans | 9:00–9:50 only, from Matthew’s own report. The prior is 2.5 tasks at $10.80 (about $22–$32, usually 2–3). That is +26 on the score before any log. It is not a guarantee, and it is zero after 9:50. Optional counts he saves for a morning pull the estimate, shrunk toward 2.5. |
| Nearby games | Home events at the Palestra, Franklin Field, the Daskalakis Center, and Penn Park. The largest bump is the 75 minutes after the scheduled end, when people are leaving. |
| Philly pro teams | Eagles, Sixers, Flyers, and Phillies from ESPN. This is a citywide TV effect. The stadiums are outside the 2-mile radius. |
| Holidays | Thanksgiving and Christmas pull down. Christmas Eve evening pulls down. New Year’s Eve evening and New Year’s Day midday push up. July 4th afternoon pulls down a little. |
| Payday | +4 on a weekday 1st or 15th, or +3 on the Friday before when that date is a weekend. This is a typical calendar, not your employer’s. |
| News | At most +3, and only for a fresh local disruption (strike, closure, outage). Weather headlines are not double-counted. |
| Likely competition | A small guess, capped at ±6. Nasty weather and late hours are treated as fewer scooters out. **We cannot see how many Dashers are online.** |
| Scooter pace | Heavy rain, snow, and strong wind shave a few points because trips take longer. |

Ice, heavy snow, extreme cold, or very high gusts do **not** get a celebratory screen. The demand number can still be high. The verdict switches to **Don’t ride**.

The Now screen does not show a confidence percentage. That number used to start near 12% and only rose when a rating was saved on the phone, which read as “this score is probably wrong.” The score is a public estimate. DoorDash does not share live orders, and the screen says so. A missing rating for the slot does not throw the number out. Checked on 93 dashes around 40th & Walnut from October 12 to December 6, 2026, higher scores tended to pay better per hour. One hour can still miss. A lookup further out says when the weather forecast is thinning, and past the hourly forecast it says the score is calendar-only.

A bare weekday curve is not shown as a sure thing. Lunch and the quiet hours are pulled toward the middle until something else is in the number: bad weather, a game, a holiday, a campus shutdown, or a rating for that slot. Dinner keeps more of its usual shape. The words name that shape. They do not tell you the number is a guess.

## Learning

Shift logs live in `localStorage` under `walnut.v1`. Export writes `walnut-shifts.json`. Import merges by id. The push subscription is stored separately and is not included in the export.

When you save a shift, Walnut stores the pre-learning factor mix for those hours (live weather if it has it, otherwise Open-Meteo’s archive). Your outcome is your 0–100 if you gave one, blended with earnings per hour if you entered both. Earnings alone use a prior map centered on logged dashes around here ($22/hr ≈ 34, $33/hr ≈ 52, $45/hr ≈ 82). A normal hour is not treated as on fire. Order count alone is a weaker signal on the same idea (about 3.3 deliveries an hour ≈ 52). Saved shifts keep their earnings, hours, and rating. The fit reads those again, so an older saved score from the previous map does not stay stuck.

The fit is recomputed from the whole log every time. Quick ratings on Now are stored with the shifts, on the phone, and the latest one for a day and slot is the one that counts.

- Each factor’s weight is a through-origin regression of your rating residual on that factor, shrunk hard toward the default (prior strength 12) and clamped to 0.65–1.35. Hours where that factor was zero do not count as evidence. Earnings alone do not move factor weights. One odd rating barely moves them.
- Each weekday daypart (Thursday lunch, Thursday dinner, and so on) gets an additive bias. One rating moves that slot: prior strength 0.5, clamped to ±36. A second and third rating pull it the rest of the way. It does not wait for eight shifts. Earnings and order counts use a separate prior of 16, and a pay correction smaller than 6 points is dropped, so one paid shift does not move the slot or clear the “no live read” pull. A rating still does.
- The same rating also pulls the next few hours of that same stretch toward the number you just gave, so the live score moves while you are still out.
- A global offset catches a consistent high or low in your ratings, shrunk with prior strength 18 and clamped to ±8, so one lunch cannot drag every hour. Pay does not move that offset.

A built-in note is included until you log that slot yourself: Thursday Dec 10, 2026, about 11:20 AM ET, rated about 30, while the old model said 66. It is labeled in the log. It is not written into your saved shifts, and a shift or a quick rating for that Thursday lunch replaces it.

The Log tab says this in plain language.

## Scooter extras

- **Feels-like while riding** uses the NWS wind-chill formula with airflow at least 12 mph, because you are moving.
- **Range** scales a mild-day pack you can edit (default 18 miles). The curve is about 100% at 70°F, about 80% at freezing, about 65% at 15°F, with a further cut for wind. That is published lithium-ion behavior, not a measurement of your scooter. Expected deliveries per dash hour follow the Oct 12–Dec 6 log: about 2.5 around a score of 40, about 3.5 around 55, about 4.5 once the score is hot. A busy hour is counted as roughly 1.7 miles ridden per order, which is the 0.6–1.3 mile customer leg plus the ride to the next pickup.
- **Sunset** is computed on the phone (checked against Open-Meteo for Dec 10, 2026, about 4:35 PM).
- **Closures** inside 2 miles come from Philadelphia’s lane-closure layer. They affect the scooter note, not demand.

## Data sources

Verified from this environment on Dec 10, 2026. The hourly snapshot in `data/snapshot.json` was built with zero source errors: 77 campus events, 155 pro games, 22 holidays, 36 headlines, 30 nearby closures, and 168 weather hours. At about 10:45 AM that Thursday the live blend was 46°F and mostly sunny, air quality 120, Penn and Drexel both in fall exams.

| Source | Used for | From the phone? |
|---|---|---|
| [NWS hourly](https://api.weather.gov/gridpoints/PHI/48,79/forecast/hourly), grid, and alerts for 39.954, -75.2036 (grid PHI/48,79) | Temperature, forecast wording, precip chance, ice, snow, gusts, warnings | Yes. CORS `*`. |
| [Open-Meteo forecast](https://api.open-meteo.com/v1/forecast) | Backup weather, precip and snow amounts, gusts. Attribution: Open-Meteo. | Yes. CORS `*`. |
| [Open-Meteo air quality](https://air-quality-api.open-meteo.com/) | US AQI | Yes. |
| [Open-Meteo archive](https://archive-api.open-meteo.com/v1/archive) | Weather for a shift you log after the fact | Yes. |
| Penn and Drexel athletics ICS | Home events at on-campus venues | No CORS on Penn. Both are pulled in the hourly job. |
| [ESPN](https://site.api.espn.com/) Eagles, Sixers, Flyers, Phillies | Schedules in the snapshot. Today’s scoreboard only while a game is on, so the phone does not download the full league file every minute. | Yes, but the full schedule is too big to poll. |
| [Nager.Date](https://date.nager.at/) US holidays for 2026 and 2027 | Holiday rules. Pennsylvania-only and national dates are kept. | Yes, and also stored in the snapshot. |
| Penn Almanac and Drexel provost calendars | Term dates in `js/academic.js`, transcribed Dec 10, 2026. Drexel’s page writes winter break ending “January 3, 2026”; that is stored as January 3, 2027, the Sunday before winter classes start on January 4. | Bundled. |
| Philadelphia [LaneClosure_Master](https://services.arcgis.com/fLeGjb7u4uXqeF9q/arcgis/rest/services/LaneClosure_Master/FeatureServer/0) | Closures inside 2 miles | No. Filtered in the hourly job. |
| Billy Penn, The Triangle, WHYY, 6abc, The Inquirer RSS | “Around town,” and a small disruption bump | No. |

Not used, after checking:

- **Reddit.** Public RSS and logged-out JSON were blocked in the feasibility pass. Not wired up.
- **Daily Pennsylvanian.** `/rss` and `/feed` returned 404.
- **SEPTA alerts.** The public JSON is mostly years old, so it is not a live signal.
- **511PA and Ticketmaster.** Both need an application or a key.
- **Philadelphia Union.** The ESPN MLS schedule call returned no events.
- **DoorDash.** There is no public live demand or pay feed. The in-app map is not scraped.

## How updates work

The page recomputes the score every 60 seconds from the clock plus the latest weather. Weather, alerts, and air quality are fetched about every 2 minutes. NWS’s own cache header is about an hour, so polling faster would not make the forecast newer. A Philly pro game that is about to start, underway, or just finished triggers one scoreboard fetch. The refresh button next to the Live pill fetches weather and the snapshot again, recomputes the score, and checks for a new version of the app. It says “Updated” plus the time. A Home Screen app has no browser reload, so that button is the reload.

Campus calendars, pro schedules, holidays, headlines, closures, and a weather backup live in `data/snapshot.json`. Browsers cannot read the ICS, RSS, and ArcGIS feeds directly. [`.github/workflows/refresh.yml`](.github/workflows/refresh.yml) rebuilds that file every hour (about minute 17) with `node scripts/refresh-snapshot.mjs` and commits it. GitHub’s scheduler can lag. Run the script locally anytime.

If the phone is offline, the service worker serves the last cached page and the app shows the last score saved on the device. JavaScript, CSS, and the snapshot are loaded from the network when the phone is online, and the cache is only the offline copy. On launch, and whenever the app becomes visible, Walnut asks the browser for a new service worker. When that new version takes over an app that was already running, the page reloads once. The shift log and quick ratings stay in `localStorage`. Fonts and icons stay cached.

## Home Screen, badge, and push

The app is an installable PWA: `manifest.webmanifest`, 192 and 512 icons, a maskable icon, `apple-touch-icon`, `display: standalone`, and a service worker.

- The Home Screen name is **Walnut** in the manifest `name` and `short_name`, the document title, `apple-mobile-web-app-title`, and `application-name`. The page does not rewrite the document title. iOS snapshots the name when the icon is added, and a rewritten title is what the Add sheet falls back to if the manifest is slow. Nothing in this project is named Walnut-Optimizer.
- While Walnut is open, it draws a small favicon with the number and calls `navigator.setAppBadge(score)`. **Show the score on the icon** asks for notification permission, which is what iOS requires before a badge can appear. Push keys are not required for that.
- **iOS will not change the Home Screen icon image.** The badge is a number on that icon, and only after notification permission, on an installed web app.
- The badge updates while the app is open, and when a push arrives. It does **not** tick every minute in the background. iOS does not deliver silent web pushes reliably, so a background update only happens when an alert is actually sent.

Push is optional and costs nothing if you use the GitHub Action as the sender. It is off until you add keys. There is no tutorial in the app. The Alerts section has the permission button iOS requires, the toggles, and quiet hours.

To turn it on:

1. `npm install`
2. `node scripts/generate-vapid.mjs`
3. Put the public key in `data/push-public.json` and commit that file. Put the private key only in the GitHub secret `VAPID_PRIVATE_KEY`. Also set `VAPID_PUBLIC_KEY` and `VAPID_SUBJECT` (`mailto:you@example.com`).
4. Open the site on the iPhone, allow alerts, tap **Copy subscription**, and save that JSON as the secret `PUSH_SUBSCRIPTIONS` (an array). Copy again after you change alert toggles or quiet hours, because the sender reads those settings from the secret. The phone also filters in the service worker.
5. The same hourly workflow runs `scripts/send-push.mjs`. It sends only when the score crosses your high threshold, a real ramp is coming, a strong block is about to start, or riding just became unsafe. Safety alerts ignore quiet hours. Other alerts do not. State for “already sent” is `data/push-state.json` and contains no subscription.

Do not commit the private key or the subscription. The subscription endpoint is a credential.

## Deploy for free

Nothing in this repo has been deployed.

GitHub Pages on a `github.io` host avoids duckdns, which is sometimes blocked. A public repo is the better fit: the snapshot is public data, the shift log never leaves the phone, and Actions minutes on a public repo are free. A private repo’s free minutes can get tight if the job runs every hour.

Paths are relative, so a project site works at `https://<user>.github.io/<repo>/` (for example `/walnut/`). Open that directory URL with the trailing slash. GitHub Pages redirects `/walnut` to `/walnut/`.

1. Create a public GitHub repository and push this project to `main`.
2. Settings → Pages → deploy from branch `main`, folder `/` (root).
3. Allow the Action to write and push. The workflow commits `data/snapshot.json` each hour.
4. Open `https://<user>.github.io/<repo>/` on the iPhone.

You can also drop the folder on any static host. The score still updates from the browser weather feeds. Campus events, closures, and news stay as fresh as the last snapshot you generated with `npm run refresh`.

## Tests

```bash
npm test
```

`node --test` covers the score (including rain, ice, finals, break, Palestra letting-out, Eagles, payday, and chips that sum to the number), the shrunk learning fit, forecast confidence, and which push alerts fire.

## Screenshots

iPhone-width captures (390×844 CSS pixels):

- `docs/screenshots/iphone-high-score.png` — preview of a rainy finals Friday at 7 PM with the Palestra letting out
- `docs/screenshots/iphone-low-score.png` — preview of a winter-break Tuesday at 3 PM
- `docs/screenshots/iphone-live.png` — the real Thursday, Dec 10, 2026 late morning, with live weather

The two previews run the same scoring code with fixed conditions so both moods can be seen. The status chip says Preview. The live capture is the normal page.
