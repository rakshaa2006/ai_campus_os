"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  CircleAlert,
  ExternalLink,
  FileText,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { VersionStatusBadge } from "@/components/documents-library";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  approveDocumentVersion,
  archiveDocumentVersion,
  deleteDocument,
  deleteDocumentVersion,
  DocumentsApiError,
  formatDocumentDate,
  getDocumentDetail,
  processDocumentVersion,
  rejectDocumentVersion,
  uploadVersionAndProcess,
} from "@/lib/api/documents";
import {
  DOCUMENT_CATEGORY_LABELS,
  DOCUMENT_LIMITS,
  DOCUMENT_STATUS_LABELS,
  type DocumentChunkRecord,
  type DocumentRecord,
  type DocumentVersionRecord,
} from "@/types/document";

type VersionActionKind = "approve" | "reject" | "archive" | "delete_version";

interface PendingConfirmation {
  kind: VersionActionKind | "delete_document";
  version?: DocumentVersionRecord;
}

export function DocumentDetailSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading document">
      <Skeleton className="h-8 w-40" />
      <div className="space-y-3">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-10 w-3/4" />
        <Skeleton className="h-5 w-1/2" />
      </div>
      <div className="grid gap-4 border-y border-border py-5 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

export default function DocumentDetail({ id }: { id: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { profile, loading: authLoading } = useAuth();
  const isAdmin = (profile?.role ?? "student") === "admin";
  const backHref = isAdmin ? "/documents" : "/assistant";

  const citedPageRaw = Number(searchParams.get("page"));
  const citedPage =
    Number.isInteger(citedPageRaw) && citedPageRaw > 0 ? citedPageRaw : null;
  const citedChunkId = searchParams.get("chunk")?.trim() || null;

  const [document, setDocument] = React.useState<DocumentRecord | null>(null);
  const [versions, setVersions] = React.useState<DocumentVersionRecord[]>([]);
  const [chunks, setChunks] = React.useState<DocumentChunkRecord[]>([]);
  const [signedUrl, setSignedUrl] = React.useState<string | null>(null);

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notFoundState, setNotFoundState] = React.useState(false);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [pendingConfirm, setPendingConfirm] =
    React.useState<PendingConfirmation | null>(null);
  const [rejectReason, setRejectReason] = React.useState("");
  const [isMutating, setIsMutating] = React.useState(false);
  const [processingVersionId, setProcessingVersionId] = React.useState<
    string | null
  >(null);

  const [newVersionOpen, setNewVersionOpen] = React.useState(false);
  const [newVersionLabel, setNewVersionLabel] = React.useState("");
  const [newVersionFile, setNewVersionFile] = React.useState<File | null>(null);
  const [newVersionError, setNewVersionError] = React.useState("");
  const [isUploadingVersion, setIsUploadingVersion] = React.useState(false);

  React.useEffect(() => {
    if (authLoading) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;
      setLoading(true);
      setError(null);
      setNotFoundState(false);

      try {
        const res = await getDocumentDetail(id, {
          isAdmin,
          citedChunkId,
          citedPage,
        });
        if (!active) return;
        if (!res) {
          setNotFoundState(true);
          setDocument(null);
          return;
        }
        setDocument(res.document);
        setVersions(res.versions);
        setChunks(res.chunks);
        setSignedUrl(res.signedUrl);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof DocumentsApiError
            ? err.message
            : "Unable to load this document."
        );
      } finally {
        if (active) setLoading(false);
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [authLoading, citedChunkId, citedPage, id, isAdmin, reloadNonce]);

  const handleConfirm = async () => {
    if (!pendingConfirm || !document || isMutating) return;
    setIsMutating(true);

    try {
      if (pendingConfirm.kind === "delete_document") {
        await deleteDocument(
          document.id,
          versions.map((v) => v.file_path)
        );
        toast.success(`${document.title} deleted`);
        router.push("/documents");
        return;
      }

      const targetVersion = pendingConfirm.version;
      if (!targetVersion) return;

      if (pendingConfirm.kind === "delete_version") {
        await deleteDocumentVersion(targetVersion.id, targetVersion.file_path);
        toast.success(`Version ${targetVersion.version_label} deleted`);
      } else if (pendingConfirm.kind === "approve") {
        const updated = await approveDocumentVersion(targetVersion.id);
        toast.success(`Approved ${updated.version_label}`);
      } else if (pendingConfirm.kind === "reject") {
        const updated = await rejectDocumentVersion(
          targetVersion.id,
          rejectReason
        );
        toast.success(`Rejected ${updated.version_label}`);
      } else if (pendingConfirm.kind === "archive") {
        const updated = await archiveDocumentVersion(targetVersion.id);
        toast.success(`Archived ${updated.version_label}`);
      }

      setPendingConfirm(null);
      setRejectReason("");
      setReloadNonce((n) => n + 1);
    } catch (err) {
      toast.error(
        err instanceof DocumentsApiError
          ? err.message
          : "Unable to update this document version."
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleProcessVersion = async (versionId: string) => {
    if (processingVersionId) return;
    setProcessingVersionId(versionId);

    // Reflect processing immediately in UI
    setVersions((curr) =>
      curr.map((v) =>
        v.id === versionId ? { ...v, status: "processing", error_message: null } : v
      )
    );

    try {
      const res = await processDocumentVersion(versionId);
      toast.success(
        `Processed ${res.pageCount} pages (${res.chunkCount} chunks)`
      );
      setReloadNonce((n) => n + 1);
    } catch (err) {
      toast.error(
        err instanceof DocumentsApiError
          ? err.message
          : "Unable to process this PDF version."
      );
      setReloadNonce((n) => n + 1);
    } finally {
      setProcessingVersionId(null);
    }
  };

  const handleUploadNewVersion = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    if (!document || isUploadingVersion) return;

    const trimmedLabel = newVersionLabel.trim();
    if (
      trimmedLabel.length < DOCUMENT_LIMITS.versionLabelMin ||
      trimmedLabel.length > DOCUMENT_LIMITS.versionLabelMax
    ) {
      setNewVersionError(
        `Version label must be between ${DOCUMENT_LIMITS.versionLabelMin} and ${DOCUMENT_LIMITS.versionLabelMax} characters.`
      );
      return;
    }
    if (!newVersionFile || !newVersionFile.name.toLowerCase().endsWith(".pdf")) {
      setNewVersionError("Choose a valid PDF file.");
      return;
    }
    if (
      newVersionFile.size <= 0 ||
      newVersionFile.size > DOCUMENT_LIMITS.maxFileSizeBytes
    ) {
      setNewVersionError("PDF size must be 10 MB or smaller.");
      return;
    }

    setIsUploadingVersion(true);
    setNewVersionError("");

    try {
      const { version, chunkCount, processWarning } =
        await uploadVersionAndProcess({
          documentId: document.id,
          versionLabel: trimmedLabel,
          file: newVersionFile,
        });

      setNewVersionOpen(false);
      setNewVersionLabel("");
      setNewVersionFile(null);
      setReloadNonce((n) => n + 1);

      if (processWarning) {
        toast.warning(`Uploaded ${version.version_label} in draft`, {
          description: processWarning,
        });
      } else {
        toast.success(`Uploaded & processed ${version.version_label}`, {
          description: `${version.page_count} pages · ${chunkCount} chunks ready for approval.`,
        });
      }
    } catch (err) {
      setNewVersionError(
        err instanceof DocumentsApiError
          ? err.message
          : "Unable to upload the new version."
      );
    } finally {
      setIsUploadingVersion(false);
    }
  };

  if (authLoading || loading) {
    return <DocumentDetailSkeleton />;
  }

  if (error) {
    return (
      <div className="space-y-6">
        <Button asChild variant="ghost" className="h-8 px-2 text-[12px]">
          <Link href={backHref}>
            <ArrowLeft className="size-4" aria-hidden="true" /> Back to{" "}
            {isAdmin ? "document library" : "Campus Intelligence"}
          </Link>
        </Button>
        <ErrorState
          title="Could not load document"
          description={error}
          onRetry={() => setReloadNonce((n) => n + 1)}
        />
      </div>
    );
  }

  if (notFoundState || !document) {
    return (
      <div className="space-y-6">
        <Button asChild variant="ghost" className="h-8 px-2 text-[12px]">
          <Link href={backHref}>
            <ArrowLeft className="size-4" aria-hidden="true" /> Back to{" "}
            {isAdmin ? "document library" : "Campus Intelligence"}
          </Link>
        </Button>
        <EmptyState
          icon={FileText}
          title="Document unavailable"
          description="This document does not exist or has no currently approved version."
        />
      </div>
    );
  }

  const approvedVersion = versions.find((v) => v.status === "approved") ?? null;
  const displayVersion = approvedVersion ?? versions[0] ?? null;
  const hasApprovedOrProcessing = versions.some(
    (v) => v.status === "approved" || v.status === "processing"
  );

  const citedChunks =
    citedChunkId || citedPage
      ? chunks.filter((chunk) =>
          citedChunkId
            ? chunk.id === citedChunkId
            : chunk.page_number === citedPage
        )
      : [];

  const highlightedExcerpts =
    citedChunks.length > 0
      ? citedChunks
      : citedPage
        ? chunks.filter((chunk) => chunk.page_number === citedPage)
        : chunks.slice(0, 6);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="ghost" className="h-8 px-2 text-[12px]">
          <Link href={backHref}>
            <ArrowLeft className="size-4" aria-hidden="true" /> Back to{" "}
            {isAdmin ? "document library" : "Campus Intelligence"}
          </Link>
        </Button>

        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-10 gap-2"
              onClick={() => setNewVersionOpen(true)}
            >
              <Upload className="size-4" aria-hidden="true" /> Upload new version
            </Button>
            {!hasApprovedOrProcessing && (
              <Button
                type="button"
                variant="ghost"
                className="h-10 gap-2 text-destructive hover:text-destructive"
                onClick={() =>
                  setPendingConfirm({ kind: "delete_document" })
                }
              >
                <Trash2 className="size-4" aria-hidden="true" /> Delete document
              </Button>
            )}
          </div>
        )}
      </div>

      <header className="space-y-3">
        <p className="eyebrow">Campus Intelligence source document</p>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="page-title mt-4 max-w-3xl">{document.title}</h1>
          {displayVersion && (
            <VersionStatusBadge status={displayVersion.status} />
          )}
        </div>
        {document.description && (
          <p className="lede mt-3 max-w-3xl">{document.description}</p>
        )}
      </header>

      <section
        className="grid gap-6 border-y border-border py-5 sm:grid-cols-2 lg:grid-cols-4"
        aria-label="Document metadata"
      >
        <div>
          <p className="mono-label text-[10px]">Category</p>
          <p className="mt-2 text-[13px]">
            {DOCUMENT_CATEGORY_LABELS[document.category]}
          </p>
        </div>
        <div>
          <p className="mono-label text-[10px]">
            {approvedVersion ? "Approved version" : "Latest version"}
          </p>
          <p className="mt-2 text-[13px]">
            {displayVersion ? displayVersion.version_label : "—"}
          </p>
        </div>
        <div>
          <p className="mono-label text-[10px]">Pages</p>
          <p className="mt-2 text-[13px]">
            {displayVersion && displayVersion.page_count > 0
              ? `${displayVersion.page_count} pages`
              : "Not processed"}
          </p>
        </div>
        <div>
          <p className="mono-label text-[10px]">Created</p>
          <p className="mt-2 text-[13px]">
            {formatDocumentDate(document.created_at)}
          </p>
        </div>
      </section>

      {(citedPage || citedChunkId) && (
        <section
          className="space-y-3 border border-accent-foreground/30 bg-secondary/40 p-4 sm:p-5"
          aria-labelledby="cited-excerpt-heading"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="cited-excerpt-heading"
              className="font-serif text-[19px] tracking-[-0.01em]"
            >
              Cited excerpt{citedPage ? ` · Page ${citedPage}` : ""}
            </h2>
            {approvedVersion && (
              <Badge variant="outline" className="rounded-[4px]">
                Approved · {approvedVersion.version_label}
              </Badge>
            )}
          </div>
          {highlightedExcerpts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              The cited excerpt is unavailable or belongs to a superseded version.
            </p>
          ) : (
            <ol className="space-y-3">
              {highlightedExcerpts.map((chunk) => (
                <li
                  key={chunk.id}
                  className="border-t border-border pt-3 first:border-t-0 first:pt-0"
                >
                  <p className="mono-data text-[11px] text-muted-foreground">
                    Page {chunk.page_number}
                    {chunk.heading ? ` · ${chunk.heading}` : ""}
                  </p>
                  <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                    {chunk.content}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      <section className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)]">
        <div className="space-y-6">
          <section className="space-y-3" aria-labelledby="versions-heading">
            <h2
              id="versions-heading"
              className="font-serif text-[19px] tracking-[-0.01em]"
            >
              Version history &amp; status timeline
            </h2>
            {versions.length === 0 ? (
              <p className="border-y border-border py-4 text-sm text-muted-foreground">
                No document versions uploaded yet.
              </p>
            ) : (
              <ol className="divide-y divide-border border-y border-border">
                {versions.map((ver) => {
                  const isRowProcessing =
                    ver.status === "processing" || processingVersionId === ver.id;
                  return (
                    <li key={ver.id} className="space-y-3 py-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <p className="text-sm font-semibold">
                            {ver.version_label}{" "}
                            <span className="font-normal text-muted-foreground">
                              · {Math.max(1, Math.round(ver.size_bytes / 1024))} KB
                              {ver.page_count > 0
                                ? ` · ${ver.page_count} pages`
                                : ""}
                            </span>
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Uploaded {formatDocumentDate(ver.created_at)}
                            {ver.approved_at
                              ? ` · Approved ${formatDocumentDate(ver.approved_at)}`
                              : ""}
                          </p>
                        </div>
                        <VersionStatusBadge
                          status={isRowProcessing ? "processing" : ver.status}
                        />
                      </div>

                      {ver.error_message && (
                        <p className="border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                          {ver.status === "rejected"
                            ? `Rejection reason: ${ver.error_message}`
                            : `Processing error: ${ver.error_message}`}
                        </p>
                      )}

                      {isAdmin && (
                        <div className="flex flex-wrap gap-2">
                          {(ver.status === "draft" ||
                            ver.status === "rejected") && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-9 gap-1.5"
                              disabled={Boolean(processingVersionId)}
                              onClick={() => void handleProcessVersion(ver.id)}
                            >
                              {isRowProcessing ? (
                                <Loader2
                                  className="size-3.5 animate-spin"
                                  aria-hidden="true"
                                />
                              ) : (
                                <RefreshCw
                                  className="size-3.5"
                                  aria-hidden="true"
                                />
                              )}
                              {ver.error_message
                                ? "Retry processing"
                                : "Process PDF"}
                            </Button>
                          )}

                          {(ver.status === "pending_approval" ||
                            ver.status === "archived") &&
                            ver.page_count > 0 && (
                              <Button
                                type="button"
                                size="sm"
                                className="h-9"
                                onClick={() =>
                                  setPendingConfirm({
                                    kind: "approve",
                                    version: ver,
                                  })
                                }
                              >
                                Approve
                              </Button>
                            )}

                          {(ver.status === "pending_approval" ||
                            ver.status === "approved") && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-9"
                              onClick={() =>
                                setPendingConfirm({
                                  kind: "reject",
                                  version: ver,
                                })
                              }
                            >
                              Reject
                            </Button>
                          )}

                          {ver.status !== "archived" &&
                            ver.status !== "processing" && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-9"
                                onClick={() =>
                                  setPendingConfirm({
                                    kind: "archive",
                                    version: ver,
                                  })
                                }
                              >
                                Archive
                              </Button>
                            )}

                          {ver.status !== "approved" &&
                            ver.status !== "processing" && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-9 text-destructive hover:text-destructive"
                                onClick={() =>
                                  setPendingConfirm({
                                    kind: "delete_version",
                                    version: ver,
                                  })
                                }
                              >
                                Delete
                              </Button>
                            )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          {!(citedPage || citedChunkId) && (
            <section className="space-y-3" aria-labelledby="excerpts-heading">
              <h2
                id="excerpts-heading"
                className="font-serif text-[19px] tracking-[-0.01em]"
              >
                {approvedVersion
                  ? "Approved excerpts preview"
                  : displayVersion?.status === "pending_approval"
                    ? "Processed excerpts preview (pending approval)"
                    : "Processed excerpts preview"}
              </h2>
              {chunks.length === 0 ? (
                <p className="border-y border-border py-4 text-sm text-muted-foreground">
                  No processed excerpts available for viewing yet.
                </p>
              ) : (
                <ol className="divide-y divide-border border-y border-border">
                  {chunks.slice(0, 6).map((chunk) => (
                    <li key={chunk.id} className="space-y-1.5 py-3">
                      <p className="mono-data text-[11px] text-muted-foreground">
                        Page {chunk.page_number}
                        {chunk.heading ? ` · ${chunk.heading}` : ""}
                      </p>
                      <p className="line-clamp-4 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                        {chunk.content}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}
        </div>

        <div className="space-y-6">
          <section
            className="space-y-3"
            aria-labelledby="document-preview-heading"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                id="document-preview-heading"
                className="font-serif text-[19px] tracking-[-0.01em]"
              >
                {isAdmin ? "Private PDF source" : "Document access"}
              </h2>
              {isAdmin && signedUrl && (
                <Button asChild variant="outline" size="sm" className="h-9 gap-1.5">
                  <a href={signedUrl} target="_blank" rel="noopener noreferrer">
                    Open PDF{" "}
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                  </a>
                </Button>
              )}
            </div>

            {isAdmin && signedUrl ? (
              <iframe
                src={
                  citedPage ? `${signedUrl}#page=${citedPage}` : signedUrl
                }
                title={`${document.title} PDF preview`}
                className="h-[460px] w-full border border-border bg-card"
              />
            ) : (
              <div className="flex min-h-52 flex-col items-center justify-center gap-3 border border-dashed border-border p-6 text-center">
                <FileText
                  className="size-8 text-muted-foreground"
                  aria-hidden="true"
                />
                <p className="text-sm font-semibold">{document.title}</p>
                <p className="max-w-xs text-xs text-muted-foreground">
                  {isAdmin
                    ? "Signed PDF preview is temporarily unavailable."
                    : "Raw PDF storage is restricted to administrators. Verified excerpts from approved versions are displayed on this page."}
                </p>
              </div>
            )}
          </section>
        </div>
      </section>

      <AlertDialog
        open={pendingConfirm !== null}
        onOpenChange={(open) => {
          if (!open && !isMutating) {
            setPendingConfirm(null);
            setRejectReason("");
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingConfirm?.kind === "delete_document"
                ? "Delete document permanently?"
                : pendingConfirm?.kind === "delete_version"
                  ? `Delete version ${pendingConfirm.version?.version_label ?? ""}?`
                  : pendingConfirm?.kind === "approve"
                    ? `Approve ${pendingConfirm.version?.version_label ?? ""}?`
                    : pendingConfirm?.kind === "reject"
                      ? `Reject ${pendingConfirm.version?.version_label ?? ""}?`
                      : `Archive ${pendingConfirm?.version?.version_label ?? ""}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingConfirm?.kind === "delete_document"
                ? "This deletes the document, all non-approved versions, stored PDFs, and processed chunks."
                : pendingConfirm?.kind === "delete_version"
                  ? "This permanently deletes this version, its stored PDF, and its chunks."
                  : pendingConfirm?.kind === "approve"
                    ? "Approving makes this version active in Campus Intelligence and automatically archives any previously approved version of this document."
                    : pendingConfirm?.kind === "reject"
                      ? "Rejecting marks this version rejected and removes it from approved Campus Intelligence sources."
                      : "Archiving immediately removes this version from Campus Intelligence and non-admin citation access."}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {pendingConfirm?.kind === "reject" && (
            <div className="space-y-1.5">
              <Label htmlFor="reject-reason">Rejection reason (optional)</Label>
              <Textarea
                id="reject-reason"
                value={rejectReason}
                onChange={(event) => setRejectReason(event.target.value)}
                maxLength={DOCUMENT_LIMITS.rejectReasonMax}
                placeholder="Reason why this version should not be published..."
                rows={2}
              />
            </div>
          )}

          <AlertDialogFooter>
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={isMutating}
              onClick={() => {
                setPendingConfirm(null);
                setRejectReason("");
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={
                pendingConfirm?.kind === "delete_document" ||
                pendingConfirm?.kind === "delete_version" ||
                pendingConfirm?.kind === "reject"
                  ? "destructive"
                  : "default"
              }
              className="h-11 gap-2"
              disabled={isMutating}
              onClick={() => void handleConfirm()}
            >
              {isMutating && (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              )}
              {pendingConfirm?.kind === "delete_document" ||
              pendingConfirm?.kind === "delete_version"
                ? "Delete"
                : pendingConfirm?.kind === "approve"
                  ? "Confirm approve"
                  : pendingConfirm?.kind === "reject"
                    ? "Confirm reject"
                    : "Confirm archive"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={newVersionOpen}
        onOpenChange={(open) => {
          if (isUploadingVersion) return;
          setNewVersionOpen(open);
          if (!open) {
            setNewVersionLabel("");
            setNewVersionFile(null);
            setNewVersionError("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Upload new document version</DialogTitle>
            <DialogDescription>
              Only upload documents your college has approved for sharing. Approving this version later will automatically archive any previously approved version.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleUploadNewVersion} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="new-version-label">Version label</Label>
              <Input
                id="new-version-label"
                value={newVersionLabel}
                onChange={(event) => {
                  setNewVersionLabel(event.target.value);
                  setNewVersionError("");
                }}
                placeholder="e.g. v2.0"
                maxLength={DOCUMENT_LIMITS.versionLabelMax}
                disabled={isUploadingVersion}
                className="h-11"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-version-file">
                PDF file (max 10 MB, 150 pages)
              </Label>
              <Input
                id="new-version-file"
                type="file"
                accept=".pdf,application/pdf"
                disabled={isUploadingVersion}
                onChange={(event) => {
                  setNewVersionFile(event.target.files?.[0] ?? null);
                  setNewVersionError("");
                }}
                className="h-auto min-h-11 py-2"
              />
            </div>
            {newVersionError && (
              <p
                role="alert"
                className="flex items-center gap-2 text-sm text-destructive"
              >
                <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
                {newVersionError}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="h-11"
                disabled={isUploadingVersion}
                onClick={() => setNewVersionOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="h-11 gap-2"
                disabled={isUploadingVersion}
              >
                {isUploadingVersion && (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                )}
                {isUploadingVersion
                  ? "Uploading & processing..."
                  : `Upload ${DOCUMENT_STATUS_LABELS.draft.toLowerCase()} & process`}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
