import { Check, Trash2 } from "lucide-react";
import { useState } from "react";
import type { BucketItem } from "../api/types";
import { useBucketMutations } from "../api/hooks";

/**
 * The bucket list rows. Each row is one 40px target (Fitts) that flips on the click (Doherty) and gives one beat
 * (pulse to confirm); the check mark arrives through a soft blur (crossfade icons). Done items sink to the bottom
 * and read struck through. `editable` adds a delete control for the full session.
 */
export function BucketRows({ items, editable = false, dense = false }: { items: BucketItem[]; editable?: boolean; dense?: boolean }) {
  const { toggle, remove } = useBucketMutations();
  const [pulsed, setPulsed] = useState<number | null>(null);
  if (items.length === 0) return <p className="text-sm text-ink-500">Nothing on the list yet</p>;
  const failed = toggle.error ?? remove.error;
  return (
    <>
      {failed && <p className="mb-2 text-xs text-red-300">Not saved: {failed.message}</p>}
      <ul className={dense ? "space-y-1" : "space-y-1.5"}>
        {items.map((item) => (
          <li key={item.id} className={`group flex items-center gap-2 rounded-lg ${item.done ? "bg-ink-800/30" : "bg-ink-800/50"}`}>
            <button
              type="button"
              onClick={() => {
                setPulsed(item.id);
                toggle.mutate({ id: item.id, done: !item.done });
              }}
              className={`flex min-h-10 min-w-0 flex-1 items-center gap-3 rounded-lg px-3 text-left ${dense ? "py-1.5" : "py-2"} hover:bg-ink-700/60`}
              aria-pressed={item.done}
              aria-label={`${item.done ? "Uncheck" : "Check off"} ${item.title}`}
            >
              <span
                className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${item.done ? "border-accent bg-accent/25 text-accent" : "border-ink-500 text-transparent"} ${pulsed === item.id ? "confirm-pulse" : ""}`}
              >
                {item.done && (
                  <span key={`${item.id}-done`} className="icon-in inline-flex">
                    <Check size={14} />
                  </span>
                )}
              </span>
              <span className={`min-w-0 flex-1 truncate ${dense ? "text-base" : "text-sm"} ${item.done ? "text-ink-500 line-through" : "text-ink-200"}`}>
                {item.title}
              </span>
            </button>
            {editable && (
              <button
                type="button"
                onClick={() => remove.mutate(item.id)}
                className="mr-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-ink-500 opacity-0 hover:bg-ink-700 hover:text-red-300 focus:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                aria-label={`Delete ${item.title}`}
                title="Delete"
              >
                <Trash2 size={16} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
