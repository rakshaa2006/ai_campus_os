export function toFriendlyAuthError(
  error: { message?: string } | null | undefined,
  fallback: string
): string {
  const msg = (error?.message ?? "").toLowerCase();
  if (!msg) return fallback;
  if (msg.includes("already registered") || msg.includes("already exists")) {
    return "An account with this email already exists.";
  }
  if (msg.includes("rate limit") || msg.includes("too many")) {
    return "Too many attempts. Please wait a minute and try again.";
  }
  if (msg.includes("different from the old") || msg.includes("same password")) {
    return "Choose a new password that is different from your current one.";
  }
  if (msg.includes("password")) {
    return "Password must meet the minimum length and security requirements.";
  }
  if (
    msg.includes("email") &&
    (msg.includes("invalid") || msg.includes("validate") || msg.includes("format"))
  ) {
    return "Please enter a valid email address.";
  }
  if (
    msg.includes("expired") ||
    msg.includes("invalid") ||
    msg.includes("session") ||
    msg.includes("token")
  ) {
    return "Your session or link is invalid or has expired. Please try again.";
  }
  if (msg.includes("fetch") || msg.includes("network")) {
    return "Unable to reach the server. Check your connection and try again.";
  }
  return fallback;
}

export function toFriendlyProfileError(
  error: { message?: string; code?: string } | null | undefined,
  fallback: string
): string {
  const msg = (error?.message ?? "").toLowerCase();
  const code = (error?.code ?? "").toUpperCase();
  if (
    code === "42501" ||
    msg.includes("permission") ||
    msg.includes("policy") ||
    msg.includes("only an admin") ||
    msg.includes("last remaining")
  ) {
    return "You do not have permission to complete this change.";
  }
  if (
    code === "23514" ||
    code === "22001" ||
    msg.includes("check constraint") ||
    msg.includes("value too long")
  ) {
    return "Please enter values within the allowed character limits.";
  }
  if (code === "57014" || msg.includes("timeout")) {
    return "The request took too long. Please try again.";
  }
  if (msg.includes("fetch") || msg.includes("network")) {
    return "Unable to reach the server. Check your connection and try again.";
  }
  return fallback;
}
