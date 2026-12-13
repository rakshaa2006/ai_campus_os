"use client";

import * as React from "react";
import Link from "next/link";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Columns3,
  LayoutGrid,
  MapPin,
  Plus,
} from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import {
  canCreateEvent,
  EVENT_CATEGORY_LABELS,
  EventStatusBadges,
  formatEventDatePill,
  formatEventTimeRange,
  toLocalDateKey,
} from "@/components/modules/event-shared";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EventApiError, listEvents } from "@/lib/api/events";
import {
  EVENT_CATEGORIES,
  EVENT_TAB_FILTERS,
  type CampusEventRecord,
  type EventCategory,
  type EventTabFilter,
} from "@/types/event";

type CalendarViewMode = "month" | "upcoming";

const WEEKDAY_HEADERS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const TAB_LABELS: Record<EventTabFilter, string> = {
  all: "All events",
  going: "My RSVPs",
  saved: "Saved",
};

function toEventLocalDateKey(isoString: string): string | null {
  const ms = Date.parse(isoString);
  if (Number.isNaN(ms)) return null;
  return toLocalDateKey(new Date(ms));
}

function getMondayStartOfWeekMs(ms: number): number {
  const d = new Date(ms);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + diff);
  return d.getTime();
}

interface MonthCell {
  dateKey: string;
  dayNumber: number;
  inCurrentMonth: boolean;
}

function buildMonthGrid(year: number, month: number): MonthCell[] {
  const firstOfMonth = new Date(year, month, 1);
  const startDayOfWeek = firstOfMonth.getDay(); // 0=Sun..6=Sat
  const leadingEmptyDays = startDayOfWeek === 0 ? 6 : startDayOfWeek - 1;
  const gridStart = new Date(year, month, 1 - leadingEmptyDays);

  const cells: MonthCell[] = [];
  for (let i = 0; i < 42; i++) {
    const cellDate = new Date(
      gridStart.getFullYear(),
      gridStart.getMonth(),
      gridStart.getDate() + i
    );
    cells.push({
      dateKey: toLocalDateKey(cellDate),
      dayNumber: cellDate.getDate(),
      inCurrentMonth: cellDate.getMonth() === month,
    });
  }
  return cells;
}

function CalendarSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading campus calendar">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
        <div className="space-y-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-9 w-64" />
        </div>
        <Skeleton className="h-10 w-40" />
      </div>
      <div className="grid grid-cols-7 gap-2">
        {Array.from({ length: 14 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full" />
        ))}
      </div>
    </div>
  );
}

