"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  Pin,
  Search,
  Send,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import {
  CampusActivitySplineChart,
  DashboardMetricStrip,
  DashboardStatusCardsPanel,
  DashboardTopBar,
  type ActivityChartPoint,
} from "@/components/dashboard/campus-dashboard-ui";
import { DashboardMiniCalendar } from "@/components/dashboard-calendar-card";
import { ErrorState } from "@/components/ErrorState";
import {
  ANNOUNCEMENT_CATEGORY_LABELS,
  formatAnnouncementDate,
} from "@/components/modules/announcement-shared";
import {
  formatEventCountdown,
  formatEventDatePill,
  formatEventTimeRange,
  getRsvpControlState,
  getVisualForEvent,
} from "@/components/modules/event-shared";
import {
  AdminDashboard,
  FacultyDashboard,
} from "@/components/role-dashboard-panels";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DashboardApiError,
  getStudentDashboardData,
  type StudentDashboardData,
} from "@/lib/api/dashboard";
import { cancelRsvp, EventApiError, rsvpToEvent } from "@/lib/api/events";
import type { CampusEventRecord } from "@/types/event";
import { getProfileDisplayName } from "@/types/profile";

function StudentDashboardSkeleton() {
  return (
    <div
      className="space-y-5"
      role="status"
      aria-label="Loading student dashboard"
    >
      <div className="border-b border-border pb-5">
        <Skeleton className="h-5 w-44 rounded-full" />
        <Skeleton className="mt-3 h-9 w-72 max-w-full rounded-lg" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Skeleton className="h-80 w-full rounded-xl lg:col-span-8" />
        <Skeleton className="h-80 w-full rounded-xl lg:col-span-4" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Skeleton className="h-72 w-full rounded-xl lg:col-span-8" />
        <Skeleton className="h-72 w-full rounded-xl lg:col-span-4" />
      </div>
    </div>
  );
}

function buildStudentScheduleChart(
  calendarEvents: StudentDashboardData["calendarEvents"],
  nowMs: number | null
): ActivityChartPoint[] {
  const anchor = nowMs ? new Date(nowMs) : new Date();
  const points: ActivityChartPoint[] = [];

  for (let offset = 0; offset < 7; offset += 1) {
    const day = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + offset);
    const dayStart = day.getTime();
    const dayEnd = dayStart + 24 * 60 * 60 * 1000;

    const count = calendarEvents.filter((evt) => {
      const ts = Date.parse(evt.starts_at);
      return !Number.isNaN(ts) && ts >= dayStart && ts < dayEnd;
    }).length;

    const label = new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "2-digit",
    }).format(day);

    points.push({
      label,
      value: count,
      unitLabel: count === 1 ? "event" : "events",
    });
  }

  return points;
}

