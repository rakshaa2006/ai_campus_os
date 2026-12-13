export const NOTIFICATION_TYPES = [
  "announcement",
  "event",
  "request",
  "campusfind",
  "system",
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export type NotificationFilter = "all" | "unread" | NotificationType;

export interface NotificationRecord {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string;
  is_read: boolean;
  created_at: string;
}

export interface ListNotificationsParams {
  filter?: NotificationFilter;
  page?: number;
  pageSize?: number;
}

export interface ListNotificationsResult {
  items: NotificationRecord[];
  totalCount: number;
  hasMore: boolean;
  page: number;
  pageSize: number;
}
