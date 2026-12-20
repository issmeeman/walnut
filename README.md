# Walnut

A phone-first score for whether DoorDashing around **40th & Walnut, University City** looks lucrative right now. It is for a courier on an electric scooter. Open it on an iPhone, add it to the Home Screen, and the big number is the answer.

The score is an **estimate from public proxies**. DoorDash does not publish live demand, busyness, or pay for this area. If a source fails, that row says unavailable. Nothing here is invented to fill a gap.

## What you see

- **Now.** A dusk-to-dawn sky behind a large score, then a bird’s-eye of University City. The per-hour estimate sits beside the daylight arc, on the first screen. Below that: campus, the next event or pro game, what the next two hours add up to, and an estimate of other scooters. The Dash Recommender plans active hours before 11:59 PM. A long ask can split into two legs around a home turnaround: swap to a charged scooter, or recharge the same pack, plus a 45-minute iPhone charge and about 10 minutes for the stairs at 312 N 40th St and the ride to 40th & Walnut. Next hours are a curve with a score on every bar. Tap an hour for that window’s score and pay estimate. Tap the per-hour tile for the following hours. Longer notes open with a tap.
- **Hours.** The next 48 hours, each bar labeled with its score, the best blocks, coming days, and a window lookup (a date and a start and end, or tap an hour). The lookup includes the dash-time pay estimate. Calendar, headlines, and lighter-competition notes open with a tap.
- **Scooter.** Ride call from weather, wind, temperature, and daylight. Temperature, feels-like, wind, air quality, sunset and sunrise, and range. Demand stays on Now.
- **Log.** Start, end, optional earnings, optional order count, and your own 0–100. Edit, delete, export, and import. The log stays on the phone.

Checked about every minute. Weather is polled about every two minutes.

## Score

Bands: **0–29 Slow, 30–49 Okay, 50–67 Good, 68–87 Hot, 88–100 On fire.** An 80 is a real shift. On fire is stacked conditions, not a normal clear evening.

The number is the usual shape for this weekday and hour, plus adjustments:

| Piece | What it does |
|---|---|
| Weekday and hour | Lunch and dinner are the base. Friday and Saturday evenings run hotter. Mid-afternoon and deep night run cold. University City Saturdays get a late bump. Mon–Wed daytime is lighter than Thu–Fri (Friday daytime gets a little extra), and weekend mornings run a bit hotter than weekday mornings, from dashes logged Oct 12–Dec 13, 2026. |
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

The Now screen does not show a confidence percentage. That number used to start near 12% and only rose when a rating was saved on the phone, which read as “this score is probably wrong.” If you have not rated this weekday and hour on this phone, the screen says so, and it still tells you the score is the usual pattern for that time, today’s weather, and the calendar, so it is worth using as a guide. DoorDash does not share live orders, and the screen says that too. On 100 dashes around 40th & Walnut from October 12 to December 13, 2026, higher scores tended to pay better per hour. One hour can still miss. A lookup further out says when the weather forecast is thinning, and past the hourly forecast it says the score is calendar-only.

A bare weekday curve is held a little toward the middle until something else is in the score: bad weather, a game, a holiday, a campus shutdown, or a rating for that time. Dinner keeps more of its usual shape.

## Pay estimate

The per-hour tile is worked out from the 0–100 score, so the two never disagree. It is an estimate of dollars per hour of dash time (pay ÷ minutes on the dash) if you started a dash this hour. The line is $11.50 plus $0.42 for each score point, fit on the 100 dashes below (r 0.50, a typical miss of about $6). “Usually” is that figure plus or minus $7, which held 65% of those dashes. A single hour can still land outside it, and the tile no longer shows the lowest nearby dash. Scores are clamped to 34–90, the range of the dashes the line was fit on.

The dashes also decide which hours have enough history to show a number. There are 100 from October 12 through December 13, 2026, including the five added Dec 7, 8, 9, 12 and 13. The two from Thursday Dec 10 together paid about $17.65 per hour of dash time. In that lookup a dash counts more when it started near this time of day. The same weekday counts more than another weekday, and a weekend day counts more than a weekday when today is a weekend. A longer dash counts a bit more, because a 20-minute rate is noisier than a two-hour rate. When the pool is thin, the tile says so. Hours with no dashes near them show a dash instead of a number.

Weeks are weighted the same. Pay was lower after about November 9. That was Matthew’s pace, not a change in the market, so those weeks stay in the pool at full strength.

Individual offers in the transcribed offer list have no clock time, and the dash total already includes them, so they are not a second estimate.

