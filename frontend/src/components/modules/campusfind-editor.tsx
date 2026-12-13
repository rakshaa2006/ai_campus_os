"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CircleAlert,
  Compass,
  ImagePlus,
  ShieldAlert,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import {
  canEditLostItem,
  LOST_ITEM_CATEGORY_LABELS,
  LOST_ITEM_KIND_LABELS,
} from "@/components/modules/campusfind-shared";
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
import { Textarea } from "@/components/ui/textarea";
import {
  CampusFindApiError,
  createLostItem,
  deleteUploadedPhoto,
  getLostItem,
  updateLostItem,
  uploadPhoto,
  validateLostItemInput,
  validatePhotoFile,
} from "@/lib/api/campusfind";
import {
  CAMPUSFIND_LIMITS,
  LOST_ITEM_CATEGORIES,
  LOST_ITEM_KINDS,
  type LostItemCategory,
  type LostItemInput,
  type LostItemKind,
  type LostItemRecord,
} from "@/types/campusfind";
import { getProfileDisplayName } from "@/types/profile";

interface CampusFindEditorProps {
  mode: "create" | "edit";
  itemId?: string;
}

interface FieldErrors {
  title?: string;
  location?: string;
  occurredOn?: string;
  description?: string;
  photo?: string;
}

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

export function CampusFindEditorSkeleton() {
  return (
    <div
      className="max-w-3xl space-y-6"
      role="status"
      aria-label="Loading CampusFind form"
    >
      <Skeleton className="h-10 w-36" />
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
        <Skeleton className="h-36 w-full" />
      </div>
    </div>
  );
}

