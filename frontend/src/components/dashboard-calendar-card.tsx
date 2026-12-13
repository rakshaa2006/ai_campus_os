"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, MapPin } from "lucide-react";
import { formatEventTimeRange, toLocalDateKey } from "@/components/modules/event-shared";

export interface DashboardCalendarEventItem {
  id: string;
  title: string;
  venue: string;
  starts_at: string;
  ends_at: string;
}

const WEEKDAY_INITIALS = ["M", "T", "W", "T", "F", "S", "S"];

export function DashboardMiniCalendar({
  events,
  nowMs,
}: {
  events: DashboardCalendarEventItem[];
  nowMs: number | null;
}) {
  const [selectedKey, setSelectedKey] = React.useState<string | null>(null);

  const monthAnchor = React.useMemo(() => {
    if (nowMs === null) return null;
    const d = new Date(nowMs);
    return {
      year: d.getFullYear(),
      month: d.getMonth(),
      todayKey: toLocalDateKey(d),
    };
  }, [nowMs]);

  const eventsByDate = React.useMemo(() => {
    const map = new Map<string, DashboardCalendarEventItem[]>();
    for (const evt of events) {
      const ms = Date.parse(evt.starts_at);
      if (Number.isNaN(ms)) continue;
      const key = toLocalDateKey(new Date(ms));
      const list = map.get(key);
      if (list) list.push(evt);
      else map.set(key, [evt]);
    }
    return map;
  }, [events]);

  if (!monthAnchor) return null;

  const first = new Date(monthAnchor.year, monthAnchor.month, 1);
  const daysInMonth = new Date(
    monthAnchor.year,
    monthAnchor.month + 1,
    0
  ).getDate();
  const firstWeekday = first.getDay();
  const leadingBlanks = firstWeekday === 0 ? 6 : firstWeekday - 1;

  const monthLabel = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(first);

  const activeKey = selectedKey ?? monthAnchor.todayKey;
  const activeEvents = eventsByDate.get(activeKey) ?? [];

  return (
    <section
      aria-label="Monthly campus calendar"
      className="rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5 dark:bg-neutral-900/55"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          <p className="mono-label text-[10px]">Month view</p>
          <h2 className="mt-1 text-sm font-semibold tracking-tight text-foreground">
            {monthLabel}
          </h2>
        </div>
        <Link
          href="/calendar"
          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-sky-600 dark:hover:text-sky-400"
        >
          <span>Full view</span>
          <ArrowUpRight className="size-3" aria-hidden="true" />
        </Link>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1 text-center">
        {WEEKDAY_INITIALS.map((label, idx) => (
          <span
            key={`${label}-${idx}`}
            className="py-1 font-mono text-[9.5px] uppercase text-muted-foreground"
          >
            {label}
          </span>
        ))}
        {Array.from({ length: leadingBlanks }).map((_, idx) => (
          <span key={`blank-${idx}`} aria-hidden="true" />
        ))}
        {Array.from({ length: daysInMonth }).map((_, idx) => {
          const day = idx + 1;
          const dateObj = new Date(monthAnchor.year, monthAnchor.month, day);
          const key = toLocalDateKey(dateObj);
          const hasEvents = (eventsByDate.get(key)?.length ?? 0) > 0;
          const isToday = key === monthAnchor.todayKey;
          const isSelected = key === activeKey;

          return (
            <button
              key={key}
              type="button"
              onClick={() => setSelectedKey(key)}
              aria-label={`${monthLabel} ${day}${hasEvents ? ", has campus events" : ""}`}
              aria-pressed={isSelected}
              className={`relative flex h-8 flex-col items-center justify-center rounded-lg font-mono text-[11px] transition-colors ${
                isToday
                  ? "bg-primary font-semibold text-primary-foreground shadow-2xs"
                  : isSelected
                    ? "border border-sky-500/40 bg-sky-500/12 text-sky-700 dark:text-sky-300"
                    : "text-foreground hover:bg-secondary"
              }`}
            >
              <span>{day}</span>
              {hasEvents && (
                <span
                  className={`mt-0.5 size-1 rounded-full ${
                    isToday ? "bg-primary-foreground" : "bg-sky-500 dark:bg-sky-400"
                  }`}
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-3 border-t border-border pt-3">
        {activeEvents.length === 0 ? (
          <p className="text-[11.5px] text-muted-foreground">
            No scheduled events on{" "}
            <span className="font-mono text-foreground">{activeKey}</span>.
          </p>
        ) : (
          <ul className="space-y-2">
            {activeEvents.slice(0, 3).map((evt) => (
              <li key={evt.id} className="text-xs">
                <Link
                  href={`/events/${evt.id}`}
                  className="block font-medium text-foreground transition-colors hover:text-sky-600 dark:hover:text-sky-400"
                >
                  {evt.title}
                </Link>
                <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                  <MapPin className="size-2.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {evt.venue} ·{" "}
                    {formatEventTimeRange(evt.starts_at, evt.ends_at)}
                  </span>
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
