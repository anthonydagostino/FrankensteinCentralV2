import { AlertTriangle, Check, CircleAlert, Info } from "lucide-react";
import { useState } from "react";
import { Amounts } from "../../components/Money";
import { Button, LinkButton } from "./Button";
import type { Need, NeedLevel } from "../lib/needs";

const ICON: Record<NeedLevel, typeof Info> = { urgent: CircleAlert, warning: AlertTriangle, info: Info };
const COLOR: Record<NeedLevel, string> = { urgent: "text-urgent", warning: "text-warning", info: "text-txt2" };
const WORD: Record<NeedLevel, string> = { urgent: "Urgent", warning: "Soon", info: "Note" };

/** "Got it" on one row: the row leaves on the tap (a beat confirms it), the request follows. */
function GotIt({ need, onDismiss }: { need: Need; onDismiss: (id: string) => void }) {
  const [pulsed, setPulsed] = useState(false);
  return (
    <Button
      icon={Check}
      className={`shrink-0 px-0 ${pulsed ? "confirm-pulse" : ""}`}
      aria-label={`Got it, hide: ${need.title}`}
      title="Got it, hide this"
      onClick={() => {
        setPulsed(true);
        if (need.dismissId) onDismiss(need.dismissId);
      }}
    />
  );
}

/**
 * At most three items, each with one clear action. Empty collapses to one short line. `unknown` is for when nobody
 * could be asked: then the line says so, because "nothing needs you" would be a guess.
 */
export function NeedsYou({ items, loading, unknown, onDismiss }: { items: Need[]; loading?: boolean; unknown?: boolean; onDismiss?: (id: string) => void }) {
  if (loading) {
    return (
      <section aria-label="Needs you" className="rounded-tile bg-surface p-4" style={{ minHeight: 64 }}>
        <div aria-hidden className="placeholder h-6 w-1/2" />
      </section>
    );
  }
  if (items.length === 0 && unknown) {
    return (
      <section aria-label="Needs you" className="flex min-h-[64px] items-center gap-2 rounded-tile bg-surface px-4 py-3 text-body text-txt2">
        <CircleAlert aria-hidden className="h-5 w-5 text-txt2" />
        Could not check what needs you.
      </section>
    );
  }
  if (items.length === 0) {
    return (
      <section aria-label="Needs you" className="flex min-h-[64px] items-center gap-2 rounded-tile bg-surface px-4 py-3 text-body text-txt2">
        <Check aria-hidden className="h-5 w-5 text-txt2" />
        Nothing needs you right now.
      </section>
    );
  }
  return (
    <section aria-labelledby="needs-title" className="rounded-tile bg-surface p-4">
      <h2 id="needs-title" className="text-title">
        Needs you <span className="text-txt2">({items.length})</span>
      </h2>
      <ul className="mt-2 divide-y divide-raised">
        {items.map((n) => {
          const Icon = ICON[n.level];
          return (
            <li key={n.key} className="flex items-center gap-3 py-3">
              <Icon aria-hidden className={`h-6 w-6 shrink-0 ${COLOR[n.level]}`} />
              <div className="min-w-0 flex-1">
                <p className="text-body font-semibold text-txt">
                  <span className={`sr-only`}>{WORD[n.level]}: </span>
                  <Amounts text={n.title} open={n.open} />
                </p>
                {n.detail && (
                  <p className="truncate text-small text-txt2">
                    <Amounts text={n.detail} open={n.open} />
                  </p>
                )}
              </div>
              {n.action && (
                <LinkButton to={n.action.to} external={n.action.external} className="shrink-0">
                  {n.action.label}
                </LinkButton>
              )}
              {onDismiss && n.dismissId && <GotIt need={n} onDismiss={onDismiss} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
