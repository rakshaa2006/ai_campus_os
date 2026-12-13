"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CircleAlert,
  Flag,
  Megaphone,
  Pencil,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import {
  AnnouncementStatusBadges,
  canModifyAnnouncement,
  formatAnnouncementAudience,
  formatAnnouncementDate,
} from "@/components/modules/announcement-shared";
import { ReportContentDialog } from "@/components/modules/report-dialog";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
  AnnouncementApiError,
  deleteAnnouncement,
  getAnnouncement,
  markAsRead,
} from "@/lib/api/announcements";
import type { Announcement } from "@/types/announcement";

export function AnnouncementDetailSkeleton() {
  return (
    <div
      className="space-y-6"
      role="status"
      aria-label="Loading announcement"
    >
      <Skeleton className="h-10 w-44" />
      <div className="space-y-3">
        <Skeleton className="h-5 w-36" />
        <Skeleton className="h-11 w-3/4" />
      </div>
      <div className="grid gap-4 border-y border-border py-5 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
      <div className="space-y-3 pt-2">
        <Skeleton className="h-4 w-full max-w-3xl" />
        <Skeleton className="h-4 w-full max-w-2xl" />
        <Skeleton className="h-4 w-4/5 max-w-xl" />
      </div>
    </div>
  );
}

export default function AnnouncementDetailView({ id }: { id: string }) {
  const router = useRouter();
  const { profile, loading: authLoading } = useAuth();

  const [announcement, setAnnouncement] = React.useState<Announcement | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notFoundState, setNotFoundState] = React.useState(false);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [confirmDeleteOpen, setConfirmDeleteOpen] = React.useState(false);
  const [isDeleting, setIsDeleting] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const [reportDialogOpen, setReportDialogOpen] = React.useState(false);

  const markedReadForIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (authLoading || !profile) return;

    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;

      setLoading(true);
      setError(null);
      setNotFoundState(false);

      try {
        const item = await getAnnouncement(id);
        if (!active) return;

        if (!item) {
          setAnnouncement(null);
          setNotFoundState(true);
          return;
        }

        setAnnouncement(item);

        if (!item.is_read && markedReadForIdRef.current !== item.id) {
          markedReadForIdRef.current = item.id;
          void markAsRead(item.id)
            .then(() => {
              if (!active) return;
              setAnnouncement((current) =>
                current && current.id === item.id
                  ? { ...current, is_read: true }
                  : current
              );
            })
            .catch(() => {
              // Read marking should not block reading the notice
            });
        }
      } catch (err: unknown) {
        if (!active) return;
        const message =
          err instanceof AnnouncementApiError
            ? err.message
            : "Unable to load this announcement. Please try again.";
        setError(message);
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [authLoading, profile, id, reloadNonce]);

  const handleConfirmDelete = async () => {
    if (!announcement || isDeleting) return;

    setIsDeleting(true);
    setDeleteError(null);

    try {
      await deleteAnnouncement(announcement.id);
      setConfirmDeleteOpen(false);
      toast.success("Announcement deleted");
      router.push("/announcements");
    } catch (err: unknown) {
      const message =
        err instanceof AnnouncementApiError
          ? err.message
          : "Unable to delete announcement. Please try again.";
      setDeleteError(message);
      toast.error(message);
    } finally {
      setIsDeleting(false);
    }
  };

  if (authLoading || loading) {
    return <AnnouncementDetailSkeleton />;
  }

  if (error) {
    return (
      <div className="space-y-6">
        <Button asChild variant="ghost" className="h-11 gap-2 px-2">
          <Link href="/announcements">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to announcements</span>
          </Link>
        </Button>
        <ErrorState
          title="Unable to load announcement"
          description={error}
          onRetry={() => setReloadNonce((count) => count + 1)}
        />
      </div>
    );
  }

  if (notFoundState || !announcement) {
    return (
      <div className="space-y-6">
        <Button asChild variant="ghost" className="h-11 gap-2 px-2">
          <Link href="/announcements">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to announcements</span>
          </Link>
        </Button>
        <EmptyState
          icon={Megaphone}
          title="Announcement not found"
          description="This announcement may have been removed or is not visible to your account."
          actionLabel="Return to bulletin"
          onAction={() => router.push("/announcements")}
        />
      </div>
    );
  }

  const canModify = canModifyAnnouncement(profile, announcement);
  const canReport =
    profile?.status === "active" &&
    !announcement.removed_at &&
    profile.id !== announcement.author_id;
  const publishedAt = formatAnnouncementDate(announcement.created_at, {
    includeTime: true,
  });
  const updatedAt = formatAnnouncementDate(announcement.updated_at, {
    includeTime: true,
  });
  const wasEdited = announcement.updated_at !== announcement.created_at;

  return (
    <article className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Button asChild variant="ghost" className="h-11 gap-2 px-2">
          <Link href="/announcements">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to announcements</span>
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          {canReport && (
            <Button
              type="button"
              variant="outline"
              className="h-11 gap-2"
              onClick={() => setReportDialogOpen(true)}
            >
              <Flag className="size-4" aria-hidden="true" />
              <span>Report</span>
            </Button>
          )}

          {canModify && (
            <>
              <Button asChild variant="outline" className="h-11 gap-2">
                <Link href={`/announcements/${announcement.id}/edit`}>
                  <Pencil className="size-4" aria-hidden="true" />
                  <span>Edit</span>
                </Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-11 gap-2 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => {
                  setDeleteError(null);
                  setConfirmDeleteOpen(true);
                }}
              >
                <Trash2 className="size-4" aria-hidden="true" />
                <span>Delete</span>
              </Button>
            </>
          )}
        </div>
      </div>

      <header className="space-y-4">
        <p className="eyebrow">Campus announcement</p>
        <div className="flex flex-wrap items-center gap-2">
          <AnnouncementStatusBadges
            announcement={announcement}
            showReadStatus={true}
          />
          {announcement.removed_at && (
            <Badge variant="destructive" className="gap-1 rounded-[4px]">
              <CircleAlert className="size-3" aria-hidden="true" />
              <span>Removed by moderation</span>
            </Badge>
          )}
        </div>
        <h1 className="page-title mt-3 max-w-4xl">{announcement.title}</h1>
      </header>

      <section
        className="grid gap-6 border-y border-border py-5 sm:grid-cols-2 lg:grid-cols-4"
        aria-label="Announcement details"
      >
        <div>
          <p className="mono-label text-[10px]">Published by</p>
          <p className="mt-2 text-[13px] font-medium text-foreground">
            {announcement.author_name}
          </p>
          <p className="mt-0.5 text-xs capitalize text-muted-foreground">
            {announcement.author_role}
          </p>
        </div>

        <div>
          <p className="mono-label text-[10px]">Audience</p>
          <p className="mt-2 text-[13px] text-foreground">
            {formatAnnouncementAudience(announcement)}
          </p>
        </div>

        <div>
          <p className="mono-label text-[10px]">Published</p>
          <p className="mt-2 text-[13px] text-foreground">
            {publishedAt || "Unavailable"}
          </p>
        </div>

        <div>
          <p className="mono-label text-[10px]">Last updated</p>
          <p className="mt-2 text-[13px] text-foreground">
            {wasEdited && updatedAt ? updatedAt : "Original release"}
          </p>
        </div>
      </section>

      <div className="body-editorial max-w-3xl whitespace-pre-wrap text-foreground">
        {announcement.body}
      </div>

      <AlertDialog
        open={confirmDeleteOpen}
        onOpenChange={(open) => {
          if (!isDeleting) {
            setConfirmDeleteOpen(open);
            if (!open) setDeleteError(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this announcement?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes &ldquo;{announcement.title}&rdquo; from the
              campus bulletin. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {deleteError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/8 p-3 text-sm text-destructive"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{deleteError}</span>
            </div>
          )}

          <AlertDialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isDeleting}
              className="h-11"
              onClick={() => setConfirmDeleteOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={isDeleting}
              className="h-11"
              onClick={() => void handleConfirmDelete()}
            >
              {isDeleting ? "Deleting..." : "Delete announcement"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ReportContentDialog
        open={reportDialogOpen}
        onOpenChange={setReportDialogOpen}
        targetType="announcement"
        targetId={announcement.id}
        targetTitle={announcement.title}
      />
    </article>
  );
}
