"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CircleAlert,
  ClipboardList,
  MessageSquare,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import {
  formatRequestDate,
  getStaffDisplayName,
  REQUEST_CATEGORY_LABELS,
  REQUEST_PRIORITY_LABELS,
  REQUEST_STATUS_LABELS,
  RequestPriorityBadge,
  RequestStatusBadge,
} from "@/components/modules/request-shared";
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
import { Textarea } from "@/components/ui/textarea";
import {
  addComment,
  assignRequest,
  getRequest,
  listAssignableStaff,
  RequestApiError,
  updateRequestStatus,
  validateCommentBody,
} from "@/lib/api/requests";
import {
  REQUEST_LIMITS,
  REQUEST_PRIORITIES,
  REQUEST_STATUSES,
  type AssignableStaffMember,
  type RequestPriority,
  type RequestStatus,
  type ServiceRequestDetail,
} from "@/types/request";

const UNASSIGNED_VALUE = "__unassigned__";

export function RequestDetailSkeleton() {
  return (
    <div
      className="space-y-6"
      role="status"
      aria-label="Loading service request"
    >
      <Skeleton className="h-10 w-36" />
      <div className="space-y-3">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-11 w-3/4" />
      </div>
      <div className="grid gap-4 border-y border-border py-5 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

export default function RequestDetailView({ id }: { id: string }) {
  const router = useRouter();
  const { profile, loading: authLoading } = useAuth();
  const isAdmin = profile?.role === "admin";

  const [detail, setDetail] = React.useState<ServiceRequestDetail | null>(null);
  const [staffMembers, setStaffMembers] = React.useState<
    AssignableStaffMember[]
  >([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notFoundState, setNotFoundState] = React.useState(false);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [isUpdatingAdminFields, setIsUpdatingAdminFields] =
    React.useState(false);
  const [adminError, setAdminError] = React.useState<string | null>(null);

  const [commentBody, setCommentBody] = React.useState("");
  const [commentError, setCommentError] = React.useState<string | null>(null);
  const [isPostingComment, setIsPostingComment] = React.useState(false);

  React.useEffect(() => {
    if (authLoading || !profile) return;

    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;

      setLoading(true);
      setError(null);
      setNotFoundState(false);

      try {
        const [data, staff] = await Promise.all([
          getRequest(id),
          isAdmin ? listAssignableStaff() : Promise.resolve([]),
        ]);

        if (!active) return;

        if (!data) {
          setDetail(null);
          setNotFoundState(true);
          return;
        }

        setDetail(data);
        setStaffMembers(staff);
      } catch (err: unknown) {
        if (!active) return;
        const message =
          err instanceof RequestApiError
            ? err.message
            : "Unable to load this service request. Please try again.";
        setError(message);
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [authLoading, profile, id, isAdmin, reloadNonce]);

  const refreshDetail = async () => {
    const refreshed = await getRequest(id);
    if (refreshed) {
      setDetail(refreshed);
    }
  };

  const handleStatusChange = async (nextStatus: RequestStatus) => {
    if (!detail || detail.request.status === nextStatus || isUpdatingAdminFields) {
      return;
    }

    setIsUpdatingAdminFields(true);
    setAdminError(null);

    try {
      await updateRequestStatus(detail.request.id, nextStatus);
      await refreshDetail();
      toast.success(`Status updated to ${REQUEST_STATUS_LABELS[nextStatus]}`);
    } catch (err: unknown) {
      const message =
        err instanceof RequestApiError
          ? err.message
          : "Unable to update status.";
      setAdminError(message);
      toast.error(message);
    } finally {
      setIsUpdatingAdminFields(false);
    }
  };

  const handlePriorityChange = async (nextPriority: RequestPriority) => {
    if (
      !detail ||
      detail.request.priority === nextPriority ||
      isUpdatingAdminFields
    ) {
      return;
    }

    setIsUpdatingAdminFields(true);
    setAdminError(null);

    try {
      const updated = await updateRequestStatus(
        detail.request.id,
        detail.request.status,
        nextPriority
      );
      setDetail((current) =>
        current ? { ...current, request: updated } : current
      );
      toast.success(
        `Priority updated to ${REQUEST_PRIORITY_LABELS[updated.priority]}`
      );
    } catch (err: unknown) {
      const message =
        err instanceof RequestApiError
          ? err.message
          : "Unable to update priority.";
      setAdminError(message);
      toast.error(message);
    } finally {
      setIsUpdatingAdminFields(false);
    }
  };

  const handleAssigneeChange = async (value: string) => {
    if (!detail || isUpdatingAdminFields) return;
    const nextAssigneeId = value === UNASSIGNED_VALUE ? null : value;
    if (detail.request.assignee_id === nextAssigneeId) return;

    setIsUpdatingAdminFields(true);
    setAdminError(null);

    try {
      const updated = await assignRequest(detail.request.id, nextAssigneeId);
      setDetail((current) =>
        current ? { ...current, request: updated } : current
      );
      toast.success(
        updated.assignee_name
          ? `Assigned to ${updated.assignee_name}`
          : "Request unassigned"
      );
    } catch (err: unknown) {
      const message =
        err instanceof RequestApiError
          ? err.message
          : "Unable to assign this request.";
      setAdminError(message);
      toast.error(message);
    } finally {
      setIsUpdatingAdminFields(false);
    }
  };

  const handlePostComment = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    if (!detail || isPostingComment) return;

    setCommentError(null);
    let validatedBody = "";
    try {
      validatedBody = validateCommentBody(commentBody);
    } catch (err: unknown) {
      setCommentError(
        err instanceof RequestApiError
          ? err.message
          : "Enter a valid comment."
      );
      return;
    }

    setIsPostingComment(true);

    try {
      const created = await addComment(detail.request.id, validatedBody);
      setDetail((current) =>
        current
          ? { ...current, comments: [...current.comments, created] }
          : current
      );
      setCommentBody("");
      toast.success("Comment posted");
    } catch (err: unknown) {
      const message =
        err instanceof RequestApiError
          ? err.message
          : "Unable to post comment. Please try again.";
      setCommentError(message);
      toast.error(message);
    } finally {
      setIsPostingComment(false);
    }
  };

  if (authLoading || loading) {
    return <RequestDetailSkeleton />;
  }

  if (error) {
    return (
      <div className="space-y-6">
        <Button asChild variant="ghost" className="h-11 gap-2 px-2">
          <Link href="/requests">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to requests</span>
          </Link>
        </Button>
        <ErrorState
          title="Unable to load service request"
          description={error}
          onRetry={() => setReloadNonce((count) => count + 1)}
        />
      </div>
    );
  }

  if (notFoundState || !detail) {
    return (
      <div className="space-y-6">
        <Button asChild variant="ghost" className="h-11 gap-2 px-2">
          <Link href="/requests">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to requests</span>
          </Link>
        </Button>
        <EmptyState
          icon={ClipboardList}
          title="Service request not found"
          description="This request does not exist or is not visible to your account."
          actionLabel="Return to requests"
          onAction={() => router.push("/requests")}
        />
      </div>
    );
  }

  const { request, history, comments } = detail;

  return (
    <article className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Button asChild variant="ghost" className="h-11 gap-2 px-2">
          <Link href="/requests">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to requests</span>
          </Link>
        </Button>

        <span className="font-display text-xl font-semibold tracking-tight tabular-nums text-foreground">
          {request.reference_number}
        </span>
      </div>

      <header className="space-y-4">
        <p className="eyebrow">Service request</p>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="rounded-[4px]">
            {REQUEST_CATEGORY_LABELS[request.category]}
          </Badge>
          <RequestStatusBadge status={request.status} />
          <RequestPriorityBadge priority={request.priority} />
        </div>
        <h1 className="page-title mt-3 max-w-4xl">{request.title}</h1>
      </header>

      <section
        className="grid gap-6 border-y border-border py-5 sm:grid-cols-2 lg:grid-cols-4"
        aria-label="Request metadata"
      >
        <div>
          <p className="mono-label text-[10px]">Requested by</p>
          <p className="mt-2 text-[13px] font-medium text-foreground">
            {request.requester_name}
          </p>
        </div>

        <div>
          <p className="mono-label text-[10px]">Assigned to</p>
          <p className="mt-2 text-[13px] text-foreground">
            {request.assignee_name ?? "Unassigned"}
          </p>
        </div>

        <div>
          <p className="mono-label text-[10px]">Submitted</p>
          <p className="mt-2 text-[13px] text-foreground">
            {formatRequestDate(request.created_at, { includeTime: true })}
          </p>
        </div>

        <div>
          <p className="mono-label text-[10px]">Resolved</p>
          <p className="mt-2 text-[13px] text-foreground">
            {request.resolved_at
              ? formatRequestDate(request.resolved_at, { includeTime: true })
              : "Pending resolution"}
          </p>
        </div>
      </section>

      {isAdmin && (
        <section
          className="space-y-4 border border-border bg-card p-5"
          aria-label="Admin triage controls"
        >
          <div className="space-y-1">
            <p className="eyebrow">Administration</p>
            <h2 className="font-serif text-[20px] tracking-[-0.015em]">
              Triage & assignment
            </h2>
          </div>

          {adminError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/8 p-3 text-sm text-destructive"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{adminError}</span>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="detail-request-status">Status</Label>
              <Select
                value={request.status}
                disabled={isUpdatingAdminFields}
                onValueChange={(value) =>
                  void handleStatusChange(value as RequestStatus)
                }
              >
                <SelectTrigger id="detail-request-status" className="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REQUEST_STATUSES.map((status) => (
                    <SelectItem
                      key={status}
                      value={status}
                      disabled={
                        status === "submitted" && request.status !== "submitted"
                      }
                    >
                      {REQUEST_STATUS_LABELS[status]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="detail-request-assignee">Assignee</Label>
              <Select
                value={request.assignee_id ?? UNASSIGNED_VALUE}
                disabled={isUpdatingAdminFields}
                onValueChange={(value) => void handleAssigneeChange(value)}
              >
                <SelectTrigger id="detail-request-assignee" className="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={UNASSIGNED_VALUE}>Unassigned</SelectItem>
                  {staffMembers.map((member) => (
                    <SelectItem key={member.id} value={member.id}>
                      {getStaffDisplayName(member)} ({member.role})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="detail-request-priority">Priority</Label>
              <Select
                value={request.priority}
                disabled={isUpdatingAdminFields}
                onValueChange={(value) =>
                  void handlePriorityChange(value as RequestPriority)
                }
              >
                <SelectTrigger id="detail-request-priority" className="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REQUEST_PRIORITIES.map((priority) => (
                    <SelectItem key={priority} value={priority}>
                      {REQUEST_PRIORITY_LABELS[priority]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </section>
      )}

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(280px,0.75fr)]">
        <div className="space-y-8">
          <section className="space-y-3" aria-label="Request description">
            <h2 className="font-serif text-[20px] tracking-[-0.015em]">
              Request details
            </h2>
            <div className="body-editorial whitespace-pre-wrap text-foreground">
              {request.description}
            </div>
          </section>

          <section
            className="space-y-5 border-t border-border pt-6"
            aria-label="Comments thread"
          >
            <div className="flex items-center justify-between gap-4">
              <h2 className="flex items-center gap-2 font-serif text-[20px] tracking-[-0.015em]">
                <MessageSquare className="size-4 text-muted-foreground" aria-hidden="true" />
                <span>Comments</span>
              </h2>
              <span className="mono-label text-[10px]">
                {comments.length}{" "}
                {comments.length === 1 ? "reply" : "replies"}
              </span>
            </div>

            {comments.length > 0 ? (
              <ol className="divide-y divide-border border-y border-border">
                {comments.map((comment) => (
                  <li key={comment.id} className="space-y-2 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-foreground">
                          {comment.author_name}
                        </span>
                        <Badge
                          variant="outline"
                          className="rounded-[4px] capitalize"
                        >
                          {comment.author_role}
                        </Badge>
                      </div>
                      <time
                        dateTime={comment.created_at}
                        className="text-xs text-muted-foreground"
                      >
                        {formatRequestDate(comment.created_at, {
                          includeTime: true,
                        })}
                      </time>
                    </div>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                      {comment.body}
                    </p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="border-y border-border py-5 text-sm text-muted-foreground">
                No comments yet. Add an update or clarification below.
              </p>
            )}

            <form
              onSubmit={(event) => void handlePostComment(event)}
              noValidate
              className="space-y-3"
            >
              <div className="flex items-baseline justify-between gap-2">
                <Label htmlFor="request-comment-body">Add a comment</Label>
                <span className="mono-label text-[10px]">
                  {commentBody.trim().length}/
                  {REQUEST_LIMITS.commentMax.toLocaleString()}
                </span>
              </div>
              <Textarea
                id="request-comment-body"
                rows={4}
                value={commentBody}
                maxLength={REQUEST_LIMITS.commentMax}
                onChange={(event) => {
                  setCommentBody(event.target.value);
                  if (commentError) setCommentError(null);
                }}
                placeholder="Write a follow-up question, location clarification, or status update..."
                aria-invalid={Boolean(commentError)}
                aria-describedby={
                  commentError
                    ? "request-comment-hint request-comment-error"
                    : "request-comment-hint"
                }
              />
              <p
                id="request-comment-hint"
                className="text-xs text-muted-foreground"
              >
                Comments are permanent and visible to the requester, assigned
                staff, and administrators.
              </p>
              {commentError && (
                <p
                  id="request-comment-error"
                  role="alert"
                  className="flex items-center gap-1.5 text-xs text-destructive"
                >
                  <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{commentError}</span>
                </p>
              )}
              <div className="flex justify-end">
                <Button
                  type="submit"
                  className="h-11 gap-2"
                  disabled={isPostingComment}
                >
                  <Send className="size-4" aria-hidden="true" />
                  <span>
                    {isPostingComment ? "Posting..." : "Post comment"}
                  </span>
                </Button>
              </div>
            </form>
          </section>
        </div>

        <aside className="space-y-4" aria-label="Status timeline">
          <h2 className="font-serif text-[20px] tracking-[-0.015em]">
            Status timeline
          </h2>
          {history.length > 0 ? (
            <ol className="border-l border-border pl-4">
              {history.map((entry) => (
                <li key={entry.id} className="relative pb-6 last:pb-0">
                  <span
                    className="absolute -left-[21px] top-1.5 size-2 rounded-full bg-accent-foreground"
                    aria-hidden="true"
                  />
                  <p className="text-sm font-semibold text-foreground">
                    {REQUEST_STATUS_LABELS[entry.to_status]}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {entry.from_status
                      ? `Moved from ${REQUEST_STATUS_LABELS[entry.from_status]} by ${entry.actor_name}`
                      : `Submitted by ${entry.actor_name}`}
                  </p>
                  <time
                    dateTime={entry.created_at}
                    className="mt-1 block text-xs text-muted-foreground"
                  >
                    {formatRequestDate(entry.created_at, {
                      includeTime: true,
                    })}
                  </time>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">
              No status history entries recorded yet.
            </p>
          )}
        </aside>
      </div>
    </article>
  );
}
