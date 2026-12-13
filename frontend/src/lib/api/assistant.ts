import { supabase } from "@/lib/supabase";
import type {
  AnswerFeedbackState,
  AskAssistantResponse,
  AssistantMessageRecord,
  AssistantSessionRecord,
  AssistantSource,
} from "@/types/assistant";

const SESSION_COLUMNS = "id, title, created_at, updated_at";
const MESSAGE_COLUMNS =
  "id, session_id, role, content, answer_status, created_at";
const SOURCE_COLUMNS = "id, message_id, chunk_id, version_id, rank, similarity";
const FEEDBACK_COLUMNS = "message_id, helpful, comment";

export const MAX_QUESTION_LENGTH = 500;

export class AssistantApiError extends Error {
  readonly isRateLimited: boolean;

  constructor(message: string, options: { isRateLimited?: boolean } = {}) {
    super(message);
    this.name = "AssistantApiError";
    this.isRateLimited = Boolean(options.isRateLimited);
  }
}

function toFriendlyError(error: unknown, fallback: string): AssistantApiError {
  if (error instanceof AssistantApiError) return error;
  const msg = String(
    (error as { message?: string } | null)?.message ?? ""
  ).toLowerCase();

  if (msg.includes("permission denied") || msg.includes("row-level security")) {
    return new AssistantApiError(
      "You do not have permission to access this conversation."
    );
  }
  if (msg.includes("failed to fetch") || msg.includes("network")) {
    return new AssistantApiError(
      "Unable to reach Campus Intelligence. Check your connection and try again."
    );
  }
  return new AssistantApiError(fallback);
}

function getAskEndpoint(): { url: string; anonKey: string } {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, "");
  const anonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  )?.trim();

  if (!base || !anonKey) {
    throw new AssistantApiError("Supabase client configuration is missing.");
  }
  return { url: `${base}/functions/v1/ask`, anonKey };
}

async function getSessionAuth(): Promise<{ token: string; userId: string }> {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session?.access_token || !session.user?.id) {
    throw new AssistantApiError("Your session has expired. Please sign in again.");
  }
  return { token: session.access_token, userId: session.user.id };
}

export async function listSessions(
  limit = 20
): Promise<AssistantSessionRecord[]> {
  const { data, error } = await supabase
    .from("chat_sessions")
    .select(SESSION_COLUMNS)
    .order("updated_at", { ascending: false })
    .order("id", { ascending: true })
    .range(0, Math.max(0, limit - 1));

  if (error) {
    throw toFriendlyError(error, "Unable to load recent conversations.");
  }

  return (data ?? []) as AssistantSessionRecord[];
}

