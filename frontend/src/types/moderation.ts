export const REPORT_TARGET_TYPES = ["announcement", "campusfind"] as const;
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

export const REPORT_STATUSES = ["open", "dismissed", "removed"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_DECISIONS = ["dismissed", "removed"] as const;
export type ReportDecision = (typeof REPORT_DECISIONS)[number];

export const AUDIT_TARGET_TYPES = [
  "announcement",
  "campusfind",
  "report",
  "document",
] as const;
export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

export const REPORT_LIMITS = {
  reasonMin: 1,
  reasonMax: 500,
} as const;

export interface ModerationReportRecord {
  id: string;
  target_type: ReportTargetType;
  target_id: string;
  reason: string;
  target_preview: string;
  reporter_id: string;
  reporter_name: string;
  status: ReportStatus;
  handled_by: string | null;
  handled_by_name: string | null;
  handled_at: string | null;
  created_at: string;
}

export interface AuditLogRecord {
  id: string;
  actor_id: string;
  actor_name: string;
  action: string;
  target_type: AuditTargetType;
  target_id: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface SubmitReportInput {
  target_type: ReportTargetType;
  target_id: string;
  reason: string;
}

export interface ListReportsParams {
  status?: ReportStatus | "all";
  page?: number;
  pageSize?: number;
}

export interface ListReportsResult {
  items: ModerationReportRecord[];
  hasMore: boolean;
  page: number;
  pageSize: number;
}

export interface ListAuditLogParams {
  page?: number;
  pageSize?: number;
}

export interface ListAuditLogResult {
  items: AuditLogRecord[];
  hasMore: boolean;
  page: number;
  pageSize: number;
}
