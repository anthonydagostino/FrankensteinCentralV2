# FrankensteinCentral

A self-hosted personal life dashboard: weather, calendar, finances (Firefly III), Amex benefit tracking, Lock-In training, Plex, Vaultwarden health, and Docker containers on one dark screen, with a kiosk mode for an always-on display.

The full build specification is in `SPEC.md`. Choices the spec left open are logged in `DECISIONS.md`.

## How it works

The dashboard asks each service for news on a timer, saves the answer, works out what it means, and shows it. Your browser only ever talks to the dashboard, never to your bank or calendar.

**Click any box** to open its explanation. The buttons in the corners zoom, move and enlarge the diagram.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 320}}}%%
flowchart TB
    OUT["🌐 <b>1. Outside services</b><br/>bank, calendar, trains, ring"]:::source
    LOOP["🔄 <b>2. Refresh loops</b><br/>ask each one on a timer"]:::work
    CACHE[("💾 <b>3. Saved copy</b><br/>the last good answers")]:::store
    MODE["🧭 <b>4. Life mode</b><br/>home, office, travel"]:::work
    THINK["🧠 <b>5. The thinking</b><br/>budgets, alerts, the brief"]:::work
    DOOR["🔒 <b>6. The front door</b><br/>checks who is asking"]:::ops
    PUSH["⏰ <b>7. Timed jobs</b><br/>morning brief to the phone"]:::ops
    SCREEN["🖥️ <b>8. The screens</b><br/>computer, phone, monitor"]:::screen

    OUT --> LOOP
    LOOP -->|"saves"| CACHE
    CACHE -->|"events"| MODE
    CACHE -->|"facts"| THINK
    MODE -->|"what matters now"| THINK
    THINK -->|"answers"| DOOR
    THINK -->|"once a day"| PUSH
    DOOR --> SCREEN
    classDef source fill:#1d4ed8,stroke:#93c5fd,color:#ffffff
    classDef work fill:#6d28d9,stroke:#c4b5fd,color:#ffffff
    classDef store fill:#92400e,stroke:#fcd34d,color:#ffffff
    classDef screen fill:#166534,stroke:#86efac,color:#ffffff
    classDef ops fill:#334155,stroke:#cbd5e1,color:#ffffff
    click OUT href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/docs/HOW_IT_WORKS.md#where-the-data-comes-from" "See all 12 services" _blank
    click LOOP href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/docs/HOW_IT_WORKS.md#the-life-of-one-number" "Follow one number from the bank to the screen" _blank
    click CACHE href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/docs/HOW_IT_WORKS.md#when-something-breaks" "See what happens when a service is down" _blank
    click THINK href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/docs/HOW_IT_WORKS.md#the-thinking" "See how raw facts become advice" _blank
    click MODE href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/docs/HOW_IT_WORKS.md#life-mode" "See how the mode is chosen" _blank
    click DOOR href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/docs/HOW_IT_WORKS.md#the-front-door" "See who can do what" _blank
    click SCREEN href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/docs/HOW_IT_WORKS.md#the-screens" "See which card uses which data" _blank
    click PUSH href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/docs/HOW_IT_WORKS.md#timed-jobs" "See everything that runs by itself" _blank
