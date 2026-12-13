import { supabase } from "@/lib/supabase";
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_LIMITS,
  DOCUMENT_VERSION_STATUSES,
  type DocumentCategory,
  type DocumentChunkRecord,
  type DocumentListItem,
  type DocumentRecord,
  type DocumentVersionRecord,
  type DocumentVersionStatus,
  type ListDocumentsParams,
  type ListDocumentsResult,
  type UploadDocumentInput,
  type UploadVersionInput,
} from "@/types/document";

const DOCUMENT_COLUMNS = "id, title, category, description, created_by, created_at";
const VERSION_COLUMNS =
  "id, document_id, version_label, status, file_path, page_count, size_bytes, uploaded_by, approved_by, approved_at, error_message, created_at";
const CHUNK_COLUMNS =
  "id, version_id, chunk_index, page_number, heading, content, created_at";

export class DocumentsApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DocumentsApiError";
  }
}

interface PostgrestLikeError {
  code?: string;
  message?: string;
}

function toFriendlyError(error: unknown, fallback: string): DocumentsApiError {
  if (error instanceof DocumentsApiError) return error;

  const err = (error ?? {}) as PostgrestLikeError;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();

  if (
    code === "42501" ||
    msg.includes("row-level security") ||
    msg.includes("permission denied") ||
    msg.includes("only active administrators")
  ) {
    return new DocumentsApiError(
      "Administrator permissions are required for this document action."
    );
  }
  if (code === "23505" || msg.includes("duplicate key")) {
    return new DocumentsApiError(
      "This version label already exists for this document. Choose a new version label."
    );
  }
  if (msg.includes("indexed chunks") || msg.includes("processed pages")) {
    return new DocumentsApiError(
      "Wait until PDF processing completes cleanly before approving this version."
    );
  }
  if (code === "23514") {
    return new DocumentsApiError(
      "Check that the title, category, description, version label, and PDF size meet the limits."
    );
  }
  if (code === "PGRST116" || code === "22P02" || msg.includes("not found")) {
    return new DocumentsApiError("This document or version could not be found.");
  }
  if (msg.includes("failed to fetch") || msg.includes("network")) {
    return new DocumentsApiError(
      "Network error. Please check your connection and try again."
    );
  }

  return new DocumentsApiError(fallback);
}

function escapeIlikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function sanitizePdfFileName(name: string): string {
  const base = name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  const trimmed = base.slice(0, 100) || "document.pdf";
  return trimmed.toLowerCase().endsWith(".pdf") ? trimmed : `${trimmed}.pdf`;
}

function getEdgeEndpoint(fnName: string): { url: string; anonKey: string } {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, "");
  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  )?.trim();

  if (!base || !anonKey) {
    throw new DocumentsApiError("Supabase client configuration is missing.");
  }
  return { url: `${base}/functions/v1/${fnName}`, anonKey };
}

async function getSessionAccessToken(): Promise<string> {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session?.access_token) {
    throw new DocumentsApiError("Your session has expired. Please sign in again.");
  }
  return session.access_token;
}

function sortVersionsDesc(
  versions: DocumentVersionRecord[]
): DocumentVersionRecord[] {
  return [...versions].sort((a, b) => {
    const timeDiff =
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    return timeDiff !== 0 ? timeDiff : b.id.localeCompare(a.id);
  });
}

function toDocumentListItem(
  row: Record<string, unknown>,
  statusFilter?: DocumentVersionStatus | "all"
): DocumentListItem {
  const rawVersions = Array.isArray(row.document_versions)
    ? (row.document_versions as DocumentVersionRecord[])
    : [];
  const versions = sortVersionsDesc(rawVersions);
  const approvedVersion =
    versions.find((v) => v.status === "approved") ?? null;
  const matchingVersion =
    statusFilter && statusFilter !== "all"
      ? versions.find((v) => v.status === statusFilter) ?? null
      : null;

  return {
    id: String(row.id),
    title: String(row.title),
    category: row.category as DocumentCategory,
    description: String(row.description ?? ""),
    created_by: String(row.created_by),
    created_at: String(row.created_at),
    versions,
    latestVersion: matchingVersion ?? versions[0] ?? null,
    approvedVersion,
  };
}

