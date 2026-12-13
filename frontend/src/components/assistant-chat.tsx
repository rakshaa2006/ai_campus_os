"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Check,
  Clock,
  Copy,
  MessageSquarePlus,
  Send,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import PromptComposer from "@/components/ui/prompt-composer";
import {
  askAssistant,
  AssistantApiError,
  getApprovedDocumentsCount,
  getSessionMessages,
  getTodayUsageStatus,
  listSessions,
  MAX_QUESTION_LENGTH,
  submitAnswerFeedback,
} from "@/lib/api/assistant";
import type {
  AssistantMessageRecord,
  AssistantSessionRecord,
  AssistantSource,
} from "@/types/assistant";

type ChatStatus = "idle" | "thinking" | "error" | "rate_limited";

const SUGGESTED_QUESTIONS = [
  "What is the minimum attendance required per course?",
  "What are the passing marks for CIE and SEE?",
  "What does the hostel policy say about visiting hours and curfew?",
  "What is the library overdue fine and lost book replacement rule?",
];

function buildSourceHref(source: AssistantSource): string {
  if (!source.documentId) return "/assistant";
  const params = new URLSearchParams({
    page: String(source.pageNumber),
    chunk: source.chunkId,
  });
  return `/documents/${source.documentId}?${params.toString()}`;
}

