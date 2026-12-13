"use client";

import * as React from "react";
import Link from "next/link";
import { CircleAlert, FileText, Loader2, Search, Upload } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  DocumentsApiError,
  formatDocumentDate,
  listDocuments,
  uploadDocumentAndProcess,
} from "@/lib/api/documents";
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABELS,
  DOCUMENT_LIMITS,
  DOCUMENT_STATUS_LABELS,
  DOCUMENT_VERSION_STATUSES,
  type DocumentCategory,
  type DocumentListItem,
  type DocumentVersionStatus,
} from "@/types/document";

type CategoryFilter = DocumentCategory | "all";
type StatusFilter = DocumentVersionStatus | "all";

const PAGE_SIZE = 10;

export function VersionStatusBadge({
  status,
}: {
  status: DocumentVersionStatus;
}) {
  const variant =
    status === "rejected"
      ? "destructive"
      : status === "processing"
        ? "secondary"
        : "outline";

  return (
    <Badge variant={variant} className="gap-1.5 rounded-[4px]">
      {status === "processing" && (
        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
      )}
      {DOCUMENT_STATUS_LABELS[status]}
    </Badge>
  );
}

function DocumentsLoadingSkeleton() {
  return (
    <div
      className="space-y-3 border-y border-border py-4"
      role="status"
      aria-label="Loading documents"
    >
      {[0, 1, 2, 3].map((idx) => (
        <div key={idx} className="grid gap-3 py-2 sm:grid-cols-4">
          <Skeleton className="h-5 w-4/5 sm:col-span-2" />
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-5 w-20" />
        </div>
      ))}
    </div>
  );
}

