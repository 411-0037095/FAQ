const BASE = process.env.NEXT_PUBLIC_API_URL ?? "";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, init);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${res.status} ${text}`);
  }
  return res.json() as Promise<T>;
}

// ── Types ────────────────────────────────────────────────────────────────────

export type Transcript = {
  id: string;
  source_file: string;
  content: string;
  created_at: string;
  faq_count: number;
  labeled_at: string | null;
  analyzed_at: string | null;
};

export type SourceFile = {
  id: string;
  source_file: string;
};

export type Faq = {
  id: string;
  question: string;
  frequency: number;
  source_ids: string[];
  source_files: SourceFile[];
  category: string;
  confidence: number;
  status: "pending" | "approved";
  created_at: string;
};

export type Answer = {
  id: string;
  faq_id: string;
  from_operator: string | null;
  from_general: string | null;
  final_answer: string | null;
  recommended: "from_operator" | "from_general";
  confidence: number;
  requires_review: boolean;
  review_notes: string | null;
  status: "draft" | "approved";
  created_at: string;
  updated_at: string;
};

export type SourceBlock = {
  id: string;
  source_file: string;
  content: string;
  matched_count: number;
  created_at: string;
};

// ── Transcripts ──────────────────────────────────────────────────────────────

export const getTranscripts = () => req<Transcript[]>("/api/transcripts");

export type PreviewResult = {
  columns: string[];
  samples: Record<string, string>[];
  auto_map: Record<string, string>;
  filename: string;
  rows: number;
};

export const previewFile = (file: File) => {
  const fd = new FormData();
  fd.append("file", file);
  return req<PreviewResult>("/api/preview-excel", { method: "POST", body: fd });
};

export type IngestTxtResult = {
  id: string;
};

export const uploadTxt = (file: File) => {
  const fd = new FormData();
  fd.append("file", file);
  return req<IngestTxtResult>("/api/ingest-file", { method: "POST", body: fd });
};

export type LabelSpeakersResult = {
  id: string;
  conversation_count: number;
  chunks_processed: number;
};

export const labelSpeakers = (transcriptId: string) =>
  req<LabelSpeakersResult>(`/api/transcripts/${transcriptId}/label-speakers`, {
    method: "POST",
  });

export const uploadExcel = (
  file: File,
  questionCol: string,
  answerCol: string,
  categoryCol: string
) => {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("question_col", questionCol);
  fd.append("answer_col", answerCol);
  fd.append("category_col", categoryCol);
  return req<{ id: string; rows: number }>("/api/ingest-excel", {
    method: "POST",
    body: fd,
  });
};

export const deleteTranscript = (id: string) =>
  req<{ ok: boolean; deleted_faqs: number }>(`/api/transcripts/${id}`, { method: "DELETE" });

// ── Analysis ─────────────────────────────────────────────────────────────────

export const analyze = (transcriptIds: string[]) =>
  req<{ faqs: number; answers: number }>("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ transcript_ids: transcriptIds }),
  });

// ── FAQs ─────────────────────────────────────────────────────────────────────

export const getFaqs = () => req<Faq[]>("/api/faqs");

export const deleteFaq = (id: string) =>
  req<{ ok: boolean }>(`/api/faqs/${id}`, { method: "DELETE" });

export const bulkDeleteFaqs = (ids: string[]) =>
  req<{ ok: boolean; deleted: number }>("/api/faqs/bulk-delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });

export type BulkApproveResult = {
  ok: boolean;
  approved: number;
  skipped: { id: string; reason: "not_found" | "no_answer" | "empty_answer" }[];
};

export const bulkApproveFaqs = (ids: string[]) =>
  req<BulkApproveResult>("/api/faqs/bulk-approve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });

export const getAnswer = (faqId: string) =>
  req<Answer>(`/api/faqs/${faqId}/answer`);

export const editDraft = (faqId: string, field: string, value: string) =>
  req<{ ok: boolean }>(`/api/faqs/${faqId}/edit-draft`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ field, value }),
  });

export const approveFaq = (faqId: string, answerType: "from_operator" | "from_general") =>
  req<{ ok: boolean }>(`/api/faqs/${faqId}/approve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ answer_type: answerType }),
  });

export const setFinalAnswer = (faqId: string, finalAnswer: string) =>
  req<{ ok: boolean }>(`/api/faqs/${faqId}/edit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ final_answer: finalAnswer }),
  });

export const getSources = (faqId: string) =>
  req<SourceBlock[]>(`/api/faqs/${faqId}/sources`);
