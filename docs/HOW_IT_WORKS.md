# How FrankensteinCentral works

This page explains each box on [the map in the README](../README.md#how-it-works), one at a time. In most diagrams, **click a box to open the code behind it**. The small triangles marked "More detail" open tables.

**On this page:** [Follow one number](#the-life-of-one-number) · [Data sources](#where-the-data-comes-from) · [The thinking](#the-thinking) · [Life mode](#life-mode) · [The front door](#the-front-door) · [Screens](#the-screens) · [Timed jobs](#timed-jobs) · [When something breaks](#when-something-breaks) · [Containers](#the-containers) · [How an update ships](#how-an-update-ships) · [Where to look in the code](#where-to-look-in-the-code)

## The life of one number

How "left to spend" gets from your bank to the screen. Almost every card works the same way. Simple ones, like Plex, skip the thinking step.

```mermaid
sequenceDiagram
    autonumber
    participant Bank as 🌐 Bank data
    participant Save as 💾 Saved copy
    participant Think as 🧠 Thinking
    participant Page as 🖥️ Browser

    Note over Bank,Save: Every 10 minutes
    Save->>Bank: Anything new?
    Bank-->>Save: Transactions, bills

    Note over Save,Page: When you open the page
    Page->>Think: Show finances
    Think->>Save: What do we know?
    Save-->>Think: Last good answer
    Think->>Think: Do the math
    Think-->>Page: Left to spend, and its age
```

Collecting and showing are separate. Pages open quickly because the answer is already saved, and a slow or broken service cannot hold up the page.

<details>
<summary><b>More detail:</b> the few things that skip the saved copy</summary>

These happen only when you ask for them:

| Action | Where it goes |
|-|-|
| Chat | Straight to the local model, and the reply streams back as it is written |
| Plex posters | Fetched through the dashboard, so the Plex token stays on the server |
| Searching for a city on the globe | Open-Meteo's place lookup |
| "Sync now" on Finances | The Firefly importer, then the bank data is read again 90 seconds later |
| Pressing a light, the thermostat or the vacuum | Home Assistant, only for devices the Smart home page shows |
| Pressing play, or music starting on schedule | Home Assistant, which tells Spotify ([`music.py`](../backend/app/services/music.py)); near bedtime also `data/kiosk-screen`, to wake the monitor |
| The camera picture | Fetched through the dashboard every 2 seconds while you watch, never saved |
| Restarting a container | Docker, only if restarts are turned on (they are off by default) |
| Connecting Oura or Withings | Their sign-in page, once |

Your tasks, the bucket list, places visited, settings and benefit corrections are yours rather than a service's, so they live in the dashboard's own database.

</details>

[Back to the map](../README.md#how-it-works)

## Where the data comes from

Thirteen sources, each with its own timer. If one breaks, the other twelve carry on.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 320}}}%%
flowchart TB
    subgraph MONEYG["Money"]
        direction TB
        firefly["💰 Firefly III<br/>every 10 min"]:::source
    end
    subgraph DAYG["Your day"]
        direction TB
        calendar["📅 Calendar<br/>every 5 min"]:::source
        weather["⛅ Weather<br/>every 5 min"]:::source
        subway["🚇 Subway<br/>every 1 min"]:::source
        transit["🚆 NJ Transit<br/>every 2 min"]:::source
        calendar ~~~ weather ~~~ subway ~~~ transit
    end
    subgraph BODYG["Body"]
        direction TB
        lockin["🏋️ Lock-In<br/>every 5 min"]:::source
        oura["💍 Oura ring<br/>every 10 min"]:::source
        withings["⚖️ Withings scale<br/>every 10 min"]:::source
        lockin ~~~ oura ~~~ withings
    end
    subgraph HOMEG["Home and server"]
        direction TB
        plex["🎬 Plex<br/>every 30 sec"]:::source
        docker["📦 Docker<br/>every 15 sec"]:::source
        vault["🔑 Vaultwarden<br/>every 1 min"]:::source
        probes["🩺 Health checks<br/>every 1 min"]:::source
        smarthome["💡 Home Assistant<br/>every 15 sec"]:::source
        plex ~~~ docker ~~~ vault ~~~ probes ~~~ smarthome
    end
    CACHE[("💾 Saved copy")]:::store
    MONEYG --> CACHE
    DAYG --> CACHE
    BODYG --> CACHE
    HOMEG --> CACHE
    classDef source fill:#1d4ed8,stroke:#93c5fd,color:#ffffff
    classDef store fill:#92400e,stroke:#fcd34d,color:#ffffff
    click firefly href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/integrations/firefly.py" "Open firefly.py" _blank
    click calendar href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/integrations/calendar_ics.py" "Open calendar_ics.py" _blank
    click weather href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/integrations/weather.py" "Open weather.py" _blank
    click subway href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/integrations/mta.py" "Open mta.py" _blank
    click transit href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/integrations/njtransit.py" "Open njtransit.py" _blank
    click lockin href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/integrations/lockin.py" "Open lockin.py" _blank
    click oura href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/integrations/oura.py" "Open oura.py" _blank
    click withings href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/integrations/withings.py" "Open withings.py" _blank
    click plex href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/integrations/plex.py" "Open plex.py" _blank
    click docker href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/integrations/docker_proxy.py" "Open docker_proxy.py" _blank
    click vault href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/integrations/vaultwarden.py" "Open vaultwarden.py" _blank
    click probes href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/integrations/probes.py" "Open probes.py" _blank
    click smarthome href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/integrations/home_assistant.py" "Open home_assistant.py" _blank
    click CACHE href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/cache.py" "Open cache.py" _blank
