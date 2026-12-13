"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Ban,
  CameraOff,
  CheckCircle2,
  CircleAlert,
  Compass,
  Flag,
  HandHelping,
  MapPin,
  Pencil,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import {
  canClaimLostItem,
  canDecideClaim,
  canEditLostItem,
  canMarkItemReturned,
  ClaimStatusBadge,
  formatCampusFindDate,
  LOST_ITEM_CATEGORY_LABELS,
  LOST_ITEM_KIND_LABELS,
  LostItemStatusBadge,
} from "@/components/modules/campusfind-shared";
import { ReportContentDialog } from "@/components/modules/report-dialog";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  CampusFindApiError,
  claimLostItem,
  getLostItem,
  handleClaim,
  markItemReturned,
  removeLostItem,
  validateClaimInput,
} from "@/lib/api/campusfind";
import {
  CAMPUSFIND_LIMITS,
  type ItemClaimRecord,
  type LostItemDetail,
  type LostItemRecord,
} from "@/types/campusfind";

type ItemLifecycleAction = "returned" | "removed" | null;

interface TimelineStep {
  key: string;
  label: string;
  detail: string;
  timestamp: string;
}

function buildStatusTimeline(
  item: LostItemRecord,
  claims: ItemClaimRecord[]
): TimelineStep[] {
  const steps: TimelineStep[] = [
    {
      key: `created-${item.id}`,
      label: "Reported as Open",
      detail: `${LOST_ITEM_KIND_LABELS[item.kind]} report posted by ${item.reporter_name}`,
      timestamp: formatCampusFindDate(item.created_at, { includeTime: true }),
    },
  ];

  const chronologicalClaims = [...claims].reverse();
  for (const claim of chronologicalClaims) {
    steps.push({
      key: `claim-sub-${claim.id}`,
      label: "Claim pending",
      detail: `Claim submitted by ${claim.claimant_name}`,
      timestamp: formatCampusFindDate(claim.created_at, { includeTime: true }),
    });

    if (claim.status === "approved") {
      steps.push({
        key: `claim-app-${claim.id}`,
        label: "Claim approved",
        detail: "Verified by reporter or administrator",
        timestamp: claim.reviewed_at
          ? formatCampusFindDate(claim.reviewed_at, { includeTime: true })
          : "",
      });
    } else if (claim.status === "rejected") {
      steps.push({
        key: `claim-rej-${claim.id}`,
        label: "Claim rejected · Reopened",
        detail: "Returned to Open for further claims",
        timestamp: claim.reviewed_at
          ? formatCampusFindDate(claim.reviewed_at, { includeTime: true })
          : "",
      });
    }
  }

  if (item.status === "claim_pending" && claims.length === 0) {
    steps.push({
      key: `pending-cur-${item.id}`,
      label: "Claim pending",
      detail: "A campus user submitted a claim awaiting review",
      timestamp: formatCampusFindDate(item.updated_at, { includeTime: true }),
    });
  } else if (item.status === "returned") {
    steps.push({
      key: `returned-${item.id}`,
      label: "Marked Returned",
      detail: "Item handoff completed",
      timestamp: formatCampusFindDate(item.updated_at, { includeTime: true }),
    });
  } else if (item.status === "removed") {
    steps.push({
      key: `removed-${item.id}`,
      label: "Removed by administrator",
      detail: "Hidden from general CampusFind listings",
      timestamp: formatCampusFindDate(item.updated_at, { includeTime: true }),
    });
  }

  return steps;
}

export function CampusFindDetailSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading item details">
      <Skeleton className="h-10 w-36" />
      <Skeleton className="aspect-[21/9] w-full" />
      <div className="space-y-3">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-11 w-3/4" />
      </div>
      <div className="grid gap-4 border-y border-border py-5 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    </div>
  );
}

