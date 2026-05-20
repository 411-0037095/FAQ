"use client";

import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface Insight {
  id: string;
  framework: string;
  title: string;
  body: string;
  editedBody?: string;
  mentionCount: number;
  totalCount: number;
  confidence: "high" | "medium" | "low";
  soWhat?: string;
  nowWhatShort?: string;
  nowWhatMedium?: string;
  nowWhatHypothesis?: string;
}

interface PinnedQuote {
  id: string;
  note?: string;
  sentence: {
    text: string;
    response: { respondentId?: string; attributes?: Record<string, string>; score?: number };
  };
  user: { name: string };
}

interface Project {
  name: string;
  industry?: string;
}

const CONFIDENCE_COLORS = {
  high: "border-l-green-400",
  medium: "border-l-yellow-400",
  low: "border-l-gray-300",
};

export default function SummaryPage() {
  const { id: projectId } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const runId = searchParams.get("runId");

  const [project, setProject] = useState<Project | null>(null);
  const [insights, setInsights] = useState<Insight[]>([]);
  const [pins, setPins] = useState<PinnedQuote[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      fetch(`/api/projects/${projectId}`).then((r) => r.json()),
      runId ? fetch(`/api/analysis/${runId}`).then((r) => r.json()) : Promise.resolve({ insights: [] }),
      fetch(`/api/pins?projectId=${projectId}`).then((r) => r.json()),
    ])
      .then(([proj, run, pinsData]) => {
        setProject(proj);
        setInsights(run.insights || []);
        setPins(Array.isArray(pinsData) ? pinsData : []);
      })
      .finally(() => setLoading(false));
  }, [projectId, runId]);

  const topInsights = insights
    .filter((i) => i.confidence === "high" || i.confidence === "medium")
    .slice(0, 5);

  const nowWhatItems = insights
    .filter((i) => i.nowWhatShort)
    .slice(0, 3);

  const risks = insights
    .filter((i) => i.confidence === "low")
    .slice(0, 3);

  if (loading) return <div className="p-8 text-gray-400">読み込み中...</div>;

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 px-8 py-4 flex items-center justify-between print:hidden">
        <div className="flex items-center gap-4">
          <Link href={runId ? `/projects/${projectId}/analysis/${runId}` : `/projects/${projectId}`}
            className="text-sm text-indigo-600 hover:underline">
            ← 詳細に戻る
          </Link>
          <h1 className="font-bold text-gray-900">{project?.name} | 経営サマリ</h1>
        </div>
        <Button onClick={() => window.print()} variant="outline" size="sm">
          🖨️ 印刷/PDF保存
        </Button>
      </div>

      <div className="max-w-4xl mx-auto px-8 py-8 space-y-8">
        {/* Title block */}
        <div className="bg-indigo-700 text-white rounded-2xl p-8">
          <p className="text-indigo-200 text-sm mb-1">経営サマリ</p>
          <h1 className="text-3xl font-bold mb-2">{project?.name}</h1>
          {project?.industry && <p className="text-indigo-200 text-sm">{project.industry}</p>}
          <p className="text-indigo-200 text-sm mt-1">
            生成日: {new Date().toLocaleDateString("ja-JP")} / 分析件数: {insights.length}件のインサイト
          </p>
        </div>

        {/* Key Findings */}
        <section>
          <h2 className="text-xl font-bold text-gray-900 mb-4 flex items-center gap-2">
            <span className="bg-indigo-100 text-indigo-700 rounded-lg px-3 py-1 text-sm">KEY FINDINGS</span>
            重要示唆
          </h2>
          <div className="space-y-3">
            {topInsights.length > 0 ? topInsights.map((ins, i) => {
              const pct = ins.totalCount > 0 ? Math.round((ins.mentionCount / ins.totalCount) * 100) : 0;
              return (
                <div key={ins.id} className={`bg-white rounded-xl border-l-4 ${CONFIDENCE_COLORS[ins.confidence]} p-5 shadow-sm`}>
                  <div className="flex items-start justify-between gap-4 mb-2">
                    <div className="flex items-start gap-3">
                      <span className="text-2xl font-black text-indigo-200">{i + 1}</span>
                      <h3 className="font-bold text-gray-900 text-lg">{ins.title}</h3>
                    </div>
                    <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-3 py-1 rounded-full shrink-0">
                      N={ins.mentionCount}/{ins.totalCount} ({pct}%)
                    </span>
                  </div>
                  <p className="text-gray-600 ml-9">{ins.editedBody || ins.body}</p>
                  {ins.soWhat && (
                    <div className="ml-9 mt-3 bg-indigo-50 rounded-lg p-3">
                      <p className="text-xs font-bold text-indigo-600 mb-1">示唆（So What）</p>
                      <p className="text-sm text-gray-700">{ins.soWhat}</p>
                    </div>
                  )}
                  <div className="ml-9 mt-2 flex items-center gap-2">
                    <Badge variant="outline" className="text-xs">{ins.framework}</Badge>
                    {runId && (
                      <Link href={`/projects/${projectId}/analysis/${runId}`}
                        className="text-xs text-indigo-500 hover:underline">
                        詳細を見る →
                      </Link>
                    )}
                  </div>
                </div>
              );
            }) : (
              <p className="text-gray-400 text-sm text-center py-8">インサイトがありません</p>
            )}
          </div>
        </section>

        {/* Now What */}
        {nowWhatItems.length > 0 && (
          <section>
            <h2 className="text-xl font-bold text-gray-900 mb-4 flex items-center gap-2">
              <span className="bg-green-100 text-green-700 rounded-lg px-3 py-1 text-sm">NOW WHAT</span>
              推奨アクション
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {nowWhatItems.map((ins, i) => (
                <div key={ins.id} className="bg-white rounded-xl p-5 shadow-sm border border-gray-200">
                  <div className="text-2xl mb-2">{["🚀", "📅", "🔬"][i]}</div>
                  <p className="text-xs font-bold text-gray-400 mb-1">
                    {["短期（即実施）", "中期（1〜3ヶ月）", "検証仮説"][i]}
                  </p>
                  <p className="text-sm text-gray-800 font-medium mb-2">{ins.title}への対応</p>
                  <p className="text-sm text-gray-600">
                    {i === 0 && ins.nowWhatShort}
                    {i === 1 && ins.nowWhatMedium}
                    {i === 2 && ins.nowWhatHypothesis}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Pinned quotes */}
        {pins.length > 0 && (
          <section>
            <h2 className="text-xl font-bold text-gray-900 mb-4 flex items-center gap-2">
              <span className="bg-yellow-100 text-yellow-700 rounded-lg px-3 py-1 text-sm">VOICE</span>
              重要顧客の声
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {pins.slice(0, 6).map((pin) => (
                <div key={pin.id} className="bg-white rounded-xl p-5 shadow-sm border border-yellow-200">
                  <p className="text-gray-800 text-sm leading-relaxed mb-3 italic">
                    「{pin.sentence.text}」
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {pin.sentence.response.respondentId && (
                      <Badge variant="outline" className="text-xs">{pin.sentence.response.respondentId}</Badge>
                    )}
                    {pin.sentence.response.score !== undefined && pin.sentence.response.score !== null && (
                      <Badge variant="secondary" className="text-xs">スコア:{pin.sentence.response.score}</Badge>
                    )}
                    {pin.sentence.response.attributes &&
                      Object.entries(pin.sentence.response.attributes).slice(0, 3).map(([k, v]) => (
                        <Badge key={k} variant="secondary" className="text-xs">{v}</Badge>
                      ))}
                  </div>
                  {pin.note && <p className="text-xs text-gray-400 mt-2">📌 {pin.note}</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Risks */}
        {risks.length > 0 && (
          <section>
            <h2 className="text-xl font-bold text-gray-900 mb-4 flex items-center gap-2">
              <span className="bg-red-100 text-red-700 rounded-lg px-3 py-1 text-sm">RISK</span>
              留意事項・限界
            </h2>
            <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-3">
              {risks.map((ins) => (
                <div key={ins.id} className="flex items-start gap-3">
                  <span className="text-orange-400 mt-0.5">⚠</span>
                  <div>
                    <p className="text-sm font-medium text-gray-800">{ins.title}</p>
                    <p className="text-xs text-gray-500">確信度:低 (N={ins.mentionCount}件) — データ不足により追加調査を推奨</p>
                  </div>
                </div>
              ))}
              <div className="flex items-start gap-3 pt-2 border-t border-gray-100">
                <span className="text-blue-400 mt-0.5">ℹ</span>
                <p className="text-xs text-gray-500">
                  本分析は提供データに基づくものです。セグメントによってN数が異なるため、
                  全体への一般化には追加調査が必要な場合があります。
                </p>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
