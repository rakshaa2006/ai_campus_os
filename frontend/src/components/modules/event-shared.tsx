import { Ban, CheckCircle2, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { getEventVisual, type EventVisual } from "@/lib/campus-visuals";
import type { CampusEventRecord, EventCategory } from "@/types/event";
import type { Profile, UserRole } from "@/types/profile";

export const EVENT_CATEGORY_LABELS: Record<EventCategory, string> = {
  academic: "Academic",
  seminar: "Seminar",
  workshop: "Workshop",
  competition: "Competition",
  project_expo: "Project Expo",
  campus: "Campus",
};

const CATEGORY_VISUAL_IDS: Record<EventCategory, string> = {
  project_expo: "evt-1",
  competition: "evt-2",
  seminar: "evt-3",
  workshop: "evt-4",
  academic: "evt-3",
  campus: "evt-1",
};

export function getVisualForEvent(
  event: Pick<CampusEventRecord, "id" | "category">
): EventVisual {
  return getEventVisual(CATEGORY_VISUAL_IDS[event.category] ?? event.id);
}

export function canCreateEvent(role: UserRole | undefined): boolean {
  return role === "faculty" || role === "admin";
}

export function canModifyEvent(
  profile: Pick<Profile, "id" | "role"> | null | undefined,
  event: Pick<CampusEventRecord, "organiser_id">
): boolean {
  if (!profile) return false;
  if (profile.role === "admin") return true;
  return profile.role === "faculty" && profile.id === event.organiser_id;
}

export function hasEventStarted(
  startsAtIso: string,
  referenceNowMs: number | null
): boolean {
  if (referenceNowMs === null) return false;
  const startMs = Date.parse(startsAtIso);
  if (Number.isNaN(startMs)) return false;
  return startMs <= referenceNowMs;
}

export function isEventFull(
  event: Pick<CampusEventRecord, "capacity" | "attendee_count">
): boolean {
  return event.capacity !== null && event.attendee_count >= event.capacity;
}

export function formatEventDatePill(startsAtIso: string): string {
  const ms = Date.parse(startsAtIso);
  if (Number.isNaN(ms)) return "TBD";

  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(ms);
}

export function formatEventTimeRange(
  startsAtIso: string,
  endsAtIso: string
): string {
  const startMs = Date.parse(startsAtIso);
  const endMs = Date.parse(endsAtIso);
  if (Number.isNaN(startMs)) return "";

  const timeFmt = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });

  if (Number.isNaN(endMs)) {
    return timeFmt.format(startMs);
  }

  return `${timeFmt.format(startMs)} – ${timeFmt.format(endMs)}`;
}

export function formatEventDateTime(isoString: string): string {
  const ms = Date.parse(isoString);
  if (Number.isNaN(ms)) return "";

  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(ms);
}

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatEventCountdown(
  startsAtIso: string,
  referenceNowMs: number | null
): string {
  if (referenceNowMs === null) return "";
  const startMs = Date.parse(startsAtIso);
  if (Number.isNaN(startMs)) return "";
  const diffMs = startMs - referenceNowMs;
  if (diffMs <= 0) return "Starting now";
  const totalMinutes = Math.floor(diffMs / 60_000);
  if (totalMinutes < 60) {
    return `In ${Math.max(1, totalMinutes)}m`;
  }
  const totalHours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (totalHours < 24) {
    return mins > 0 ? `In ${totalHours}h ${mins}m` : `In ${totalHours}h`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  if (days < 7 && remHours > 0) {
    return `In ${days}d ${remHours}h`;
  }
  return `In ${days} day${days === 1 ? "" : "s"}`;
}

export function formatAttendeeSummary(
  event: Pick<CampusEventRecord, "attendee_count" | "capacity">
): string {
  if (event.capacity === null) {
    return `${event.attendee_count} attending`;
  }
  return `${event.attendee_count} / ${event.capacity} attending`;
}

function getLocalStartOfWeekMs(ms: number): number {
  const d = new Date(ms);
  const day = d.getDay(); // 0 (Sun) - 6 (Sat)
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + diffToMonday);
  return d.getTime();
}

export interface EventWeekGroup {
  key: string;
  label: string;
  events: CampusEventRecord[];
}

export function groupEventsByWeek(
  events: CampusEventRecord[],
  referenceNowMs: number | null
): EventWeekGroup[] {
  const groups = new Map<string, EventWeekGroup>();
  const currentWeekStartMs =
    referenceNowMs !== null ? getLocalStartOfWeekMs(referenceNowMs) : null;
  const oneWeekMs = 7 * 24 * 60 * 60 * 1000;

  for (const event of events) {
    const startMs = Date.parse(event.starts_at);
    if (Number.isNaN(startMs)) continue;

    const eventWeekStartMs = getLocalStartOfWeekMs(startMs);
    let key = `week-${eventWeekStartMs}`;
    let label = `Week of ${new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
    }).format(eventWeekStartMs)}`;

    if (currentWeekStartMs !== null) {
      if (eventWeekStartMs < currentWeekStartMs) {
        key = "past-weeks";
        label = "Past events";
      } else if (eventWeekStartMs === currentWeekStartMs) {
        key = `week-${currentWeekStartMs}`;
        label = "This week";
      } else if (eventWeekStartMs === currentWeekStartMs + oneWeekMs) {
        key = `week-${eventWeekStartMs}`;
        label = "Next week";
      }
    }

    const existing = groups.get(key);
    if (existing) {
      existing.events.push(event);
    } else {
      groups.set(key, { key, label, events: [event] });
    }
  }

  return [...groups.values()];
}

export function getRsvpControlState(
  event: CampusEventRecord,
  referenceNowMs: number | null
): {
  label: string;
  disabled: boolean;
  variant: "default" | "secondary" | "outline";
} {
  if (event.status === "cancelled") {
    return { label: "Event cancelled", disabled: true, variant: "outline" };
  }
  if (hasEventStarted(event.starts_at, referenceNowMs)) {
    return { label: "Event started", disabled: true, variant: "outline" };
  }
  if (event.is_rsvped) {
    return { label: "You’re going", disabled: false, variant: "secondary" };
  }
  if (isEventFull(event)) {
    return { label: "Event full", disabled: true, variant: "outline" };
  }
  return { label: "Reserve a place", disabled: false, variant: "default" };
}

export function EventStatusBadges({
  event,
}: {
  event: Pick<
    CampusEventRecord,
    "category" | "status" | "capacity" | "attendee_count" | "is_rsvped"
  >;
}) {
  const full = isEventFull(event);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant="outline" className="rounded-[4px]">
        {EVENT_CATEGORY_LABELS[event.category]}
      </Badge>

      {event.status === "cancelled" ? (
        <Badge variant="destructive" className="rounded-[4px]">
          <Ban aria-hidden="true" />
          Cancelled
        </Badge>
      ) : (
        <>
          {event.is_rsvped && (
            <Badge variant="accent" className="rounded-[4px]">
              <CheckCircle2 aria-hidden="true" />
              Going
            </Badge>
          )}
          {full && !event.is_rsvped && (
            <Badge variant="outline" className="rounded-[4px]">
              <Users aria-hidden="true" />
              Full
            </Badge>
          )}
        </>
      )}
    </div>
  );
}