export default function CampusCalendar() {
  const { profile, loading: authLoading } = useAuth();
  const showCreateButton = canCreateEvent(profile?.role);

  const [viewMode, setViewMode] = React.useState<CalendarViewMode>("month");
  const [tab, setTab] = React.useState<EventTabFilter>("all");
  const [category, setCategory] = React.useState<"all" | EventCategory>("all");

  const [nowMs, setNowMs] = React.useState<number | null>(null);
  const [visibleMonth, setVisibleMonth] = React.useState<{
    year: number;
    month: number;
  } | null>(null);
  const [selectedDateKey, setSelectedDateKey] = React.useState<string | null>(
    null
  );

  const [events, setEvents] = React.useState<CampusEventRecord[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      const current = new Date();
      setNowMs(current.getTime());
      const todayKey = toLocalDateKey(current);
      setVisibleMonth({ year: current.getFullYear(), month: current.getMonth() });
      setSelectedDateKey(todayKey);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  React.useEffect(() => {
    if (authLoading || !profile) return;
    let active = true;

    const timer = window.setTimeout(async () => {
      if (!active) return;
      setLoading(true);
      setError(null);

      try {
        const result = await listEvents({
          tab,
          category,
          page: 1,
          pageSize: 50,
        });
        if (!active) return;
        setEvents(result.items);
      } catch (err: unknown) {
        if (!active) return;
        setError(
          err instanceof EventApiError
            ? err.message
            : "Unable to load campus calendar."
        );
      } finally {
        if (active) setLoading(false);
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [authLoading, profile, tab, category, reloadNonce]);

  const eventsByDate = React.useMemo(() => {
    const map = new Map<string, CampusEventRecord[]>();
    for (const evt of events) {
      const key = toEventLocalDateKey(evt.starts_at);
      if (!key) continue;
      const list = map.get(key);
      if (list) list.push(evt);
      else map.set(key, [evt]);
    }
    return map;
  }, [events]);

  const upcomingBuckets = React.useMemo(() => {
    if (nowMs === null) {
      return {
        earlier: [] as CampusEventRecord[],
        thisWeek: [] as CampusEventRecord[],
        nextWeek: [] as CampusEventRecord[],
        later: [] as CampusEventRecord[],
      };
    }

    const weekMs = 7 * 24 * 60 * 60 * 1000;
    const thisWeekStart = getMondayStartOfWeekMs(nowMs);
    const nextWeekStart = thisWeekStart + weekMs;
    const twoWeeksStart = nextWeekStart + weekMs;

    const earlier: CampusEventRecord[] = [];
    const thisWeek: CampusEventRecord[] = [];
    const nextWeek: CampusEventRecord[] = [];
    const later: CampusEventRecord[] = [];

    for (const evt of events) {
      const startMs = Date.parse(evt.starts_at);
      if (Number.isNaN(startMs)) continue;
      if (startMs < nowMs && getMondayStartOfWeekMs(startMs) < thisWeekStart) {
        earlier.push(evt);
      } else if (startMs < nextWeekStart) {
        thisWeek.push(evt);
      } else if (startMs < twoWeeksStart) {
        nextWeek.push(evt);
      } else {
        later.push(evt);
      }
    }

    return { earlier, thisWeek, nextWeek, later };
  }, [events, nowMs]);

  const todayKey = nowMs !== null ? toLocalDateKey(new Date(nowMs)) : null;

  const monthCells = React.useMemo(() => {
    if (!visibleMonth) return [];
    return buildMonthGrid(visibleMonth.year, visibleMonth.month);
  }, [visibleMonth]);

  const monthHeading = visibleMonth
    ? new Intl.DateTimeFormat("en-US", {
        month: "long",
        year: "numeric",
      }).format(new Date(visibleMonth.year, visibleMonth.month, 1))
    : "Calendar";

  const shiftMonth = (delta: number) => {
    setVisibleMonth((prev) => {
      if (!prev) return prev;
      const next = new Date(prev.year, prev.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  const jumpToToday = () => {
    const now = new Date();
    setNowMs(now.getTime());
    setVisibleMonth({ year: now.getFullYear(), month: now.getMonth() });
    setSelectedDateKey(toLocalDateKey(now));
  };

  const selectedDayEvents = selectedDateKey
    ? eventsByDate.get(selectedDateKey) ?? []
    : [];

  const selectedDateHeading = React.useMemo(() => {
    if (!selectedDateKey) return "Selected day";
    const [y, m, d] = selectedDateKey.split("-").map(Number);
    if (!y || !m || !d) return selectedDateKey;
    return new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
    }).format(new Date(y, m - 1, d));
  }, [selectedDateKey]);

  if (authLoading || !profile || !visibleMonth) {
    return <CalendarSkeleton />;
  }

  return (
    <div className="space-y-8 animate-entrance">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
        <div>
          <p className="eyebrow">Campus schedule</p>
          <h1 className="page-title mt-4">Calendar.</h1>
          <p className="lede mt-3 max-w-2xl">
            Browse campus events across the month grid or track upcoming weeks at
            a glance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Calendar view mode"
            className="inline-flex border border-border bg-card"
          >
            <button
              type="button"
              onClick={() => setViewMode("month")}
              aria-pressed={viewMode === "month"}
              className={`inline-flex h-10 items-center gap-1.5 px-3 font-mono text-[10.5px] uppercase tracking-[0.12em] transition-colors ${
                viewMode === "month"
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-secondary hover:text-foreground"
              }`}
            >
              <LayoutGrid className="size-3.5" aria-hidden="true" />
              Month
            </button>
            <button
              type="button"
              onClick={() => setViewMode("upcoming")}
              aria-pressed={viewMode === "upcoming"}
              className={`inline-flex h-10 items-center gap-1.5 border-l border-border px-3 font-mono text-[10.5px] uppercase tracking-[0.12em] transition-colors ${
                viewMode === "upcoming"
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-secondary hover:text-foreground"
              }`}
            >
              <Columns3 className="size-3.5" aria-hidden="true" />
              Upcoming
            </button>
          </div>

          {showCreateButton && (
            <Button asChild className="h-10 gap-1.5">
              <Link href="/events/new">
                <Plus className="size-4" aria-hidden="true" />
                Create event
              </Link>
            </Button>
          )}
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Filter calendar scope"
          className="inline-flex flex-wrap border border-border bg-card"
        >
          {EVENT_TAB_FILTERS.map((item) => {
            const active = tab === item;
            return (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item)}
                className={`h-9 border-l border-border px-3.5 font-mono text-[10.5px] uppercase tracking-[0.12em] transition-colors first:border-l-0 ${
                  active
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                }`}
              >
                {TAB_LABELS[item]}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5" aria-label="Event category filter">
          <button
            type="button"
            onClick={() => setCategory("all")}
            aria-pressed={category === "all"}
            className={`h-8 border px-2.5 font-mono text-[10px] uppercase tracking-[0.12em] transition-colors ${
              category === "all"
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            All categories
          </button>
          {EVENT_CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                aria-pressed={active}
                className={`h-8 border px-2.5 font-mono text-[10px] uppercase tracking-[0.12em] transition-colors ${
                  active
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                {EVENT_CATEGORY_LABELS[cat]}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <CalendarSkeleton />
      ) : error ? (
        <ErrorState
          title="Unable to load campus calendar"
          description={error}
          onRetry={() => setReloadNonce((n) => n + 1)}
        />
      ) : viewMode === "month" ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-9"
                aria-label="Previous month"
                onClick={() => shiftMonth(-1)}
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-9"
                aria-label="Next month"
                onClick={() => shiftMonth(1)}
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </Button>
              <h2 className="ml-2 font-serif text-[22px] leading-none tracking-[-0.02em]">
                {monthHeading}
              </h2>
            </div>
            <Button
              type="button"
              variant="outline"
              className="h-9 mono-label text-[10px]"
              onClick={jumpToToday}
            >
              Today
            </Button>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            <div className="overflow-hidden border border-border bg-card lg:col-span-8">
              <div className="grid grid-cols-7 border-b border-border bg-secondary/60">
                {WEEKDAY_HEADERS.map((day) => (
                  <div
                    key={day}
                    className="border-l border-border px-2 py-2 text-center font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground first:border-l-0"
                  >
                    {day}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {monthCells.map((cell, index) => {
                  const dayEvents = eventsByDate.get(cell.dateKey) ?? [];
                  const isToday = todayKey === cell.dateKey;
                  const isSelected = selectedDateKey === cell.dateKey;
                  const isRowStart = index % 7 === 0;
                  const hasTopBorder = index >= 7;

                  return (
                    <div
                      key={cell.dateKey}
                      onClick={() => setSelectedDateKey(cell.dateKey)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedDateKey(cell.dateKey);
                        }
                      }}
                      aria-label={`${cell.dateKey}, ${dayEvents.length} event${dayEvents.length === 1 ? "" : "s"}`}
                      className={`min-h-[96px] cursor-pointer p-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                        isRowStart ? "" : "border-l border-border"
                      } ${hasTopBorder ? "border-t border-border" : ""} ${
                        isSelected
                          ? "bg-accent/50"
                          : cell.inCurrentMonth
                            ? "bg-card hover:bg-secondary/40"
                            : "bg-secondary/25 text-muted-foreground/60 hover:bg-secondary/40"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`inline-flex size-6 items-center justify-center font-mono text-[11px] ${
                            isToday
                              ? "bg-foreground font-semibold text-background"
                              : cell.inCurrentMonth
                                ? "text-foreground"
                                : "text-muted-foreground/60"
                          }`}
                        >
                          {cell.dayNumber}
                        </span>
                        {dayEvents.length > 0 && (
                          <span
                            className="size-1.5 rounded-full bg-accent-foreground"
                            aria-hidden="true"
                          />
                        )}
                      </div>

                      <div className="mt-1.5 space-y-1">
                        {dayEvents.slice(0, 2).map((evt) => (
                          <Link
                            key={evt.id}
                            href={`/events/${evt.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className={`block truncate border px-1.5 py-0.5 text-[10.5px] leading-tight transition-colors ${
                              evt.status === "cancelled"
                                ? "border-border bg-secondary/60 text-muted-foreground line-through"
                                : evt.is_rsvped
                                  ? "border-foreground bg-foreground text-background"
                                  : "border-border bg-background text-foreground hover:border-accent-foreground"
                            }`}
                          >
                            {evt.title}
                          </Link>
                        ))}
                        {dayEvents.length > 2 && (
                          <p className="px-1 font-mono text-[9.5px] text-muted-foreground">
                            +{dayEvents.length - 2} more
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <aside
              aria-label="Selected day events"
              className="border border-border bg-card p-5 lg:col-span-4"
            >
              <p className="mono-label text-[10px]">Day agenda</p>
              <h3 className="mt-2 font-serif text-[20px] leading-tight tracking-[-0.015em]">
                {selectedDateHeading}
              </h3>

              {selectedDayEvents.length === 0 ? (
                <p className="mt-4 border-t border-border pt-4 text-sm text-muted-foreground">
                  No campus events match the current filter on this date.
                </p>
              ) : (
                <ul className="mt-4 divide-y divide-border border-t border-border">
                  {selectedDayEvents.map((evt) => (
                    <li key={evt.id} className="py-4">
                      <EventStatusBadges event={evt} />
                      <h4 className="mt-2.5 font-serif text-[16px] leading-snug">
                        <Link
                          href={`/events/${evt.id}`}
                          className="hover:text-accent-foreground"
                        >
                          {evt.title}
                        </Link>
                      </h4>
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <MapPin className="size-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">
                          {evt.venue} · {formatEventTimeRange(evt.starts_at, evt.ends_at)}
                        </span>
                      </p>
                      <div className="mt-2.5">
                        <Link
                          href={`/events/${evt.id}`}
                          className="mono-label text-[10px] text-accent-foreground underline-offset-4 hover:underline"
                        >
                          Open event →
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </aside>
          </div>
        </div>
      ) : events.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No matching campus events"
          description="Try switching filters or view all published campus events."
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          {(
            [
              { key: "thisWeek", label: "This week", items: upcomingBuckets.thisWeek },
              { key: "nextWeek", label: "Next week", items: upcomingBuckets.nextWeek },
              { key: "later", label: "Later", items: upcomingBuckets.later },
              { key: "earlier", label: "Earlier", items: upcomingBuckets.earlier },
            ] as const
          ).map((column) => (
            <section
              key={column.key}
              aria-label={column.label}
              className="flex flex-col border border-border bg-card p-4"
            >
              <div className="flex items-center justify-between border-b border-border pb-3">
                <h2 className="font-serif text-[17px] leading-none tracking-[-0.01em]">
                  {column.label}
                </h2>
                <span className="mono-data border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                  {column.items.length}
                </span>
              </div>

              {column.items.length === 0 ? (
                <p className="py-6 text-xs text-muted-foreground">
                  Nothing scheduled here.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {column.items.map((evt) => (
                    <li key={evt.id} className="py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="mono-label text-[10px]">
                          {formatEventDatePill(evt.starts_at)}
                        </span>
                        <span className="mono-label text-[10px] text-accent-foreground">
                          {EVENT_CATEGORY_LABELS[evt.category]}
                        </span>
                      </div>
                      <h3 className="mt-1.5 text-[13.5px] font-medium leading-snug">
                        <Link
                          href={`/events/${evt.id}`}
                          className="transition-colors hover:text-accent-foreground"
                        >
                          {evt.title}
                        </Link>
                      </h3>
                      <p className="mt-1 text-[11.5px] text-muted-foreground">
                        {formatEventTimeRange(evt.starts_at, evt.ends_at)} ·{" "}
                        {evt.venue}
                      </p>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="mono-label text-[10px] text-muted-foreground">
                          {evt.is_rsvped
                            ? "Going"
                            : evt.is_saved
                              ? "Saved"
                              : evt.status === "cancelled"
                                ? "Cancelled"
                                : "Open"}
                        </span>
                        <Link
                          href={`/events/${evt.id}`}
                          className="mono-label text-[10px] hover:text-foreground"
                        >
                          Open →
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
