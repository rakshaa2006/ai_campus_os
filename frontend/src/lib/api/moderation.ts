import { supabase } from "@/lib/supabase";
import {
  REPORT_DECISIONS,
  REPORT_LIMITS,
  REPORT_STATUSES,
  REPORT_TARGET_TYPES,
  type AuditLogRecord,
  type ListAuditLogParams,
  type ListAuditLogResult,
  type ListReportsParams,
  type ListReportsResult,
  type ModerationReportRecord,
  type ReportDecision,
  type ReportTargetType,
  type SubmitReportInput,
} from "@/types/moderation";

const REPORT_COLUMNS =
  "id, target_type, target_id, reason, target_preview, reporter_id, reporter_name, status, handled_by, handled_by_name, handled_at, created_at";

const AUDIT_COLUMNS =
  "id, actor_id, actor_name, action, target_type, target_id, details, created_at";

export class ModerationApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModerationApiError";
  }
}

interface PostgrestLikeError {
  code?: string;
  message?: string;
  details?: string | null;
}

function toFriendlyError(error: unknown, fallback: string): ModerationApiError {
  if (error instanceof ModerationApiError) {
    return error;
  }

  const err = (error ?? {}) as PostgrestLikeError;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();

  if (code === "23505") {
    return new ModerationApiError("You have already reported this item.");
  }

  if (
    code === "42501" ||
    msg.includes("row-level security") ||
    msg.includes("permission denied") ||
    msg.includes("insufficient_privilege")
  ) {
    if (msg.includes("suspended")) {
      return new ModerationApiError(
        "Your account cannot submit reports while suspended."
      );
    }
    if (msg.includes("not targeted")) {
      return new ModerationApiError("This content is not available to report.");
    }
    return new ModerationApiError(
      "You do not have permission to perform this action."
    );
  }

  if (code === "23514") {
    return new ModerationApiError(
      `Please enter a reason between ${REPORT_LIMITS.reasonMin} and ${REPORT_LIMITS.reasonMax} characters.`
    );
  }

  if (code === "22023" || msg.includes("already been handled")) {
    return new ModerationApiError("This report has already been handled.");
  }

  if (
    code === "P0002" ||
    code === "PGRST116" ||
    code === "22P02" ||
    code === "23503" ||
    msg.includes("not found") ||
    msg.includes("unavailable")
  ) {
    return new ModerationApiError("The reported item could not be found.");
  }

  if (
    msg.includes("failed to fetch") ||
    msg.includes("network") ||
    msg.includes("fetch")
  ) {
    return new ModerationApiError(
      "Network error. Please check your connection and try again."
    );
  }

  return new ModerationApiError(fallback);
}

export function validateReportReason(rawReason: string): {
  valid: boolean;
  reason: string;
  error?: string;
} {
  const reason = rawReason.trim();
  if (reason.length < REPORT_LIMITS.reasonMin) {
    return {
      valid: false,
      reason,
      error: "Please explain why you are reporting this item.",
    };
  }
  if (reason.length > REPORT_LIMITS.reasonMax) {
    return {
      valid: false,
      reason,
      error: `Reason must be ${REPORT_LIMITS.reasonMax} characters or fewer.`,
    };
  }
  return { valid: true, reason };
}

function assertTargetType(value: string): asserts value is ReportTargetType {
  if (!REPORT_TARGET_TYPES.includes(value as ReportTargetType)) {
    throw new ModerationApiError("Invalid report target type.");
  }
}

function assertDecision(value: string): asserts value is ReportDecision {
  if (!REPORT_DECISIONS.includes(value as ReportDecision)) {
    throw new ModerationApiError("Invalid moderation decision.");
  }
}

export async function reportTarget(
  input: SubmitReportInput
): Promise<ModerationReportRecord> {
  assertTargetType(input.target_type);
  if (!input.target_id.trim()) {
    throw new ModerationApiError("Target item identifier is missing.");
  }

  const check = validateReportReason(input.reason);
  if (!check.valid) {
    throw new ModerationApiError(check.error ?? "Please enter a valid reason.");
  }

  const { data, error } = await supabase
    .from("reports")
    .insert({
      target_type: input.target_type,
      target_id: input.target_id,
      reason: check.reason,
    })
    .select(REPORT_COLUMNS)
    .single();

  if (error || !data) {
    throw toFriendlyError(error, "Unable to submit report right now.");
  }

  return data as ModerationReportRecord;
}

export async function listReports(
  params: ListReportsParams = {}
): Promise<ListReportsResult> {
  const status = params.status ?? "all";
  const page = Math.max(0, params.page ?? 0);
  const pageSize = Math.min(50, Math.max(1, params.pageSize ?? 12));
  const from = page * pageSize;
  const to = from + pageSize; // fetch +1 to detect hasMore cleanly

  let query = supabase
    .from("reports")
    .select(REPORT_COLUMNS)
    .order("created_at", { ascending: false })
    .range(from, to);

  if (
    status !== "all" &&
    REPORT_STATUSES.includes(status as (typeof REPORT_STATUSES)[number])
  ) {
    query = query.eq("status", status);
  }

  const { data, error } = await query;

  if (error) {
    throw toFriendlyError(error, "Unable to load moderation reports right now.");
  }

  const rows = (data ?? []) as ModerationReportRecord[];
  const hasMore = rows.length > pageSize;

  return {
    items: hasMore ? rows.slice(0, pageSize) : rows,
    hasMore,
    page,
    pageSize,
  };
}

export async function getOpenReportCount(): Promise<number> {
  const { count, error } = await supabase
    .from("reports")
    .select("id", { count: "exact", head: true })
    .eq("status", "open");

  if (error) {
    throw toFriendlyError(error, "Unable to count open moderation reports.");
  }

  return count ?? 0;
}

export async function moderateReport(
  reportId: string,
  decision: ReportDecision
): Promise<ModerationReportRecord> {
  if (!reportId.trim()) {
    throw new ModerationApiError("Report identifier is missing.");
  }
  assertDecision(decision);

  const { data, error } = await supabase.rpc("moderate_report", {
    p_report_id: reportId,
    p_decision: decision,
  });

  if (error || !data) {
    throw toFriendlyError(error, "Unable to process moderation decision.");
  }

  const record = Array.isArray(data) ? data[0] : data;
  if (!record) {
    throw new ModerationApiError("The report could not be found.");
  }

  return record as ModerationReportRecord;
}

export async function listAudit(
  params: ListAuditLogParams = {}
): Promise<ListAuditLogResult> {
  const page = Math.max(0, params.page ?? 0);
  const pageSize = Math.min(50, Math.max(1, params.pageSize ?? 20));
  const from = page * pageSize;
  const to = from + pageSize;

  const { data, error } = await supabase
    .from("audit_log")
    .select(AUDIT_COLUMNS)
    .order("created_at", { ascending: false })
    .range(from, to);

  if (error) {
    throw toFriendlyError(error, "Unable to load moderation audit log right now.");
  }

  const rows = (data ?? []) as AuditLogRecord[];
  const hasMore = rows.length > pageSize;

  return {
    items: hasMore ? rows.slice(0, pageSize) : rows,
    hasMore,
    page,
    pageSize,
  };
}