export default function DashboardPage() {
  const router = useRouter();
  const { profile, loading: authLoading } = useAuth();
  const role = profile?.role ?? "student";

  const [todayLabel, setTodayLabel] = React.useState("");
  const [nowMs, setNowMs] = React.useState<number | null>(null);
  const [studentData, setStudentData] =
    React.useState<StudentDashboardData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);
  const [assistantQuery, setAssistantQuery] = React.useState("");
  const [feedTab, setFeedTab] = React.useState<"notices" | "events">("notices");
  const [tableSearch, setTableSearch] = React.useState("");
  const [pendingRsvpIds, setPendingRsvpIds] = React.useState<Set<string>>(
    () => new Set()
  );

  React.useEffect(() => {
    const syncTime = () => {
      const currentMs = Date.now();
      setNowMs(currentMs);
      setTodayLabel(
        new Intl.DateTimeFormat("en-US", {
          weekday: "short",
          day: "numeric",
          month: "short",
          year: "numeric",
        }).format(currentMs)
      );
    };

    const timer = window.setTimeout(syncTime, 0);
    const interval = window.setInterval(syncTime, 60_000);

    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, []);

  React.useEffect(() => {
    if (authLoading || !profile) return;
    if (profile.role !== "student") return;

    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;

      if (!studentData) setLoading(true);
      setError(null);

      try {
        const result = await getStudentDashboardData(profile.id);
        if (active) setStudentData(result);
      } catch (err: unknown) {
        if (!active) return;
        setError(
          err instanceof DashboardApiError
            ? err.message
            : "Unable to load your dashboard. Please try again."
        );
      } finally {
        if (active) {
          setLoading(false);
          setIsRefreshing(false);
        }
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, profile, reloadNonce]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    setReloadNonce((count) => count + 1);
  };

  const handleRsvp = async (eventItem: CampusEventRecord) => {
    if (pendingRsvpIds.has(eventItem.id)) return;
    setPendingRsvpIds((prev) => new Set(prev).add(eventItem.id));

    try {
      if (eventItem.is_rsvped) {
        const nextCount = await cancelRsvp(eventItem.id);
        toast.success(`RSVP cancelled for ${eventItem.title}`);
        setStudentData((prev) =>
          prev
            ? {
                ...prev,
                upcomingEvents: prev.upcomingEvents.map((evt) =>
                  evt.id === eventItem.id
                    ? { ...evt, is_rsvped: false, attendee_count: nextCount }
                    : evt
                ),
              }
            : prev
        );
      } else {
        const nextCount = await rsvpToEvent(eventItem.id);
        toast.success(`RSVP confirmed for ${eventItem.title}`);
        setStudentData((prev) =>
          prev
            ? {
                ...prev,
                upcomingEvents: prev.upcomingEvents.map((evt) =>
                  evt.id === eventItem.id
                    ? { ...evt, is_rsvped: true, attendee_count: nextCount }
                    : evt
                ),
              }
            : prev
        );
      }
    } catch (err: unknown) {
      toast.error(
        err instanceof EventApiError ? err.message : "Unable to update RSVP."
      );
    } finally {
      setPendingRsvpIds((prev) => {
        const next = new Set(prev);
        next.delete(eventItem.id);
        return next;
      });
    }
  };

  const handleAssistantSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = assistantQuery.trim();
    if (!trimmed) return;
    router.push(`/assistant?q=${encodeURIComponent(trimmed)}`);
  };

  if (authLoading || !profile) {
    return <StudentDashboardSkeleton />;
  }

  if (role === "faculty") {
    return <FacultyDashboard profile={profile} todayLabel={todayLabel} />;
  }

  if (role === "admin") {
    return <AdminDashboard profile={profile} todayLabel={todayLabel} />;
  }

  if (loading) {
    return <StudentDashboardSkeleton />;
  }

  if (error || !studentData) {
    return (
      <ErrorState
        title="Unable to load student dashboard"
        description={error ?? "Please try again."}
        onRetry={() => setReloadNonce((count) => count + 1)}
      />
    );
  }

  const firstName = getProfileDisplayName(profile).split(/\s+/)[0];
  const { stats, latestAnnouncements, upcomingEvents, calendarEvents } =
    studentData;

  const rsvpedCount = upcomingEvents.filter((evt) => evt.is_rsvped).length;
  const upNextEvent =
    upcomingEvents.find((evt) => evt.is_rsvped) ?? upcomingEvents[0] ?? null;
  const upNextCountdown = upNextEvent
    ? formatEventCountdown(upNextEvent.starts_at, nowMs)
    : "";

  const chartData = buildStudentScheduleChart(calendarEvents, nowMs);

  const normalizedSearch = tableSearch.trim().toLowerCase();
  const filteredAnnouncements = !normalizedSearch
    ? latestAnnouncements
    : latestAnnouncements.filter(
        (ann) =>
          ann.title.toLowerCase().includes(normalizedSearch) ||
          ann.body.toLowerCase().includes(normalizedSearch) ||
          ann.author_name.toLowerCase().includes(normalizedSearch)
      );

  const filteredEvents = !normalizedSearch
    ? upcomingEvents
    : upcomingEvents.filter(
        (evt) =>
          evt.title.toLowerCase().includes(normalizedSearch) ||
          evt.venue.toLowerCase().includes(normalizedSearch)
      );

  const totalTracked =
    stats.unreadAnnouncements +
    stats.eventsNext7Days +
    stats.openRequests +
    stats.campusFindUpdates;

  return (
    <div className="space-y-5 animate-entrance">
      <DashboardTopBar
        title={`Welcome back, ${firstName}.`}
        subtitle={`${profile.department?.trim() || "Student account"}${profile.study_year ? ` · Year ${profile.study_year}` : ""} · Campus Portal`}
        roleLabel="Student Edition"
        todayLabel={todayLabel}
        isRefreshing={isRefreshing}
        onRefresh={handleRefresh}
        primaryAction={{ label: "New Request", href: "/requests/new" }}
      />

      {/* Top Row: Campus Overview + Status Cards */}
      <div className="grid grid-cols-1 items-stretch gap-4 sm:gap-5 lg:grid-cols-12">
        {/* Card 1: Campus Pulse & Activity */}
        <article
          aria-label="Campus briefing and activity"
          className="flex flex-col justify-between rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5 lg:col-span-7 xl:col-span-8 dark:bg-neutral-900/55"
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <h2 className="text-sm font-semibold tracking-tight text-foreground">
                  Campus overview & 7-day schedule
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {stats.unreadAnnouncements} unread notices · {stats.eventsNext7Days} upcoming events · {stats.openRequests} open requests
                </p>
              </div>
              <Link
                href="/calendar"
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-background/60 px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-sky-500/40 hover:text-foreground"
              >
                <Calendar className="size-3 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                <span>Calendar</span>
              </Link>
            </div>

            <DashboardMetricStrip
              metrics={[
                {
                  label: "Unread",
                  value: stats.unreadAnnouncements,
                  dotColor: "bg-sky-500",
                  href: "/announcements",
                },
                {
                  label: "Events (7d)",
                  value: stats.eventsNext7Days,
                  dotColor: "bg-emerald-500",
                  href: "/events",
                },
                {
                  label: "Going",
                  value: rsvpedCount,
                  dotColor: "bg-blue-500",
                  href: "/events",
                },
                {
                  label: "Requests",
                  value: stats.openRequests,
                  dotColor: "bg-amber-500",
                  href: "/requests",
                },
                {
                  label: "CampusFind",
                  value: stats.campusFindUpdates,
                  dotColor: "bg-rose-500",
                  href: "/campusfind",
                },
              ]}
            />

            <CampusActivitySplineChart
              data={chartData}
              caption="Scheduled campus events over the next 7 days"
            />
          </div>

          <div className="mt-4 space-y-3 border-t border-border pt-4">
            {upNextEvent && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sky-500/25 bg-sky-500/8 px-3.5 py-2.5 dark:border-sky-400/25 dark:bg-sky-500/10">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] font-medium uppercase tracking-wider text-sky-700 dark:text-sky-300">
                      <Clock className="size-3" aria-hidden="true" />
                      Up next
                    </span>
                    {upNextCountdown && (
                      <span className="rounded bg-background/90 px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground">
                        {upNextCountdown}
                      </span>
                    )}
                    {upNextEvent.is_rsvped && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="size-2.5" aria-hidden="true" />
                        Going
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs font-semibold text-foreground">
                    {upNextEvent.title}
                  </p>
                  <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                    <MapPin className="size-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {formatEventDatePill(upNextEvent.starts_at)} ·{" "}
                      {formatEventTimeRange(upNextEvent.starts_at, upNextEvent.ends_at)} ·{" "}
                      {upNextEvent.venue}
                    </span>
                  </p>
                </div>
                <Button asChild variant="outline" size="sm" className="h-8 shrink-0 rounded-lg">
                  <Link href={`/events/${upNextEvent.id}`}>
                    Open
                    <ArrowRight className="size-3" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            )}

            {/* Inline Campus Intelligence Bar */}
            <form
              onSubmit={handleAssistantSubmit}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-background/70 p-2"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <Sparkles
                  className="ml-1.5 size-4 shrink-0 text-sky-600 dark:text-sky-400"
                  aria-hidden="true"
                />
                <Input
                  type="text"
                  placeholder="Ask Campus Intelligence about rules, deadlines, or rooms..."
                  value={assistantQuery}
                  onChange={(e) => setAssistantQuery(e.target.value)}
                  className="h-8 border-0 bg-transparent px-1 text-xs shadow-none focus-visible:ring-0 focus-visible:outline-none"
                  aria-label="Ask Campus Intelligence"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setAssistantQuery("What are the library hours during midterms?")
                  }
                  className="hidden rounded-md border border-border bg-card px-2 py-1 text-[10.5px] text-muted-foreground transition-colors hover:text-foreground xl:inline-flex"
                >
                  Library hours?
                </button>
                <Button type="submit" size="sm" className="h-8 rounded-lg px-3 text-xs">
                  <span>Ask</span>
                  <Send className="size-3" aria-hidden="true" />
                </Button>
              </div>
            </form>
          </div>
        </article>

        {/* Card 2: Workspace Status Breakdown */}
        <div className="lg:col-span-5 xl:col-span-4 flex">
          <DashboardStatusCardsPanel
            title="Campus items by status"
            items={[
              {
                id: "unread-notices",
                title: "Unread notices",
                detail: "in your feed",
                count: stats.unreadAnnouncements,
                variant: "blue",
                href: "/announcements",
              },
              {
                id: "events-7d",
                title: "Events next 7 days",
                detail: `${rsvpedCount} going`,
                count: stats.eventsNext7Days,
                variant: "emerald",
                href: "/events",
              },
              {
                id: "open-requests",
                title: "Open requests",
                detail: "service desk",
                count: stats.openRequests,
                variant: "amber",
                href: "/requests",
              },
              {
                id: "campusfind-updates",
                title: "CampusFind updates",
                detail: "lost & found",
                count: stats.campusFindUpdates,
                variant: "rose",
                href: "/campusfind",
              },
            ]}
            footerLabel={`Total tracked: ${totalTracked} active items`}
            footerAction={{ label: "Ask with citations", href: "/assistant" }}
          />
        </div>
      </div>

      {/* Bottom Row: Operational Feed Table + Mini Calendar & Shortcuts */}
      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
        {/* Operational Table */}
        <article
          aria-label="Campus feed and upcoming events"
          className="rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5 lg:col-span-8 dark:bg-neutral-900/55"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-border bg-background/70 p-0.5">
                <button
                  type="button"
                  onClick={() => setFeedTab("notices")}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    feedTab === "notices"
                      ? "bg-primary text-primary-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Latest notices ({latestAnnouncements.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFeedTab("events")}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    feedTab === "events"
                      ? "bg-primary text-primary-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Upcoming events ({upcomingEvents.length})
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative w-44 sm:w-56">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  placeholder={
                    feedTab === "notices" ? "Filter notices..." : "Filter events..."
                  }
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  className="h-8 w-full rounded-lg border border-border bg-background/70 pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none"
                  aria-label="Filter dashboard feed"
                />
              </div>
              <Link
                href={feedTab === "notices" ? "/announcements" : "/events"}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <span>All</span>
                <ArrowUpRight className="size-3" aria-hidden="true" />
              </Link>
            </div>
          </div>

          {feedTab === "notices" ? (
            filteredAnnouncements.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No announcements match your filter.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-muted-foreground">
                  <thead>
                    <tr className="border-b border-border text-[11px] font-medium">
                      <th scope="col" className="px-3 py-3 font-normal">
                        Notice
                      </th>
                      <th scope="col" className="px-3 py-3 font-normal">
                        Category
                      </th>
                      <th scope="col" className="px-3 py-3 font-normal">
                        Issued by
                      </th>
                      <th scope="col" className="px-3 py-3 font-normal">
                        Status
                      </th>
                      <th scope="col" className="px-3 py-3 text-right font-normal">
                        Published
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {filteredAnnouncements.map((ann) => (
                      <tr
                        key={ann.id}
                        className="group transition-colors hover:bg-secondary/45"
                      >
                        <td className="max-w-[280px] px-3 py-3">
                          <Link
                            href={`/announcements/${ann.id}`}
                            className="block font-medium text-foreground transition-colors group-hover:text-sky-600 dark:group-hover:text-sky-400"
                          >
                            {ann.title}
                          </Link>
                          <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                            {ann.body}
                          </p>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span className="rounded-full border border-border bg-background/70 px-2 py-0.5 font-mono text-[10px] text-foreground">
                            {ANNOUNCEMENT_CATEGORY_LABELS[ann.category]}
                          </span>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="text-foreground">{ann.author_name}</div>
                          <div className="font-mono text-[10px] uppercase text-muted-foreground">
                            {ann.author_role}
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            {ann.is_pinned && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                <Pin className="size-2.5" aria-hidden="true" />
                                Pinned
                              </span>
                            )}
                            {!ann.is_read ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-700 dark:text-sky-300">
                                Unread
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                                Read
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-[11px] whitespace-nowrap">
                          {formatAnnouncementDate(ann.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : filteredEvents.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              No upcoming events match your filter.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-muted-foreground">
                <thead>
                  <tr className="border-b border-border text-[11px] font-medium">
                    <th scope="col" className="px-3 py-3 font-normal">
                      Event
                    </th>
                    <th scope="col" className="px-3 py-3 font-normal">
                      Schedule
                    </th>
                    <th scope="col" className="px-3 py-3 font-normal">
                      Attendance
                    </th>
                    <th scope="col" className="px-3 py-3 text-right font-normal">
                      RSVP
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredEvents.map((evt) => {
                    const visual = getVisualForEvent(evt);
                    const rsvpState = getRsvpControlState(evt, nowMs);
                    const isBusy = pendingRsvpIds.has(evt.id);
                    const fillPercent =
                      evt.capacity && evt.capacity > 0
                        ? Math.min(
                            100,
                            Math.round((evt.attendee_count / evt.capacity) * 100)
                          )
                        : Math.min(100, evt.attendee_count * 10);

                    return (
                      <tr
                        key={evt.id}
                        className="group transition-colors hover:bg-secondary/45"
                      >
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-3">
                            <div className="relative size-10 shrink-0 overflow-hidden rounded-lg border border-border">
                              <Image
                                src={visual.src}
                                alt={visual.alt}
                                fill
                                sizes="40px"
                                className="object-cover"
                                style={{ objectPosition: visual.position ?? "center" }}
                              />
                            </div>
                            <div className="min-w-0">
                              <Link
                                href={`/events/${evt.id}`}
                                className="block truncate font-medium text-foreground transition-colors group-hover:text-sky-600 dark:group-hover:text-sky-400"
                              >
                                {evt.title}
                              </Link>
                              <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                                <MapPin className="size-2.5 shrink-0" aria-hidden="true" />
                                <span>{evt.venue}</span>
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="font-mono text-[11px] text-foreground">
                            {formatEventDatePill(evt.starts_at)}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {formatEventTimeRange(evt.starts_at, evt.ends_at)}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-20 overflow-hidden rounded-full bg-secondary">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-400"
                                style={{ width: `${fillPercent}%` }}
                              />
                            </div>
                            <span className="font-mono text-[11px] text-foreground">
                              {evt.attendee_count}
                              {evt.capacity ? `/${evt.capacity}` : ""}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={rsvpState.disabled || isBusy}
                            onClick={() => void handleRsvp(evt)}
                            aria-pressed={evt.is_rsvped}
                            aria-label={
                              evt.is_rsvped
                                ? `Cancel RSVP for ${evt.title}`
                                : `RSVP for ${evt.title}`
                            }
                            className={`inline-flex h-7 items-center gap-1 rounded-full border px-3 font-mono text-[10px] font-medium uppercase tracking-wider transition-colors disabled:opacity-50 ${
                              evt.is_rsvped
                                ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                                : "border-border bg-background/70 text-foreground hover:border-sky-500/40 hover:text-sky-600 dark:hover:text-sky-400"
                            }`}
                          >
                            {isBusy
                              ? "..."
                              : evt.is_rsvped
                                ? "Going"
                                : rsvpState.disabled
                                  ? rsvpState.label
                                  : "RSVP"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </article>

        {/* Right Column: Mini Calendar + Shortcuts */}
        <aside
          aria-label="Calendar and shortcuts"
          className="space-y-4 sm:space-y-5 lg:col-span-4"
        >
          <DashboardMiniCalendar events={calendarEvents} nowMs={nowMs} />

          <section className="rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5 dark:bg-neutral-900/55">
            <p className="mono-label text-[10px]">Quick actions</p>
            <ul className="mt-3 divide-y divide-border">
              {[
                { href: "/campusfind/new", label: "Report a lost item" },
                { href: "/requests/new", label: "Submit a service request" },
                { href: "/assistant", label: "Ask with verified citations" },
                { href: "/placements", label: "Explore placement drives" },
              ].map((action) => (
                <li key={action.href}>
                  <Link
                    href={action.href}
                    className="group flex items-center justify-between gap-3 py-2.5 text-xs font-medium text-foreground transition-colors hover:text-sky-600 dark:hover:text-sky-400"
                  >
                    <span>{action.label}</span>
                    <ArrowRight className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-sky-600 dark:group-hover:text-sky-400" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
