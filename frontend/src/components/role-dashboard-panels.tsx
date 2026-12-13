"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, MapPin, Search } from "lucide-react";
import {
  CampusActivitySplineChart,
  DashboardMetricStrip,
  DashboardStatusCardsPanel,
  DashboardTopBar,
  type ActivityChartPoint,
} from "@/components/dashboard/campus-dashboard-ui";
import { ErrorState } from "@/components/ErrorState";
import {
  ANNOUNCEMENT_CATEGORY_LABELS,
  formatAnnouncementDate,
} from "@/components/modules/announcement-shared";
import {
  formatEventDatePill,
  formatEventTimeRange,
  getVisualForEvent,
} from "@/components/modules/event-shared";
import {
  formatRequestDate,
  REQUEST_CATEGORY_LABELS,
  RequestStatusBadge,
} from "@/components/modules/request-shared";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DashboardApiError,
  getAdminDashboardData,
  getFacultyDashboardData,
  type AdminDashboardData,
  type FacultyDashboardData,
} from "@/lib/api/dashboard";
import { getProfileDisplayName, type Profile } from "@/types/profile";

function DashboardFiguresSkeleton() {
  return (
    <div
      className="space-y-5"
      role="status"
      aria-label="Loading dashboard metrics"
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

function buildTimelineBuckets(
  dates: string[],
  unitLabel: string
): ActivityChartPoint[] {
  const counts = new Map<string, { label: string; sortTs: number; count: number }>();

  for (const iso of dates) {
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) continue;
    const d = new Date(ms);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const label = new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "2-digit",
    }).format(d);
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, { label, sortTs: d.getTime(), count: 1 });
    }
  }

  const sorted = Array.from(counts.values())
    .sort((a, b) => a.sortTs - b.sortTs)
    .slice(-6)
    .map((entry) => ({
      label: entry.label,
      value: entry.count,
      unitLabel,
    }));

  if (sorted.length >= 2) return sorted;
  if (sorted.length === 1) {
    return [{ label: "Earlier", value: 0, unitLabel }, sorted[0]];
  }
  return [
    { label: "Previous", value: 0, unitLabel },
    { label: "Current", value: 0, unitLabel },
  ];
}

function QuickLinksCard({
  links,
  note,
}: {
  links: Array<{ href: string; label: string }>;
  note?: string;
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5 dark:bg-neutral-900/55">
      <p className="mono-label text-[10px]">Quick actions</p>
      <ul className="mt-3 divide-y divide-border">
        {links.map((link) => (
          <li key={link.href}>
            <Link
              href={link.href}
              className="group flex items-center justify-between gap-3 py-2.5 text-xs font-medium text-foreground transition-colors hover:text-sky-600 dark:hover:text-sky-400"
            >
              <span>{link.label}</span>
              <ArrowRight className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-sky-600 dark:group-hover:text-sky-400" />
            </Link>
          </li>
        ))}
      </ul>
      {note && (
        <p className="mt-3 border-t border-border pt-3 text-[11px] leading-relaxed text-muted-foreground">
          {note}
        </p>
      )}
    </section>
  );
}

