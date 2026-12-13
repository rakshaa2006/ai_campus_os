"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bell,
  Calendar,
  Check,
  CheckCheck,
  Compass,
  Megaphone,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  NotificationApiError,
} from "@/lib/api/notifications";
import type {
  NotificationFilter,
  NotificationRecord,
  NotificationType,
} from "@/types/notification";

const PAGE_SIZE = 20;

const FILTER_TABS: Array<{ value: NotificationFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "announcement", label: "Announcements" },
  { value: "event", label: "Events" },
  { value: "request", label: "Requests" },
  { value: "campusfind", label: "CampusFind" },
];

const TYPE_LABELS: Record<NotificationType, string> = {
  announcement: "Announcement",
  event: "Event",
  request: "Request",
  campusfind: "CampusFind",
  system: "System",
};

function getNotificationIcon(type: NotificationType) {
  switch (type) {
    case "announcement":
      return <Megaphone className="h-4 w-4" aria-hidden="true" />;
    case "event":
      return <Calendar className="h-4 w-4" aria-hidden="true" />;
    case "request":
      return <Wrench className="h-4 w-4" aria-hidden="true" />;
    case "campusfind":
      return <Compass className="h-4 w-4" aria-hidden="true" />;
    case "system":
      return <Bell className="h-4 w-4" aria-hidden="true" />;
  }
}

function formatNotificationTime(isoString: string): string {
  const ms = Date.parse(isoString);
  if (Number.isNaN(ms)) return "";

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(ms);
}

function NotificationsSkeleton() {
  return (
    <div
      className="divide-y divide-border border-y border-border"
      role="status"
      aria-label="Loading notifications"
    >
      {Array.from({ length: 5 }, (_, index) => (
        <div key={index} className="flex items-start gap-3.5 py-5">
          <Skeleton className="size-9 shrink-0" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3.5 w-3/4" />
          </div>
          <Skeleton className="h-10 w-20 shrink-0" />
        </div>
      ))}
    </div>
  );
}