```

<details>
<summary><b>More detail:</b> what each source feeds</summary>

| Service | Asked every | What uses it | Code |
|-|-|-|-|
| Firefly III, bank and cards | 10 minutes | Finances, Cards, Benefits, Recurring charges, alerts, brief | [`firefly.py`](../backend/app/integrations/firefly.py) |
| Google Calendar | 5 minutes | Calendar, life mode, alerts, brief | [`calendar_ics.py`](../backend/app/integrations/calendar_ics.py) |
| Open-Meteo and National Weather Service | 5 minutes (the forecast itself every 15) | Weather, alerts, brief | [`weather.py`](../backend/app/integrations/weather.py) |
| MTA subway | 1 minute | Subway, alerts, brief | [`mta.py`](../backend/app/integrations/mta.py) |
| NJ Transit | 2 minutes | Train board on the glance view and the new interface, brief | [`njtransit.py`](../backend/app/integrations/njtransit.py) |
| Lock-In, workouts | 5 minutes | Training, Fitness, alerts, brief, and it sharpens the Oura and scale readings | [`lockin.py`](../backend/app/integrations/lockin.py) |
| Oura ring | 10 minutes | Oura, "Lift today?", alerts, brief | [`oura.py`](../backend/app/integrations/oura.py) |
| Withings scale | 10 minutes | Scale, alerts | [`withings.py`](../backend/app/integrations/withings.py) |
| Plex | 30 seconds | Plex | [`plex.py`](../backend/app/integrations/plex.py) |
| Docker | 15 seconds | Containers, alerts | [`docker_proxy.py`](../backend/app/integrations/docker_proxy.py) |
| Vaultwarden | 1 minute | Vault, alerts | [`vaultwarden.py`](../backend/app/integrations/vaultwarden.py) |
| Home Assistant | 15 seconds | Smart home, alerts | [`home_assistant.py`](../backend/app/integrations/home_assistant.py) |
| Health checks | 1 minute | Service health | [`probes.py`](../backend/app/integrations/probes.py) |

Every source follows [one shared pattern](../backend/app/integrations/base.py), and each has made-up sample data so the whole dashboard can run without real accounts (`MOCK_MODE=true`). The addresses and keys go in `.env`: see [Setup](../README.md#setup).

</details>

[Back to the map](../README.md#how-it-works)

## The thinking

Raw data goes in on the left. Alerts and advice come out on the right.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 320}}}%%
flowchart LR
    BANK[("💰 Bank data")]:::store
    FIT[("🏋️ Workouts")]:::store
    RING[("💍 Ring")]:::store
    SCALE[("⚖️ Scale")]:::store
    REST[("📅 Calendar, weather,<br/>trains, server")]:::store

    FIN["💵 Finance summary<br/>left to spend, bills, budgets"]:::work
    BEN["💳 Benefits engine<br/>credits and what is left"]:::work
    REC["🔁 Recurring charges<br/>finds subscriptions"]:::work
    FITC["💪 Fitness<br/>weight, volume, records"]:::work
    BODY["🌙 Lift today?<br/>and health signals"]:::work
    SCALEC["📉 Scale readings<br/>pace, fat or lean"]:::work

    ATT["🚨 <b>Alerts</b><br/>things that need attention"]:::bad
    BRIEF["☀️ <b>The daily brief</b><br/>at most three things to do"]:::screen

    BANK --> FIN & BEN & REC
    FIT --> FITC & BODY & SCALEC
    RING --> BODY
    SCALE --> SCALEC
    FIN & BEN & REC & BODY & SCALEC --> ATT
    REST --> ATT
    FIN & BEN & BODY --> BRIEF
    REST --> BRIEF
    ATT --> BRIEF
    classDef work fill:#6d28d9,stroke:#c4b5fd,color:#ffffff
    classDef store fill:#92400e,stroke:#fcd34d,color:#ffffff
    classDef screen fill:#166534,stroke:#86efac,color:#ffffff
    classDef bad fill:#991b1b,stroke:#fca5a5,color:#ffffff
    click FIN href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/services/finance.py" "Open finance.py" _blank
    click BEN href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/services/benefits/engine.py" "Open the benefits engine" _blank
    click REC href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/services/recurring.py" "Open recurring.py" _blank
    click FITC href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/services/fitness/build.py" "Open the fitness code" _blank
    click BODY href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/services/body.py" "Open body.py" _blank
    click SCALEC href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/services/scale.py" "Open scale.py" _blank
    click ATT href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/services/attention.py" "Open attention.py" _blank
    click BRIEF href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/services/brief/rules.py" "Open the brief's rules" _blank
```

