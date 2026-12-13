"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Ban,
  CheckCircle2,
  CircleAlert,
  Clock,
  Flag,
  History,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { formatAnnouncementDate } from "@/components/modules/announcement-shared";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  getOpenReportCount,
  listAudit,
  listReports,
  moderateReport,
  ModerationApiError,
} from "@/lib/api/moderation";
import type {
  AuditLogRecord,
  AuditTargetType,
  ModerationReportRecord,
  ReportDecision,
  ReportStatus,
  ReportTargetType,
} from "@/types/moderation";

type StatusFilter = ReportStatus | "all";

const REPORTS_PAGE_SIZE = 10;
const AUDIT_PAGE_SIZE = 15;

const TARGET_TYPE_LABELS: Record<ReportTargetType | AuditTargetType, string> = {
  announcement: "Announcement",
  campusfind: "CampusFind post",
  report: "Moderation report",
  document: "Document",
};

const STATUS_META: Record<
  ReportStatus,
  {
    label: string;
    className: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  open: {
    label: "Open",
    className:
      "border-amber-700/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/30 dark:text-amber-300",
    icon: Clock,
  },
  dismissed: {
    label: "Dismissed",
    className:
      "border-emerald-700/30 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:text-emerald-300",
    icon: CheckCircle2,
  },
  removed: {
    label: "Removed",
    className: "border-destructive/40 bg-destructive/10 text-destructive",
    icon: Ban,
  },
};

function ModerationStatusBadge({ status }: { status: ReportStatus }) {
  const meta = STATUS_META[status];
  const Icon = meta.icon;
  return (
    <Badge
      variant="outline"
      className={`gap-1 rounded-[4px] ${meta.className}`}
    >
      <Icon className="size-3" aria-hidden="true" />
      <span>{meta.label}</span>
    </Badge>
  );
}

function formatAuditActionLabel(action: string): string {
  if (action === "report_removed") return "Content removed";
  if (action === "report_dismissed") return "Report dismissed";
  if (action === "document_approve") return "Document approved";
  if (action === "document_reject") return "Document returned to draft";
  if (action === "document_archive") return "Document archived";
  if (action === "document_submit") return "Document submitted";
  return action.replace(/_/g, " ");
}

function getTargetHref(
  targetType: ReportTargetType | AuditTargetType,
  targetId: string
): string | null {
  if (targetType === "announcement") return `/announcements/${targetId}`;
  if (targetType === "campusfind") return `/campusfind/${targetId}`;
  if (targetType === "document") return `/documents/${targetId}`;
  return null;
}

