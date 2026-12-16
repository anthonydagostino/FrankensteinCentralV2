import type { ReactNode } from "react";
import type { PublicConfig } from "../api/types";
import { SECTIONS, sectionId, type SectionKey } from "../lib/sections";
import { AttentionStrip } from "../widgets/Attention";
import { BenefitsWidget } from "../widgets/Benefits";
import { BriefWidget } from "../widgets/Brief";
import { BucketWidget } from "../widgets/Bucket";
import { OuraWidget } from "../widgets/Oura";
import { CalendarWidget } from "../widgets/Calendar";
import { CardsWidget } from "../widgets/Cards";
import { ContainersWidget } from "../widgets/Containers";
import { FinanceWidget } from "../widgets/Finance";
import { FitnessWidget } from "../widgets/Fitness";
import { GlobeWidget } from "../widgets/Globe";
import { PlexWidget } from "../widgets/Plex";
import { RecurringWidget } from "../widgets/Recurring";
import { ServiceHealthRow } from "../widgets/ServiceHealth";
import { SubwayWidget } from "../widgets/Subway";
import { TrainingWidget } from "../widgets/Training";
import { WithingsWidget } from "../widgets/Withings";
import { VaultWidget } from "../widgets/Vault";
import { WeatherWidget } from "../widgets/Weather";

/** What each section is for, in one line under its name, so every part of the page says what it is. */
const BLURB: Record<SectionKey, string> = {
  today: "What needs attention, the schedule, the sky and the trains.",
  money: "Where the month stands, what recurs, and what the cards owe you.",
  body: "Training, sleep and recovery, the scale, and which muscles got worked.",
  life: "Places you have been, things still to do, and what is on Plex.",
  home: "The box itself: containers, the vault and the services behind them.",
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

function Columns({ left, right }: { left: ReactNode[]; right: ReactNode[] }) {
  const column = (items: ReactNode[], span: string) => (
    <div className={`contents lg:block lg:min-w-0 lg:space-y-4 ${span}`}>
      {items.map((node, i) => (
        <div key={i} className="min-w-0">
          {node}
        </div>
      ))}
    </div>
  );
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
      {column(left, "lg:col-span-8")}
      {column(right, "lg:col-span-4")}
    </div>
  );
}

export function Dashboard({ config, readOnly }: { config?: PublicConfig; readOnly: boolean }) {
  const location = config?.selected_location;
  return (
    <main className="mx-auto max-w-[1500px] space-y-10 px-4 py-4 pb-24">
      <Section id="today">
        <AttentionStrip location={location} />
        <Columns
          left={[<BriefWidget key="brief" location={location} readOnly={readOnly} />, <CalendarWidget key="calendar" />]}
          right={[<WeatherWidget key="weather" location={location} />, <SubwayWidget key="subway" />]}
        />
      </Section>
      <Section id="money">
        <Columns
          left={[
            <FinanceWidget key="finance" syncEnabled={!!config?.features.finance_sync && !readOnly} />,
            <RecurringWidget key="recurring" readOnly={readOnly} />,
          ]}
          right={[<CardsWidget key="cards" />, <BenefitsWidget key="benefits" />]}
        />
      </Section>
      <Section id="body">
        <Columns
          left={[<TrainingWidget key="training" />, <FitnessWidget key="fitness" />]}
          right={[<OuraWidget key="oura" />, <WithingsWidget key="withings" />]}
        />
      </Section>
      <Section id="life">
        <Columns
          left={[<GlobeWidget key="globe" readOnly={readOnly} />, <PlexWidget key="plex" />]}
          right={[<BucketWidget key="bucket" readOnly={readOnly} />]}
        />
      </Section>
      <Section id="home">
        <Columns left={[<ContainersWidget key="containers" readOnly={readOnly} />]} right={[<VaultWidget key="vault" />, <ServiceHealthRow key="health" />]} />
      </Section>
    </main>
  );
}
