import { Activity, CalendarDays, Plane, Server, Wallet } from "lucide-react";
import { Button, LinkButton } from "../components/Button";
import { Bars, Progress, Trend } from "../components/Charts";
import { SectionTitle, Status, ThemeSwitch } from "../components/Bits";
import { DayLine } from "../components/DayLine";
import { NeedsYou } from "../components/NeedsYou";
import { Tile } from "../components/Tile";
import type { Area, TileState } from "../lib/tile";
import type { DayItem, Sky } from "../lib/dayline";
import type { Need } from "../lib/needs";

const STATES: TileState[] = ["loading", "empty", "normal", "warning", "urgent", "stale", "offline", "error"];
const AREAS: { area: Area; title: string; icon: typeof Wallet }[] = [
  { area: "schedule", title: "Schedule", icon: CalendarDays },
  { area: "money", title: "Money", icon: Wallet },
  { area: "health", title: "Health", icon: Activity },
  { area: "travel", title: "Travel", icon: Plane },
  { area: "systems", title: "Systems", icon: Server },
];
const SWATCHES = ["bg", "surface", "raised", "txt", "txt2", "control", "schedule", "money", "health", "travel", "systems", "warning", "urgent"];

const NOW = new Date("2026-12-22T13:45:00-05:00");
const SKY: Sky = { sunrise: new Date("2026-12-22T07:17:00-05:00"), sunset: new Date("2026-12-22T16:32:00-05:00") };
const ITEMS: DayItem[] = [
  { id: "1", kind: "workout", title: "Morning run", start: new Date("2026-12-22T07:30:00-05:00"), end: new Date("2026-12-22T08:00:00-05:00") },
  { id: "2", kind: "leave", title: "Leave for standup", start: new Date("2026-12-22T08:48:00-05:00"), end: new Date("2026-12-22T08:48:00-05:00") },
  { id: "3", kind: "event", title: "Team standup", start: new Date("2026-12-22T09:30:00-05:00"), end: new Date("2026-12-22T09:45:00-05:00") },
  { id: "4", kind: "event", title: "1:1 with manager", start: new Date("2026-12-22T11:00:00-05:00"), end: new Date("2026-12-22T11:30:00-05:00") },
  { id: "5", kind: "event", title: "Dinner with Ayla", start: new Date("2026-12-22T19:00:00-05:00"), end: new Date("2026-12-22T21:00:00-05:00") },
  { id: "6", kind: "travel", title: "Flight to Lisbon", start: new Date("2026-12-22T22:10:00-05:00"), end: new Date("2026-12-22T23:30:00-05:00") },
];
const NEEDS: Need[] = [
  {
    key: "a",
    level: "urgent",
    title: "Pi-hole stopped 40 minutes ago",
    detail: "DNS on the house runs through it",
    action: { label: "Restart", to: "/systems" },
    dismissId: null,
    open: false,
  },
  {
    key: "b",
    level: "warning",
    title: "$300 hotel credit expires in 9 days",
    detail: "Amex Platinum, second half of the year",
    action: { label: "Open benefits", to: "/benefits" },
    dismissId: null,
    open: false,
  },
  {
    key: "c",
    level: "info",
    title: "Netflix went up to $17.99",
    detail: "Was $15.49 a month",
    action: { label: "See charges", to: "/money" },
    dismissId: "c",
    open: false,
  },
];

