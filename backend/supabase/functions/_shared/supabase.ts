import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { ENV_KEYS, getRequiredEnv } from "./config.ts";
import { AppError } from "./http.ts";

export type UserRole = "student" | "faculty" | "admin";

export interface VerifiedUserContext {
  userId: string;
  role: UserRole;
  jwt: string;
  userClient: SupabaseClient;
  serviceClient: SupabaseClient;
}

export async function verifyActiveUser(
  req: Request
): Promise<VerifiedUserContext> {
  const authHeader = req.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const jwt = match?.[1]?.trim();

  if (!jwt) {
    throw new AppError("Authentication required.", 401);
  }

  const supabaseUrl = getRequiredEnv(ENV_KEYS.supabaseUrl);
  const anonKey = getRequiredEnv(ENV_KEYS.supabaseAnonKey);
  const serviceRoleKey = getRequiredEnv(ENV_KEYS.supabaseServiceRoleKey);

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const {
    data: { user },
    error: userError,
  } = await userClient.auth.getUser(jwt);

  if (userError || !user) {
    throw new AppError("Your session has expired. Please sign in again.", 401);
  }

  const { data: profile, error: profileError } = await userClient
    .from("profiles")
    .select("id, role, status")
    .eq("id", user.id)
    .single();

  if (profileError || !profile) {
    throw new AppError("Unable to verify your campus account.", 403);
  }

  if (profile.status !== "active") {
    throw new AppError("Your account is not active.", 403);
  }

  const role = profile.role as UserRole;
  if (role !== "student" && role !== "faculty" && role !== "admin") {
    throw new AppError("Invalid account role.", 403);
  }

  return {
    userId: user.id,
    role,
    jwt,
    userClient,
    serviceClient,
  };
}

export async function requireActiveAdmin(
  req: Request
): Promise<VerifiedUserContext> {
  const ctx = await verifyActiveUser(req);
  if (ctx.role !== "admin") {
    throw new AppError("Administrator permissions are required.", 403);
  }
  return ctx;
}
