"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CircleAlert, Megaphone, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import {
  ANNOUNCEMENT_AUDIENCE_LABELS,
  ANNOUNCEMENT_CATEGORY_LABELS,
  canCreateAnnouncement,
  canModifyAnnouncement,
} from "@/components/modules/announcement-shared";
import { Button } from "@/components/ui/button";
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  AnnouncementApiError,
  createAnnouncement,
  getAnnouncement,
  updateAnnouncement,
  validateAnnouncementInput,
} from "@/lib/api/announcements";
import {
  ANNOUNCEMENT_AUDIENCE_TYPES,
  ANNOUNCEMENT_CATEGORIES,
  ANNOUNCEMENT_LIMITS,
  type Announcement,
  type AnnouncementAudienceType,
  type AnnouncementCategory,
  type AnnouncementInput,
} from "@/types/announcement";
import { getProfileDisplayName } from "@/types/profile";

interface AnnouncementEditorProps {
  mode: "create" | "edit";
  announcementId?: string;
}

interface FieldErrors {
  title?: string;
  body?: string;
  department?: string;
  studyYear?: string;
}

const STUDY_YEARS = Array.from(
  { length: ANNOUNCEMENT_LIMITS.studyYearMax - ANNOUNCEMENT_LIMITS.studyYearMin + 1 },
  (_, index) => ANNOUNCEMENT_LIMITS.studyYearMin + index
);

