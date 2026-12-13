import { supabase } from "@/lib/supabase";
import type { Announcement } from "@/types/announcement";
import type { CampusEventRecord } from "@/types/event";
import type { ModerationReportRecord } from "@/types/moderation";
import type { ServiceRequestRecord } from "@/types/request";

export class DashboardApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DashboardApiError";
  }
}

export interface StudentDashboardData {
  stats: {
    unreadAnnouncements: number;
    eventsNext7Days: number;
    openRequests: number;
    campusFindUpdates: number;
  };
  latestAnnouncements: Announcement[];
  upcomingEvents: CampusEventRecord[];
  calendarEvents: Array<
    Pick<CampusEventRecord, "id" | "title" | "venue" | "starts_at" | "ends_at">
  >;
}

export interface FacultyDashboardData {
  stats: {
    publishedAnnouncements: number;
    assignedOpenRequests: number;
    upcomingOrganisedEvents: number;
    unreadNotifications: number;
  };
  recentAnnouncements: Omit<Announcement, "is_read">[];
  assignedRequests: ServiceRequestRecord[];
  upcomingEvents: Omit<
    CampusEventRecord,
    "attendee_count" | "is_rsvped" | "is_saved"
  >[];
}

export interface AdminDashboardData {
  stats: {
    totalUsers: number;
    documentsPendingApproval: number;
    openServiceRequests: number;
    moderationQueue: number;
  };
  recentRequests: ServiceRequestRecord[];
  recentOpenReports: ModerationReportRecord[];
}

const ANNOUNCEMENT_COLUMNS =
  "id, title, body, category, is_pinned, is_urgent, audience_type, target_department, target_study_year, author_id, author_name, author_role, created_at, updated_at";

const EVENT_COLUMNS =
  "id, title, description, category, venue, starts_at, ends_at, capacity, status, organiser_id, organiser_name, created_at, updated_at";

const REQUEST_COLUMNS =
  "id, reference_number, title, description, category, priority, status, requester_id, requester_name, assignee_id, assignee_name, resolved_at, created_at, updated_at";

const REPORT_SUMMARY_COLUMNS =
  "id, target_type, target_id, reason, target_preview, reporter_id, reporter_name, status, handled_by, handled_by_name, handled_at, created_at";

function toFriendlyError(
  error: { message?: string } | null | undefined,
  fallback: string
): DashboardApiError {
  const msg = (error?.message ?? "").toLowerCase();
  if (msg.includes("permission denied") || msg.includes("row-level security")) {
    return new DashboardApiError(
      "You do not have permission to view these dashboard metrics."
    );
  }
  if (msg.includes("failed to fetch") || msg.includes("network")) {
    return new DashboardApiError(
      "Unable to reach the server. Please check your connection and try again."
    );
  }
  return new DashboardApiError(fallback);
}

