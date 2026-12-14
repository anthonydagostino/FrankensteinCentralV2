import type { ReactNode } from "react";
import type { PublicConfig } from "../api/types";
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
import { VaultWidget } from "../widgets/Vault";
import { WeatherWidget } from "../widgets/Weather";

/**
 * Two independent columns on wide screens, so a short card never leaves a hole beside a tall one: each column is its own
 * flow. Below `lg` the column wrappers dissolve (`contents`) and every card becomes a grid item ordered for a phone.
 */
export function Dashboard({ config, readOnly }: { config?: PublicConfig; readOnly: boolean }) {
  const location = config?.selected_location;
  const left: [number, ReactNode][] = [
    [1, <BriefWidget key="brief" location={location} readOnly={readOnly} />],
    [2, <CalendarWidget key="calendar" />],
    [10, <GlobeWidget key="globe" readOnly={readOnly} />],
    [12, <FinanceWidget key="finance" syncEnabled={!!config?.features.finance_sync && !readOnly} />],
    [13, <RecurringWidget key="recurring" readOnly={readOnly} />],
    [14, <PlexWidget key="plex" />],
    [11, <BucketWidget key="bucket" readOnly={readOnly} />],
  ];
  const right: [number, ReactNode][] = [
    [3, <WeatherWidget key="weather" location={location} />],
    [4, <SubwayWidget key="subway" />],
    [5, <TrainingWidget key="training" />],
    [6, <OuraWidget key="oura" />],
    [7, <FitnessWidget key="fitness" />],
    [8, <CardsWidget key="cards" />],
    [9, <BenefitsWidget key="benefits" />],
    [15, <VaultWidget key="vault" />],
    [16, <ServiceHealthRow key="health" />],
  ];
  const column = (items: [number, ReactNode][], span: string) => (
    <div className={`contents lg:block lg:min-w-0 lg:space-y-4 ${span}`}>
      {items.map(([order, node]) => (
        <div key={order} className="min-w-0" style={{ order }}>
          {node}
        </div>
      ))}
    </div>
  );
  return (
    <main className="mx-auto max-w-[1600px] space-y-4 px-4 py-4">
      <AttentionStrip location={location} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
        {column(left, "lg:col-span-8")}
        {column(right, "lg:col-span-4")}
        <div className="min-w-0 lg:col-span-12" style={{ order: 17 }}>
          <ContainersWidget readOnly={readOnly} />
        </div>
      </div>
    </main>
  );
}
