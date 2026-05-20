"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

interface Dataset {
  id: string;
  originalFileName: string;
  rowCount: number;
  uploadedAt: string;
  profileData?: { totalRows: number; validRows: number; excludedRows: number; sentenceCount: number };
}

interface AnalysisRun {
  id: string;
  frameworks: string[];
  status: string;
  createdAt: string;
  completedAt?: string;
}

interface Project {
  id: string;
  name: string;
  description?: string;
  industry?: string;
  serviceDesc?: string;
  tags: string[];
  datasets: Dataset[];
  analysisRuns: AnalysisRun[];
}

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  pending: { label: "待機中", color: "bg-yellow-100 text-yellow-700" },
  running: { label: "分析中", color: "bg-blue-100 text-blue-700" },
  completed: { label: "完了", color: "bg-green-100 text-green-700" },
  failed: { label: "失敗", color: "bg-red-100 text-red-700" },
};

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/projects/${id}`)
      .then((r) => r.json())
      .then(setProject)
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    if (!project) return;
    const running = project.analysisRuns.some((r) => r.status === "running" || r.status === "pending");
    if (!running) return;
    const timer = setInterval(() => {
      fetch(`/api/projects/${id}`)
        .then((r) => r.json())
        .then(setProject);
    }, 5000);
    return () => clearInterval(timer);
  }, [id, project]);

  if (loading) return <div className="p-8 text-gray-400">読み込み中...</div>;
  if (!project) return <div className="p-8 text-red-500">プロジェクトが見つかりません</div>;

  return (
    <div className="p-8">
      <div className="mb-6">
        <Link href="/projects" className="text-sm text-indigo-600 hover:underline">
          ← プロジェクト一覧
        </Link>
        <div className="flex items-start justify-between mt-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{project.name}</h1>
            {project.description && <p className="text-sm text-gray-500 mt-1">{project.description}</p>}
            <div className="flex flex-wrap gap-1 mt-2">
              {project.tags.map((t) => (
                <Badge key={t} variant="secondary" className="text-xs">{t}</Badge>
              ))}
              {project.industry && (
                <Badge variant="outline" className="text-xs">{project.industry}</Badge>
              )}
            </div>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button
              variant="outline"
              onClick={() => router.push(`/projects/${id}/upload`)}
            >
              データ追加
            </Button>
            {project.datasets.length > 0 && (
              <>
                <Button
                  variant="outline"
                  onClick={() => router.push(`/projects/${id}/textmining`)}
                >
                  テキストマイニング
                </Button>
                <Button
                  variant="outline"
                  onClick={() => router.push(`/projects/${id}/journey`)}
                >
                  ジャーニーマップ
                </Button>
                <Button
                  className="bg-indigo-600 hover:bg-indigo-700"
                  onClick={() => router.push(`/projects/${id}/design`)}
                >
                  AI分析
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">概要</TabsTrigger>
          <TabsTrigger value="datasets">データセット ({project.datasets.length})</TabsTrigger>
          <TabsTrigger value="runs">分析履歴 ({project.analysisRuns.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
            {[
              { label: "データセット", value: project.datasets.length },
              {
                label: "総データ件数",
                value: project.datasets.reduce((s, d) => s + d.rowCount, 0),
              },
              { label: "分析実行回数", value: project.analysisRuns.length },
              {
                label: "完了した分析",
                value: project.analysisRuns.filter((r) => r.status === "completed").length,
              },
            ].map(({ label, value }) => (
              <div key={label} className="bg-white rounded-xl border border-gray-200 p-4">
                <p className="text-xs text-gray-500">{label}</p>
                <p className="text-2xl font-bold text-gray-900 mt-1">{value}</p>
              </div>
            ))}
          </div>

          {project.datasets.length === 0 && (
            <div className="text-center py-16 bg-white rounded-xl border border-dashed border-gray-300">
              <div className="text-4xl mb-3">📂</div>
              <p className="font-medium text-gray-600">データがまだありません</p>
              <p className="text-sm text-gray-400 mt-1">まずCSV/Excelをアップロードしてください</p>
              <Button
                className="mt-4 bg-indigo-600 hover:bg-indigo-700"
                onClick={() => router.push(`/projects/${id}/upload`)}
              >
                データをアップロード
              </Button>
            </div>
          )}
        </TabsContent>

        <TabsContent value="datasets" className="mt-6">
          <div className="space-y-3">
            {project.datasets.map((d) => (
              <div key={d.id} className="bg-white rounded-xl border border-gray-200 p-4 flex items-center justify-between">
                <div>
                  <p className="font-medium text-sm text-gray-900">{d.originalFileName}</p>
                  {d.profileData && (
                    <p className="text-xs text-gray-500 mt-1">
                      総件数 {d.profileData.totalRows} / 有効 {d.profileData.validRows} / 文分割後 {d.profileData.sentenceCount}文
                    </p>
                  )}
                </div>
                <p className="text-xs text-gray-400">
                  {new Date(d.uploadedAt).toLocaleDateString("ja-JP")}
                </p>
              </div>
            ))}
            {project.datasets.length === 0 && (
              <p className="text-sm text-gray-400 text-center py-8">データセットがありません</p>
            )}
          </div>
        </TabsContent>

        <TabsContent value="runs" className="mt-6">
          <div className="space-y-3">
            {project.analysisRuns.map((r) => {
              const s = STATUS_LABELS[r.status] || STATUS_LABELS.pending;
              return (
                <div key={r.id} className="bg-white rounded-xl border border-gray-200 p-4 flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${s.color}`}>
                        {s.label}
                      </span>
                      <span className="text-xs text-gray-400">
                        {new Date(r.createdAt).toLocaleString("ja-JP")}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {r.frameworks.map((f) => (
                        <Badge key={f} variant="outline" className="text-xs">{f}</Badge>
                      ))}
                    </div>
                  </div>
                  {r.status === "completed" && (
                    <Link href={`/projects/${id}/analysis/${r.id}`}>
                      <Button size="sm" variant="outline">結果を見る</Button>
                    </Link>
                  )}
                  {(r.status === "running" || r.status === "pending") && (
                    <div className="text-xs text-blue-500 animate-pulse">処理中...</div>
                  )}
                </div>
              );
            })}
            {project.analysisRuns.length === 0 && (
              <p className="text-sm text-gray-400 text-center py-8">分析履歴がありません</p>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
