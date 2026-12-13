"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, Megaphone, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import {
  ANNOUNCEMENT_CATEGORY_LABELS,
  AnnouncementStatusBadges,
  canCreateAnnouncement,
  formatAnnouncementAudience,
  formatAnnouncementDate,
  summarizeAnnouncementBody,
} from "@/components/modules/announcement-shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AnnouncementApiError, listAnnouncements } from "@/lib/api/announcements";
import {
  ANNOUNCEMENT_CATEGORIES,
  type Announcement,
  type AnnouncementCategory,
} from "@/types/announcement";

const PAGE_SIZE = 10;

const FILTERS: Array<{ value: "all" | AnnouncementCategory; label: string }> = [
  { value: "all", label: "All notices" },
  ...ANNOUNCEMENT_CATEGORIES.map((category) => ({
    value: category,
    label: ANNOUNCEMENT_CATEGORY_LABELS[category],
  })),
];

function AnnouncementsListSkeleton() {
  return (
    <div
      className="divide-y divide-border border-b border-border"
      role="status"
      aria-label="Loading announcements"
    >
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="space-y-3 py-6">
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-5 w-24" />
          </div>
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-4 w-full max-w-2xl" />
          <Skeleton className="h-3.5 w-48" />
        </div>
      ))}
    </div>
  );
}