export async function getSessionMessages(
  sessionId: string
): Promise<AssistantMessageRecord[]> {
  const { data: msgRows, error: msgErr } = await supabase
    .from("chat_messages")
    .select(MESSAGE_COLUMNS)
    .eq("session_id", sessionId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .range(0, 199);

  if (msgErr) {
    throw toFriendlyError(msgErr, "Unable to load conversation messages.");
  }

  const messages = (msgRows ?? []) as Array<
    Omit<AssistantMessageRecord, "sources" | "feedback">
  >;
  const assistantIds = messages
    .filter((m) => m.role === "assistant")
    .map((m) => m.id);

  if (assistantIds.length === 0) {
    return messages.map((m) => ({ ...m, sources: [], feedback: null }));
  }

  const [sourcesRes, feedbackRes] = await Promise.all([
    supabase
      .from("message_sources")
      .select(SOURCE_COLUMNS)
      .in("message_id", assistantIds)
      .order("rank", { ascending: true }),
    supabase
      .from("answer_feedback")
      .select(FEEDBACK_COLUMNS)
      .in("message_id", assistantIds),
  ]);

  if (sourcesRes.error) {
    throw toFriendlyError(sourcesRes.error, "Unable to load answer sources.");
  }
  if (feedbackRes.error) {
    throw toFriendlyError(feedbackRes.error, "Unable to load feedback.");
  }

  const rawSources = (sourcesRes.data ?? []) as Array<{
    id: string;
    message_id: string;
    chunk_id: string;
    version_id: string;
    rank: number;
    similarity: number;
  }>;

  const chunkIds = [...new Set(rawSources.map((s) => s.chunk_id))];
  const versionIds = [...new Set(rawSources.map((s) => s.version_id))];

  const [chunksRes, versionsRes] = await Promise.all([
    chunkIds.length > 0
      ? supabase
          .from("document_chunks")
          .select("id, page_number, heading, content")
          .in("id", chunkIds)
      : Promise.resolve({ data: [], error: null }),
    versionIds.length > 0
      ? supabase
          .from("document_versions")
          .select("id, version_label, document_id, documents(title)")
          .in("id", versionIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (chunksRes.error) {
    throw toFriendlyError(chunksRes.error, "Unable to load cited excerpts.");
  }
  if (versionsRes.error) {
    throw toFriendlyError(
      versionsRes.error,
      "Unable to load cited document versions."
    );
  }

  const chunkMap = new Map<
    string,
    { page_number: number; heading: string; content: string }
  >();
  for (const row of (chunksRes.data ?? []) as Array<{
    id: string;
    page_number: number;
    heading: string;
    content: string;
  }>) {
    chunkMap.set(row.id, row);
  }

  const versionMap = new Map<
    string,
    { version_label: string; document_id: string; document_title: string }
  >();
  for (const row of (versionsRes.data ?? []) as Array<{
    id: string;
    version_label: string;
    document_id: string;
    documents?: { title?: string } | Array<{ title?: string }> | null;
  }>) {
    const docRel = Array.isArray(row.documents)
      ? row.documents[0]
      : row.documents;
    versionMap.set(row.id, {
      version_label: row.version_label,
      document_id: row.document_id,
      document_title: docRel?.title ?? "Approved campus document",
    });
  }

  const sourcesByMsg = new Map<string, AssistantSource[]>();
  for (const src of rawSources) {
    const chunk = chunkMap.get(src.chunk_id);
    const ver = versionMap.get(src.version_id);
    const list = sourcesByMsg.get(src.message_id) ?? [];
    list.push({
      id: src.id,
      chunkId: src.chunk_id,
      versionId: src.version_id,
      documentId: ver?.document_id ?? "",
      documentTitle: ver?.document_title ?? "Superseded / archived source",
      versionLabel: ver?.version_label ?? "archived",
      pageNumber: chunk?.page_number ?? 1,
      heading: chunk?.heading ?? "",
      content:
        chunk?.content ??
        "This document version has been archived and its excerpt is no longer active.",
      rank: src.rank,
      similarity: src.similarity,
    });
    sourcesByMsg.set(src.message_id, list);
  }

  const feedbackByMsg = new Map<string, AnswerFeedbackState>();
  for (const fb of (feedbackRes.data ?? []) as Array<{
    message_id: string;
    helpful: boolean;
    comment: string | null;
  }>) {
    feedbackByMsg.set(fb.message_id, {
      helpful: fb.helpful,
      comment: fb.comment,
    });
  }

  return messages.map((m) => ({
    ...m,
    sources: sourcesByMsg.get(m.id) ?? [],
    feedback: feedbackByMsg.get(m.id) ?? null,
  }));
}

export async function askAssistant(
  question: string,
  sessionId?: string | null
): Promise<AskAssistantResponse> {
  const trimmed = question.trim();
  if (!trimmed || trimmed.length > MAX_QUESTION_LENGTH) {
    throw new AssistantApiError(
      `Enter a question between 1 and ${MAX_QUESTION_LENGTH} characters.`
    );
  }

  const { token } = await getSessionAuth();
  const { url, anonKey } = getAskEndpoint();

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      apikey: anonKey,
    },
    body: JSON.stringify({
      question: trimmed,
      session_id: sessionId ?? undefined,
    }),
  });

  const payload = (await res.json().catch(() => null)) as {
    session?: AssistantSessionRecord;
    userMessage?: Omit<AssistantMessageRecord, "sources" | "feedback">;
    assistantMessage?: Omit<AssistantMessageRecord, "sources" | "feedback">;
    sources?: AssistantSource[];
    usage?: { used: number; limit: number; remaining: number };
    answerStatus?: string;
    error?: string;
  } | null;

  if (payload?.answerStatus === "rate_limited") {
    throw new AssistantApiError(
      payload?.error ||
        "You have reached today's question limit. Please try again tomorrow.",
      { isRateLimited: true }
    );
  }

  if (!res.ok || !payload?.session || !payload?.userMessage || !payload?.assistantMessage) {
    throw new AssistantApiError(
      payload?.error || "Unable to get an answer from Campus Intelligence."
    );
  }

  return {
    session: payload.session,
    userMessage: {
      ...payload.userMessage,
      sources: [],
      feedback: null,
    },
    assistantMessage: {
      ...payload.assistantMessage,
      sources: Array.isArray(payload.sources) ? payload.sources : [],
      feedback: null,
    },
    usage: payload.usage,
  };
}

export async function submitAnswerFeedback(
  messageId: string,
  helpful: boolean,
  comment?: string
): Promise<AnswerFeedbackState> {
  const { userId } = await getSessionAuth();
  const cleanComment = comment?.trim().slice(0, 300) || null;

  const { error } = await supabase.from("answer_feedback").upsert(
    {
      message_id: messageId,
      user_id: userId,
      helpful,
      comment: cleanComment,
    },
    { onConflict: "message_id,user_id" }
  );

  if (error) {
    throw toFriendlyError(error, "Unable to save feedback right now.");
  }

  return { helpful, comment: cleanComment };
}

export async function getApprovedDocumentsCount(): Promise<number> {
  const { count, error } = await supabase
    .from("document_versions")
    .select("id", { count: "exact", head: true })
    .eq("status", "approved");

  if (error) return 0;
  return count ?? 0;
}

export async function getTodayUsageStatus(): Promise<{
  used: number;
  limit: number;
  remaining: number;
}> {
  const limit = 30;
  const todayUtc = new Date().toISOString().slice(0, 10);
  const { data, error } = await supabase
    .from("ai_usage")
    .select("question_count")
    .eq("day", todayUtc)
    .maybeSingle();

  if (error) {
    return { used: 0, limit, remaining: limit };
  }
  const used = Number(data?.question_count ?? 0);
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
  };
}