/** Every component in every state, in the current theme, so a phase can be checked by eye and by the accessibility run. */
export function PreviewPage() {
  return (
    <div className="mx-auto max-w-[1440px] space-y-8 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-title">Component preview</h1>
        <ThemeSwitch />
      </div>

      <section aria-labelledby="pv-type">
        <SectionTitle id="pv-type">Type scale</SectionTitle>
        <div className="space-y-2 rounded-tile bg-surface p-4">
          <p className="text-hero">Leave in 18 minutes for the 9:30 standup</p>
          <p className="text-hero-phone">Leave in 18 minutes (phone)</p>
          <p className="text-answer">$566 left this week</p>
          <p className="text-title">Tile title, 20px</p>
          <p className="text-body">Body text is 16px. Numbers like 1,234,567.89 sit on tabular figures.</p>
          <p className="text-small text-txt2">Small text is 13px and is the floor. Nothing on the page is smaller.</p>
        </div>
      </section>

      <section aria-labelledby="pv-colors">
        <SectionTitle id="pv-colors">Tokens</SectionTitle>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {SWATCHES.map((name) => (
            <div key={name} className="rounded-control bg-surface p-2 text-small">
              <div className={`mb-1 h-10 rounded-control bg-${name} ${name === "surface" || name === "bg" ? "border border-control" : ""}`} />
              {name}
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="pv-dayline">
        <SectionTitle id="pv-dayline">Day line</SectionTitle>
        <DayLine
          now={NOW}
          sky={SKY}
          items={ITEMS}
          sentence="Leave in 18 minutes for the 9:30 standup"
          detail="Take the 8:48 from Union, track 2"
          mode="Office"
        />
        <div className="mt-4">
          <DayLine
            now={new Date("2026-12-22T23:10:00-05:00")}
            sky={SKY}
            items={ITEMS}
            sentence="Nothing until 7:30 AM"
            detail="Morning run, then standup at 9:30"
            mode="Home"
          />
        </div>
      </section>

      <section aria-labelledby="pv-needs">
        <SectionTitle id="pv-needs">Needs you</SectionTitle>
        <div className="space-y-4">
          <NeedsYou items={NEEDS} />
          <NeedsYou items={[]} />
        </div>
      </section>

      <section aria-labelledby="pv-states">
        <SectionTitle id="pv-states">Tile states</SectionTitle>
        <div className="grid gap-3 md:grid-cols-12">
          {STATES.map((state) => (
            <Tile
              key={state}
              title={`Safe to spend (${state})`}
              area="money"
              icon={Wallet}
              state={state}
              answer="$566"
              context="$81 a day until Sunday. Rent is in 12 days."
              problem={state === "error" ? "Firefly did not answer" : state === "empty" ? "Add FIREFLY_URL and a token in .env" : null}
              updatedAt={new Date(NOW.getTime() - 3 * 3600 * 1000).toISOString()}
              now={NOW}
              chart={<Progress value={434} max={1000} target={700} area="money" label="Spent 434 of a 1,000 dollar week, 700 is the pace" />}
              action={<LinkButton to="/money">Open money</LinkButton>}
            />
          ))}
        </div>
      </section>

      <section aria-labelledby="pv-areas">
        <SectionTitle id="pv-areas">Areas</SectionTitle>
        <div className="grid gap-3 md:grid-cols-12">
          {AREAS.map(({ area, title, icon }) => (
            <Tile
              key={area}
              title={title}
              area={area}
              icon={icon}
              state="normal"
              answer="Answer"
              context="Context, compared with what"
              tinted
              to="/preview"
              now={NOW}
            />
          ))}
        </div>
      </section>

      <section aria-labelledby="pv-charts">
        <SectionTitle id="pv-charts">Charts</SectionTitle>
        <div className="grid gap-3 md:grid-cols-12">
          <div className="rounded-tile bg-surface p-4 md:col-span-4">
            <p className="text-body font-semibold">Bars: this week against last</p>
            <Bars
              area="money"
              label="Daily spend, last seven days"
              unit=""
              points={[
                { label: "Tue", value: 47 },
                { label: "Wed", value: 220 },
                { label: "Thu", value: 31 },
                { label: "Fri", value: 6 },
                { label: "Sat", value: 68 },
                { label: "Sun", value: 96 },
                { label: "Mon", value: 12, current: true },
              ]}
            />
            <p className="mt-2 text-small text-txt2">Spending is lower than last week so far.</p>
          </div>
          <div className="rounded-tile bg-surface p-4 md:col-span-4">
            <p className="text-body font-semibold">Trend with a normal band</p>
            <Trend
              area="health"
              label="Trend weight, last 30 days, up 1.4 pounds"
              unit=" lb"
              band={[153, 157]}
              points={Array.from({ length: 30 }, (_, i) => ({ x: String(i), y: Math.round((154 + i * 0.05 + Math.sin(i) * 0.4) * 10) / 10 }))}
            />
            <p className="mt-2 text-small text-txt2">Weight is up 1.4 lb this month, inside the band.</p>
          </div>
          <div className="rounded-tile bg-surface p-4 md:col-span-4">
            <p className="text-body font-semibold">Progress to a goal</p>
            <div className="mt-3 space-y-3">
              <Progress value={3} max={6} area="health" label="3 of 6 sessions this week" />
              <Progress value={930} max={1000} target={800} area="money" label="930 of 1,000 spent, over the 800 pace" warn />
            </div>
            <p className="mt-2 text-small text-txt2">Three sessions done, three to go by Sunday.</p>
          </div>
        </div>
      </section>

      <section aria-labelledby="pv-controls">
        <SectionTitle id="pv-controls">Controls and status</SectionTitle>
        <div className="flex flex-wrap items-center gap-3 rounded-tile bg-surface p-4">
          <Button look="primary">Primary</Button>
          <Button>Quiet</Button>
          <Button look="danger">Restart</Button>
          <Button disabled>Disabled</Button>
          <Status level="info">Updated 3 hours ago</Status>
          <Status level="warning">Running late</Status>
          <Status level="urgent">Stopped</Status>
        </div>
      </section>
    </div>
  );
}
