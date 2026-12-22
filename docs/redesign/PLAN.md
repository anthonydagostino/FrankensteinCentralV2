# Interface redesign: layouts and plan

Status: all six phases shipped in version 2.9.0 behind the `?ui=new` toggle. Known gaps are listed at the end.

## Phone layout (390px, one column)

```
+------------------------------------------+
| [F]  FrankensteinCentral        [Office] |  <- 44px bar: brand, life mode badge (tap = override)
+------------------------------------------+
| DAY LINE (sky gradient, radius 24)       |
|  6a   8a   10a  12p  2p   4p   6p   8p   |  <- now to +6h visible, scrolls to the full day
|  . . [run] . [standup] . . | . [gym] . . |  <- events, workouts, leave-by marks; past ones recede
|                          ^ now           |
|------------------------------------------|
| Leave in 18 minutes for the 9:30 standup |  <- next-up sentence, 30px, on a solid surface
| Take the 8:48 from Union, track 2        |  <- 16px, one line of why
+------------------------------------------+
| Needs you (2)                            |
| ! pihole stopped 40 min ago   [Restart]  |  <- urgent: red icon + word, one action
| ! Tautulli unhealthy 2 h      [Open]     |
+------------------------------------------+
| Today                                    |
| +------------------+ +------------------+|
| | Safe to spend    | | Workout          ||  <- two compact tiles side by side
| | $566             | | Go light: Legs A ||     28px answer, 13px context
| | $81 a day to Sun | | readiness 61     ||
| +------------------+ +------------------+|
| +---------------------------------------+|
| | Weather                               ||
| | Bring a warm jacket at 6:30           ||  <- the action first
| | 58° overcast, 61° at 3 PM, rain Wed   ||
| +---------------------------------------+|
| +------------------+ +------------------+|
| | Weight           | | Sleep            ||
| | Up 1.4 lb / wk   | | 6 h 25 min       ||
| | trend 155.4 lb   | | readiness 61     ||
| +------------------+ +------------------+|
+------------------------------------------+
| Coming up                                |
| Rent  $1,850  in 12 days                 |  <- bills, credits, trips: one list, sorted by date
| $300 hotel credit expires in 9 days      |
| Lisbon  Jan 15  in 24 days               |
+------------------------------------------+
| Systems: 7 running, 1 stopped  >         |  <- one line; expands only when something is wrong
+------------------------------------------+
| [Home] [Money] [Health] [Life] [More]    |  <- bottom nav, 5 labeled, 44px targets, safe area
+------------------------------------------+
```

The bar, the day line, the next-up sentence, Needs you and the bottom nav never move. Life modes reorder only the Today and Coming up tiles.

## Desktop layout (1440px, 12 columns, max width 1440)

```
+-----------------------------------------------------------------------------------------+
| [F] FrankensteinCentral   Home  Money  Health  Life  Systems      [Office] [⌘K] [eye]   |
+-----------------------------------------------------------------------------------------+
| DAY LINE, full day 5a to 11p, 12 columns wide, radius 24                                |
|  5a  6a  7a  8a  9a  10a  11a  12p  1p  2p  3p  4p  5p  6p  7p  8p  9p  10p  11p        |
|  . . [run] [leave] [standup]  [1:1] . . . . . . . [gym] . . . . [dinner] . . .          |
|                    ^ now                                                                |
|  Leave in 18 minutes for the 9:30 standup   (40px)   Take the 8:48 from Union, track 2  |
+-----------------------------------------------------------------------------------------+
| Needs you (2)                               (cols 1 to 12, one row, three items max)    |
| [! pihole stopped 40 min ago  Restart] [! Tautulli unhealthy 2 h  Open] [all clear …]   |
+-----------------------------------------------------------------------------------------+
| Today                                                                                   |
| +-----------------------+ +-----------------------+ +---------------------------------+ |
| | Safe to spend  (4)    | | Workout        (4)    | | Weather                  (4)    | |
| | $566                  | | Go light: Legs A      | | Bring a warm jacket at 6:30     | |
| | $81 a day until Sun   | | readiness 61, 6h25    | | 58° overcast  61° at 3 PM       | |
| | [bar: spent vs budget]| | [week squares]        | | [hourly bars]                   | |
| +-----------------------+ +-----------------------+ +---------------------------------+ |
| +-----------------------+ +-----------------------+ +---------------------------------+ |
| | Weight         (4)    | | Trains         (4)    | | Coming up                (4)    | |
| | Up 1.4 lb this week   | | 8:48 Union  on time   | | Rent $1,850      in 12 days     | |
| | [30 day trend line]   | | 9:21 Union  6 late    | | $300 hotel credit  9 days       | |
| |                       | | 2/3 delayed downtown  | | Lisbon            in 24 days    | |
| +-----------------------+ +-----------------------+ +---------------------------------+ |
+-----------------------------------------------------------------------------------------+
| Systems: 7 running, 1 stopped, 1 unhealthy. Vault backup 6 h ago.           [Details]   |
+-----------------------------------------------------------------------------------------+
```

