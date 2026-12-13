import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Eye,
  Flag,
  Wrench,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type {
  AssignableStaffMember,
  RequestCategory,
  RequestPriority,
  RequestStatus,
} from "@/types/request";

export const REQUEST_CATEGORY_LABELS: Record<RequestCategory, string> = {
  it: "IT Support",
  facilities: "Facilities",
  academic: "Academic",
  hostel: "Hostel",
  other: "Other",
};

export const REQUEST_PRIORITY_LABELS: Record<RequestPriority, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
};

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  submitted: "Submitted",
  in_review: "In review",
  in_progress: "In progress",
  resolved: "Resolved",
};

export function formatRequestDate(
  isoString: string,
  options?: { includeTime?: boolean }
): string {
  const ms = Date.parse(isoString);
  if (Number.isNaN(ms)) return "";

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(options?.includeTime ? { hour: "numeric", minute: "2-digit" } : {}),
  }).format(ms);
}

export function getStaffDisplayName(member: AssignableStaffMember): string {
  const trimmed = member.full_name.trim();
  if (trimmed) return trimmed;
  return member.email.split("@")[0] || member.email;
}

export function RequestStatusBadge({ status }: { status: RequestStatus }) {
  switch (status) {
    case "submitted":
      return (
        <Badge variant="outline" className="rounded-[4px]">
          <Clock3 aria-hidden="true" />
          {REQUEST_STATUS_LABELS[status]}
        </Badge>
      );
    case "in_review":
      return (
        <Badge variant="secondary" className="rounded-[4px]">
          <Eye aria-hidden="true" />
          {REQUEST_STATUS_LABELS[status]}
        </Badge>
      );
    case "in_progress":
      return (
        <Badge variant="accent" className="rounded-[4px]">
          <Wrench aria-hidden="true" />
          {REQUEST_STATUS_LABELS[status]}
        </Badge>
      );
    case "resolved":
      return (
        <Badge
          variant="outline"
          className="rounded-[4px] border-success/40 bg-success/10 text-success"
        >
          <CheckCircle2 aria-hidden="true" />
          {REQUEST_STATUS_LABELS[status]}
        </Badge>
      );
  }
}

export function RequestPriorityBadge({
  priority,
}: {
  priority: RequestPriority;
}) {
  if (priority === "high") {
    return (
      <Badge variant="destructive" className="rounded-[4px]">
        <AlertTriangle aria-hidden="true" />
        High priority
      </Badge>
    );
  }

  return (
    <Badge variant="outline" className="rounded-[4px]">
      <Flag aria-hidden="true" />
      {REQUEST_PRIORITY_LABELS[priority]} priority
    </Badge>
  );
}
