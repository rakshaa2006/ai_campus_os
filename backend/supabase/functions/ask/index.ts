import {
  LIMITS,
  REFUSAL_TEXT,
  RETRIEVAL_CONFIG,
} from "../_shared/config.ts";
import { embedTexts, generateGroundedText } from "../_shared/gemini.ts";
import {
  AppError,
  handlePreflight,
  isValidUuid,
  jsonResponse,
  readJsonBody,
  resolveCors,
  toErrorResponse,
} from "../_shared/http.ts";
import { verifyActiveUser } from "../_shared/supabase.ts";

interface MatchedChunkRow {
  chunk_id: string;
  version_id: string;
  document_id: string;
  document_title: string;
  version_label: string;
  page_number: number;
  heading: string;
  content: string;
  similarity: number;
}

interface ValidatedSource {
  chunkId: string;
  versionId: string;
  documentId: string;
  documentTitle: string;
  versionLabel: string;
  pageNumber: number;
  heading: string;
  content: string;
  rank: number;
  similarity: number;
}

function extractCitedTokens(answer: string): {
  validIndices: number[];
  hasInvalidCitation: boolean;
} {
  // Scan all bracket groups containing digits/commas/spaces, e.g. [1], [1, 2], [99]
  const validIndices: number[] = [];
  const seen = new Set<number>();
  let hasInvalidCitation = false;

  for (const match of answer.matchAll(/\[([^\]]+)\]/g)) {
    const inner = match[1].trim();
    if (!/^[\d,\s]+$/.test(inner)) continue;

    for (const part of inner.split(",")) {
      const token = part.trim();
      if (!token) continue;
      const num = Number(token);
      if (!Number.isInteger(num) || num < 1) {
        hasInvalidCitation = true;
        continue;
      }
      if (!seen.has(num)) {
        seen.add(num);
        validIndices.push(num);
      }
    }
  }

  return { validIndices, hasInvalidCitation };
}

