"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bookmark,
  Calendar,
  Clock3,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import {
  canCreateEvent,
  EVENT_CATEGORY_LABELS,
  EventStatusBadges,
  formatAttendeeSummary,
  formatEventDatePill,
  formatEventTimeRange,
  getRsvpControlState,
  getVisualForEvent,
  groupEventsByWeek,
  hasEventStarted,
} from "@/components/modules/event-shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  cancelRsvp,
  EventApiError,
  getEventAttendeeCount,
  listEvents,
  rsvpToEvent,
  saveEvent,
  unsaveEvent,
} from "@/lib/api/events";
import {
  EVENT_CATEGORIES,
  type CampusEventRecord,
  type EventCategory,
  type EventTabFilter,
} from "@/types/event";

const PAGE_SIZE = 12;

const TAB_ITEMS: Array<{ value: EventTabFilter; label: string }> = [
  { value: "all", label: "Scheduled" },
  { value: "going", label: "Going" },
  { value: "saved", label: "Saved" },
];

function EventsGridSkeleton() {
  return (
    <div
      className="grid gap-5 md:grid-cols-2 xl:grid-cols-3"
      role="status"
      aria-label="Loading events"
    >
      {Array.from({ length: 6 }, (_, index) => (
        <div
          key={index}
          className="overflow-hidden border border-border bg-card"
        >
          <Skeleton className="aspect-video w-full rounded-none" />
          <div className="space-y-3 p-5">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-6 w-3/4" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-11 w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

function EventCard({
  event,
  nowMs,
  isRsvpPending,
  isSavePending,
  onToggleRsvp,
  onToggleSave,
}: {
  event: CampusEventRecord;
  nowMs: number | null;
  isRsvpPending: boolean;
  isSavePending: boolean;
  onToggleRsvp: (event: CampusEventRecord) => void;
  onToggleSave: (event: CampusEventRecord) => void;
}) {
  const visual = getVisualForEvent(event);
  const rsvpState = getRsvpControlState(event, nowMs);
  const timeRange = formatEventTimeRange(event.starts_at, event.ends_at);

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xs transition-colors hover:border-sky-500/40 dark:bg-neutral-900/55">
      <Link
        href={`/events/${event.id}`}
        className="relative aspect-video overflow-hidden bg-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px]"
      >
        <Image
          src={visual.src}
          alt={visual.alt}
          fill
          sizes="(max-width: 720px) 100vw, (max-width: 1100px) 50vw, 560px"
          className="object-cover saturate-[0.92] transition-transform duration-300 group-hover:scale-[1.02]"
          style={{ objectPosition: visual.position ?? "center" }}
        />
        <span className="absolute left-3 top-3 rounded-md border border-white/20 bg-[#0c0e12]/85 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-slate-100 backdrop-blur-xs">
          {formatEventDatePill(event.starts_at)}
        </span>
      </Link>

      <div className="flex flex-1 flex-col justify-between gap-4 p-4 sm:p-5">
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <EventStatusBadges event={event} />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={isSavePending}
              aria-label={event.is_saved ? "Remove from saved" : "Save event"}
              aria-pressed={event.is_saved}
              onClick={() => onToggleSave(event)}
              className="h-11 w-11 shrink-0 -mr-2 -mt-2"
            >
              <Bookmark
                className={`size-4 ${
                  event.is_saved
                    ? "fill-accent-foreground text-accent-foreground"
                    : "text-muted-foreground"
                }`}
                aria-hidden="true"
              />
            </Button>
          </div>

          <div className="space-y-1.5">
            <h3 className="font-serif text-[19px] leading-snug tracking-[-0.01em] text-card-foreground">
              <Link
                href={`/events/${event.id}`}
                className="transition-colors hover:text-accent-foreground"
              >
                {event.title}
              </Link>
            </h3>
            {event.description && (
              <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                {event.description}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="grid gap-2 border-t border-border pt-3 text-xs text-muted-foreground sm:grid-cols-2">
            <span className="flex items-center gap-2">
              <Clock3 className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{timeRange}</span>
            </span>
            <span className="flex items-center gap-2">
              <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{event.venue}</span>
            </span>
            <span className="flex items-center gap-2 sm:col-span-2">
              <Users className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{formatAttendeeSummary(event)}</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant={rsvpState.variant}
              disabled={rsvpState.disabled || isRsvpPending}
              className="h-11 flex-1 justify-center"
              onClick={() => onToggleRsvp(event)}
              aria-pressed={event.is_rsvped}
            >
              {isRsvpPending ? "Updating..." : rsvpState.label}
            </Button>
            <Button asChild variant="outline" className="h-11 px-3">
              <Link href={`/events/${event.id}`}>Details</Link>
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}

export default function EventsExperience() {
  const router = useRouter();
  const { profile, loading: authLoading } = useAuth();
  const canCreate = canCreateEvent(profile?.role);

  const [tab, setTab] = React.useState<EventTabFilter>("all");
  const [category, setCategory] = React.useState<"all" | EventCategory>("all");
  const [query, setQuery] = React.useState("");
  const [debouncedQuery, setDebouncedQuery] = React.useState("");

  const [items, setItems] = React.useState<CampusEventRecord[]>([]);
  const [totalCount, setTotalCount] = React.useState(0);
  const [hasMore, setHasMore] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [nowMs, setNowMs] = React.useState<number | null>(null);

  const [loading, setLoading] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [pendingRsvpIds, setPendingRsvpIds] = React.useState<Set<string>>(
    () => new Set()
  );
  const [pendingSaveIds, setPendingSaveIds] = React.useState<Set<string>>(
    () => new Set()
  );

  const requestSeqRef = React.useRef(0);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query]);

  React.useEffect(() => {
    if (authLoading || !profile) return;

    let active = true;
    const reqId = ++requestSeqRef.current;

    const timer = window.setTimeout(async () => {
      if (!active || reqId !== requestSeqRef.current) return;

      setLoading(true);
      setLoadingMore(false);
      setError(null);
      setNowMs(Date.now());

      try {
        const result = await listEvents({
          search: debouncedQuery,
          tab,
          category,
          page: 1,
          pageSize: PAGE_SIZE,
        });
        if (!active || reqId !== requestSeqRef.current) return;
        setItems(result.items);
        setTotalCount(result.totalCount);
        setHasMore(result.hasMore);
        setPage(1);
      } catch (err: unknown) {
        if (!active || reqId !== requestSeqRef.current) return;
        const message =
          err instanceof EventApiError
            ? err.message
            : "Unable to load campus events. Please try again.";
        setError(message);
      } finally {
        if (active && reqId === requestSeqRef.current) {
          setLoading(false);
        }
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [authLoading, profile, debouncedQuery, tab, category, reloadNonce]);

  const handleLoadMore = async () => {
    if (loading || loadingMore || !hasMore) return;

    const reqId = ++requestSeqRef.current;
    const nextPage = page + 1;
    setLoadingMore(true);

    try {
      const result = await listEvents({
        search: debouncedQuery,
        tab,
        category,
        page: nextPage,
        pageSize: PAGE_SIZE,
      });

      if (reqId !== requestSeqRef.current) return;

      setItems((current) => {
        const seen = new Set(current.map((item) => item.id));
        const appended = result.items.filter((item) => !seen.has(item.id));
        return [...current, ...appended];
      });
      setTotalCount(result.totalCount);
      setHasMore(result.hasMore);
      setPage(nextPage);
    } catch (err: unknown) {
      if (reqId !== requestSeqRef.current) return;
      const message =
        err instanceof EventApiError
          ? err.message
          : "Unable to load more events.";
      toast.error(message);
    } finally {
      if (reqId === requestSeqRef.current) {
        setLoadingMore(false);
      }
    }
  };

  const handleToggleRsvp = async (target: CampusEventRecord) => {
    if (pendingRsvpIds.has(target.id)) return;

    setPendingRsvpIds((prev) => new Set(prev).add(target.id));

    try {
      if (target.is_rsvped) {
        const nextCount = await cancelRsvp(target.id);
        toast.success("RSVP cancelled");

        if (tab === "going") {
          setItems((current) => current.filter((item) => item.id !== target.id));
          setTotalCount((count) => Math.max(0, count - 1));
        } else {
          setItems((current) =>
            current.map((item) =>
              item.id === target.id
                ? { ...item, is_rsvped: false, attendee_count: nextCount }
                : item
            )
          );
        }
      } else {
        const nextCount = await rsvpToEvent(target.id);
        toast.success("Spot reserved");
        setItems((current) =>
          current.map((item) =>
            item.id === target.id
              ? { ...item, is_rsvped: true, attendee_count: nextCount }
              : item
          )
        );
      }
    } catch (err: unknown) {
      const message =
        err instanceof EventApiError
          ? err.message
          : "Unable to update your RSVP.";
      toast.error(message);

      try {
        const refreshedCount = await getEventAttendeeCount(target.id);
        setItems((current) =>
          current.map((item) =>
            item.id === target.id
              ? { ...item, attendee_count: refreshedCount }
              : item
          )
        );
      } catch {
        // Best-effort count refresh after conflict
      }
    } finally {
      setPendingRsvpIds((prev) => {
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
    }
  };

  const handleToggleSave = async (target: CampusEventRecord) => {
    if (pendingSaveIds.has(target.id)) return;

    setPendingSaveIds((prev) => new Set(prev).add(target.id));

    try {
      if (target.is_saved) {
        await unsaveEvent(target.id);
        toast.success("Removed from saved events");

        if (tab === "saved") {
          setItems((current) => current.filter((item) => item.id !== target.id));
          setTotalCount((count) => Math.max(0, count - 1));
        } else {
          setItems((current) =>
            current.map((item) =>
              item.id === target.id ? { ...item, is_saved: false } : item
            )
          );
        }
      } else {
        await saveEvent(target.id);
        toast.success("Event saved");
        setItems((current) =>
          current.map((item) =>
            item.id === target.id ? { ...item, is_saved: true } : item
          )
        );
      }
    } catch (err: unknown) {
      const message =
        err instanceof EventApiError
          ? err.message
          : "Unable to update saved events.";
      toast.error(message);
    } finally {
      setPendingSaveIds((prev) => {
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
    }
  };

  const featuredEvent =
    !loading &&
    !error &&
    tab === "all" &&
    category === "all" &&
    !debouncedQuery
      ? items.find(
          (item) =>
            item.status === "published" &&
            !hasEventStarted(item.starts_at, nowMs)
        ) ?? items[0] ?? null
      : null;

  const featuredVisual = featuredEvent ? getVisualForEvent(featuredEvent) : null;
  const featuredRsvp = featuredEvent
    ? getRsvpControlState(featuredEvent, nowMs)
    : null;

  const weekGroups = groupEventsByWeek(items, nowMs);
  const hasActiveFilters =
    tab !== "all" || category !== "all" || debouncedQuery.length > 0;

  return (
    <div className="space-y-8 sm:space-y-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <p className="eyebrow">Campus calendar</p>
          <h1 className="page-title mt-4">Make room for campus life.</h1>
          <p className="lede mt-3 max-w-2xl">
            Talks, workshops, competitions and campus gatherings. Browse the
            schedule and reserve a place.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {!loading && !error && (
            <p className="mono-label">
              {totalCount} {totalCount === 1 ? "event" : "events"}
            </p>
          )}
          {canCreate && (
            <Button asChild className="h-11 gap-2">
              <Link href="/events/new">
                <Plus className="size-4" aria-hidden="true" />
                <span>New event</span>
              </Link>
            </Button>
          )}
        </div>
      </header>

      {featuredEvent && featuredVisual && featuredRsvp && (
        <section
          className="grid overflow-hidden border border-border bg-card lg:grid-cols-[1.05fr_0.95fr]"
          aria-label="Featured event"
        >
          <div className="relative min-h-56 sm:min-h-72 lg:order-2">
            <Image
              src={featuredVisual.src}
              alt={featuredVisual.alt}
              fill
              priority
              sizes="(max-width: 1024px) 100vw, 50vw"
              className="object-cover"
              style={{ objectPosition: featuredVisual.position ?? "center" }}
            />
            <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 border-t border-white/15 bg-[#0c0e12]/85 p-3 text-slate-100 backdrop-blur-xs">
              <span className="font-mono text-[10px] uppercase tracking-[0.12em]">
                {featuredEvent.venue}
              </span>
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-slate-300">
                Featured
              </span>
            </div>
          </div>

          <div className="flex flex-col justify-center gap-5 p-5 sm:p-8 lg:order-1">
            <div className="flex flex-wrap items-center gap-2">
              <EventStatusBadges event={featuredEvent} />
              <span className="text-xs text-muted-foreground">
                {formatEventDatePill(featuredEvent.starts_at)}
              </span>
            </div>
            <div className="space-y-2">
              <p className="eyebrow">Coming up</p>
              <h2 className="font-serif text-[28px] leading-tight tracking-[-0.02em] sm:text-[34px]">
                <Link
                  href={`/events/${featuredEvent.id}`}
                  className="transition-colors hover:text-accent-foreground"
                >
                  {featuredEvent.title}
                </Link>
              </h2>
              {featuredEvent.description && (
                <p className="line-clamp-2 max-w-lg text-sm leading-relaxed text-muted-foreground">
                  {featuredEvent.description}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant={featuredRsvp.variant}
                disabled={
                  featuredRsvp.disabled || pendingRsvpIds.has(featuredEvent.id)
                }
                className="h-11 gap-2"
                onClick={() => void handleToggleRsvp(featuredEvent)}
                aria-pressed={featuredEvent.is_rsvped}
              >
                <Sparkles className="size-4" aria-hidden="true" />
                <span>
                  {pendingRsvpIds.has(featuredEvent.id)
                    ? "Updating..."
                    : featuredRsvp.label}
                </span>
              </Button>
              <Button asChild variant="outline" className="h-11">
                <Link href={`/events/${featuredEvent.id}`}>View details</Link>
              </Button>
              <span className="text-xs text-muted-foreground">
                {formatEventTimeRange(
                  featuredEvent.starts_at,
                  featuredEvent.ends_at
                )}{" "}
                · {formatAttendeeSummary(featuredEvent)}
              </span>
            </div>
          </div>
        </section>
      )}

      <section className="space-y-6" id="events" aria-label="Campus events">
        <div className="section-head flex flex-col gap-4 py-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="eyebrow">Schedule</p>
              <h2 className="font-serif text-[22px] leading-none tracking-[-0.02em]">
                Events by week
              </h2>
            </div>

            <Tabs
              value={tab}
              onValueChange={(value) => setTab(value as EventTabFilter)}
            >
              <TabsList className="h-11 max-w-full overflow-x-auto">
                {TAB_ITEMS.map((item) => (
                  <TabsTrigger key={item.value} value={item.value} className="px-0">
                    {item.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative sm:w-60">
              <Label htmlFor="events-search" className="sr-only">
                Search events by title or venue
              </Label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="events-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search title or venue"
                className="h-11 pl-9"
              />
            </div>

            <div className="sm:w-44">
              <Label htmlFor="events-category-filter" className="sr-only">
                Filter by category
              </Label>
              <Select
                value={category}
                onValueChange={(value) =>
                  setCategory(value as "all" | EventCategory)
                }
              >
                <SelectTrigger id="events-category-filter" className="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All categories</SelectItem>
                  {EVENT_CATEGORIES.map((item) => (
                    <SelectItem key={item} value={item}>
                      {EVENT_CATEGORY_LABELS[item]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        {authLoading || loading ? (
          <EventsGridSkeleton />
        ) : error ? (
          <ErrorState
            title="Unable to load events"
            description={error}
            onRetry={() => setReloadNonce((count) => count + 1)}
          />
        ) : weekGroups.length > 0 ? (
          <div className="space-y-10">
            {weekGroups.map((group) => (
              <section
                key={group.key}
                className="space-y-4"
                aria-label={group.label}
              >
                <div className="flex items-center justify-between gap-4 border-b border-border pb-2.5">
                  <h3 className="font-serif text-[20px] tracking-[-0.015em] text-foreground">
                    {group.label}
                  </h3>
                  <span className="mono-label text-[10px]">
                    {group.events.length}{" "}
                    {group.events.length === 1 ? "event" : "events"}
                  </span>
                </div>

                <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                  {group.events.map((event) => (
                    <EventCard
                      key={event.id}
                      event={event}
                      nowMs={nowMs}
                      isRsvpPending={pendingRsvpIds.has(event.id)}
                      isSavePending={pendingSaveIds.has(event.id)}
                      onToggleRsvp={(target) => void handleToggleRsvp(target)}
                      onToggleSave={(target) => void handleToggleSave(target)}
                    />
                  ))}
                </div>
              </section>
            ))}

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
              <p className="mono-label text-[10px]">
                Showing {items.length} of {totalCount}{" "}
                {totalCount === 1 ? "event" : "events"}
              </p>
              {hasMore && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMore()}
                >
                  {loadingMore ? "Loading more..." : "Load more"}
                </Button>
              )}
            </div>
          </div>
        ) : (
          <EmptyState
            icon={Calendar}
            title="No events found"
            description={
              tab === "going"
                ? "You have not reserved a seat for any matching events yet."
                : tab === "saved"
                  ? "No saved events match your current filters."
                  : hasActiveFilters
                    ? "Try clearing your search or category filter."
                    : "No campus events have been scheduled yet."
            }
            actionLabel={
              hasActiveFilters
                ? "Clear filters"
                : canCreate
                  ? "New event"
                  : undefined
            }
            onAction={
              hasActiveFilters
                ? () => {
                    setTab("all");
                    setCategory("all");
                    setQuery("");
                    setDebouncedQuery("");
                  }
                : canCreate
                  ? () => router.push("/events/new")
                  : undefined
            }
          />
        )}
      </section>
    </div>
  );
}