```

Blue is outside your server, purple does work, brown is storage, gray is control, green is what you see.

**Jump to:** [Follow one number](docs/HOW_IT_WORKS.md#the-life-of-one-number) · [Data sources](docs/HOW_IT_WORKS.md#where-the-data-comes-from) · [The thinking](docs/HOW_IT_WORKS.md#the-thinking) · [Life mode](docs/HOW_IT_WORKS.md#life-mode) · [The front door](docs/HOW_IT_WORKS.md#the-front-door) · [Screens](docs/HOW_IT_WORKS.md#the-screens) · [Timed jobs](docs/HOW_IT_WORKS.md#timed-jobs) · [When something breaks](docs/HOW_IT_WORKS.md#when-something-breaks) · [Containers](docs/HOW_IT_WORKS.md#the-containers) · [How an update ships](docs/HOW_IT_WORKS.md#how-an-update-ships) · [Where to look in the code](docs/HOW_IT_WORKS.md#where-to-look-in-the-code)

## Status: what is real and what is mocked

Every integration has a live adapter and a fixture-backed mock. `MOCK_MODE=true` (the default) uses fixtures everywhere; per integration flags (`MOCK_WEATHER`, `MOCK_CALENDAR`, `MOCK_FIREFLY`, `MOCK_PLEX`, `MOCK_VAULT`, `MOCK_DOCKER`) let you go live one service at a time.

The build environment for this repository had no outbound network access to the real services and no Docker daemon, so the live adapters were verified with recorded fixtures through `respx` rather than against Anthony's homelab. Each one is implemented end to end and only needs credentials.

| Integration | Live adapter | Verified against | Needs |
|-|-|-|-|
| Weather (Open-Meteo + NWS alerts, optional AQI) | implemented | respx with recorded responses | `NWS_USER_AGENT` with a real email (no key) |
| Calendar (Google secret iCal feeds) | implemented, conditional requests, recurrence expansion | respx plus iCal parsing tests (RRULE, EXDATE, RECURRENCE-ID, all-day, TZID, UTC, canceled) | `GCAL_ICS_*` URLs |
| Firefly III (accounts, summary, transactions, insights, budgets, bills) | implemented with pagination | respx (pagination, token rejection, degraded) | `FIREFLY_URL`, `FIREFLY_TOKEN` |
| Amex cards and benefits engine | implemented | 18 scenario tests from SPEC section 12.2 plus extras | Firefly |
| Plex (plex.tv discovery for owned or shared servers, identity, sessions, recently added, on deck, libraries, image proxy) | implemented | respx | `PLEX_URL`, `PLEX_TOKEN` |
| Vaultwarden (alive, version, backup age) | implemented | respx | `VAULTWARDEN_URL` |
| Docker (socket proxy, inspect, restart counts) | implemented | respx | compose socket proxy (no extra config) |
| Lock-In training tracker (summary, week squares, day streak, weight trend) | implemented | respx plus unit tests | `LOCKIN_URL`, `LOCKIN_TOKEN` |
| Oura ring (OAuth2) | implemented | respx tests for the token flow, every collection, paging, degraded and membership errors | `OURA_CLIENT_ID`, `OURA_CLIENT_SECRET`, then Connect in Settings |
| Withings scale (OAuth2) | implemented | respx tests for the token flow, getmeas paging, status errors, the build and the mock | `WITHINGS_CLIENT_ID`, `WITHINGS_CLIENT_SECRET`, then Connect in Settings |
| Home Assistant (lights, plugs, thermostat, vacuum, cameras, sensors) | implemented | respx and the sample home; not yet run against a real Home Assistant | `HOMEASSISTANT_URL`, `HOMEASSISTANT_TOKEN` |
| HTTP probes | implemented | mock | `probes` in `config/dashboard.yaml` |
| Recurring charge detector | implemented | 10 unit tests plus an API test on mock data | Firefly |
| Firefly "Sync now" and the daily bank import (data importer) | implemented | respx tests for both importer modes and the recorded attempt | `FIREFLY_IMPORTER_URL`, `FIREFLY_IMPORTER_SECRET`, `FIREFLY_IMPORT_CONFIG` or `FIREFLY_IMPORTER_DIR`, `FIREFLY_SYNC_AT` |
| Firefly tag write back | implemented behind `FIREFLY_WRITEBACK_TAGS` | respx | off by default |
| Container restart | implemented behind `DOCKER_ALLOW_RESTART` | API test (403 by default) | proxy `POST=1`, `ALLOW_RESTARTS=1` |

Tests: `scripts/test.sh` runs the backend (`pytest`) and the frontend (`vitest`) suites with their checks, and the GitHub Actions workflow in `.github/workflows/ci.yml` runs it on every push and pull request.

## Setup

1. Copy `.env.example` to `.env`. The `data/` folder ships with the repository and is mounted into the container for the SQLite database; it must be writable by uid 1000 (the first user on Ubuntu). If the container logs "unable to open database file", run `sudo chown -R 1000:1000 data` once.
2. Generate secrets.
   * Password hash: `docker compose run --rm frankenstein python -m app.hash_password` (or `docker compose exec frankenstein python -m app.hash_password` once the stack is up). Paste the printed bcrypt hash into `DASHBOARD_PASSWORD_HASH` wrapped in single quotes, for example `DASHBOARD_PASSWORD_HASH='$2b$12$...'`. Docker Compose treats a bare `$` in `.env` as a variable reference and would blank out parts of the hash, which makes every login fail. (If you ever paste the hash directly into `docker-compose.yml`, write each `$` as `$$` instead.)
   * `SECRET_KEY` and `KIOSK_TOKEN`: `python -c "import secrets; print(secrets.token_urlsafe(48))"` (run twice).
   * Until a hash is set, the login page accepts any password and the log prints a warning. Set it before exposing the dashboard beyond your own machine.
3. Weather: set `NWS_USER_AGENT` to something like `(FrankensteinCentral, you@example.com)`; the National Weather Service requires a contact. Adjust `weather.locations` in `config/dashboard.yaml` (several locations are allowed, the dashboard has a switcher; NYC is the default, Toms River and Hoboken are the others).
4. Google Calendar: in Google Calendar on the web open Settings, pick the calendar under "Settings for my calendars", scroll to "Integrate calendar", and copy "Secret address in iCal format". Paste it into `GCAL_ICS_PRIMARY` (and `GCAL_ICS_SECOND`, or add more feeds under `calendar.feeds` with any env var name). The URL is a credential: anyone with it can read the calendar, and Google lets you reset it.
5. Firefly III: create a Personal Access Token (Options, Profile, OAuth, Personal Access Tokens, Create new token) and put it in `FIREFLY_TOKEN`. Set `FIREFLY_URL` to an address reachable from inside the container (see networking below) and `FIREFLY_VANITY_URL` to the address you use in the browser, so amounts link into Firefly. Make sure the SimpleFIN imports run on a schedule; the dashboard flags finance data older than `finance.stale_after_hours` (48 by default).
6. Amex: enroll every benefit in the Amex app, otherwise credits never post. After the first sync open `/benefits`, review the Unclassified deposits list, label anything the engine missed, and paste the suggested regex patterns into `config/benefits.yaml`. Verify the catalog against the Benefits page in the Amex app once a quarter and bump `last_verified`.
7. Plex: set `PLEX_TOKEN` to your account token. The quickest way to get it: open `app.plex.tv` in a desktop browser, press F12, open the Console tab, run `localStorage.getItem("myPlexAccessToken")`, and copy the value without the quotes. (On a server you own, View XML under Get Info also shows it in the URL.) Then either:
   * leave `PLEX_URL` empty, and Frankenstein asks plex.tv which servers your account can see, including servers friends have shared with you, picks the owned one or the first shared one (or `PLEX_SERVER_NAME`), and connects through the server's public address or the Plex relay using the server specific token plex.tv issues; or
   * set `PLEX_URL` to a direct address such as `http://192.168.1.50:32400` when the server is on your own network.
   `PLEX_PUBLIC_URL` is where "Open Plex" links go. If you watch through the Plezy app instead, set `PLEX_CLIENT=plezy`: the card is titled Plezy and every poster and the Open button become `plezy://` links that open the item in Plezy on that device (Plezy must be installed there). The health probe for Plex only runs when `PLEX_URL` is set.
