"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClipboardList, Eye, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import {
  formatRequestDate,
  getStaffDisplayName,
  REQUEST_CATEGORY_LABELS,
  REQUEST_STATUS_LABELS,
  RequestPriorityBadge,
  RequestStatusBadge,
} from "@/components/modules/request-shared";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  assignRequest,
  listAssignableStaff,
  listRequests,
  RequestApiError,
  updateRequestStatus,
} from "@/lib/api/requests";
import {
  REQUEST_STATUSES,
  type AssignableStaffMember,
  type RequestStatus,
  type ServiceRequestRecord,
} from "@/types/request";

const PAGE_SIZE = 10;
const UNASSIGNED_VALUE = "__unassigned__";

type RequestStatusFilter = "all" | RequestStatus;

const STATUS_TABS: Array<{ value: RequestStatusFilter; label: string }> = [
  { value: "all", label: "All" },
  ...REQUEST_STATUSES.map((status) => ({
    value: status,
    label: REQUEST_STATUS_LABELS[status],
  })),
];

function RequestsListSkeleton() {
  return (
    <div
      className="space-y-3 border-y border-border py-4"
      role="status"
      aria-label="Loading service requests"
    >
      {Array.from({ length: 5 }, (_, index) => (
        <div
          key={index}
          className="grid gap-3 border-b border-border py-4 last:border-b-0 sm:grid-cols-[120px_1fr_140px]"
        >
          <Skeleton className="h-5 w-24" />
          <div className="space-y-2">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-3.5 w-44" />
          </div>
          <Skeleton className="h-9 w-28" />
        </div>
      ))}
    </div>
  );
}