A shift logged on the phone, with earnings and a start and end, joins the pool. If it matches a built-in dash (same date, start within 25 minutes), it replaces that dash. The built-in history is the baseline when the log is empty. The keys `walnut.v1`, `walnut.last`, and `walnut.push` are unchanged.

Next 2 hr, below that pair, adds this hour’s estimate to the next hour’s and spells out both pieces, such as “$36 this hour + $40 at 6p.” Tap the per-hour tile for the following hours. Tap a bar on Next hours and the Hours lookup repeats the estimate for that window.

CVS photo tasks stay in the score from 9:00–9:50 AM: $10.80 a task, up to 3 stores. The screens do not post a reminder of that window. From 9:51 to 10:59 AM, on any day, the tile’s second line says the window is over and that the rest of a morning dash has run about $20 an hour on weekdays or $28 on Saturday and Sunday (“CVS window’s over — about $20/hr from here”) (a rough figure from 51 morning dashes, with about 11 minutes taken out of each for its CVS orders). It is a hint, not a rule. Opening “What went into” this score still lists the CVS points when they are in the number.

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
- **Range** scales a mild-day pack you can edit (default 18 miles). The curve is about 100% at 70°F, about 80% at freezing, about 65% at 15°F, with a further cut for wind. That is published lithium-ion behavior, not a measurement of your scooter. The Scooter tab also names the pack in use: EOEOTWO GT06 23Ah, NAVEE GT3 Max, or 5th Wheel V40 Pro. Full-charge hours are the manufacturers’ published times (about 6.5, 10, and 5.5). Expected deliveries per dash hour follow the Oct 12–Dec 6 log: about 2.5 around a score of 40, about 3.5 around 55, about 4.5 once the score is hot. A busy hour is counted as roughly 1.7 miles ridden per order, which is the 0.6–1.3 mile customer leg plus the ride to the next pickup. Each dash leg also spends about 1.0 mile on the round trip between home and 40th & Walnut.
- **Sunset** is computed on the phone (checked against Open-Meteo for Dec 10, 2026, about 4:35 PM).
- **Ride call** uses the forecast, wind, temperature, and daylight. After sunset it says to use a light. Darkness alone does not park the scooter, because dinner dashes are after dark all winter. Lane closures are not part of the call.

## Data sources

Verified from this environment on Dec 10, 2026. The hourly snapshot in `data/snapshot.json` was built with zero source errors: 77 campus events, 155 pro games, 22 holidays, 36 headlines, and 168 weather hours. At about 10:45 AM that Thursday the live blend was 46°F and mostly sunny, air quality 120, Penn and Drexel both in fall exams. Lane closures are no longer fetched.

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
| Billy Penn, The Triangle, WHYY, 6abc, The Inquirer RSS | “Around town,” and a small disruption bump | No. |
| Your dashes, Oct 12–Dec 13, 2026 | Which hours have a per-hour number, and the score-to-dollars line, in `js/earn.js`. Logged shifts on the phone feed the score. | On the phone. |

Not used, after checking:

- **Reddit.** Public RSS and logged-out JSON were blocked in the feasibility pass. Not wired up.
- **Daily Pennsylvanian.** `/rss` and `/feed` returned 404.
- **SEPTA alerts.** The public JSON is mostly years old, so it is not a live signal.
- **511PA and Ticketmaster.** Both need an application or a key.
- **Philadelphia Union.** The ESPN MLS schedule call returned no events.
- **DoorDash.** There is no public live demand or pay feed. The in-app map is not scraped.

## How updates work

The page recomputes the score every 60 seconds from the clock plus the latest weather. Weather, alerts, and air quality are fetched about every 2 minutes. NWS’s own cache header is about an hour, so polling faster would not make the forecast newer. A Philly pro game that is about to start, underway, or just finished triggers one scoreboard fetch. The refresh button next to the Live pill fetches weather and the snapshot again, recomputes the score, and checks for a new version of the app. It says “Updated” plus the time. A Home Screen app has no browser reload, so that button is the reload.

Campus calendars, pro schedules, holidays, headlines, and a weather backup live in `data/snapshot.json`. Browsers cannot read the ICS and RSS feeds directly. [`.github/workflows/refresh.yml`](.github/workflows/refresh.yml) rebuilds that file every hour (about minute 17) with `node scripts/refresh-snapshot.mjs` and commits it. GitHub’s scheduler can lag. Run the script locally anytime.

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

You can also drop the folder on any static host. The score still updates from the browser weather feeds. Campus events and news stay as fresh as the last snapshot you generated with `npm run refresh`.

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
