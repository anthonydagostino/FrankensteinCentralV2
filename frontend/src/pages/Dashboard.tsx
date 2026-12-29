import type { ReactNode } from "react";
import { useBrief, useMode, useSmartHome, useWeekly } from "../api/hooks";
import type { ModeReaction, PublicConfig } from "../api/types";
import { arrange, sectionVisible, type Tile } from "../lib/reactions";
import { SECTIONS, sectionId, type SectionKey } from "../lib/sections";
import { AttentionStrip } from "../widgets/Attention";
import { BenefitsWidget } from "../widgets/Benefits";
import { BriefWidget } from "../widgets/Brief";
import { BucketWidget } from "../widgets/Bucket";
import { MilestonesWidget } from "../widgets/Milestones";
import { RenewalsWidget } from "../widgets/Renewals";
import { HomelabWidget } from "../widgets/Homelab";
import { SalaryWidget } from "../widgets/Salary";
import { OuraWidget } from "../widgets/Oura";
import { CharacterWidget } from "../widgets/Character";
import { WeeklyWidget } from "../widgets/Weekly";
import { CalendarWidget } from "../widgets/Calendar";
import { CardsWidget } from "../widgets/Cards";
import { ContainersWidget } from "../widgets/Containers";
import { FinanceWidget } from "../widgets/Finance";
import { FitnessWidget } from "../widgets/Fitness";
import { GlobeWidget } from "../widgets/Globe";
import { TripWidget } from "../widgets/Trip";
import { PlexWidget } from "../widgets/Plex";
import { RecurringWidget } from "../widgets/Recurring";
import { RestockWidget } from "../widgets/Restock";
import { SubscriptionsWidget } from "../widgets/Subscriptions";
import { ServiceHealthRow } from "../widgets/ServiceHealth";
import { SmartHomeWidget } from "../widgets/SmartHome";
import { SubwayWidget } from "../widgets/Subway";
import { TasksWidget } from "../widgets/Tasks";
import { TrainingWidget } from "../widgets/Training";
import { WithingsWidget } from "../widgets/Withings";
import { VaultWidget } from "../widgets/Vault";
import { WeatherWidget } from "../widgets/Weather";

/** What each section is for, in one line under its name, so every part of the page says what it is. */
const BLURB: Record<SectionKey, string> = {
  today: "What needs attention, what you have to do, the schedule, the sky and the trains.",
  money: "Where the month stands, what recurs, what the cards owe you, and what you earn.",
  body: "Training, sleep and recovery, the scale, and which muscles got worked.",
  life: "The next trip, places you have been, things still to do, and what is on Plex.",
  home: "The box itself: containers, the vault, the services behind them, and the map of what is wired to what.",
};

/**
 * One page, five sections, each a pair of independent columns (8 and 4 of 12) so a short card never leaves a hole
 * beside a tall one. The sidebar's entries point at these sections by id. Below `lg` the columns dissolve
 * (`contents`) and the cards stack in reading order: left column first, then right.
 */
function Section({ id, children }: { id: SectionKey; children: ReactNode }) {
  const section = SECTIONS.find((s) => s.key === id)!;
  const Icon = section.icon;
  return (
    <section id={sectionId(id)} aria-labelledby={`${sectionId(id)}-title`} className="scroll-mt-48 space-y-3 lg:scroll-mt-20">
      <header className="flex items-end gap-3 px-1">
        <Icon size={18} className="mb-0.5 text-ink-400" aria-hidden />
        <h2 id={`${sectionId(id)}-title`} className="text-lg font-semibold leading-none tracking-tight text-ink-100">
          {section.label}
        </h2>
        <p className="hidden text-sm text-ink-400 sm:block">{BLURB[id]}</p>
        <span
          className="ml-auto hidden rounded border border-ink-700/70 px-1.5 text-[11px] leading-5 text-ink-500 lg:block"
          title={`Press ${section.shortcut} to jump here`}
          aria-hidden
        >
          {section.shortcut}
        </span>
      </header>
      {children}
    </section>
  );
}

/**
 * Two columns of tiles, each arranged by the life mode's row: tiles the mode hides are left out, tiles it lists
 * come first (see lib/reactions.ts). The section itself disappears when the mode hides all of it.
 */
