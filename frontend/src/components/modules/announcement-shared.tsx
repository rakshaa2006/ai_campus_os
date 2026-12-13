import { AlertTriangle, Pin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type {
  Announcement,
  AnnouncementAudienceType,
  AnnouncementCategory,
} from "@/types/announcement";
import type { Profile, UserRole } from "@/types/profile";

export const ANNOUNCEMENT_CATEGORY_LABELS: Record<AnnouncementCategory, string> = {
  academic: "Academic",
  campus: "Campus",
  administrative: "Administrative",
  safety: "Safety",
};

export const ANNOUNCEMENT_AUDIENCE_LABELS: Record<AnnouncementAudienceType, string> = {
  all: "All campus",
  department: "Specific department",
  year: "Specific study year",
};

export function canCreateAnnouncement(role: UserRole | undefined): boolean {
  return role === "faculty" || role === "admin";
}

export function canModifyAnnouncement(
  profile: Pick<Profile, "id" | "role"> | null | undefined,
  announcement: Pick<Announcement, "author_id">
): boolean {
  if (!profile) return false;
  if (profile.role === "admin") return true;
  return profile.role === "faculty" && profile.id === announcement.author_id;
}

export function formatAnnouncementAudience(
  announcement: Pick<
    Announcement,
    "audience_type" | "target_department" | "target_study_year"
  >
): string {
  if (announcement.audience_type === "department") {
    return announcement.target_department
      ? `Dept: ${announcement.target_department}`
      : "Department";
  }
  if (announcement.audience_type === "year") {
    return announcement.target_study_year
      ? `Year ${announcement.target_study_year}`
      : "Study year";
  }
  return "All campus";
}

export function formatAnnouncementDate(
  isoString: string,
  options?: { includeTime?: boolean }
): string {
  const timestamp = Date.parse(isoString);
  if (Number.isNaN(timestamp)) return "";

  const formatter = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(options?.includeTime
      ? { hour: "numeric", minute: "2-digit" }
      : {}),
  });

  return formatter.format(timestamp);
}

export function summarizeAnnouncementBody(body: string): string {
  return body.replace(/\s+/g, " ").trim();
}

export function AnnouncementStatusBadges({
  announcement,
  showReadStatus = false,
}: {
  announcement: Pick<
    Announcement,
    "category" | "is_pinned" | "is_urgent" | "is_read"
  >;
  showReadStatus?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant="outline" className="rounded-[4px]">
        {ANNOUNCEMENT_CATEGORY_LABELS[announcement.category]}
      </Badge>

      {announcement.is_urgent && (
        <Badge variant="destructive" className="rounded-[4px]">
          <AlertTriangle aria-hidden="true" />
          Urgent
        </Badge>
      )}

      {announcement.is_pinned && (
        <Badge variant="accent" className="rounded-[4px]">
          <Pin aria-hidden="true" />
          Pinned
        </Badge>
      )}

      {!announcement.is_read ? (
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-accent-foreground">
          <span
            className="size-2 rounded-full bg-accent-foreground"
            aria-hidden="true"
          />
          Unread
        </span>
      ) : (
        showReadStatus && (
          <span className="mono-label text-[10px]">Read</span>
        )
      )}
    </div>
  );
}
