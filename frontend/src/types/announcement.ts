import type { UserRole } from "@/types/profile";

export const ANNOUNCEMENT_CATEGORIES = [
  "academic",
  "campus",
  "administrative",
  "safety",
] as const;

export type AnnouncementCategory = (typeof ANNOUNCEMENT_CATEGORIES)[number];

export const ANNOUNCEMENT_AUDIENCE_TYPES = [
  "all",
  "department",
  "year",
] as const;

export type AnnouncementAudienceType =
  (typeof ANNOUNCEMENT_AUDIENCE_TYPES)[number];

export const ANNOUNCEMENT_LIMITS = {
  titleMin: 3,
  titleMax: 150,
  bodyMin: 1,
  bodyMax: 10000,
  studyYearMin: 1,
  studyYearMax: 6,
} as const;

export interface Announcement {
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
  removed_at?: string | null;
  is_read: boolean;
}

export interface AnnouncementInput {
  title: string;
  body: string;
  category: AnnouncementCategory;
  is_pinned?: boolean;
  is_urgent?: boolean;
  audience_type: AnnouncementAudienceType;
  target_department?: string | null;
  target_study_year?: number | null;
}

export interface ListAnnouncementsParams {
  search?: string;
  category?: "all" | AnnouncementCategory;
  page?: number;
  pageSize?: number;
}

export interface ListAnnouncementsResult {
  items: Announcement[];
  totalCount: number;
  hasMore: boolean;
  page: number;
  pageSize: number;
}
