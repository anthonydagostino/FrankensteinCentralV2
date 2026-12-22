import type { LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Link } from "react-router-dom";

type Look = "primary" | "quiet" | "danger";

const LOOK: Record<Look, string> = {
  primary: "bg-txt text-bg hover:opacity-90",
  quiet: "bg-raised text-txt hover:bg-control/30",
  danger: "bg-urgent text-onfill hover:opacity-90",
};

const BASE = "tap-ack inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-control px-4 text-body font-semibold disabled:opacity-50";

/** A control at least 44 by 44 pixels that acknowledges the tap at once. Icon-only buttons carry an accessible name. */
export function Button({
  look = "quiet",
  icon: Icon,
  children,
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { look?: Look; icon?: LucideIcon; children?: ReactNode }) {
  return (
    <button type="button" className={`${BASE} ${LOOK[look]} ${className}`} {...rest}>
      {Icon && <Icon aria-hidden className="h-5 w-5" />}
      {children}
    </button>
  );
}

/** The same shape as a link, for actions that open a page. External links open in a new tab. */
export function LinkButton({
  to,
  look = "quiet",
  icon: Icon,
  children,
  className = "",
  external,
}: {
  to: string;
  look?: Look;
  icon?: LucideIcon;
  children?: ReactNode;
  className?: string;
  external?: boolean;
}) {
  const cls = `${BASE} ${LOOK[look]} ${className}`;
  if (external) {
    return (
      <a href={to} target="_blank" rel="noreferrer" className={cls}>
        {Icon && <Icon aria-hidden className="h-5 w-5" />}
        {children}
      </a>
    );
  }
  return (
    <Link to={to} className={cls}>
      {Icon && <Icon aria-hidden className="h-5 w-5" />}
      {children}
    </Link>
  );
}