function validateModelAnswer(
  rawAnswer: string,
  matches: MatchedChunkRow[]
): {
  content: string;
  answerStatus: "answered" | "not_found";
  sources: ValidatedSource[];
} {
  const trimmed = rawAnswer.trim();
  if (
    !trimmed ||
    trimmed === REFUSAL_TEXT ||
    trimmed.startsWith(REFUSAL_TEXT)
  ) {
    return {
      content: REFUSAL_TEXT,
      answerStatus: "not_found",
      sources: [],
    };
  }

  const { validIndices, hasInvalidCitation } = extractCitedTokens(trimmed);
  if (
    hasInvalidCitation ||
    validIndices.length === 0 ||
    validIndices.some((idx) => idx < 1 || idx > matches.length)
  ) {
    return {
      content: REFUSAL_TEXT,
      answerStatus: "not_found",
      sources: [],
    };
  }

  const sources: ValidatedSource[] = [];
  const seenChunkIds = new Set<string>();

  for (const citationNum of validIndices) {
    const row = matches[citationNum - 1];
    if (!row || seenChunkIds.has(row.chunk_id)) continue;
    seenChunkIds.add(row.chunk_id);
    sources.push({
      chunkId: row.chunk_id,
      versionId: row.version_id,
      documentId: row.document_id,
      documentTitle: row.document_title,
      versionLabel: row.version_label,
      pageNumber: row.page_number,
      heading: row.heading ?? "",
      content: row.content,
      rank: citationNum,
      similarity: Number(Number(row.similarity).toFixed(4)),
    });
  }

  if (sources.length === 0) {
    return {
      content: REFUSAL_TEXT,
      answerStatus: "not_found",
      sources: [],
    };
  }

  return {
    content: trimmed,
    answerStatus: "answered",
    sources,
  };
}

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  const cors = resolveCors(req);
  if (!cors.allowed) {
    return jsonResponse({ error: "Origin not allowed." }, 403, cors.headers);
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405, cors.headers);
  }

  let userId = "";
  let quotaDay = "";
  let quotaCharged = false;
  let serviceClientRef: Awaited<ReturnType<typeof verifyActiveUser>>["serviceClient"] | null =
    null;

  try {
    const ctx = await verifyActiveUser(req);
    userId = ctx.userId;
    serviceClientRef = ctx.serviceClient;

    const body = await readJsonBody<{
      session_id?: unknown;
      question?: unknown;
    }>(req);

    const question =
      typeof body?.question === "string" ? body.question.trim() : "";
    if (!question || question.length > LIMITS.maxQuestionLength) {
      throw new AppError(
        `Enter a question between 1 and ${LIMITS.maxQuestionLength} characters.`,
        400
      );
    }

    let existingSession: {
      id: string;
      title: string;
      created_at: string;
      updated_at: string;
    } | null = null;

    if (body?.session_id !== undefined && body?.session_id !== null) {
      if (!isValidUuid(body.session_id)) {
        throw new AppError("Invalid session_id.", 400);
      }

      const { data: foundSession, error: sessionErr } = await ctx.serviceClient
        .from("chat_sessions")
        .select("id, user_id, title, created_at, updated_at")
        .eq("id", body.session_id.trim())
        .eq("user_id", ctx.userId)
        .maybeSingle();

      if (sessionErr || !foundSession) {
        throw new AppError("Chat session not found.", 404);
      }
      existingSession = {
        id: foundSession.id,
        title: foundSession.title,
        created_at: foundSession.created_at,
        updated_at: foundSession.updated_at,
      };
    }

    // Atomically check and increment daily question limit in ai_usage
    const todayUtc = new Date().toISOString().slice(0, 10);
    quotaDay = todayUtc;
    const { data: quotaRows, error: quotaErr } = await ctx.serviceClient.rpc(
      "consume_ai_quota",
      {
        p_user_id: ctx.userId,
        p_day: todayUtc,
        p_limit: LIMITS.dailyQuestionLimit,
      }
    );

    const quota = (Array.isArray(quotaRows) ? quotaRows[0] : quotaRows) as
      | { allowed?: boolean; question_count?: number }
      | null
      | undefined;

    if (quotaErr || !quota) {
      throw new AppError("Unable to verify daily usage limit.", 500);
    }

    const nextCount = Number(quota.question_count ?? 0);
    if (!quota.allowed) {
      throw new AppError(
        `You have reached your daily limit of ${LIMITS.dailyQuestionLimit} questions. Please try again tomorrow.`,
        429,
        {
          answerStatus: "rate_limited",
          usage: {
            used: nextCount,
            limit: LIMITS.dailyQuestionLimit,
            remaining: 0,
          },
        }
      );
    }
    quotaCharged = true;

    // Embed the question and call SECURITY INVOKER match_chunks with the caller's JWT
    const [queryEmbedding] = await embedTexts([question]);

    const { data: matchedRows, error: matchErr } = await ctx.userClient.rpc(
      "match_chunks",
      {
        query_embedding: JSON.stringify(queryEmbedding),
        k: RETRIEVAL_CONFIG.topK,
        threshold: RETRIEVAL_CONFIG.similarityThreshold,
      }
    );

    if (matchErr) {
      throw new AppError(
        "Unable to search approved documents right now.",
        500
      );
    }

    const matches = (matchedRows ?? []) as MatchedChunkRow[];
    let finalResult: {
      content: string;
      answerStatus: "answered" | "not_found";
      sources: ValidatedSource[];
    };

    if (matches.length === 0) {
      // Nothing above similarity threshold -> refuse WITHOUT calling the text model
      finalResult = {
        content: REFUSAL_TEXT,
        answerStatus: "not_found",
        sources: [],
      };
    } else {
      const numberedExcerpts = matches
        .map((m, idx) => {
          const headingPart = m.heading ? ` | Heading: ${m.heading}` : "";
          return `[${idx + 1}] Document: ${m.document_title} | Version: ${m.version_label} | Page: ${m.page_number}${headingPart}\n${m.content}`;
        })
        .join("\n\n---\n\n");

      const prompt = `EXCERPTS:\n${numberedExcerpts}\n\nQUESTION:\n${question}`;
      const rawAnswer = await generateGroundedText(prompt);
      finalResult = validateModelAnswer(rawAnswer, matches);
    }

    // Persist session, messages, and validated sources via service credential
    let session = existingSession;
    if (!session) {
      const { data: createdSession, error: createSessionErr } =
        await ctx.serviceClient
          .from("chat_sessions")
          .insert({
            user_id: ctx.userId,
            title: question.slice(0, 120),
          })
          .select("id, title, created_at, updated_at")
          .single();

      if (createSessionErr || !createdSession) {
        throw new AppError("Unable to save chat session.", 500);
      }
      session = createdSession;
    }

    const { data: userMessage, error: userMsgErr } = await ctx.serviceClient
      .from("chat_messages")
      .insert({
        session_id: session.id,
        user_id: ctx.userId,
        role: "user",
        content: question,
        answer_status: null,
      })
      .select("id, session_id, role, content, answer_status, created_at")
      .single();

    if (userMsgErr || !userMessage) {
      throw new AppError("Unable to store your question.", 500);
    }

    const { data: assistantMessage, error: assistantMsgErr } =
      await ctx.serviceClient
        .from("chat_messages")
        .insert({
          session_id: session.id,
          user_id: ctx.userId,
          role: "assistant",
          content: finalResult.content,
          answer_status: finalResult.answerStatus,
        })
        .select("id, session_id, role, content, answer_status, created_at")
        .single();

    if (assistantMsgErr || !assistantMessage) {
      throw new AppError("Unable to store the assistant response.", 500);
    }

    if (finalResult.sources.length > 0) {
      const sourceRows = finalResult.sources.map((src) => ({
        message_id: assistantMessage.id,
        chunk_id: src.chunkId,
        version_id: src.versionId,
        rank: src.rank,
        similarity: src.similarity,
      }));

      const { error: sourcesInsertErr } = await ctx.serviceClient
        .from("message_sources")
        .insert(sourceRows);

      if (sourcesInsertErr) {
        throw new AppError("Unable to store answer source citations.", 500);
      }
    }

    console.info("ask complete", {
      userId,
      sessionId: session.id,
      answerStatus: finalResult.answerStatus,
      retrievedCount: matches.length,
      sourceCount: finalResult.sources.length,
    });

    return jsonResponse(
      {
        session: {
          ...session,
          updated_at: assistantMessage.created_at,
        },
        userMessage,
        assistantMessage,
        sources: finalResult.sources,
        usage: {
          used: nextCount,
          limit: LIMITS.dailyQuestionLimit,
          remaining: Math.max(0, LIMITS.dailyQuestionLimit - nextCount),
        },
      },
      200,
      cors.headers
    );
  } catch (err) {
    if (quotaCharged && serviceClientRef && userId && quotaDay) {
      try {
        await serviceClientRef.rpc("refund_ai_quota", {
          p_user_id: userId,
          p_day: quotaDay,
        });
      } catch {
        // Best-effort rollback so failed requests do not penalize quota
      }
    }
    const status = err instanceof AppError ? err.status : 500;
    console.error("ask failed", { userId, status });
    return toErrorResponse(
      err,
      cors.headers,
      "Campus Intelligence could not answer right now."
    );
  }
});