Nothing here contacts an outside service: it all works from the saved copies. The brief also reads the current life mode.

<details>
<summary><b>More detail:</b> examples of what each part decides</summary>

| Part | Example of what it says |
|-|-|
| Finance summary | How much is left to spend this month, and which bills are due |
| Benefits engine | This month's dining credit came back, so mark it used |
| Recurring charges | A subscription went up in price |
| Fitness | Your trend weight, weekly sets per muscle, and stalled lifts |
| Lift today? | Go light today: readiness is low compared with your own week |
| Scale readings | Whether the weight that moved was fat or lean |
| Alerts | A container stopped, or a benefit expires soon |
| Daily brief | "Wear the heavy coat", or the latest train that still makes your first meeting |

</details>

[Back to the map](../README.md#how-it-works)

## Life mode

The dashboard keeps one current mode and adjusts to it. It asks these questions in order, and the first yes wins.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 320}}}%%
flowchart TB
    Q1(["1. Picked by hand?"]):::ops
    Q2(["2. Tagged calendar event?"]):::ops
    Q3(["3. Phone at a known place?"]):::ops
    Q4(["4. Weekday schedule?"]):::ops
    M["🧭 <b>The current mode</b>"]:::work
    H["🏠 Otherwise, Home"]:::work
    T["📋 Reactions table<br/>one row per mode"]:::store
    A["Which cards<br/>show first"]:::screen
    B["How loud<br/>alerts are"]:::screen
    C["What the brief<br/>leads with"]:::screen

    Q1 -->|"no"| Q2 -->|"no"| Q3 -->|"no"| Q4 -->|"no"| H
    Q1 -->|"yes"| M
    Q2 -->|"yes"| M
    Q3 -->|"yes"| M
    Q4 -->|"yes"| M
    H --> M
    M --> T
    T --> A & B & C
    classDef work fill:#6d28d9,stroke:#c4b5fd,color:#ffffff
    classDef store fill:#92400e,stroke:#fcd34d,color:#ffffff
    classDef screen fill:#166534,stroke:#86efac,color:#ffffff
    classDef ops fill:#334155,stroke:#cbd5e1,color:#ffffff
    click Q1 href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/services/modes/engine.py" "Open the decision" _blank
    click Q2 href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/services/modes/calendar_tags.py" "Open the calendar tags" _blank
    click Q3 href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/routes/location.py" "Open the phone's endpoint" _blank
    click Q4 href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/services/modes/settings.py" "Open the schedule settings" _blank
    click M href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/services/modes/manager.py" "Open the manager" _blank
    click T href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/services/modes/reactions.py" "Open the reactions table" _blank