function Columns({ left, right, reaction }: { left: Tile<ReactNode>[]; right: Tile<ReactNode>[]; reaction?: ModeReaction }) {
  const l = arrange(left, reaction);
  const r = arrange(right, reaction);
  if (l.length + r.length === 0) return null;
  const column = (items: Tile<ReactNode>[], span: string) => (
    <div className={`contents lg:block lg:min-w-0 lg:space-y-4 ${span}`}>
      {items.map((tile) => (
        <div key={tile.key} className="min-w-0" data-tile={tile.key}>
          {tile.node}
        </div>
      ))}
    </div>
  );
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
      {column(l, "lg:col-span-8")}
      {column(r, "lg:col-span-4")}
    </div>
  );
}

const tile = (key: string, node: ReactNode): Tile<ReactNode> => ({ key, node });

export function Dashboard({ config, readOnly }: { config?: PublicConfig; readOnly: boolean }) {
  const location = config?.selected_location;
  const brief = useBrief(location);
  const reaction = useMode().data?.data?.reactions;
  const hidden = new Set(reaction?.hidden ?? []);
  // nothing to say until Home Assistant is connected; the page in the sidebar has the setup list until then
  const apartment = useSmartHome().data?.configured ?? false;
  const resetDue = useWeekly().data?.data?.due ?? false;
  const sections: { id: SectionKey; left: Tile<ReactNode>[]; right: Tile<ReactNode>[] }[] = [
    {
      id: "today",
      left: [
        ...(resetDue ? [tile("weekly", <WeeklyWidget />)] : []),
        tile("brief", <BriefWidget location={location} readOnly={readOnly} />),
        tile("tasks", <TasksWidget readOnly={readOnly} />),
        tile("calendar", <CalendarWidget />),
      ],
      right: [
        tile("weather", <WeatherWidget location={location} />),
        tile("subway", <SubwayWidget />),
        tile("milestones", <MilestonesWidget readOnly={readOnly} />),
      ],
    },
    {
      id: "money",
      left: [
        tile("finance", <FinanceWidget syncEnabled={!!config?.features.finance_sync && !readOnly} />),
        tile("recurring", <RecurringWidget readOnly={readOnly} />),
        tile("restock", <RestockWidget readOnly={readOnly} />),
        tile("subscriptions", <SubscriptionsWidget readOnly={readOnly} />),
      ],
      right: [tile("cards", <CardsWidget />), tile("benefits", <BenefitsWidget />), tile("salary", <SalaryWidget readOnly={readOnly} />)],
    },
    {
      id: "body",
      left: [tile("training", <TrainingWidget />), tile("fitness", <FitnessWidget />)],
      right: [tile("oura", <OuraWidget />), tile("withings", <WithingsWidget />)],
    },
    {
      id: "life",
      left: [tile("trip", <TripWidget readOnly={readOnly} />), tile("globe", <GlobeWidget readOnly={readOnly} />), tile("plex", <PlexWidget />)],
      right: [
        tile("character", <CharacterWidget />),
        tile("bucket", <BucketWidget readOnly={readOnly} />),
        tile("renewals", <RenewalsWidget readOnly={readOnly} />),
      ],
    },
    {
      id: "home",
      left: [tile("containers", <ContainersWidget readOnly={readOnly} />), tile("homelab", <HomelabWidget />)],
      right: [...(apartment ? [tile("smarthome", <SmartHomeWidget />)] : []), tile("vault", <VaultWidget />), tile("health", <ServiceHealthRow />)],
    },
  ];
  return (
    <main className="mx-auto max-w-[1500px] space-y-10 px-4 py-4 pb-24">
      {sections.map((s) => {
        if (!sectionVisible(s.id, reaction)) return null;
        return (
          <Section key={s.id} id={s.id}>
            {s.id === "today" && !hidden.has("attention") && <AttentionStrip location={location} saidBy={brief.data?.data?.sources} readOnly={readOnly} />}
            <Columns left={s.left} right={s.right} reaction={reaction} />
          </Section>
        );
      })}
    </main>
  );
}
