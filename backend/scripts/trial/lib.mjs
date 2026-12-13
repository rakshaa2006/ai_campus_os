import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import {
  EMBEDDING_DIMENSIONS,
  MODELS,
  RATE_LIMIT,
  REFUSAL_TEXT,
  STRICT_SYSTEM_PROMPT,
} from "./config.mjs";

export function createGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "Missing GEMINI_API_KEY. Run with: node --env-file=.env.local scripts/trial/<script>.mjs"
    );
  }
  return new GoogleGenAI({ apiKey });
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function sha256(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

export function estimateTokens(text) {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmpPath, filePath);
}

function getRetryStatus(err) {
  const status = Number(err?.status ?? err?.statusCode ?? err?.code ?? 0);
  if (status === 429 || (status >= 500 && status < 600)) return status;
  const msg = String(err?.message ?? "");
  if (/\b429\b|RESOURCE_EXHAUSTED|Too Many Requests/i.test(msg)) return 429;
  if (/\b50[0234]\b|UNAVAILABLE|INTERNAL|ECONNRESET|ETIMEDOUT|fetch failed/i.test(msg)) {
    return 503;
  }
  return 0;
}

function parseSuggestedDelayMs(err) {
  const msg = String(err?.message ?? "");
  const secMatch = msg.match(/retry(?:Delay| in)\s*[:=]?\s*"?(\d+(?:\.\d+)?)\s*s/i);
  if (secMatch) {
    return Math.ceil(Number(secMatch[1]) * 1000) + 500;
  }
  return null;
}

function sanitizeErrorMessage(err) {
  const key = process.env.GEMINI_API_KEY?.trim();
  let msg = err instanceof Error ? err.message : String(err);
  if (key) {
    msg = msg.split(key).join("[REDACTED]");
  }
  return msg;
}

function isDailyQuotaExhausted(err, suggestedDelayMs) {
  const msg = String(err?.message ?? "");
  if (/GenerateRequestsPerDay|PerDayPerProject/i.test(msg)) return true;
  if (suggestedDelayMs !== null && suggestedDelayMs > 120_000) return true;
  return false;
}

export async function withRetry(fn, label) {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      const retryStatus = getRetryStatus(err);
      const suggestedDelayMs = parseSuggestedDelayMs(err);
      if (!retryStatus || isDailyQuotaExhausted(err, suggestedDelayMs) || attempt >= RATE_LIMIT.maxRetries) {
        throw new Error(`${label} failed: ${sanitizeErrorMessage(err)}`);
      }
      attempt++;
      const expDelay = Math.min(
        RATE_LIMIT.maxBackoffMs,
        RATE_LIMIT.initialBackoffMs * 2 ** (attempt - 1)
      );
      const jitter = Math.floor(Math.random() * 600);
      const waitMs = Math.max(expDelay + jitter, suggestedDelayMs ?? 0);
      console.warn(
        `[retry ${attempt}/${RATE_LIMIT.maxRetries}] ${label} hit ${retryStatus}; waiting ${(waitMs / 1000).toFixed(1)}s...`
      );
      await sleep(waitMs);
    }
  }
}

export async function embedTexts(ai, texts, label = "embed") {
  if (texts.length === 0) return [];
  const res = await withRetry(
    () =>
      ai.models.embedContent({
        model: MODELS.embedding,
        // Wrap each text as an explicit Content object so multimodal embedding
        // models (e.g. gemini-embedding-2) produce one embedding per item instead
        // of merging string arrays into a single Content.
        contents: texts.map((text) => ({ role: "user", parts: [{ text }] })),
        config: { outputDimensionality: EMBEDDING_DIMENSIONS },
      }),
    label
  );

  const embeddings = res.embeddings ?? [];
  if (embeddings.length !== texts.length) {
    throw new Error(
      `Expected ${texts.length} embeddings from ${MODELS.embedding}, got ${embeddings.length}`
    );
  }
  return embeddings.map((item) => item.values ?? []);
}

export function cosineSimilarity(a, b) {
  if (!a?.length || a.length !== b?.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function retrieveTopChunks(chunks, queryEmbedding, topK, threshold) {
  const scored = [];
  for (const chunk of chunks) {
    const score = cosineSimilarity(queryEmbedding, chunk.embedding);
    if (score >= threshold) {
      scored.push({ chunk, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

export function parseCitedIndices(answer, maxIndex) {
  const cited = new Set();
  for (const match of answer.matchAll(/\[([\d,\s]+)\]/g)) {
    for (const part of match[1].split(",")) {
      const num = Number(part.trim());
      if (Number.isInteger(num) && num >= 1 && num <= maxIndex) {
        cited.add(num);
      }
    }
  }
  return [...cited].sort((a, b) => a - b);
}

export async function answerQuestionWithExcerpts(ai, question, hits) {
  if (hits.length === 0) {
    return {
      answer: REFUSAL_TEXT,
      citedExcerpts: [],
      skippedGeneration: true,
    };
  }

  const numberedExcerpts = hits
    .map(({ chunk }, idx) => {
      const headingPart = chunk.heading ? ` | Heading: ${chunk.heading}` : "";
      return `[${idx + 1}] Document: ${chunk.document} | Page: ${chunk.page}${headingPart}\n${chunk.text}`;
    })
    .join("\n\n---\n\n");

  const prompt = `EXCERPTS:\n${numberedExcerpts}\n\nQUESTION:\n${question}`;

  const response = await withRetry(
    () =>
      ai.models.generateContent({
        model: MODELS.text,
        contents: prompt,
        config: {
          systemInstruction: STRICT_SYSTEM_PROMPT,
          temperature: 0.1,
        },
      }),
    "generateContent"
  );

  const answer = (response.text ?? "").trim() || REFUSAL_TEXT;
  const citedNumbers = parseCitedIndices(answer, hits.length);
  const citedExcerpts = citedNumbers.map((num) => ({
    index: num,
    ...hits[num - 1],
  }));

  return {
    answer,
    citedExcerpts,
    skippedGeneration: false,
  };
}

export function isHeadingLine(line) {
  const s = line.trim();
  if (s.length < 4 || s.length > 95) return false;
  if (/[.;?!]$/.test(s) && !/^\d+(?:\.\d+)*\./.test(s)) return false;
  if (/^(?:Page\s*\d+|VTU,\s*Belagavi\s*-?\s*\d+\s*-?)$/i.test(s)) return false;

  // Common academic regulation / syllabus / policy heading patterns
  if (/^(?:21|22|25)OB\s*\d+(?:\.\d+)*[:.]?\s+\S+/i.test(s)) return true;
  if (/^(?:Module|MODULE|Unit|UNIT|Chapter|CHAPTER|Section|SECTION)[-\s]+\d+/i.test(s)) {
    return true;
  }
  if (/^\d+(?:\.\d+){0,2}\.?\s+[A-Z][A-Za-z0-9\s,&/()-]{3,}$/.test(s)) return true;
  if (/^[A-Z][A-Z0-9\s,&/():-]{5,}$/.test(s) && /[A-Z]{3,}/.test(s)) return true;
  return false;
}

export function parseCsv(rawText) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText[i];
    if (inQuotes) {
      if (ch === '"' && rawText[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }

  if (rows.length < 2) return [];
  const headers = rows[0];
  return rows.slice(1).map((cols) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? "";
    });
    return obj;
  });
}