```

The seven modes are Home, Office, Work from home, Work travel, Weekend away, Vacation and Sick. Sick is only ever set by hand. The mode is checked again every five minutes, and right away when the calendar refreshes or the phone reports a place.

[Back to the map](../README.md#how-it-works)

## The front door

Every request is checked before it gets an answer.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 320}}}%%
flowchart LR
    YOU["👤 You<br/>with the password"]:::screen
    WALL["🖥️ Wall monitor<br/>with the kiosk token"]:::screen
    PHONE["📱 Phone shortcut<br/>with the location token"]:::screen
    STR["🚫 Anyone else"]:::bad

    ALL["<b>Everything</b><br/>view, edit, chat, settings"]:::work
    READ["<b>View</b>, plus move tasks, check off the<br/>bucket list, and dim the screen"]:::work
    LOC["<b>Only</b> report arriving at<br/>or leaving a named place"]:::work
    LOGIN["Sign-in page"]:::ops

    YOU --> ALL
    WALL --> READ
    PHONE --> LOC
    STR --> LOGIN
    classDef work fill:#6d28d9,stroke:#c4b5fd,color:#ffffff
    classDef screen fill:#166534,stroke:#86efac,color:#ffffff
    classDef ops fill:#334155,stroke:#cbd5e1,color:#ffffff
    classDef bad fill:#991b1b,stroke:#fca5a5,color:#ffffff
    click ALL href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/auth.py" "Open auth.py" _blank
    click READ href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/auth.py" "Open auth.py" _blank
    click LOC href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/routes/location.py" "Open location.py" _blank
    click LOGIN href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/pages/Login.tsx" "Open the sign-in page" _blank
```

Passwords and keys for outside services stay on the server and are removed from its logs. The phone sends only a place name such as "home", never coordinates.

