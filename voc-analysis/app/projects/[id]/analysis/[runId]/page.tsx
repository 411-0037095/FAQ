"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { InsightCard } from "@/components/analysis/insight-card";
import { EvidencePanel } from "@/components/analysis/evidence-panel";
import { ChatPanel } from "@/components/analysis/chat-panel";
import { KJClusterView } from "@/components/analysis/kj-cluster-view";
import { PainGainChart } from "@/components/analysis/pain-gain-chart";
import type { Insight, Cluster } from "@/lib/types";

interface AnalysisRun {
  id: string;
  frameworks: string[];
  status: string;
  createdAt: string;
  modelVersion: string;
  promptVersion: string;
  insights: Insight[];
  clusters: Cluster[];
}

const FRAMEWORK_LABELS: Record<string, string> = {
  "jtbd": "JTBD分析",
  "empathy-map": "共感マップ",
  "customer-journey": "カスタマージャーニー",
  "pain-gain": "ペイン-ゲイン",
  "five-why": "5Why分析",
  "kj-method": "KJ法",
  "nps-analysis": "NPS分析",
  "churn-analysis": "チャーン分析",
  "competitive-analysis": "競合比較",
};

export default function AnalysisResultPage() {
  const { id: projectId, runId } = useParams<{ id: string; runId: string }>();
  const [run, setRun] = useState<AnalysisRun | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeFramework, setActiveFramework] = useState<string>("");
  const [selectedInsight, setSelectedInsight] = useState<Insight | null>(null);
  const [showChat, setShowChat] = useState(false);

  useEffect(() => {
    fetch(`/api/analysis/${runId}`)
      .then((r) => r.json())
      .then((data) => {
        setRun(data);
        if (data.frameworks?.length) setActiveFramework(data.frameworks[0]);
      })
      .finally(() => setLoading(false));
  }, [runId]);

  if (loading) return <div className="p-8 text-gray-400 animate-pulse">分析結果を読み込み中...</div>;
  if (!run) return <div className="p-8 text-red-500">分析結果が見つかりません</div>;

  const insightsByFramework = (fw: string) => run.insights.filter((i) => i.framework === fw);
  const clustersByFramework = (fw: string) =>
    fw === "kj-method" ? run.clusters : [];

  const categoryGroups = (insights: Insight[]) => {
    const groups: Record<string, Insight[]> = {};
    for (const ins of insights) {
      if (!groups[ins.category]) groups[ins.category] = [];
      groups[ins.category].push(ins);
    }
    return groups;
  };

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Left: Framework tabs */}
      <div className="w-48 shrink-0 bg-white border-r border-gray-200 overflow-y-auto">
        <div className="p-3">
          <Link href={`/projects/${projectId}`} className="text-xs text-indigo-600 hover:underline block mb-3">
            ← 戻る
          </Link>
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">フレームワーク</p>
          {run.frameworks.map((fw) => {
            const count = insightsByFramework(fw).length + (fw === "kj-method" ? run.clusters.length : 0);
            return (
              <button
                key={fw}
                onClick={() => { setActiveFramework(fw); setSelectedInsight(null); }}
                className={`w-full text-left px-3 py-2 rounded-lg text-sm mb-1 transition-colors ${
                  activeFramework === fw
                    ? "bg-indigo-50 text-indigo-700 font-medium"
                    : "text-gray-600 hover:bg-gray-50"
                }`}
              >
                <div>{FRAMEWORK_LABELS[fw] || fw}</div>
                <div className="text-xs text-gray-400">{count}件</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Center: Insights */}
      <div className="flex-1 overflow-y-auto bg-gray-50">
        <div className="p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-lg font-bold text-gray-900">{FRAMEWORK_LABELS[activeFramework] || activeFramework}</h2>
              <p className="text-xs text-gray-500 mt-0.5">
                実行日時: {new Date(run.createdAt).toLocaleString("ja-JP")} / モデル: {run.modelVersion}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowChat(!showChat)}
              >
                💬 深掘りチャット
              </Button>
              <Link href={`/projects/${projectId}/summary?runId=${runId}`}>
                <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700">
                  経営サマリ
                </Button>
              </Link>
            </div>
          </div>

          {activeFramework === "kj-method" && (
            <KJClusterView
              clusters={clustersByFramework("kj-method")}
              insights={insightsByFramework("kj-method")}
              onSelectInsight={(i: Insight) => setSelectedInsight(i)}
              selectedInsight={selectedInsight}
            />
          )}

          {activeFramework === "pain-gain" && (
            <>
              <PainGainChart insights={insightsByFramework("pain-gain")} onSelect={(i: Insight) => setSelectedInsight(i)} />
              <div className="mt-6">
                {Object.entries(categoryGroups(insightsByFramework("pain-gain"))).map(([cat, insights]) => (
                  <div key={cat} className="mb-6">
                    <h3 className="text-sm font-semibold text-gray-600 mb-3 uppercase tracking-wide">{cat}</h3>
                    <div className="space-y-3">
                      {insights.map((ins) => (
                        <InsightCard
                          key={ins.id}
                          insight={ins}
                          selected={selectedInsight?.id === ins.id}
                          onClick={() => setSelectedInsight(ins)}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {!["kj-method", "pain-gain"].includes(activeFramework) && (
            <div>
              {Object.entries(categoryGroups(insightsByFramework(activeFramework))).map(([cat, insights]) => (
                <div key={cat} className="mb-6">
                  <h3 className="text-sm font-semibold text-gray-700 mb-3 border-b border-gray-200 pb-1">
                    {cat}
                  </h3>
                  <div className="space-y-3">
                    {insights.map((ins) => (
                      <InsightCard
                        key={ins.id}
                        insight={ins}
                        selected={selectedInsight?.id === ins.id}
                        onClick={() => setSelectedInsight(ins)}
                      />
                    ))}
                  </div>
                </div>
              ))}
              {insightsByFramework(activeFramework).length === 0 && (
                <div className="text-center py-12 text-gray-400">
                  <p>このフレームワークの分析結果がありません</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right: Evidence panel or Chat */}
      {showChat ? (
        <ChatPanel
          analysisRunId={runId}
          onClose={() => setShowChat(false)}
        />
      ) : (
        <EvidencePanel
          insight={selectedInsight}
          projectId={projectId}
          onClose={() => setSelectedInsight(null)}
        />
      )}
    </div>
  );
}
