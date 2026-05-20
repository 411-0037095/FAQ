"use client";

import { useEffect, useState } from "react";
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
    <div className="fixed inset-0 z-50 bg-background/70 backdrop-blur-sm flex items-center justify-center">
      <div className="bg-card border border-border rounded-lg shadow-lg p-6 flex flex-col items-center gap-4 min-w-[300px] max-w-md">
        <Loader2 className="h-8 w-8 animate-spin text-foreground" />
        <p className="text-sm text-foreground font-medium text-center whitespace-pre-line">{message}</p>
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

  const handleWorkflowOpen = (faq: Faq) => {
    setWorkflowTarget(faq);
    setTab(1);
  };

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-background">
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
            onReload={reload}
            showToast={showToast}
            withLoading={withLoading}
          />
        )}
        {tab === 2 && (
          <WorkflowView
            faqs={faqs}
            onOpenFaq={handleWorkflowOpen}
          />
        )}
      </main>

      {toast && <Toast msg={toast.msg} type={toast.type} />}
      <LoadingOverlay message={loadingMessage} />
    </div>
  );
}
