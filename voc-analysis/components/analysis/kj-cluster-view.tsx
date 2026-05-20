"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { InsightCard } from "./insight-card";
import type { Insight, Cluster } from "@/lib/types";

export { type Insight, type Cluster };

export function KJClusterView({
  clusters,
  insights,
  onSelectInsight,
  selectedInsight,
}: {
  clusters: Cluster[];
  insights: Insight[];
  onSelectInsight: (i: Insight) => void;
  selectedInsight: Insight | null;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3">
        {clusters.map((cluster) => (
          <div key={cluster.id} className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <button
              onClick={() => toggle(cluster.id)}
              className="w-full text-left p-4 hover:bg-gray-50 transition-colors"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="text-gray-400">{expanded.has(cluster.id) ? "▼" : "▶"}</span>
                  <div>
                    <h3 className="font-semibold text-sm text-gray-900">{cluster.title}</h3>
                    {cluster.summary && (
                      <p className="text-xs text-gray-500 mt-0.5">{cluster.summary}</p>
                    )}
                  </div>
                </div>
                <Badge variant="secondary" className="text-xs shrink-0">
                  {cluster.mentionCount}件
                </Badge>
              </div>
            </button>

            {expanded.has(cluster.id) && (
              <div className="border-t border-gray-100 p-4 space-y-3">
                {cluster.children.map((child) => (
                  <div key={child.id} className="bg-gray-50 rounded-lg p-3">
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-xs font-semibold text-gray-700">{child.title}</h4>
                      <Badge variant="outline" className="text-xs">{child.mentionCount}件</Badge>
                    </div>
                    <div className="space-y-1">
                      {child.members.slice(0, 3).map((m) => (
                        <p key={m.sentence.id} className="text-xs text-gray-600 border-l-2 border-gray-300 pl-2">
                          「{m.sentence.text.slice(0, 60)}…」
                        </p>
                      ))}
                      {child.members.length > 3 && (
                        <p className="text-xs text-gray-400">他 {child.members.length - 3}件</p>
                      )}
                    </div>
                  </div>
                ))}

                {cluster.children.length === 0 && (
                  <div className="space-y-1">
                    {cluster.members.slice(0, 5).map((m) => (
                      <p key={m.sentence.id} className="text-xs text-gray-600 border-l-2 border-indigo-300 pl-2">
                        「{m.sentence.text.slice(0, 80)}…」
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {insights.length > 0 && (
        <div className="mt-6">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">主要クラスタのインサイト</h3>
          <div className="space-y-3">
            {insights.map((ins) => (
              <InsightCard
                key={ins.id}
                insight={ins}
                selected={selectedInsight?.id === ins.id}
                onClick={() => onSelectInsight(ins)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