8. Vaultwarden: set `VAULTWARDEN_URL` (internal) and `VAULTWARDEN_PUBLIC_URL` (browser). If Vaultwarden serves its own HTTPS with a self signed certificate (Rocket TLS on the box's LAN address), use `https://` in `VAULTWARDEN_URL` and set `VAULTWARDEN_VERIFY_TLS=false`; it only loosens the check for that one address. Optional: mount your backup folder read-only and set `VAULTWARDEN_BACKUP_DIR` to show backup age and warn after 48 hours.
9. Lock-In (your training tracker): set `LOCKIN_TOKEN` to the same value as `LOCKIN_TOKEN` in the Lock-In `.env`, `LOCKIN_URL` to `http://lockin:8080` (the compose file joins the `lockin` Docker network that the Lock-In stack creates, so start Lock-In first; if you do not run Lock-In, create the network once with `docker network create lockin` so Frankenstein still starts), and `LOCKIN_PUBLIC_URL` to the Tailscale HTTPS address the phone uses, for the "Open Lock-In" button. Frankenstein only reads `/api/health`, `/api/summary`, and `/api/export`; it never writes.
10. Docker: nothing beyond compose. Optional labels on any container: `frankenstein.url` (launch link), `frankenstein.name` (display name), `frankenstein.hide=true`, `frankenstein.critical=true` (non-running becomes a critical attention item).
11. Set `MOCK_MODE=false` (or flip the per integration flags one at a time), then:

```
docker compose build
docker compose up -d
```

Open `http://<host>:8088`. For an always-on display open `http://<host>:8088/kiosk?token=<KIOSK_TOKEN>` once per device: it sets a read-only cookie, drops the token from the URL, and shows the glance view (one screen, no scrolling) with the cursor hidden when idle, a moon button that blacks out the page and, on the box, puts the monitor to sleep until a click or key press (the dashboard writes `data/kiosk-screen` and the installer's path unit applies it), and a reload every six hours to pick up new builds. `/glance?token=<KIOSK_TOKEN>` sets the same cookie and opens the glance view without the kiosk extras.

**Always-on monitor on the box itself.** A headless server needs no desktop for this: `sudo deploy/kiosk/install.sh http://<host>:8088 <KIOSK_TOKEN>` installs a plain X server and Chromium, creates a `kiosk` user, and starts a systemd service on tty1 (in place of the text login prompt; Ctrl+Alt+F2 still gives a console) that shows the glance view full screen, restarts itself once a day to pick up new builds, and survives reboots without a sign-in. About 550 MB of disk and 300 to 500 MB of memory for the browser. The monitor turns off at 11 PM and back on at 7 AM New York time (`KIOSK_SLEEP`, `KIOSK_WAKE` and `KIOSK_TZ` at install time change that; `KIOSK_SLEEP=` empty disables it); the morning wake also restarts the browser, which picks up new builds. A mouse works on the monitor (the pointer hides after five idle seconds), so the privacy eye can be clicked; `KIOSK_INPUT=off` at install time makes X ignore mice and keyboards entirely (then Ctrl+Alt+F2 at the box does nothing while the dashboard is up, so use SSH or `sudo chvt 2` for a console). `KIOSK_BACKEND=cage` uses the cage Wayland compositor instead; it is lighter but current Chrome crashes on the cage build Ubuntu 22.04 ships.

**Deploy on every merge, and every morning before the monitor wakes.** `sudo deploy/autodeploy/install.sh http://<host>:8088` installs two systemd timers. `frankenstein-deploy-watch` checks `main` every minute and, when it moved since the last deploy, runs the same deploy as below, so a merged pull request is live a few minutes later (the build time); when `main` has not moved it does nothing and logs nothing, and a build that fails there is not retried every minute but left to the morning run. `DEPLOY_WATCH=0` at install time leaves the watch out (and removes it). The two share a lock, so they never build at once. The other timer runs `frankenstein-deploy` as the owner of the checkout, five minutes before the kiosk's wake time (it reads `KIOSK_WAKE` and `KIOSK_TZ` from the installed kiosk unit; 6:55 AM New York when there is no kiosk). The script fetches `main` and fast-forwards the checkout when it moved (a checkout with commits of its own is refused rather than merged over). Then, unless `/api/health` already reports the checkout's `VERSION`, it runs `docker compose up -d --build`, waits up to three minutes for the health check to answer with that version, and prunes the old images; so a `git pull` by hand followed by the timer still ends with the new build running. The service runs the script out of the checkout, so a fix to the script lands with the next deploy without reinstalling. A morning the box slept through runs at the next boot. `DEPLOY_AT=06:55`, `DEPLOY_TZ` and `DEPLOY_USER` override the defaults at install time; `DEPLOY_NOW=1` also deploys once right away. `journalctl -u frankenstein-deploy -u frankenstein-deploy-watch` shows what each deploy did and `sudo systemctl start frankenstein-deploy.service` deploys by hand.

### Environment variables

Every variable `.env` understands. Empty means off unless a default is listed.

| Variable | Default | Purpose |
| --- | --- | --- |
| `APP_PORT` | `8000` | Port Uvicorn listens on inside the container (compose publishes 8088 to it). |
| `TZ` | `America/New_York` | Container time zone; display time zone comes from `config/dashboard.yaml`. |
| `MOCK_MODE` | `true` | Serve every integration from fixtures. Set `false` for production. |
| `MOCK_WEATHER`, `MOCK_CALENDAR`, `MOCK_FIREFLY`, `MOCK_PLEX`, `MOCK_VAULT`, `MOCK_DOCKER`, `MOCK_LOCKIN` | follow `MOCK_MODE` | Per integration override, `true` or `false`. |
| `SECRET_KEY` | placeholder | Signs the session and kiosk cookies; changing it logs every device out. |
| `DASHBOARD_PASSWORD_HASH` | empty | bcrypt hash of the dashboard password, in single quotes. Empty accepts any password (a warning is logged). |
| `KIOSK_TOKEN` | empty | Enables `/kiosk?token=...`. Rotating it revokes every kiosk cookie issued before. |
| `SESSION_DAYS` | `30` | Dashboard session cookie lifetime. |
| `NWS_USER_AGENT` | placeholder | Contact string the National Weather Service requires for alerts. |
| `GCAL_ICS_PRIMARY`, `GCAL_ICS_SECOND` | empty | Secret iCal URLs; `calendar.feeds` in `dashboard.yaml` may name other variables. |
| `FIREFLY_URL` | empty | Firefly III base URL reachable from inside the container. |
| `FIREFLY_VANITY_URL` | empty | Firefly URL you open in the browser, for deep links. |
| `FIREFLY_TOKEN` | empty | Firefly Personal Access Token. |
| `FIREFLY_WRITEBACK_TAGS` | `false` | Tag labeled statement credits in Firefly. |
| `FIREFLY_IMPORTER_URL`, `FIREFLY_IMPORTER_SECRET` | empty | The Firefly Data Importer, for "Sync now" and the daily import. A bare `host:port` is taken as `http://`. |
| `FIREFLY_IMPORT_CONFIG` or `FIREFLY_IMPORTER_DIR` | empty, `/import` | What the importer runs: one configuration JSON uploaded to `/autoupload` (path inside the container, for example `/app/config/firefly-import.json`), or a directory it reads through `/autoimport`. The config file wins when set. |
| `FIREFLY_SYNC_AT` | `06:10` | Local time of the daily bank import; empty disables it. |
| `OURA_CLIENT_ID`, `OURA_CLIENT_SECRET`, `OURA_REDIRECT_URI` | empty | The Oura OAuth2 application; the redirect URI defaults to this dashboard's `/api/oura/callback`. |
| `WITHINGS_CLIENT_ID`, `WITHINGS_CLIENT_SECRET`, `WITHINGS_REDIRECT_URI` | empty | The Withings OAuth2 application; the callback URL defaults to this dashboard's `/api/withings/callback`. |
| `HOMEASSISTANT_URL`, `HOMEASSISTANT_TOKEN`, `HOMEASSISTANT_PUBLIC_URL` | empty | Home Assistant for the Smart home page: its address from inside the container, an administrator's long-lived access token, and the address you open in the browser. |
| `INTEREST_ACCOUNT` | `Marcus` | Firefly asset account whose interest is posted each month; empty disables it. |
| `INTEREST_REVENUE` | `Marcus Interest` | Firefly revenue account the interest deposit comes from (created on first use). |
| `INTEREST_SEARCH` | `Marcus by Goldman Sachs online savings account APY` | Web search used to look up the current APY. |
| `INTEREST_APY` | empty | Your APY in percent: when set, the search result must be within 0.75 points of it, and it is used when the search fails. |
| `INTEREST_POST_AT` | `09:00` | Local time of the monthly interest posting. |
| `PLEX_TOKEN` | empty | Plex account token. |
| `PLEX_URL` | empty | Direct server address; empty discovers servers through plex.tv. |
| `PLEX_SERVER_NAME` | empty | Which discovered server to show when the account sees several. |
| `PLEX_PUBLIC_URL` | `https://app.plex.tv/desktop` | Where "Open Plex" links go when `PLEX_CLIENT=web`. |
| `PLEX_CLIENT` | `web` | `plezy` opens the server and items in the Plezy app through `plezy://` links instead of Plex Web. |
| `VAULTWARDEN_URL` | empty | Vaultwarden address reachable from the container (`/alive` is probed). |
| `VAULTWARDEN_PUBLIC_URL` | empty | Vaultwarden URL for the browser. |
| `VAULTWARDEN_BACKUP_DIR` | empty | Read-only mounted backup folder, for the backup age line. |
| `VAULTWARDEN_VERIFY_TLS` | `true` | `false` accepts a self signed certificate on `VAULTWARDEN_URL` (card and health probe). |
| `LOCKIN_URL`, `LOCKIN_TOKEN`, `LOCKIN_PUBLIC_URL` | empty | Lock-In training tracker: internal address, shared token, browser URL. |
| `DOCKER_HOST` | `tcp://socket-proxy:2375` | The docker-socket-proxy address. |
| `DOCKER_ALLOW_RESTART` | `false` | Show the container restart button (needs POST and ALLOW_RESTARTS on the proxy). |
| `PORTAINER_URL` | empty | Link from the containers widget. |
| `CONFIG_DIR`, `DATA_DIR`, `STATIC_DIR` | repo `config/`, `data/`, built SPA | Only needed outside the container layout. |

Link tiles (`links[].env_url`) and probes (`probes[].url_env`) in `dashboard.yaml` may name any variable that ends in `_URL`; other names are ignored so a typo can never expose a token to the browser.

### Docker networking

Inside a container, `localhost` is the container itself. `FIREFLY_URL`, `PLEX_URL`, and `VAULTWARDEN_URL` must point at something the container can reach:

* the host's LAN IP or Tailscale name, for example `http://100.x.y.z:8080`, or
* the other container's name on a shared Docker network. To join Firefly's existing network, add it to `docker-compose.yml`:

```yaml
services:
  frankenstein:
    networks:
      - frankenstein
      - socket
      - firefly_default        # whatever `docker network ls` shows for Firefly
networks:
  firefly_default:
    external: true
```

Then `FIREFLY_URL=http://<firefly-container-name>:8080`.

### Keep it off the public internet

The dashboard is meant for the LAN and your tailnet only. Pick one:

* Bind the published port to the host's Tailscale IP: change `ports` to `"100.x.y.z:8088:8000"`.
* Do not publish a port at all and run `tailscale serve --bg 8088` (or `tailscale serve https / http://127.0.0.1:8088`) on the host to expose it inside the tailnet with HTTPS. When served over HTTPS the session cookie is marked `Secure` automatically.

### Put it on your iPhone

1. Open the dashboard in Safari at its Tailscale address (the LAN address works only on your Wi-Fi), on the page you want it to open to, for example `/smart-home`. Add `?ui=new` to the address to always get the new interface.
2. Tap Share, then Add to Home Screen. If it shows an Open as Web App switch, leave it on.
3. Open it from the new icon and sign in once: it keeps its own session, separate from Safari.

It opens full screen on the page you saved it from, so you can save more than one page. It still needs the box to be reachable: nothing works offline, except the small Phone app for tasks (below). After an update, swipe it closed and open it again to be sure you have the new version.

### Optional features

* **Bank import** (Finance widget's "Sync now", and automatically once a day at `FIREFLY_SYNC_AT`): set `FIREFLY_IMPORTER_URL` and `FIREFLY_IMPORTER_SECRET` (the importer's `AUTO_IMPORT_SECRET`). Then either drop your saved importer configuration JSON (the SimpleFIN flow) into `config/` and set `FIREFLY_IMPORT_CONFIG=/app/config/firefly-import.json`, with `CAN_POST_FILES=true` on the importer (it is uploaded to `/autoupload`), or set `FIREFLY_IMPORTER_DIR` to a directory the importer allows in `IMPORT_DIR_ALLOWLIST` with `CAN_POST_AUTOIMPORT=true` (it runs `/autoimport`). Either way Firefly is re-read 90 seconds later. `GET /api/finance/sync` reports the last attempt. The dashboard never changes the importer's configuration. If the same purchase shows up two or three times (more than one trigger runs the import and the saved configuration does not catch duplicates between runs), `python3 scripts/firefly-dedupe.py` lists the repeats per account (rows carrying the same bank transaction id) and `--apply` deletes the copies, keeping the oldest; reconcile the accounts to the bank balances afterwards.
* **Savings interest** (automatic, the day before the last day of each month at `INTEREST_POST_AT`): the dashboard looks up the current APY for `INTEREST_ACCOUNT` with a web search (DuckDuckGo, then Bing; a rate counts only when it follows the bank's name with no CD, checking or "up to" wording in between, and at least two results agree), computes the month's interest from Firefly's daily balances with daily compounding, and posts it once as a deposit from `INTEREST_REVENUE` (category Interest). A search rate more than 0.75 points from `INTEREST_APY` (or, when that is empty, the last rate that worked) is ignored as a misread; then, or when the search fails, that reference rate is used. If Marcus really moves that far, set `INTEREST_APY`. A failed month is retried hourly until the next month's posting time, the previous month is caught up at startup, and a month is never posted twice. `GET /api/finance/interest` reports the last attempt. To backfill or redo a month by hand: `python -m app.integrations.interest 2026-11 [--since 2026-08-09] [--apy 3.50] [--dry-run]`.
* **Tag write back**: `FIREFLY_WRITEBACK_TAGS=true` tags statement credits you label on the Discovery screen with `amex-credit` and `benefit:<id>:<period>` in Firefly. Existing tags and splits are preserved. Off by default.
* **Container restart**: `DOCKER_ALLOW_RESTART=true` plus `POST: 1` and `ALLOW_RESTARTS: 1` on the socket proxy adds a restart button with a confirmation step. The tradeoff: the proxy then accepts POST requests from the dashboard container, so anyone who can log in to the dashboard can restart containers. Leave it off unless you want that.
* **Air quality**: shown automatically when the US AQI is 101 or higher.

### Phone app (`/add`)

A small page of its own for adding tasks from the phone and ticking them off. It opens with no connection, keeps what you type on the phone, and sends it when it can reach the dashboard. There is no App Store and nothing goes through anyone else's server.

1. On the host, serve the dashboard over HTTPS in the tailnet if it is not already (`tailscale serve`, see above). A phone only keeps a page for offline use from an `https` address; the plain LAN address works, but only while connected.
2. On the iPhone, with Tailscale on, open `https://<host>.<tailnet>.ts.net/add` in Safari (add the port if Serve uses one, for example `:8443`), press Share, then Add to Home Screen.
3. Open it once from the new icon and sign in. The app signs in separately from Safari, and renews its session once a day while you use it.

Sending happens while the app is open: when it opens, when the connection returns, after each task, and once a minute. iOS does not let a web app work in the background, so a task added with no connection leaves the phone the next time you open the app within reach of the dashboard. The Tailscale address needs Tailscale on, at home as well as away; leave it on and that is anywhere with signal. The app says at the top how many things are still on the phone. Removing the icon deletes what has not been sent.

### Phone location (iPhone Shortcuts)

The mode engine can use where the phone is, with nothing installed on the phone beyond Apple's own Shortcuts app and nothing sent but a zone name.

1. Open Settings in the dashboard, find Phone location, and press Create token. The token is shown once; the server keeps only its hash. Rotate makes a new one and kills the old one; Revoke turns the endpoint off.
2. On the iPhone open Shortcuts, Automation, plus. Pick Arrive (or Leave), choose the location, set it to Run Immediately. Make one automation for each of: arrive home, leave home, arrive office, leave office, arrive union.
3. Add the action Get Contents of URL: URL `http://<dashboard host>/api/location`, method POST, a header `Authorization` with the value `Bearer <token>`, request body JSON with two text fields, `zone` (`home`, `office` or `union`) and `event` (`arrive` or `leave`). Any other field, including coordinates, is refused with 422.
4. Turn off Ask Before Running and Notify When Run, then run it once by hand. The badge changes within seconds and the panel shows the last event.

The endpoint only works from the Tailscale network, like the rest of the dashboard. A repeated event is dropped, a second location-driven change within five minutes waits for the gap, and `location_events` rows are deleted after 30 days (`location_retention_days` in the mode settings). Nothing about the phone's position is logged: the token travels in a header, and the access log carries only the path.

## Using the dashboard

* **Attention strip**: critical (red), warning (amber), info (blue) items from every module, at most six. Collapses to "All clear".
* **The dashboard** is one page in five sections (Today, Money, Body, Life, Home) with a labeled sidebar that doubles as a strip of instruments: each entry carries a live reading (the temperature or the alert count, what is left to spend, readiness, places pinned, containers up) and marks the section you are in. Keys 1 to 5 jump between sections. On a phone the sidebar becomes a row under the top bar. The reasoning and the research behind it are in `docs/DESIGN.md`.
* **Amex benefits** (`/benefits`): every statement credit on the Platinum and the Gold is matched to its purchase and period, so a benefit marks itself used when the money comes back on the card, and the page shows what is pending, what expires soon and what the cards' fees have returned this year. Uber Cash never posts on the card, so a charge from Uber on any card during the month counts it as used; tick the box or type an amount on the Benefits page to override.
* **New interface** (behind a toggle: `?ui=new` on any link, or "Switch" on the More page; `?ui=classic` goes back): a redesign built around the three five-second questions. Home opens with the day line, a band of sky colored by the real sunrise and sunset with the day's events, workouts, travel and the leave-by mark on it, and one plain sentence under it ("Leave in 18 minutes for the 9:30 standup"); then Needs you (at most three items, each with one action), Today (safe to spend, workout, weather, weight, sleep, trains), Coming up (bills, expiring credits, the next trip) and one Systems line that expands only when something is wrong. Five destinations (Home, Money, Health, Life, Systems) in a bottom bar on the phone and a top bar on desktop, Command or Control K for a command menu, light, dark and automatic themes from design tokens, Atkinson Hyperlegible Next self-hosted, and a `/wall` view with large text for a monitor. Every tile shows loading, empty, normal, warning, urgent, stale, offline and error states; `/preview` renders them all. `frontend/e2e/a11y.mjs` runs axe-core over every page in both themes.
* **Glance view** (`/glance`, the grid icon in the header): one fixed screen for a monitor that stays on, with no scrolling. Clock and greeting, current weather, the attention strip, then six panels: the next three days of calendar, the next ten hours and three days of weather, net worth with this month's daily spend, left to spend and bills due in a week, the train board in both directions, Lock-In sessions and weight, Amex benefits used per card and what expires soon, the bucket list and the Oura ring (fourth column at 1536px and wider), and a bottom line for Plex, Vaultwarden and containers.
* **Brief** (top of the glance view and the dashboard, `GET /api/brief`): what to do before you head out, from a world model over every module rather than a row of numbers. The cache becomes typed facts (the forecast hour by hour with wind chill, today's and tomorrow's events with whether each is in person, remote, outdoors or travel, the ring, the lift verdict, the trains, the subway, bills against the checking balance, Amex credits), and rules join them into at most three actions and a few notes: the coat for the feels-like at the hour you leave for the first in-person meeting, plus an umbrella, boots or something windproof as the forecast says; charge the portable battery and pack when a flight or trip is on the calendar today or tomorrow (and check in for the flight); the latest NJ Transit train that still makes the first meeting (`BRIEF_COMMUTE_MIN` door to desk), with a subway delay on your lines folded in; a bedtime in the evening from tomorrow's first event minus the commute, getting ready and 7.5 hours of sleep; a transfer to checking when this week's bills exceed its balance; rain or bad air over an outdoor event; the lift verdict with the free hours and the streak; expiring credits. The headline is the top action, nothing is said twice, and warnings from the attention strip only appear as notes when no rule covered them. With `NTFY_TOPIC` set the same text is pushed to the phone at `BRIEF_AT` through [ntfy](https://ntfy.sh) (install the app, subscribe to a long random topic, put the name in `.env`); "Send now" on the dashboard card and `POST /api/brief/send` push it on demand.
* **Subway** (glance view, `GET /api/subway`): next arrivals in both directions at the stations in `MTA_STOPS` (GTFS stop ids; `GET /api/subway/stations?q=34 St` looks them up) from the MTA's real-time feeds, which need no key, plus active service alerts on those lines. Delays, suspensions and reroutes count as disruptions and reach the attention strip and the brief; planned weekend work stays in the panel.
* **Trains** (on the glance view): the next NJ Transit departures from `NJT_FROM` to `NJT_TO` and back, with minutes away, delay, track, and whether the train runs through or needs a change at `NJT_VIA`. Needs a free developer account at <https://developer.njtransit.com> with RailData API access; the dashboard keeps the API token in `data/njt_token.json` because NJ Transit only issues five a day. The toggle is sticky per browser (`fc.view` in localStorage): the root URL opens the glance view until "Full dashboard" is clicked. The privacy blur works here too.
* **Privacy**: the eye icon in the header blurs every dollar amount except Amex benefit credits (those are the card's terms, not a balance), and blurs net worth hardest. The choice is saved per browser and in the dashboard settings. Kiosk amounts are blurred unless `finance.kiosk_hide_amounts: false` in `config/dashboard.yaml`.
* **Benefits page** (`/benefits`): tiles per benefit with used (green), pending (striped amber), and remaining (gray). Click a tile for the evidence drawer and use "this is wrong" to reclassify. Manual benefits (Uber Cash) are checked off per period at the bottom.
* **Settings** (`/settings`): pin the Firefly account behind each card, pick the default weather location, choose the backdrop (smoke, or true black for the darkest screen; the kiosk follows it), see each integration's status, last fetch, last error, and whether it is mocked.
* **Lock-In** (under Weather, and on the kiosk): phase and week, streak, next workout, Monday to Sunday squares, sessions this week, latest weight, 7 day average, weekly change against the phase target, and a 60 day weight trend. The attention strip warns when the 5 session streak is at risk for the week, nudges you to log a weigh-in after 10 AM, and notes deload weeks.
* **Fitness** (under Lock-In, and `/fitness`): analytics computed in the dashboard from Lock-In's export, with Lock-In untouched. The tile shows five things, each a link to its own view: trend weight with rate and band status, sessions this week against the target, a ten-muscle weekly volume strip colored by zone, PRs this week, and stalled lifts. The views explain what each number is and why it matters. Trend weight is an exponential moving average (alpha 0.1), the rate is a 28 day regression of the trend shown as lb per week and percent of bodyweight per month against the 1.0 to 1.5 percent target band, and it needs 14 weigh-in days before it shows. e1RM uses Epley on sets of 1 to 10 reps with external load. Weekly volume counts 1.0 set per primary muscle and 0.5 per secondary from the dashboard's own exercise map (editable on the Volume view; unmapped exercises are listed there). Settings (smoothing, band, target sessions, zones, plateau window) are edited on the Weight view.
* **Oura** (under Lock-In; on the glance view a "Health (Oura)" panel at 1536px and wider, with scores, last night's stage bar, four vitals, a 14 day readiness line and the health signals, or a four-number row inside Lock-In on narrower screens): two readings are computed on every read. **Lift today?** compares last night with the wearer's own week (readiness under 60 or under 5 hours of sleep is rest; readiness under 70, under 6 hours, a sleep score under 60, HRV 15 percent under the week or resting heart rate 5 bpm over it is go light; an alert below forces rest) and shows on the Lock-In panel's Today column with the reason. **Health signals** are the same kind of comparison for illness: body temperature 0.5°C over baseline (1.0 is fever range), resting heart rate up 5, HRV down 15 percent, breathing rate up 1.5, SpO2 under 95, or Oura's own body temperature contributor; two or more is an alert with a take-it-easy line. Neither is medical advice. `GET /api/oura/verdict` returns both for other apps on the LAN; it accepts the dashboard cookie or `Authorization: Bearer <KIOSK_TOKEN>`, so the Lock-In server can ask without a browser. Beyond that, the card shows readiness, sleep and activity scores in Oura's own bands, last night's bedtime, duration and stage bar, HRV and resting heart rate against their 7-day averages, body temperature deviation, SpO2, breathing rate, steps, the day's stress summary, resilience, VO2 max, cardiovascular age, the ring's battery, the last week's workouts and a 14-day readiness and sleep chart. The attention strip flags a readiness under 60, a ring under 20 percent, and a morning with no synced night. Setup: create an application at <https://cloud.ouraring.com/oauth/applications> (Oura's consumer site is retired, that address still works); Oura only allows `http://` redirect URIs on `localhost`, so set `OURA_REDIRECT_URI=http://localhost:8088/api/oura/callback`, register that, and do the one-time Connect through an SSH tunnel (`ssh -L 8088:127.0.0.1:8088 <user>@<box>`, then open `http://localhost:8088/settings`) with the redirect URI shown on the Settings page, put its client ID and secret in `.env` as `OURA_CLIENT_ID` and `OURA_CLIENT_SECRET`, restart, then press Connect Oura on Settings and sign in once; the dashboard stores the token pair and refreshes it itself (Oura's refresh tokens are single use, so the new pair is written before anything else runs). Gen3 and newer rings need an active Oura Membership for the API to return data.
* **Life mode** (the badge in the header): one current mode, HOME, OFFICE, WFH, WORK_TRAVEL, WEEKEND_AWAY, VACATION or SICK, with a plain reason beside it ("Office: arrived at 8:52 AM"). The decision is a pure function in `services/modes/engine.py`, first match wins: an active manual override, an active tagged calendar event, a fresh phone location, the weekday schedule, HOME. A tap on the badge opens the override sheet: pick how long (4 hours, end of day, a date, until cleared) and tap a mode; Sick is manual only and runs to the end of the day; Back to automatic clears it. The schedule assumes OFFICE from 7 AM to 6 PM on a workday (Monday to Friday, minus a holiday list, from the work start date, default January 26 2027; before that date nothing infers OFFICE or WFH) and switches to WFH when the phone is still home at 10:30 AM. Every time, zone name, tag, holiday and expiry lives in `GET` and `PUT /api/mode/settings`; `GET /api/mode` returns the mode, reason, source, expiry and the next moment it could change; `POST` and `DELETE /api/mode/override` set and clear the override. The mode is re-evaluated at startup, on every override change, and every five minutes (sooner when the decision says it will change); a history row is written and subscribers (`state.modes.subscribe`) are told only when the mode changes. Calendar tags: put `#worktrip`, `#vacation`, `#away`, `#office` or `#wfh` in an event's title or description (any case, whole word) and the mode follows the event, all-day events included (Google's exclusive end date is honored, so a Monday to Wednesday event ends Wednesday midnight). When tagged events overlap the order is WORK_TRAVEL, VACATION, WEEKEND_AWAY, OFFICE, WFH. The mode is re-evaluated after every calendar sync; if a sync fails the last good events stay in force and the reason says "using stale calendar data". An untagged event that looks like a trip (a flight, hotel or trip in the title, or a multi-day all-day event with a location) is offered in the override sheet as a one-tap suggestion through its last day, and never switches the mode on its own. The tag words are settings too. Phone location: the iPhone posts zone names (home, office, union) with arrive or leave to `POST /api/location`, behind a token of its own made on the Settings page (see below); the dashboard never accepts or stores coordinates. Arriving at the office on a workday means OFFICE for 18 hours or until home; leaving the office keeps OFFICE until home or 8 PM; arriving at the weekend zone from Friday 3 PM means WEEKEND_AWAY until home or Monday 6 AM; arriving home ends any location-based mode. A repeat of the last event is dropped, a second location-driven change within five minutes waits until the gap has passed (a manual override never waits), and events are deleted after 30 days. Reactions: one editable table (`GET` and `PUT /api/mode/reactions`, defaults in `services/modes/reactions.py`) maps each mode to the tiles to show first, the tiles to hide, the notification level (all, important, urgent), the brief sections to lead with or drop, and the workout hint. The dashboard, the attention strip, the brief, the morning push and the Training card read that row; none of them carries a mode check of its own. OFFICE puts the commute and the calendar first with an evening workout; WFH hides the commute and suggests a midday session; WORK_TRAVEL and WEEKEND_AWAY hide the home box and keep warnings and above; VACATION and SICK are urgent alerts only (bills due, security alerts, failed backups and anything critical always count as urgent) and the morning push stays quiet unless something urgent is up; SICK keeps only the strip, the brief and the calendar, and pauses the workout. Tiles the spec asks for that do not exist yet (trip, packing, expenses, lunch, bag list, return travel, weather there) are skipped and listed under "Not built yet for this mode" in the override sheet. History and simulator: the Modes page (`/modes`, also linked from the override sheet) shows the current mode with its reason, the last 30 days of changes (`GET /api/mode/history?days=30`: each row is a change with its mode, reason, source, how long it lasted and what triggered it), a simulator, and the rules. The simulator (`POST /api/mode/simulate`) asks what the engine would decide at a time with a chosen override, tagged events and phone events, any of them left as what the server has now, and shows what each of the five steps said and which one won; nothing is saved and no history row is written. The rules editor edits every setting the engine reads (work start date, holidays, workdays, office hours, the 10:30 check, the weekend window, expiries, zone names, tag words, time zones) and the mode is re-evaluated on save.
* **Scale** (Withings, in the Body section under Oura): the latest weigh-in in pounds with the smoothed trend weight beside it (an exponential average, a tenth of the way toward each new weigh-in, the same idea as the Fitness page's trend), when the scale took it and which scale; the change against last week (this week's average against the week before), 30 and 90 days (trend against trend); a 90 day chart of weigh-ins with the trend line; and the composition the scale reports, only the measures it actually sends: body fat percent with the week's change, muscle, water, bone, standing heart rate, visceral fat, vascular age with pulse wave velocity, and resting burn. A chip says whether the scale saw its owner today, yesterday or N days ago, with the BMI beside it when the scale knows the height. Under the weight the card reads the data: a one line headline; signals colored by severity (no weigh-in for three days, a misread the trend ignored, an evening weigh-in, the trend moving 1.5 percent in a week, a 3 lb jump, pace against the Lock-In plan, a plateau, low hydration, a raised standing heart rate, visceral fat over 10 or 15); a pace tile (28 day slope of the trend in lb a week with an on plan, faster, slower or wrong direction chip against Lock-In's weekly target, and where the trend lands: the goal weight by its date and the next 5 lb mark) and a 30 day composition tile (fat versus lean change, labeled fat loss, lean gain, mixed or losing lean mass); and a habits line (weigh-ins a week, share in the morning, day to day swing). Misreads (more than 3 percent or 4 lb off the trend) are drawn hollow on the chart and left out of the trend and the averages. Warnings also reach the attention strip, in emerald. Weigh-ins the scale could not attribute to a user for sure (a guest stepping on) and goals are left out. Setup: install the Withings app on the phone, add the scale (it shows a QR code, the app scans it), put it on Wi-Fi and step on it once. Then create an application at <https://developer.withings.com> (integration type Public API) with the callback URL shown on the Settings page; Withings checks that URL when the application is saved, so if it refuses a plain LAN address set `WITHINGS_REDIRECT_URI=http://localhost:8088/api/withings/callback`, register that, and do the one-time Connect through an SSH tunnel as for Oura. Put the client ID and secret in `.env` as `WITHINGS_CLIENT_ID` and `WITHINGS_CLIENT_SECRET`, restart, press Connect Withings on Settings and sign in once; the dashboard stores the token pair (access tokens live three hours) and refreshes it itself, writing the rotated pair before anything else runs. Withings answers HTTP 200 for everything and puts the result in a `status` field, so the dashboard reads that: 401 is a dead token (one refresh, then Connect again), 601 is the rate limit. `MOCK_WITHINGS` serves a 125 day fixture.
* **Tasks** (`/tasks`, and a card in the Today section): what you have to do and when it is due. The board has three columns, To do, In progress and Done, soonest due first. A task needs only a title; a due date, a time, a repeat, a priority, a category and notes are optional. Finishing a task that repeats every week, month or year puts the next one on the board, and reopening it takes that one away again. Search and the category filter narrow the list, and By date groups what is open into Overdue, Today, Next 7 days, Later and No date. Press a card to edit it in place, and move it with its buttons or by dragging it. Tasks that are late or due today show up in the attention strip, the brief and the morning phone push, and the brief mentions what is due tomorrow. "Got it" hides the reminder until the next day, or until another task comes due. The kiosk can move tasks but not add, edit or delete them. The list lives in the dashboard's SQLite database and starts empty (mock mode shows demo tasks).
* **Bucket list** (under Benefits, and the fourth column of the glance view on a screen 1536px or wider): things to do this year, checked off with one click. The full dashboard adds and deletes items; the kiosk can check them off but not edit. The list lives in the dashboard's SQLite database and starts seeded with Anthony's items.
* **Places** (dashboard only, under Calendar): a 3D globe (NASA Blue Marble) with a push pin (steel needle, red ball) on every city visited, a white cap on each country that holds one, and a slow spin while nothing is open. Click a pin or its chip and the trip opens in place: dates, who came along, what we did, the town and country. Adding a place searches the city name through Open-Meteo's free geocoder (a fixture with `MOCK_TRIPS`), so Barcelona pins Barcelona and not all of Spain; typing a city and pressing Enter takes the top match, clicking an open spot on the globe drops a pin there with the country filled in, and coordinates can also be typed. Pins live in the dashboard's SQLite database; the kiosk session can read but not edit, and the kiosk itself never loads the globe.
* **Smart home** (`/smart-home`): the apartment through Home Assistant. Lights and plugs by room (the tile is the switch, a lit one opens its dimmer), the thermostat, the vacuum with its battery and last clean, scenes, doors and windows, recent changes, and the camera with close-ups cut from one picture, so a single webcam can watch the room, the window and the wall thermostat. Until Home Assistant is connected the page lists what is still to come and offers a preview on sample devices. Locks are shown but cannot be driven from here; the camera needs the full session, is never on the kiosk, and blurs with the privacy eye. A water, smoke or gas alarm is a critical attention item, a stuck vacuum a warning. Setup, including the Roborock and a USB webcam: [deploy/home-assistant](deploy/home-assistant/README.md). What is on the way and the close-ups live in `config/smarthome.yaml`; `MOCK_SMARTHOME` runs it on the sample home.
* **Chat** (`/chat`, full session only): talk to the local LLM that runs in the `ollama` container on this box. Replies stream in as the model writes them; Stop ends the reply and frees the CPU, and New chat clears the conversation (long chats make every reply slower on a CPU). The conversation is kept in this browser only (`fc.chat` in localStorage), never on the server. When Ollama has more than one model installed, a menu picks which one answers. Setup: `docker network create llm && docker network connect llm ollama` once, then `OLLAMA_URL=http://ollama:11434` and optionally `OLLAMA_MODEL` in `.env`, and rebuild. The kiosk cannot chat.
* **Trips** (Life section and Life page, above the globe; the Home trip tile and the coming-up list read it): the next planned trip with a countdown, the kind (work trip, weekend away, vacation), how you get there and home, the forecast at the destination for the days you are there (within a week of leaving), and a packing list seeded for the kind that you check off with one tap. Adding a trip is what switches the life mode on the first morning and back when you are home, with nothing on the calendar. The brief asks you to pack in the two days before (with what is left and the weather there) and, while away, says the day count and the way home. Places come from the same geocoder as the globe, so only a town and its coordinates are stored. A trip you already know about can be listed under `trips:` in `config/dashboard.yaml` (place, coordinates, dates, kind, how you get there and back, extra packing items); it is added once on the next start and from then on lives on the dashboard, so editing or deleting it there sticks.
- Spending plan and savings goals (Money page, and under Finances in the classic view): the month's budgets with what is left per line and in total, and Firefly's piggy banks as goals with this month's deposits and the total they hold. The plus on the card adds a goal straight into Firefly.
- Cash position (under Finances and on the Money page): the cards are paid from checking (`finance.checking_match`), never from savings (`finance.savings_match`). A card the bank feed imported as a plain asset account still counts as a card when its name matches `finance.card_match` or its balance is below zero. "After cards" is checking minus every card and may go negative; the next paycheck covers it and savings stays put. Mark a purchase as paid from savings with one click ("From Marcus" on any card purchase, or search for it in the cash card) and it moves to the savings column until the matching transfer out of savings shows up in Firefly. Spend figures are net of refunds and statement credits back onto a card. Firefly's own recurring transactions (paychecks, scheduled transfers) are listed with an on/off switch.
- Salary progression: every raise and offer as a row (start month, base, sign-on bonus, equity, stipend, age, note), the current yearly total with the housing stipend on top, the step up at each row, and the next one coming. Add, edit or delete from the Money page or the dashboard's money section.
- Hardware and network on the Systems page: a drawing of the desk as it stands (the rack with patch panel, switch and OptiPlex under monitor 1, the three monitors, keyboard, speakers, laptop and phone on the desk, the tower on the floor, the router at the wall jack), every part clickable, with a toggle to the wiring map. The map: the rack (patch panel, switch, OptiPlex, bottom shelf), the services on the box, the four monitors and what drives each, the tower, the USB-C adapter, the laptop and the phone on the tailnet, with lines colored by cable kind. Click a box for its details and what it is wired to; the OptiPlex shows containers running and services show their probe. Drawn from `config/homelab.yaml`, which is the place to add or move anything. Three views on one toggle: the drawing, four real photos (the rack, the desk, the corner, up close) with clickable hotspots, and the wiring map, all with pan, zoom, a PNG download and a full screen button that fills the whole monitor. Service boxes show their container's state, image and uptime, the switch and patch panel know what is on each port, containers the yaml does not name get chips of their own, and the kiosk monitor draws dark on its schedule.
* **Discover 5%** (under the cards, on both interfaces): the quarter's 5% categories from Discover's published calendar (`services/cashback.py`; `cashback.calendar` in `config/dashboard.yaml` adds a new year), how much of the $1,500 cap has gone on the Discover card in those categories this quarter and how much went on other cards instead, and an activation reminder: from the day Discover opens activation for a quarter (the first of the month before it) until the 14th of the quarter's last month, the attention strip and the brief ask you to activate, a warning in the last two weeks, until you press "I activated". Purchases match a category by Firefly category or budget name first, then by merchant text, so it is a guide, not Discover's statement. The brief adds "Use Discover for ..." in a quarter's first week and whenever those categories are going on other cards.
* **Recurring charges** (under Finances): every withdrawal in Firefly from the last year is clustered by merchant and cadence (weekly to yearly). The widget shows the monthly and yearly total, flags price increases, new subscriptions, charges routed through Apple or PayPal (split by amount), and subscriptions that stopped. A price increase also lands in the attention strip. Click the eye icon to ignore a charge that is not a subscription; transfers and deposits never count.
* Stale data: a widget whose source has not refreshed for three refresh intervals shows an amber "stale" badge but keeps showing the last good data. Cached data survives restarts.

## Development

The product version lives in `VERSION` at the repository root (one line, semver). The sidebar shows it beside "Life dashboard", and `GET /api/health` reports it, so `curl -s http://<box>:8088/api/health` says what is actually deployed. Every pull request bumps it before merge: minor for a feature or visible change, patch for a fix.

```
cd backend && uv sync && uv run python run.py          # API on :8000, serves frontend/dist if built
cd frontend && npm install && npm run dev               # Vite on :5173, proxies /api to :8000
cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy app   # lint, format, types
cd backend && uv run pytest                             # backend tests
cd frontend && npm run build && npm test                # typecheck, build, unit tests
scripts/test.sh                                         # everything, same as CI
scripts/e2e.sh                                          # browser check of the glance view against a mock backend (needs a build and Playwright)
```

Dependency audits: `cd backend && uv run --with pip-audit python -m pip_audit --skip-editable` and `cd frontend && npm audit`.

### Pipeline

* **Tier 1** (`.github/workflows/ci.yml`): on every push and pull request, in parallel: ruff format and lint, mypy strict, pytest with coverage, prettier, eslint, tsc, vitest with coverage, a trivy audit of both lockfiles (fails on high and critical), a gitleaks secret scan of the pushed commits, and a build of the production Docker image. Coverage reports are run artifacts.
* **Tier 2** (same file, `claude-review` job): after Tier 1 is green on a pull request, Claude reviews the diff with `.ci/prompts/diff-review.md` and posts inline comments. It is read only and advisory, so it never fails the run. Drafts, bot authors, forks, and docs or lockfile only diffs are skipped.
* **Tier 3** (`.github/workflows/audit.yml`): every Monday, or by hand from the Actions tab, Claude runs `.ci/prompts/full-audit.md` on an `audit/<date>` branch and opens a labeled pull request with its report, unless one is still open.

Secrets: `ANTHROPIC_API_KEY` (Tiers 2 and 3) and `AUDIT_PUSH_TOKEN` (Tier 3, a fine grained token with contents and pull requests write so the audit pull request triggers Tiers 1 and 2).

Regenerate fixtures with `python -m app.fixtures.generate_firefly`, `generate_weather`, `generate_lockin`, `generate_oura`, and `generate_withings` from `backend/`. Each fixture is anchored on a fixed date (`FIXTURE_ANCHOR` in its integration) and shifted to today at runtime so the mock dashboard always looks current.

## Future ideas (not built)

* Google Calendar OAuth write access for creating events from the dashboard. If built, publish the OAuth consent screen to Production; apps left in Testing lose their refresh tokens after 7 days, which silently breaks sync.
* Weather at calendar event time and location ("Rain likely at your 6 PM event").
* Push notifications (ntfy or Pushover) for attention items, especially benefits expiring in 7 days.
* Uptime history graphs per container.
* Jira (personal SCRUM board) widget.
* Monthly "credits captured vs annual fee" report.

## Benefit catalog sources (October 2026)

* Amex Platinum official page: https://www.americanexpress.com/us/credit-cards/platinum
* lululemon partnership terms: https://shop.lululemon.com/about/amex-platinum-partnership
* lululemon credit posting timing: https://travelupdate.com/amex-platinum-card-how-soon-does-the-lululemon-credit-post-in-2026/
* lululemon gift card change: https://doctorofcredit.com/reports-lululemon-gift-cards-no-longer-trigger-american-express-platinum-statement-crediy
* Refund clawback behavior: https://thepointsparty.com/articles/amex-platinum-lululemon-credit-guide
* Saks retirement and 2026 changes: https://upgradedpoints.com/credit-cards/reviews/american-express-platinum-card/benefits/ and https://thriftytraveler.com/news/credit-card/amex-platinum-drops-saks-credit/
* Platinum credit list and resets: https://cardstack.money/articles/credit-card-reviews/amex-platinum-credits-list-2026
* Gold 60th anniversary changes: https://awardwallet.com/news/credit-cards/american-express-gold-card-refresh-2026/ and https://www.businesstraveller.com/news/american-express-gold-60/
