"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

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
}

const CONFIDENCE_STYLES = {
  high: "bg-green-100 text-green-700 border-green-200",
  medium: "bg-yellow-100 text-yellow-700 border-yellow-200",
  low: "bg-gray-100 text-gray-600 border-gray-200",
};

const CONFIDENCE_LABELS = { high: "確信度:高", medium: "確信度:中", low: "確信度:低" };

export function InsightCard({
  insight,
  selected,
  onClick,
}: {
  insight: Insight;
  selected: boolean;
  onClick: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(insight.editedBody || insight.body);
  const [expanded, setExpanded] = useState(false);

  const pct = insight.totalCount > 0
    ? Math.round((insight.mentionCount / insight.totalCount) * 100)
    : 0;

  async function saveEdit() {
    const res = await fetch(`/api/insights/${insight.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: editText }),
    });
    if (res.ok) {
      toast.success("保存しました");
      setEditing(false);
    } else {
      toast.error("保存に失敗しました");
    }
  }

  return (
    <div
      onClick={onClick}
      className={`bg-white rounded-xl border p-4 cursor-pointer transition-all ${
        selected ? "border-indigo-400 shadow-md" : "border-gray-200 hover:border-indigo-200 hover:shadow-sm"
      }`}
    >
      <div className="flex items-start justify-between gap-3 mb-2">
        <h4 className="font-semibold text-sm text-gray-900 leading-snug">{insight.title}</h4>
        <div className="flex items-center gap-1 shrink-0">
          <span
            className={`text-xs px-2 py-0.5 rounded-full border font-medium ${CONFIDENCE_STYLES[insight.confidence]}`}
            title={insight.confidenceReason}
          >
            {CONFIDENCE_LABELS[insight.confidence]}
          </span>
        </div>
      </div>

      <p className="text-xs text-indigo-600 font-semibold mb-2">
        N={insight.mentionCount}/{insight.totalCount} ({pct}%)
      </p>

      {editing ? (
        <div onClick={(e) => e.stopPropagation()}>
          <Textarea
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            rows={3}
            className="text-sm mb-2"
          />
          <div className="flex gap-2">
            <Button size="sm" onClick={saveEdit} className="bg-indigo-600 hover:bg-indigo-700">保存</Button>
            <Button size="sm" variant="outline" onClick={() => setEditing(false)}>キャンセル</Button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-gray-600 leading-relaxed">
          {insight.editedBody || insight.body}
          {insight.editedBody && <span className="text-xs text-gray-400 ml-1">(編集済)</span>}
        </p>
      )}

      {(insight.soWhat || insight.nowWhatShort) && (
        <button
          onClick={(e) => { e.stopPropagation(); setExpanded(!expanded); }}
          className="text-xs text-indigo-500 mt-2 hover:underline"
        >
          {expanded ? "▲ So What/Now What を閉じる" : "▼ So What/Now What を見る"}
        </button>
      )}

      {expanded && (
        <div className="mt-3 space-y-2 border-t border-gray-100 pt-3" onClick={(e) => e.stopPropagation()}>
          {insight.soWhat && (
            <div>
              <p className="text-xs font-bold text-gray-500 mb-1">So What（示唆）</p>
              <p className="text-xs text-gray-700">{insight.soWhat}</p>
            </div>
          )}
          {insight.nowWhatShort && (
            <div>
              <p className="text-xs font-bold text-green-600 mb-1">▸ 短期施策</p>
              <p className="text-xs text-gray-700">{insight.nowWhatShort}</p>
            </div>
          )}
          {insight.nowWhatMedium && (
            <div>
              <p className="text-xs font-bold text-blue-600 mb-1">▸ 中期施策</p>
              <p className="text-xs text-gray-700">{insight.nowWhatMedium}</p>
            </div>
          )}
          {insight.nowWhatHypothesis && (
            <div>
              <p className="text-xs font-bold text-purple-600 mb-1">▸ 検証仮説</p>
              <p className="text-xs text-gray-700">{insight.nowWhatHypothesis}</p>
            </div>
          )}
        </div>
      )}

      <div className="flex items-center justify-end mt-2 gap-2">
        <button
          onClick={(e) => { e.stopPropagation(); setEditing(true); }}
          className="text-xs text-gray-400 hover:text-gray-600"
        >
          ✏️ 編集
        </button>
      </div>
    </div>
  );
}