function FieldErrorMessage({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p
      id={id}
      role="alert"
      className="flex items-center gap-1.5 text-xs text-destructive"
    >
      <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}

export function AnnouncementEditorSkeleton() {
  return (
    <div
      className="max-w-3xl space-y-6"
      role="status"
      aria-label="Loading announcement editor"
    >
      <Skeleton className="h-10 w-40" />
      <div className="space-y-2 border-b border-border pb-5">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-10 w-72" />
      </div>
      <div className="space-y-4">
        <Skeleton className="h-11 w-full" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
        <Skeleton className="h-44 w-full" />
      </div>
    </div>
  );
}

export default function AnnouncementEditor({
  mode,
  announcementId,
}: AnnouncementEditorProps) {
  const router = useRouter();
  const { profile, loading: authLoading } = useAuth();

  const [existing, setExisting] = React.useState<Announcement | null>(null);
  const [loadingRecord, setLoadingRecord] = React.useState(mode === "edit");
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [notFoundState, setNotFoundState] = React.useState(false);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState<AnnouncementCategory>("academic");
  const [audienceType, setAudienceType] =
    React.useState<AnnouncementAudienceType>("all");
  const [targetDepartment, setTargetDepartment] = React.useState("");
  const [targetStudyYear, setTargetStudyYear] = React.useState("1");
  const [body, setBody] = React.useState("");
  const [isPinned, setIsPinned] = React.useState(false);
  const [isUrgent, setIsUrgent] = React.useState(false);

  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (mode !== "edit" || !announcementId) return;
    if (authLoading || !profile) return;

    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;

      setLoadingRecord(true);
      setLoadError(null);
      setNotFoundState(false);

      try {
        const item = await getAnnouncement(announcementId);
        if (!active) return;

        if (!item) {
          setExisting(null);
          setNotFoundState(true);
          return;
        }

        setExisting(item);
        setTitle(item.title);
        setCategory(item.category);
        setAudienceType(item.audience_type);
        setTargetDepartment(item.target_department ?? "");
        setTargetStudyYear(
          item.target_study_year ? String(item.target_study_year) : "1"
        );
        setBody(item.body);
        setIsPinned(item.is_pinned);
        setIsUrgent(item.is_urgent);
      } catch (err: unknown) {
        if (!active) return;
        const message =
          err instanceof AnnouncementApiError
            ? err.message
            : "Unable to load this announcement for editing.";
        setLoadError(message);
      } finally {
        if (active) {
          setLoadingRecord(false);
        }
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [mode, announcementId, authLoading, profile, reloadNonce]);

  const validateFields = (): AnnouncementInput | null => {
    const errors: FieldErrors = {};
    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();
    const trimmedDepartment = targetDepartment.trim();
    const parsedYear = Number(targetStudyYear);

    if (trimmedTitle.length < ANNOUNCEMENT_LIMITS.titleMin) {
      errors.title = `Title must be at least ${ANNOUNCEMENT_LIMITS.titleMin} characters.`;
    } else if (trimmedTitle.length > ANNOUNCEMENT_LIMITS.titleMax) {
      errors.title = `Title cannot exceed ${ANNOUNCEMENT_LIMITS.titleMax} characters.`;
    }

    if (trimmedBody.length < ANNOUNCEMENT_LIMITS.bodyMin) {
      errors.body = "Announcement body is required.";
    } else if (trimmedBody.length > ANNOUNCEMENT_LIMITS.bodyMax) {
      errors.body = `Announcement body cannot exceed ${ANNOUNCEMENT_LIMITS.bodyMax.toLocaleString()} characters.`;
    }

    if (audienceType === "department" && !trimmedDepartment) {
      errors.department = "Enter a department name for department-targeted notices.";
    }

    if (
      audienceType === "year" &&
      (!Number.isInteger(parsedYear) ||
        parsedYear < ANNOUNCEMENT_LIMITS.studyYearMin ||
        parsedYear > ANNOUNCEMENT_LIMITS.studyYearMax)
    ) {
      errors.studyYear = `Choose a study year between ${ANNOUNCEMENT_LIMITS.studyYearMin} and ${ANNOUNCEMENT_LIMITS.studyYearMax}.`;
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return null;
    }

    const input: AnnouncementInput = {
      title: trimmedTitle,
      body: trimmedBody,
      category,
      is_pinned: isPinned,
      is_urgent: isUrgent,
      audience_type: audienceType,
      target_department:
        audienceType === "department" ? trimmedDepartment : null,
      target_study_year: audienceType === "year" ? parsedYear : null,
    };

    try {
      validateAnnouncementInput(input);
      return input;
    } catch (err: unknown) {
      setSubmitError(
        err instanceof AnnouncementApiError
          ? err.message
          : "Please check your announcement fields."
      );
      return null;
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    setSubmitError(null);
    const input = validateFields();
    if (!input) return;

    setIsSubmitting(true);

    try {
      const saved =
        mode === "edit" && announcementId
          ? await updateAnnouncement(announcementId, input)
          : await createAnnouncement(input);

      toast.success(
        mode === "edit" ? "Announcement updated" : "Announcement published"
      );
      router.push(`/announcements/${saved.id}`);
    } catch (err: unknown) {
      const message =
        err instanceof AnnouncementApiError
          ? err.message
          : mode === "edit"
            ? "Unable to update announcement. Please try again."
            : "Unable to publish announcement. Please try again.";
      setSubmitError(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (authLoading || loadingRecord) {
    return <AnnouncementEditorSkeleton />;
  }

  const backHref =
    mode === "edit" && announcementId
      ? `/announcements/${announcementId}`
      : "/announcements";

  if (mode === "create" && !canCreateAnnouncement(profile?.role)) {
    return (
      <section className="max-w-2xl space-y-5 border-y border-border py-10" role="status">
        <p className="eyebrow">Access control</p>
        <div className="flex items-center gap-2 text-destructive">
          <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
          <span className="mono-label text-[10px] text-destructive">
            Restricted to faculty and admins
          </span>
        </div>
        <h1 className="page-title text-[30px]">You cannot create notices.</h1>
        <p className="lede">
          Only faculty and administrators can post official campus announcements.
        </p>
        <Button asChild variant="outline" className="h-11">
          <Link href="/announcements">Return to bulletin</Link>
        </Button>
      </section>
    );
  }

  if (mode === "edit" && loadError) {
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
          description={loadError}
          onRetry={() => setReloadNonce((count) => count + 1)}
        />
      </div>
    );
  }

  if (mode === "edit" && (notFoundState || !existing)) {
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
          description="This announcement may have been removed or you do not have permission to view it."
          actionLabel="Return to bulletin"
          onAction={() => router.push("/announcements")}
        />
      </div>
    );
  }

  if (mode === "edit" && existing && !canModifyAnnouncement(profile, existing)) {
    return (
      <section className="max-w-2xl space-y-5 border-y border-border py-10" role="status">
        <p className="eyebrow">Access control</p>
        <div className="flex items-center gap-2 text-destructive">
          <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
          <span className="mono-label text-[10px] text-destructive">
            Author or admin required
          </span>
        </div>
        <h1 className="page-title text-[30px]">You cannot edit this notice.</h1>
        <p className="lede">
          Faculty can edit only the announcements they created. Administrators may
          edit any announcement.
        </p>
        <Button asChild variant="outline" className="h-11">
          <Link href={`/announcements/${existing.id}`}>Back to announcement</Link>
        </Button>
      </section>
    );
  }

  return (
    <div className="max-w-3xl space-y-8">
      <Button asChild variant="ghost" className="h-11 gap-2 px-2">
        <Link href={backHref}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>
            {mode === "edit" ? "Back to announcement" : "Back to announcements"}
          </span>
        </Link>
      </Button>

      <header className="space-y-2 border-b border-border pb-6">
        <p className="eyebrow">
          {mode === "edit" ? "Update bulletin entry" : "Compose campus notice"}
        </p>
        <h1 className="page-title mt-3">
          {mode === "edit" ? "Edit announcement." : "New announcement."}
        </h1>
        <p className="lede mt-2">
          {mode === "edit"
            ? "Revise the notice details, target audience, or priority placement."
            : `Publishing under ${getProfileDisplayName(profile)} (${profile?.role ?? "faculty"}).`}
        </p>
      </header>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
        className="space-y-6"
      >
        {submitError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-md border border-destructive/40 bg-destructive/8 p-3.5 text-sm text-destructive"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{submitError}</span>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="announcement-title">Title</Label>
            <span className="mono-label text-[10px]">
              {title.trim().length}/{ANNOUNCEMENT_LIMITS.titleMax}
            </span>
          </div>
          <Input
            id="announcement-title"
            value={title}
            maxLength={ANNOUNCEMENT_LIMITS.titleMax}
            onChange={(event) => {
              setTitle(event.target.value);
              if (fieldErrors.title) {
                setFieldErrors((prev) => ({ ...prev, title: undefined }));
              }
            }}
            placeholder="Midterm examination schedule and room allocation"
            aria-invalid={Boolean(fieldErrors.title)}
            aria-describedby={
              fieldErrors.title
                ? "announcement-title-hint announcement-title-error"
                : "announcement-title-hint"
            }
            className="h-11"
          />
          <p id="announcement-title-hint" className="text-xs text-muted-foreground">
            Use {ANNOUNCEMENT_LIMITS.titleMin} to {ANNOUNCEMENT_LIMITS.titleMax}{" "}
            characters.
          </p>
          <FieldErrorMessage
            id="announcement-title-error"
            message={fieldErrors.title}
          />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="announcement-category">Category</Label>
            <Select
              value={category}
              onValueChange={(value) =>
                setCategory(value as AnnouncementCategory)
              }
            >
              <SelectTrigger id="announcement-category" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ANNOUNCEMENT_CATEGORIES.map((item) => (
                  <SelectItem key={item} value={item}>
                    {ANNOUNCEMENT_CATEGORY_LABELS[item]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="announcement-audience">Target audience</Label>
            <Select
              value={audienceType}
              onValueChange={(value) => {
                setAudienceType(value as AnnouncementAudienceType);
                setFieldErrors((prev) => ({
                  ...prev,
                  department: undefined,
                  studyYear: undefined,
                }));
              }}
            >
              <SelectTrigger id="announcement-audience" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ANNOUNCEMENT_AUDIENCE_TYPES.map((item) => (
                  <SelectItem key={item} value={item}>
                    {ANNOUNCEMENT_AUDIENCE_LABELS[item]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {audienceType === "department" && (
          <div className="space-y-2">
            <Label htmlFor="announcement-department">Target department</Label>
            <Input
              id="announcement-department"
              value={targetDepartment}
              onChange={(event) => {
                setTargetDepartment(event.target.value);
                if (fieldErrors.department) {
                  setFieldErrors((prev) => ({ ...prev, department: undefined }));
                }
              }}
              placeholder="Computer Science"
              aria-invalid={Boolean(fieldErrors.department)}
              aria-describedby={
                fieldErrors.department
                  ? "announcement-department-hint announcement-department-error"
                  : "announcement-department-hint"
              }
              className="h-11"
            />
            <p
              id="announcement-department-hint"
              className="text-xs text-muted-foreground"
            >
              Only students in this department (plus faculty and admins) will see
              this announcement.
            </p>
            <FieldErrorMessage
              id="announcement-department-error"
              message={fieldErrors.department}
            />
          </div>
        )}

        {audienceType === "year" && (
          <div className="space-y-2 sm:max-w-xs">
            <Label htmlFor="announcement-study-year">Target study year</Label>
            <Select
              value={targetStudyYear}
              onValueChange={(value) => {
                setTargetStudyYear(value);
                if (fieldErrors.studyYear) {
                  setFieldErrors((prev) => ({ ...prev, studyYear: undefined }));
                }
              }}
            >
              <SelectTrigger
                id="announcement-study-year"
                aria-invalid={Boolean(fieldErrors.studyYear)}
                aria-describedby={
                  fieldErrors.studyYear
                    ? "announcement-year-hint announcement-year-error"
                    : "announcement-year-hint"
                }
                className="h-11"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STUDY_YEARS.map((year) => (
                  <SelectItem key={year} value={String(year)}>
                    Year {year}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p
              id="announcement-year-hint"
              className="text-xs text-muted-foreground"
            >
              Only students enrolled in this study year (plus faculty and admins)
              will see this notice.
            </p>
            <FieldErrorMessage
              id="announcement-year-error"
              message={fieldErrors.studyYear}
            />
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="announcement-body">Body</Label>
            <span className="mono-label text-[10px]">
              {body.trim().length}/{ANNOUNCEMENT_LIMITS.bodyMax.toLocaleString()}
            </span>
          </div>
          <Textarea
            id="announcement-body"
            rows={8}
            value={body}
            maxLength={ANNOUNCEMENT_LIMITS.bodyMax}
            onChange={(event) => {
              setBody(event.target.value);
              if (fieldErrors.body) {
                setFieldErrors((prev) => ({ ...prev, body: undefined }));
              }
            }}
            placeholder="Write the full announcement details, dates, locations, and any office contacts..."
            aria-invalid={Boolean(fieldErrors.body)}
            aria-describedby={
              fieldErrors.body ? "announcement-body-error" : undefined
            }
            className="min-h-[180px]"
          />
          <FieldErrorMessage
            id="announcement-body-error"
            message={fieldErrors.body}
          />
        </div>

        <fieldset className="grid gap-4 border-y border-border py-5 sm:grid-cols-2">
          <legend className="mono-label px-1 text-[10px]">
            Display options
          </legend>

          <div className="flex min-h-11 items-start justify-between gap-4 border border-border p-4">
            <div className="space-y-1">
              <Label htmlFor="announcement-pinned">Pin announcement</Label>
              <p
                id="announcement-pinned-hint"
                className="text-xs text-muted-foreground"
              >
                Keeps this notice at the top of the campus bulletin.
              </p>
            </div>
            <Switch
              id="announcement-pinned"
              checked={isPinned}
              onCheckedChange={setIsPinned}
              aria-describedby="announcement-pinned-hint"
            />
          </div>

          <div className="flex min-h-11 items-start justify-between gap-4 border border-border p-4">
            <div className="space-y-1">
              <Label htmlFor="announcement-urgent">Mark as urgent</Label>
              <p
                id="announcement-urgent-hint"
                className="text-xs text-muted-foreground"
              >
                Adds a high-visibility urgent tag with an alert icon.
              </p>
            </div>
            <Switch
              id="announcement-urgent"
              checked={isUrgent}
              onCheckedChange={setIsUrgent}
              aria-describedby="announcement-urgent-hint"
            />
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          <Button
            asChild
            variant="outline"
            className={
              isSubmitting ? "pointer-events-none h-11 opacity-50" : "h-11"
            }
          >
            <Link
              href={backHref}
              aria-disabled={isSubmitting}
              onClick={(event) => {
                if (isSubmitting) event.preventDefault();
              }}
            >
              Cancel
            </Link>
          </Button>
          <Button type="submit" className="h-11" disabled={isSubmitting}>
            {isSubmitting
              ? mode === "edit"
                ? "Saving changes..."
                : "Publishing..."
              : mode === "edit"
                ? "Save changes"
                : "Publish announcement"}
          </Button>
        </div>
      </form>
    </div>
  );
}
