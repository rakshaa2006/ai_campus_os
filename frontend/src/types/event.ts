export const EVENT_CATEGORIES = [
  "academic",
  "seminar",
  "workshop",
  "competition",
  "project_expo",
  "campus",
] as const;

export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const EVENT_STATUSES = ["published", "cancelled"] as const;

export type EventStatus = (typeof EVENT_STATUSES)[number];

export const EVENT_TAB_FILTERS = ["all", "going", "saved"] as const;

export type EventTabFilter = (typeof EVENT_TAB_FILTERS)[number];

export const EVENT_LIMITS = {
  titleMin: 3,
  titleMax: 150,
  descriptionMax: 5000,
  venueMin: 1,
  venueMax: 150,
  capacityMin: 1,
} as const;

export interface CampusEventRecord {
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
  attendee_count: number;
  is_rsvped: boolean;
  is_saved: boolean;
}

export interface EventInput {
  title: string;
  description: string;
  category: EventCategory;
  venue: string;
  starts_at: string;
  ends_at: string;
  capacity: number | null;
}

export interface ListEventsParams {
  search?: string;
  tab?: EventTabFilter;
  category?: "all" | EventCategory;
  page?: number;
  pageSize?: number;
}

export interface ListEventsResult {
  items: CampusEventRecord[];
  totalCount: number;
  hasMore: boolean;
  page: number;
  pageSize: number;
}
