import type { UserRole } from "@/types/profile";

export const REQUEST_CATEGORIES = [
  "it",
  "facilities",
  "academic",
  "hostel",
  "other",
] as const;

export type RequestCategory = (typeof REQUEST_CATEGORIES)[number];

export const REQUEST_PRIORITIES = ["low", "normal", "high"] as const;

export type RequestPriority = (typeof REQUEST_PRIORITIES)[number];

export const REQUEST_STATUSES = [
  "submitted",
  "in_review",
  "in_progress",
  "resolved",
] as const;

export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const REQUEST_LIMITS = {
  titleMin: 3,
  titleMax: 150,
  descriptionMin: 1,
  descriptionMax: 5000,
  commentMin: 1,
  commentMax: 2000,
} as const;

export interface ServiceRequestRecord {
  id: string;
  reference_number: string;
  title: string;
  description: string;
  category: RequestCategory;
  priority: RequestPriority;
  status: RequestStatus;
  requester_id: string;
  requester_name: string;
  assignee_id: string | null;
  assignee_name: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RequestCommentRecord {
  id: string;
  request_id: string;
  author_id: string;
  author_name: string;
  author_role: UserRole;
  body: string;
  created_at: string;
}

export interface RequestStatusHistoryRecord {
  id: string;
  request_id: string;
  from_status: RequestStatus | null;
  to_status: RequestStatus;
  actor_id: string | null;
  actor_name: string;
  created_at: string;
}

export interface ServiceRequestDetail {
  request: ServiceRequestRecord;
  history: RequestStatusHistoryRecord[];
  comments: RequestCommentRecord[];
}

export interface AssignableStaffMember {
  id: string;
  full_name: string;
  email: string;
  role: Extract<UserRole, "faculty" | "admin">;
  department: string | null;
}

export interface CreateRequestInput {
  title: string;
  description: string;
  category: RequestCategory;
  priority: RequestPriority;
}

export interface ListRequestsParams {
  search?: string;
  status?: "all" | RequestStatus;
  page?: number;
  pageSize?: number;
}

export interface ListRequestsResult {
  items: ServiceRequestRecord[];
  totalCount: number;
  hasMore: boolean;
  page: number;
  pageSize: number;
}
