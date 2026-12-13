"use client";

import * as React from "react";
import { CircleAlert, Flag } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  ModerationApiError,
  reportTarget,
  validateReportReason,
} from "@/lib/api/moderation";
import { REPORT_LIMITS, type ReportTargetType } from "@/types/moderation";

interface ReportContentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetType: ReportTargetType;
  targetId: string;
  targetTitle: string;
}

export function ReportContentDialog({
  open,
  onOpenChange,
  targetType,
  targetId,
  targetTitle,
}: ReportContentDialogProps) {
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const errorId = React.useId();
  const helperId = React.useId();

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (submitting) return;
    if (!nextOpen) {
      setReason("");
      setError(null);
    }
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const check = validateReportReason(reason);
    if (!check.valid) {
      setError(check.error ?? "Please enter a valid reason.");
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      await reportTarget({
        target_type: targetType,
        target_id: targetId,
        reason: check.reason,
      });
      setReason("");
      setError(null);
      onOpenChange(false);
      toast.success("Report submitted for administrator review");
    } catch (err: unknown) {
      const message =
        err instanceof ModerationApiError
          ? err.message
          : "Unable to submit report right now.";
      setError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  const kindLabel =
    targetType === "announcement" ? "announcement" : "CampusFind post";

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Flag className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>Report {kindLabel}</span>
          </DialogTitle>
          <DialogDescription>
            Tell campus administrators why &ldquo;{targetTitle}&rdquo; should be
            reviewed. You can report each item once.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="moderation-report-reason">Reason</Label>
            <Textarea
              id="moderation-report-reason"
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                if (error) setError(null);
              }}
              placeholder="Describe inaccurate details, spam, or policy concerns..."
              rows={4}
              maxLength={REPORT_LIMITS.reasonMax}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${errorId} ${helperId}` : helperId}
            />
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span id={helperId}>
                Maximum {REPORT_LIMITS.reasonMax} characters.
              </span>
              <span className="mono-data text-[10px]">
                {reason.trim().length}/{REPORT_LIMITS.reasonMax}
              </span>
            </div>
            {error && (
              <div
                id={errorId}
                role="alert"
                className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/8 p-3 text-sm text-destructive"
              >
                <CircleAlert
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{error}</span>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={submitting}
              onClick={() => handleDialogOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" className="h-11" disabled={submitting}>
              {submitting ? "Submitting..." : "Submit report"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
