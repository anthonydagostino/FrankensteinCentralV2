import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";

/** The "Open Plex" button at the edge of a card: leaves the dashboard for the service itself. `target` is left out for an app link (plezy://), which must not open a tab. */
export function OpenLink({ href, target, className = "", children }: { href: string; target?: string; className?: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target={target}
      rel="noreferrer"
      className={`inline-flex min-h-10 items-center gap-1 rounded-md bg-accent/15 px-3 text-sm font-medium text-accent hover:bg-accent/25 ${className}`}
    >
      {children} <ExternalLink size={12} />
    </a>
  );
}