[Back to the map](../README.md#how-it-works)

## The screens

The main dashboard is one page with five sections.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 320}}}%%
flowchart TB
    DASH["🖥️ <b>The dashboard</b>"]:::screen
    subgraph TODAY["☀️ Today"]
        direction TB
        WBrief["Brief"]:::ops
        WAttention["Attention"]:::ops
        WTasks["Tasks"]:::ops
        WCalendar["Calendar"]:::ops
        WWeather["Weather"]:::ops
        WSubway["Subway"]:::ops
        WBrief ~~~ WAttention ~~~ WTasks ~~~ WCalendar ~~~ WWeather ~~~ WSubway
    end
    DASH --> TODAY
    subgraph MONEY["💵 Money"]
        direction TB
        WFinance["Finances"]:::ops
        WRecurring["Recurring"]:::ops
        WCards["Cards"]:::ops
        WBenefits["Benefits"]:::ops
        WFinance ~~~ WRecurring ~~~ WCards ~~~ WBenefits
    end
    DASH --> MONEY
    subgraph BODY["💪 Body"]
        direction TB
        WTraining["Training"]:::ops
        WFitness["Fitness"]:::ops
        WOura["Oura"]:::ops
        WWithings["Scale"]:::ops
        WTraining ~~~ WFitness ~~~ WOura ~~~ WWithings
    end
    DASH --> BODY
    subgraph LIFE["🧭 Life"]
        direction TB
        WGlobe["Places globe"]:::ops
        WPlex["Plex"]:::ops
        WBucket["Bucket list"]:::ops
        WGlobe ~~~ WPlex ~~~ WBucket
    end
    DASH --> LIFE
    subgraph HOME["🏠 Home"]
        direction TB
        WContainers["Containers"]:::ops
        WVault["Vault"]:::ops
        WServiceHealth["Service health"]:::ops
        WContainers ~~~ WVault ~~~ WServiceHealth
    end
    DASH --> HOME
    classDef screen fill:#166534,stroke:#86efac,color:#ffffff
    classDef ops fill:#334155,stroke:#cbd5e1,color:#ffffff
    click DASH href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/pages/Dashboard.tsx" "Open Dashboard.tsx" _blank
    click WBrief href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Brief.tsx" "Open Brief.tsx" _blank
    click WAttention href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Attention.tsx" "Open Attention.tsx" _blank
    click WTasks href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Tasks.tsx" "Open Tasks.tsx" _blank
    click WCalendar href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Calendar.tsx" "Open Calendar.tsx" _blank
    click WWeather href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Weather.tsx" "Open Weather.tsx" _blank
    click WSubway href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Subway.tsx" "Open Subway.tsx" _blank
    click WFinance href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Finance.tsx" "Open Finance.tsx" _blank
    click WRecurring href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Recurring.tsx" "Open Recurring.tsx" _blank
    click WCards href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Cards.tsx" "Open Cards.tsx" _blank
    click WBenefits href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Benefits.tsx" "Open Benefits.tsx" _blank
    click WTraining href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Training.tsx" "Open Training.tsx" _blank
    click WFitness href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Fitness.tsx" "Open Fitness.tsx" _blank
    click WOura href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Oura.tsx" "Open Oura.tsx" _blank
    click WWithings href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Withings.tsx" "Open Withings.tsx" _blank
    click WGlobe href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Globe.tsx" "Open Globe.tsx" _blank
    click WPlex href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Plex.tsx" "Open Plex.tsx" _blank
    click WBucket href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Bucket.tsx" "Open Bucket.tsx" _blank
    click WContainers href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Containers.tsx" "Open Containers.tsx" _blank
    click WVault href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/Vault.tsx" "Open Vault.tsx" _blank
    click WServiceHealth href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/frontend/src/widgets/ServiceHealth.tsx" "Open ServiceHealth.tsx" _blank
