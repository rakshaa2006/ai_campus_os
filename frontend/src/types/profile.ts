export type UserRole = "student" | "faculty" | "admin";

export type AccountStatus = "active" | "suspended" | "invited";

/**
 * Mirrors `public.profiles` in Supabase Postgres.
 */
export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  status: AccountStatus;
  department: string | null;
  study_year: number | null;
  created_at: string;
  updated_at: string;
}

export function getProfileDisplayName(
  profile: Pick<Profile, "full_name" | "email"> | null
): string {
  if (!profile) return "Campus member";
  const trimmed = profile.full_name.trim();
  if (trimmed) return trimmed;
  return profile.email.split("@")[0] || profile.email;
}

export function getProfileInitials(
  profile: Pick<Profile, "full_name" | "email"> | null
): string {
  const name = getProfileDisplayName(profile);
  const parts = name.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "AC";
}