export async function getStudentDashboardData(
  userId: string
): Promise<StudentDashboardData> {
  const now = new Date();
  const nowIso = now.toISOString();
  const next7DaysIso = new Date(
    now.getTime() + 7 * 24 * 60 * 60 * 1000
  ).toISOString();
  const monthStartIso = new Date(
    now.getFullYear(),
    now.getMonth(),
    1
  ).toISOString();
  const monthEndIso = new Date(
    now.getFullYear(),
    now.getMonth() + 1,
    0,
    23,
    59,
    59,
    999
  ).toISOString();

  const [
    unreadRes,
    eventsCountRes,
    requestsCountRes,
    campusFindRes,
    announcementsListRes,
    eventsListRes,
    calendarEventsRes,
  ] = await Promise.all([
    supabase.rpc("get_unread_announcement_count"),
    supabase
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("status", "published")
      .gte("starts_at", nowIso)
      .lte("starts_at", next7DaysIso),
    supabase
      .from("service_requests")
      .select("id", { count: "exact", head: true })
      .eq("requester_id", userId)
      .in("status", ["submitted", "in_review", "in_progress"]),
    supabase.rpc("get_campusfind_update_count"),
    supabase
      .from("announcements")
      .select(ANNOUNCEMENT_COLUMNS)
      .order("is_pinned", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("events")
      .select(EVENT_COLUMNS)
      .eq("status", "published")
      .gte("starts_at", nowIso)
      .order("starts_at", { ascending: true })
      .limit(3),
    supabase
      .from("events")
      .select("id, title, venue, starts_at, ends_at")
      .eq("status", "published")
      .gte("starts_at", monthStartIso)
      .lte("starts_at", monthEndIso)
      .order("starts_at", { ascending: true })
      .limit(50),
  ]);

  if (unreadRes.error) {
    throw toFriendlyError(
      unreadRes.error,
      "Unable to load unread announcement count."
    );
  }
  if (eventsCountRes.error) {
    throw toFriendlyError(
      eventsCountRes.error,
      "Unable to load upcoming events count."
    );
  }
  if (requestsCountRes.error) {
    throw toFriendlyError(
      requestsCountRes.error,
      "Unable to load your open requests count."
    );
  }
  if (campusFindRes.error) {
    throw toFriendlyError(
      campusFindRes.error,
      "Unable to load CampusFind update count."
    );
  }
  if (announcementsListRes.error) {
    throw toFriendlyError(
      announcementsListRes.error,
      "Unable to load latest announcements."
    );
  }
  if (eventsListRes.error) {
    throw toFriendlyError(
      eventsListRes.error,
      "Unable to load upcoming events."
    );
  }

  const rawAnnouncements = (announcementsListRes.data ?? []) as Omit<
    Announcement,
    "is_read"
  >[];
  const rawEvents = (eventsListRes.data ?? []) as Omit<
    CampusEventRecord,
    "attendee_count" | "is_rsvped" | "is_saved"
  >[];

  const annIds = rawAnnouncements.map((a) => a.id);
  const evtIds = rawEvents.map((e) => e.id);

  const [readsRes, rsvpsRes, savesRes, countsRes] = await Promise.all([
    annIds.length > 0
      ? supabase
          .from("announcement_reads")
          .select("announcement_id")
          .in("announcement_id", annIds)
      : Promise.resolve({ data: [], error: null }),
    evtIds.length > 0
      ? supabase
          .from("event_rsvps")
          .select("event_id")
          .eq("user_id", userId)
          .in("event_id", evtIds)
      : Promise.resolve({ data: [], error: null }),
    evtIds.length > 0
      ? supabase
          .from("event_saves")
          .select("event_id")
          .eq("user_id", userId)
          .in("event_id", evtIds)
      : Promise.resolve({ data: [], error: null }),
    evtIds.length > 0
      ? supabase.rpc("get_event_attendee_counts", { p_event_ids: evtIds })
      : Promise.resolve({ data: [], error: null }),
  ]);

  const readIds = new Set(
    (readsRes.data ?? []).map((row) => String(row.announcement_id))
  );
  const rsvpIds = new Set(
    (rsvpsRes.data ?? []).map((row) => String(row.event_id))
  );
  const saveIds = new Set(
    (savesRes.data ?? []).map((row) => String(row.event_id))
  );
  const attendeeCounts = new Map<string, number>();
  for (const row of (countsRes.data ?? []) as Array<{
    event_id: string;
    attendee_count: number;
  }>) {
    attendeeCounts.set(String(row.event_id), Number(row.attendee_count ?? 0));
  }

  return {
    stats: {
      unreadAnnouncements: Number(unreadRes.data ?? 0),
      eventsNext7Days: eventsCountRes.count ?? 0,
      openRequests: requestsCountRes.count ?? 0,
      campusFindUpdates: Number(campusFindRes.data ?? 0),
    },
    latestAnnouncements: rawAnnouncements.map((item) => ({
      ...item,
      is_read: readIds.has(item.id),
    })),
    upcomingEvents: rawEvents.map((item) => ({
      ...item,
      attendee_count: attendeeCounts.get(item.id) ?? 0,
      is_rsvped: rsvpIds.has(item.id),
      is_saved: saveIds.has(item.id),
    })),
    calendarEvents: (calendarEventsRes.data ?? []) as StudentDashboardData["calendarEvents"],
  };
}

export async function getFacultyDashboardData(
  userId: string
): Promise<FacultyDashboardData> {
  const nowIso = new Date().toISOString();

  const [
    publishedCountRes,
    assignedCountRes,
    eventsCountRes,
    unreadNotifsRes,
    announcementsListRes,
    assignedRequestsListRes,
    eventsListRes,
  ] = await Promise.all([
    supabase
      .from("announcements")
      .select("id", { count: "exact", head: true })
      .eq("author_id", userId),
    supabase
      .from("service_requests")
      .select("id", { count: "exact", head: true })
      .eq("assignee_id", userId)
      .in("status", ["submitted", "in_review", "in_progress"]),
    supabase
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("organiser_id", userId)
      .eq("status", "published")
      .gte("starts_at", nowIso),
    supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("is_read", false),
    supabase
      .from("announcements")
      .select(ANNOUNCEMENT_COLUMNS)
      .eq("author_id", userId)
      .order("created_at", { ascending: false })
      .limit(4),
    supabase
      .from("service_requests")
      .select(REQUEST_COLUMNS)
      .eq("assignee_id", userId)
      .in("status", ["submitted", "in_review", "in_progress"])
      .order("created_at", { ascending: false })
      .limit(4),
    supabase
      .from("events")
      .select(EVENT_COLUMNS)
      .eq("organiser_id", userId)
      .eq("status", "published")
      .gte("starts_at", nowIso)
      .order("starts_at", { ascending: true })
      .limit(4),
  ]);

  if (publishedCountRes.error) {
    throw toFriendlyError(
      publishedCountRes.error,
      "Unable to load your published announcements."
    );
  }
  if (assignedCountRes.error) {
    throw toFriendlyError(
      assignedCountRes.error,
      "Unable to load assigned service requests."
    );
  }
  if (eventsCountRes.error) {
    throw toFriendlyError(
      eventsCountRes.error,
      "Unable to load upcoming events."
    );
  }
  if (unreadNotifsRes.error) {
    throw toFriendlyError(
      unreadNotifsRes.error,
      "Unable to load unread notifications."
    );
  }
  if (announcementsListRes.error) {
    throw toFriendlyError(
      announcementsListRes.error,
      "Unable to load your recent announcements."
    );
  }
  if (assignedRequestsListRes.error) {
    throw toFriendlyError(
      assignedRequestsListRes.error,
      "Unable to load assigned requests."
    );
  }
  if (eventsListRes.error) {
    throw toFriendlyError(
      eventsListRes.error,
      "Unable to load upcoming organised events."
    );
  }

  return {
    stats: {
      publishedAnnouncements: publishedCountRes.count ?? 0,
      assignedOpenRequests: assignedCountRes.count ?? 0,
      upcomingOrganisedEvents: eventsCountRes.count ?? 0,
      unreadNotifications: unreadNotifsRes.count ?? 0,
    },
    recentAnnouncements: (announcementsListRes.data ?? []) as Omit<
      Announcement,
      "is_read"
    >[],
    assignedRequests: (assignedRequestsListRes.data ??
      []) as ServiceRequestRecord[],
    upcomingEvents: (eventsListRes.data ?? []) as Omit<
      CampusEventRecord,
      "attendee_count" | "is_rsvped" | "is_saved"
    >[],
  };
}

export async function getAdminDashboardData(): Promise<AdminDashboardData> {
  const [
    totalUsersRes,
    pendingDocsRes,
    openRequestsRes,
    recentRequestsRes,
    openReportsCountRes,
    recentOpenReportsRes,
  ] = await Promise.all([
    supabase.from("profiles").select("id", { count: "exact", head: true }),
    supabase
      .from("document_versions")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending_approval"),
    supabase
      .from("service_requests")
      .select("id", { count: "exact", head: true })
      .in("status", ["submitted", "in_review", "in_progress"]),
    supabase
      .from("service_requests")
      .select(REQUEST_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("reports")
      .select("id", { count: "exact", head: true })
      .eq("status", "open"),
    supabase
      .from("reports")
      .select(REPORT_SUMMARY_COLUMNS)
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(4),
  ]);

  if (totalUsersRes.error) {
    throw toFriendlyError(
      totalUsersRes.error,
      "Unable to load total user count."
    );
  }
  if (pendingDocsRes.error) {
    throw toFriendlyError(
      pendingDocsRes.error,
      "Unable to load pending documents count."
    );
  }
  if (openRequestsRes.error) {
    throw toFriendlyError(
      openRequestsRes.error,
      "Unable to load open service requests."
    );
  }
  if (recentRequestsRes.error) {
    throw toFriendlyError(
      recentRequestsRes.error,
      "Unable to load recent service requests."
    );
  }
  if (openReportsCountRes.error) {
    throw toFriendlyError(
      openReportsCountRes.error,
      "Unable to load moderation queue count."
    );
  }
  if (recentOpenReportsRes.error) {
    throw toFriendlyError(
      recentOpenReportsRes.error,
      "Unable to load open moderation reports."
    );
  }

  return {
    stats: {
      totalUsers: totalUsersRes.count ?? 0,
      documentsPendingApproval: pendingDocsRes.count ?? 0,
      openServiceRequests: openRequestsRes.count ?? 0,
      moderationQueue: openReportsCountRes.count ?? 0,
    },
    recentRequests: (recentRequestsRes.data ?? []) as ServiceRequestRecord[],
    recentOpenReports: (recentOpenReportsRes.data ??
      []) as ModerationReportRecord[],
  };
}