export function formatDocumentDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export async function listDocuments(
  params: ListDocumentsParams = {}
): Promise<ListDocumentsResult> {
  const page = Math.max(0, params.page ?? 0);
  const pageSize = Math.min(50, Math.max(1, params.pageSize ?? 12));
  const from = page * pageSize;
  const to = from + pageSize - 1;
  const queryText = (params.query ?? "").trim();
  const hasStatusFilter =
    Boolean(params.status) &&
    params.status !== "all" &&
    DOCUMENT_VERSION_STATUSES.includes(params.status as DocumentVersionStatus);

  const selectColumns = hasStatusFilter
    ? `${DOCUMENT_COLUMNS}, document_versions!inner(${VERSION_COLUMNS})`
    : `${DOCUMENT_COLUMNS}, document_versions(${VERSION_COLUMNS})`;

  let req = supabase
    .from("documents")
    .select(selectColumns, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id", { ascending: true });

  if (queryText) {
    req = req.ilike("title", `%${escapeIlikePattern(queryText)}%`);
  }

  if (
    params.category &&
    params.category !== "all" &&
    DOCUMENT_CATEGORIES.includes(params.category)
  ) {
    req = req.eq("category", params.category);
  }

  if (hasStatusFilter && params.status && params.status !== "all") {
    req = req.eq("document_versions.status", params.status);
  }

  const { data, count, error } = await req.range(from, to);

  if (error) {
    throw toFriendlyError(error, "Unable to load campus documents.");
  }

  const rows = (data ?? []) as unknown as Array<Record<string, unknown>>;
  const items = rows.map((row) => toDocumentListItem(row, params.status));
  const totalCount = count ?? items.length;

  return {
    items,
    totalCount,
    hasMore: from + items.length < totalCount,
    page,
    pageSize,
  };
}

export async function getDocumentDetail(
  id: string,
  options: {
    isAdmin?: boolean;
    citedChunkId?: string | null;
    citedPage?: number | null;
  } = {}
): Promise<{
  document: DocumentRecord;
  versions: DocumentVersionRecord[];
  chunks: DocumentChunkRecord[];
  signedUrl: string | null;
} | null> {
  const cleanId = id.trim();
  if (!cleanId) return null;

  const { data: docRow, error: docError } = await supabase
    .from("documents")
    .select(DOCUMENT_COLUMNS)
    .eq("id", cleanId)
    .maybeSingle();

  if (docError) {
    if (docError.code === "22P02") return null;
    throw toFriendlyError(docError, "Unable to load this document.");
  }

  if (!docRow) return null;

  const { data: versionsData, error: versionsErr } = await supabase
    .from("document_versions")
    .select(VERSION_COLUMNS)
    .eq("document_id", docRow.id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  if (versionsErr) {
    throw toFriendlyError(versionsErr, "Unable to load document versions.");
  }

  const versions = sortVersionsDesc(
    (versionsData ?? []) as DocumentVersionRecord[]
  );
  const approvedVersion =
    versions.find((v) => v.status === "approved") ?? null;
  const previewVersion = approvedVersion ?? versions[0] ?? null;

  const chunkTargetVersion =
    approvedVersion ??
    (options.isAdmin
      ? versions.find((v) => v.page_count > 0) ?? null
      : null);

  const citedChunkId = options.citedChunkId?.trim() || null;
  const citedPage =
    typeof options.citedPage === "number" &&
    Number.isInteger(options.citedPage) &&
    options.citedPage > 0
      ? options.citedPage
      : null;

  let citedQuery =
    chunkTargetVersion && (citedChunkId || citedPage)
      ? supabase
          .from("document_chunks")
          .select(CHUNK_COLUMNS)
          .eq("version_id", chunkTargetVersion.id)
      : null;

  if (citedQuery && citedChunkId) {
    citedQuery = citedQuery.eq("id", citedChunkId);
  } else if (citedQuery && citedPage) {
    citedQuery = citedQuery
      .eq("page_number", citedPage)
      .order("chunk_index", { ascending: true });
  }

  const [chunksRes, citedRes, signedRes] = await Promise.all([
    chunkTargetVersion
      ? supabase
          .from("document_chunks")
          .select(CHUNK_COLUMNS)
          .eq("version_id", chunkTargetVersion.id)
          .order("chunk_index", { ascending: true })
          .range(0, 499)
      : Promise.resolve({ data: [], error: null }),
    citedQuery ?? Promise.resolve({ data: [], error: null }),
    options.isAdmin && previewVersion
      ? supabase.storage
          .from("documents")
          .createSignedUrl(previewVersion.file_path, 300)
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (chunksRes.error) {
    throw toFriendlyError(chunksRes.error, "Unable to load document excerpts.");
  }

  const baseChunks = (chunksRes.data ?? []) as DocumentChunkRecord[];
  const extraChunks = citedRes.error
    ? []
    : ((citedRes.data ?? []) as DocumentChunkRecord[]);
  const mergedChunks =
    extraChunks.length === 0
      ? baseChunks
      : (() => {
          const seen = new Set(baseChunks.map((c) => c.id));
          const combined = [...baseChunks];
          for (const extra of extraChunks) {
            if (!seen.has(extra.id)) {
              seen.add(extra.id);
              combined.push(extra);
            }
          }
          return combined.sort((a, b) => a.chunk_index - b.chunk_index);
        })();

  return {
    document: docRow as DocumentRecord,
    versions,
    chunks: mergedChunks,
    signedUrl: signedRes.error ? null : signedRes.data?.signedUrl ?? null,
  };
}

export async function processDocumentVersion(
  versionId: string
): Promise<{ version: DocumentVersionRecord; pageCount: number; chunkCount: number }> {
  const token = await getSessionAccessToken();
  const { url, anonKey } = getEdgeEndpoint("process-document");

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      apikey: anonKey,
    },
    body: JSON.stringify({ version_id: versionId }),
  });

  const body = (await res.json().catch(() => null)) as {
    version?: DocumentVersionRecord;
    pageCount?: number;
    chunkCount?: number;
    error?: string;
  } | null;

  if (!res.ok || !body?.version) {
    throw new DocumentsApiError(
      body?.error || "Unable to process this PDF right now."
    );
  }

  return {
    version: body.version,
    pageCount: Number(body.pageCount ?? body.version.page_count ?? 0),
    chunkCount: Number(body.chunkCount ?? 0),
  };
}

function validatePdfFile(file: File): void {
  const lowerName = file.name.toLowerCase();
  const isPdfType =
    !file.type || file.type === "application/pdf";
  if (!file || !lowerName.endsWith(".pdf") || !isPdfType) {
    throw new DocumentsApiError("Choose a valid PDF file.");
  }
  if (file.size <= 0 || file.size > DOCUMENT_LIMITS.maxFileSizeBytes) {
    throw new DocumentsApiError("PDF size must be 10 MB or smaller.");
  }
}

export async function uploadDocumentAndProcess(
  input: UploadDocumentInput
): Promise<{
  document: DocumentRecord;
  version: DocumentVersionRecord;
  chunkCount: number;
  processWarning?: string;
}> {
  const title = input.title.trim();
  const description = input.description.trim();
  const versionLabel = input.versionLabel.trim();

  if (
    title.length < DOCUMENT_LIMITS.titleMin ||
    title.length > DOCUMENT_LIMITS.titleMax
  ) {
    throw new DocumentsApiError(
      `Title must be between ${DOCUMENT_LIMITS.titleMin} and ${DOCUMENT_LIMITS.titleMax} characters.`
    );
  }
  if (!DOCUMENT_CATEGORIES.includes(input.category)) {
    throw new DocumentsApiError("Choose a valid document category.");
  }
  if (description.length > DOCUMENT_LIMITS.descriptionMax) {
    throw new DocumentsApiError(
      `Description must be ${DOCUMENT_LIMITS.descriptionMax} characters or fewer.`
    );
  }
  if (
    versionLabel.length < DOCUMENT_LIMITS.versionLabelMin ||
    versionLabel.length > DOCUMENT_LIMITS.versionLabelMax
  ) {
    throw new DocumentsApiError(
      `Version label must be between ${DOCUMENT_LIMITS.versionLabelMin} and ${DOCUMENT_LIMITS.versionLabelMax} characters.`
    );
  }
  validatePdfFile(input.file);

  const docId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  const safeName = sanitizePdfFileName(input.file.name);
  const filePath = `${docId}/${versionId}-${safeName}`;

  const { error: uploadErr } = await supabase.storage
    .from("documents")
    .upload(filePath, input.file, {
      contentType: "application/pdf",
      upsert: false,
    });

  if (uploadErr) {
    throw toFriendlyError(uploadErr, "Unable to upload PDF to private storage.");
  }

  const { data: docRow, error: docInsertErr } = await supabase
    .from("documents")
    .insert({
      id: docId,
      title,
      category: input.category,
      description,
    })
    .select(DOCUMENT_COLUMNS)
    .single();

  if (docInsertErr || !docRow) {
    await supabase.storage.from("documents").remove([filePath]);
    throw toFriendlyError(docInsertErr, "Unable to create document metadata.");
  }

  const { data: versionRow, error: versionInsertErr } = await supabase
    .from("document_versions")
    .insert({
      id: versionId,
      document_id: docId,
      version_label: versionLabel,
      file_path: filePath,
      size_bytes: input.file.size,
    })
    .select(VERSION_COLUMNS)
    .single();

  if (versionInsertErr || !versionRow) {
    await supabase.from("documents").delete().eq("id", docId);
    await supabase.storage.from("documents").remove([filePath]);
    throw toFriendlyError(
      versionInsertErr,
      "Unable to save document version record."
    );
  }

  try {
    const processed = await processDocumentVersion(versionRow.id);
    return {
      document: docRow as DocumentRecord,
      version: processed.version,
      chunkCount: processed.chunkCount,
    };
  } catch (err) {
    const msg =
      err instanceof DocumentsApiError
        ? err.message
        : "PDF uploaded, but automatic processing failed.";
    return {
      document: docRow as DocumentRecord,
      version: {
        ...(versionRow as DocumentVersionRecord),
        status: "draft",
        error_message: msg,
      },
      chunkCount: 0,
      processWarning: msg,
    };
  }
}

export async function uploadVersionAndProcess(
  input: UploadVersionInput
): Promise<{
  version: DocumentVersionRecord;
  chunkCount: number;
  processWarning?: string;
}> {
  const versionLabel = input.versionLabel.trim();
  if (
    versionLabel.length < DOCUMENT_LIMITS.versionLabelMin ||
    versionLabel.length > DOCUMENT_LIMITS.versionLabelMax
  ) {
    throw new DocumentsApiError(
      `Version label must be between ${DOCUMENT_LIMITS.versionLabelMin} and ${DOCUMENT_LIMITS.versionLabelMax} characters.`
    );
  }
  validatePdfFile(input.file);

  const versionId = crypto.randomUUID();
  const safeName = sanitizePdfFileName(input.file.name);
  const filePath = `${input.documentId}/${versionId}-${safeName}`;

  const { error: uploadErr } = await supabase.storage
    .from("documents")
    .upload(filePath, input.file, {
      contentType: "application/pdf",
      upsert: false,
    });

  if (uploadErr) {
    throw toFriendlyError(uploadErr, "Unable to upload PDF to private storage.");
  }

  const { data: versionRow, error: versionInsertErr } = await supabase
    .from("document_versions")
    .insert({
      id: versionId,
      document_id: input.documentId,
      version_label: versionLabel,
      file_path: filePath,
      size_bytes: input.file.size,
    })
    .select(VERSION_COLUMNS)
    .single();

  if (versionInsertErr || !versionRow) {
    await supabase.storage.from("documents").remove([filePath]);
    throw toFriendlyError(
      versionInsertErr,
      "Unable to save the new document version."
    );
  }

  try {
    const processed = await processDocumentVersion(versionRow.id);
    return {
      version: processed.version,
      chunkCount: processed.chunkCount,
    };
  } catch (err) {
    const msg =
      err instanceof DocumentsApiError
        ? err.message
        : "Version uploaded, but processing failed.";
    return {
      version: {
        ...(versionRow as DocumentVersionRecord),
        status: "draft",
        error_message: msg,
      },
      chunkCount: 0,
      processWarning: msg,
    };
  }
}

export async function approveDocumentVersion(
  versionId: string
): Promise<DocumentVersionRecord> {
  const { data, error } = await supabase.rpc("approve_document_version", {
    p_version_id: versionId,
  });

  if (error || !data) {
    throw toFriendlyError(error, "Unable to approve this document version.");
  }
  return data as DocumentVersionRecord;
}

export async function rejectDocumentVersion(
  versionId: string,
  reason = ""
): Promise<DocumentVersionRecord> {
  const cleanReason = reason.trim().slice(0, DOCUMENT_LIMITS.rejectReasonMax);
  const { data, error } = await supabase.rpc("reject_document_version", {
    p_version_id: versionId,
    p_reason: cleanReason || null,
  });

  if (error || !data) {
    throw toFriendlyError(error, "Unable to reject this document version.");
  }
  return data as DocumentVersionRecord;
}

export async function archiveDocumentVersion(
  versionId: string
): Promise<DocumentVersionRecord> {
  const { data, error } = await supabase.rpc("archive_document_version", {
    p_version_id: versionId,
  });

  if (error || !data) {
    throw toFriendlyError(error, "Unable to archive this document version.");
  }
  return data as DocumentVersionRecord;
}

export async function deleteDocumentVersion(
  versionId: string,
  filePath: string
): Promise<void> {
  const { error } = await supabase
    .from("document_versions")
    .delete()
    .eq("id", versionId);

  if (error) {
    throw toFriendlyError(error, "Unable to delete this document version.");
  }

  if (filePath) {
    await supabase.storage.from("documents").remove([filePath]);
  }
}

export async function deleteDocument(
  documentId: string,
  filePaths: string[]
): Promise<void> {
  const { data: verPaths } = await supabase
    .from("document_versions")
    .select("file_path")
    .eq("document_id", documentId);

  const { error } = await supabase
    .from("documents")
    .delete()
    .eq("id", documentId);

  if (error) {
    throw toFriendlyError(error, "Unable to delete this document.");
  }

  const allPaths = Array.from(
    new Set([
      ...filePaths.filter(Boolean),
      ...((verPaths ?? []) as Array<{ file_path?: string }>)
        .map((row) => row.file_path ?? "")
        .filter(Boolean),
    ])
  );
  if (allPaths.length > 0) {
    await supabase.storage.from("documents").remove(allPaths);
  }
}