Column spans say importance: the day line and Needs you span 12; the six Today tiles are 4 each; when the mode is WORK_TRAVEL or VACATION the Trip tile takes 8 and Trains leaves. Nothing on Home is narrower than 4 columns. Everything else (calendar list, forecast, budgets, bills, transactions, containers, Plex, globe, bucket list) lives on the four detail pages.

## Wall layout (1920px, read only, replaces Glance)

```
+-----------------------------------------------------------------------------------------+
|  8:52 AM   Tuesday, December 22                                     58° overcast        |  (72px clock)
|  DAY LINE, full day, 160px tall, event labels at 24px                                   |
|  Leave in 18 minutes for the 9:30 standup                           (56px)              |
+--------------------------------+--------------------------------+-----------------------+
|  Needs you                     |  Safe to spend                 |  Workout              |
|  pihole stopped 40 min ago     |  $566                          |  Go light: Legs A     |
|  Tautulli unhealthy            |  $81 a day until Sunday        |  readiness 61         |
|  (40px, two lines max)         |  (64px answer)                 |  (40px)               |
+--------------------------------+--------------------------------+-----------------------+
|  Next trains  8:48 on time  9:21 6 min late   |   Coming up  Rent in 12 d, Lisbon in 24 d |
+-----------------------------------------------------------------------------------------+
```

Seven things, nothing under 24px, no charts but the day line. Life modes swap the Workout tile for Trip while traveling.

## Navigation and detail pages

- Bottom nav on the phone, top nav on desktop, the same five: Home, Money, Health, Life, Systems. "More" on the phone holds Modes, Benefits, Settings, Chat.
- Money: safe to spend, budgets, bills, accounts, cards and fee offset, recurring charges, transactions, credits (links to the existing Benefits page).
- Health: workout and the week, Oura sleep and readiness with the 14 day chart, weight trend (the existing Fitness tabs fold in here), scale composition.
- Life: calendar list for the week, weather forecast, trips and places (globe), Plex, bucket list.
- Systems: every container with restart, Vaultwarden, service health, the kiosk and deploy status.
- Tapping a Home tile opens its page scrolled to that section.
- Command or Control K on desktop: jump to a page, a tile, set the mode, toggle privacy, open the wall view.

## The toggle

A `ui` setting stored in localStorage (`fc.ui = "new" | "classic"`), switched from a row in Settings and from `?ui=new` or `?ui=classic` on any URL. The new interface lives in `frontend/src/ui/` with its own routes mounted by `App.tsx`; the classic one is untouched, so switching back is instant and nothing is deleted. The backend does not change.

## Tokens, fonts, themes (phase 2)

- Tokens as CSS variables on `:root` with `[data-theme="light"]`, `[data-theme="dark"]` and the automatic case via `prefers-color-scheme`. Tailwind reads them (`bg-surface`, `text-schedule`), so no component holds a raw value. The exact values are the ones you gave.
- Atkinson Hyperlegible Next, variable weight, from `@fontsource-variable/atkinson-hyperlegible-next` 5.3.1 (OFL 1.1, verified on npm), self-hosted by the build; fallback `system-ui`. Tabular figures on.
- Type scale 13 / 16 / 20 / 28 / 40 (30 on the phone). Spacing 4 to 48. Radius 8 / 16 / 24. Shadows on menus and dialogs only.
- A preview page at `/ui/preview` (new UI only) renders every component in loading, empty, normal, warning, urgent, stale, offline and error, in both themes, so each phase can be checked by eye and by the automated accessibility run.
- Accessibility runs use `axe-core` through Playwright (a dev dependency of about 500 KB, no runtime cost). I will add it unless you say no.

## Phases and what you approve at each stop

1. This audit and plan.
2. Tokens, font, themes, preview page. Stop with light and dark screenshots of the preview.
3. Home on the phone with real (mock) data: day line, next-up sentence, Needs you, Today, Coming up, Systems line, bottom nav. Stop with before and after at 390 in both themes and in calm, busy, empty and broken states.
4. Home on desktop at 1440 and 1920.
5. Navigation, the four detail pages, the command menu.
6. The wall layout, accessibility and performance polish (globe and charts loaded after the main content, reserved tile heights, 200 percent zoom check).

Each visual phase ends with the self-review in the brief: new screenshots in both themes and four data states, the three questions answered from the screenshots alone, a grayscale pass, five fixes, one removal, tests and the axe run. Nothing is committed until you approve the phase.

## Choices I made that you may want to change

- Protein is left out of the Health tile (no data source). Say the word and I will add a manual daily entry in a later phase.
- The Trip tile exists only while the calendar has a flight or a tagged trip; bookings and tasks show a setup line.
- The glass header, the smoke backdrop and the page-load fades go. The privacy blur stays (it is a reveal, not decoration).
- The Globe moves to the Life page and loads only there.
- The existing Glance and Kiosk routes keep working under the classic UI until the wall layout ships in phase 6; then the kiosk cookie flow opens the new wall view.

## Known gaps after 2.9.0

- Benefits, Fitness, Modes, Chat and Settings still use the classic styling, hosted in a dark island inside the new shell.
- The wall view is a layout, not yet wired to the kiosk cookie flow: `/kiosk` still opens the classic glance view.
- Life modes hide tiles on the new Home but do not yet reorder them.
- No protein or trip bookings until a data source exists.

