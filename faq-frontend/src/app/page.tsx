"use client";

import { useEffect, useState, useMemo } from "react";
import { Loader2 } from "lucide-react";
import { Nav, type Tab } from "@/components/Nav";
import { Toast } from "@/components/Toast";
import { IngestView } from "@/components/views/IngestView";
import { FaqView } from "@/components/views/FaqView";
import { WorkflowView } from "@/components/views/WorkflowView";
import { useStore } from "@/hooks/useStore";
import { type Faq } from "@/lib/api";

function LoadingOverlay({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="fixed inset-0 z-50 bg-foreground/20 backdrop-blur-[2px] flex items-center justify-center">
      <div className="bg-white border border-border rounded-lg shadow-lg px-5 py-4 flex items-center gap-3 min-w-[280px] max-w-md">
        <Loader2 className="h-4 w-4 animate-spin text-[var(--brand)] shrink-0" />
        <p className="text-[13px] text-foreground whitespace-pre-line leading-relaxed">{message}</p>
      </div>
    </div>
  );
}

export default function Home() {
  const [tab, setTab] = useState<Tab>(0);
  const [workflowTarget, setWorkflowTarget] = useState<Faq | null>(null);
  const { faqs, transcripts, loadingMessage, toast, reload, showToast, withLoading } = useStore();

  useEffect(() => {
    reload();
  }, [reload]);

  // Always read the freshest FAQ from the store (status/answer may have changed
  // since the workflow click). When the requested FAQ is gone, fall back to null.
  const initialFaqForDetail = useMemo(
    () => (workflowTarget ? faqs.find((f) => f.id === workflowTarget.id) ?? null : null),
    [workflowTarget, faqs]
  );

  // Clear the workflow target whenever we leave the FAQ tab, so re-entering the
  // tab later starts from the overview rather than re-opening the same detail.
  useEffect(() => {
    if (tab !== 1 && workflowTarget) setWorkflowTarget(null);
  }, [tab, workflowTarget]);

  const handleWorkflowOpen = (faq: Faq) => {
    setWorkflowTarget(faq);
    setTab(1);
  };

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <Nav tab={tab} onChange={setTab} doneCount={faqs.length} />

      <main className="flex-1 overflow-y-auto">
        {tab === 0 && (
          <IngestView
            transcripts={transcripts}
            onReload={reload}
            onDone={() => setTab(1)}
            showToast={showToast}
            withLoading={withLoading}
          />
        )}
        {tab === 1 && (
          <FaqView
            key={workflowTarget?.id ?? "list"}
            faqs={faqs}
            initialFaq={initialFaqForDetail}
            onReload={reload}
            showToast={showToast}
            withLoading={withLoading}
          />
        )}
        {tab === 2 && (
          <WorkflowView
            faqs={faqs}
            transcripts={transcripts}
            onOpenFaq={handleWorkflowOpen}
            onJumpToIngest={() => setTab(0)}
            onJumpToFaq={() => setTab(1)}
          />
        )}
      </main>

      {toast && <Toast msg={toast.msg} type={toast.type} />}
      <LoadingOverlay message={loadingMessage} />
    </div>
  );
}
