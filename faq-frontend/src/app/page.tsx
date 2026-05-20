"use client";

import { useEffect, useState } from "react";
import { Nav, type Tab } from "@/components/Nav";
import { Toast } from "@/components/Toast";
import { IngestView } from "@/components/views/IngestView";
import { FaqView } from "@/components/views/FaqView";
import { WorkflowView } from "@/components/views/WorkflowView";
import { useStore } from "@/hooks/useStore";
import { type Faq } from "@/lib/api";

export default function Home() {
  const [tab, setTab] = useState<Tab>(0);
  const [workflowTarget, setWorkflowTarget] = useState<Faq | null>(null);
  const { faqs, transcripts, toast, reload, showToast, withLoading } = useStore();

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
    </div>
  );
}
