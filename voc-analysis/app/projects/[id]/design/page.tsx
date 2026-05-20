"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

interface Framework {
  id: string;
  name: string;
  description: string;
  icon: string;
  color: string;
}

interface Dataset {
  id: string;
  originalFileName: string;
  rowCount: number;
  profileData?: { sentenceCount: number };
}

interface Project {
  id: string;
  name: string;
  industry?: string;
  serviceDesc?: string;
  datasets: Dataset[];
}

export default function DesignPage() {
  const { id: projectId } = useParams<{ id: string }>();
  const router = useRouter();
  const [frameworks, setFrameworks] = useState<Framework[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [selectedFrameworks, setSelectedFrameworks] = useState<string[]>([]);
  const [selectedDatasets, setSelectedDatasets] = useState<string[]>([]);
  const [segmentAxes, setSegmentAxes] = useState<string[]>([]);
  const [segmentInput, setSegmentInput] = useState("");
  const [running, setRunning] = useState(false);

  useEffect(() => {
    fetch("/api/frameworks").then((r) => r.json()).then(setFrameworks);
    fetch(`/api/projects/${projectId}`).then((r) => r.json()).then((p) => {
      setProject(p);
      setSelectedDatasets(p.datasets.map((d: Dataset) => d.id));
    });
  }, [projectId]);

  function toggleFramework(id: string) {
    setSelectedFrameworks((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function addSegment() {
    if (segmentInput.trim() && segmentAxes.length < 2 && !segmentAxes.includes(segmentInput.trim())) {
      setSegmentAxes((prev) => [...prev, segmentInput.trim()]);
      setSegmentInput("");
    }
  }

  const totalSentences = project?.datasets
    .filter((d) => selectedDatasets.includes(d.id))
    .reduce((s, d) => s + (d.profileData?.sentenceCount || 0), 0) || 0;

  const estimatedMinutes = Math.ceil((totalSentences * selectedFrameworks.length * 0.1) / 60);

  async function startAnalysis() {
    if (!selectedFrameworks.length || !selectedDatasets.length) {
      toast.error("フレームワークとデータセットを選択してください");
      return;
    }
    setRunning(true);
    try {
      const res = await fetch("/api/analysis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          datasetIds: selectedDatasets,
          frameworks: selectedFrameworks,
          segmentAxes,
        }),
      });
      if (res.ok) {
        toast.success("分析を開始しました。完了後に結果を確認できます。");
        router.push(`/projects/${projectId}`);
      } else {
        const err = await res.json();
        toast.error(err.error || "分析の開始に失敗しました");
      }
    } finally {
      setRunning(false);
    }
  }

  if (!project) return <div className="p-8 text-gray-400">読み込み中...</div>;

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <Link href={`/projects/${projectId}`} className="text-sm text-indigo-600 hover:underline">
        ← プロジェクトに戻る
      </Link>
      <h1 className="text-2xl font-bold text-gray-900 mt-4 mb-2">分析設計</h1>
      <p className="text-sm text-gray-500 mb-8">分析に使うフレームワークとデータを選択してください</p>

      {/* Dataset selection */}
      <section className="bg-white rounded-xl border border-gray-200 p-6 mb-6">
        <h2 className="font-semibold text-gray-900 mb-4">対象データセット</h2>
        <div className="space-y-2">
          {project.datasets.map((d) => (
            <label key={d.id} className="flex items-center gap-3 cursor-pointer p-3 rounded-lg hover:bg-gray-50">
              <input
                type="checkbox"
                checked={selectedDatasets.includes(d.id)}
                onChange={(e) =>
                  setSelectedDatasets((prev) =>
                    e.target.checked ? [...prev, d.id] : prev.filter((x) => x !== d.id)
                  )
                }
                className="accent-indigo-600"
              />
              <div>
                <p className="text-sm font-medium text-gray-900">{d.originalFileName}</p>
                <p className="text-xs text-gray-500">
                  {d.rowCount}件 / {d.profileData?.sentenceCount || 0}文
                </p>
              </div>
            </label>
          ))}
        </div>
        {totalSentences > 0 && (
          <p className="text-xs text-indigo-600 mt-3 font-medium">
            合計 {totalSentences}文を分析対象とします
          </p>
        )}
      </section>

      {/* Framework selection */}
      <section className="bg-white rounded-xl border border-gray-200 p-6 mb-6">
        <h2 className="font-semibold text-gray-900 mb-2">分析フレームワーク（複数選択可）</h2>
        <p className="text-xs text-gray-500 mb-4">各フレームワークは独立して実行され、同一データから異なる視点で示唆を抽出します</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {frameworks.map((fw) => {
            const selected = selectedFrameworks.includes(fw.id);
            return (
              <button
                key={fw.id}
                onClick={() => toggleFramework(fw.id)}
                className={`text-left p-4 rounded-xl border-2 transition-all ${
                  selected
                    ? "border-indigo-500 bg-indigo-50"
                    : "border-gray-200 bg-white hover:border-gray-300"
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium text-sm text-gray-900">{fw.name}</span>
                  {selected && <span className="text-indigo-600 text-xs font-bold">✓ 選択中</span>}
                </div>
                <p className="text-xs text-gray-500 leading-relaxed">{fw.description}</p>
              </button>
            );
          })}
        </div>
        {selectedFrameworks.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1">
            {selectedFrameworks.map((id) => {
              const fw = frameworks.find((f) => f.id === id);
              return fw ? <Badge key={id} className="text-xs bg-indigo-100 text-indigo-700 hover:bg-indigo-100">{fw.name}</Badge> : null;
            })}
          </div>
        )}
      </section>

      {/* Segment axes */}
      <section className="bg-white rounded-xl border border-gray-200 p-6 mb-6">
        <h2 className="font-semibold text-gray-900 mb-2">セグメント軸（最大2軸）</h2>
        <p className="text-xs text-gray-500 mb-4">属性列名を入力すると、セグメント別の比較分析が有効になります</p>
        <div className="flex gap-2 mb-3">
          <input
            value={segmentInput}
            onChange={(e) => setSegmentInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addSegment()}
            placeholder="例: 年代、プラン、NPS区分"
            className="flex-1 text-sm border border-gray-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-300"
            disabled={segmentAxes.length >= 2}
          />
          <Button variant="outline" onClick={addSegment} disabled={segmentAxes.length >= 2}>
            追加
          </Button>
        </div>
        <div className="flex gap-2">
          {segmentAxes.map((a) => (
            <Badge
              key={a}
              className="cursor-pointer bg-purple-100 text-purple-700 hover:bg-purple-200"
              onClick={() => setSegmentAxes((prev) => prev.filter((x) => x !== a))}
            >
              {a} ✕
            </Badge>
          ))}
        </div>
      </section>

      {/* Run button */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-gray-900">
              {selectedFrameworks.length}フレームワーク × {totalSentences}文
            </p>
            {estimatedMinutes > 0 && (
              <p className="text-xs text-gray-500 mt-1">
                推定処理時間: 約{estimatedMinutes}〜{estimatedMinutes * 2}分
                （バックグラウンドで実行され、ページを閉じても継続します）
              </p>
            )}
          </div>
          <Button
            onClick={startAnalysis}
            disabled={running || !selectedFrameworks.length || !selectedDatasets.length}
            className="bg-indigo-600 hover:bg-indigo-700 px-8"
            size="lg"
          >
            {running ? "開始中..." : "分析実行"}
          </Button>
        </div>
      </div>
    </div>
  );
}
