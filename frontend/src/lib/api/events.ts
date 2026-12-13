import { supabase } from "@/lib/supabase";
import {
  EVENT_CATEGORIES,
  EVENT_LIMITS,
  type CampusEventRecord,
  type EventCategory,
  type EventInput,
  type EventStatus,
  type ListEventsParams,
  type ListEventsResult,
} from "@/types/event";

const EVENT_COLUMNS =
  "id, title, description, category, venue, starts_at, ends_at, capacity, status, organiser_id, organiser_name, created_at, updated_at";

interface EventRow {
  id: string;
  title: string;
  description: string;
  category: EventCategory;
  venue: string;
  starts_at: string;
  ends_at: string;
  capacity: number | null;
  status: EventStatus;
  organiser_id: string;
  organiser_name: string;
  created_at: string;
  updated_at: string;
}

interface NormalizedEventPayload {
  title: string;
  description: string;
  category: EventCategory;
  venue: string;
  starts_at: string;
  ends_at: string;
  capacity: number | null;
}

interface PostgrestLikeError {
  code?: string;
  message?: string;
  details?: string | null;
}

export class EventApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EventApiError";
  }
}

function escapeIlikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function toFriendlyError(error: unknown, fallback: string): EventApiError {
  if (error instanceof EventApiError) {
    return error;
  }

  const err = (error ?? {}) as PostgrestLikeError;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();

  if (msg.includes("full capacity")) {
    return new EventApiError("This event is full.");
  }

  if (msg.includes("already started")) {
    return new EventApiError(
      "Registration is closed because this event has already started."
    );
  }

  if (msg.includes("cancelled")) {
    return new EventApiError("This event has been cancelled.");
  }

  if (msg.includes("lower than current attendee count")) {
    return new EventApiError(
      "Capacity cannot be set lower than the current number of RSVPs."
    );
  }

  if (code === "23505" || msg.includes("duplicate rsvp")) {
    return new EventApiError("You have already reserved a spot for this event.");
  }

  if (
    code === "42501" ||
    msg.includes("row-level security") ||
    msg.includes("permission denied") ||
    msg.includes("insufficient_privilege")
  ) {
    return new EventApiError(
      "You do not have permission to perform this action."
    );
  }

  if (code === "23514") {
    return new EventApiError(
      "Please check the event title, venue, start/end times, and capacity."
    );
  }

  if (code === "PGRST116" || code === "22P02" || code === "23503") {
    return new EventApiError("Event not found.");
  }

  if (
    msg.includes("failed to fetch") ||
    msg.includes("network") ||
    msg.includes("fetch")
  ) {
    return new EventApiError(
      "Unable to reach the server. Please check your connection and try again."
    );
  }

  return new EventApiError(fallback);
}

export function validateEventInput(input: EventInput): NormalizedEventPayload {
  const title = input.title.trim();
  if (title.length < EVENT_LIMITS.titleMin) {
    throw new EventApiError(
      `Title must be at least ${EVENT_LIMITS.titleMin} characters.`
    );
  }
  if (title.length > EVENT_LIMITS.titleMax) {
    throw new EventApiError(
      `Title cannot exceed ${EVENT_LIMITS.titleMax} characters.`
    );
  }

  const description = input.description.trim();
  if (description.length > EVENT_LIMITS.descriptionMax) {
    throw new EventApiError(
      `Description cannot exceed ${EVENT_LIMITS.descriptionMax.toLocaleString()} characters.`
    );
  }

  if (!EVENT_CATEGORIES.includes(input.category)) {
    throw new EventApiError("Choose a valid event category.");
  }

  const venue = input.venue.trim();
  if (venue.length < EVENT_LIMITS.venueMin) {
    throw new EventApiError("Venue is required.");
  }
  if (venue.length > EVENT_LIMITS.venueMax) {
    throw new EventApiError(
      `Venue cannot exceed ${EVENT_LIMITS.venueMax} characters.`
    );
  }

  const startsMs = Date.parse(input.starts_at);
  const endsMs = Date.parse(input.ends_at);
  if (Number.isNaN(startsMs)) {
    throw new EventApiError("Choose a valid start date and time.");
  }
  if (Number.isNaN(endsMs)) {
    throw new EventApiError("Choose a valid end date and time.");
  }
  if (endsMs <= startsMs) {
    throw new EventApiError("End time must be after the start time.");
  }

  let normalizedCapacity: number | null = null;
  if (input.capacity !== null) {
    if (
      typeof input.capacity !== "number" ||
      !Number.isInteger(input.capacity) ||
      input.capacity < EVENT_LIMITS.capacityMin
    ) {
      throw new EventApiError(
        "Capacity must be a positive whole number, or leave it blank for unlimited seats."
      );
    }
    normalizedCapacity = input.capacity;
  }

  return {
    title,
    description,
    category: input.category,
    venue,
    starts_at: new Date(startsMs).toISOString(),
    ends_at: new Date(endsMs).toISOString(),
    capacity: normalizedCapacity,
  };
}

