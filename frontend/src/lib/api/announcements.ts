import { supabase } from "@/lib/supabase";
import {
  ANNOUNCEMENT_AUDIENCE_TYPES,
  ANNOUNCEMENT_CATEGORIES,
  ANNOUNCEMENT_LIMITS,
  type Announcement,
  type AnnouncementAudienceType,
  type AnnouncementCategory,
  type AnnouncementInput,
  type ListAnnouncementsParams,
  type ListAnnouncementsResult,
} from "@/types/announcement";
import type { UserRole } from "@/types/profile";

const ANNOUNCEMENT_COLUMNS =
  "id, title, body, category, is_pinned, is_urgent, audience_type, target_department, target_study_year, author_id, author_name, author_role, created_at, updated_at, removed_at";

interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  category: AnnouncementCategory;
  is_pinned: boolean;
  is_urgent: boolean;
  audience_type: AnnouncementAudienceType;
  target_department: string | null;
  target_study_year: number | null;
  author_id: string;
  author_name: string;
  author_role: UserRole;
  created_at: string;
  updated_at: string;
  removed_at: string | null;
}

interface NormalizedAnnouncementPayload {
  title: string;
  body: string;
  category: AnnouncementCategory;
  is_pinned: boolean;
  is_urgent: boolean;
  audience_type: AnnouncementAudienceType;
  target_department: string | null;
  target_study_year: number | null;
}

export class AnnouncementApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AnnouncementApiError";
  }
}

interface PostgrestLikeError {
  code?: string;
  message?: string;
  details?: string | null;
}

function escapeIlikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function toFriendlyError(error: unknown, fallback: string): AnnouncementApiError {
  if (error instanceof AnnouncementApiError) {
    return error;
  }

  const err = (error ?? {}) as PostgrestLikeError;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();

  if (
    code === "42501" ||
    msg.includes("row-level security") ||
    msg.includes("permission denied") ||
    msg.includes("insufficient_privilege")
  ) {
    return new AnnouncementApiError(
      "You do not have permission to perform this action."
    );
  }

  if (code === "23514") {
    return new AnnouncementApiError(
      "Please check the announcement fields and target audience."
    );
  }

  if (code === "PGRST116" || code === "22P02" || code === "23503") {
    return new AnnouncementApiError("Announcement not found.");
  }

  if (code === "23505") {
    return new AnnouncementApiError("This action has already been recorded.");
  }

  if (
    msg.includes("failed to fetch") ||
    msg.includes("network") ||
    msg.includes("fetch")
  ) {
    return new AnnouncementApiError(
      "Unable to reach the server. Please check your connection and try again."
    );
  }

  return new AnnouncementApiError(fallback);
}

export function validateAnnouncementInput(
  input: AnnouncementInput
): NormalizedAnnouncementPayload {
  const title = input.title.trim();
  if (title.length < ANNOUNCEMENT_LIMITS.titleMin) {
    throw new AnnouncementApiError(
      `Title must be at least ${ANNOUNCEMENT_LIMITS.titleMin} characters.`
    );
  }
  if (title.length > ANNOUNCEMENT_LIMITS.titleMax) {
    throw new AnnouncementApiError(
      `Title cannot exceed ${ANNOUNCEMENT_LIMITS.titleMax} characters.`
    );
  }

  const body = input.body.trim();
  if (body.length < ANNOUNCEMENT_LIMITS.bodyMin) {
    throw new AnnouncementApiError("Announcement body is required.");
  }
  if (body.length > ANNOUNCEMENT_LIMITS.bodyMax) {
    throw new AnnouncementApiError(
      `Announcement body cannot exceed ${ANNOUNCEMENT_LIMITS.bodyMax.toLocaleString()} characters.`
    );
  }

  if (!ANNOUNCEMENT_CATEGORIES.includes(input.category)) {
    throw new AnnouncementApiError("Choose a valid announcement category.");
  }

  if (!ANNOUNCEMENT_AUDIENCE_TYPES.includes(input.audience_type)) {
    throw new AnnouncementApiError("Choose a valid target audience.");
  }

  let targetDepartment: string | null = null;
  let targetStudyYear: number | null = null;

  if (input.audience_type === "department") {
    const trimmedDept = (input.target_department ?? "").trim();
    if (!trimmedDept) {
      throw new AnnouncementApiError(
        "Enter a department name for a department-targeted announcement."
      );
    }
    targetDepartment = trimmedDept;
  } else if (input.audience_type === "year") {
    const year = input.target_study_year;
    if (
      typeof year !== "number" ||
      !Number.isInteger(year) ||
      year < ANNOUNCEMENT_LIMITS.studyYearMin ||
      year > ANNOUNCEMENT_LIMITS.studyYearMax
    ) {
      throw new AnnouncementApiError(
        `Study year must be between ${ANNOUNCEMENT_LIMITS.studyYearMin} and ${ANNOUNCEMENT_LIMITS.studyYearMax}.`
      );
    }
    targetStudyYear = year;
  }

  return {
    title,
    body,
    category: input.category,
    is_pinned: Boolean(input.is_pinned),
    is_urgent: Boolean(input.is_urgent),
    audience_type: input.audience_type,
    target_department: targetDepartment,
    target_study_year: targetStudyYear,
  };
}

function attachReadStatus(
  rows: AnnouncementRow[],
  readIds: Set<string>
): Announcement[] {
  return rows.map((row) => ({
    ...row,
    is_read: readIds.has(row.id),
  }));
}

