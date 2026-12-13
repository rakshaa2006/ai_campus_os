import { supabase } from "@/lib/supabase";
import {
  REQUEST_CATEGORIES,
  REQUEST_LIMITS,
  REQUEST_PRIORITIES,
  REQUEST_STATUSES,
  type AssignableStaffMember,
  type CreateRequestInput,
  type ListRequestsParams,
  type ListRequestsResult,
  type RequestCategory,
  type RequestCommentRecord,
  type RequestPriority,
  type RequestStatus,
  type RequestStatusHistoryRecord,
  type ServiceRequestDetail,
  type ServiceRequestRecord,
} from "@/types/request";

const REQUEST_COLUMNS =
  "id, reference_number, title, description, category, priority, status, requester_id, requester_name, assignee_id, assignee_name, resolved_at, created_at, updated_at";

const COMMENT_COLUMNS =
  "id, request_id, author_id, author_name, author_role, body, created_at";

const HISTORY_COLUMNS =
  "id, request_id, from_status, to_status, actor_id, actor_name, created_at";

interface PostgrestLikeError {
  code?: string;
  message?: string;
  details?: string | null;
}

interface NormalizedCreateRequestPayload {
  title: string;
  description: string;
  category: RequestCategory;
  priority: RequestPriority;
}

export class RequestApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RequestApiError";
  }
}

function escapeIlikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function toFriendlyError(error: unknown, fallback: string): RequestApiError {
  if (error instanceof RequestApiError) {
    return error;
  }

  const err = (error ?? {}) as PostgrestLikeError;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();

  if (msg.includes("active faculty or admin")) {
    return new RequestApiError(
      "Assignee must be an active faculty member or administrator."
    );
  }

  if (msg.includes("cannot move back to submitted")) {
    return new RequestApiError(
      "Triaged requests cannot be moved back to Submitted."
    );
  }

  if (
    code === "42501" ||
    msg.includes("row-level security") ||
    msg.includes("permission denied") ||
    msg.includes("insufficient_privilege") ||
    msg.includes("only active administrators")
  ) {
    return new RequestApiError(
      "You do not have permission to perform this action."
    );
  }

  if (code === "23514") {
    return new RequestApiError(
      "Please check the request fields and length limits."
    );
  }

  if (code === "PGRST116" || code === "22P02" || code === "23503") {
    return new RequestApiError("Service request not found.");
  }

  if (
    msg.includes("failed to fetch") ||
    msg.includes("network") ||
    msg.includes("fetch")
  ) {
    return new RequestApiError(
      "Unable to reach the server. Please check your connection and try again."
    );
  }

  return new RequestApiError(fallback);
}

export function validateCreateRequestInput(
  input: CreateRequestInput
): NormalizedCreateRequestPayload {
  const title = input.title.trim();
  if (title.length < REQUEST_LIMITS.titleMin) {
    throw new RequestApiError(
      `Title must be at least ${REQUEST_LIMITS.titleMin} characters.`
    );
  }
  if (title.length > REQUEST_LIMITS.titleMax) {
    throw new RequestApiError(
      `Title cannot exceed ${REQUEST_LIMITS.titleMax} characters.`
    );
  }

  const description = input.description.trim();
  if (description.length < REQUEST_LIMITS.descriptionMin) {
    throw new RequestApiError("Describe the issue before submitting.");
  }
  if (description.length > REQUEST_LIMITS.descriptionMax) {
    throw new RequestApiError(
      `Description cannot exceed ${REQUEST_LIMITS.descriptionMax.toLocaleString()} characters.`
    );
  }

  if (!REQUEST_CATEGORIES.includes(input.category)) {
    throw new RequestApiError("Choose a valid request category.");
  }

  if (!REQUEST_PRIORITIES.includes(input.priority)) {
    throw new RequestApiError("Choose a valid request priority.");
  }

  return {
    title,
    description,
    category: input.category,
    priority: input.priority,
  };
}

export function validateCommentBody(body: string): string {
  const trimmed = body.trim();
  if (trimmed.length < REQUEST_LIMITS.commentMin) {
    throw new RequestApiError("Enter a comment before posting.");
  }
  if (trimmed.length > REQUEST_LIMITS.commentMax) {
    throw new RequestApiError(
      `Comments cannot exceed ${REQUEST_LIMITS.commentMax.toLocaleString()} characters.`
    );
  }
  return trimmed;
}