function readDetailString(
  details: Record<string, unknown>,
  key: string
): string | null {
  const value = details[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function ModerationQueueSkeleton() {
  return (
    <div
      className="divide-y divide-border border-y border-border"
      role="status"
      aria-label="Loading moderation reports"
    >
      {[0, 1, 2].map((idx) => (
        <div key={idx} className="space-y-3 py-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-5 w-20" />
            </div>
            <Skeleton className="h-4 w-32" />
          </div>
          <Skeleton className="h-14 w-full max-w-2xl" />
          <Skeleton className="h-4 w-64" />
        </div>
      ))}
    </div>
  );
}

export default function AdminModeration() {
  const { profile, loading: authLoading } = useAuth();
  const isAdmin = profile?.role === "admin";

  const [activeTab, setActiveTab] = React.useState<"queue" | "audit">("queue");
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("all");

  const [reports, setReports] = React.useState<ModerationReportRecord[]>([]);
  const [reportsPage, setReportsPage] = React.useState(0);
  const [reportsHasMore, setReportsHasMore] = React.useState(false);
  const [reportsLoading, setReportsLoading] = React.useState(true);
  const [loadingMoreReports, setLoadingMoreReports] = React.useState(false);
  const [reportsError, setReportsError] = React.useState<string | null>(null);
  const [reportsReloadNonce, setReportsReloadNonce] = React.useState(0);

  const [openCount, setOpenCount] = React.useState(0);
  const [openCountLoading, setOpenCountLoading] = React.useState(true);

  const [auditItems, setAuditItems] = React.useState<AuditLogRecord[]>([]);
  const [auditPage, setAuditPage] = React.useState(0);
  const [auditHasMore, setAuditHasMore] = React.useState(false);
  const [auditLoading, setAuditLoading] = React.useState(false);
  const [loadingMoreAudit, setLoadingMoreAudit] = React.useState(false);
  const [auditError, setAuditError] = React.useState<string | null>(null);
  const [auditReloadNonce, setAuditReloadNonce] = React.useState(0);

  const [pendingAction, setPendingAction] = React.useState<{
    report: ModerationReportRecord;
    decision: ReportDecision;
  } | null>(null);
  const [isApplyingDecision, setIsApplyingDecision] = React.useState(false);
  const [decisionError, setDecisionError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (authLoading || !isAdmin) return;

    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;

      setReportsLoading(true);
      setReportsError(null);

      try {
        const [listRes, count] = await Promise.all([
          listReports({
            status: statusFilter,
            page: 0,
            pageSize: REPORTS_PAGE_SIZE,
          }),
          getOpenReportCount(),
        ]);
        if (!active) return;

        setReports(listRes.items);
        setReportsPage(0);
        setReportsHasMore(listRes.hasMore);
        setOpenCount(count);
        setOpenCountLoading(false);
      } catch (err: unknown) {
        if (!active) return;
        const message =
          err instanceof ModerationApiError
            ? err.message
            : "Unable to load moderation queue right now.";
        setReportsError(message);
      } finally {
        if (active) {
          setReportsLoading(false);
          setOpenCountLoading(false);
        }
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [authLoading, isAdmin, statusFilter, reportsReloadNonce]);

  React.useEffect(() => {
    if (authLoading || !isAdmin || activeTab !== "audit") return;

    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;

      setAuditLoading(true);
      setAuditError(null);

      try {
        const res = await listAudit({ page: 0, pageSize: AUDIT_PAGE_SIZE });
        if (!active) return;

        setAuditItems(res.items);
        setAuditPage(0);
        setAuditHasMore(res.hasMore);
      } catch (err: unknown) {
        if (!active) return;
        const message =
          err instanceof ModerationApiError
            ? err.message
            : "Unable to load moderation audit log right now.";
        setAuditError(message);
      } finally {
        if (active) {
          setAuditLoading(false);
        }
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [authLoading, isAdmin, activeTab, auditReloadNonce]);

  const handleLoadMoreReports = async () => {
    if (loadingMoreReports || !reportsHasMore) return;

    const nextPage = reportsPage + 1;
    setLoadingMoreReports(true);
    try {
      const res = await listReports({
        status: statusFilter,
        page: nextPage,
        pageSize: REPORTS_PAGE_SIZE,
      });
      setReports((prev) => [...prev, ...res.items]);
      setReportsPage(nextPage);
      setReportsHasMore(res.hasMore);
    } catch (err: unknown) {
      const message =
        err instanceof ModerationApiError
          ? err.message
          : "Unable to load additional reports.";
      toast.error(message);
    } finally {
      setLoadingMoreReports(false);
    }
  };

  const handleLoadMoreAudit = async () => {
    if (loadingMoreAudit || !auditHasMore) return;

    const nextPage = auditPage + 1;
    setLoadingMoreAudit(true);
    try {
      const res = await listAudit({
        page: nextPage,
        pageSize: AUDIT_PAGE_SIZE,
      });
      setAuditItems((prev) => [...prev, ...res.items]);
      setAuditPage(nextPage);
      setAuditHasMore(res.hasMore);
    } catch (err: unknown) {
      const message =
        err instanceof ModerationApiError
          ? err.message
          : "Unable to load older audit log entries.";
      toast.error(message);
    } finally {
      setLoadingMoreAudit(false);
    }
  };

  const handleConfirmDecision = async () => {
    if (!pendingAction || isApplyingDecision) return;

    setIsApplyingDecision(true);
    setDecisionError(null);

    try {
      const updated = await moderateReport(
        pendingAction.report.id,
        pendingAction.decision
      );

      setReports((current) => {
        if (statusFilter === "open") {
          return current.filter((row) => row.id !== updated.id);
        }
        return current.map((row) => (row.id === updated.id ? updated : row));
      });
      setOpenCount((count) => Math.max(0, count - 1));
      setAuditReloadNonce((n) => n + 1);
      setPendingAction(null);

      toast.success(
        updated.status === "removed"
          ? "Content removed and audit entry recorded"
          : "Report dismissed and audit entry recorded"
      );
    } catch (err: unknown) {
      const message =
        err instanceof ModerationApiError
          ? err.message
          : "Unable to apply moderation decision.";
      setDecisionError(message);
      toast.error(message);
    } finally {
      setIsApplyingDecision(false);
    }
  };

  if (!authLoading && !isAdmin) {
    return (
      <section className="space-y-2 border-y border-border py-8" role="status">
        <p className="eyebrow">Admin module</p>
        <h1 className="page-title text-2xl">Moderation</h1>
        <p className="text-sm text-muted-foreground">
          Admin access is required to view the moderation queue.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="eyebrow">Admin review</p>
          <h1 className="page-title mt-4">Moderation queue.</h1>
          <p className="lede mt-3">
            Review reported announcements and CampusFind posts, take action, and
            inspect the append-only audit log.
          </p>
        </div>
        <div className="min-w-36 border-t-2 border-accent-foreground pt-2">
          <p className="mono-label text-[10px]">Awaiting review</p>
          <p className="stat-number mt-2 text-accent-foreground">
            {openCountLoading ? "—" : openCount}
          </p>
        </div>
      </header>

      <Tabs
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as "queue" | "audit")}
        className="space-y-6"
      >
        <TabsList variant="line">
          <TabsTrigger value="queue" className="min-h-11 gap-2 px-1">
            <Flag className="size-4" aria-hidden="true" />
            <span>Queue</span>
          </TabsTrigger>
          <TabsTrigger value="audit" className="min-h-11 gap-2 px-1">
            <History className="size-4" aria-hidden="true" />
            <span>Audit history</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="queue" className="space-y-6">
          <div className="max-w-xs space-y-1.5">
            <Label htmlFor="moderation-status-filter">Status</Label>
            <Select
              value={statusFilter}
              onValueChange={(value) => setStatusFilter(value as StatusFilter)}
            >
              <SelectTrigger id="moderation-status-filter" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="open">Open</SelectItem>
                <SelectItem value="dismissed">Dismissed</SelectItem>
                <SelectItem value="removed">Removed</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <section
            className="space-y-4"
            aria-label="Reported content queue"
            aria-live="polite"
          >
            {reportsLoading ? (
              <ModerationQueueSkeleton />
            ) : reportsError ? (
              <ErrorState
                title="Unable to load moderation queue"
                description={reportsError}
                onRetry={() => setReportsReloadNonce((n) => n + 1)}
              />
            ) : reports.length === 0 ? (
              <EmptyState
                icon={ShieldCheck}
                title="No reports in this view"
                description="There are no reported items matching this status filter."
              />
            ) : (
              <>
                <ul className="divide-y divide-border border-y border-border">
                  {reports.map((report) => {
                    const targetHref = getTargetHref(
                      report.target_type,
                      report.target_id
                    );
                    const reportedAt =
                      formatAnnouncementDate(report.created_at, {
                        includeTime: true,
                      }) || report.created_at;
                    const handledAt = report.handled_at
                      ? formatAnnouncementDate(report.handled_at, {
                          includeTime: true,
                        })
                      : null;

                    return (
                      <li key={report.id} className="space-y-4 py-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline" className="rounded-[4px]">
                              {TARGET_TYPE_LABELS[report.target_type]}
                            </Badge>
                            <ModerationStatusBadge status={report.status} />
                          </div>
                          <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                            <span>Reported {reportedAt}</span>
                            {targetHref && (
                              <Link
                                href={targetHref}
                                className="inline-flex items-center gap-1 font-medium text-foreground underline-offset-4 hover:underline"
                              >
                                <span>View item</span>
                                <ArrowUpRight
                                  className="size-3.5"
                                  aria-hidden="true"
                                />
                              </Link>
                            )}
                          </div>
                        </div>

                        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
                          <div className="min-w-0 space-y-3">
                            <div className="border-l border-border pl-3">
                              <p className="mono-label text-[10px]">
                                Reported content preview
                              </p>
                              <p className="mt-1 break-words text-sm leading-relaxed text-foreground">
                                {report.target_preview ||
                                  "No preview recorded"}
                              </p>
                            </div>
                            <dl className="grid gap-x-6 gap-y-2 text-xs sm:grid-cols-[auto_1fr_auto_1fr]">
                              <dt className="text-muted-foreground">Reason</dt>
                              <dd className="break-words text-foreground">
                                {report.reason}
                              </dd>
                              <dt className="text-muted-foreground">
                                Reported by
                              </dt>
                              <dd className="text-foreground">
                                {report.reporter_name}
                              </dd>
                              {handledAt && (
                                <>
                                  <dt className="text-muted-foreground">
                                    Handled by
                                  </dt>
                                  <dd className="text-foreground">
                                    {report.handled_by_name || "Administrator"}
                                  </dd>
                                  <dt className="text-muted-foreground">
                                    Handled on
                                  </dt>
                                  <dd className="text-foreground">
                                    {handledAt}
                                  </dd>
                                </>
                              )}
                            </dl>
                          </div>

                          {report.status === "open" && (
                            <div className="flex flex-wrap items-start gap-2 lg:justify-end">
                              <Button
                                type="button"
                                variant="outline"
                                className="h-11"
                                onClick={() => {
                                  setDecisionError(null);
                                  setPendingAction({
                                    report,
                                    decision: "dismissed",
                                  });
                                }}
                              >
                                Dismiss
                              </Button>
                              <Button
                                type="button"
                                variant="destructive"
                                className="h-11"
                                onClick={() => {
                                  setDecisionError(null);
                                  setPendingAction({
                                    report,
                                    decision: "removed",
                                  });
                                }}
                              >
                                Remove
                              </Button>
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {reportsHasMore && (
                  <div className="flex justify-center pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="h-11"
                      disabled={loadingMoreReports}
                      onClick={() => void handleLoadMoreReports()}
                    >
                      {loadingMoreReports ? "Loading..." : "Load more reports"}
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
        </TabsContent>

        <TabsContent value="audit" className="space-y-6">
          <section
            className="space-y-4"
            aria-label="Moderation audit history"
            aria-live="polite"
          >
            {auditLoading ? (
              <ModerationQueueSkeleton />
            ) : auditError ? (
              <ErrorState
                title="Unable to load audit log"
                description={auditError}
                onRetry={() => setAuditReloadNonce((n) => n + 1)}
              />
            ) : auditItems.length === 0 ? (
              <EmptyState
                icon={History}
                title="No audit history yet"
                description="Moderation actions recorded through Dismiss and Remove decisions will appear here permanently."
              />
            ) : (
              <>
                <ul className="divide-y divide-border border-y border-border">
                  {auditItems.map((entry) => {
                    const timestamp =
                      formatAnnouncementDate(entry.created_at, {
                        includeTime: true,
                      }) || entry.created_at;
                    const targetHref = getTargetHref(
                      entry.target_type,
                      entry.target_id
                    );
                    const preview = readDetailString(
                      entry.details,
                      "target_preview"
                    );
                    const reason = readDetailString(entry.details, "reason");

                    return (
                      <li key={entry.id} className="space-y-2 py-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              variant={
                                entry.action === "report_removed"
                                  ? "destructive"
                                  : "secondary"
                              }
                              className="rounded-[4px]"
                            >
                              {formatAuditActionLabel(entry.action)}
                            </Badge>
                            <Badge variant="outline" className="rounded-[4px]">
                              {TARGET_TYPE_LABELS[entry.target_type]}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                            <span>{timestamp}</span>
                            {targetHref && (
                              <Link
                                href={targetHref}
                                className="inline-flex items-center gap-1 font-medium text-foreground underline-offset-4 hover:underline"
                              >
                                <span>View item</span>
                                <ArrowUpRight
                                  className="size-3.5"
                                  aria-hidden="true"
                                />
                              </Link>
                            )}
                          </div>
                        </div>

                        <p className="text-sm text-foreground">
                          <span className="font-medium">{entry.actor_name}</span>
                          {preview ? ` · ${preview}` : ""}
                        </p>
                        {reason && (
                          <p className="text-xs text-muted-foreground">
                            Report reason: {reason}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>

                {auditHasMore && (
                  <div className="flex justify-center pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="h-11"
                      disabled={loadingMoreAudit}
                      onClick={() => void handleLoadMoreAudit()}
                    >
                      {loadingMoreAudit
                        ? "Loading..."
                        : "Load earlier audit entries"}
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
        </TabsContent>
      </Tabs>

      <AlertDialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open && !isApplyingDecision) {
            setPendingAction(null);
            setDecisionError(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingAction?.decision === "removed"
                ? "Remove this reported content?"
                : "Dismiss this report?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingAction?.decision === "removed"
                ? "The reported item will be removed from campus view immediately, the report will be marked Removed, and an audit entry will be recorded."
                : "The report will be marked Dismissed and an audit entry will be recorded. The reported campus content will stay visible."}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {decisionError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/8 p-3 text-sm text-destructive"
            >
              <CircleAlert
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <span>{decisionError}</span>
            </div>
          )}

          <AlertDialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isApplyingDecision}
              className="h-11"
              onClick={() => setPendingAction(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={
                pendingAction?.decision === "removed"
                  ? "destructive"
                  : "default"
              }
              disabled={isApplyingDecision}
              className="h-11"
              onClick={() => void handleConfirmDecision()}
            >
              {isApplyingDecision
                ? "Saving..."
                : pendingAction?.decision === "removed"
                  ? "Remove content"
                  : "Dismiss report"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