export default function ServiceDesk() {
  const router = useRouter();
  const { profile, loading: authLoading } = useAuth();
  const isAdmin = profile?.role === "admin";
  const isFaculty = profile?.role === "faculty";

  const [statusFilter, setStatusFilter] =
    React.useState<RequestStatusFilter>("all");
  const [query, setQuery] = React.useState("");
  const [debouncedQuery, setDebouncedQuery] = React.useState("");

  const [items, setItems] = React.useState<ServiceRequestRecord[]>([]);
  const [totalCount, setTotalCount] = React.useState(0);
  const [hasMore, setHasMore] = React.useState(false);
  const [page, setPage] = React.useState(1);

  const [staffMembers, setStaffMembers] = React.useState<
    AssignableStaffMember[]
  >([]);
  const [loading, setLoading] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);
  const [updatingIds, setUpdatingIds] = React.useState<Set<string>>(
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
    if (authLoading || !isAdmin) return;

    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const staff = await listAssignableStaff();
        if (active) setStaffMembers(staff);
      } catch {
        // Non-fatal: table still loads cleanly
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [authLoading, isAdmin]);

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
        const result = await listRequests({
          search: debouncedQuery,
          status: statusFilter,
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
          err instanceof RequestApiError
            ? err.message
            : "Unable to load service requests. Please try again.";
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
  }, [authLoading, profile, debouncedQuery, statusFilter, reloadNonce]);

  const handleLoadMore = async () => {
    if (loading || loadingMore || !hasMore) return;

    const reqId = ++requestSeqRef.current;
    const nextPage = page + 1;
    setLoadingMore(true);

    try {
      const result = await listRequests({
        search: debouncedQuery,
        status: statusFilter,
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
        err instanceof RequestApiError
          ? err.message
          : "Unable to load more service requests.";
      toast.error(message);
    } finally {
      if (reqId === requestSeqRef.current) {
        setLoadingMore(false);
      }
    }
  };

  const handleStatusChange = async (
    target: ServiceRequestRecord,
    nextStatus: RequestStatus
  ) => {
    if (target.status === nextStatus || updatingIds.has(target.id)) return;

    setUpdatingIds((prev) => new Set(prev).add(target.id));

    try {
      const updated = await updateRequestStatus(target.id, nextStatus);
      toast.success(
        `${updated.reference_number} marked ${REQUEST_STATUS_LABELS[updated.status]}`
      );

      if (statusFilter !== "all" && updated.status !== statusFilter) {
        setItems((current) => current.filter((item) => item.id !== updated.id));
        setTotalCount((count) => Math.max(0, count - 1));
      } else {
        setItems((current) =>
          current.map((item) => (item.id === updated.id ? updated : item))
        );
      }
    } catch (err: unknown) {
      const message =
        err instanceof RequestApiError
          ? err.message
          : "Unable to update request status.";
      toast.error(message);
    } finally {
      setUpdatingIds((prev) => {
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
    }
  };

  const handleAssigneeChange = async (
    target: ServiceRequestRecord,
    value: string
  ) => {
    const nextAssigneeId = value === UNASSIGNED_VALUE ? null : value;
    if (target.assignee_id === nextAssigneeId || updatingIds.has(target.id)) {
      return;
    }

    setUpdatingIds((prev) => new Set(prev).add(target.id));

    try {
      const updated = await assignRequest(target.id, nextAssigneeId);
      toast.success(
        updated.assignee_name
          ? `${updated.reference_number} assigned to ${updated.assignee_name}`
          : `${updated.reference_number} unassigned`
      );
      setItems((current) =>
        current.map((item) => (item.id === updated.id ? updated : item))
      );
    } catch (err: unknown) {
      const message =
        err instanceof RequestApiError
          ? err.message
          : "Unable to assign this request.";
      toast.error(message);
    } finally {
      setUpdatingIds((prev) => {
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
    }
  };

  const hasActiveFilters =
    statusFilter !== "all" || debouncedQuery.length > 0;

  const eyebrow = isAdmin
    ? "Service desk administration"
    : isFaculty
      ? "Assigned & submitted requests"
      : "Campus services";

  const heading = isAdmin
    ? "All service requests."
    : isFaculty
      ? "Assigned service requests."
      : "My service requests.";

  const lede = isAdmin
    ? "Review campus requests across all departments, assign faculty or administrators, and update triage status."
    : isFaculty
      ? "Track requests assigned to you alongside tickets you have submitted."
      : "Report IT, facilities, academic, or hostel issues and follow live updates from your assigned staff.";

  return (
    <div className="space-y-8 sm:space-y-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <p className="eyebrow">{eyebrow}</p>
          <h1 className="page-title mt-4">{heading}</h1>
          <p className="lede mt-3 max-w-2xl">{lede}</p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          {!loading && !error && (
            <p className="mono-label">
              {totalCount} {totalCount === 1 ? "request" : "requests"}
            </p>
          )}
          <Button asChild className="h-11 gap-2">
            <Link href="/requests/new">
              <Plus className="size-4" aria-hidden="true" />
              <span>New request</span>
            </Link>
          </Button>
        </div>
      </header>

      <section className="space-y-5" aria-label="Service requests">
        <div className="section-head flex flex-col gap-4 py-4 xl:flex-row xl:items-end xl:justify-between">
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="eyebrow">Request tracker</p>
              <h2 className="font-serif text-[22px] leading-none tracking-[-0.02em]">
                {isAdmin
                  ? "Campus queue"
                  : isFaculty
                    ? "Assigned queue"
                    : "Submitted requests"}
              </h2>
            </div>

            <Tabs
              value={statusFilter}
              onValueChange={(value) =>
                setStatusFilter(value as RequestStatusFilter)
              }
            >
              <TabsList className="h-11 max-w-full overflow-x-auto">
                {STATUS_TABS.map((item) => (
                  <TabsTrigger key={item.value} value={item.value} className="px-0">
                    {item.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>

          <div className="relative md:w-72">
            <Label htmlFor="requests-search" className="sr-only">
              Search by title or reference number
            </Label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="requests-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search title or SR-..."
              className="h-11 pl-9"
            />
          </div>
        </div>

        {authLoading || loading ? (
          <RequestsListSkeleton />
        ) : error ? (
          <ErrorState
            title="Unable to load service requests"
            description={error}
            onRetry={() => setReloadNonce((count) => count + 1)}
          />
        ) : items.length > 0 ? (
          <div className="space-y-6">
            {/* Desktop table */}
            <div className="hidden border-y border-border md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[140px]">Reference</TableHead>
                    <TableHead>Request</TableHead>
                    <TableHead className="w-[140px]">Priority</TableHead>
                    <TableHead className="w-[170px]">Status</TableHead>
                    <TableHead className="w-[200px]">Assignee</TableHead>
                    <TableHead className="w-[120px]">Updated</TableHead>
                    <TableHead className="w-[100px] text-right">
                      Details
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((request) => {
                    const isUpdating = updatingIds.has(request.id);
                    return (
                      <TableRow key={request.id}>
                        <TableCell className="align-top py-4">
                          <Link
                            href={`/requests/${request.id}`}
                            className="font-display text-[17px] font-semibold tracking-tight tabular-nums text-foreground transition-colors hover:text-accent-foreground"
                          >
                            {request.reference_number}
                          </Link>
                        </TableCell>

                        <TableCell className="align-top py-4">
                          <div className="space-y-1">
                            <Link
                              href={`/requests/${request.id}`}
                              className="block font-medium text-foreground transition-colors hover:text-accent-foreground"
                            >
                              {request.title}
                            </Link>
                            <p className="text-xs text-muted-foreground">
                              {REQUEST_CATEGORY_LABELS[request.category]} ·
                              Requested by {request.requester_name}
                            </p>
                          </div>
                        </TableCell>

                        <TableCell className="align-top py-4">
                          <RequestPriorityBadge priority={request.priority} />
                        </TableCell>

                        <TableCell className="align-top py-4">
                          {isAdmin ? (
                            <div>
                              <Label
                                htmlFor={`status-${request.id}`}
                                className="sr-only"
                              >
                                Status for {request.reference_number}
                              </Label>
                              <Select
                                value={request.status}
                                disabled={isUpdating}
                                onValueChange={(value) =>
                                  void handleStatusChange(
                                    request,
                                    value as RequestStatus
                                  )
                                }
                              >
                                <SelectTrigger
                                  id={`status-${request.id}`}
                                  className="h-11"
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {REQUEST_STATUSES.map((status) => (
                                    <SelectItem
                                      key={status}
                                      value={status}
                                      disabled={
                                        status === "submitted" &&
                                        request.status !== "submitted"
                                      }
                                    >
                                      {REQUEST_STATUS_LABELS[status]}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          ) : (
                            <RequestStatusBadge status={request.status} />
                          )}
                        </TableCell>

                        <TableCell className="align-top py-4">
                          {isAdmin ? (
                            <div>
                              <Label
                                htmlFor={`assignee-${request.id}`}
                                className="sr-only"
                              >
                                Assignee for {request.reference_number}
                              </Label>
                              <Select
                                value={request.assignee_id ?? UNASSIGNED_VALUE}
                                disabled={isUpdating}
                                onValueChange={(value) =>
                                  void handleAssigneeChange(request, value)
                                }
                              >
                                <SelectTrigger
                                  id={`assignee-${request.id}`}
                                  className="h-11"
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value={UNASSIGNED_VALUE}>
                                    Unassigned
                                  </SelectItem>
                                  {staffMembers.map((member) => (
                                    <SelectItem key={member.id} value={member.id}>
                                      {getStaffDisplayName(member)} ({member.role})
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          ) : (
                            <span className="text-sm text-muted-foreground">
                              {request.assignee_name ?? "Unassigned"}
                            </span>
                          )}
                        </TableCell>

                        <TableCell className="align-top py-4 text-xs text-muted-foreground">
                          {formatRequestDate(request.updated_at)}
                        </TableCell>

                        <TableCell className="align-top py-4 text-right">
                          <Button
                            asChild
                            variant="outline"
                            size="sm"
                            className="h-11 gap-1.5"
                          >
                            <Link href={`/requests/${request.id}`}>
                              <Eye className="size-3.5" aria-hidden="true" />
                              <span>View</span>
                            </Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Mobile stacked cards */}
            <ul className="divide-y divide-border border-y border-border md:hidden">
              {items.map((request) => {
                const isUpdating = updatingIds.has(request.id);
                return (
                  <li key={request.id} className="space-y-4 py-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link
                        href={`/requests/${request.id}`}
                        className="font-display text-lg font-semibold tracking-tight tabular-nums text-foreground"
                      >
                        {request.reference_number}
                      </Link>
                      <RequestPriorityBadge priority={request.priority} />
                    </div>

                    <div className="space-y-1">
                      <h3 className="font-serif text-[18px] leading-snug">
                        <Link href={`/requests/${request.id}`}>
                          {request.title}
                        </Link>
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        {REQUEST_CATEGORY_LABELS[request.category]} · Requested
                        by {request.requester_name} · Updated{" "}
                        {formatRequestDate(request.updated_at)}
                      </p>
                    </div>

                    {isAdmin ? (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor={`mobile-status-${request.id}`}>
                            Status
                          </Label>
                          <Select
                            value={request.status}
                            disabled={isUpdating}
                            onValueChange={(value) =>
                              void handleStatusChange(
                                request,
                                value as RequestStatus
                              )
                            }
                          >
                            <SelectTrigger
                              id={`mobile-status-${request.id}`}
                              className="h-11"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {REQUEST_STATUSES.map((status) => (
                                <SelectItem
                                  key={status}
                                  value={status}
                                  disabled={
                                    status === "submitted" &&
                                    request.status !== "submitted"
                                  }
                                >
                                  {REQUEST_STATUS_LABELS[status]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-1.5">
                          <Label htmlFor={`mobile-assignee-${request.id}`}>
                            Assignee
                          </Label>
                          <Select
                            value={request.assignee_id ?? UNASSIGNED_VALUE}
                            disabled={isUpdating}
                            onValueChange={(value) =>
                              void handleAssigneeChange(request, value)
                            }
                          >
                            <SelectTrigger
                              id={`mobile-assignee-${request.id}`}
                              className="h-11"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={UNASSIGNED_VALUE}>
                                Unassigned
                              </SelectItem>
                              {staffMembers.map((member) => (
                                <SelectItem key={member.id} value={member.id}>
                                  {getStaffDisplayName(member)} ({member.role})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <RequestStatusBadge status={request.status} />
                        <span className="text-muted-foreground">
                          Assignee: {request.assignee_name ?? "Unassigned"}
                        </span>
                      </div>
                    )}

                    <Button asChild variant="outline" className="h-11 w-full">
                      <Link href={`/requests/${request.id}`}>View request</Link>
                    </Button>
                  </li>
                );
              })}
            </ul>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
              <p className="mono-label text-[10px]">
                Showing {items.length} of {totalCount}{" "}
                {totalCount === 1 ? "request" : "requests"}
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
            icon={ClipboardList}
            title="No service requests found"
            description={
              hasActiveFilters
                ? "Try clearing your search or status filter."
                : isFaculty
                  ? "No requests have been assigned to you or submitted by you yet."
                  : "Submit a request if you need help from IT, facilities, hostel, or academic support."
            }
            actionLabel={hasActiveFilters ? "Clear filters" : "New request"}
            onAction={
              hasActiveFilters
                ? () => {
                    setStatusFilter("all");
                    setQuery("");
                    setDebouncedQuery("");
                  }
                : () => router.push("/requests/new")
            }
          />
        )}
      </section>
    </div>
  );
}