export default function AnnouncementsBoard() {
  const router = useRouter();
  const { profile, loading: authLoading } = useAuth();
  const canCreate = canCreateAnnouncement(profile?.role);

  const [filter, setFilter] = React.useState<"all" | AnnouncementCategory>("all");
  const [query, setQuery] = React.useState("");
  const [debouncedQuery, setDebouncedQuery] = React.useState("");
  const [items, setItems] = React.useState<Announcement[]>([]);
  const [totalCount, setTotalCount] = React.useState(0);
  const [hasMore, setHasMore] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [loading, setLoading] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);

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

      try {
        const result = await listAnnouncements({
          search: debouncedQuery,
          category: filter,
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
          err instanceof AnnouncementApiError
            ? err.message
            : "Unable to load announcements. Please try again.";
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
  }, [authLoading, profile, debouncedQuery, filter, reloadNonce]);

  const handleLoadMore = async () => {
    if (loading || loadingMore || !hasMore) return;

    const reqId = ++requestSeqRef.current;
    const nextPage = page + 1;
    setLoadingMore(true);

    try {
      const result = await listAnnouncements({
        search: debouncedQuery,
        category: filter,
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
        err instanceof AnnouncementApiError
          ? err.message
          : "Unable to load more announcements.";
      toast.error(message);
    } finally {
      if (reqId === requestSeqRef.current) {
        setLoadingMore(false);
      }
    }
  };

  const leadPinned =
    !loading &&
    !error &&
    filter === "all" &&
    !debouncedQuery &&
    items[0]?.is_pinned
      ? items[0]
      : null;

  const hasActiveFilters = filter !== "all" || debouncedQuery.length > 0;
  const unreadLoadedCount = items.filter((item) => !item.is_read).length;

  return (
    <div className="space-y-8 sm:space-y-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <p className="eyebrow">The campus bulletin</p>
          <h1 className="page-title mt-4">News from around campus.</h1>
          <p className="lede mt-3 max-w-2xl">
            Official updates from academic offices, campus operations and
            community teams.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {!loading && !error && (
            <p className="mono-label">
              {totalCount} {totalCount === 1 ? "notice" : "notices"}
              {unreadLoadedCount > 0 ? ` · ${unreadLoadedCount} unread` : ""}
            </p>
          )}
          {canCreate && (
            <Button asChild className="h-11 gap-2">
              <Link href="/announcements/new">
                <Plus className="size-4" aria-hidden="true" />
                <span>New announcement</span>
              </Link>
            </Button>
          )}
        </div>
      </header>

      {leadPinned && (
        <section
          className="section-head grid gap-5 py-6 sm:py-7 lg:grid-cols-[1fr_auto] lg:items-end"
          aria-label="Pinned announcement"
        >
          <div className="space-y-3">
            <AnnouncementStatusBadges announcement={leadPinned} />
            <h2 className="max-w-3xl font-serif text-[26px] leading-tight tracking-[-0.02em] sm:text-[30px]">
              <Link
                href={`/announcements/${leadPinned.id}`}
                className="transition-colors hover:text-accent-foreground"
              >
                {leadPinned.title}
              </Link>
            </h2>
            <p className="line-clamp-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
              {summarizeAnnouncementBody(leadPinned.body)}
            </p>
            <p className="text-xs font-medium text-muted-foreground">
              {leadPinned.author_name} · {leadPinned.author_role} ·{" "}
              {formatAnnouncementAudience(leadPinned)} ·{" "}
              {formatAnnouncementDate(leadPinned.created_at)}
            </p>
          </div>
          <Button asChild variant="outline" className="h-11">
            <Link href={`/announcements/${leadPinned.id}`}>Read full notice</Link>
          </Button>
        </section>
      )}

      <section className="space-y-5" aria-label="Announcements">
        <div className="section-head flex flex-col gap-4 py-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="space-y-1.5">
            <p className="eyebrow">Latest updates</p>
            <h2 className="font-serif text-[22px] leading-none tracking-[-0.02em]">
              All announcements
            </h2>
          </div>
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative md:w-64">
              <Label htmlFor="announcements-search" className="sr-only">
                Search announcements by title
              </Label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="announcements-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search by title"
                className="h-11 pl-9"
              />
            </div>
            <Tabs
              value={filter}
              onValueChange={(value) =>
                setFilter(value as "all" | AnnouncementCategory)
              }
            >
              <TabsList className="h-11 max-w-full overflow-x-auto">
                {FILTERS.map((item) => (
                  <TabsTrigger key={item.value} value={item.value} className="px-0">
                    {item.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>
        </div>

        {authLoading || loading ? (
          <AnnouncementsListSkeleton />
        ) : error ? (
          <ErrorState
            title="Unable to load announcements"
            description={error}
            onRetry={() => setReloadNonce((count) => count + 1)}
          />
        ) : items.length > 0 ? (
          <div className="space-y-6">
            <ul className="divide-y divide-border">
              {items.map((announcement) => {
                const publishedDate = formatAnnouncementDate(
                  announcement.created_at
                );
                return (
                  <li key={announcement.id} className="py-5 sm:py-6">
                    <article className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
                      <div className="min-w-0 space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <AnnouncementStatusBadges announcement={announcement} />
                          <span className="text-xs text-muted-foreground">
                            {formatAnnouncementAudience(announcement)}
                          </span>
                          {publishedDate && (
                            <time
                              dateTime={announcement.created_at}
                              className="text-xs text-muted-foreground"
                            >
                              · {publishedDate}
                            </time>
                          )}
                        </div>
                        <div className="space-y-1.5">
                          <h3
                            className={`font-serif text-[18px] leading-snug tracking-[-0.008em] ${
                              announcement.is_read
                                ? "font-normal text-foreground"
                                : "font-semibold text-foreground"
                            }`}
                          >
                            <Link
                              href={`/announcements/${announcement.id}`}
                              className="transition-colors hover:text-accent-foreground"
                            >
                              {announcement.title}
                            </Link>
                          </h3>
                          <p className="line-clamp-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
                            {summarizeAnnouncementBody(announcement.body)}
                          </p>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Posted by{" "}
                          <span className="font-medium text-foreground">
                            {announcement.author_name}
                          </span>{" "}
                          · <span className="capitalize">{announcement.author_role}</span>
                        </p>
                      </div>
                      <div className="flex items-center gap-2 md:justify-end">
                        <Button asChild variant="outline" className="h-11">
                          <Link href={`/announcements/${announcement.id}`}>
                            <BookOpen className="size-4" aria-hidden="true" />
                            <span>Read notice</span>
                          </Link>
                        </Button>
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
              <p className="mono-label text-[10px]">
                Showing {items.length} of {totalCount}{" "}
                {totalCount === 1 ? "notice" : "notices"}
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
            icon={Megaphone}
            title="No announcements found"
            description={
              hasActiveFilters
                ? "Try clearing your title search or choosing a different category."
                : "No campus announcements have been posted for your audience yet."
            }
            actionLabel={
              hasActiveFilters
                ? "Clear filters"
                : canCreate
                  ? "New announcement"
                  : undefined
            }
            onAction={
              hasActiveFilters
                ? () => {
                    setQuery("");
                    setDebouncedQuery("");
                    setFilter("all");
                  }
                : canCreate
                  ? () => router.push("/announcements/new")
                  : undefined
            }
          />
        )}
      </section>
    </div>
  );
}