async function getCurrentUserId(): Promise<string> {
  const { data: sessionData } = await supabase.auth.getSession();
  if (sessionData.session?.user?.id) {
    return sessionData.session.user.id;
  }

  const { data: userData, error } = await supabase.auth.getUser();
  if (error || !userData.user?.id) {
    throw new EventApiError("Sign in to view or manage campus events.");
  }
  return userData.user.id;
}

export async function getEventAttendeeCount(eventId: string): Promise<number> {
  const trimmedId = eventId.trim();
  if (!trimmedId) {
    throw new EventApiError("Event not found.");
  }

  const { data, error } = await supabase.rpc("get_event_attendee_count", {
    p_event_id: trimmedId,
  });

  if (error) {
    throw toFriendlyError(error, "Unable to load attendee count.");
  }

  return typeof data === "number" ? data : Number(data ?? 0);
}

async function getBatchAttendeeCounts(
  eventIds: string[]
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (eventIds.length === 0) return counts;

  const { data, error } = await supabase.rpc("get_event_attendee_counts", {
    p_event_ids: eventIds,
  });

  if (error) {
    throw toFriendlyError(error, "Unable to load attendee counts.");
  }

  for (const row of (data ?? []) as Array<{
    event_id: string;
    attendee_count: number;
  }>) {
    counts.set(String(row.event_id), Number(row.attendee_count ?? 0));
  }

  return counts;
}

