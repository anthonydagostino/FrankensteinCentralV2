import type { ButtonHTMLAttributes } from "react";

/** A button with only an icon in it: always 40 by 40 pixels (Fitts), always named for screen readers and on hover. */
export function IconButton({
  label,
  className = "text-ink-300 hover:bg-ink-700 hover:text-ink-200",
  ...props
}: { label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      {...props}
      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${className}`}
    />
  );
}