export default function CampusFindDetailView({ id }: { id: string }) {
  const router = useRouter();
  const { profile, loading: authLoading } = useAuth();
  const isAdmin = profile?.role === "admin";

  const [detail, setDetail] = React.useState<LostItemDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notFoundState, setNotFoundState] = React.useState(false);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [claimDialogOpen, setClaimDialogOpen] = React.useState(false);
  const [claimMessage, setClaimMessage] = React.useState("");
  const [contactNote, setContactNote] = React.useState("");
  const [claimError, setClaimError] = React.useState<string | null>(null);
  const [isSubmittingClaim, setIsSubmittingClaim] = React.useState(false);

  const [decidingClaimId, setDecidingClaimId] = React.useState<string | null>(
    null
  );

  const [pendingAction, setPendingAction] =
    React.useState<ItemLifecycleAction>(null);
  const [isApplyingAction, setIsApplyingAction] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [reportDialogOpen, setReportDialogOpen] = React.useState(false);

  React.useEffect(() => {
    if (authLoading || !profile) return;

    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;

      setLoading(true);
      setError(null);
      setNotFoundState(false);

      try {
        const data = await getLostItem(id);
        if (!active) return;

        if (!data) {
          setDetail(null);
          setNotFoundState(true);
          return;
        }

        setDetail(data);
      } catch (err: unknown) {
        if (!active) return;
        const message =
          err instanceof CampusFindApiError
            ? err.message
            : "Unable to load this CampusFind report.";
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
  }, [authLoading, profile, id, reloadNonce]);

  const reloadItemDetail = async () => {
    const refreshed = await getLostItem(id);
    if (refreshed) {
      setDetail(refreshed);
    } else {
      setDetail(null);
      setNotFoundState(true);
    }
  };

  const handleSubmitClaim = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!detail || isSubmittingClaim) return;

    setClaimError(null);
    let validated: { message: string; contact_note: string };
    try {
      validated = validateClaimInput(claimMessage, contactNote);
    } catch (err: unknown) {
      setClaimError(
        err instanceof CampusFindApiError
          ? err.message
          : "Enter identifying details for your claim."
      );
      return;
    }

    setIsSubmittingClaim(true);

    try {
      await claimLostItem(
        detail.item.id,
        validated.message,
        validated.contact_note
      );
      setClaimDialogOpen(false);
      setClaimMessage("");
      setContactNote("");
      await reloadItemDetail();
      toast.success("Claim submitted");
    } catch (err: unknown) {
      const message =
        err instanceof CampusFindApiError
          ? err.message
          : "Unable to submit your claim.";
      setClaimError(message);
      toast.error(message);
    } finally {
      setIsSubmittingClaim(false);
    }
  };

  const handleDecideClaim = async (
    claimId: string,
    decision: "approved" | "rejected"
  ) => {
    if (decidingClaimId) return;

    setDecidingClaimId(claimId);
    try {
      await handleClaim(claimId, decision);
      await reloadItemDetail();
      toast.success(
        decision === "approved"
          ? "Claim approved and item marked returned"
          : "Claim rejected and report reopened"
      );
    } catch (err: unknown) {
      const message =
        err instanceof CampusFindApiError
          ? err.message
          : "Unable to update claim decision.";
      toast.error(message);
    } finally {
      setDecidingClaimId(null);
    }
  };

  const handleConfirmLifecycleAction = async () => {
    if (!detail || !pendingAction || isApplyingAction) return;

    setIsApplyingAction(true);
    setActionError(null);

    try {
      if (pendingAction === "returned") {
        await markItemReturned(detail.item.id);
        setPendingAction(null);
        await reloadItemDetail();
        toast.success("Item marked as returned");
      } else if (pendingAction === "removed") {
        await removeLostItem(detail.item.id);
        setPendingAction(null);
        toast.success("Report removed from listings");
        router.push("/campusfind");
      }
    } catch (err: unknown) {
      const message =
        err instanceof CampusFindApiError
          ? err.message
          : "Unable to complete action.";
      setActionError(message);
      toast.error(message);
    } finally {
      setIsApplyingAction(false);
    }
  };

  if (authLoading || loading) {
    return <CampusFindDetailSkeleton />;
  }

  if (error) {
    return (
      <div className="space-y-6">
        <Button asChild variant="ghost" className="h-11 gap-2 px-2">
          <Link href="/campusfind">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to CampusFind</span>
          </Link>
        </Button>
        <ErrorState
          title="Unable to load report"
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
          <Link href="/campusfind">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to CampusFind</span>
          </Link>
        </Button>
        <EmptyState
          icon={Compass}
          title="Report not found"
          description="This item report was removed or does not exist."
          actionLabel="Return to CampusFind"
          onAction={() => router.push("/campusfind")}
        />
      </div>
    );
  }

  const { item, claims } = detail;
  const showClaimButton = canClaimLostItem(profile, item);
  const claimButtonLabel =
    item.kind === "found" ? "This is mine" : "I found this";
  const showEdit = canEditLostItem(profile, item);
  const showMarkReturned = canMarkItemReturned(profile, item);
  const showRemove = isAdmin && item.status !== "removed";
  const showReport =
    profile?.status === "active" &&
    item.status !== "removed" &&
    profile.id !== item.reporter_id;
  const timelineSteps = buildStatusTimeline(item, claims);

  return (
    <article className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Button asChild variant="ghost" className="h-11 gap-2 px-2">
          <Link href="/campusfind">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to CampusFind</span>
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          {showEdit && (
            <Button asChild variant="outline" className="h-11 gap-2">
              <Link href={`/campusfind/${item.id}/edit`}>
                <Pencil className="size-4" aria-hidden="true" />
                <span>Edit</span>
              </Link>
            </Button>
          )}

          {showMarkReturned && (
            <Button
              type="button"
              variant="outline"
              className="h-11 gap-2"
              onClick={() => {
                setActionError(null);
                setPendingAction("returned");
              }}
            >
              <CheckCircle2 className="size-4" aria-hidden="true" />
              <span>Mark returned</span>
            </Button>
          )}

          {showRemove && (
            <Button
              type="button"
              variant="outline"
              className="h-11 gap-2 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => {
                setActionError(null);
                setPendingAction("removed");
              }}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              <span>Remove</span>
            </Button>
          )}

          {showReport && (
            <Button
              type="button"
              variant="outline"
              className="h-11 gap-2"
              onClick={() => setReportDialogOpen(true)}
            >
              <Flag className="size-4" aria-hidden="true" />
              <span>Report</span>
            </Button>
          )}
        </div>
      </div>

      <div className="relative aspect-[21/9] max-h-[360px] w-full overflow-hidden border border-border bg-muted">
        {item.signed_photo_url ? (
          <Image
            src={item.signed_photo_url}
            alt={`Photo of ${item.title}`}
            fill
            unoptimized
            className="object-cover"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
            <CameraOff className="size-8" aria-hidden="true" />
            <span className="mono-label text-[10px]">
              No photo attached to this report
            </span>
          </div>
        )}
      </div>

      <header className="space-y-4">
        <p className="eyebrow">CampusFind report</p>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="rounded-[4px]">
            {LOST_ITEM_KIND_LABELS[item.kind]}
          </Badge>
          <Badge variant="secondary" className="rounded-[4px]">
            {LOST_ITEM_CATEGORY_LABELS[item.category]}
          </Badge>
          <LostItemStatusBadge status={item.status} showDot />
        </div>
        <h1 className="page-title mt-3 max-w-4xl">{item.title}</h1>

        {item.status === "removed" && (
          <div
            role="status"
            className="flex items-start gap-2.5 border border-destructive/40 bg-destructive/8 p-4 text-sm text-destructive"
          >
            <Ban className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              This report has been removed by an administrator and is hidden
              from standard users.
            </span>
          </div>
        )}
      </header>

      <section
        className="grid gap-6 border-y border-border py-5 sm:grid-cols-2 lg:grid-cols-4"
        aria-label="Report metadata"
      >
        <div>
          <p className="mono-label text-[10px]">Location</p>
          <p className="mt-2 flex items-start gap-1.5 text-[13px] text-foreground">
            <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>{item.location_text}</span>
          </p>
        </div>

        <div>
          <p className="mono-label text-[10px]">
            Date {item.kind === "lost" ? "lost" : "found"}
          </p>
          <p className="mt-2 text-[13px] text-foreground">
            {formatCampusFindDate(item.occurred_on)}
          </p>
        </div>

        <div>
          <p className="mono-label text-[10px]">Reported by</p>
          <p className="mt-2 text-[13px] font-medium text-foreground">
            {item.reporter_name}
          </p>
        </div>

        <div>
          <p className="mono-label text-[10px]">Posted</p>
          <p className="mt-2 text-[13px] text-foreground">
            {formatCampusFindDate(item.created_at, { includeTime: true })}
          </p>
        </div>
      </section>

      {showClaimButton && (
        <div>
          <Button
            type="button"
            className="h-11 gap-2"
            onClick={() => {
              setClaimError(null);
              setClaimDialogOpen(true);
            }}
          >
            <HandHelping className="size-4" aria-hidden="true" />
            <span>{claimButtonLabel}</span>
          </Button>
        </div>
      )}

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(280px,0.75fr)]">
        <div className="space-y-8">
          <section className="space-y-3" aria-label="Item description">
            <h2 className="font-serif text-[20px] tracking-[-0.015em]">
              Identifying details
            </h2>
            <div className="body-editorial whitespace-pre-wrap text-foreground">
              {item.description}
            </div>
          </section>

          {claims.length > 0 && (
            <section
              className="space-y-4 border-t border-border pt-6"
              aria-label="Claims"
            >
              <div className="flex items-center justify-between gap-4">
                <h2 className="font-serif text-[20px] tracking-[-0.015em]">
                  Claims
                </h2>
                <span className="mono-label text-[10px]">
                  {claims.length} {claims.length === 1 ? "claim" : "claims"}
                </span>
              </div>

              <ol className="divide-y divide-border border-y border-border">
                {claims.map((claim) => {
                  const canDecide = canDecideClaim(profile, item, claim);
                  const isBusy = decidingClaimId === claim.id;

                  return (
                    <li key={claim.id} className="space-y-3 py-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-foreground">
                            {claim.claimant_name}
                          </span>
                          <ClaimStatusBadge status={claim.status} />
                        </div>
                        <time
                          dateTime={claim.created_at}
                          className="text-xs text-muted-foreground"
                        >
                          {formatCampusFindDate(claim.created_at, {
                            includeTime: true,
                          })}
                        </time>
                      </div>

                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                        {claim.message}
                      </p>

                      {claim.contact_note && (
                        <p className="text-xs text-muted-foreground">
                          Contact note:{" "}
                          <span className="font-medium text-foreground">
                            {claim.contact_note}
                          </span>
                        </p>
                      )}

                      {canDecide && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <Button
                            type="button"
                            size="sm"
                            className="h-11"
                            disabled={Boolean(decidingClaimId)}
                            onClick={() =>
                              void handleDecideClaim(claim.id, "approved")
                            }
                          >
                            {isBusy ? "Saving..." : "Approve claim"}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-11"
                            disabled={Boolean(decidingClaimId)}
                            onClick={() =>
                              void handleDecideClaim(claim.id, "rejected")
                            }
                          >
                            {isBusy ? "Saving..." : "Reject claim"}
                          </Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>
          )}
        </div>

        <aside className="space-y-4" aria-label="Status timeline">
          <h2 className="font-serif text-[20px] tracking-[-0.015em]">
            Status timeline
          </h2>
          <ol className="border-l border-border pl-4">
            {timelineSteps.map((step) => (
              <li key={step.key} className="relative pb-6 last:pb-0">
                <span
                  className="absolute -left-[21px] top-1.5 size-2 rounded-full bg-accent-foreground"
                  aria-hidden="true"
                />
                <p className="text-sm font-semibold text-foreground">
                  {step.label}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {step.detail}
                </p>
                {step.timestamp && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {step.timestamp}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </aside>
      </div>

      {/* Claim Dialog ("This is mine" / "I found this") */}
      <Dialog
        open={claimDialogOpen}
        onOpenChange={(open) => {
          if (!isSubmittingClaim) {
            setClaimDialogOpen(open);
            if (!open) setClaimError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{claimButtonLabel}</DialogTitle>
            <DialogDescription>
              Share verifying details only the owner or finder would know. Only
              the reporter and campus administrators can view your claim.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(event) => void handleSubmitClaim(event)}
            noValidate
            className="space-y-4"
          >
            {claimError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/8 p-3 text-sm text-destructive"
              >
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{claimError}</span>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <Label htmlFor="claim-message">Verification details</Label>
                <span className="mono-label text-[10px]">
                  {claimMessage.trim().length}/
                  {CAMPUSFIND_LIMITS.claimMessageMax}
                </span>
              </div>
              <Textarea
                id="claim-message"
                rows={4}
                value={claimMessage}
                maxLength={CAMPUSFIND_LIMITS.claimMessageMax}
                onChange={(event) => {
                  setClaimMessage(event.target.value);
                  if (claimError) setClaimError(null);
                }}
                placeholder="Describe unique markings, serial characters, lock-screen details, or where it can be picked up..."
                aria-invalid={Boolean(claimError)}
                aria-describedby={claimError ? "claim-form-hint" : "claim-form-hint"}
              />
              <p id="claim-form-hint" className="text-xs text-muted-foreground">
                Submitting moves this item to Claim pending until reviewed.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="claim-contact-note">
                Contact note (optional)
              </Label>
              <Input
                id="claim-contact-note"
                value={contactNote}
                maxLength={CAMPUSFIND_LIMITS.contactNoteMax}
                onChange={(event) => setContactNote(event.target.value)}
                placeholder="Preferred campus meetup spot or department desk"
                className="h-11"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isSubmittingClaim}
                className="h-11"
                onClick={() => setClaimDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmittingClaim}
                className="h-11"
              >
                {isSubmittingClaim ? "Submitting..." : "Submit claim"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Mark returned / Remove Confirmation AlertDialog */}
      <AlertDialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open && !isApplyingAction) {
            setPendingAction(null);
            setActionError(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingAction === "removed"
                ? "Remove this CampusFind report?"
                : "Mark this item as returned?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingAction === "removed"
                ? `"${item.title}" will be marked Removed and hidden from student and faculty views.`
                : `"${item.title}" will be marked Returned and closed to new claims.`}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {actionError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/8 p-3 text-sm text-destructive"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{actionError}</span>
            </div>
          )}

          <AlertDialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isApplyingAction}
              className="h-11"
              onClick={() => setPendingAction(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={pendingAction === "removed" ? "destructive" : "default"}
              disabled={isApplyingAction}
              className="h-11"
              onClick={() => void handleConfirmLifecycleAction()}
            >
              {isApplyingAction
                ? "Updating..."
                : pendingAction === "removed"
                  ? "Remove report"
                  : "Confirm returned"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ReportContentDialog
        open={reportDialogOpen}
        onOpenChange={setReportDialogOpen}
        targetType="campusfind"
        targetId={item.id}
        targetTitle={item.title}
      />
    </article>
  );
}
