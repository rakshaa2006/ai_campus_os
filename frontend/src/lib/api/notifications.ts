import { supabase } from "@/lib/supabase";
import {
  NOTIFICATION_TYPES,
  type ListNotificationsParams,
  type ListNotificationsResult,
  type NotificationRecord,
  type NotificationType,
} from "@/types/notification";

const NOTIFICATION_COLUMNS =
  "id, user_id, type, title, body, link, is_read, created_at";

interface PostgrestLikeError {
  code?: string;
  message?: string;
}

const unreadChangeListeners = new Set<() => void>();

export function subscribeNotificationsChanged(listener: () => void): () => void {
  unreadChangeListeners.add(listener);
  return () => {
    unreadChangeListeners.delete(listener);
  };
}

function emitNotificationsChanged(): void {
  for (const listener of unreadChangeListeners) {
    listener();
  }
}

export class NotificationApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotificationApiError";
  }
}

function toFriendlyError(
  error: unknown,
  fallback: string
): NotificationApiError {
  if (error instanceof NotificationApiError) {
    return error;
  }

  const err = (error ?? {}) as PostgrestLikeError;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();

  if (
    code === "42501" ||
    msg.includes("row-level security") ||
    msg.includes("permission denied") ||
    msg.includes("insufficient_privilege") ||
    msg.includes("only is_read")
  ) {
    return new NotificationApiError(
      "You do not have permission to update this notification."
    );
  }

  if (code === "PGRST116" || code === "22P02" || code === "23503") {
    return new NotificationApiError("Notification not found.");
  }

  if (
    msg.includes("failed to fetch") ||
    msg.includes("network") ||
    msg.includes("fetch")
  ) {
    return new NotificationApiError(
      "Unable to reach the server. Please check your connection and try again."
    );
  }

  return new NotificationApiError(fallback);
}

export async function listNotifications({
  filter = "all",
  page = 1,
  pageSize = 20,
}: ListNotificationsParams = {}): Promise<ListNotificationsResult> {
  const safePage = Math.max(1, Math.floor(page));
  const safePageSize = Math.min(50, Math.max(1, Math.floor(pageSize)));
  const from = (safePage - 1) * safePageSize;
  const to = from + safePageSize - 1;

  let query = supabase
    .from("notifications")
    .select(NOTIFICATION_COLUMNS, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id", { ascending: true });

  if (filter === "unread") {
    query = query.eq("is_read", false);
  } else if (
    filter !== "all" &&
    NOTIFICATION_TYPES.includes(filter as NotificationType)
  ) {
    query = query.eq("type", filter);
  }

  const { data, count, error } = await query.range(from, to);

  if (error) {
    throw toFriendlyError(
      error,
      "Unable to load notifications. Please try again."
    );
  }

  const items = (data ?? []) as NotificationRecord[];
  const totalCount = count ?? items.length;

  return {
    items,
    totalCount,
    hasMore: from + items.length < totalCount,
    page: safePage,
    pageSize: safePageSize,
  };
}

export async function getUnreadNotificationCount(): Promise<number> {
  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("is_read", false);

  if (error) {
    throw toFriendlyError(error, "Unable to load unread notifications count.");
  }

  return count ?? 0;
}

export async function markNotificationRead(
  id: string,
  isRead = true
): Promise<NotificationRecord> {
  const trimmedId = id.trim();
  if (!trimmedId) {
    throw new NotificationApiError("Notification not found.");
  }

  const { data, error } = await supabase
    .from("notifications")
    .update({ is_read: isRead })
    .eq("id", trimmedId)
    .select(NOTIFICATION_COLUMNS)
    .maybeSingle();

  if (error) {
    throw toFriendlyError(
      error,
      "Unable to update notification. Please try again."
    );
  }

  if (!data) {
    throw new NotificationApiError("Notification not found.");
  }

  emitNotificationsChanged();
  return data as NotificationRecord;
}

export async function markAllNotificationsRead(): Promise<number> {
  const { data, error } = await supabase.rpc("mark_all_notifications_read");

  if (error) {
    throw toFriendlyError(
      error,
      "Unable to mark all notifications as read. Please try again."
    );
  }

  emitNotificationsChanged();
  return typeof data === "number" ? data : Number(data ?? 0);
}
