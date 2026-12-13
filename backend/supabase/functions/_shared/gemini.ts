import {
  AI_MODELS,
  ENV_KEYS,
  getOptionalEnv,
  getRequiredEnv,
  RATE_LIMIT_CONFIG,
  REFUSAL_TEXT,
  STRICT_SYSTEM_PROMPT,
} from "./config.ts";
import { AppError } from "./http.ts";

const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function sanitizeSecretText(message: string): string {
  let clean = message;
  for (const keyName of [
    ENV_KEYS.geminiApiKey,
    ENV_KEYS.supabaseServiceRoleKey,
    ENV_KEYS.supabaseAnonKey,
  ]) {
    const val = getOptionalEnv(keyName);
    if (val) clean = clean.split(val).join("[REDACTED]");
  }
  return clean;
}

class GeminiHttpError extends Error {
  readonly httpStatus: number;
  readonly retryDelayMs: number | null;
  readonly isDailyQuota: boolean;

  constructor(
    message: string,
    httpStatus: number,
    retryDelayMs: number | null,
    isDailyQuota: boolean
  ) {
    super(message);
    this.httpStatus = httpStatus;
    this.retryDelayMs = retryDelayMs;
    this.isDailyQuota = isDailyQuota;
  }
}

function parseRetryDelayMs(bodyText: string, headers: Headers): number | null {
  const retryAfter = headers.get("retry-after");
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (Number.isFinite(secs) && secs >= 0) {
      return Math.ceil(secs * 1000) + 500;
    }
  }
  const match = bodyText.match(
    /retry(?:Delay| in)\s*[:=]?\s*"?(\d+(?:\.\d+)?)\s*s/i
  );
  if (match) {
    return Math.ceil(Number(match[1]) * 1000) + 500;
  }
  return null;
}

function toFriendlyAiError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof GeminiHttpError) {
    if (err.httpStatus === 429) {
      return new AppError(
        "The AI service is temporarily busy. Please wait a moment and try again.",
        503
      );
    }
    if (err.httpStatus === 401 || err.httpStatus === 403) {
      return new AppError(
        "The AI service could not be authorized right now.",
        502
      );
    }
    return new AppError(
      "The AI service could not complete this request right now.",
      502
    );
  }
  return new AppError(
    "The AI service could not complete this request right now.",
    502
  );
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

async function withBackoffRetry<T>(fn: () => Promise<T>): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      const retryable =
        err instanceof GeminiHttpError
          ? isRetryableStatus(err.httpStatus) && !err.isDailyQuota
          : err instanceof TypeError;

      if (!retryable || attempt >= RATE_LIMIT_CONFIG.maxRetries) {
        throw toFriendlyAiError(err);
      }

      attempt++;
      const exp = Math.min(
        RATE_LIMIT_CONFIG.maxBackoffMs,
        RATE_LIMIT_CONFIG.initialBackoffMs * 2 ** (attempt - 1)
      );
      const jitter = Math.floor(Math.random() * 500);
      const suggested =
        err instanceof GeminiHttpError ? err.retryDelayMs ?? 0 : 0;
      await sleep(Math.max(exp + jitter, suggested));
    }
  }
}

async function callGeminiJson<T>(path: string, body: unknown): Promise<T> {
  const apiKey = getRequiredEnv(ENV_KEYS.geminiApiKey);
  const res = await fetch(`${GEMINI_BASE_URL}/${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const rawBody = sanitizeSecretText(await res.text().catch(() => ""));
    const retryDelayMs = parseRetryDelayMs(rawBody, res.headers);
    const isDailyQuota =
      /GenerateRequestsPerDay|PerDayPerProject/i.test(rawBody) ||
      (retryDelayMs !== null && retryDelayMs > 120_000);
    throw new GeminiHttpError(
      `Gemini status ${res.status}`,
      res.status,
      retryDelayMs,
      isDailyQuota
    );
  }

  return (await res.json()) as T;
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const vectors: number[][] = [];

  for (let i = 0; i < texts.length; i += RATE_LIMIT_CONFIG.embedBatchSize) {
    const batch = texts.slice(i, i + RATE_LIMIT_CONFIG.embedBatchSize);

    const data = await withBackoffRetry(() =>
      callGeminiJson<{ embeddings?: Array<{ values?: number[] }> }>(
        `models/${AI_MODELS.embedding}:batchEmbedContents`,
        {
          requests: batch.map((text) => ({
            model: `models/${AI_MODELS.embedding}`,
            content: { role: "user", parts: [{ text }] },
            outputDimensionality: AI_MODELS.embeddingDimensions,
          })),
        }
      )
    );

    const embeddings = data.embeddings ?? [];
    if (embeddings.length !== batch.length) {
      throw new AppError(
        "Embedding service returned an unexpected number of vectors.",
        502
      );
    }

    for (const item of embeddings) {
      if (
        !Array.isArray(item.values) ||
        item.values.length !== AI_MODELS.embeddingDimensions
      ) {
        throw new AppError(
          "Embedding service returned an invalid vector dimension.",
          502
        );
      }
      vectors.push(item.values);
    }

    if (i + RATE_LIMIT_CONFIG.embedBatchSize < texts.length) {
      await sleep(RATE_LIMIT_CONFIG.embedDelayMs);
    }
  }

  return vectors;
}

export async function generateGroundedText(prompt: string): Promise<string> {
  const data = await withBackoffRetry(() =>
    callGeminiJson<{
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    }>(`models/${AI_MODELS.text}:generateContent`, {
      systemInstruction: { parts: [{ text: STRICT_SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.1 },
    })
  );

  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .map((p) => (typeof p.text === "string" ? p.text : ""))
    .join("")
    .trim();

  return text || REFUSAL_TEXT;
}
