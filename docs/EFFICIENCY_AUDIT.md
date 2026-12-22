# Efficiency audit

What to change to make FrankensteinCentral smaller and faster, file by file. Written against version 2.8.1 (commit `0a615a8`). The audit itself changed no application code. The five bugs it found are fixed in 2.8.2, and line numbers refer to 2.8.1. [Suggested pull requests](#suggested-pull-requests) says which groups are done.

## The short answer

1. **Do not rewrite anything in another language.** The backend spends its time waiting on other services, and its slowest calculations take a few milliseconds. The one good candidate, the subway feed decoder, gets 5 times faster with a small change in plain Python. See [Programming language](#programming-language).
2. **The biggest speed win is what gets sent to the browser.** The server sends everything uncompressed and in one bundle. The kiosk's first load can drop from about 960 kB to about 120 kB.
3. **The biggest stall risk is calendar parsing.** It runs on the same thread that answers every request, and takes about 0.6 s for a 2,000 event calendar, every 5 minutes.
4. **The biggest code reduction is duplication**, mainly the Oura and Withings sign-in code, the mutation hooks, and display options nobody uses. About 1,100 lines of application code can go (estimate).
5. **The test suites can run 4 to 5 times faster** with about ten lines of setup.

The audit also found [five bugs](#bugs-found-on-the-way), now fixed.

### Start here

| Order | Change | Result | Effort |
|---|---|---|---|
| 1 | [BUG-1](#bugs-found-on-the-way): daily loops across daylight saving | Bank import and brief stop running twice in November | Small |
| 2 | [BUG-2](#bugs-found-on-the-way): `Modal` steals focus | Typing in a dialog is no longer interrupted | Small |
| 3 | [S-1](#1-speed-what-the-browser-downloads): compress responses | First load 960 kB to 265 kB | Small |
| 4 | [S-2](#1-speed-what-the-browser-downloads), [S-3](#1-speed-what-the-browser-downloads): split pages, no Recharts on the kiosk | Kiosk script 257 kB to 111 kB compressed | Small |
| 5 | [B-1](#3-speed-the-backend): calendar parsing off the main thread | Removes stalls of up to about 0.6 s | Small |
| 6 | [T-1](#7-tests-ci-image-and-scripts), [T-2](#7-tests-ci-image-and-scripts): test setup | Backend 50 s to 9 s, frontend 19 s to 6 s | Small |
| 7 | [B-2](#3-speed-the-backend): subway decoder filter | 32 ms to 6 ms every minute | Small |
| 8 | [R-1](#4-less-code-the-backend), [R-2](#4-less-code-the-backend): one OAuth module | About 220 fewer lines | Medium |
| 9 | [F-1](#5-less-code-the-frontend), [F-2](#5-less-code-the-frontend): unused options, hook factory | About 160 fewer lines | Small |

### How to read the tables

* **Measured** means it was run during this audit. **Estimate** means it comes from reading the code. Line savings are always estimates.
* Risk is the chance of breaking something visible: low, medium, or high.
* Backend paths are relative to `backend/app/` and frontend paths to `frontend/src/`, unless they start with another folder. A bare file name after a full path is in the same folder. `oauth.py`, `stats.py`, `jobs.py` and `helpers.tsx` are proposed new files.

## Measurements

Taken on a 4 core Linux container with mock data, Python 3.13 (production uses 3.12). The home server will differ, but the ratios should hold.

**Page weight.** "Compressed" is gzip level 5. The server currently sends the raw size.

| Item | Raw | Compressed |
|---|---|---|
| Main script, loaded by every page including login and the kiosk | 925 kB | 257 kB |
| Main script plus vendor chunks for the kiosk, with pages split and Recharts removed from it (prototype build) | 347 kB | 111 kB |
| Globe script, loaded on the dashboard | 2,152 kB | 613 kB |
| Globe images (`earth-blue-marble.jpg`, `earth-topology.png`) | 1,840 kB | does not compress |
| The same images as WebP, same dimensions, quality 80 | 538 kB | does not compress |
| 25 API responses, one of each | 223 kB | 35 kB |
| `/api/benefits` alone | 82 to 90 kB | 6.5 kB |
| `/api/benefits` without `history` and `evidence` | 14 kB | 2.2 kB |

**Backend work that blocks the event loop.**

| Work | How often | Time |
|---|---|---|
| Parse a synthetic calendar of 2,000 events (381 KB) | 5 min | 482 ms |
| Expand its repeating events over 30 days | 5 min | 160 ms |
| Decode the two default subway feeds (live MTA data) | 60 s | 32 ms |
| The same feeds with the filter in B-2, identical arrivals | 60 s | 6.4 ms |
| The same feeds with Google's C based `protobuf` | 60 s | 4.9 ms |
| Create an HTTP client (`make_client`) | about 600 per hour | 13.4 ms |
| Create one that shares a TLS context | same | 0.8 ms |
| Recompute benefits | 10 min | 9 ms |
| Recompute fitness | 5 min | 4.4 ms |
| Store the Firefly payload in the cache | 10 min | 4.3 ms |
| Recompute recurring charges | 10 min | 2.8 ms |
| Finance summary | 1 min | 0.6 ms |
| Build the attention list, or the whole brief | each request | 0.4 ms, 0.8 ms |

**Other.** The kiosk page uses 15.5 ms of browser main thread per second, and 3.6 ms with the clock slowed to a 30 s tick (average of two 25 s runs each). Importing the backend takes 0.7 s with everything compiled.

## Programming language

| Part | Verdict | Why |
|---|---|---|
| Backend as a whole (Go, Rust, Node) | **Keep Python** | About 12,000 lines whose work is mostly waiting on Firefly, Plex, Oura and others. Cached views build in under 10 ms. A rewrite would cost weeks, lose the tested money rules, and save time nobody would notice. |
| Subway decoder, `integrations/mta.py:91-177` | **Keep Python, add the filter in B-2** | Plain Python reaches 6.4 ms. Google's `protobuf` package, which has a C core, reaches 4.9 ms. The extra 1.5 ms per minute does not justify a dependency. It would remove about 85 lines of hand written decoding, so choose it if less code matters more to you than one more package. |
| JSON (`orjson`, written in Rust) | **Not worth it** | On the Firefly fixture, writing went from 2.7 to 0.4 ms and reading from 3.2 to 1.9 ms, but that happens every 10 minutes. It would also need the `Decimal` handling redone. |
| Calendar parsing (`icalendar`) | **Move it off the main thread** | It is the slowest calculation, but a compiled replacement would have to reproduce time zones, exceptions, and repeat rules. B-1 fixes the symptom. |
| Benefits, fitness, finance math | **Keep Python** | 0.6 to 9 ms, already remembered between requests. |
| Frontend | **Keep TypeScript** | The cost is download size and extra redraws, not computation. |
| Kiosk clock, sparklines | **Native SVG instead of a chart library** | See S-3. |

## 1. Speed: what the browser downloads

| ID | File | Change | What gets better | Effort, risk |
|---|---|---|---|---|
| S-1 | `main.py:128` | Compress responses. Simplest: Starlette's `GZipMiddleware(minimum_size=1000, compresslevel=5)`. Best: write `.gz` or `.br` files during the Vite build and serve those. **Leave `/api/llm/chat` uncompressed**, because it streams and compression can hold words back. | Measured: 960 kB to 265 kB on first load, 223 kB to 35 kB for the API responses. Costs about 1 ms per 75 KB. Matters most over Tailscale from a phone. | Small, low |
| S-2 | `App.tsx:14-22` | Load `Benefits`, `Chat`, `Dashboard`, `Fitness`, `Glance`, `Modes` and `Settings` with `React.lazy` and one `Suspense`. Adds about 8 lines. | Prototype measured: the entry script is 236 kB instead of 925 kB, and each page adds only what it needs. Login and the kiosk stop downloading the chat, settings, and fitness code. | Small, low: tests that render `App` must wait for the page |
| S-3 | `pages/Glance.tsx:60`, `168-182`, `517-523` | The kiosk uses Recharts for two tiny charts with no axes or tooltips. Draw them with a 20 line SVG `Sparkline` and `MiniBars`. | With S-2, removes a further 374 kB raw (100 kB compressed) from the kiosk, and the charts stop recalculating. | Small, low |
| S-4 | `main.py:169` | Serve `/assets` with `Cache-Control: public, max-age=31536000, immutable`. The comment at line 190 says these files "cache freely", but no header is set. | Repeat visits stop asking the server about files that can never change. | Small, low |
| S-5 | `main.py:171-191` | Mount `/globe` as static files with a one week cache. Today those images go through the catch-all route, which resolves paths on every request. Compute `static_dir.resolve()` once. | Faster globe on repeat visits, less file system work. | Small, low |
| S-6 | `frontend/public/globe/*` | Convert both images to WebP and update `widgets/GlobeScene.tsx:156-157`. | Measured: 1,840 kB to 538 kB. At 2048 x 1024 the color image alone drops to 160 kB. | Small, low: compare the globe by eye |
| S-7 | `widgets/Globe.tsx:342` | Load the globe only when it is about to scroll into view (`IntersectionObserver`). It is in the fourth section, but downloads as soon as the dashboard opens. | Up to 4 MB not downloaded on visits that never reach the globe. The largest dashboard saving. | Small, low |
| S-8 | `routes/benefits.py`, `api/hooks.ts:98` | Add `?compact=1` that leaves out `history` and `evidence`, and use it for the dashboard and kiosk. Neither reads those fields. The Benefits page keeps the full response. | Measured: 90 kB to 14 kB per request, every 5 minutes per screen. Mostly helps parsing once S-1 is in. | Small, low: needs its own query key |
| S-9 | `services/attention.py:46`, `services/brief`, `api/hooks.ts:89-90`, `129` | Let the backend use the saved `weather_location` when none is passed, as `routes/modules.py:24` already does. Then drop the `location` parameter from the frontend. | Weather, attention and brief are each requested twice on first load, once before the settings arrive. Saves 3 requests and about 15 lines. | Medium, medium |
| S-10 | `routes/modules.py:46-61` | Keep recent Plex posters in a small in-memory cache, and reuse one HTTP client instead of creating one per poster. | A poster row loads faster, with less CPU on the server and on Plex. | Small, low |

## 2. Speed: the browser at work

| ID | File | Change | What gets better | Effort, risk |
|---|---|---|---|---|
| P-1 | `pages/Glance.tsx:291` | The whole kiosk page redraws every second, although the clock shows only minutes. Move time, day and greeting to a small `GlanceClock`, and give the page a 30 s tick. Wrap `moneyGlance` in `useMemo` and move `domain={[40, 100]}` (line 170) to a constant. | Measured: browser work falls 77 percent, all day, on the always-on screen. Already small in absolute terms (1.5 percent of one core here), larger on a weak kiosk PC. | Small, low |
| P-2 | `components/Card.tsx:99` | Each card runs its own 30 s timer and redraws all its content to update the "updated 2 min ago" text. Move that timer into small `CardFooter` and stale badge components. Compute `footerText` once (line 156 calls it twice). | About 18 timers and full redraws become 18 lines of text. Charts in `Training.tsx:140` and `Weather.tsx:101` stop recalculating. | Small, medium: the tick also restarts a crashed card today, so pass `retryMs={30_000}` to `ErrorBoundary` |
| P-3 | `pages/Chat.tsx:57`, `19` | Save the chat when a reply finishes and on `pagehide`, not on every streamed piece. Wrap `Bubble` in `memo`. | Long chats stay smooth. Today every word rewrites the whole history to storage and redraws every message. | Small, low |
| P-4 | `api/hooks.ts:89-128` | Match polling to how often the backend refreshes: subway 30 to 60 s, trains 1 to 2 min, Lock-In, fitness, weather and calendar 2 to 5 min, finance views 5 to 10 min. | About half the requests from every open screen. New data can appear up to one interval later. | Small, low |
| P-5 | `api/hooks.ts:136-146` | `useSaveSettings` refetches all finance views for any setting. Do that only for `card_account:` keys, otherwise refresh attention and brief. | Changing the weather location stops reloading finance, cards, benefits and recurring charges. | Small, low |
| P-6 | `components/Clock.tsx:7` | Tick on the minute, not every second. | Small. Goes well with F-1. | Small, low |

## 3. Speed: the backend

| ID | File | Change | What gets better | Effort, risk |
|---|---|---|---|---|
| B-1 | `integrations/calendar_ics.py:198-232` | Run `parse_feed` with `asyncio.to_thread`. Then keep the parsed `Calendar` next to the ETag, so a "not modified" answer skips parsing. Download the feeds together with `asyncio.gather`. | Measured on a synthetic 2,000 event calendar: 640 ms per refresh during which no request is answered. That is longer than the 400 ms limit in the interaction rules. Your real calendar size decides how much this matters. | Small, low: a thread keeps requests moving but does not make parsing cheaper |
| B-2 | `integrations/mta.py:128-177` | Pass the watched stop ids to the decoder. Before decoding an entity, or one stop inside it, check whether the raw bytes contain any watched id (`any(s in entity for s in wanted)`) and skip it if not. | Measured on live feeds: 32 ms to 6.4 ms, with the same 57 arrivals. About 6 lines. | Small, low: add a test comparing both versions |
| B-3 | `integrations/base.py:78` | Create one TLS context at startup and pass it to every client (`verify=SHARED`). Better still, keep one client per integration open. | Measured: 13.4 ms to 0.8 ms per refresh, about 8 s of CPU per hour with everything configured. Open connections also skip the TLS handshake each time. | Small for the context, medium for long-lived clients |
| B-4 | `integrations/firefly.py:230-304` | Fetch summary, categories, merchants, budgets and bills together with `gather`. Fetch page 1 of transactions, then the rest together, at most 4 at a time. | A refresh takes roughly the time of its slowest call, not the sum. Shorter "sync now" waits. | Medium, low |
| B-5 | `integrations/firefly.py:246` | Refetch only the last 60 days every 10 minutes and merge by journal id. Do the full year once a night and after a sync. | Much less work for Firefly's database. | Medium, medium: old edits and deletions show up only after the nightly pass |
| B-6 | `integrations/oura.py:412-447`, `plex.py:287-314`, `weather.py:243`, `njtransit.py:225`, `lockin.py:165` | Same pattern: independent calls run one after another. Use `gather`. | Faster refreshes. Oura makes 11 calls in a row, and Plex counts libraries one at a time. | Small each, low: keep Oura at a few at a time to respect its rate limit |
| B-7 | `cache.py:97-114` | Compare the new JSON text with the previous text. If equal, update only the time and status. | Skips a full SQLite write for containers (every 15 s), Plex (30 s) and others when nothing changed. Mostly saves disk wear. | Small, low |
| B-8 | `cache.py:124-131` | On a failed refresh, update only `status` and `error`. Today the last good payload is serialized and written again. | Measured: 2.2 ms saved per failure for Firefly, and no needless 210 KB write while a service is down. | Small, low |
| B-9 | `main.py:152-161` | Replace `@app.middleware("http")` with a 12 line plain ASGI middleware. | Measured on a bare app: 234 to 20 microseconds per request. Tiny, but it also removes a wrapper around the chat stream. | Small, low |
| B-10 | `state.py:257-260` | `invalidate_benefits` clears every computed view after any setting, even the backdrop. Give fitness its own version number, and skip settings that affect no calculation (`routes/health.py:90`). | Avoids about 17 ms of recalculation after unrelated changes. | Small, low |
| B-11 | `services/modes/manager.py:56-180`, `services/modes/reactions.py` | Cache `load_settings` and `load_reactions` by their raw text with `lru_cache`. Delete old locations once a day, not on every evaluation. | `/api/mode` makes 9 SQLite calls today. Small gain, simpler code. | Small, low |
| B-12 | `db.py:135-150` | Keep settings in a dictionary that is updated on write. | Each read is 3 microseconds already, so this is only worth doing together with B-11. | Small, low |
| B-13 | `integrations/vaultwarden.py:66-100`, `probes.py` | Both check Vaultwarden's `/alive` every minute. Reuse one result, and ask for the version once an hour. | Fewer duplicate calls. | Small, low |
| B-14 | `logsetup.py:64-79` | The redaction filter is attached to both loggers and handlers, so it runs at least twice per line. Attach it to handlers only. | Half the regex work per log line. | Small, medium: this protects secrets, so extend the tests first |

These calculations repeat work, but they take under 10 ms and are remembered. Change them for clarity when you are in the file, not for speed:

| ID | File | Change |
|---|---|---|
| B-15 | `services/benefits/match.py:21-24`, `engine.py:197-203` | `attribute` gets every row on the card and filters it four times per benefit. Build `by_benefit` first, and pass each benefit only its own rows. |
| B-16 | `services/benefits/engine.py:29-43` | `period_result` filters all rows for each period. Group by `period_key` once. |
| B-17 | `services/fitness/build.py:95-112` | `weekly_sets` reads the whole training history 9 times. Fill all weeks in one pass. |
| B-18 | `services/fitness/build.py:127-149` | `e1rm_prs` is computed twice per exercise, and `best_reps_per_weight` reads every row for each exercise. Group rows by exercise once. |
| B-19 | `services/fitness/calc.py:234-248` | `rep_prs` compares each set with every earlier set. Compare only with sets that nothing has beaten. |
| B-20 | `services/finance.py:build_summary` | About six passes over the transactions, each parsing dates and amounts again. Parse once, then one pass. |
| B-21 | `services/scale.py:53` | The same ISO dates are parsed repeatedly. Parse once at the top. |

## 4. Less code: the backend

| ID | File | Change | Lines saved | Risk |
|---|---|---|---|---|
| R-1 | `integrations/oura.py:42-184`, `383-402`; `withings.py:73-205`, `399-420` | Move the shared sign-in code (`tokens`, `save_tokens`, `pending`, `begin`, `exchange`, `refresh`, retry once after rejection) to `integrations/oauth.py`. Each service keeps only its URLs, PKCE or signature step, and response shape. A fix to token handling then happens once. | 140 | Medium: run both token test files |
| R-2 | `routes/oura.py:20-113`, `routes/withings.py:21-96` | One `oauth_router(name, ...)` factory for status, connect, callback and disconnect. | 80 | Medium |
| R-3 | `state.py:482-502`, `main.py:85`, `db.py:38-44` | Delete `snapshot_benefits` and its table. It writes every benefit row after each Firefly refresh, and **nothing reads it**. Keep it only if you plan a history view. | 30 | Low: the old table can stay in existing databases |
| R-4 | `services/benefits/catalog.py:14-90` | `Benefit` copies 17 fields from `BenefitConfig` by hand. Put the compiled patterns on the Pydantic model. | 40 | Low |
| R-5 | `integrations/firefly.py:251-283`, `plex.py:292-317`, `lockin.py:166-175`, `weather.py`, `calendar_ics.py` | The same "try, on failure add a message to errors" block appears about 12 times. Add `attempt(label, coroutine, errors, default)` to `base.py`. Pairs with B-4 and B-6. | 40 | Low |
| R-6 | `routes/modules.py:124`, `bucket.py:19-29`, `trips.py:31`, `llm.py:62-72`, `modes.py:22-24`, `brief.py:21`, `fitness.py:26-37`, and `cache.py:166-176` at the top level | Build the standard envelope in one `ok_envelope(module, data)` function. | 30 | Low |
| R-7 | `services/trips.py:150-200` | Column names are listed in four places. Use one `COLUMNS` tuple and `RETURNING *`. | 30 | Low |
| R-8 | `state.py:97-103`, `209-214`, `433-439`; `oura.py:70`, `119`; `withings.py:89`, `136`; `modes/manager.py:85`; `services/bucket.py:70` | "Read a setting, parse JSON, return None if bad" is written nine times. Add `db.get_json(key)`. | 25 | Low |
| R-9 | `services/scale.py:17-46`, `services/fitness/calc.py:58`, `services/fitness/build.py:19`, `integrations/withings.py:212` | `_slope`, `_r` and the shared constants exist in 2 to 3 copies. Move them to `services/stats.py`. | 25 | Low |
| R-10 | `services/modes/manager.py:105`, `246-258`, `283-310` | One `Override.payload()`, and `dict(row)` in place of copying columns. | 25 | Low |
| R-11 | `state.py:124-138`, `466-480` | `sync_loop` and `brief_loop` are the same daily timer. Write `daily_at(clock, enabled, run)`. This also fixes BUG-1. | 15 | Low |
| R-12 | `state.py:392-428` | `attention` and `brief` repeat the same guarded lookups. Add `_safe(label, builder)`. | 15 | Low |
| R-13 | `integrations/interest.py:130-158` | A second copy of Firefly's `_get` and `_paged`. Share one `FireflyClient`. | 25 | Medium: this code writes transactions |
| R-14 | `main.py:129-143`, `routes/modules.py` | Include routers, and define the six one-line module routes, in a loop. | 25 | Low |
| R-15 | `services/modes/reactions.py:231-237` | Delete `WORKOUT_HINT_TEXT`. Nothing uses this copy. The live ones are in `services/brief/rules.py:307` and `lib/reactions.ts:25`. | 7 | Low |
| R-16 | `services/brief/world.py:82-92`, `423`; `integrations/withings.py:67` | Remove fields nothing reads: `temp_now`, `hi`, `lo`, `uv`, `tomorrow_date`, `MASS_KEYS`. | 10 | Low |
| R-17 | `services/brief/__init__.py:25`, `world.py:441` | Two versions of `day_part`. Keep one. | 8 | Low |
| R-18 | `services/finance.py:17`, `brief/world.py:44`, `integrations/firefly.py:26-40`, `util.py:63` | Four functions turn a value into `Decimal`. Keep `util.money`, plus one version that may return None. | 15 | Medium: money, so keep the exact handling of bad input |

`state.py` (551 lines) mixes schedules, cached views and settings. After R-3, R-8, R-11 and R-12, move the daily jobs to `jobs.py`. That saves nothing by itself, but makes the file easier to change.

## 5. Less code: the frontend

| ID | File | Change | Lines saved | Risk |
|---|---|---|---|---|
| F-1 | `widgets/Calendar.tsx`, `Plex.tsx`, `Weather.tsx`, `Training.tsx`, `Benefits.tsx`, `Containers.tsx`, `Attention.tsx`; `components/Card.tsx:90-156`, `Clock.tsx` | Remove the options `kiosk`, `large`, `onlyToday`, `onlyNowPlaying` and `summaryOnly`. They date from before the glance page, and `pages/Dashboard.tsx:98-121` passes none of them. | 60 | Low: keep `large` inside `Glance.tsx` and `dense` in `Bucket.tsx` |
| F-2 | `api/hooks.ts:136-377` | Most of the 25 mutations differ only in address, method, and which data to refresh. Use one `useSend(url, method, keys)`. | 100 | Low |
| F-3 | `pages/Settings.tsx:106-192`, `api/hooks.ts:313-335` | The Oura and Withings sections are the same markup with different words. Use one `ProviderSection` and `useDisconnect(provider)`. | 50 | Low |
| F-4 | `pages/Fitness.tsx:246`, `297`, `357`, `542`, `677`, `760` | The six charts repeat the same axis settings. Share `<DateAxis>`, `<ValueAxis>` and a `ChartBox` for the size wrapper. | 30 | Low |
| F-5 | `pages/Fitness.tsx:132-188` | The settings form lists each field three times (state, table, save). Build the state and the save from the table. | 20 | Low |
| F-6 | `pages/Glance.tsx`, `Fitness.tsx:96`, `widgets/Oura.tsx:30`, `Training.tsx:110-128`, `pages/Benefits.tsx:433-458` | The label, value, note block exists in about five forms. Share one `Stat`. Split `Glance.tsx` (776 lines) into one file per panel in the same pass. | 40 | Low: check spacing by eye |
| F-7 | About 15 widgets | Let `Card` take `query={q}` in place of `envelope`, `error` and `onRetry`. | 20 | Low |
| F-8 | `pages/Modes.tsx:20-32`, `158-275`, `365-396` | Replace `nowLocal` with `formatInTimeZone`, and share a `patchAt` helper and the weekday and time field. | 40 | Low: tests may look up labels |
| F-9 | `components/Sidebar.tsx:92-121` | `SectionRail` and `SectionList` become one `SectionNav`. | 13 | Low |
| F-10 | `components/Header.tsx:95`, `107`; `Glance.tsx:356`; `Globe.tsx:130`, `256` | Share an `IconButton` that is always 40 by 40 px. It then enforces that interaction rule by itself. | 20 | Low |
| F-11 | `widgets/Oura.tsx:12-14` and `Glance.tsx:109`; `Withings.tsx:27` and `Fitness.tsx:54`; `ModeBadge.tsx:11` and `Bars.tsx:47`; `Plex.tsx:99`, `Training.tsx:157`, `Vault.tsx:36` | Identical color maps, date helpers and "Open" links. Keep one of each. | 40 | Low |
| F-12 | `lib/glance.ts:79`; `lib/withings.ts:7`, `132` | Delete `isTodayEvent`, `weeklyChangeLabel` and `severityTone`. Only tests use the last two. | 15 | Low |
| F-13 | `lib/withings.ts:86-113`, `155-166` | Replace the `switch` blocks with lookup tables, as `lib/fitness.ts` does. | 20 | Low |
| F-14 | `api/types.ts` (1,131 lines) | Generate it from Pydantic response models. Larger job, since routes return plain dictionaries today. Until then, about 60 lines describe fields the UI never reads, for example `metabolic_age`, `exit_code` and `per_account`. | 60 now, about 1,000 later | Medium |
| F-15 | `package.json` | Recharts 2 is deprecated. Move to version 3, after F-4 so there are fewer places to change. | 0 | Medium |

## 6. Less code: data and documents

| ID | File | Change | What gets better |
|---|---|---|---|
| D-1 | `fixtures/firefly/firefly.json`, `withings/measures.json`, `lockin/export.json` | Have the generators write one record per line. These three files hold 38,199 of the repository's lines. | Smaller searches and diffs, about 260 KB less in the image. Loading is no faster. One large diff, once. |
| D-2 | `fixtures/generate_*.py` | Share `write_fixture()`, and import the anchor date from the integration. It is written in both places today. | About 15 lines, and mock data cannot drift from its anchor. |
| D-3 | `SPEC.md` 5.1, 5.2, 10.2 | Replace copied settings and compose files with links to `.env.example`, `config/` and `docker-compose.yml`. The copy lacks 37 of 69 variables. | About 170 lines, and the "source of truth" is true again. |
| D-4 | `README.md:31`, `182`, `204` | Remove the test counts (it says 83 and 9; actual is 346 and 120), correct the health check port at line 182 from 8080 to 8088, and add the two missing generators. | Setup instructions that work. |

## 7. Tests, CI, image and scripts

| ID | File | Change | What gets better | Risk |
|---|---|---|---|---|
| T-1 | `backend/tests/conftest.py` | Add an automatic fixture that replaces the retry pause in `integrations/base.py`. Tests really wait through it today. | Measured: 50.4 s to 9.2 s, all 346 pass. | Low |
| T-2 | `frontend/vite.config.ts:14` | Add `pool: "vmThreads"` to `test`. | Measured with coverage, as CI runs it: 18.9 s to 6.2 s, all 120 pass. Without coverage: 16.8 s to 4.2 s. Coverage figures move by up to 0.12 points. | Low |
| T-3 | `.github/workflows/ci.yml:6-10` | Run on pushes to `main` only, plus pull requests. Every pull request commit runs everything twice today. | Half the CI minutes on pull requests. | Low: branches without a pull request are not checked |
| T-4 | `ci.yml:29-53`, `65-87` | Merge format, lint and types into one job per side. Four jobs each install everything today. | 4 fewer installs per run. | Low: required check names change |
| T-5 | `Dockerfile:14-21` | Copy `pyproject.toml` and `uv.lock` first, run `uv sync --frozen --no-dev --no-install-project`, then copy the code with `--chown`. | A code change no longer reinstalls every package, and the image gets **the exact versions CI tested**. Today the lock file is ignored. | Medium |
| T-6 | `Dockerfile:11` | Compile the application code during the build (`python -m compileall app`). Installed packages are already compiled, but `PYTHONDONTWRITEBYTECODE=1` means the app's own files are compiled again at every start. | A slightly faster start. An earlier version of this audit quoted 2.3 s to 0.7 s, but that test left the packages uncompiled too, which the image does not. | Low |
| T-7 | `Dockerfile:25-26` | The health check starts Python every 30 s. Use a longer interval, or a small shell check. | Less background CPU. | Low |
| T-8 | `.dockerignore` | Add `frontend/src/__tests__/`, `frontend/e2e/`, `frontend/coverage/` and the fixture generators. | Test edits stop rebuilding the frontend image layer. | Low |
| T-9 | `docker-compose.yml:25` | Pin `docker-socket-proxy` to a version. | Repeatable deploys for the container that can reach Docker. | Low |
| T-10 | `backend/pyproject.toml:24-32` | Development packages are listed twice, and one list lacks `pytest-cov`. Keep `[dependency-groups]`, and update `CLAUDE.md`. | 9 lines, and one setup that works. | Low |
| T-11 | 10 backend test files with a `client` fixture, 9 with `settings()` | Move both to `conftest.py`. | About 130 lines. | Low |
| T-12 | `frontend/src/__tests__` | Add `helpers.tsx` with `renderWithProviders` and `envelope`, and a setup file for the `ResizeObserver` stub. | About 130 lines. | Low |
| T-13 | `deploy/kiosk/frankenstein-kiosk-cage.service`, `install.sh` | Remove the "cage" option if you do not use it. Its screen on and off control relies on `xset`, which needs X11. | About 50 lines. | Confirm first |

## Bugs found on the way

These came up while reading. All five are fixed in version 2.8.2, along with T-5 and most of R-11. The descriptions below are how 2.8.1 behaved.

| ID | File | Problem | Fix |
|---|---|---|---|
| BUG-1 | `state.py:134-137`, `476-479` | **The daily bank import and morning brief run twice on the night clocks go back, and an hour late when they go forward.** Reproduced with the same calculation: for a 06:10 schedule on November 1, 2026 it fires at 05:10 and again at 06:10, and on March 14, 2027 at 07:10. `interest_loop` already avoids this. | Subtract in UTC: `(due - utcnow()).total_seconds()`. Do it as part of R-11. |
| BUG-2 | `components/Modal.tsx:12-19` | **An open dialog can take the cursor out of the field you are typing in.** The effect runs again whenever `onClose` is a new function. Callers pass inline functions, and cards and the header redraw every 30 to 60 s. Reproduced by a unit test. | Keep `onClose` in a ref, and focus only when the dialog opens. |
| BUG-3 | `pages/Benefits.tsx:476` | The detail drawer keeps a copy of the benefit, so after an override it shows the old evidence. | Store the id and look it up. |
| BUG-4 | `components/ModeBadge.tsx:87`, `lib/modes.ts:53` | These times use the browser's time zone. The rest of the app shows New York time. | Use the helpers in `lib/format.ts`. |
| BUG-5 | `Dockerfile:17` | Production can run package versions that were never tested, because `uv.lock` is not used. | T-5. |

## Looked at and left alone

* **SQLite, one connection.** Right for one user. Reads take about 3 microseconds. The history tables are too small to need indexes.
* **The scheduler, cache and envelope design.** Requests are answered from memory, so a slow service never slows a page.
* **`Decimal` for money.** Slower than floats, and correct.
* **TanStack Query, Tailwind, date-fns, lucide.** They earn their size.
* **One combined `/api/glance` request, or live push.** It would save requests, but would tie independent panels together. Compression and P-4 give most of the gain.
* **A task queue or a second worker process.** One process is enough here, and splitting it would break the in-memory cache.
* **`three` and `react-globe.gl`.** Large, but the globe needs them. S-7 is the better fix.

## Suggested pull requests

Each one stands alone and can be merged separately.

1. **Bugs:** BUG-1 (with R-11), BUG-2, BUG-3, BUG-4. **Done in 2.8.2.**
2. **Faster tests:** T-1, T-2, T-3, T-10. First, because everything after it gets checked faster. **Done in 2.10.0.**
3. **Smaller downloads:** S-1 to S-8. **Done in 2.10.0.** Measured in a browser with mock data, API calls included: login 1,057 to 118 kB, kiosk 1,196 to 152 kB, dashboard 5,280 to 305 kB until the globe is near the screen (which then adds 1,252 kB), new interface home 1,274 to 207 kB, new wall view 1,222 to 198 kB.
4. **Kiosk and dashboard redraws:** P-1 to P-6, and F-1 since it touches the same files. **Done in 2.10.1.** Measured on the kiosk with mock data: browser work fell from 6.0 to 2.4 ms per second, the script part of it from 4.6 to 1.0. P-1 uses one shared tick on the clock (twice a minute on the kiosk, because the minutes until a train are rounded) rather than a separate clock component. P-4 is mostly declined: only weather, Lock-In and fitness are asked less often (every 3 minutes, was 2). Asking less often for the finance views made healthy cards show an "Updated" line much of the time.
5. **Backend stalls:** B-1, B-2, B-3, B-8, B-9. **Done in 2.10.1.** Measured before and after on one machine: with a 2,000 event calendar the longest freeze went from 556 to 783 ms on every refresh to 26 ms on the first and 6 to 12 ms on later ones, and an unchanged calendar refreshes in 31 to 40 ms. Subway decoding went from 23 to 10 ms with the same arrivals, and creating a client from 20 to 1 ms. The calendar is also recognized as unchanged when only its `DTSTAMP` lines moved, and subway alerts now download together with the feeds. Clients are still created per refresh: keeping them open would save a handshake but was not needed to remove the stalls.
6. **Image:** T-5 to T-9. T-5 was done in 2.8.2. **Done in 2.10.1.** T-7 is the longer interval (60 s). T-9 pins the Docker proxy to v0.5.0.
7. **One OAuth module:** R-1, R-2, F-3. **Done in 2.10.1.**
8. **Small backend cleanups:** R-3 to R-18, with B-4 and B-6 in the same files. **Done in 2.10.1.** NJ Transit still makes its calls one after another: it allows few new tokens a day, and two calls at once could each spend one. Every reply was compared with 2.10.0 (123 requests, reads and writes, on three dates) and matched. The old `benefit_snapshots` table stays in existing databases, unused.
9. **Frontend cleanups:** F-2, F-4 to F-13. **Done in 2.10.1.** Every page was compared with 2.10.0 as pictures at two widths and matched. F-4 shares the axis settings as a value, because Recharts 2 does not recognize a wrapped axis.
10. **Data and documents:** D-1 to D-4, T-11, T-12. **Done in 2.10.1.** The generated fixtures went from about 41,000 lines to 1,700 with the same content.

## Coverage

The backend application, build files and CI were read in full, as was most of the frontend. Read only in part: `pages/Benefits.tsx`, `Modes.tsx`, `Settings.tsx` and `Chat.tsx` had one reviewer rather than two, `api/types.ts` was searched rather than read, and the larger test files (`test_modes`, `test_fitness`, `test_scale`, `test_brief`) and `DECISIONS.md` were skimmed. Live services were not used except the public MTA feeds, so gains from B-4 to B-6 are estimates.