export async function listRequests({
  search = "",
  status = "all",
  page = 1,
  pageSize = 10,
}: ListRequestsParams = {}): Promise<ListRequestsResult> {
  const safePage = Math.max(1, Math.floor(page));
  const safePageSize = Math.min(50, Math.max(1, Math.floor(pageSize)));
  const from = (safePage - 1) * safePageSize;
  const to = from + safePageSize - 1;
  const trimmedSearch = search.trim();

  let searchMatchedIds: string[] | null = null;
  if (trimmedSearch) {
    const pattern = `%${escapeIlikePattern(trimmedSearch)}%`;
    const [titleMatches, refMatches] = await Promise.all([
      supabase.from("service_requests").select("id").ilike("title", pattern),
      supabase
        .from("service_requests")
        .select("id")
        .ilike("reference_number", pattern),
    ]);

    if (titleMatches.error) {
      throw toFriendlyError(
        titleMatches.error,
        "Unable to search service requests."
      );
    }
    if (refMatches.error) {
      throw toFriendlyError(
        refMatches.error,
        "Unable to search service requests."
      );
    }

    const idSet = new Set<string>();
    for (const row of titleMatches.data ?? []) {
      idSet.add(String(row.id));
    }
    for (const row of refMatches.data ?? []) {
      idSet.add(String(row.id));
    }

    searchMatchedIds = [...idSet];
    if (searchMatchedIds.length === 0) {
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
    .from("service_requests")
    .select(REQUEST_COLUMNS, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id", { ascending: true });

  if (status !== "all") {
    query = query.eq("status", status);
  }

  if (searchMatchedIds !== null) {
    query = query.in("id", searchMatchedIds);
  }

  const { data, count, error } = await query.range(from, to);

  if (error) {
    throw toFriendlyError(
      error,
      "Unable to load service requests. Please try again."
    );
  }

  const items = (data ?? []) as ServiceRequestRecord[];
  const totalCount = count ?? items.length;

  return {
    items,
    totalCount,
    hasMore: from + items.length < totalCount,
    page: safePage,
    pageSize: safePageSize,
  };
}

export async function getRequest(
  id: string
): Promise<ServiceRequestDetail | null> {
  const trimmedId = id.trim();
  if (!trimmedId) {
    throw new RequestApiError("Service request not found.");
  }

  const { data: requestData, error: requestError } = await supabase
    .from("service_requests")
    .select(REQUEST_COLUMNS)
    .eq("id", trimmedId)
    .maybeSingle();

  if (requestError) {
    throw toFriendlyError(
      requestError,
      "Unable to load service request. Please try again."
    );
  }

  if (!requestData) {
    return null;
  }

  const [historyRes, commentsRes] = await Promise.all([
    supabase
      .from("request_status_history")
      .select(HISTORY_COLUMNS)
      .eq("request_id", trimmedId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
    supabase
      .from("request_comments")
      .select(COMMENT_COLUMNS)
      .eq("request_id", trimmedId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
  ]);

  if (historyRes.error) {
    throw toFriendlyError(
      historyRes.error,
      "Unable to load request status history."
    );
  }

  if (commentsRes.error) {
    throw toFriendlyError(
      commentsRes.error,
      "Unable to load request comments."
    );
  }

  return {
    request: requestData as ServiceRequestRecord,
    history: (historyRes.data ?? []) as RequestStatusHistoryRecord[],
    comments: (commentsRes.data ?? []) as RequestCommentRecord[],
  };
}

export async function createRequest(
  input: CreateRequestInput
): Promise<ServiceRequestRecord> {
  const payload = validateCreateRequestInput(input);

  const { data, error } = await supabase
    .from("service_requests")
    .insert(payload)
    .select(REQUEST_COLUMNS)
    .single();

  if (error || !data) {
    throw toFriendlyError(
      error,
      "Unable to submit service request. Please try again."
    );
  }

  return data as ServiceRequestRecord;
}

export async function addComment(
  requestId: string,
  body: string
): Promise<RequestCommentRecord> {
  const trimmedRequestId = requestId.trim();
  if (!trimmedRequestId) {
    throw new RequestApiError("Service request not found.");
  }

  const trimmedBody = validateCommentBody(body);

  const { data, error } = await supabase
    .from("request_comments")
    .insert({
      request_id: trimmedRequestId,
      body: trimmedBody,
    })
    .select(COMMENT_COLUMNS)
    .single();

  if (error || !data) {
    throw toFriendlyError(
      error,
      "Unable to post your comment. Please try again."
    );
  }

  return data as RequestCommentRecord;
}

export async function updateRequestStatus(
  id: string,
  status: RequestStatus,
  priority?: RequestPriority
): Promise<ServiceRequestRecord> {
  const trimmedId = id.trim();
  if (!trimmedId) {
    throw new RequestApiError("Service request not found.");
  }

  if (!REQUEST_STATUSES.includes(status)) {
    throw new RequestApiError("Choose a valid request status.");
  }

  const updates: { status: RequestStatus; priority?: RequestPriority } = {
    status,
  };

  if (priority !== undefined) {
    if (!REQUEST_PRIORITIES.includes(priority)) {
      throw new RequestApiError("Choose a valid priority.");
    }
    updates.priority = priority;
  }

  const { data, error } = await supabase
    .from("service_requests")
    .update(updates)
    .eq("id", trimmedId)
    .select(REQUEST_COLUMNS)
    .maybeSingle();

  if (error) {
    throw toFriendlyError(
      error,
      "Unable to update request status. Please try again."
    );
  }

  if (!data) {
    throw new RequestApiError(
      "You do not have permission to update this request, or it no longer exists."
    );
  }

  return data as ServiceRequestRecord;
}

export async function assignRequest(
  id: string,
  assigneeId: string | null
): Promise<ServiceRequestRecord> {
  const trimmedId = id.trim();
  if (!trimmedId) {
    throw new RequestApiError("Service request not found.");
  }

  const normalizedAssignee = assigneeId ? assigneeId.trim() : null;

  const { data, error } = await supabase
    .from("service_requests")
    .update({ assignee_id: normalizedAssignee })
    .eq("id", trimmedId)
    .select(REQUEST_COLUMNS)
    .maybeSingle();

  if (error) {
    throw toFriendlyError(
      error,
      "Unable to assign this request. Please try again."
    );
  }

  if (!data) {
    throw new RequestApiError(
      "You do not have permission to assign this request, or it no longer exists."
    );
  }

  return data as ServiceRequestRecord;
}

export async function listAssignableStaff(): Promise<AssignableStaffMember[]> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, department")
    .in("role", ["faculty", "admin"])
    .eq("status", "active")
    .order("full_name", { ascending: true });

  if (error) {
    throw toFriendlyError(error, "Unable to load assignable staff members.");
  }

  return (data ?? []) as AssignableStaffMember[];
}
