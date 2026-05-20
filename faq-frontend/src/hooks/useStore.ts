"use client";

import { useState, useCallback } from "react";
import { type Faq, type Transcript, getFaqs, getTranscripts } from "@/lib/api";

export function useStore() {
  const [faqs, setFaqs] = useState<Faq[]>([]);
  const [transcripts, setTranscripts] = useState<Transcript[]>([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: "ok" | "err" } | null>(null);

  const showToast = useCallback((msg: string, type: "ok" | "err" = "ok") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  }, []);

  const reload = useCallback(async () => {
    try {
      const [f, t] = await Promise.all([getFaqs(), getTranscripts()]);
      setFaqs(f);
      setTranscripts(t);
    } catch {
      showToast("データの読み込みに失敗しました", "err");
    }
  }, [showToast]);

  const withLoading = useCallback(
    async <T>(fn: () => Promise<T>): Promise<T | undefined> => {
      setLoading(true);
      try {
        return await fn();
      } catch (e) {
        showToast(e instanceof Error ? e.message : "エラーが発生しました", "err");
        return undefined;
      } finally {
        setLoading(false);
      }
    },
    [showToast]
  );

  return { faqs, transcripts, loading, toast, reload, showToast, withLoading, setFaqs };
}
