export type AnswerStatus =
  | "answered"
  | "not_found"
  | "error"
  | "rate_limited";

export interface AssistantSource {
  id?: string;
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

export interface AnswerFeedbackState {
  helpful: boolean;
  comment: string | null;
}

export interface AssistantMessageRecord {
  id: string;
  session_id: string;
  role: "user" | "assistant";
  content: string;
  answer_status: AnswerStatus | null;
  sources: AssistantSource[];
  feedback: AnswerFeedbackState | null;
  created_at: string;
}

export interface AssistantSessionRecord {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface AskAssistantResponse {
  session: AssistantSessionRecord;
  userMessage: AssistantMessageRecord;
  assistantMessage: AssistantMessageRecord;
  usage?: {
    used: number;
    limit: number;
    remaining: number;
  };
}
