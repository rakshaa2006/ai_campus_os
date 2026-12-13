export const DOCUMENT_CATEGORIES = [
  "regulations",
  "circulars",
  "syllabus",
  "policies",
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  regulations: "Regulations",
  circulars: "Circulars",
  syllabus: "Syllabus",
  policies: "Policies",
};

export const DOCUMENT_VERSION_STATUSES = [
  "draft",
  "processing",
  "pending_approval",
  "approved",
  "rejected",
  "archived",
] as const;
export type DocumentVersionStatus =
  (typeof DOCUMENT_VERSION_STATUSES)[number];

export const DOCUMENT_STATUS_LABELS: Record<DocumentVersionStatus, string> = {
  draft: "Draft",
  processing: "Processing",
  pending_approval: "Pending Approval",
  approved: "Approved",
  rejected: "Rejected",
  archived: "Archived",
};

export const DOCUMENT_LIMITS = {
  titleMin: 3,
  titleMax: 150,
  descriptionMax: 500,
  versionLabelMin: 1,
  versionLabelMax: 40,
  rejectReasonMax: 500,
  maxFileSizeBytes: 10 * 1024 * 1024,
  maxPageCount: 150,
} as const;

export interface DocumentRecord {
  id: string;
  title: string;
  category: DocumentCategory;
  description: string;
  created_by: string;
  created_at: string;
}

export interface DocumentVersionRecord {
  id: string;
  document_id: string;
  version_label: string;
  status: DocumentVersionStatus;
  file_path: string;
  page_count: number;
  size_bytes: number;
  uploaded_by: string;
  approved_by: string | null;
  approved_at: string | null;
  error_message: string | null;
  created_at: string;
}

export interface DocumentChunkRecord {
  id: string;
  version_id: string;
  chunk_index: number;
  page_number: number;
  heading: string;
  content: string;
  created_at: string;
}

export interface DocumentListItem extends DocumentRecord {
  versions: DocumentVersionRecord[];
  latestVersion: DocumentVersionRecord | null;
  approvedVersion: DocumentVersionRecord | null;
}

export interface ListDocumentsParams {
  query?: string;
  category?: DocumentCategory | "all";
  status?: DocumentVersionStatus | "all";
  page?: number;
  pageSize?: number;
}

export interface ListDocumentsResult {
  items: DocumentListItem[];
  totalCount: number;
  hasMore: boolean;
  page: number;
  pageSize: number;
}

export interface UploadDocumentInput {
  title: string;
  description: string;
  category: DocumentCategory;
  versionLabel: string;
  file: File;
}

export interface UploadVersionInput {
  documentId: string;
  versionLabel: string;
  file: File;
}