function CitationList({ sources }: { sources: AssistantSource[] }) {
  if (sources.length === 0) return null;

  return (
    <ol className="mt-3 flex flex-wrap gap-2" aria-label="Answer citations">
      {sources.map((source) => {
        const label = source.heading
          ? `Page ${source.pageNumber} · ${source.heading}`
          : `Page ${source.pageNumber}`;
        const href = buildSourceHref(source);
        const content = (
          <>
            <span className="flex size-5 shrink-0 items-center justify-center border border-border font-mono text-[10px]">
              {source.rank}
            </span>
            <span className="min-w-0">
              <span className="block max-w-57.5 truncate font-semibold text-foreground">
                {source.documentTitle}
              </span>
              <span className="block truncate text-muted-foreground">
                {label}
              </span>
            </span>
            <Badge
              variant="outline"
              className="shrink-0 rounded-[4px] text-[10px]"
            >
              {source.versionLabel}
            </Badge>
          </>
        );

        return (
          <li
            key={`${source.chunkId}-${source.rank}`}
            className="min-w-0 max-w-full"
          >
            {source.documentId ? (
              <Link
                href={href}
                className="inline-flex min-h-11 max-w-full min-w-0 items-center gap-2 border border-border bg-background px-3 py-2 text-left text-xs hover:border-accent-foreground/40 focus-visible:outline-2 focus-visible:outline-ring"
              >
                {content}
              </Link>
            ) : (
              <div className="inline-flex min-h-11 max-w-full min-w-0 items-center gap-2 border border-border bg-background px-3 py-2 text-left text-xs opacity-75">
                {content}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function SourcesContent({
  sources,
  title,
}: {
  sources: AssistantSource[];
  title: string;
}) {
  return (
    <div className="space-y-4">
      <div>
        <p className="eyebrow">Question</p>
        <p className="mt-1 text-sm font-semibold leading-snug">{title}</p>
      </div>
      {sources.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          This answer has no matching approved source.
        </p>
      ) : (
        <ol className="space-y-4">
          {sources.map((source) => (
            <li
              key={`${source.chunkId}-${source.rank}`}
              className="border-t border-border pt-4"
            >
              <div className="flex items-start gap-2">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center border border-border font-mono text-[10px]">
                  {source.rank}
                </span>
                <div className="min-w-0 space-y-2">
                  {source.documentId ? (
                    <Link
                      href={buildSourceHref(source)}
                      className="block text-sm font-semibold leading-snug underline-offset-4 hover:underline"
                    >
                      {source.documentTitle}
                    </Link>
                  ) : (
                    <p className="text-sm font-semibold leading-snug">
                      {source.documentTitle}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Page {source.pageNumber}
                    {source.heading ? ` · ${source.heading}` : ""}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="outline" className="rounded-[4px] text-[10px]">
                      {source.versionLabel}
                    </Badge>
                    <Badge variant="outline" className="rounded-[4px] text-[10px]">
                      Match {Math.round(source.similarity * 100)}%
                    </Badge>
                  </div>
                  <p className="border-l-2 border-border pl-2.5 text-xs leading-relaxed text-muted-foreground">
                    {source.content}
                  </p>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const tokenRegex =
    /(\*\*[^*\n]+?\*\*|`[^`\n]+?`|\*[^\s*\n][^*\n]*?\*)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong key={`md-${keyIdx++}`} className="font-semibold text-foreground">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={`md-${keyIdx++}`}
          className="rounded bg-muted px-1 py-0.5 font-mono text-[13px]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else {
      parts.push(<em key={`md-${keyIdx++}`}>{token.slice(1, -1)}</em>);
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function FormattedAnswerText({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const blocks: Array<
    | { kind: "paragraph"; lines: string[] }
    | { kind: "ul"; items: string[] }
    | { kind: "ol"; items: string[] }
  > = [];
  let startNewBlock = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      startNewBlock = true;
      continue;
    }
    const bulletMatch = trimmed.match(/^[-*]\s+(.*)$/);
    if (bulletMatch) {
      const prev = blocks[blocks.length - 1];
      if (!startNewBlock && prev && prev.kind === "ul") {
        prev.items.push(bulletMatch[1]);
      } else {
        blocks.push({ kind: "ul", items: [bulletMatch[1]] });
      }
      startNewBlock = false;
      continue;
    }
    const orderedMatch = trimmed.match(/^\d+\.\s+(.*)$/);
    if (orderedMatch) {
      const prev = blocks[blocks.length - 1];
      if (!startNewBlock && prev && prev.kind === "ol") {
        prev.items.push(orderedMatch[1]);
      } else {
        blocks.push({ kind: "ol", items: [orderedMatch[1]] });
      }
      startNewBlock = false;
      continue;
    }
    const prev = blocks[blocks.length - 1];
    if (!startNewBlock && prev && prev.kind === "paragraph") {
      prev.lines.push(trimmed);
    } else {
      blocks.push({ kind: "paragraph", lines: [trimmed] });
    }
    startNewBlock = false;
  }

  if (blocks.length === 0) {
    return (
      <p className="wrap-break-word whitespace-pre-wrap text-sm leading-7 text-foreground">
        {content}
      </p>
    );
  }

  return (
    <div className="space-y-2.5 wrap-break-word text-sm leading-7 text-foreground">
      {blocks.map((block, idx) => {
        if (block.kind === "ul") {
          return (
            <ul key={`blk-${idx}`} className="list-disc space-y-1 pl-5">
              {block.items.map((item, i) => (
                <li key={`li-${i}`}>{renderInlineMarkdown(item)}</li>
              ))}
            </ul>
          );
        }
        if (block.kind === "ol") {
          return (
            <ol key={`blk-${idx}`} className="list-decimal space-y-1 pl-5">
              {block.items.map((item, i) => (
                <li key={`li-${i}`}>{renderInlineMarkdown(item)}</li>
              ))}
            </ol>
          );
        }
        return (
          <p key={`blk-${idx}`}>
            {block.lines.map((line, i) => (
              <React.Fragment key={`ln-${i}`}>
                {i > 0 && <br />}
                {renderInlineMarkdown(line)}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

export default function AssistantChat() {
  const { profile, loading: authLoading } = useAuth();

  const [messages, setMessages] = React.useState<AssistantMessageRecord[]>([]);
  const [sessions, setSessions] = React.useState<AssistantSessionRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = React.useState(true);
  const [loadingMessages, setLoadingMessages] = React.useState(false);

  const [activeSessionId, setActiveSessionId] = React.useState<string | null>(
    null
  );
  const [selectedAnswerId, setSelectedAnswerId] = React.useState<string | null>(
    null
  );
  const [status, setStatus] = React.useState<ChatStatus>("idle");
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [lastQuestion, setLastQuestion] = React.useState("");
  const [sourcesOpen, setSourcesOpen] = React.useState(false);
  const [approvedDocCount, setApprovedDocCount] = React.useState<number | null>(
    null
  );
  const [remainingQuestions, setRemainingQuestions] = React.useState<number | null>(
    null
  );

  const optimisticSeqRef = React.useRef(0);
  const submitRef = React.useRef<
    ((questionText: string, appendOptimisticUserMessage: boolean) => Promise<void>) | null
  >(null);
  const initialQueryHandledRef = React.useRef(false);

  React.useEffect(() => {
    if (authLoading || !profile) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;
      setLoadingHistory(true);
      try {
        const [loadedSessions, count, usage] = await Promise.all([
          listSessions(20),
          getApprovedDocumentsCount(),
          getTodayUsageStatus(),
        ]);
        if (!active) return;
        setSessions(loadedSessions);
        setApprovedDocCount(count);
        setRemainingQuestions(usage.remaining);
      } catch {
        if (!active) return;
        setSessions([]);
      } finally {
        if (active) setLoadingHistory(false);
      }
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [authLoading, profile]);

  const selectedAnswer = messages.find(
    (message) =>
      message.id === selectedAnswerId && message.role === "assistant"
  );
  const selectedSources = selectedAnswer?.sources ?? [];
  const selectedAnswerIndex = messages.findIndex(
    (message) => message.id === selectedAnswerId
  );
  const selectedTitle =
    selectedAnswerIndex > 0
      ? messages[selectedAnswerIndex - 1]?.content ?? "Sources for this answer"
      : "Sources for this answer";

  const submitQuestion = async (
    questionText: string,
    appendOptimisticUserMessage: boolean
  ) => {
    const trimmed = questionText.trim();
    if (!trimmed || status === "thinking") return;
    if (trimmed.length > MAX_QUESTION_LENGTH) {
      toast.error(
        `Questions must be ${MAX_QUESTION_LENGTH} characters or fewer.`
      );
      return;
    }

    optimisticSeqRef.current += 1;
    const tempUserId = `pending-${optimisticSeqRef.current}`;
    if (appendOptimisticUserMessage) {
      const optimisticUser: AssistantMessageRecord = {
        id: tempUserId,
        session_id: activeSessionId ?? "pending",
        role: "user",
        content: trimmed,
        answer_status: null,
        sources: [],
        feedback: null,
        created_at: "",
      };
      setMessages((current) => [
        ...current.filter((m) => !m.id.startsWith("pending-")),
        optimisticUser,
      ]);
    }

    setLastQuestion(trimmed);
    setStatus("thinking");
    setErrorMessage(null);

    try {
      const res = await askAssistant(trimmed, activeSessionId);
      setActiveSessionId(res.session.id);
      setMessages((current) => {
        const withoutPending = current.filter(
          (m) => !m.id.startsWith("pending-")
        );
        return [...withoutPending, res.userMessage, res.assistantMessage];
      });
      setSelectedAnswerId(res.assistantMessage.id);
      setSessions((current) => {
        const filtered = current.filter((s) => s.id !== res.session.id);
        return [res.session, ...filtered];
      });
      if (res.usage) {
        setRemainingQuestions(res.usage.remaining);
      }
      setStatus("idle");
    } catch (err) {
      if (err instanceof AssistantApiError && err.isRateLimited) {
        setMessages((current) =>
          current.filter((m) => !m.id.startsWith("pending-"))
        );
        setErrorMessage(err.message);
        setStatus("rate_limited");
        return;
      }

      const msg =
        err instanceof AssistantApiError
          ? err.message
          : "Campus Intelligence could not answer right now.";
      setErrorMessage(msg);
      setStatus("error");
    }
  };

  const sendQuestion = (question: string) => {
    void submitQuestion(question, true);
  };

  React.useEffect(() => {
    submitRef.current = submitQuestion;
  });

  React.useEffect(() => {
    if (authLoading || !profile || initialQueryHandledRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const initialQ = params.get("q")?.trim();
    initialQueryHandledRef.current = true;
    if (!initialQ) return;

    window.history.replaceState(null, "", "/assistant");
    const timer = window.setTimeout(() => {
      void submitRef.current?.(initialQ, true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [authLoading, profile]);

  const retryLastQuestion = () => {
    if (!lastQuestion) return;
    void submitQuestion(lastQuestion, false);
  };

  const startNewChat = () => {
    setMessages([]);
    setActiveSessionId(null);
    setSelectedAnswerId(null);
    setStatus("idle");
    setErrorMessage(null);
    setLastQuestion("");
  };

  const openSession = async (session: AssistantSessionRecord) => {
    if (status === "thinking") return;
    setActiveSessionId(session.id);
    setLoadingMessages(true);
    setErrorMessage(null);
    setStatus("idle");

    try {
      const loaded = await getSessionMessages(session.id);
      setMessages(loaded);
      const lastAssistant = [...loaded]
        .reverse()
        .find((m) => m.role === "assistant");
      setSelectedAnswerId(lastAssistant?.id ?? null);
    } catch (err) {
      toast.error(
        err instanceof AssistantApiError
          ? err.message
          : "Unable to open this conversation."
      );
    } finally {
      setLoadingMessages(false);
    }
  };

  const handleFeedback = async (messageId: string, helpful: boolean) => {
    const existing = messages.find((m) => m.id === messageId);
    if (!existing) return;
    const prevFeedback = existing.feedback;

    setMessages((current) =>
      current.map((m) =>
        m.id === messageId
          ? { ...m, feedback: { helpful, comment: m.feedback?.comment ?? null } }
          : m
      )
    );

    try {
      const saved = await submitAnswerFeedback(
        messageId,
        helpful,
        prevFeedback?.comment ?? undefined
      );
      setMessages((current) =>
        current.map((m) => (m.id === messageId ? { ...m, feedback: saved } : m))
      );
      toast.success(helpful ? "Marked helpful" : "Marked not helpful");
    } catch (err) {
      setMessages((current) =>
        current.map((m) =>
          m.id === messageId ? { ...m, feedback: prevFeedback } : m
        )
      );
      toast.error(
        err instanceof AssistantApiError
          ? err.message
          : "Unable to save feedback."
      );
    }
  };

  const copyAnswer = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      toast.success("Answer copied");
    } catch {
      toast.error("Unable to copy this answer in the current browser");
    }
  };

  return (
    <div className="assistant-chat-shell space-y-4">
      <header className="assistant-chat-heading flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1.5">
          <p className="eyebrow">Campus Intelligence</p>
          <h1 className="page-title mt-4">Campus assistant.</h1>
        </div>
        <span className="assistant-status">
          <span />{" "}
          {approvedDocCount === null
            ? "Approved sources"
            : `${approvedDocCount} approved ${approvedDocCount === 1 ? "source" : "sources"}`}
          {remainingQuestions !== null && ` · ${remainingQuestions}/30 left today`}
        </span>
      </header>

      <div className="assistant-chat-layout grid min-w-0 gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside
          className="assistant-history order-2 min-w-0 max-w-full space-y-3 lg:order-1"
          aria-label="Conversation history"
        >
          <Button
            type="button"
            className="h-11 w-full justify-start gap-2"
            onClick={startNewChat}
            disabled={status === "thinking"}
          >
            <MessageSquarePlus className="size-4" aria-hidden="true" /> New
            conversation
          </Button>
          <div className="space-y-2 border-t border-border pt-4">
            <h2 className="text-xs font-semibold text-muted-foreground">
              Recent sessions
            </h2>
            {loadingHistory ? (
              <div
                className="space-y-2 py-1"
                role="status"
                aria-label="Loading sessions"
              >
                <Skeleton className="h-11 w-full" />
                <Skeleton className="h-11 w-full" />
              </div>
            ) : sessions.length === 0 ? (
              <p className="py-2 text-sm text-muted-foreground">
                Your recent questions will appear here.
              </p>
            ) : (
              <ul className="min-w-0 space-y-1.5">
                {sessions.map((session) => (
                  <li key={session.id} className="min-w-0">
                    <button
                      type="button"
                      onClick={() => void openSession(session)}
                      aria-current={
                        activeSessionId === session.id ? "page" : undefined
                      }
                      className="min-h-11 min-w-0 w-full overflow-hidden border-l border-border px-3 py-2.5 text-left text-[12.5px] transition-colors hover:bg-secondary aria-[current=page]:border-accent-foreground aria-[current=page]:bg-secondary"
                    >
                      <span className="block truncate font-medium">
                        {session.title}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        <section
          className="order-1 flex min-w-0 flex-col overflow-hidden border border-border bg-card lg:order-2"
          aria-label="Campus Intelligence chat"
        >
          <div className="flex min-h-14 items-center justify-between gap-3 border-b border-border px-4 sm:px-5">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">
                {messages.length > 0
                  ? sessions.find((s) => s.id === activeSessionId)?.title ??
                    "Current conversation"
                  : "New conversation"}
              </p>
              <p className="text-xs text-muted-foreground">
                Answers strictly from approved college documents
              </p>
            </div>
            {messages.length > 0 && (
              <Button
                type="button"
                variant="outline"
                className="h-10 shrink-0"
                onClick={() => setSourcesOpen(true)}
              >
                Sources{selectedSources.length ? ` · ${selectedSources.length}` : ""}
              </Button>
            )}
          </div>

          <div className="h-[min(64vh,680px)] min-h-105 w-full min-w-0 max-w-full overflow-x-hidden overflow-y-auto px-4 sm:px-6">
            <div
              className="mx-auto w-full min-w-0 max-w-3xl space-y-7 py-6"
              role="log"
              aria-live="polite"
              aria-relevant="additions text"
              aria-label="Conversation messages"
            >
              {loadingMessages ? (
                <div
                  className="space-y-4 py-6"
                  role="status"
                  aria-label="Loading conversation"
                >
                  <Skeleton className="ml-auto h-16 w-3/5" />
                  <Skeleton className="h-28 w-4/5" />
                </div>
              ) : (
                <>
                  {messages.length === 0 && status === "idle" && (
                    <div className="space-y-6 py-10 text-center sm:py-16">
                      <div className="mx-auto flex size-12 items-center justify-center border border-border text-foreground">
                        <Sparkles className="size-6" aria-hidden="true" />
                      </div>
                      <div className="mx-auto max-w-md space-y-2">
                        <h2 className="font-serif text-[26px] tracking-[-0.02em]">
                          What would you like to know?
                        </h2>
                        <p className="text-sm leading-relaxed text-muted-foreground">
                          Ask about academic regulations, syllabi, hostel rules, placement policies, or approved circulars. Every answer cites its source or refuses if not found.
                        </p>
                      </div>
                      <div className="mx-auto grid max-w-2xl gap-2 text-left sm:grid-cols-2">
                        {SUGGESTED_QUESTIONS.map((question) => (
                          <Button
                            key={question}
                            type="button"
                            variant="outline"
                            className="h-auto min-h-14 justify-between whitespace-normal px-4 py-3 text-left text-sm"
                            onClick={() => sendQuestion(question)}
                          >
                            {question}
                            <Send
                              className="ml-2 size-4 shrink-0 text-muted-foreground"
                              aria-hidden="true"
                            />
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}

                  {messages.map((message) => (
                    <article
                      key={message.id}
                      className={
                        message.role === "user"
                          ? "ml-auto min-w-0 max-w-[88%]"
                          : "flex min-w-0 max-w-full items-start gap-3"
                      }
                    >
                      {message.role === "user" ? (
                        <div className="border-r-2 border-accent-foreground bg-secondary px-4 py-3 text-sm leading-relaxed text-foreground">
                          <p className="mono-label mb-1.5 text-[10px]">You</p>
                          <p className="wrap-break-word whitespace-pre-wrap">
                            {message.content}
                          </p>
                        </div>
                      ) : (
                        <>
                          <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center border border-border text-foreground">
                            <Sparkles className="size-3.5" aria-hidden="true" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="mb-2 flex flex-wrap items-center gap-2">
                              <p className="text-xs font-semibold text-foreground">
                                Campus Intelligence
                              </p>
                              {message.answer_status === "not_found" && (
                                <Badge
                                  variant="outline"
                                  className="rounded-[4px] text-[10px]"
                                >
                                  Not found in approved sources
                                </Badge>
                              )}
                            </div>
                            <FormattedAnswerText content={message.content} />
                            <CitationList sources={message.sources} />
                            <div className="mt-3 flex flex-wrap items-center gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                className="h-11 min-w-11 gap-1.5 px-2 text-xs"
                                aria-label="Mark answer helpful"
                                aria-pressed={message.feedback?.helpful === true}
                                onClick={() =>
                                  void handleFeedback(message.id, true)
                                }
                              >
                                {message.feedback?.helpful === true ? (
                                  <Check className="size-4" />
                                ) : (
                                  <ThumbsUp className="size-4" />
                                )}
                                Helpful
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                className="h-11 min-w-11 gap-1.5 px-2 text-xs"
                                aria-label="Mark answer not helpful"
                                aria-pressed={message.feedback?.helpful === false}
                                onClick={() =>
                                  void handleFeedback(message.id, false)
                                }
                              >
                                <ThumbsDown className="size-4" /> Not helpful
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                className="h-11 min-w-11 gap-1.5 px-2 text-xs"
                                aria-label="Copy answer"
                                onClick={() => void copyAnswer(message.content)}
                              >
                                <Copy className="size-4" aria-hidden="true" />{" "}
                                Copy
                              </Button>
                            </div>
                          </div>
                        </>
                      )}
                    </article>
                  ))}

                  {status === "thinking" && (
                    <div
                      className="flex items-start gap-3"
                      role="status"
                      aria-label="Campus Intelligence is thinking"
                    >
                      <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center border border-border text-foreground">
                        <Sparkles className="size-3.5" aria-hidden="true" />
                      </div>
                      <div className="w-full max-w-xl space-y-3 pt-1">
                        <p className="text-xs font-semibold text-muted-foreground">
                          Searching approved documents
                        </p>
                        <Skeleton className="h-4 w-4/5" />
                        <Skeleton className="h-4 w-3/5" />
                      </div>
                    </div>
                  )}

                  {status === "rate_limited" && (
                    <div
                      className="flex items-start gap-3 border border-border bg-secondary/40 p-4"
                      role="status"
                    >
                      <Clock
                        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <div className="space-y-1">
                        <p className="text-sm font-semibold">
                          Daily question limit reached
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {errorMessage ||
                            "You have reached your daily question limit. Please try again tomorrow."}
                        </p>
                      </div>
                    </div>
                  )}

                  {status === "error" && (
                    <div
                      className="space-y-2 rounded-md border border-destructive/30 bg-destructive/5 p-3"
                      role="alert"
                    >
                      <p className="text-sm font-semibold">
                        Could not generate an answer.
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {errorMessage ||
                          "Retry to search approved campus documents again."}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-11"
                        onClick={retryLastQuestion}
                      >
                        Retry
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="border-t border-border bg-card p-3 sm:p-4">
            <PromptComposer
              prompts={SUGGESTED_QUESTIONS}
              placeholder="Ask about an approved policy, syllabus, or circular..."
              disabled={
                status === "thinking" ||
                status === "rate_limited" ||
                loadingMessages
              }
              maxLength={MAX_QUESTION_LENGTH}
              onSubmit={sendQuestion}
            />
            <p className="mx-auto mt-1 max-w-3xl text-center text-[11px] text-muted-foreground">
              Grounded only in approved campus documents (max 500 characters per question).
            </p>
          </div>
        </section>
      </div>

      <Sheet open={sourcesOpen} onOpenChange={setSourcesOpen}>
        <SheetContent
          side="right"
          className="w-[min(90vw,380px)] overflow-y-auto"
        >
          <SheetHeader className="px-0 pt-0">
            <SheetTitle>Answer sources</SheetTitle>
          </SheetHeader>
          <SourcesContent sources={selectedSources} title={selectedTitle} />
        </SheetContent>
      </Sheet>
    </div>
  );
}
