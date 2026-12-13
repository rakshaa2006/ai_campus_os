import { ENV_KEYS, getOptionalEnv } from "./config.ts";

export class AppError extends Error {
  readonly status: number;
  readonly publicMessage: string;
  readonly extra?: Record<string, unknown>;

  constructor(
    publicMessage: string,
    status = 500,
    extra?: Record<string, unknown>
  ) {
    super(publicMessage);
    this.name = "AppError";
    this.status = status;
    this.publicMessage = publicMessage;
    this.extra = extra;
  }
}

export interface CorsResolution {
  allowed: boolean;
  headers: Record<string, string>;
}

const DEFAULT_DEV_ORIGINS = ["http://localhost:3000"];

function parseAllowedOrigins(): string[] {
  const configured = [
    getOptionalEnv(ENV_KEYS.appOrigin),
    getOptionalEnv(ENV_KEYS.allowedOrigin),
  ]
    .filter((value): value is string => Boolean(value))
    .join(",");
  if (!configured) return DEFAULT_DEV_ORIGINS;
  const list = Array.from(
    new Set(
      configured
        .split(",")
        .map((item) => item.trim().replace(/\/+$/, ""))
        .filter(Boolean)
    )
  );
  return list.length > 0 ? list : DEFAULT_DEV_ORIGINS;
}

export function resolveCors(req: Request): CorsResolution {
  const allowedOrigins = parseAllowedOrigins();
  const originHeader = req.headers.get("origin")?.trim().replace(/\/+$/, "");

  const baseHeaders: Record<string, string> = {
    Vary: "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
  };

  if (!originHeader) {
    return { allowed: true, headers: baseHeaders };
  }

  if (!allowedOrigins.includes(originHeader)) {
    return { allowed: false, headers: baseHeaders };
  }

  return {
    allowed: true,
    headers: {
      ...baseHeaders,
      "Access-Control-Allow-Origin": originHeader,
    },
  };
}

export function jsonResponse(
  payload: unknown,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export function handlePreflight(req: Request): Response | null {
  const cors = resolveCors(req);
  if (req.method === "OPTIONS") {
    if (!cors.allowed) {
      return jsonResponse({ error: "Origin not allowed." }, 403, cors.headers);
    }
    return new Response(null, { status: 204, headers: cors.headers });
  }
  return null;
}

export function toErrorResponse(
  err: unknown,
  corsHeaders: Record<string, string>,
  fallbackMessage: string
): Response {
  if (err instanceof AppError) {
    return jsonResponse(
      { error: err.publicMessage, ...(err.extra ?? {}) },
      err.status,
      corsHeaders
    );
  }
  return jsonResponse({ error: fallbackMessage }, 500, corsHeaders);
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value.trim());
}

export async function readJsonBody<T>(
  req: Request,
  maxBytes = 16_384
): Promise<T | null> {
  const declaredLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new AppError("Request payload is too large.", 413);
  }

  let raw = "";
  try {
    raw = await req.text();
  } catch {
    return null;
  }

  if (new TextEncoder().encode(raw).byteLength > maxBytes) {
    throw new AppError("Request payload is too large.", 413);
  }

  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