export default function NotificationsPage() {
  const { profile, loading: authLoading } = useAuth();
  const role = profile?.role ?? "student";

  const [activeTab, setActiveTab] = React.useState<NotificationFilter>("all");
  const [items, setItems] = React.useState<NotificationRecord[]>([]);
  const [totalCount, setTotalCount] = React.useState(0);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [hasMore, setHasMore] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [todayStartMs, setTodayStartMs] = React.useState<number | null>(null);

  const [loading, setLoading] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [markingAll, setMarkingAll] = React.useState(false);
  const [togglingIds, setTogglingIds] = React.useState<Set<string>>(
    () => new Set()
  );
  const [error, setError] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const requestSeqRef = React.useRef(0);

  React.useEffect(() => {
    if (authLoading || !profile) return;

    let active = true;
    const reqId = ++requestSeqRef.current;

    const timer = window.setTimeout(async () => {
      if (!active || reqId !== requestSeqRef.current) return;

      setLoading(true);
      setLoadingMore(false);
      setError(null);

      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      setTodayStartMs(startOfToday.getTime());

      try {
        const [listRes, unread] = await Promise.all([
          listNotifications({
            filter: activeTab,
            page: 1,
            pageSize: PAGE_SIZE,
          }),
          getUnreadNotificationCount(),
        ]);

        if (!active || reqId !== requestSeqRef.current) return;

        setItems(listRes.items);
        setTotalCount(listRes.totalCount);
        setHasMore(listRes.hasMore);
        setPage(1);
        setUnreadCount(unread);
      } catch (err: unknown) {
        if (!active || reqId !== requestSeqRef.current) return;
        const message =
          err instanceof NotificationApiError
            ? err.message
            : "Unable to load notifications. Please try again.";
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
  }, [authLoading, profile, activeTab, reloadNonce]);

  const handleLoadMore = async () => {
    if (loading || loadingMore || !hasMore) return;

    const reqId = ++requestSeqRef.current;
    const nextPage = page + 1;
    setLoadingMore(true);

    try {
      const result = await listNotifications({
        filter: activeTab,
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
        err instanceof NotificationApiError
          ? err.message
          : "Unable to load more notifications.";
      toast.error(message);
    } finally {
      if (reqId === requestSeqRef.current) {
        setLoadingMore(false);
      }
    }
  };

  const handleToggleRead = async (notif: NotificationRecord) => {
    if (togglingIds.has(notif.id)) return;

    const nextRead = !notif.is_read;
    setTogglingIds((prev) => new Set(prev).add(notif.id));

    try {
      const updated = await markNotificationRead(notif.id, nextRead);

      setUnreadCount((count) =>
        nextRead ? Math.max(0, count - 1) : count + 1
      );

      if (activeTab === "unread" && updated.is_read) {
        setItems((current) => current.filter((item) => item.id !== updated.id));
        setTotalCount((count) => Math.max(0, count - 1));
      } else {
        setItems((current) =>
          current.map((item) => (item.id === updated.id ? updated : item))
        );
      }
    } catch (err: unknown) {
      const message =
        err instanceof NotificationApiError
          ? err.message
          : "Unable to update notification status.";
      toast.error(message);
    } finally {
      setTogglingIds((prev) => {
        const next = new Set(prev);
        next.delete(notif.id);
        return next;
      });
    }
  };

  const handleMarkAllRead = async () => {
    if (markingAll || unreadCount === 0) return;

    setMarkingAll(true);
    try {
      await markAllNotificationsRead();
      setUnreadCount(0);

      if (activeTab === "unread") {
        setItems([]);
        setTotalCount(0);
        setHasMore(false);
      } else {
        setItems((current) =>
          current.map((item) => ({ ...item, is_read: true }))
        );
      }
      toast.success("All notifications marked as read");
    } catch (err: unknown) {
      const message =
        err instanceof NotificationApiError
          ? err.message
          : "Unable to mark all notifications as read.";
      toast.error(message);
    } finally {
      setMarkingAll(false);
    }
  };

  const handleFollowLink = (notif: NotificationRecord) => {
    if (!notif.is_read && !togglingIds.has(notif.id)) {
      void markNotificationRead(notif.id, true)
        .then(() => {
          setUnreadCount((count) => Math.max(0, count - 1));
          setItems((current) =>
            activeTab === "unread"
              ? current.filter((item) => item.id !== notif.id)
              : current.map((item) =>
                  item.id === notif.id ? { ...item, is_read: true } : item
                )
          );
        })
        .catch(() => {
          // Best-effort read marking on navigation
        });
    }
  };

  const todayNotifications = items.filter((item) => {
    if (todayStartMs === null) return false;
    const ms = Date.parse(item.created_at);
    return !Number.isNaN(ms) && ms >= todayStartMs;
  });

  const earlierNotifications = items.filter((item) => {
    if (todayStartMs === null) return true;
    const ms = Date.parse(item.created_at);
    return Number.isNaN(ms) || ms < todayStartMs;
  });

  const renderNotificationRow = (notif: NotificationRecord) => {
    const isToggling = togglingIds.has(notif.id);
    const formattedTime = formatNotificationTime(notif.created_at);

    return (
      <div
        key={notif.id}
        className={`group relative flex flex-col gap-4 border-b border-border py-5 transition-colors sm:flex-row sm:items-start sm:justify-between ${
          !notif.is_read
            ? "border-l-2 border-l-accent-foreground pl-4 font-medium"
            : "text-muted-foreground"
        }`}
      >
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          <div
            className={`flex size-9 shrink-0 items-center justify-center border ${
              !notif.is_read
                ? "border-accent-foreground/35 text-accent-foreground"
                : "border-border text-muted-foreground"
            }`}
          >
            {getNotificationIcon(notif.type)}
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              {!notif.is_read && (
                <span
                  className="size-2 rounded-full bg-accent-foreground"
                  aria-hidden="true"
                />
              )}
              <span
                className={`text-sm font-semibold ${
                  !notif.is_read ? "text-foreground" : "text-muted-foreground"
                }`}
              >
                {notif.title}
              </span>
              <Badge variant="outline" className="rounded-[4px]">
                {TYPE_LABELS[notif.type]}
              </Badge>
              {formattedTime && (
                <time
                  dateTime={notif.created_at}
                  className="text-[11px] text-muted-foreground"
                >
                  {formattedTime}
                </time>
              )}
            </div>

            {notif.body && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                {notif.body}
              </p>
            )}

            {notif.link && (
              <div className="pt-1">
                <Link
                  href={notif.link}
                  onClick={() => handleFollowLink(notif)}
                  className="link-mark inline-flex min-h-11 items-center gap-1 text-xs font-semibold"
                >
                  <span>Open details</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isToggling}
            onClick={() => void handleToggleRead(notif)}
            className="h-11 px-3 text-xs font-semibold text-muted-foreground hover:text-foreground"
            aria-label={
              notif.is_read ? "Mark notification as unread" : "Mark notification as read"
            }
          >
            {notif.is_read ? (
              <span className="text-muted-foreground">Mark unread</span>
            ) : (
              <span className="flex items-center gap-1 text-accent-foreground">
                <Check className="h-3 w-3" aria-hidden="true" /> Mark read
              </span>
            )}
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-8 animate-entrance">
      <div className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="eyebrow">Notifications and activity</p>
          <h1 className="page-title mt-4">Notifications.</h1>
          <p className="lede mt-3">
            Activity across announcements, events, service requests, and
            CampusFind for your <strong className="capitalize text-foreground">{role}</strong> account.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!loading && !error && (
            <span className="mono-label text-[10px]">
              {unreadCount} unread
            </span>
          )}
          {unreadCount > 0 && (
            <Button
              type="button"
              variant="outline"
              disabled={markingAll}
              onClick={() => void handleMarkAllRead()}
              className="h-11 gap-2"
            >
              <CheckCheck className="h-4 w-4" aria-hidden="true" />
              <span>{markingAll ? "Marking..." : "Mark all as read"}</span>
            </Button>
          )}
        </div>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as NotificationFilter)}
        className="w-full"
      >
        <TabsList className="h-11 max-w-full overflow-x-auto">
          {FILTER_TABS.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value} className="px-0">
              {tab.label}
              {tab.value === "unread" && unreadCount > 0
                ? ` (${unreadCount})`
                : ""}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {authLoading || loading ? (
        <NotificationsSkeleton />
      ) : error ? (
        <ErrorState
          title="Unable to load notifications"
          description={error}
          onRetry={() => setReloadNonce((count) => count + 1)}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="No notifications in this filter"
          description={
            activeTab === "unread"
              ? "You are all caught up with zero unread notifications."
              : "Notifications appear automatically when announcements, events, requests, or claims update."
          }
          actionLabel={activeTab !== "all" ? "View all" : undefined}
          onAction={activeTab !== "all" ? () => setActiveTab("all") : undefined}
        />
      ) : (
        <div className="space-y-6">
          {todayNotifications.length > 0 && (
            <section aria-label="Today's Notifications" className="space-y-3">
              <div className="flex items-center gap-3">
                <span className="mono-label text-[10px]">Today</span>
                <span className="h-px flex-1 bg-border" />
              </div>
              <div>{todayNotifications.map(renderNotificationRow)}</div>
            </section>
          )}

          {earlierNotifications.length > 0 && (
            <section aria-label="Earlier Notifications" className="space-y-3">
              <div className="flex items-center gap-3">
                <span className="mono-label text-[10px]">Earlier</span>
                <span className="h-px flex-1 bg-border" />
              </div>
              <div>{earlierNotifications.map(renderNotificationRow)}</div>
            </section>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
            <p className="mono-label text-[10px]">
              Showing {items.length} of {totalCount}{" "}
              {totalCount === 1 ? "notification" : "notifications"}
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
      )}
    </div>
  );
}