```

<details>
<summary><b>More detail:</b> the other screens</summary>

| Screen | Address | What it is for |
|-|-|-|
| [Glance](../frontend/src/pages/Glance.tsx) | `/glance` | One screen with no scrolling |
| [Kiosk](../frontend/src/pages/Kiosk.tsx) | `/kiosk` | Glance for the wall monitor, view only |
| [Benefits](../frontend/src/pages/Benefits.tsx) | `/benefits` | Every card credit, with proof |
| [Fitness](../frontend/src/pages/Fitness.tsx) | `/fitness` | Weight, volume, records and stalls |
| [Character](../frontend/src/pages/Character.tsx) | `/character` | Quests and the month's boss, gear, progress and the story so far (tabs in `pages/character/`, engine in `services/adventure.py`, `loot.py`, `avatar.py`, `climb.py`, `saga.py`, `letters.py`, `years.py`) |
| [Sunday reset](../frontend/src/pages/Weekly.tsx) | `/week` | The week in a minute, then one decision |
| [Smart home](../frontend/src/pages/SmartHome.tsx) | `/smart-home` | Lights, thermostat, vacuum and camera through Home Assistant |
| [Modes](../frontend/src/pages/Modes.tsx) | `/modes` | Life mode rules, history and a simulator |
| [Chat](../frontend/src/pages/Chat.tsx) | `/chat` | Talk to the local model |
| [Settings](../frontend/src/pages/Settings.tsx) | `/settings` | Connections, preferences and service status |
| [New interface](../frontend/src/ui/Shell.tsx) | add `?ui=new` | A redesign using the same data: Home, Money, Health, Life, Systems, and a `/wall` display |

</details>

[Back to the map](../README.md#how-it-works)

## Timed jobs

These run by themselves. The times are the defaults, in New York time.

| When | What happens | Runs only if | Code |
|-|-|-|-|
| Every 15 seconds to 10 minutes | Each source is refreshed | the source is set up | [`scheduler.py`](../backend/app/scheduler.py) |
| Every 5 minutes | Life mode is checked | always | [`manager.py`](../backend/app/services/modes/manager.py) |
| 6:10 AM | The bank import is started | the Firefly importer is set up | [`state.py`](../backend/app/state.py) |
| 7:00 AM | The brief is sent to your phone | a notification topic is set | [`push.py`](../backend/app/services/push.py) |
| Sundays at 6:00 PM | A reminder to pick the week's decision is sent to your phone | a notification topic is set and nothing is decided yet | [`progress.py`](../backend/app/services/progress.py) |
| 9:00 AM, the day before month end | Savings interest is added to Firefly | a savings account is named | [`interest.py`](../backend/app/integrations/interest.py) |
| 5 minutes before the monitor wakes | The server installs the newest version | the deploy timer is installed | [`frankenstein-deploy`](../deploy/autodeploy/frankenstein-deploy) |
| 11:00 PM and 7:00 AM | The wall monitor turns off and on | the kiosk is installed | [`deploy/kiosk`](../deploy/kiosk) |

[Back to the map](../README.md#how-it-works)

## When something breaks

Each source is always in one of four states, and its card tells you which.

```mermaid
stateDiagram-v2
    [*] --> Off: no address or key set
    [*] --> Good: first answer arrives
    Good --> Partial: only some of it loads
    Partial --> Good: next try works
    Good --> Failing: no answer
    Partial --> Failing: no answer
    Failing --> Good: next try works
    Failing --> Failing: retry, waiting longer each time

    Off: ⚪ Off
    Off: the card says how to set it up
    Good: 🟢 Good
    Good: normal card
    Partial: 🟡 Partial
    Partial: shows what did load
    Failing: 🔴 Failing
    Failing: keeps the last good answer and says why
