# Interface redesign: phase 1 audit

Taken at commit 0a615a8 (version 2.8.1) in mock mode, December 22 2026, 12:44 AM New York. Screenshots live in the session scratchpad; the four above-the-fold shots were sent with this audit.

## Stack and styling

- React 18, Vite, TypeScript, Tailwind 3.4 with a custom `ink` grey scale and one silver `accent`; Inter loaded from the system (not shipped). Recharts for charts, lucide-react icons, react-globe.gl and three for the globe, TanStack Query for data, react-router 7.
- Styling is Tailwind utility classes inline in components. The only shared chrome is `components/Card.tsx` (header with status dot, icon, title, footer with freshness) and `PANEL_CLASS` in `lib/ui.ts`. Colors are raw hex in `tailwind.config.js` and raw Tailwind colors (`red-500/30`, `amber-200`, `violet-...`) inside components. There are no design tokens and no light theme (`color-scheme: dark` is fixed).
- The backdrop is an SVG fractal-noise "smoke" over charcoal with two radial gradients, fixed to the viewport; the header is translucent with `backdrop-blur`. Both are on the "do not use" list.
- Motion: `.rise-in` page-load fade for every panel with a 60ms stagger, `.pulse-soft` skeletons, `.confirm-pulse`, `.icon-in`. All under `prefers-reduced-motion: no-preference`.
- Pages: Dashboard (`/`), Glance (`/glance`, the wall layout), Benefits, Fitness (weight, consistency, volume, strength), Modes, Chat, Settings, Login, Kiosk.
- Tiles on the dashboard (19): AttentionStrip, Brief, Calendar, Weather, Subway, Finance, Recurring, Cards, Benefits, Training (Lock-In), Fitness, Oura, Withings (scale), Globe (places), Plex, Bucket, Containers, Vault, ServiceHealthRow. Five sections: Today, Money, Body, Life, Home.
- Backend data that the new design needs and that already exists: sunrise and sunset per day (weather, Open-Meteo daily), hourly forecast, calendar events with start and end, the leave-by time and the train to take (brief commute rule), Firefly bills with due dates, Amex credits with expiry, Lock-In next session and verdict, Oura readiness and sleep, Withings trend, container states, Vaultwarden backup age, the life mode and its reactions row.
- Data that does not exist anywhere: protein or nutrition (no source), trip bookings and trip tasks (the `trips` module is places visited, for the globe; the only trip signal is a calendar event that looks like a flight). Those tiles get a setup state or are omitted; nothing is faked.

## Measurements

| Screen | Width | Full page height (CSS px) | What the first screen holds |
| --- | --- | --- | --- |
| Home | 390 | 13,132 (about 16 screens) | Header (2 rows), page nav row, section rail, "Today" heading, 6 alert chips. No event, no time, no money, no health. |
| Home | 768 | 11,282 | Same, with the alert chips wrapping to 5 rows. |
| Home | 1440 | 7,002 | Sidebar, header, 6 chips, Brief, Weather, top of Calendar and Subway. |
| Home | 1920 | 6,773 | Same at 1440 with wider chips. |
| Glance | 390 | one screen | Three columns of overlapping text ("53°48°48°", "$5," cut off). Unusable. |
| Glance | 1920 | one screen | Nine equal panels, body text 13 to 15px, the clock the only large element. |

Smallest text in use: 10px (version), 11px (every uppercase label, chips, footers), 12px (details). Body copy is 13 to 14px.

## The 10 biggest problems, ranked by how much they slow you down