export function FacultyDashboard({
  profile,
  todayLabel,
}: {
  profile: Profile;
  todayLabel: string;
}) {
  const displayName = getProfileDisplayName(profile);
  const firstName = displayName.split(/\s+/)[0];

  const [data, setData] = React.useState<FacultyDashboardData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);
  const [activeTab, setActiveTab] = React.useState<
    "requests" | "announcements" | "events"
  >("requests");
  const [tableSearch, setTableSearch] = React.useState("");

  React.useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;
      if (!data) setLoading(true);
      setError(null);

      try {
        const result = await getFacultyDashboardData(profile.id);
        if (active) setData(result);
      } catch (err: unknown) {
        if (!active) return;
        setError(
          err instanceof DashboardApiError
            ? err.message
            : "Unable to load faculty dashboard metrics."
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
  }, [profile.id, reloadNonce]);

  if (loading) {
    return <DashboardFiguresSkeleton />;
  }

  if (error || !data) {
    return (
      <ErrorState
        title="Unable to load faculty dashboard"
        description={error ?? "Please try again."}
        onRetry={() => setReloadNonce((count) => count + 1)}
      />
    );
  }

  const timelineData = buildTimelineBuckets(
    [
      ...data.recentAnnouncements.map((a) => a.created_at),
      ...data.assignedRequests.map((r) => r.created_at),
      ...data.upcomingEvents.map((e) => e.starts_at),
    ],
    "items"
  );

  const q = tableSearch.trim().toLowerCase();
  const filteredRequests = !q
    ? data.assignedRequests
    : data.assignedRequests.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.reference_number.toLowerCase().includes(q)
      );
  const filteredAnnouncements = !q
    ? data.recentAnnouncements
    : data.recentAnnouncements.filter(
        (a) =>
          a.title.toLowerCase().includes(q) || a.body.toLowerCase().includes(q)
      );
  const filteredEvents = !q
    ? data.upcomingEvents
    : data.upcomingEvents.filter(
        (e) =>
          e.title.toLowerCase().includes(q) || e.venue.toLowerCase().includes(q)
      );

  const totalTracked =
    data.stats.publishedAnnouncements +
    data.stats.assignedOpenRequests +
    data.stats.upcomingOrganisedEvents +
    data.stats.unreadNotifications;

  return (
    <div className="space-y-5 animate-entrance">
      <DashboardTopBar
        title={`Welcome back, ${firstName}.`}
        subtitle={`${profile.department?.trim() || "Faculty account"} · Published notices, requests & events`}
        roleLabel="Faculty Edition"
        todayLabel={todayLabel}
        isRefreshing={isRefreshing}
        onRefresh={() => {
          setIsRefreshing(true);
          setReloadNonce((c) => c + 1);
        }}
        primaryAction={{ label: "Publish Notice", href: "/announcements/new" }}
      />

      <div className="grid grid-cols-1 items-stretch gap-4 sm:gap-5 lg:grid-cols-12">
        <article
          aria-label="Faculty workspace activity"
          className="flex flex-col justify-between rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5 lg:col-span-7 xl:col-span-8 dark:bg-neutral-900/55"
        >
          <div>
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="text-sm font-semibold tracking-tight text-foreground">
                  Faculty activity overview
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Assigned service requests, notices and upcoming events
                </p>
              </div>
              <Link
                href="/events/new"
                className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <span>Create event</span>
                <ArrowUpRight className="size-3" aria-hidden="true" />
              </Link>
            </div>

            <DashboardMetricStrip
              metrics={[
                {
                  label: "Published",
                  value: data.stats.publishedAnnouncements,
                  dotColor: "bg-sky-500",
                  href: "/announcements",
                },
                {
                  label: "Assigned",
                  value: data.stats.assignedOpenRequests,
                  dotColor: "bg-amber-500",
                  href: "/requests",
                },
                {
                  label: "Organised",
                  value: data.stats.upcomingOrganisedEvents,
                  dotColor: "bg-emerald-500",
                  href: "/events",
                },
                {
                  label: "Unread alerts",
                  value: data.stats.unreadNotifications,
                  dotColor: "bg-rose-500",
                  href: "/notifications",
                },
              ]}
            />

            <CampusActivitySplineChart
              data={timelineData}
              caption="Activity across recent notices, assigned requests & events"
            />
          </div>
        </article>

        <div className="lg:col-span-5 xl:col-span-4 flex">
          <DashboardStatusCardsPanel
            title="Faculty queue status"
            items={[
              {
                id: "published",
                title: "Published announcements",
                count: data.stats.publishedAnnouncements,
                variant: "blue",
                href: "/announcements",
              },
              {
                id: "events",
                title: "Upcoming events organised",
                count: data.stats.upcomingOrganisedEvents,
                variant: "emerald",
                href: "/events",
              },
              {
                id: "assigned",
                title: "Assigned open requests",
                count: data.stats.assignedOpenRequests,
                variant: "amber",
                href: "/requests",
              },
              {
                id: "notifications",
                title: "Unread notifications",
                count: data.stats.unreadNotifications,
                variant: "rose",
                href: "/notifications",
              },
            ]}
            footerLabel={`Total tracked: ${totalTracked} items`}
            footerAction={{ label: "Open Campus AI", href: "/assistant" }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
        <article
          aria-label="Faculty operational queues"
          className="rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5 lg:col-span-8 dark:bg-neutral-900/55"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3.5">
            <div className="inline-flex rounded-lg border border-border bg-background/70 p-0.5">
              <button
                type="button"
                onClick={() => setActiveTab("requests")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === "requests"
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Assigned requests ({data.assignedRequests.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("announcements")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === "announcements"
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Announcements ({data.recentAnnouncements.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("events")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === "events"
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Events ({data.upcomingEvents.length})
              </button>
            </div>

            <div className="relative w-44 sm:w-56">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                type="search"
                placeholder="Filter records..."
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                className="h-8 w-full rounded-lg border border-border bg-background/70 pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none"
                aria-label="Filter faculty records"
              />
            </div>
          </div>

          {activeTab === "requests" ? (
            filteredRequests.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No open requests are assigned to you.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-muted-foreground">
                  <thead>
                    <tr className="border-b border-border text-[11px] font-medium">
                      <th scope="col" className="px-3 py-3 font-normal">
                        Reference & Title
                      </th>
                      <th scope="col" className="px-3 py-3 font-normal">
                        Category
                      </th>
                      <th scope="col" className="px-3 py-3 font-normal">
                        Status
                      </th>
                      <th scope="col" className="px-3 py-3 text-right font-normal">
                        Created
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {filteredRequests.map((item) => (
                      <tr
                        key={item.id}
                        className="group transition-colors hover:bg-secondary/45"
                      >
                        <td className="px-3 py-3">
                          <Link
                            href={`/requests/${item.id}`}
                            className="font-medium text-foreground transition-colors group-hover:text-sky-600 dark:group-hover:text-sky-400"
                          >
                            <span className="font-mono text-[11px] text-sky-600 dark:text-sky-400">
                              {item.reference_number}
                            </span>{" "}
                            · {item.title}
                          </Link>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          {REQUEST_CATEGORY_LABELS[item.category]}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <RequestStatusBadge status={item.status} />
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-[11px] whitespace-nowrap">
                          {formatRequestDate(item.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : activeTab === "announcements" ? (
            filteredAnnouncements.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No announcements have been published by this account.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-muted-foreground">
                  <thead>
                    <tr className="border-b border-border text-[11px] font-medium">
                      <th scope="col" className="px-3 py-3 font-normal">
                        Title
                      </th>
                      <th scope="col" className="px-3 py-3 font-normal">
                        Category
                      </th>
                      <th scope="col" className="px-3 py-3 font-normal">
                        Status
                      </th>
                      <th scope="col" className="px-3 py-3 text-right font-normal">
                        Date
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {filteredAnnouncements.map((item) => (
                      <tr
                        key={item.id}
                        className="group transition-colors hover:bg-secondary/45"
                      >
                        <td className="max-w-[280px] px-3 py-3">
                          <Link
                            href={`/announcements/${item.id}`}
                            className="block font-medium text-foreground transition-colors group-hover:text-sky-600 dark:group-hover:text-sky-400"
                          >
                            {item.title}
                          </Link>
                          <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                            {item.body}
                          </p>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          {ANNOUNCEMENT_CATEGORY_LABELS[item.category]}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <Badge variant="outline">Published</Badge>
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-[11px] whitespace-nowrap">
                          {formatAnnouncementDate(item.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : filteredEvents.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              No upcoming published events are linked to this account.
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
                    <th scope="col" className="px-3 py-3 text-right font-normal">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredEvents.map((event) => {
                    const visual = getVisualForEvent(event);
                    return (
                      <tr
                        key={event.id}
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
                                href={`/events/${event.id}`}
                                className="block truncate font-medium text-foreground transition-colors group-hover:text-sky-600 dark:group-hover:text-sky-400"
                              >
                                {event.title}
                              </Link>
                              <p className="mt-0.5 flex items-center gap-1 truncate text-[11px]">
                                <MapPin className="size-2.5 shrink-0" aria-hidden="true" />
                                <span>{event.venue}</span>
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 font-mono text-[11px] whitespace-nowrap">
                          {formatEventDatePill(event.starts_at)} ·{" "}
                          {formatEventTimeRange(event.starts_at, event.ends_at)}
                        </td>
                        <td className="px-3 py-3 text-right whitespace-nowrap">
                          <Link
                            href={`/events/${event.id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:border-sky-500/40"
                          >
                            <span>Manage</span>
                            <ArrowRight className="size-3" aria-hidden="true" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </article>

        <div className="lg:col-span-4">
          <QuickLinksCard
            links={[
              { href: "/announcements/new", label: "Publish an announcement" },
              { href: "/events/new", label: "Create an event" },
              { href: "/requests", label: "Review assigned requests" },
              { href: "/assistant", label: "Ask Campus Intelligence" },
            ]}
            note="Faculty updates appear immediately to targeted departments and study years."
          />
        </div>
      </div>
    </div>
  );
}

export function AdminDashboard({
  profile,
  todayLabel,
}: {
  profile: Profile;
  todayLabel: string;
}) {
  const displayName = getProfileDisplayName(profile);
  const firstName = displayName.split(/\s+/)[0];

  const [data, setData] = React.useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);
  const [activeTab, setActiveTab] = React.useState<"requests" | "moderation">(
    "requests"
  );
  const [tableSearch, setTableSearch] = React.useState("");

  React.useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;
      if (!data) setLoading(true);
      setError(null);

      try {
        const result = await getAdminDashboardData();
        if (active) setData(result);
      } catch (err: unknown) {
        if (!active) return;
        setError(
          err instanceof DashboardApiError
            ? err.message
            : "Unable to load admin dashboard metrics."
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
  }, [reloadNonce]);

  if (loading) {
    return <DashboardFiguresSkeleton />;
  }

  if (error || !data) {
    return (
      <ErrorState
        title="Unable to load admin dashboard"
        description={error ?? "Please try again."}
        onRetry={() => setReloadNonce((count) => count + 1)}
      />
    );
  }

  const timelineData = buildTimelineBuckets(
    [
      ...data.recentRequests.map((r) => r.created_at),
      ...data.recentOpenReports.map((rep) => rep.created_at),
    ],
    "items"
  );

  const q = tableSearch.trim().toLowerCase();
  const filteredRequests = !q
    ? data.recentRequests
    : data.recentRequests.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.reference_number.toLowerCase().includes(q) ||
          r.requester_name.toLowerCase().includes(q)
      );
  const filteredReports = !q
    ? data.recentOpenReports
    : data.recentOpenReports.filter(
        (rep) =>
          (rep.target_preview ?? "").toLowerCase().includes(q) ||
          rep.reason.toLowerCase().includes(q) ||
          rep.reporter_name.toLowerCase().includes(q)
      );

  const totalGovernanceItems =
    data.stats.documentsPendingApproval +
    data.stats.openServiceRequests +
    data.stats.moderationQueue;

  return (
    <div className="space-y-5 animate-entrance">
      <DashboardTopBar
        title={`Welcome back, ${firstName}.`}
        subtitle={`${profile.department?.trim() || "Campus Administration"} · Directory, approvals & moderation`}
        roleLabel="Administration"
        todayLabel={todayLabel}
        isRefreshing={isRefreshing}
        onRefresh={() => {
          setIsRefreshing(true);
          setReloadNonce((c) => c + 1);
        }}
        primaryAction={{ label: "Directory", href: "/users" }}
      />

      <div className="grid grid-cols-1 items-stretch gap-4 sm:gap-5 lg:grid-cols-12">
        <article
          aria-label="Campus administration overview"
          className="flex flex-col justify-between rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5 lg:col-span-7 xl:col-span-8 dark:bg-neutral-900/55"
        >
          <div>
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h2 className="text-sm font-semibold tracking-tight text-foreground">
                  Governance & service desk activity
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Live user directory, pending AI document versions and moderation queues
                </p>
              </div>
              <Link
                href="/documents"
                className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <span>Documents</span>
                <ArrowUpRight className="size-3" aria-hidden="true" />
              </Link>
            </div>

            <DashboardMetricStrip
              metrics={[
                {
                  label: "Directory",
                  value: data.stats.totalUsers,
                  dotColor: "bg-sky-500",
                  href: "/users",
                },
                {
                  label: "Open requests",
                  value: data.stats.openServiceRequests,
                  dotColor: "bg-emerald-500",
                  href: "/requests",
                },
                {
                  label: "Pending docs",
                  value: data.stats.documentsPendingApproval,
                  dotColor: "bg-amber-500",
                  href: "/documents",
                },
                {
                  label: "Moderation",
                  value: data.stats.moderationQueue,
                  dotColor: "bg-rose-500",
                  href: "/moderation",
                },
              ]}
            />

            <CampusActivitySplineChart
              data={timelineData}
              caption="Recent service desk & moderation submissions by date"
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sky-500/25 bg-sky-500/8 px-3.5 py-2.5 text-xs dark:border-sky-400/25 dark:bg-sky-500/10">
            <span className="text-foreground">
              {data.stats.documentsPendingApproval === 0
                ? "All uploaded document versions have been reviewed."
                : `${data.stats.documentsPendingApproval} document version${
                    data.stats.documentsPendingApproval === 1 ? "" : "s"
                  } awaiting approval for Campus Intelligence.`}
            </span>
            <Link
              href="/documents"
              className="inline-flex items-center gap-1 font-medium text-sky-700 hover:underline dark:text-sky-300"
            >
              <span>Review library</span>
              <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          </div>
        </article>

        <div className="lg:col-span-5 xl:col-span-4 flex">
          <DashboardStatusCardsPanel
            title="Operations by queue"
            items={[
              {
                id: "users",
                title: "Registered accounts",
                count: data.stats.totalUsers,
                variant: "blue",
                href: "/users",
              },
              {
                id: "requests",
                title: "Open service requests",
                count: data.stats.openServiceRequests,
                variant: "emerald",
                href: "/requests",
              },
              {
                id: "docs",
                title: "Pending doc approvals",
                count: data.stats.documentsPendingApproval,
                variant: "amber",
                href: "/documents",
              },
              {
                id: "moderation",
                title: "Moderation queue",
                count: data.stats.moderationQueue,
                variant: "rose",
                href: "/moderation",
              },
            ]}
            footerLabel={`Active items needing review: ${totalGovernanceItems}`}
            footerAction={{ label: "Open Moderation", href: "/moderation" }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
        <article
          aria-label="Admin operational queues"
          className="rounded-xl border border-border bg-card p-4 shadow-2xs sm:p-5 lg:col-span-8 dark:bg-neutral-900/55"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3.5">
            <div className="inline-flex rounded-lg border border-border bg-background/70 p-0.5">
              <button
                type="button"
                onClick={() => setActiveTab("requests")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === "requests"
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Service requests ({data.recentRequests.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("moderation")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === "moderation"
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Moderation queue ({data.recentOpenReports.length})
              </button>
            </div>

            <div className="relative w-44 sm:w-56">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                type="search"
                placeholder="Filter queue..."
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                className="h-8 w-full rounded-lg border border-border bg-background/70 pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none"
                aria-label="Filter admin queue"
              />
            </div>
          </div>

          {activeTab === "requests" ? (
            filteredRequests.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No service requests match your filter.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-muted-foreground">
                  <thead>
                    <tr className="border-b border-border text-[11px] font-medium">
                      <th scope="col" className="px-3 py-3 font-normal">
                        Request
                      </th>
                      <th scope="col" className="px-3 py-3 font-normal">
                        Requester
                      </th>
                      <th scope="col" className="px-3 py-3 font-normal">
                        Category
                      </th>
                      <th scope="col" className="px-3 py-3 font-normal">
                        Status
                      </th>
                      <th scope="col" className="px-3 py-3 text-right font-normal">
                        Submitted
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {filteredRequests.map((item) => (
                      <tr
                        key={item.id}
                        className="group transition-colors hover:bg-secondary/45"
                      >
                        <td className="px-3 py-3">
                          <Link
                            href={`/requests/${item.id}`}
                            className="font-medium text-foreground transition-colors group-hover:text-sky-600 dark:group-hover:text-sky-400"
                          >
                            <span className="font-mono text-[11px] text-sky-600 dark:text-sky-400">
                              {item.reference_number}
                            </span>{" "}
                            · {item.title}
                          </Link>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-foreground">
                          {item.requester_name}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          {REQUEST_CATEGORY_LABELS[item.category]}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <RequestStatusBadge status={item.status} />
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-[11px] whitespace-nowrap">
                          {formatRequestDate(item.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : filteredReports.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              No open content reports awaiting review.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-muted-foreground">
                <thead>
                  <tr className="border-b border-border text-[11px] font-medium">
                    <th scope="col" className="px-3 py-3 font-normal">
                      Reported item
                    </th>
                    <th scope="col" className="px-3 py-3 font-normal">
                      Source
                    </th>
                    <th scope="col" className="px-3 py-3 font-normal">
                      Reporter
                    </th>
                    <th scope="col" className="px-3 py-3 text-right font-normal">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredReports.map((report) => (
                    <tr
                      key={report.id}
                      className="group transition-colors hover:bg-secondary/45"
                    >
                      <td className="max-w-[260px] px-3 py-3">
                        <Link
                          href="/moderation"
                          className="block font-medium text-foreground transition-colors group-hover:text-sky-600 dark:group-hover:text-sky-400"
                        >
                          {report.target_preview || "Reported campus item"}
                        </Link>
                        <p className="mt-0.5 line-clamp-1 text-[11px]">
                          Reason: {report.reason}
                        </p>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {report.target_type === "announcement"
                          ? "Announcement"
                          : "CampusFind post"}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {report.reporter_name}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <Badge variant="outline">Open</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>

        <div className="lg:col-span-4">
          <QuickLinksCard
            links={[
              { href: "/users", label: "Manage user directory" },
              { href: "/documents", label: "Approve AI knowledge documents" },
              { href: "/requests", label: "Review service requests" },
              { href: "/announcements/new", label: "Publish official announcement" },
              { href: "/assistant", label: "Test Campus Intelligence" },
            ]}
            note="Only admin-approved document versions are indexed for cited assistant responses."
          />
        </div>
      </div>
    </div>
  );
}
