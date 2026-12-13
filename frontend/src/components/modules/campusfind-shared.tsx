import { Ban, CheckCircle2, Clock3, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type {
  ClaimStatus,
  ItemClaimRecord,
  LostItemCategory,
  LostItemKind,
  LostItemRecord,
  LostItemStatus,
} from "@/types/campusfind";
import type { Profile } from "@/types/profile";

export const LOST_ITEM_KIND_LABELS: Record<LostItemKind, string> = {
  lost: "Lost",
  found: "Found",
};

export const LOST_ITEM_CATEGORY_LABELS: Record<LostItemCategory, string> = {
  electronics: "Electronics",
  id_cards: "ID Cards",
  books: "Books",
  clothing: "Clothing",
  keys: "Keys",
  other: "Other",
};

export const LOST_ITEM_STATUS_LABELS: Record<LostItemStatus, string> = {
  open: "Open",
  claim_pending: "Claim pending",
  returned: "Returned",
  removed: "Removed",
};

export const CLAIM_STATUS_LABELS: Record<ClaimStatus, string> = {
  pending: "Pending review",
  approved: "Approved",
  rejected: "Rejected",
};

export function canEditLostItem(
  profile: Pick<Profile, "id" | "role"> | null | undefined,
  item: Pick<LostItemRecord, "reporter_id" | "status">
): boolean {
  if (!profile) return false;
  if (profile.role === "admin") return true;
  return item.status === "open" && item.reporter_id === profile.id;
}

export function canMarkItemReturned(
  profile: Pick<Profile, "id" | "role"> | null | undefined,
  item: Pick<LostItemRecord, "reporter_id" | "status">
): boolean {
  if (!profile) return false;
  if (item.status === "returned" || item.status === "removed") return false;
  return profile.role === "admin" || item.reporter_id === profile.id;
}

export function canClaimLostItem(
  profile: Pick<Profile, "id"> | null | undefined,
  item: Pick<LostItemRecord, "reporter_id" | "status">
): boolean {
  if (!profile) return false;
  return item.status === "open" && item.reporter_id !== profile.id;
}

export function canDecideClaim(
  profile: Pick<Profile, "id" | "role"> | null | undefined,
  item: Pick<LostItemRecord, "reporter_id">,
  claim: Pick<ItemClaimRecord, "status">
): boolean {
  if (!profile || claim.status !== "pending") return false;
  return profile.role === "admin" || item.reporter_id === profile.id;
}

export function formatCampusFindDate(
  isoOrDateString: string,
  options?: { includeTime?: boolean }
): string {
  const normalized =
    /^\d{4}-\d{2}-\d{2}$/.test(isoOrDateString)
      ? `${isoOrDateString}T00:00:00Z`
      : isoOrDateString;
  const ms = Date.parse(normalized);
  if (Number.isNaN(ms)) return "";

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(options?.includeTime
      ? { hour: "numeric", minute: "2-digit" }
      : { timeZone: /^\d{4}-\d{2}-\d{2}$/.test(isoOrDateString) ? "UTC" : undefined }),
  }).format(ms);
}

export function LostItemStatusBadge({
  status,
  showDot = true,
}: {
  status: LostItemStatus;
  showDot?: boolean;
}) {
  switch (status) {
    case "open":
      return (
        <Badge variant="outline" className="rounded-[4px]">
          {showDot && (
            <span
              className="size-1.5 rounded-full bg-info"
              aria-hidden="true"
            />
          )}
          <Search aria-hidden="true" />
          {LOST_ITEM_STATUS_LABELS[status]}
        </Badge>
      );
    case "claim_pending":
      return (
        <Badge
          variant="outline"
          className="rounded-[4px] border-warning/45 bg-warning/10 text-warning"
        >
          {showDot && (
            <span
              className="size-1.5 rounded-full bg-warning"
              aria-hidden="true"
            />
          )}
          <Clock3 aria-hidden="true" />
          {LOST_ITEM_STATUS_LABELS[status]}
        </Badge>
      );
    case "returned":
      return (
        <Badge
          variant="outline"
          className="rounded-[4px] border-success/45 bg-success/10 text-success"
        >
          {showDot && (
            <span
              className="size-1.5 rounded-full bg-success"
              aria-hidden="true"
            />
          )}
          <CheckCircle2 aria-hidden="true" />
          {LOST_ITEM_STATUS_LABELS[status]}
        </Badge>
      );
    case "removed":
      return (
        <Badge variant="destructive" className="rounded-[4px]">
          {showDot && (
            <span
              className="size-1.5 rounded-full bg-destructive"
              aria-hidden="true"
            />
          )}
          <Ban aria-hidden="true" />
          {LOST_ITEM_STATUS_LABELS[status]}
        </Badge>
      );
  }
}

export function ClaimStatusBadge({ status }: { status: ClaimStatus }) {
  switch (status) {
    case "pending":
      return (
        <Badge
          variant="outline"
          className="rounded-[4px] border-warning/45 bg-warning/10 text-warning"
        >
          <Clock3 aria-hidden="true" />
          {CLAIM_STATUS_LABELS[status]}
        </Badge>
      );
    case "approved":
      return (
        <Badge
          variant="outline"
          className="rounded-[4px] border-success/45 bg-success/10 text-success"
        >
          <CheckCircle2 aria-hidden="true" />
          {CLAIM_STATUS_LABELS[status]}
        </Badge>
      );
    case "rejected":
      return (
        <Badge variant="destructive" className="rounded-[4px]">
          <Ban aria-hidden="true" />
          {CLAIM_STATUS_LABELS[status]}
        </Badge>
      );
  }
}
