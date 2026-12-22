import type { ReactNode } from "react";

/** Hosts a page that still uses the classic dark styling inside the new shell, on its own dark surface so it reads in both themes. */
export function ClassicIsland({ children }: { children: ReactNode }) {
  return (
    <div className="classic-island -mx-4 rounded-tile bg-ink-950 text-ink-200 md:mx-0" style={{ colorScheme: "dark" }}>
      {children}
    </div>
  );
}