export default function CampusFindEditor({
  mode,
  itemId,
}: CampusFindEditorProps) {
  const router = useRouter();
  const { profile, loading: authLoading } = useAuth();

  const [existing, setExisting] = React.useState<LostItemRecord | null>(null);
  const [loadingRecord, setLoadingRecord] = React.useState(mode === "edit");
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [notFoundState, setNotFoundState] = React.useState(false);
  const [reloadNonce, setReloadNonce] = React.useState(0);

  const [kind, setKind] = React.useState<LostItemKind>("lost");
  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState<LostItemCategory>("electronics");
  const [locationText, setLocationText] = React.useState("");
  const [occurredOn, setOccurredOn] = React.useState("");
  const [maxDateUtc, setMaxDateUtc] = React.useState("");
  const [description, setDescription] = React.useState("");

  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = React.useState<string | null>(
    null
  );
  const [existingPhotoPath, setExistingPhotoPath] = React.useState<
    string | null
  >(null);
  const [existingSignedUrl, setExistingSignedUrl] = React.useState<
    string | null
  >(null);

  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const objectUrlsRef = React.useRef<string[]>([]);

  React.useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
    };
  }, []);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      const todayUtc = new Date().toISOString().slice(0, 10);
      setMaxDateUtc(todayUtc);
      if (mode === "create") {
        setOccurredOn((current) => current || todayUtc);
        const params = new URLSearchParams(window.location.search);
        const paramKind = params.get("kind");
        if (paramKind === "lost" || paramKind === "found") {
          setKind(paramKind);
        }
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [mode]);

  React.useEffect(() => {
    if (mode !== "edit" || !itemId) return;
    if (authLoading || !profile) return;

    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;

      setLoadingRecord(true);
      setLoadError(null);
      setNotFoundState(false);

      try {
        const detail = await getLostItem(itemId);
        if (!active) return;

        if (!detail) {
          setExisting(null);
          setNotFoundState(true);
          return;
        }

        const item = detail.item;
        setExisting(item);
        setKind(item.kind);
        setTitle(item.title);
        setCategory(item.category);
        setLocationText(item.location_text);
        setOccurredOn(item.occurred_on);
        setDescription(item.description);
        setExistingPhotoPath(item.photo_path);
        setExistingSignedUrl(item.signed_photo_url);
      } catch (err: unknown) {
        if (!active) return;
        const message =
          err instanceof CampusFindApiError
            ? err.message
            : "Unable to load this report for editing.";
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
  }, [mode, itemId, authLoading, profile, reloadNonce]);

  const clearLocalPhoto = () => {
    if (localPreviewUrl) {
      URL.revokeObjectURL(localPreviewUrl);
      objectUrlsRef.current = objectUrlsRef.current.filter(
        (u) => u !== localPreviewUrl
      );
      setLocalPreviewUrl(null);
    }
    setSelectedFile(null);
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    clearLocalPhoto();
    setFieldErrors((prev) => ({ ...prev, photo: undefined }));

    try {
      validatePhotoFile(file);
    } catch (err: unknown) {
      setFieldErrors((prev) => ({
        ...prev,
        photo:
          err instanceof CampusFindApiError
            ? err.message
            : "Select a valid JPEG, PNG, or WebP image under 5 MB.",
      }));
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    objectUrlsRef.current.push(previewUrl);
    setSelectedFile(file);
    setLocalPreviewUrl(previewUrl);
  };

  const handleRemovePhoto = () => {
    clearLocalPhoto();
    setExistingPhotoPath(null);
    setExistingSignedUrl(null);
    setFieldErrors((prev) => ({ ...prev, photo: undefined }));
  };

  const validateFields = (): Omit<LostItemInput, "photo_path"> | null => {
    const errors: FieldErrors = {};
    const trimmedTitle = title.trim();
    const trimmedLocation = locationText.trim();
    const trimmedDescription = description.trim();
    const trimmedDate = occurredOn.trim();
    const todayUtc = new Date().toISOString().slice(0, 10);

    if (trimmedTitle.length < CAMPUSFIND_LIMITS.titleMin) {
      errors.title = `Title must be at least ${CAMPUSFIND_LIMITS.titleMin} characters.`;
    } else if (trimmedTitle.length > CAMPUSFIND_LIMITS.titleMax) {
      errors.title = `Title cannot exceed ${CAMPUSFIND_LIMITS.titleMax} characters.`;
    }

    if (trimmedLocation.length < CAMPUSFIND_LIMITS.locationMin) {
      errors.location = "Enter where the item was lost or found.";
    } else if (trimmedLocation.length > CAMPUSFIND_LIMITS.locationMax) {
      errors.location = `Location cannot exceed ${CAMPUSFIND_LIMITS.locationMax} characters.`;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
      errors.occurredOn = "Select a valid date.";
    } else if (trimmedDate > todayUtc) {
      errors.occurredOn = "Date cannot be in the future.";
    }

    if (trimmedDescription.length < CAMPUSFIND_LIMITS.descriptionMin) {
      errors.description = "Provide identifying details about the item.";
    } else if (trimmedDescription.length > CAMPUSFIND_LIMITS.descriptionMax) {
      errors.description = `Details cannot exceed ${CAMPUSFIND_LIMITS.descriptionMax.toLocaleString()} characters.`;
    }

    if (selectedFile) {
      try {
        validatePhotoFile(selectedFile);
      } catch (err: unknown) {
        errors.photo =
          err instanceof CampusFindApiError
            ? err.message
            : "Invalid photo file.";
      }
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return null;
    }

    const baseInput: LostItemInput = {
      kind,
      title: trimmedTitle,
      category,
      description: trimmedDescription,
      location_text: trimmedLocation,
      occurred_on: trimmedDate,
      photo_path: existingPhotoPath,
    };

    try {
      validateLostItemInput(baseInput);
      return {
        kind,
        title: trimmedTitle,
        category,
        description: trimmedDescription,
        location_text: trimmedLocation,
        occurred_on: trimmedDate,
      };
    } catch (err: unknown) {
      setSubmitError(
        err instanceof CampusFindApiError
          ? err.message
          : "Please review the report details."
      );
      return null;
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    setSubmitError(null);
    const fields = validateFields();
    if (!fields) return;

    setIsSubmitting(true);
    let newlyUploadedPath: string | null = null;

    try {
      let nextPhotoPath = existingPhotoPath;
      if (selectedFile) {
        newlyUploadedPath = await uploadPhoto(selectedFile);
        nextPhotoPath = newlyUploadedPath;
      }

      const payload: LostItemInput = {
        ...fields,
        photo_path: nextPhotoPath,
      };

      const saved =
        mode === "edit" && itemId
          ? await updateLostItem(itemId, payload)
          : await createLostItem(payload);

      if (
        mode === "edit" &&
        existing?.photo_path &&
        existing.photo_path !== nextPhotoPath &&
        existing.reporter_id === profile?.id
      ) {
        void deleteUploadedPhoto(existing.photo_path).catch(() => {
          // Best-effort old photo cleanup
        });
      }

      toast.success(
        mode === "edit" ? "Report updated" : "CampusFind report posted"
      );
      router.push(`/campusfind/${saved.id}`);
    } catch (err: unknown) {
      if (newlyUploadedPath) {
        void deleteUploadedPhoto(newlyUploadedPath).catch(() => {
          // Clean up orphaned upload
        });
      }

      const message =
        err instanceof CampusFindApiError
          ? err.message
          : mode === "edit"
            ? "Unable to update report. Please try again."
            : "Unable to submit report. Please try again.";
      setSubmitError(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (authLoading || loadingRecord) {
    return <CampusFindEditorSkeleton />;
  }

  const backHref =
    mode === "edit" && itemId ? `/campusfind/${itemId}` : "/campusfind";

  if (mode === "edit" && loadError) {
    return (
      <div className="space-y-6">
        <Button asChild variant="ghost" className="h-11 gap-2 px-2">
          <Link href="/campusfind">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to CampusFind</span>
          </Link>
        </Button>
        <ErrorState
          title="Unable to load report"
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
          <Link href="/campusfind">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to CampusFind</span>
          </Link>
        </Button>
        <EmptyState
          icon={Compass}
          title="Report not found"
          description="This item report could not be found."
          actionLabel="Return to CampusFind"
          onAction={() => router.push("/campusfind")}
        />
      </div>
    );
  }

  if (mode === "edit" && existing && !canEditLostItem(profile, existing)) {
    return (
      <section
        className="max-w-2xl space-y-5 border-y border-border py-10"
        role="status"
      >
        <p className="eyebrow">Access control</p>
        <div className="flex items-center gap-2 text-destructive">
          <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
          <span className="mono-label text-[10px] text-destructive">
            Editing restricted
          </span>
        </div>
        <h1 className="page-title text-[30px]">You cannot edit this report.</h1>
        <p className="lede">
          Reporters can edit item details only while the report status is open.
          Administrators can edit any report.
        </p>
        <Button asChild variant="outline" className="h-11">
          <Link href={`/campusfind/${existing.id}`}>Back to report</Link>
        </Button>
      </section>
    );
  }

  const activePreviewUrl = localPreviewUrl ?? existingSignedUrl;
  const activePhotoLabel =
    selectedFile?.name ?? (existingPhotoPath ? "Current uploaded photo" : "");

  return (
    <div className="max-w-3xl space-y-8">
      <Button asChild variant="ghost" className="h-11 gap-2 px-2">
        <Link href={backHref}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>
            {mode === "edit" ? "Back to report" : "Back to CampusFind"}
          </span>
        </Link>
      </Button>

      <header className="space-y-2 border-b border-border pb-6">
        <p className="eyebrow">
          {mode === "edit" ? "Update item report" : "CampusFind report"}
        </p>
        <h1 className="page-title mt-3">
          {mode === "edit" ? "Edit item report." : "Report a lost or found item."}
        </h1>
        <p className="lede mt-2">
          {mode === "edit"
            ? "Update identifying details while the item remains open."
            : `Reporting as ${getProfileDisplayName(profile)}. Provide clear details without sharing sensitive personal data.`}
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

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="campusfind-kind">Report type</Label>
            <Select
              value={kind}
              onValueChange={(value) => setKind(value as LostItemKind)}
            >
              <SelectTrigger id="campusfind-kind" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LOST_ITEM_KINDS.map((item) => (
                  <SelectItem key={item} value={item}>
                    {LOST_ITEM_KIND_LABELS[item]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="campusfind-category">Category</Label>
            <Select
              value={category}
              onValueChange={(value) => setCategory(value as LostItemCategory)}
            >
              <SelectTrigger id="campusfind-category" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LOST_ITEM_CATEGORIES.map((item) => (
                  <SelectItem key={item} value={item}>
                    {LOST_ITEM_CATEGORY_LABELS[item]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="campusfind-title">Item title</Label>
            <span className="mono-label text-[10px]">
              {title.trim().length}/{CAMPUSFIND_LIMITS.titleMax}
            </span>
          </div>
          <Input
            id="campusfind-title"
            value={title}
            maxLength={CAMPUSFIND_LIMITS.titleMax}
            onChange={(event) => {
              setTitle(event.target.value);
              if (fieldErrors.title) {
                setFieldErrors((prev) => ({ ...prev, title: undefined }));
              }
            }}
            placeholder="Black laptop charger with Type-C cable"
            aria-invalid={Boolean(fieldErrors.title)}
            aria-describedby={
              fieldErrors.title
                ? "campusfind-title-hint campusfind-title-error"
                : "campusfind-title-hint"
            }
            className="h-11"
          />
          <p id="campusfind-title-hint" className="text-xs text-muted-foreground">
            Use {CAMPUSFIND_LIMITS.titleMin} to {CAMPUSFIND_LIMITS.titleMax}{" "}
            characters.
          </p>
          <FieldErrorMessage
            id="campusfind-title-error"
            message={fieldErrors.title}
          />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="campusfind-location">Campus location</Label>
            <Input
              id="campusfind-location"
              value={locationText}
              maxLength={CAMPUSFIND_LIMITS.locationMax}
              onChange={(event) => {
                setLocationText(event.target.value);
                if (fieldErrors.location) {
                  setFieldErrors((prev) => ({ ...prev, location: undefined }));
                }
              }}
              placeholder="Central Library Reading Room"
              aria-invalid={Boolean(fieldErrors.location)}
              aria-describedby={
                fieldErrors.location ? "campusfind-location-error" : undefined
              }
              className="h-11"
            />
            <FieldErrorMessage
              id="campusfind-location-error"
              message={fieldErrors.location}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="campusfind-occurred-on">Date lost or found</Label>
            <Input
              id="campusfind-occurred-on"
              type="date"
              max={maxDateUtc || undefined}
              value={occurredOn}
              onChange={(event) => {
                setOccurredOn(event.target.value);
                if (fieldErrors.occurredOn) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    occurredOn: undefined,
                  }));
                }
              }}
              aria-invalid={Boolean(fieldErrors.occurredOn)}
              aria-describedby={
                fieldErrors.occurredOn ? "campusfind-date-error" : undefined
              }
              className="h-11"
            />
            <FieldErrorMessage
              id="campusfind-date-error"
              message={fieldErrors.occurredOn}
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="campusfind-description">Details</Label>
            <span className="mono-label text-[10px]">
              {description.trim().length}/
              {CAMPUSFIND_LIMITS.descriptionMax.toLocaleString()}
            </span>
          </div>
          <Textarea
            id="campusfind-description"
            rows={5}
            value={description}
            maxLength={CAMPUSFIND_LIMITS.descriptionMax}
            onChange={(event) => {
              setDescription(event.target.value);
              if (fieldErrors.description) {
                setFieldErrors((prev) => ({ ...prev, description: undefined }));
              }
            }}
            placeholder="Color, brand, stickers, or where the item is currently held..."
            aria-invalid={Boolean(fieldErrors.description)}
            aria-describedby={
              fieldErrors.description
                ? "campusfind-description-error"
                : undefined
            }
            className="min-h-[140px]"
          />
          <FieldErrorMessage
            id="campusfind-description-error"
            message={fieldErrors.description}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="campusfind-photo" className="flex items-center gap-2">
            <ImagePlus
              className="size-4 text-accent-foreground"
              aria-hidden="true"
            />
            <span>
              Photo <span className="font-normal text-muted-foreground">(optional)</span>
            </span>
          </Label>

          <Input
            id="campusfind-photo"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            aria-invalid={Boolean(fieldErrors.photo)}
            aria-describedby={
              fieldErrors.photo
                ? "campusfind-photo-privacy campusfind-photo-error"
                : "campusfind-photo-privacy"
            }
            className="h-auto min-h-11 py-2"
          />

          <p
            id="campusfind-photo-privacy"
            className="text-xs text-muted-foreground"
          >
            Please don&apos;t upload photos of people. JPEG, PNG, or WebP up to 5 MB.
          </p>

          <FieldErrorMessage
            id="campusfind-photo-error"
            message={fieldErrors.photo}
          />

          {activePreviewUrl && (
            <div className="flex items-center gap-3 border border-border bg-card p-3">
              <div className="relative size-16 shrink-0 overflow-hidden bg-muted">
                <Image
                  src={activePreviewUrl}
                  alt={activePhotoLabel || "Selected item photo"}
                  fill
                  unoptimized
                  className="object-cover"
                />
              </div>
              <p className="min-w-0 flex-1 truncate text-sm text-foreground">
                {activePhotoLabel}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11 shrink-0"
                aria-label="Remove photo"
                onClick={handleRemovePhoto}
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>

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
                : "Submitting report..."
              : mode === "edit"
                ? "Save changes"
                : "Submit report"}
          </Button>
        </div>
      </form>
    </div>
  );
}