async function hydrateSingleEvent(
  row: EventRow,
  userId: string
): Promise<CampusEventRecord> {
  const [attendeeCount, rsvpRes, saveRes] = await Promise.all([
    getEventAttendeeCount(row.id),
    supabase
      .from("event_rsvps")
      .select("event_id")
      .eq("event_id", row.id)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("event_saves")
      .select("event_id")
      .eq("event_id", row.id)
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  if (rsvpRes.error) {
    throw toFriendlyError(rsvpRes.error, "Unable to verify RSVP status.");
  }
  if (saveRes.error) {
    throw toFriendlyError(saveRes.error, "Unable to verify saved status.");
  }

  return {
    ...row,
    attendee_count: attendeeCount,
    is_rsvped: Boolean(rsvpRes.data),
    is_saved: Boolean(saveRes.data),
  };
}

export async function listEvents({
  search = "",
  tab = "all",
  category = "all",
  page = 1,
  pageSize = 12,
}: ListEventsParams = {}): Promise<ListEventsResult> {
  const userId = await getCurrentUserId();
  const safePage = Math.max(1, Math.floor(page));
  const safePageSize = Math.min(50, Math.max(1, Math.floor(pageSize)));
  const from = (safePage - 1) * safePageSize;
  const to = from + safePageSize - 1;
  const trimmedSearch = search.trim();

  const [rsvpsRes, savesRes] = await Promise.all([
    supabase.from("event_rsvps").select("event_id").eq("user_id", userId),
    supabase.from("event_saves").select("event_id").eq("user_id", userId),
  ]);

  if (rsvpsRes.error) {
    throw toFriendlyError(rsvpsRes.error, "Unable to load your RSVP status.");
  }
  if (savesRes.error) {
    throw toFriendlyError(savesRes.error, "Unable to load your saved events.");
  }

  const rsvpIds = new Set(
    (rsvpsRes.data ?? []).map((row) => String(row.event_id))
  );
  const saveIds = new Set(
    (savesRes.data ?? []).map((row) => String(row.event_id))
  );

  let restrictedIds: string[] | null = null;
  if (tab === "going") {
    restrictedIds = [...rsvpIds];
  } else if (tab === "saved") {
    restrictedIds = [...saveIds];
  }

  if (restrictedIds !== null && restrictedIds.length === 0) {
    return {
      items: [],
      totalCount: 0,
      hasMore: false,
      page: safePage,
      pageSize: safePageSize,
    };
  }

  if (trimmedSearch) {
    const pattern = `%${escapeIlikePattern(trimmedSearch)}%`;
    const [titleMatches, venueMatches] = await Promise.all([
      supabase.from("events").select("id").ilike("title", pattern),
      supabase.from("events").select("id").ilike("venue", pattern),
    ]);

    if (titleMatches.error) {
      throw toFriendlyError(titleMatches.error, "Unable to search events.");
    }
    if (venueMatches.error) {
      throw toFriendlyError(venueMatches.error, "Unable to search events.");
    }

    const searchMatchedIds = new Set<string>();
    for (const row of titleMatches.data ?? []) {
      searchMatchedIds.add(String(row.id));
    }
    for (const row of venueMatches.data ?? []) {
      searchMatchedIds.add(String(row.id));
    }

    if (restrictedIds !== null) {
      restrictedIds = restrictedIds.filter((id) => searchMatchedIds.has(id));
    } else {
      restrictedIds = [...searchMatchedIds];
    }

    if (restrictedIds.length === 0) {
      return {
        items: [],
        totalCount: 0,
        hasMore: false,
        page: safePage,
        pageSize: safePageSize,
      };
    }
  }

  let query = supabase
    .from("events")
    .select(EVENT_COLUMNS, { count: "exact" })
    .order("starts_at", { ascending: true })
    .order("id", { ascending: true });

  if (tab === "all") {
    query = query.eq("status", "published");
  }

  if (category !== "all") {
    query = query.eq("category", category);
  }

  if (restrictedIds !== null) {
    query = query.in("id", restrictedIds);
  }

  const { data, count, error } = await query.range(from, to);

  if (error) {
    throw toFriendlyError(error, "Unable to load events. Please try again.");
  }

  const rows = (data ?? []) as EventRow[];
  const countsMap = await getBatchAttendeeCounts(rows.map((row) => row.id));
  const totalCount = count ?? rows.length;

  const items: CampusEventRecord[] = rows.map((row) => ({
    ...row,
    attendee_count: countsMap.get(row.id) ?? 0,
    is_rsvped: rsvpIds.has(row.id),
    is_saved: saveIds.has(row.id),
  }));

  return {
    items,
    totalCount,
    hasMore: from + items.length < totalCount,
    page: safePage,
    pageSize: safePageSize,
  };
}

export async function getEvent(id: string): Promise<CampusEventRecord | null> {
  const trimmedId = id.trim();
  if (!trimmedId) {
    throw new EventApiError("Event not found.");
  }

  const userId = await getCurrentUserId();
  const { data, error } = await supabase
    .from("events")
    .select(EVENT_COLUMNS)
    .eq("id", trimmedId)
    .maybeSingle();

  if (error) {
    throw toFriendlyError(error, "Unable to load this event. Please try again.");
  }

  if (!data) {
    return null;
  }

  return hydrateSingleEvent(data as EventRow, userId);
}

export async function createEvent(input: EventInput): Promise<CampusEventRecord> {
  const userId = await getCurrentUserId();
  const payload = validateEventInput(input);

  const { data, error } = await supabase
    .from("events")
    .insert(payload)
    .select(EVENT_COLUMNS)
    .single();

  if (error || !data) {
    throw toFriendlyError(error, "Unable to publish event. Please try again.");
  }

  return hydrateSingleEvent(data as EventRow, userId);
}

export async function updateEvent(
  id: string,
  input: EventInput
): Promise<CampusEventRecord> {
  const trimmedId = id.trim();
  if (!trimmedId) {
    throw new EventApiError("Event not found.");
  }

  const userId = await getCurrentUserId();
  const payload = validateEventInput(input);

  const { data, error } = await supabase
    .from("events")
    .update(payload)
    .eq("id", trimmedId)
    .select(EVENT_COLUMNS)
    .maybeSingle();

  if (error) {
    throw toFriendlyError(error, "Unable to update event. Please try again.");
  }

  if (!data) {
    throw new EventApiError(
      "You do not have permission to edit this event, or it no longer exists."
    );
  }

  return hydrateSingleEvent(data as EventRow, userId);
}

export async function cancelEvent(id: string): Promise<CampusEventRecord> {
  const trimmedId = id.trim();
  if (!trimmedId) {
    throw new EventApiError("Event not found.");
  }

  const userId = await getCurrentUserId();
  const { data, error } = await supabase
    .from("events")
    .update({ status: "cancelled" })
    .eq("id", trimmedId)
    .select(EVENT_COLUMNS)
    .maybeSingle();

  if (error) {
    throw toFriendlyError(error, "Unable to cancel event. Please try again.");
  }

  if (!data) {
    throw new EventApiError(
      "You do not have permission to cancel this event, or it no longer exists."
    );
  }

  return hydrateSingleEvent(data as EventRow, userId);
}

export async function rsvpToEvent(eventId: string): Promise<number> {
  const trimmedId = eventId.trim();
  if (!trimmedId) {
    throw new EventApiError("Event not found.");
  }

  const { error } = await supabase
    .from("event_rsvps")
    .insert({ event_id: trimmedId });

  if (error) {
    throw toFriendlyError(error, "Unable to complete RSVP. Please try again.");
  }

  return getEventAttendeeCount(trimmedId);
}

export async function cancelRsvp(eventId: string): Promise<number> {
  const trimmedId = eventId.trim();
  if (!trimmedId) {
    throw new EventApiError("Event not found.");
  }

  const userId = await getCurrentUserId();
  const { error } = await supabase
    .from("event_rsvps")
    .delete()
    .eq("event_id", trimmedId)
    .eq("user_id", userId);

  if (error) {
    throw toFriendlyError(error, "Unable to cancel RSVP. Please try again.");
  }

  return getEventAttendeeCount(trimmedId);
}

export async function saveEvent(eventId: string): Promise<void> {
  const trimmedId = eventId.trim();
  if (!trimmedId) {
    throw new EventApiError("Event not found.");
  }

  const { error } = await supabase
    .from("event_saves")
    .upsert(
      { event_id: trimmedId },
      { onConflict: "event_id,user_id", ignoreDuplicates: true }
    );

  if (error) {
    throw toFriendlyError(error, "Unable to save event. Please try again.");
  }
}

export async function unsaveEvent(eventId: string): Promise<void> {
  const trimmedId = eventId.trim();
  if (!trimmedId) {
    throw new EventApiError("Event not found.");
  }

  const userId = await getCurrentUserId();
  const { error } = await supabase
    .from("event_saves")
    .delete()
    .eq("event_id", trimmedId)
    .eq("user_id", userId);

  if (error) {
    throw toFriendlyError(error, "Unable to remove saved event. Please try again.");
  }
}
