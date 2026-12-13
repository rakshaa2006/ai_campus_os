"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Ban,
  Bookmark,
  Calendar,
  CircleAlert,
  Clock3,
  MapPin,
  Pencil,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import {
  canModifyEvent,
  EventStatusBadges,
  formatAttendeeSummary,
  formatEventDateTime,
  formatEventTimeRange,
  getRsvpControlState,
  getVisualForEvent,
} from "@/components/modules/event-shared";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  cancelEvent,
  cancelRsvp,
  EventApiError,
  getEvent,
  getEventAttendeeCount,
  rsvpToEvent,
  saveEvent,
  unsaveEvent,
} from "@/lib/api/events";
import type { CampusEventRecord } from "@/types/event";

export function EventDetailSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading event">
      <Skeleton className="h-10 w-36" />
      <Skeleton className="aspect-[21/9] w-full" />
      <div className="space-y-3">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-11 w-3/4" />
      </div>
      <div className="grid gap-4 border-y border-border py-5 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    </div>
  );
}

export default function EventDetailView({ id }: { id: string }) {
  const router = useRouter();
  const { profile, loading: authLoading } = useAuth();

  const [event, setEvent] = React.useState<CampusEventRecord | null>(null);
  const [nowMs, setNowMs] = React.useState<number | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notFoundState, setNotFoundState] = React.useState(false);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [isRsvpPending, setIsRsvpPending] = React.useState(false);
  const [isSavePending, setIsSavePending] = React.useState(false);

  const [confirmCancelOpen, setConfirmCancelOpen] = React.useState(false);
  const [isCancellingEvent, setIsCancellingEvent] = React.useState(false);
  const [cancelError, setCancelError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (authLoading || !profile) return;

    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;

      setLoading(true);
      setError(null);
      setNotFoundState(false);
      setNowMs(Date.now());

      try {
        const item = await getEvent(id);
        if (!active) return;

        if (!item) {
          setEvent(null);
          setNotFoundState(true);
          return;
        }

        setEvent(item);
      } catch (err: unknown) {
        if (!active) return;
        const message =
          err instanceof EventApiError
            ? err.message
            : "Unable to load this event. Please try again.";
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

  const handleToggleRsvp = async () => {
    if (!event || isRsvpPending) return;
    setIsRsvpPending(true);

    try {
      if (event.is_rsvped) {
        const nextCount = await cancelRsvp(event.id);
        setEvent((current) =>
          current
            ? { ...current, is_rsvped: false, attendee_count: nextCount }
            : current
        );
        toast.success("RSVP cancelled");
      } else {
        const nextCount = await rsvpToEvent(event.id);
        setEvent((current) =>
          current
            ? { ...current, is_rsvped: true, attendee_count: nextCount }
            : current
        );
        toast.success("Spot reserved");
      }
    } catch (err: unknown) {
      const message =
        err instanceof EventApiError
          ? err.message
          : "Unable to update your RSVP.";
      toast.error(message);

      try {
        const refreshedCount = await getEventAttendeeCount(event.id);
        setEvent((current) =>
          current ? { ...current, attendee_count: refreshedCount } : current
        );
      } catch {
        // Ignore best-effort count refresh error
      }
    } finally {
      setIsRsvpPending(false);
    }
  };

  const handleToggleSave = async () => {
    if (!event || isSavePending) return;
    setIsSavePending(true);

    try {
      if (event.is_saved) {
        await unsaveEvent(event.id);
        setEvent((current) =>
          current ? { ...current, is_saved: false } : current
        );
        toast.success("Removed from saved events");
      } else {
        await saveEvent(event.id);
        setEvent((current) =>
          current ? { ...current, is_saved: true } : current
        );
        toast.success("Event saved");
      }
    } catch (err: unknown) {
      const message =
        err instanceof EventApiError
          ? err.message
          : "Unable to update saved status.";
      toast.error(message);
    } finally {
      setIsSavePending(false);
    }
  };

  const handleConfirmCancelEvent = async () => {
    if (!event || isCancellingEvent) return;

    setIsCancellingEvent(true);
    setCancelError(null);

    try {
      const updated = await cancelEvent(event.id);
      setEvent(updated);
      setConfirmCancelOpen(false);
      toast.success("Event cancelled");
    } catch (err: unknown) {
      const message =
        err instanceof EventApiError
          ? err.message
          : "Unable to cancel this event. Please try again.";
      setCancelError(message);
      toast.error(message);
    } finally {
      setIsCancellingEvent(false);
    }
  };

  if (authLoading || loading) {
    return <EventDetailSkeleton />;
  }

  if (error) {
    return (
      <div className="space-y-6">
        <Button asChild variant="ghost" className="h-11 gap-2 px-2">
          <Link href="/events">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to events</span>
          </Link>
        </Button>
        <ErrorState
          title="Unable to load event"
          description={error}
          onRetry={() => setReloadNonce((count) => count + 1)}
        />
      </div>
    );
  }

  if (notFoundState || !event) {
    return (
      <div className="space-y-6">
        <Button asChild variant="ghost" className="h-11 gap-2 px-2">
          <Link href="/events">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to events</span>
          </Link>
        </Button>
        <EmptyState
          icon={Calendar}
          title="Event not found"
          description="This campus event could not be found."
          actionLabel="Return to calendar"
          onAction={() => router.push("/events")}
        />
      </div>
    );
  }

  const visual = getVisualForEvent(event);
  const canModify = canModifyEvent(profile, event);
  const rsvpState = getRsvpControlState(event, nowMs);
  const spotsRemaining =
    event.capacity !== null
      ? Math.max(0, event.capacity - event.attendee_count)
      : null;

  return (
    <article className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Button asChild variant="ghost" className="h-11 gap-2 px-2">
          <Link href="/events">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to events</span>
          </Link>
        </Button>

        {canModify && (
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" className="h-11 gap-2">
              <Link href={`/events/${event.id}/edit`}>
                <Pencil className="size-4" aria-hidden="true" />
                <span>Edit event</span>
              </Link>
            </Button>
            {event.status === "published" && (
              <Button
                type="button"
                variant="outline"
                className="h-11 gap-2 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => {
                  setCancelError(null);
                  setConfirmCancelOpen(true);
                }}
              >
                <Ban className="size-4" aria-hidden="true" />
                <span>Cancel event</span>
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="relative aspect-[21/9] max-h-[340px] w-full overflow-hidden border border-border bg-muted">
        <Image
          src={visual.src}
          alt={visual.alt}
          fill
          priority
          sizes="(max-width: 1200px) 100vw, 1120px"
          className="object-cover"
          style={{ objectPosition: visual.position ?? "center" }}
        />
      </div>

      <header className="space-y-4">
        <p className="eyebrow">Campus event</p>
        <EventStatusBadges event={event} />
        <h1 className="page-title mt-3 max-w-4xl">{event.title}</h1>

        {event.status === "cancelled" && (
          <div
            role="status"
            className="flex items-start gap-2.5 border border-destructive/40 bg-destructive/8 p-4 text-sm text-destructive"
          >
            <Ban className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              This event has been cancelled by the organiser. New RSVPs are
              closed.
            </span>
          </div>
        )}
      </header>

      <section
        className="grid gap-6 border-y border-border py-5 sm:grid-cols-2 lg:grid-cols-4"
        aria-label="Event schedule and details"
      >
        <div>
          <p className="mono-label text-[10px]">When</p>
          <p className="mt-2 flex items-start gap-2 text-[13px] text-foreground">
            <Clock3 className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>
              {formatEventDateTime(event.starts_at)}
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {formatEventTimeRange(event.starts_at, event.ends_at)}
              </span>
            </span>
          </p>
        </div>

        <div>
          <p className="mono-label text-[10px]">Venue</p>
          <p className="mt-2 flex items-start gap-2 text-[13px] text-foreground">
            <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>{event.venue}</span>
          </p>
        </div>

        <div>
          <p className="mono-label text-[10px]">Organiser</p>
          <p className="mt-2 text-[13px] font-medium text-foreground">
            {event.organiser_name}
          </p>
        </div>

        <div>
          <p className="mono-label text-[10px]">Attendance</p>
          <p className="mt-2 flex items-center gap-2 text-[13px] font-medium text-foreground">
            <Users className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>{formatAttendeeSummary(event)}</span>
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {spotsRemaining === null
              ? "Unlimited seats"
              : `${spotsRemaining} ${spotsRemaining === 1 ? "seat" : "seats"} remaining`}
          </p>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant={rsvpState.variant}
          disabled={rsvpState.disabled || isRsvpPending}
          className="h-11 min-w-44"
          onClick={() => void handleToggleRsvp()}
          aria-pressed={event.is_rsvped}
        >
          {isRsvpPending ? "Updating..." : rsvpState.label}
        </Button>

        <Button
          type="button"
          variant="outline"
          disabled={isSavePending}
          className="h-11 gap-2"
          aria-pressed={event.is_saved}
          onClick={() => void handleToggleSave()}
        >
          <Bookmark
            className={`size-4 ${
              event.is_saved
                ? "fill-accent-foreground text-accent-foreground"
                : ""
            }`}
            aria-hidden="true"
          />
          <span>{event.is_saved ? "Saved" : "Save event"}</span>
        </Button>
      </div>

      <section className="space-y-2" aria-label="Event description">
        <h2 className="font-serif text-[20px] tracking-[-0.015em]">About this event</h2>
        <div className="body-editorial max-w-3xl whitespace-pre-wrap text-foreground">
          {event.description || "No additional details were provided."}
        </div>
      </section>

      <AlertDialog
        open={confirmCancelOpen}
        onOpenChange={(open) => {
          if (!isCancellingEvent) {
            setConfirmCancelOpen(open);
            if (!open) setCancelError(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this event?</AlertDialogTitle>
            <AlertDialogDescription>
              &ldquo;{event.title}&rdquo; will remain visible on the calendar
              marked as cancelled, and attendees will no longer be able to RSVP.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {cancelError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/8 p-3 text-sm text-destructive"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{cancelError}</span>
            </div>
          )}

          <AlertDialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isCancellingEvent}
              className="h-11"
              onClick={() => setConfirmCancelOpen(false)}
            >
              Keep published
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={isCancellingEvent}
              className="h-11"
              onClick={() => void handleConfirmCancelEvent()}
            >
              {isCancellingEvent ? "Cancelling..." : "Cancel event"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}
