import { useGT, useLocale } from "gt-react";

/** "Today", "Yesterday", or the date and weekday. */
export function useDayName(): (at: string) => string {
  const gt = useGT();
  const locale = useLocale();
  return (at) => {
    const date = new Date(at);
    const now = new Date();
    if (date.toDateString() === now.toDateString()) return gt("Today");
    now.setDate(now.getDate() - 1);
    if (date.toDateString() === now.toDateString()) return gt("Yesterday");
    return new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      weekday: "short",
    }).format(date);
  };
}