1. **Nothing above the fold answers a 5-second question on the phone.** Home, `Header.tsx` + `Sidebar.tsx` (SectionRail) + `widgets/Attention.tsx`. The brand row, clock row, page row and section row take 390 of 844px before content starts; the rest of the first screen is alert chips. "What is next" is 1.5 screens down inside the Calendar card.
2. **"When do I need to leave" is a sentence inside another sentence.** Home, `widgets/Brief.tsx`. The leave-by time ("Take the 2:48 AM from Union") is the second item of the Brief in 16px, with the reason in 13px grey. It never appears as a time to leave by, and the Calendar card's "Next:" line does not know about it.
3. **Needs-you has no hierarchy and no actions.** Home, `widgets/Attention.tsx`. Six chips in five colors at equal size: a stopped container, an unhealthy container, two credit lists cut off with ellipses, a streak reminder, a Netflix price. None has an action. The chips are colored by source (purple for credits, green for the streak), so color stops meaning status.
4. **A wall of identical cards.** Home, `components/Card.tsx` and `pages/Dashboard.tsx` (Columns). Nineteen tiles share one chrome, one header weight, and a green status dot each; Bucket list and Finance look as important as each other. At 1440 the Money section alone is taller than the viewport.
5. **Grey on grey, with status colors doing decoration.** `index.css` (smoke backdrop, translucent header), `tailwind.config.js` (ink scale, silver accent). Every area is the same charcoal, so the only color on the page is the red, amber, green, blue, purple and pink of chips and chart lines. Nothing identifies schedule, money, health, travel or systems as areas.
6. **Numbers without context.** `widgets/Finance.tsx` leads with net worth ($5,375) and shows "$566 left to spend" with no "per day until Sunday"; `widgets/Oura.tsx` shows 61, 64 and 78 as bare numbers; `widgets/Withings.tsx` leads with today's weigh-in (177.0) over the trend. None states what good looks like.
7. **Secondary detail sits on Home.** `widgets/Finance.tsx` (assets, liabilities, six budgets, seven bills, six transactions), `widgets/Recurring.tsx` (twelve charges), `widgets/Containers.tsx` (every container grouped by project), `widgets/Oura.tsx` (nine vitals). On the phone these four tiles alone are seven screens. They belong on detail pages.
8. **The wall display is nine small panels, and it breaks on the phone.** `pages/Glance.tsx`. At 1920 the clock is the only element readable from across a room; body text is 13 to 15px. At 390 the fixed three-column grid overlaps its own text.
9. **Text under 13px everywhere.** All screens. Uppercase 11px labels (`SectionLabel.tsx`, card headers in Glance, "LEFT TO SPEND", "NEXT UP"), 10px version, 11px chips and footers. Labels in all caps lose word shape.
10. **Navigation takes the top of every phone screen and repeats itself.** `Header.tsx` + `Sidebar.tsx`. Two scrolling rows (pages and sections) under a two-row header; no bottom navigation; the greeting and the mode reason fill the center of the desktop header where the next-up sentence should be.

Also noted: green dots and "healthy" chips on every card violate "healthy is quiet"; the page-load `rise-in` fade on 19 panels is motion that explains nothing; the 11px "From benefits, calendar, containers..." source line under the Brief is noise; `Globe` (three.js, 1MB) loads on Home on the phone; icon-only header buttons (eye, grid, log out) have no labels.

## Every tile, sorted

**Needed at a glance** (Home, above the fold on the phone)
- The next event and the leave-by time (Calendar + Brief commute rule) → the day line and the next-up sentence
- Life mode badge (`ModeBadge`)
- Needs you (AttentionStrip, up to three, each with one action)
- Money: safe to spend and per day (Finance `left_to_spend`, bills)
- Health: today's workout verdict (Training), readiness and sleep (Oura), weight trend (Withings or Fitness)
- Weather: the action ("Bring an umbrella after 4") then now and the next hours
- Systems: one line (Containers summary + Vault + ServiceHealthRow)

**Needed daily** (Home, below the fold, or one tap away)
- Calendar list for today and tomorrow
- Weather forecast (hourly and 7 days)
- Subway and trains (both boards)
- Brief (the full list)
- Card credits expiring (Benefits widget)
- Recurring price changes and new charges
- Withings and Fitness trend charts
- Plex now playing and on deck

**Needed occasionally** (detail pages only)
- Finance detail: accounts, budgets, bills, transactions
- Recurring: the full list of charges
- Cards: balances and fee offset
- Containers: every container, restart
- Vault: version, backup age, open vault
- Service health row
- Globe and places, Bucket list
- Modes page (history, simulator, rules), Settings, Chat, Benefits page, Fitness page

## Data gaps (no faking)

- Protein left: no source. The health tile shows the workout and the weight trend only. If you want protein, it needs an integration first (Lock-In has no nutrition; a later phase could add a manual entry).
- Trip: no bookings or tasks anywhere. The trip tile shows only when the calendar has a flight or a tagged trip: countdown and the event's title and location. "Next booking" and "unfinished tasks" show a setup line ("Add bookings to the calendar with #worktrip") rather than invented data.
- Systems count: "All 14 services running" comes from the containers summary plus Vaultwarden plus the service health row; the number is real.