```

A card also gets a **stale** badge when its data is more than three refreshes old. The last good answer is stored in the database, so it survives a restart. Retries wait at most about 10 minutes.

**To see what is wrong,** open Settings: it lists every source with its last success and last error.

[Back to the map](../README.md#how-it-works)

## The containers

What runs on your server, and what talks to what.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 320}}}%%
flowchart TB
    BR["🖥️ Browser<br/>at home or over Tailscale"]:::screen
    NET["🌐 Outside services<br/>calendar, weather, trains"]:::source
    subgraph BOX["Your server"]
        APP["📦 <b>frankenstein-central</b><br/>pages and API together"]:::work
        STORE[("💾 data folder<br/>database")]:::store
        CONF[("📝 config folder<br/>and .env")]:::store
        PROXY["🛡️ <b>socket-proxy</b><br/>the guard"]:::ops
        DOCK["🐳 Docker"]:::ops
        LOCK["🏋️ Lock-In<br/>and 💬 Ollama"]:::source
    end
    BR <-->|"port 8088"| APP
    NET <-->|"asks, on a timer"| APP
    APP <--> STORE
    CONF --> APP
    APP --> LOCK
    APP --> PROXY --> DOCK
    classDef source fill:#1d4ed8,stroke:#93c5fd,color:#ffffff
    classDef work fill:#6d28d9,stroke:#c4b5fd,color:#ffffff
    classDef store fill:#92400e,stroke:#fcd34d,color:#ffffff
    classDef screen fill:#166534,stroke:#86efac,color:#ffffff
    classDef ops fill:#334155,stroke:#cbd5e1,color:#ffffff
    click APP href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/Dockerfile" "Open the Dockerfile" _blank
    click PROXY href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/docker-compose.yml" "Open docker-compose.yml" _blank
    click STORE href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/backend/app/db.py" "Open the database tables" _blank
    click CONF href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/config/dashboard.yaml" "Open dashboard.yaml" _blank
    click LOCK href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/docker-compose.yml" "See how they are joined" _blank
```

The dashboard never touches Docker directly. It goes through a small guard container that can only read, unless you turn restarts on.

[Back to the map](../README.md#how-it-works)

## How an update ships

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 320}}}%%
flowchart TB
    PR["✏️ Pull request"]:::source
    CI["🧪 Checks"]:::ops
    MAIN["✅ main"]:::work
    BOX["🏠 Server<br/>rebuilds"]:::work
    SEE["🖥️ New version<br/>in the sidebar"]:::screen
    PR --> CI
    CI -->|"fail: fix it"| PR
    CI -->|"pass, then merge"| MAIN
    MAIN -->|"each morning, or by hand"| BOX --> SEE
    classDef source fill:#1d4ed8,stroke:#93c5fd,color:#ffffff
    classDef work fill:#6d28d9,stroke:#c4b5fd,color:#ffffff
    classDef screen fill:#166534,stroke:#86efac,color:#ffffff
    classDef ops fill:#334155,stroke:#cbd5e1,color:#ffffff
    click CI href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/.github/workflows/ci.yml" "Open the checks" _blank
    click BOX href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/deploy/autodeploy/frankenstein-deploy" "Open the deploy script" _blank
    click MAIN href "https://github.com/anthonydagostino/FrankensteinCentralV2/blob/main/VERSION" "Open VERSION" _blank
```

The checks are tests, types, formatting, a search for leaked secrets and known vulnerabilities, and a trial build of the container.

[Back to the map](../README.md#how-it-works)

## Where to look in the code

| I want to change | Start here |
|-|-|
| My locations, cards, links or health checks | [`config/dashboard.yaml`](../config/dashboard.yaml) |
| Smart home devices still to come, camera close-ups | [`config/smarthome.yaml`](../config/smarthome.yaml) |
| The music speaker's name, whether it needs the monitor awake | [`config/smarthome.yaml`](../config/smarthome.yaml) (`music`) |
| The list of card benefits | [`config/benefits.yaml`](../config/benefits.yaml) |
| An address or key for a service | `.env` on the server ([example](../.env.example)) |
| How a service is read | [`backend/app/integrations`](../backend/app/integrations) |
| A calculation or an alert | [`backend/app/services`](../backend/app/services) |
| What earns XP, and how much | [`xp.py`](../backend/app/services/xp.py) |
| What the brief says | [`brief/rules.py`](../backend/app/services/brief/rules.py) |
| What the browser can ask for | [`backend/app/routes`](../backend/app/routes) |
| How a card looks | [`frontend/src/widgets`](../frontend/src/widgets) |
| How often a page asks for news | [`frontend/src/api/hooks.ts`](../frontend/src/api/hooks.ts) |
| What starts when the server starts | [`main.py`](../backend/app/main.py) |

[Back to the map](../README.md#how-it-works)
