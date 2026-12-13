"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Calendar, CircleAlert, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import {
  canCreateEvent,
  canModifyEvent,
  EVENT_CATEGORY_LABELS,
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
import { Textarea } from "@/components/ui/textarea";
import {
  createEvent,
  EventApiError,
  getEvent,
  updateEvent,
  validateEventInput,
} from "@/lib/api/events";
import {
  EVENT_CATEGORIES,
  EVENT_LIMITS,
  type CampusEventRecord,
  type EventCategory,
  type EventInput,
} from "@/types/event";
import { getProfileDisplayName } from "@/types/profile";

interface EventEditorProps {
  mode: "create" | "edit";
  eventId?: string;
}

interface FieldErrors {
  title?: string;
  venue?: string;
  startsAt?: string;
  endsAt?: string;
  capacity?: string;
  description?: string;
}

function padTwo(n: number): string {
  return String(n).padStart(2, "0");
}

function toLocalDateTimeInputValue(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${padTwo(date.getMonth() + 1)}-${padTwo(date.getDate())}T${padTwo(date.getHours())}:${padTwo(date.getMinutes())}`;
}

function FieldErrorMessage({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p
      id={id}
      role="alert"
      className="flex items-center gap-1.5 text-xs text-destructive"
    >
      <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}

export function EventEditorSkeleton() {
  return (
    <div
      className="max-w-3xl space-y-6"
      role="status"
      aria-label="Loading event editor"
    >
      <Skeleton className="h-10 w-36" />
      <div className="space-y-2 border-b border-border pb-5">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-10 w-72" />
      </div>
      <div className="space-y-4">
        <Skeleton className="h-11 w-full" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
        <Skeleton className="h-40 w-full" />
      </div>
    </div>
  );
}

export default function EventEditor({ mode, eventId }: EventEditorProps) {
  const router = useRouter();
  const { profile, loading: authLoading } = useAuth();

  const [existing, setExisting] = React.useState<CampusEventRecord | null>(null);
  const [loadingRecord, setLoadingRecord] = React.useState(mode === "edit");
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [notFoundState, setNotFoundState] = React.useState(false);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState<EventCategory>("seminar");
  const [venue, setVenue] = React.useState("");
  const [startsAt, setStartsAt] = React.useState("");
  const [endsAt, setEndsAt] = React.useState("");
  const [capacityText, setCapacityText] = React.useState("");
  const [description, setDescription] = React.useState("");

  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (mode !== "create") return;

    const timer = window.setTimeout(() => {
      const start = new Date();
      start.setDate(start.getDate() + 1);
      start.setHours(10, 0, 0, 0);
      const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

      setStartsAt((current) =>
        current || toLocalDateTimeInputValue(start.getTime())
      );
      setEndsAt((current) =>
        current || toLocalDateTimeInputValue(end.getTime())
      );
    }, 0);

    return () => window.clearTimeout(timer);
  }, [mode]);

  React.useEffect(() => {
    if (mode !== "edit" || !eventId) return;
    if (authLoading || !profile) return;

    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;

      setLoadingRecord(true);
      setLoadError(null);
      setNotFoundState(false);

      try {
        const item = await getEvent(eventId);
        if (!active) return;

        if (!item) {
          setExisting(null);
          setNotFoundState(true);
          return;
        }

        setExisting(item);
        setTitle(item.title);
        setCategory(item.category);
        setVenue(item.venue);

        const parsedStart = Date.parse(item.starts_at);
        const parsedEnd = Date.parse(item.ends_at);
        setStartsAt(
          Number.isNaN(parsedStart)
            ? ""
            : toLocalDateTimeInputValue(parsedStart)
        );
        setEndsAt(
          Number.isNaN(parsedEnd) ? "" : toLocalDateTimeInputValue(parsedEnd)
        );
        setCapacityText(
          item.capacity !== null ? String(item.capacity) : ""
        );
        setDescription(item.description);
      } catch (err: unknown) {
        if (!active) return;
        const message =
          err instanceof EventApiError
            ? err.message
            : "Unable to load this event for editing.";
        setLoadError(message);
      } finally {
        if (active) {
          setLoadingRecord(false);
        }
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [mode, eventId, authLoading, profile, reloadNonce]);

  const validateFields = (): EventInput | null => {
    const errors: FieldErrors = {};
    const trimmedTitle = title.trim();
    const trimmedVenue = venue.trim();
    const trimmedDescription = description.trim();
    const trimmedCapacity = capacityText.trim();

    if (trimmedTitle.length < EVENT_LIMITS.titleMin) {
      errors.title = `Title must be at least ${EVENT_LIMITS.titleMin} characters.`;
    } else if (trimmedTitle.length > EVENT_LIMITS.titleMax) {
      errors.title = `Title cannot exceed ${EVENT_LIMITS.titleMax} characters.`;
    }

    if (trimmedVenue.length < EVENT_LIMITS.venueMin) {
      errors.venue = "Enter a campus venue or room.";
    } else if (trimmedVenue.length > EVENT_LIMITS.venueMax) {
      errors.venue = `Venue cannot exceed ${EVENT_LIMITS.venueMax} characters.`;
    }

    const startsMs = Date.parse(startsAt);
    const endsMs = Date.parse(endsAt);

    if (!startsAt || Number.isNaN(startsMs)) {
      errors.startsAt = "Select a valid start date and time.";
    }

    if (!endsAt || Number.isNaN(endsMs)) {
      errors.endsAt = "Select a valid end date and time.";
    } else if (!Number.isNaN(startsMs) && endsMs <= startsMs) {
      errors.endsAt = "End time must be after the start time.";
    }

    let capacity: number | null = null;
    if (trimmedCapacity.length > 0) {
      const parsed = Number(trimmedCapacity);
      if (
        !Number.isInteger(parsed) ||
        parsed < EVENT_LIMITS.capacityMin
      ) {
        errors.capacity =
          "Enter a whole number greater than 0, or leave blank for unlimited seats.";
      } else {
        capacity = parsed;
      }
    }

    if (trimmedDescription.length > EVENT_LIMITS.descriptionMax) {
      errors.description = `Description cannot exceed ${EVENT_LIMITS.descriptionMax.toLocaleString()} characters.`;
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return null;
    }

    const input: EventInput = {
      title: trimmedTitle,
      description: trimmedDescription,
      category,
      venue: trimmedVenue,
      starts_at: new Date(startsMs).toISOString(),
      ends_at: new Date(endsMs).toISOString(),
      capacity,
    };

    try {
      validateEventInput(input);
      return input;
    } catch (err: unknown) {
      setSubmitError(
        err instanceof EventApiError
          ? err.message
          : "Please review the event details."
      );
      return null;
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    setSubmitError(null);
    const input = validateFields();
    if (!input) return;

    setIsSubmitting(true);

    try {
      const saved =
        mode === "edit" && eventId
          ? await updateEvent(eventId, input)
          : await createEvent(input);

      toast.success(mode === "edit" ? "Event updated" : "Event published");
      router.push(`/events/${saved.id}`);
    } catch (err: unknown) {
      const message =
        err instanceof EventApiError
          ? err.message
          : mode === "edit"
            ? "Unable to update event. Please try again."
            : "Unable to publish event. Please try again.";
      setSubmitError(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (authLoading || loadingRecord) {
    return <EventEditorSkeleton />;
  }

  const backHref =
    mode === "edit" && eventId ? `/events/${eventId}` : "/events";

  if (mode === "create" && !canCreateEvent(profile?.role)) {
    return (
      <section
        className="max-w-2xl space-y-5 border-y border-border py-10"
        role="status"
      >
        <p className="eyebrow">Access control</p>
        <div className="flex items-center gap-2 text-destructive">
          <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
          <span className="mono-label text-[10px] text-destructive">
            Restricted to faculty and admins
          </span>
        </div>
        <h1 className="page-title text-[30px]">You cannot create events.</h1>
        <p className="lede">
          Only faculty and administrators can publish campus calendar events.
        </p>
        <Button asChild variant="outline" className="h-11">
          <Link href="/events">Return to calendar</Link>
        </Button>
      </section>
    );
  }

  if (mode === "edit" && loadError) {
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
          description={loadError}
          onRetry={() => setReloadNonce((count) => count + 1)}
        />
      </div>
    );
  }

  if (mode === "edit" && (notFoundState || !existing)) {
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

  if (mode === "edit" && existing && !canModifyEvent(profile, existing)) {
    return (
      <section
        className="max-w-2xl space-y-5 border-y border-border py-10"
        role="status"
      >
        <p className="eyebrow">Access control</p>
        <div className="flex items-center gap-2 text-destructive">
          <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
          <span className="mono-label text-[10px] text-destructive">
            Organiser or admin required
          </span>
        </div>
        <h1 className="page-title text-[30px]">You cannot edit this event.</h1>
        <p className="lede">
          Only the faculty organiser who created this event or an administrator
          can edit it.
        </p>
        <Button asChild variant="outline" className="h-11">
          <Link href={`/events/${existing.id}`}>Back to event</Link>
        </Button>
      </section>
    );
  }

  return (
    <div className="max-w-3xl space-y-8">
      <Button asChild variant="ghost" className="h-11 gap-2 px-2">
        <Link href={backHref}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>
            {mode === "edit" ? "Back to event" : "Back to events"}
          </span>
        </Link>
      </Button>

      <header className="space-y-2 border-b border-border pb-6">
        <p className="eyebrow">
          {mode === "edit" ? "Update schedule entry" : "Schedule campus event"}
        </p>
        <h1 className="page-title mt-3">
          {mode === "edit" ? "Edit event." : "New event."}
        </h1>
        <p className="lede mt-2">
          {mode === "edit"
            ? "Adjust event details, room venue, timing, or seat capacity."
            : `Organised by ${getProfileDisplayName(profile)} (${profile?.role ?? "faculty"}).`}
        </p>
      </header>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
        className="space-y-6"
      >
        {submitError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-md border border-destructive/40 bg-destructive/8 p-3.5 text-sm text-destructive"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{submitError}</span>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="event-title">Event title</Label>
            <span className="mono-label text-[10px]">
              {title.trim().length}/{EVENT_LIMITS.titleMax}
            </span>
          </div>
          <Input
            id="event-title"
            value={title}
            maxLength={EVENT_LIMITS.titleMax}
            onChange={(event) => {
              setTitle(event.target.value);
              if (fieldErrors.title) {
                setFieldErrors((prev) => ({ ...prev, title: undefined }));
              }
            }}
            placeholder="Spring Robotics & Embedded Systems Showcase"
            aria-invalid={Boolean(fieldErrors.title)}
            aria-describedby={
              fieldErrors.title
                ? "event-title-hint event-title-error"
                : "event-title-hint"
            }
            className="h-11"
          />
          <p id="event-title-hint" className="text-xs text-muted-foreground">
            Use {EVENT_LIMITS.titleMin} to {EVENT_LIMITS.titleMax} characters.
          </p>
          <FieldErrorMessage
            id="event-title-error"
            message={fieldErrors.title}
          />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="event-category">Category</Label>
            <Select
              value={category}
              onValueChange={(value) => setCategory(value as EventCategory)}
            >
              <SelectTrigger id="event-category" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EVENT_CATEGORIES.map((item) => (
                  <SelectItem key={item} value={item}>
                    {EVENT_CATEGORY_LABELS[item]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="event-venue">Venue</Label>
            <Input
              id="event-venue"
              value={venue}
              maxLength={EVENT_LIMITS.venueMax}
              onChange={(event) => {
                setVenue(event.target.value);
                if (fieldErrors.venue) {
                  setFieldErrors((prev) => ({ ...prev, venue: undefined }));
                }
              }}
              placeholder="Main Seminar Hall"
              aria-invalid={Boolean(fieldErrors.venue)}
              aria-describedby={
                fieldErrors.venue ? "event-venue-error" : undefined
              }
              className="h-11"
            />
            <FieldErrorMessage
              id="event-venue-error"
              message={fieldErrors.venue}
            />
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="event-starts-at">Starts at</Label>
            <Input
              id="event-starts-at"
              type="datetime-local"
              value={startsAt}
              onChange={(event) => {
                setStartsAt(event.target.value);
                if (fieldErrors.startsAt) {
                  setFieldErrors((prev) => ({ ...prev, startsAt: undefined }));
                }
              }}
              aria-invalid={Boolean(fieldErrors.startsAt)}
              aria-describedby={
                fieldErrors.startsAt ? "event-starts-error" : undefined
              }
              className="h-11"
            />
            <FieldErrorMessage
              id="event-starts-error"
              message={fieldErrors.startsAt}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="event-ends-at">Ends at</Label>
            <Input
              id="event-ends-at"
              type="datetime-local"
              value={endsAt}
              onChange={(event) => {
                setEndsAt(event.target.value);
                if (fieldErrors.endsAt) {
                  setFieldErrors((prev) => ({ ...prev, endsAt: undefined }));
                }
              }}
              aria-invalid={Boolean(fieldErrors.endsAt)}
              aria-describedby={
                fieldErrors.endsAt ? "event-ends-error" : undefined
              }
              className="h-11"
            />
            <FieldErrorMessage
              id="event-ends-error"
              message={fieldErrors.endsAt}
            />
          </div>
        </div>

        <div className="space-y-2 sm:max-w-xs">
          <Label htmlFor="event-capacity">Seat capacity (optional)</Label>
          <Input
            id="event-capacity"
            type="number"
            min={EVENT_LIMITS.capacityMin}
            step={1}
            inputMode="numeric"
            value={capacityText}
            onChange={(event) => {
              setCapacityText(event.target.value);
              if (fieldErrors.capacity) {
                setFieldErrors((prev) => ({ ...prev, capacity: undefined }));
              }
            }}
            placeholder="Unlimited"
            aria-invalid={Boolean(fieldErrors.capacity)}
            aria-describedby={
              fieldErrors.capacity
                ? "event-capacity-hint event-capacity-error"
                : "event-capacity-hint"
            }
            className="h-11"
          />
          <p id="event-capacity-hint" className="text-xs text-muted-foreground">
            Leave blank for unlimited capacity.
          </p>
          <FieldErrorMessage
            id="event-capacity-error"
            message={fieldErrors.capacity}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="event-description">Description</Label>
            <span className="mono-label text-[10px]">
              {description.trim().length}/
              {EVENT_LIMITS.descriptionMax.toLocaleString()}
            </span>
          </div>
          <Textarea
            id="event-description"
            rows={6}
            value={description}
            maxLength={EVENT_LIMITS.descriptionMax}
            onChange={(event) => {
              setDescription(event.target.value);
              if (fieldErrors.description) {
                setFieldErrors((prev) => ({ ...prev, description: undefined }));
              }
            }}
            placeholder="Agenda, speakers, prerequisites, and registration instructions..."
            aria-invalid={Boolean(fieldErrors.description)}
            aria-describedby={
              fieldErrors.description ? "event-description-error" : undefined
            }
            className="min-h-[150px]"
          />
          <FieldErrorMessage
            id="event-description-error"
            message={fieldErrors.description}
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          <Button
            asChild
            variant="outline"
            className={
              isSubmitting ? "pointer-events-none h-11 opacity-50" : "h-11"
            }
          >
            <Link
              href={backHref}
              aria-disabled={isSubmitting}
              onClick={(event) => {
                if (isSubmitting) event.preventDefault();
              }}
            >
              Cancel
            </Link>
          </Button>
          <Button type="submit" className="h-11" disabled={isSubmitting}>
            {isSubmitting
              ? mode === "edit"
                ? "Saving changes..."
                : "Publishing event..."
              : mode === "edit"
                ? "Save changes"
                : "Publish event"}
          </Button>
        </div>
      </form>
    </div>
  );
}
