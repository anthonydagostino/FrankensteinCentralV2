import { ChevronRight, Swords } from "lucide-react";
import { Link } from "react-router-dom";
import { useCharacter } from "../api/hooks";
import { ProgressBar } from "../components/Bars";
import { Card } from "../components/Card";
import { Avatar } from "../components/Avatar";

/** The character in one look: level, class, and how the month's boss is holding up. */
export function CharacterWidget() {
  const q = useCharacter();
  return (
    <Card
      title="Character"
      icon={<Swords size={16} />}
      query={q}
      actions={
        <Link to="/character" className="-my-2 -mr-2 inline-flex h-10 items-center gap-1 rounded-lg px-2 text-xs text-ink-300 hover:text-ink-100">
          Open <ChevronRight size={14} aria-hidden />
        </Link>
      }
    >
      {(data) => (
        <div className="space-y-4">
          <div className="flex items-center gap-4">
            <Avatar data={data} className="h-36 w-24 shrink-0" />
            <div className="min-w-0">
              <p className="text-base font-semibold text-ink-100">
                Level {data.level.level} {data.rank} {data.class.name}
              </p>
              <p className="tabular mt-0.5 text-sm text-ink-300">{(data.level.needs - data.level.into).toLocaleString("en-US")} XP to the next level</p>
              <p className="tabular text-sm text-ink-300">{data.week_xp.toLocaleString("en-US")} XP this week</p>
              <p className="tabular text-sm text-ink-300">
                Form {data.climb.form} of {data.climb.forms.length}, {data.quests.filter((x) => x.done).length} of {data.quests.length} quests done today
              </p>
            </div>
          </div>
          <div>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate text-ink-200">{data.boss.name}</span>
              <span className="tabular shrink-0 text-ink-300">
                {data.boss.hp} of {data.boss.hp_max}
              </span>
            </div>
            <ProgressBar value={data.boss.hp} max={data.boss.hp_max} color="bg-red-400" label={`${data.boss.name} health`} />
          </div>
        </div>
      )}
    </Card>
  );
}
