import { Fragment } from "react";
import { formatMoney } from "../lib/format";
import { usePrivacy } from "../lib/privacyContext";

/**
 * A dollar amount that honors the privacy toggle.
 * `open` amounts never blur (card benefit credits are not private: they are the card's terms, not a balance).
 * `strong` amounts blur harder (net worth is the one number that should be unreadable from across a room).
 */
export function Money({
  value,
  whole,
  sign,
  className = "",
  href,
  open = false,
  strong = false,
}: {
  value: string | number | null | undefined;
  whole?: boolean;
  sign?: boolean;
  className?: string;
  href?: string | null;
  open?: boolean;
  strong?: boolean;
}) {
  const { blurred } = usePrivacy();
  const text = formatMoney(value, { whole, sign });
  const blur = blurred && !open ? (strong ? "privacy-blur privacy-blur-strong" : "privacy-blur") : "";
  const inner = <span className={`tabular money ${blur} ${className}`}>{text}</span>;
  if (href) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className="hover:underline">
        {inner}
      </a>
    );
  }
  return inner;
}

const DOLLARS = /([-+]?\$\d[\d,]*(?:\.\d+)?(?:[kM]\b)?)/;

/** A sentence with dollar amounts in it, such as "Up $420 this month": the words stay readable, the amounts honor the privacy toggle. */
export function Amounts({ text, open = false }: { text: string; open?: boolean }) {
  const { blurred } = usePrivacy();
  if (open || !blurred) return <>{text}</>;
  return (
    <>
      {text.split(DOLLARS).map((part, i) =>
        i % 2 ? (
          <span key={i} className="money privacy-blur">
            {part}
          </span>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}