export default function DocumentsLibrary() {
  const { profile, loading: authLoading } = useAuth();
  const isAdmin = (profile?.role ?? "student") === "admin";

  const [documents, setDocuments] = React.useState<DocumentListItem[]>([]);
  const [totalCount, setTotalCount] = React.useState(0);
  const [hasMore, setHasMore] = React.useState(false);
  const [page, setPage] = React.useState(0);

  const [query, setQuery] = React.useState("");
  const [debouncedQuery, setDebouncedQuery] = React.useState("");
  const [category, setCategory] = React.useState<CategoryFilter>("all");
  const [status, setStatus] = React.useState<StatusFilter>("all");

  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [uploadCategory, setUploadCategory] =
    React.useState<DocumentCategory>("regulations");
  const [versionLabel, setVersionLabel] = React.useState("v1.0");
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [formError, setFormError] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
      setPage(0);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  React.useEffect(() => {
    if (authLoading) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;
      if (!isAdmin) {
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setLoadError(null);

      try {
        const res = await listDocuments({
          query: debouncedQuery,
          category,
          status,
          page,
          pageSize: PAGE_SIZE,
        });
        if (!active) return;
        setDocuments(res.items);
        setTotalCount(res.totalCount);
        setHasMore(res.hasMore);
      } catch (err) {
        if (!active) return;
        setLoadError(
          err instanceof DocumentsApiError
            ? err.message
            : "Unable to load campus documents."
        );
      } finally {
        if (active) setIsLoading(false);
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [authLoading, isAdmin, debouncedQuery, category, status, page, reloadNonce]);

  const resetUpload = () => {
    setTitle("");
    setDescription("");
    setUploadCategory("regulations");
    setVersionLabel("v1.0");
    setSelectedFile(null);
    setFormError("");
  };

  const handleUpload = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    const trimmedTitle = title.trim();
    const trimmedLabel = versionLabel.trim();

    if (
      trimmedTitle.length < DOCUMENT_LIMITS.titleMin ||
      trimmedTitle.length > DOCUMENT_LIMITS.titleMax
    ) {
      setFormError(
        `Title must be between ${DOCUMENT_LIMITS.titleMin} and ${DOCUMENT_LIMITS.titleMax} characters.`
      );
      return;
    }
    if (description.trim().length > DOCUMENT_LIMITS.descriptionMax) {
      setFormError(
        `Description must be ${DOCUMENT_LIMITS.descriptionMax} characters or fewer.`
      );
      return;
    }
    if (
      trimmedLabel.length < DOCUMENT_LIMITS.versionLabelMin ||
      trimmedLabel.length > DOCUMENT_LIMITS.versionLabelMax
    ) {
      setFormError(
        `Version label must be between ${DOCUMENT_LIMITS.versionLabelMin} and ${DOCUMENT_LIMITS.versionLabelMax} characters.`
      );
      return;
    }
    if (!selectedFile || !selectedFile.name.toLowerCase().endsWith(".pdf")) {
      setFormError("Choose a valid PDF file with selectable text.");
      return;
    }
    if (
      selectedFile.size <= 0 ||
      selectedFile.size > DOCUMENT_LIMITS.maxFileSizeBytes
    ) {
      setFormError("PDF file size must be 10 MB or smaller.");
      return;
    }

    setIsSubmitting(true);
    setFormError("");

    try {
      const { document, version, chunkCount, processWarning } =
        await uploadDocumentAndProcess({
          title: trimmedTitle,
          description,
          category: uploadCategory,
          versionLabel: trimmedLabel,
          file: selectedFile,
        });

      setUploadOpen(false);
      resetUpload();
      setStatus("all");
      setCategory("all");
      setQuery("");
      setPage(0);
      setReloadNonce((n) => n + 1);

      if (processWarning) {
        toast.warning(`${document.title} uploaded in draft`, {
          description: processWarning,
        });
      } else {
        toast.success(`${document.title} (${version.version_label}) ready for approval`, {
          description: `${version.page_count} pages · ${chunkCount} chunks indexed.`,
        });
      }
    } catch (err) {
      setFormError(
        err instanceof DocumentsApiError
          ? err.message
          : "Unable to upload this PDF right now."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (authLoading) {
    return (
      <div className="space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-10 w-64" />
        </div>
        <DocumentsLoadingSkeleton />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <section className="space-y-2 border-y border-border py-8" role="status">
        <p className="eyebrow">Admin module</p>
        <h1 className="page-title text-2xl">Document library</h1>
        <p className="text-sm text-muted-foreground">
          Administrator access is required to manage documents. Cited approved document pages open directly from Campus Intelligence links.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="eyebrow">Campus Intelligence sources</p>
          <h1 className="page-title mt-4">Document library.</h1>
          <p className="lede mt-3">
            Upload college PDFs, process versions into searchable chunks, and approve official sources.
          </p>
        </div>
        <Button
          type="button"
          className="h-10 gap-2"
          onClick={() => setUploadOpen(true)}
        >
          <Upload className="size-4" aria-hidden="true" /> Upload PDF
        </Button>
      </header>

      <section className="space-y-4" aria-label="Document filters">
        <div className="grid gap-3 md:grid-cols-[minmax(220px,1fr)_200px_200px]">
          <div className="relative">
            <Label htmlFor="document-search" className="sr-only">
              Search documents
            </Label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="document-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search document titles"
              className="h-11 pl-9"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="document-category-filter">Category</Label>
            <Select
              value={category}
              onValueChange={(value) => {
                setCategory(value as CategoryFilter);
                setPage(0);
              }}
            >
              <SelectTrigger id="document-category-filter" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {DOCUMENT_CATEGORIES.map((item) => (
                  <SelectItem key={item} value={item}>
                    {DOCUMENT_CATEGORY_LABELS[item]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="document-status-filter">Status</Label>
            <Select
              value={status}
              onValueChange={(value) => {
                setStatus(value as StatusFilter);
                setPage(0);
              }}
            >
              <SelectTrigger id="document-status-filter" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {DOCUMENT_VERSION_STATUSES.map((item) => (
                  <SelectItem key={item} value={item}>
                    {DOCUMENT_STATUS_LABELS[item]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {totalCount} {totalCount === 1 ? "document" : "documents"}
        </p>
      </section>

      {isLoading ? (
        <DocumentsLoadingSkeleton />
      ) : loadError ? (
        <ErrorState
          title="Could not load document library"
          description={loadError}
          onRetry={() => setReloadNonce((n) => n + 1)}
        />
      ) : documents.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={
            query || category !== "all" || status !== "all"
              ? "No documents match these filters"
              : "No documents uploaded yet"
          }
          description={
            query || category !== "all" || status !== "all"
              ? "Try clearing your search or choosing a different status filter."
              : "Upload an official college PDF (syllabus, regulations, circular, or policy) to process and approve it for Campus Intelligence."
          }
          actionLabel={
            !query && category === "all" && status === "all"
              ? "Upload first PDF"
              : undefined
          }
          onAction={
            !query && category === "all" && status === "all"
              ? () => setUploadOpen(true)
              : undefined
          }
        />
      ) : (
        <>
          <div className="hidden overflow-hidden border border-border lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Title</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Version</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Pages</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead>Assistant</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {documents.map((doc) => {
                  const focusVersion = doc.latestVersion;
                  return (
                    <TableRow key={doc.id}>
                      <TableCell className="min-w-60">
                        <Link
                          href={`/documents/${doc.id}`}
                          className="font-serif text-[15px] tracking-[-0.005em] underline-offset-4 hover:underline"
                        >
                          {doc.title}
                        </Link>
                      </TableCell>
                      <TableCell>{DOCUMENT_CATEGORY_LABELS[doc.category]}</TableCell>
                      <TableCell>
                        {focusVersion ? focusVersion.version_label : "—"}
                      </TableCell>
                      <TableCell>
                        {focusVersion ? (
                          <VersionStatusBadge status={focusVersion.status} />
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            No versions
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        {focusVersion && focusVersion.page_count > 0
                          ? `${focusVersion.page_count}p`
                          : "—"}
                      </TableCell>
                      <TableCell>
                        {formatDocumentDate(
                          focusVersion?.created_at ?? doc.created_at
                        )}
                      </TableCell>
                      <TableCell>
                        {doc.approvedVersion ? (
                          <Badge variant="outline" className="rounded-[4px]">
                            In use · {doc.approvedVersion.version_label}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <ul
            className="divide-y divide-border border-y border-border lg:hidden"
            aria-label="Document cards"
          >
            {documents.map((doc) => {
              const focusVersion = doc.latestVersion;
              return (
                <li key={doc.id} className="space-y-3 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <Link
                      href={`/documents/${doc.id}`}
                      className="text-sm font-semibold leading-snug underline-offset-4 hover:underline"
                    >
                      {doc.title}
                    </Link>
                    {focusVersion && (
                      <VersionStatusBadge status={focusVersion.status} />
                    )}
                  </div>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                    <dt className="text-muted-foreground">Category</dt>
                    <dd>{DOCUMENT_CATEGORY_LABELS[doc.category]}</dd>
                    <dt className="text-muted-foreground">Version</dt>
                    <dd>{focusVersion?.version_label ?? "—"}</dd>
                    <dt className="text-muted-foreground">Pages</dt>
                    <dd>
                      {focusVersion && focusVersion.page_count > 0
                        ? `${focusVersion.page_count} pages`
                        : "—"}
                    </dd>
                    <dt className="text-muted-foreground">Created</dt>
                    <dd>
                      {formatDocumentDate(
                        focusVersion?.created_at ?? doc.created_at
                      )}
                    </dd>
                    {doc.approvedVersion && (
                      <>
                        <dt className="text-muted-foreground">Assistant</dt>
                        <dd>In use ({doc.approvedVersion.version_label})</dd>
                      </>
                    )}
                  </dl>
                </li>
              );
            })}
          </ul>

          {(page > 0 || hasMore) && (
            <div className="flex items-center justify-between border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                className="h-10"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                Previous
              </Button>
              <span className="text-xs text-muted-foreground">
                Page {page + 1} of {Math.max(1, Math.ceil(totalCount / PAGE_SIZE))}
              </span>
              <Button
                type="button"
                variant="outline"
                className="h-10"
                disabled={!hasMore}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </>
      )}

      <Dialog
        open={uploadOpen}
        onOpenChange={(open) => {
          if (isSubmitting) return;
          setUploadOpen(open);
          if (!open) resetUpload();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Upload campus PDF</DialogTitle>
            <DialogDescription>
              Only upload documents your college has approved for sharing. Files are processed server-side into page excerpts before approval.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleUpload} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="upload-title">Title</Label>
              <Input
                id="upload-title"
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  setFormError("");
                }}
                placeholder="e.g. VTU B.E. Academic Regulations 2022"
                maxLength={DOCUMENT_LIMITS.titleMax}
                disabled={isSubmitting}
                className="h-11"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="upload-description">Description (optional)</Label>
              <Textarea
                id="upload-description"
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                  setFormError("");
                }}
                placeholder="Short note on scheme, effective semester, or scope..."
                maxLength={DOCUMENT_LIMITS.descriptionMax}
                disabled={isSubmitting}
                rows={2}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="upload-category">Category</Label>
                <Select
                  value={uploadCategory}
                  onValueChange={(value) =>
                    setUploadCategory(value as DocumentCategory)
                  }
                  disabled={isSubmitting}
                >
                  <SelectTrigger id="upload-category" className="h-11">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DOCUMENT_CATEGORIES.map((item) => (
                      <SelectItem key={item} value={item}>
                        {DOCUMENT_CATEGORY_LABELS[item]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="upload-version">Version label</Label>
                <Input
                  id="upload-version"
                  value={versionLabel}
                  onChange={(event) => {
                    setVersionLabel(event.target.value);
                    setFormError("");
                  }}
                  placeholder="e.g. v1.0"
                  maxLength={DOCUMENT_LIMITS.versionLabelMax}
                  disabled={isSubmitting}
                  className="h-11"
                  required
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="upload-file">PDF file (max 10 MB, 150 pages)</Label>
              <Input
                id="upload-file"
                type="file"
                accept=".pdf,application/pdf"
                disabled={isSubmitting}
                onChange={(event) => {
                  setSelectedFile(event.target.files?.[0] ?? null);
                  setFormError("");
                }}
                className="h-auto min-h-11 py-2"
              />
              <p className="text-xs text-muted-foreground">
                {selectedFile
                  ? `${selectedFile.name} (${Math.max(1, Math.round(selectedFile.size / 1024))} KB)`
                  : "PDF only. Selectable text is extracted and embedded after upload."}
              </p>
            </div>
            {formError && (
              <p
                id="upload-error"
                role="alert"
                className="flex items-center gap-2 text-sm text-destructive"
              >
                <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
                {formError}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="h-11"
                disabled={isSubmitting}
                onClick={() => setUploadOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" className="h-11 gap-2" disabled={isSubmitting}>
                {isSubmitting && (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                )}
                {isSubmitting ? "Uploading & processing..." : "Upload & process"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