export async function listAnnouncements({
  search = "",
  category = "all",
  page = 1,
  pageSize = 10,
}: ListAnnouncementsParams = {}): Promise<ListAnnouncementsResult> {
  const safePage = Math.max(1, Math.floor(page));
  const safePageSize = Math.min(50, Math.max(1, Math.floor(pageSize)));
  const from = (safePage - 1) * safePageSize;
  const to = from + safePageSize - 1;
  const trimmedSearch = search.trim();

  let query = supabase
    .from("announcements")
    .select(ANNOUNCEMENT_COLUMNS, { count: "exact" })
    .order("is_pinned", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: true });

  if (category !== "all") {
    query = query.eq("category", category);
  }

  if (trimmedSearch) {
    query = query.ilike("title", `%${escapeIlikePattern(trimmedSearch)}%`);
  }

  const { data, count, error } = await query.range(from, to);

  if (error) {
    throw toFriendlyError(
      error,
      "Unable to load announcements. Please try again."
    );
  }

  const rows = (data ?? []) as AnnouncementRow[];
  const readIds = new Set<string>();

  if (rows.length > 0) {
    const ids = rows.map((row) => row.id);
    const { data: readsData, error: readsError } = await supabase
      .from("announcement_reads")
      .select("announcement_id")
      .in("announcement_id", ids);

    if (readsError) {
      throw toFriendlyError(
        readsError,
        "Unable to load announcement read status."
      );
    }

    for (const row of readsData ?? []) {
      readIds.add(String(row.announcement_id));
    }
  }

  const totalCount = count ?? rows.length;
  const items = attachReadStatus(rows, readIds);

  return {
    items,
    totalCount,
    hasMore: from + items.length < totalCount,
    page: safePage,
    pageSize: safePageSize,
  };
}

export async function getAnnouncement(
  id: string
): Promise<Announcement | null> {
  const trimmedId = id.trim();
  if (!trimmedId) {
    throw new AnnouncementApiError("Announcement not found.");
  }

  const { data, error } = await supabase
    .from("announcements")
    .select(ANNOUNCEMENT_COLUMNS)
    .eq("id", trimmedId)
    .maybeSingle();

  if (error) {
    throw toFriendlyError(
      error,
      "Unable to load announcement. Please try again."
    );
  }

  if (!data) {
    return null;
  }

  const { data: readData, error: readError } = await supabase
    .from("announcement_reads")
    .select("announcement_id")
    .eq("announcement_id", trimmedId)
    .maybeSingle();

  if (readError) {
    throw toFriendlyError(
      readError,
      "Unable to load announcement read status."
    );
  }

  return {
    ...(data as AnnouncementRow),
    is_read: Boolean(readData),
  };
}

export async function createAnnouncement(
  input: AnnouncementInput
): Promise<Announcement> {
  const payload = validateAnnouncementInput(input);

  const { data, error } = await supabase
    .from("announcements")
    .insert(payload)
    .select(ANNOUNCEMENT_COLUMNS)
    .single();

  if (error || !data) {
    throw toFriendlyError(
      error,
      "Unable to publish announcement. Please try again."
    );
  }

  return {
    ...(data as AnnouncementRow),
    is_read: false,
  };
}

export async function updateAnnouncement(
  id: string,
  input: AnnouncementInput
): Promise<Announcement> {
  const trimmedId = id.trim();
  if (!trimmedId) {
    throw new AnnouncementApiError("Announcement not found.");
  }

  const payload = validateAnnouncementInput(input);

  const { data, error } = await supabase
    .from("announcements")
    .update(payload)
    .eq("id", trimmedId)
    .select(ANNOUNCEMENT_COLUMNS)
    .maybeSingle();

  if (error) {
    throw toFriendlyError(
      error,
      "Unable to update announcement. Please try again."
    );
  }

  if (!data) {
    throw new AnnouncementApiError(
      "You do not have permission to edit this announcement, or it no longer exists."
    );
  }

  const { data: readData, error: readError } = await supabase
    .from("announcement_reads")
    .select("announcement_id")
    .eq("announcement_id", trimmedId)
    .maybeSingle();

  if (readError) {
    throw toFriendlyError(
      readError,
      "Announcement updated, but read status could not be loaded."
    );
  }

  return {
    ...(data as AnnouncementRow),
    is_read: Boolean(readData),
  };
}

export async function deleteAnnouncement(id: string): Promise<void> {
  const trimmedId = id.trim();
  if (!trimmedId) {
    throw new AnnouncementApiError("Announcement not found.");
  }

  const { data, error } = await supabase
    .from("announcements")
    .delete()
    .eq("id", trimmedId)
    .select("id")
    .maybeSingle();

  if (error) {
    throw toFriendlyError(
      error,
      "Unable to delete announcement. Please try again."
    );
  }

  if (!data) {
    throw new AnnouncementApiError(
      "You do not have permission to delete this announcement, or it no longer exists."
    );
  }
}

export async function markAsRead(announcementId: string): Promise<void> {
  const trimmedId = announcementId.trim();
  if (!trimmedId) {
    throw new AnnouncementApiError("Announcement not found.");
  }

  const { error } = await supabase
    .from("announcement_reads")
    .upsert(
      { announcement_id: trimmedId },
      { onConflict: "announcement_id,user_id", ignoreDuplicates: true }
    );

  if (error) {
    throw toFriendlyError(
      error,
      "Unable to mark this announcement as read."
    );
  }
}
