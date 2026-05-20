"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { toast } from "sonner";

interface Evidence {
  id: string;
  isCounterEvidence: boolean;
  sentence: {
    id: string;
    text: string;
    response: { respondentId?: string; attributes?: Record<string, string>; score?: number };
  };
}

interface Insight {
  id: string;
  title: string;
  body: string;
  editedBody?: string;
  mentionCount: number;
  totalCount: number;
  confidence: "high" | "medium" | "low";
  confidenceReason?: string;
  soWhat?: string;
  nowWhatShort?: string;
  nowWhatMedium?: string;
  nowWhatHypothesis?: string;
  evidences: Evidence[];
}

export function EvidencePanel({
  insight,
  projectId,
  onClose,
}: {
  insight: Insight | null;
  projectId: string;
  onClose: () => void;
}) {
  const [pinNote, setPinNote] = useState("");
  const [pinningId, setPinningId] = useState<string | null>(null);

  async function pinQuote(sentenceId: string) {
    const res = await fetch("/api/pins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, sentenceId, note: pinNote }),
    });
    if (res.ok) {
      toast.success("経営サマリにピン留めしました");
      setPinningId(null);
      setPinNote("");
    } else {
      toast.error("ピン留めに失敗しました");
    }
  }

  if (!insight) {
    return (
      <div className="w-80 shrink-0 bg-white border-l border-gray-200 flex items-center justify-center text-gray-300 text-sm">
        インサイトを選択すると<br />根拠発言が表示されます
      </div>
    );
  }

  const mainEvidences = insight.evidences.filter((e) => !e.isCounterEvidence);
  const counterEvidences = insight.evidences.filter((e) => e.isCounterEvidence);
  const pct = insight.totalCount > 0
    ? Math.round((insight.mentionCount / insight.totalCount) * 100)
    : 0;

  return (
    <div className="w-80 shrink-0 bg-white border-l border-gray-200 flex flex-col">
      <div className="p-4 border-b border-gray-100 flex items-start justify-between">
        <div>
          <h3 className="font-semibold text-sm text-gray-900 leading-tight">{insight.title}</h3>
          <p className="text-xs text-indigo-600 font-semibold mt-1">
            N={insight.mentionCount}/{insight.totalCount} ({pct}%)
          </p>
        </div>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-lg leading-none">
          ×
        </button>
      </div>

      <ScrollArea className="flex-1">
        <div className="p-4 space-y-4">
          {/* Main evidences */}
          <div>
            <p className="text-xs font-bold text-gray-500 mb-2">
              根拠発言 ({mainEvidences.length}件)
            </p>
            {mainEvidences.map((ev) => (
              <div key={ev.id} className="bg-gray-50 rounded-lg p-3 mb-2 text-xs">
                <p className="text-gray-700 leading-relaxed mb-2">「{ev.sentence.text}」</p>
                <div className="flex items-center justify-between">
                  <div className="flex flex-wrap gap-1">
                    {ev.sentence.response.respondentId && (
                      <Badge variant="outline" className="text-xs">{ev.sentence.response.respondentId}</Badge>
                    )}
                    {ev.sentence.response.score !== null && ev.sentence.response.score !== undefined && (
                      <Badge variant="secondary" className="text-xs">スコア:{ev.sentence.response.score}</Badge>
                    )}
                    {ev.sentence.response.attributes &&
                      Object.entries(ev.sentence.response.attributes).slice(0, 2).map(([k, v]) => (
                        <Badge key={k} variant="secondary" className="text-xs">{v}</Badge>
                      ))}
                  </div>
                  <button
                    onClick={() => setPinningId(pinningId === ev.id ? null : ev.id)}
                    className="text-gray-400 hover:text-indigo-600 ml-2"
                    title="経営サマリにピン留め"
                  >
                    📌
                  </button>
                </div>
                {pinningId === ev.id && (
                  <div className="mt-2">
                    <input
                      value={pinNote}
                      onChange={(e) => setPinNote(e.target.value)}
                      placeholder="メモ（任意）"
                      className="w-full text-xs border border-gray-200 rounded px-2 py-1 mb-1"
                    />
                    <Button size="sm" className="text-xs h-6 bg-indigo-600 hover:bg-indigo-700 w-full" onClick={() => pinQuote(ev.sentence.id)}>
                      ピン留め
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Counter evidences */}
          {counterEvidences.length > 0 && (
            <div>
              <p className="text-xs font-bold text-orange-500 mb-2">
                反証データ ({counterEvidences.length}件)
              </p>
              {counterEvidences.map((ev) => (
                <div key={ev.id} className="bg-orange-50 rounded-lg p-3 mb-2 border border-orange-100 text-xs">
                  <p className="text-gray-700 leading-relaxed">「{ev.sentence.text}」</p>
                  {ev.sentence.response.attributes &&
                    Object.entries(ev.sentence.response.attributes).slice(0, 2).map(([k, v]) => (
                      <Badge key={k} variant="outline" className="text-xs mt-1">{v}</Badge>
                    ))}
                </div>
              ))}
            </div>
          )}

          {/* Confidence reason */}
          {insight.confidenceReason && (
            <div className="bg-blue-50 rounded-lg p-3 text-xs">
              <p className="font-bold text-blue-600 mb-1">確信度の根拠</p>
              <p className="text-gray-600">{insight.confidenceReason}</p>
            </div>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
