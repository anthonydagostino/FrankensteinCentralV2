import { Swords } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useCharacter } from "../api/hooks";
import type { CharacterData } from "../api/types";
import { ErrorState, Skeleton } from "../components/Card";
import { PANEL_CLASS } from "../lib/ui";
import { ClimbTab } from "./character/Climb";
import { GearTab } from "./character/Gear";
import { Hero } from "./character/Hero";
import { ProgressTab } from "./character/Progress";
import { StoryTab } from "./character/Story";
import { TodayTab } from "./character/Today";
import { YearTab } from "./character/Year";

const TABS = { today: "Today", climb: "Climb", gear: "Gear", progress: "Progress", story: "Story", year: "Year" } as const;
type Tab = keyof typeof TABS;

function Sheet({ data, readOnly }: { data: CharacterData; readOnly: boolean }) {
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab") as Tab | null;
  const tab: Tab = asked && asked in TABS ? asked : "today";
  return (
    <>
      <Hero data={data} readOnly={readOnly} />
      <nav className="flex gap-1 overflow-x-auto" aria-label="Character pages">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            aria-current={t === tab ? "page" : undefined}
            onClick={() => setParams(t === "today" ? {} : { tab: t }, { replace: true })}
            className={`min-h-10 flex-1 rounded-lg border px-1 text-[13px] sm:px-4 sm:text-sm font-medium ${t === tab ? "border-accent bg-ink-800 text-ink-100" : "border-transparent bg-ink-900/70 text-ink-300 hover:text-ink-100"}`}
          >
            {TABS[t]}
          </button>
        ))}
      </nav>
      {tab === "today" && <TodayTab data={data} />}
      {tab === "climb" && <ClimbTab data={data} />}
      {tab === "gear" && <GearTab data={data} />}
      {tab === "progress" && <ProgressTab data={data} />}
      {tab === "year" && <YearTab data={data} readOnly={readOnly} />}
      {tab === "story" && <StoryTab data={data} readOnly={readOnly} />}
    </>
  );
}

/** Real life as a character: what was done earns XP, and the month is a boss to beat (backend/app/services/xp.py). */
export function CharacterPage({ readOnly = false }: { readOnly?: boolean }) {
  const q = useCharacter();
  const data = q.data?.data;
  return (
    <main className="mx-auto max-w-[1200px] space-y-4 px-4 py-4 pb-24">
      {!data ? (
        q.error || q.data?.error ? (
          <ErrorState message={q.error?.message ?? q.data?.error ?? null} onRetry={() => void q.refetch()} />
        ) : (
          <Skeleton className="h-44 w-full" />
        )
      ) : data.level.xp === 0 ? (
        <section className={`${PANEL_CLASS} p-6 text-center`}>
          <Swords size={32} className="mx-auto text-ink-400" aria-hidden />
          <h1 className="mt-3 text-xl font-semibold text-ink-100">Level 1, no story yet</h1>
          <p className="mt-1 text-sm text-ink-300">Finish a workout, sleep 7 hours, or check off a task, and your first XP lands here.</p>
        </section>
      ) : (
        <Sheet data={data} readOnly={readOnly} />
      )}
    </main>
  );
}
