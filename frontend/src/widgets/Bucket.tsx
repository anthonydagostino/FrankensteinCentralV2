import { ListChecks, Plus } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { useBucket, useBucketMutations } from "../api/hooks";
import type { BucketData } from "../api/types";
import { ProgressBar } from "../components/Bars";
import { BucketRows as BucketListRows } from "../components/BucketList";
import { Card } from "../components/Card";

function Body({ data, readOnly }: { data: BucketData; readOnly: boolean }) {
  const { add } = useBucketMutations();
  const [title, setTitle] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const text = title.trim();
    if (!text) return;
    add.mutate(text, { onSuccess: () => setTitle("") });
  };
  return (
    <div className="space-y-3">
      <div>
        <div className="flex items-baseline justify-between text-xs text-ink-400">
          <span>
            {data.done} of {data.total} done
          </span>
          {data.total > 0 && <span>{Math.round((data.done / data.total) * 100)}%</span>}
        </div>
        <ProgressBar value={data.done} max={Math.max(data.total, 1)} className="mt-1" />
      </div>
      <BucketListRows items={data.items} editable={!readOnly} />
      {!readOnly && (
        <form onSubmit={submit} className="flex gap-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={120}
            placeholder="Add something to the list"
            aria-label="New bucket list item"
            className="h-10 min-w-0 flex-1 rounded-lg border border-ink-700 bg-ink-900 px-3 text-sm text-ink-200 placeholder:text-ink-500 focus:border-accent/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!title.trim() || add.isPending}
            className="inline-flex h-10 items-center gap-1 rounded-lg border border-ink-700 px-3 text-sm text-ink-300 hover:border-accent/50 hover:text-ink-200 disabled:opacity-40"
          >
            <Plus size={16} /> Add
          </button>
        </form>
      )}
    </div>
  );
}

export function BucketWidget({ readOnly }: { readOnly: boolean }) {
  const q = useBucket();
  return (
    <Card title="Bucket list" icon={<ListChecks size={16} />} envelope={q.data} error={q.error} onRetry={() => q.refetch()}>
      {(d) => <Body data={d} readOnly={readOnly} />}
    </Card>
  );
}
