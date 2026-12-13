"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CircleAlert } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import {
  REQUEST_CATEGORY_LABELS,
  REQUEST_PRIORITY_LABELS,
} from "@/components/modules/request-shared";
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
import { Textarea } from "@/components/ui/textarea";
import {
  createRequest,
  RequestApiError,
  validateCreateRequestInput,
} from "@/lib/api/requests";
import {
  REQUEST_CATEGORIES,
  REQUEST_LIMITS,
  REQUEST_PRIORITIES,
  type CreateRequestInput,
  type RequestCategory,
  type RequestPriority,
} from "@/types/request";
import { getProfileDisplayName } from "@/types/profile";

interface FieldErrors {
  title?: string;
  description?: string;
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

export default function RequestCreateForm() {
  const router = useRouter();
  const { profile } = useAuth();

  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState<RequestCategory>("it");
  const [priority, setPriority] = React.useState<RequestPriority>("normal");
  const [description, setDescription] = React.useState("");

  const [fieldErrors, setFieldErrors] = React.useState<FieldErrors>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const validateFields = (): CreateRequestInput | null => {
    const errors: FieldErrors = {};
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();

    if (trimmedTitle.length < REQUEST_LIMITS.titleMin) {
      errors.title = `Title must be at least ${REQUEST_LIMITS.titleMin} characters.`;
    } else if (trimmedTitle.length > REQUEST_LIMITS.titleMax) {
      errors.title = `Title cannot exceed ${REQUEST_LIMITS.titleMax} characters.`;
    }

    if (trimmedDescription.length < REQUEST_LIMITS.descriptionMin) {
      errors.description = "Include a description of the issue or request.";
    } else if (trimmedDescription.length > REQUEST_LIMITS.descriptionMax) {
      errors.description = `Description cannot exceed ${REQUEST_LIMITS.descriptionMax.toLocaleString()} characters.`;
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      return null;
    }

    const input: CreateRequestInput = {
      title: trimmedTitle,
      description: trimmedDescription,
      category,
      priority,
    };

    try {
      validateCreateRequestInput(input);
      return input;
    } catch (err: unknown) {
      setSubmitError(
        err instanceof RequestApiError
          ? err.message
          : "Please review your request fields."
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
      const created = await createRequest(input);
      toast.success(`Submitted ${created.reference_number}`);
      router.push(`/requests/${created.id}`);
    } catch (err: unknown) {
      const message =
        err instanceof RequestApiError
          ? err.message
          : "Unable to submit request. Please try again.";
      setSubmitError(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-8">
      <Button asChild variant="ghost" className="h-11 gap-2 px-2">
        <Link href="/requests">
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>Back to requests</span>
        </Link>
      </Button>

      <header className="space-y-2 border-b border-border pb-6">
        <p className="eyebrow">Campus services</p>
        <h1 className="page-title mt-3">Submit a service request.</h1>
        <p className="lede mt-2">
          Submitted under {getProfileDisplayName(profile)}. A unique reference
          number will be generated automatically and cannot be edited afterward.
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
            <Label htmlFor="request-title">Request title</Label>
            <span className="mono-label text-[10px]">
              {title.trim().length}/{REQUEST_LIMITS.titleMax}
            </span>
          </div>
          <Input
            id="request-title"
            value={title}
            maxLength={REQUEST_LIMITS.titleMax}
            onChange={(event) => {
              setTitle(event.target.value);
              if (fieldErrors.title) {
                setFieldErrors((prev) => ({ ...prev, title: undefined }));
              }
            }}
            placeholder="Classroom projector HDMI port not responding in Room B-204"
            aria-invalid={Boolean(fieldErrors.title)}
            aria-describedby={
              fieldErrors.title
                ? "request-title-hint request-title-error"
                : "request-title-hint"
            }
            className="h-11"
          />
          <p id="request-title-hint" className="text-xs text-muted-foreground">
            Use {REQUEST_LIMITS.titleMin} to {REQUEST_LIMITS.titleMax} characters.
          </p>
          <FieldErrorMessage
            id="request-title-error"
            message={fieldErrors.title}
          />
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="request-category">Category</Label>
            <Select
              value={category}
              onValueChange={(value) => setCategory(value as RequestCategory)}
            >
              <SelectTrigger id="request-category" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REQUEST_CATEGORIES.map((item) => (
                  <SelectItem key={item} value={item}>
                    {REQUEST_CATEGORY_LABELS[item]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="request-priority">Priority</Label>
            <Select
              value={priority}
              onValueChange={(value) => setPriority(value as RequestPriority)}
            >
              <SelectTrigger id="request-priority" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REQUEST_PRIORITIES.map((item) => (
                  <SelectItem key={item} value={item}>
                    {REQUEST_PRIORITY_LABELS[item]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="request-description">Details</Label>
            <span className="mono-label text-[10px]">
              {description.trim().length}/
              {REQUEST_LIMITS.descriptionMax.toLocaleString()}
            </span>
          </div>
          <Textarea
            id="request-description"
            rows={7}
            value={description}
            maxLength={REQUEST_LIMITS.descriptionMax}
            onChange={(event) => {
              setDescription(event.target.value);
              if (fieldErrors.description) {
                setFieldErrors((prev) => ({ ...prev, description: undefined }));
              }
            }}
            placeholder="Include building, room or equipment ID, and steps to reproduce or inspect..."
            aria-invalid={Boolean(fieldErrors.description)}
            aria-describedby={
              fieldErrors.description
                ? "request-description-hint request-description-error"
                : "request-description-hint"
            }
            className="min-h-[160px]"
          />
          <p
            id="request-description-hint"
            className="text-xs text-muted-foreground"
          >
            You can add follow-up comments after submission, though original
            ticket fields are locked.
          </p>
          <FieldErrorMessage
            id="request-description-error"
            message={fieldErrors.description}
          />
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
              href="/requests"
              aria-disabled={isSubmitting}
              onClick={(event) => {
                if (isSubmitting) event.preventDefault();
              }}
            >
              Cancel
            </Link>
          </Button>
          <Button type="submit" className="h-11" disabled={isSubmitting}>
            {isSubmitting ? "Submitting..." : "Submit request"}
          </Button>
        </div>
      </form>
    </div>
  );
}
