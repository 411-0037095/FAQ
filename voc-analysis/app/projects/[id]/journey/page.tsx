"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

// ─── テンプレート定義 ───────────────────────────────────────────────
const TEMPLATES = [
  {
    id: "btoc",
    label: "BtoC購買",
    phases: [
      { name: "認知", emoji: "👀", order: 1 },
      { name: "興味・関心", emoji: "🤔", order: 2 },
      { name: "比較・検討", emoji: "⚖️", order: 3 },
      { name: "購入", emoji: "🛒", order: 4 },
      { name: "利用", emoji: "✨", order: 5 },
      { name: "継続・推奨", emoji: "💬", order: 6 },
    ],
  },
  {
    id: "saas",
    label: "SaaS継続利用",
    phases: [
      { name: "認知", emoji: "👀", order: 1 },
      { name: "トライアル", emoji: "🧪", order: 2 },
      { name: "契約", emoji: "📝", order: 3 },
      { name: "オンボーディング", emoji: "🚀", order: 4 },
      { name: "活用", emoji: "💡", order: 5 },
      { name: "更新/解約", emoji: "🔄", order: 6 },
    ],
  },
  {
    id: "churn",
    label: "解約分析",
    phases: [
      { name: "契約開始", emoji: "📝", order: 1 },
      { name: "初期利用", emoji: "🌱", order: 2 },
      { name: "不満蓄積", emoji: "😞", order: 3 },
      { name: "解約検討", emoji: "💭", order: 4 },
      { name: "解約", emoji: "❌", order: 5 },
    ],
  },
  { id: "custom", label: "カスタム", phases: [] },
];

// ─── 型定義 ────────────────────────────────────────────────────────
interface PhaseInsight {
  mainTheme: string;
  emotion: string;
  topPain: string | null;
  topGain: string | null;
  recommendation: string;
  priority: "high" | "medium" | "low";
}

interface Sentence {
  id: string;
  text: string;
  sentiment: string | null;
  sentimentScore: number | null;
}

interface Mapping {
  id: string;
  sentenceId: string;
  isManual: boolean;
  sentence: Sentence;
}

interface Phase {
  id: string;
  name: string;
  order: number;
  emoji: string | null;
  description: string | null;
  mappings: Mapping[];
}

interface JourneyMap {
  id: string;
  name: string;
  phases: Phase[];
}

interface Dataset {
  id: string;
  originalFileName: string;
  rowCount: number;
}

// ─── ユーティリティ ─────────────────────────────────────────────────
function parseInsight(description: string | null): PhaseInsight | null {
  if (!description) return null;
  try {
    const p = JSON.parse(description);
    if (p && p.mainTheme) return p as PhaseInsight;
    return null;
  } catch {
    return null;
  }
}

function avgSentiment(mappings: Mapping[]): number | null {
  const scores = mappings
    .map((m) => m.sentence.sentimentScore)
    .filter((s): s is number => s !== null);
  if (scores.length === 0) return null;
  return scores.reduce((a, b) => a + b, 0) / scores.length;
}

function sentimentBadge(score: number | null) {
  if (score === null) return { label: "未判定", cls: "bg-gray-100 text-gray-400" };
  if (score >= 0.3) return { label: "ポジティブ", cls: "bg-indigo-100 text-indigo-700" };
  if (score <= -0.3) return { label: "ネガティブ", cls: "bg-red-100 text-red-700" };
  return { label: "ニュートラル", cls: "bg-gray-100 text-gray-600" };
}

function priorityColor(priority?: string) {
  if (priority === "high") return "bg-red-100 text-red-700 border-red-200";
  if (priority === "medium") return "bg-yellow-100 text-yellow-700 border-yellow-200";
  return "bg-green-100 text-green-700 border-green-200";
}

function priorityLabel(priority?: string) {
  if (priority === "high") return "優先度:高";
  if (priority === "medium") return "優先度:中";
  return "優先度:低";
}

function getPains(mappings: Mapping[]): Sentence[] {
  return mappings
    .map((m) => m.sentence)
    .filter((s) => s.sentiment === "negative")
    .sort((a, b) => (a.sentimentScore ?? 0) - (b.sentimentScore ?? 0))
    .slice(0, 3);
}

// ─── メインコンポーネント ────────────────────────────────────────────
export default function JourneyPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [maps, setMaps] = useState<JourneyMap[]>([]);
  const [selectedMap, setSelectedMap] = useState<JourneyMap | null>(null);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [selectedDataset, setSelectedDataset] = useState("");
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeStep, setAnalyzeStep] = useState(0);
  const [drillPhase, setDrillPhase] = useState<Phase | null>(null);
  const [editingPhaseId, setEditingPhaseId] = useState<string | null>(null);
  const [editPhaseName, setEditPhaseName] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [newMapName, setNewMapName] = useState("カスタマージャーニーマップ");
  const [selectedTemplate, setSelectedTemplate] = useState(TEMPLATES[0]);
  const [customPhaseName, setCustomPhaseName] = useState("");

  const ANALYZE_STEPS = [
    "📊 データを読み込み中...",
    "🔍 フェーズを発見中...",
    "🗺️ 発言をフェーズにマッピング中...",
    "💡 フェーズごとのインサイトを生成中...",
  ];

  // ─── データ取得 ──────────────────────────────────────────────────
  const fetchData = useCallback(async () => {
    const [projectRes, mapsRes] = await Promise.all([
      fetch(`/api/projects/${id}`).then((r) => r.json()),
      fetch(`/api/journey?projectId=${id}`).then((r) => r.json()),
    ]);
    setDatasets(projectRes.datasets ?? []);
    if (projectRes.datasets?.length > 0) {
      setSelectedDataset((prev) => prev || projectRes.datasets[0].id);
    }
    const maps: JourneyMap[] = Array.isArray(mapsRes) ? mapsRes : [];
    setMaps(maps);
    // 常にサーバーの最新データで selectedMap を更新する
    if (maps.length > 0) {
      setSelectedMap((prev) => {
        if (!prev) return maps[0];
        // 現在選択中のマップを最新版に差し替え（フェーズ・マッピングも更新される）
        return maps.find((m) => m.id === prev.id) ?? maps[0];
      });
    }
    setLoading(false);
  }, [id]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // ─── フェーズあり後の最新マップ取得 ─────────────────────────────
  const refreshSelectedMap = useCallback(async (mapId: string) => {
    const res = await fetch(`/api/journey/${mapId}`);
    const updated = await res.json();
    setSelectedMap(updated);
    setMaps((prev) => prev.map((m) => (m.id === mapId ? updated : m)));
  }, []);

  // ─── AI 完全自動分析（フェーズ発見 → マッピング → インサイト） ───
  const runAutoDecompose = async () => {
    if (!selectedDataset) {
      toast.error("データセットを選択してください");
      return;
    }

    setAnalyzing(true);
    setAnalyzeStep(0);

    try {
      // マップがなければ自動作成
      let mapId = selectedMap?.id;
      if (!mapId) {
        setAnalyzeStep(0);
        const createRes = await fetch("/api/journey", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId: id, name: "AI自動分析マップ", phases: [] }),
        });
        const newMap = await createRes.json();
        mapId = newMap.id;
        setMaps((prev) => [newMap, ...prev]);
        setSelectedMap(newMap);
      }

      // ステップ表示用タイマー（演出）
      const stepTimer = setInterval(() => {
        setAnalyzeStep((s) => Math.min(s + 1, ANALYZE_STEPS.length - 1));
      }, 8000);

      const res = await fetch(`/api/journey/${mapId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "autoDecompose", datasetId: selectedDataset }),
      });

      clearInterval(stepTimer);

      if (!res.ok) {
        const text = await res.text();
        let msg = "分析に失敗しました";
        try { msg = JSON.parse(text).error ?? msg; } catch { msg = text || msg; }
        toast.error(msg);
        return;
      }

      const result = await res.json();
      await refreshSelectedMap(mapId!);
      toast.success(`分析完了: ${result.phases}フェーズ発見・${result.processed}件マッピング`);
    } catch (e) {
      toast.error(`エラー: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setAnalyzing(false);
      setAnalyzeStep(0);
    }
  };

  // ─── フェーズ追加 ────────────────────────────────────────────────
  const addPhase = async () => {
    if (!selectedMap || !customPhaseName.trim()) return;
    const res = await fetch(`/api/journey/${selectedMap.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "addPhase", name: customPhaseName }),
    });
    const phase = await res.json();
    setSelectedMap((prev) =>
      prev ? { ...prev, phases: [...prev.phases, { ...phase, mappings: [] }] } : prev
    );
    setCustomPhaseName("");
  };

  // ─── フェーズ名更新 ──────────────────────────────────────────────
  const updatePhase = async (phaseId: string, name: string) => {
    if (!selectedMap) return;
    await fetch(`/api/journey/${selectedMap.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "updatePhase", phaseId, name }),
    });
    setSelectedMap((prev) =>
      prev ? { ...prev, phases: prev.phases.map((p) => (p.id === phaseId ? { ...p, name } : p)) } : prev
    );
    setEditingPhaseId(null);
  };

  // ─── テンプレートからマップ作成 ─────────────────────────────────
  const createMap = async () => {
    const phases = selectedTemplate.id === "custom" ? [] : selectedTemplate.phases;
    const res = await fetch("/api/journey", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: id, name: newMapName, phases }),
    });
    const map = await res.json();
    setMaps((prev) => [map, ...prev]);
    setSelectedMap(map);
    setShowCreate(false);
  };

  if (loading) return <div className="p-8 text-gray-400">読み込み中...</div>;

  const phases = selectedMap?.phases ?? [];
  const totalMappings = phases.reduce((s, p) => s + p.mappings.length, 0);
  const highPriorityPhases = phases.filter((p) => parseInsight(p.description)?.priority === "high");

  // 感情曲線
  const emotionScores = phases.map((p) => avgSentiment(p.mappings));
  const sparkW = Math.max(320, phases.length * 90);
  const sparkH = 64;
  const toY = (s: number | null) => sparkH / 2 - ((s ?? 0) * sparkH) / 2.5;
  const sparkPath =
    phases.length > 1
      ? phases
          .map((_, i) => {
            const x = (i / (phases.length - 1)) * (sparkW - 24) + 12;
            return `${i === 0 ? "M" : "L"} ${x} ${toY(emotionScores[i])}`;
          })
          .join(" ")
      : "";

  return (
    <div className="p-6 max-w-full">
      {/* ─── ヘッダー ─── */}
      <div className="mb-6 flex items-start justify-between flex-wrap gap-3">
        <div>
          <Link href={`/projects/${id}`} className="text-sm text-indigo-600 hover:underline">
            ← プロジェクトに戻る
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-2">カスタマージャーニー分析</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            データからフェーズを自動発見し、顧客体験を可視化します
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={() => router.push(`/projects/${id}/textmining`)}>
            テキストマイニング
          </Button>
          <Button variant="outline" size="sm" onClick={() => setShowCreate(true)}>
            テンプレートから作成
          </Button>
        </div>
      </div>

      {/* ─── マップ選択タブ ─── */}
      {maps.length > 0 && (
        <div className="flex gap-2 mb-5 flex-wrap">
          {maps.map((m) => (
            <button
              key={m.id}
              onClick={() => setSelectedMap(m)}
              className={`text-sm px-4 py-1.5 rounded-full border transition-colors ${
                selectedMap?.id === m.id
                  ? "bg-indigo-600 text-white border-indigo-600"
                  : "bg-white text-gray-600 border-gray-300 hover:border-indigo-400"
              }`}
            >
              {m.name}
            </button>
          ))}
        </div>
      )}

      {/* ─── データセット選択 + AIボタン ─── */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-5 flex flex-wrap gap-4 items-end">
        <div>
          <label className="text-xs font-medium text-gray-500 block mb-1">対象データセット</label>
          {datasets.length === 0 ? (
            <div className="text-sm text-orange-600 bg-orange-50 rounded-lg px-3 py-1.5">
              データセットがありません —{" "}
              <Link href={`/projects/${id}/upload`} className="underline font-medium">
                データをアップロード
              </Link>
            </div>
          ) : (
            <select
              className="text-sm border border-gray-300 rounded-lg px-3 py-1.5"
              value={selectedDataset}
              onChange={(e) => setSelectedDataset(e.target.value)}
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.originalFileName}（{d.rowCount}件）
                </option>
              ))}
            </select>
          )}
        </div>

        <Button
          onClick={runAutoDecompose}
          disabled={analyzing || !selectedDataset}
          className="bg-indigo-600 hover:bg-indigo-700 gap-2"
        >
          {analyzing ? (
            <>
              <span className="animate-spin">⟳</span>
              {ANALYZE_STEPS[analyzeStep]}
            </>
          ) : (
            "🤖 AIでフェーズを自動発見・分析"
          )}
        </Button>

        {totalMappings > 0 && (
          <div className="ml-auto text-xs text-gray-400 self-center">
            総マッピング {totalMappings}件 /{" "}
            {phases.length}フェーズ
            {highPriorityPhases.length > 0 && (
              <span className="ml-2 text-red-500 font-medium">
                ⚠ 優先度:高 {highPriorityPhases.length}フェーズ
              </span>
            )}
          </div>
        )}
      </div>

      {/* ─── ローディングオーバーレイ ─── */}
      {analyzing && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-6 mb-5 text-center">
          <div className="text-3xl mb-3 animate-pulse">🤖</div>
          <p className="font-semibold text-indigo-800 mb-1">
            {ANALYZE_STEPS[analyzeStep]}
          </p>
          <p className="text-sm text-indigo-600">
            データ量によって30〜90秒かかります。このままお待ちください。
          </p>
          <div className="flex justify-center gap-1 mt-4">
            {ANALYZE_STEPS.map((_, i) => (
              <div
                key={i}
                className={`h-2 rounded-full transition-all duration-500 ${
                  i <= analyzeStep ? "bg-indigo-500 w-8" : "bg-indigo-200 w-4"
                }`}
              />
            ))}
          </div>
        </div>
      )}

      {/* ─── マップがない場合の空状態 ─── */}
      {!analyzing && maps.length === 0 && (
        <div className="text-center py-20 bg-white rounded-xl border-2 border-dashed border-indigo-200">
          <div className="text-5xl mb-4">🗺️</div>
          <h3 className="font-semibold text-gray-700 text-lg mb-2">
            ジャーニーマップがありません
          </h3>
          <p className="text-sm text-gray-500 mb-6 max-w-md mx-auto">
            「AIでフェーズを自動発見・分析」ボタンを押すと、アップロード済みのデータから
            顧客ジャーニーのフェーズを自動的に発見し、分析します。
          </p>
          <Button
            onClick={runAutoDecompose}
            disabled={!selectedDataset}
            className="bg-indigo-600 hover:bg-indigo-700 text-base px-8 py-3 h-auto"
          >
            🤖 AIでフェーズを自動発見・分析
          </Button>
          {!selectedDataset && (
            <p className="text-xs text-orange-500 mt-3">
              先にデータをアップロードしてください
            </p>
          )}
        </div>
      )}

      {/* ─── フェーズなし（マップはある） ─── */}
      {!analyzing && selectedMap && phases.length === 0 && (
        <div className="text-center py-16 bg-white rounded-xl border border-dashed border-gray-300">
          <div className="text-4xl mb-3">📋</div>
          <p className="font-medium text-gray-600 mb-4">フェーズが定義されていません</p>
          <Button
            onClick={runAutoDecompose}
            disabled={!selectedDataset}
            className="bg-indigo-600 hover:bg-indigo-700"
          >
            🤖 AIでフェーズを自動発見・分析
          </Button>
        </div>
      )}

      {/* ─── ジャーニーマップ本体 ─── */}
      {!analyzing && selectedMap && phases.length > 0 && (
        <>
          {/* 感情曲線 */}
          {totalMappings > 0 && (
            <div className="bg-white rounded-xl border border-gray-200 p-4 mb-4 overflow-x-auto">
              <p className="text-xs font-semibold text-gray-500 mb-3 flex items-center gap-2">
                感情曲線
                <span className="text-gray-300 font-normal">
                  上 = ポジティブ / 下 = ネガティブ
                </span>
              </p>
              <svg width={sparkW} height={sparkH} className="overflow-visible">
                {/* ゼロライン */}
                <line x1={12} y1={sparkH / 2} x2={sparkW - 12} y2={sparkH / 2}
                  stroke="#e5e7eb" strokeWidth={1} strokeDasharray="4" />
                {/* 曲線 */}
                {sparkPath && (
                  <path d={sparkPath} fill="none" stroke="#6366f1" strokeWidth={2.5}
                    strokeLinecap="round" strokeLinejoin="round" />
                )}
                {/* ポイント */}
                {phases.map((p, i) => {
                  const x = phases.length > 1
                    ? (i / (phases.length - 1)) * (sparkW - 24) + 12
                    : sparkW / 2;
                  const s = emotionScores[i];
                  const fill = s === null ? "#9ca3af" : s >= 0.3 ? "#6366f1" : s <= -0.3 ? "#ef4444" : "#9ca3af";
                  return (
                    <g key={p.id}>
                      <circle cx={x} cy={toY(s)} r={6} fill={fill} />
                      <text x={x} y={sparkH - 2} textAnchor="middle" fontSize={10} fill="#9ca3af">
                        {p.emoji ?? "📍"}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}

          {/* フェーズテーブル */}
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white mb-4">
            <table
              className="border-collapse"
              style={{ minWidth: phases.length * 220 + 120 }}
            >
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="w-28 py-3 px-3 text-xs font-semibold text-gray-500 text-left border-r border-gray-100 sticky left-0 bg-gray-50 z-10">
                    レーン
                  </th>
                  {phases.map((p) => {
                    const insight = parseInsight(p.description);
                    return (
                      <th key={p.id} className="py-3 px-3 border-r border-gray-100 last:border-r-0 align-top"
                        style={{ minWidth: 210 }}>
                        {editingPhaseId === p.id ? (
                          <div className="flex items-center gap-1">
                            <input
                              className="text-sm border border-gray-300 rounded px-2 py-0.5 w-full"
                              value={editPhaseName}
                              onChange={(e) => setEditPhaseName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") updatePhase(p.id, editPhaseName);
                                if (e.key === "Escape") setEditingPhaseId(null);
                              }}
                              autoFocus
                            />
                            <button onClick={() => updatePhase(p.id, editPhaseName)}
                              className="text-indigo-600 text-xs whitespace-nowrap">保存</button>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center gap-1 cursor-pointer"
                            onDoubleClick={() => { setEditingPhaseId(p.id); setEditPhaseName(p.name); }}
                            title="ダブルクリックで名前を編集">
                            <span className="text-2xl">{p.emoji ?? "📍"}</span>
                            <span className="text-sm font-semibold text-gray-800 text-center leading-snug">
                              {p.name}
                            </span>
                            <div className="flex items-center gap-1 flex-wrap justify-center">
                              <span className="text-xs text-gray-400">{p.mappings.length}件</span>
                              {insight && (
                                <span className={`text-[10px] px-1.5 py-0.5 rounded-full border font-medium ${priorityColor(insight.priority)}`}>
                                  {priorityLabel(insight.priority)}
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </th>
                    );
                  })}
                  <th className="py-3 px-2 w-16 bg-gray-50">
                    <button
                      className="text-xs text-indigo-600 hover:underline"
                      onClick={() => {
                        const n = prompt("新しいフェーズ名:");
                        if (n?.trim()) { setCustomPhaseName(n.trim()); }
                      }}
                    >
                      +追加
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>

                {/* 感情スコア行 */}
                <JourneyRow label="感情" emoji="💭" phases={phases} renderCell={(p) => {
                  const badge = sentimentBadge(avgSentiment(p.mappings));
                  return (
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${badge.cls}`}>
                      {badge.label}
                    </span>
                  );
                }} />

                {/* AIインサイト行 */}
                <JourneyRow label="AIインサイト" emoji="💡" phases={phases} renderCell={(p) => {
                  const ins = parseInsight(p.description);
                  if (!ins) {
                    return <p className="text-xs text-gray-300 text-center py-1">分析未実行</p>;
                  }
                  return (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-gray-700">{ins.mainTheme}</p>
                      <p className="text-xs text-indigo-600 bg-indigo-50 rounded px-1.5 py-0.5">
                        感情: {ins.emotion}
                      </p>
                      {ins.topGain && (
                        <p className="text-xs text-indigo-700 bg-indigo-50/70 rounded px-1.5 py-0.5 border border-indigo-100">
                          ✅ {ins.topGain}
                        </p>
                      )}
                    </div>
                  );
                }} />

                {/* 代表発言行 */}
                <JourneyRow label="代表発言" emoji="💬" phases={phases} renderCell={(p) => (
                  <div className="space-y-1">
                    {p.mappings.slice(0, 2).map((m) => (
                      <div key={m.id}
                        className="text-xs text-gray-600 bg-gray-50 rounded p-1.5 line-clamp-2 cursor-pointer hover:bg-indigo-50 transition-colors"
                        onClick={() => setDrillPhase(p)}>
                        "{m.sentence.text}"
                      </div>
                    ))}
                    {p.mappings.length > 2 && (
                      <button className="text-xs text-indigo-500 hover:underline"
                        onClick={() => setDrillPhase(p)}>
                        + {p.mappings.length - 2}件を表示
                      </button>
                    )}
                    {p.mappings.length === 0 && (
                      <p className="text-xs text-gray-300 text-center py-2">発言なし</p>
                    )}
                  </div>
                )} />

                {/* ペインポイント行 */}
                <JourneyRow label="ペインポイント" emoji="😞" bgClass="bg-red-50/30" phases={phases}
                  renderCell={(p) => {
                    const ins = parseInsight(p.description);
                    const pains = getPains(p.mappings);
                    return (
                      <div className="space-y-1">
                        {ins?.topPain && (
                          <div className="text-xs text-red-700 bg-red-50 rounded p-1.5 border border-red-100 font-medium">
                            ⚠ {ins.topPain}
                          </div>
                        )}
                        {pains.slice(0, ins?.topPain ? 1 : 2).map((s) => (
                          <div key={s.id} className="text-xs text-red-600 bg-red-50/60 rounded p-1.5 line-clamp-2">
                            {s.text}
                          </div>
                        ))}
                        {!ins?.topPain && pains.length === 0 && (
                          <p className="text-xs text-gray-300 text-center py-1">—</p>
                        )}
                      </div>
                    );
                  }}
                />

                {/* 推奨アクション行 */}
                <JourneyRow label="推奨アクション" emoji="🎯" bgClass="bg-indigo-50/20" phases={phases}
                  renderCell={(p) => {
                    const ins = parseInsight(p.description);
                    if (!ins?.recommendation) {
                      return <p className="text-xs text-gray-300 text-center py-1">—</p>;
                    }
                    return (
                      <div className={`text-xs rounded p-2 border ${priorityColor(ins.priority)}`}>
                        {ins.recommendation}
                      </div>
                    );
                  }}
                />

                {/* 発言件数行 */}
                <JourneyRow label="発言件数" emoji="📊" bgClass="bg-gray-50/50" phases={phases}
                  renderCell={(p) => (
                    <div className="text-center">
                      <span className="text-2xl font-bold text-indigo-600">{p.mappings.length}</span>
                      <span className="text-xs text-gray-400 ml-1">件</span>
                    </div>
                  )}
                />
              </tbody>
            </table>
          </div>

          {/* フェーズ追加 */}
          <div className="flex gap-2 mb-6">
            <input
              className="text-sm border border-gray-300 rounded-lg px-3 py-1.5 flex-1 max-w-xs"
              placeholder="新しいフェーズ名..."
              value={customPhaseName}
              onChange={(e) => setCustomPhaseName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addPhase()}
            />
            <Button variant="outline" size="sm" onClick={addPhase} disabled={!customPhaseName.trim()}>
              フェーズ追加
            </Button>
          </div>

          {/* ─── 分析サマリーパネル ─── */}
          {phases.some((p) => parseInsight(p.description)) && (
            <div className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
              <h2 className="text-base font-bold text-gray-800 mb-4 flex items-center gap-2">
                📋 ジャーニー分析サマリー
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 優先改善フェーズ */}
                <div className="bg-red-50 rounded-lg p-4 border border-red-100">
                  <h3 className="text-xs font-semibold text-red-700 mb-2">⚠ 優先改善フェーズ</h3>
                  {highPriorityPhases.length > 0 ? (
                    <ul className="space-y-1.5">
                      {highPriorityPhases.map((p) => {
                        const ins = parseInsight(p.description)!;
                        return (
                          <li key={p.id} className="text-xs text-red-800">
                            <span className="font-medium">{p.emoji} {p.name}</span>
                            {ins.topPain && (
                              <span className="text-red-600 ml-1">— {ins.topPain}</span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="text-xs text-red-500">優先度:高のフェーズなし</p>
                  )}
                </div>

                {/* 推奨アクション一覧 */}
                <div className="bg-indigo-50 rounded-lg p-4 border border-indigo-100">
                  <h3 className="text-xs font-semibold text-indigo-700 mb-2">🎯 推奨アクション（優先順）</h3>
                  <ol className="space-y-1.5">
                    {phases
                      .map((p) => ({ p, ins: parseInsight(p.description) }))
                      .filter(({ ins }) => ins?.recommendation)
                      .sort((a, b) => {
                        const order = { high: 0, medium: 1, low: 2 };
                        return (order[a.ins!.priority] ?? 1) - (order[b.ins!.priority] ?? 1);
                      })
                      .slice(0, 5)
                      .map(({ p, ins }, i) => (
                        <li key={p.id} className="text-xs text-indigo-800 flex gap-1.5 items-start">
                          <span className="font-bold text-indigo-400 shrink-0">{i + 1}.</span>
                          <span>
                            <span className="font-medium text-indigo-700">{p.name}</span>
                            <span className="text-indigo-600">: {ins!.recommendation}</span>
                          </span>
                        </li>
                      ))
                    }
                  </ol>
                </div>

                {/* フェーズ別感情 */}
                <div className="bg-gray-50 rounded-lg p-4 border border-gray-100 md:col-span-2">
                  <h3 className="text-xs font-semibold text-gray-600 mb-3">📊 フェーズ別 発言数・感情分布</h3>
                  <div className="flex gap-3 flex-wrap">
                    {phases.map((p) => {
                      const ins = parseInsight(p.description);
                      const score = avgSentiment(p.mappings);
                      const badge = sentimentBadge(score);
                      const maxCount = Math.max(...phases.map((ph) => ph.mappings.length), 1);
                      const barW = Math.max(8, Math.round((p.mappings.length / maxCount) * 100));
                      return (
                        <div key={p.id} className="flex-1 min-w-[120px] cursor-pointer"
                          onClick={() => setDrillPhase(p)}>
                          <div className="flex items-center gap-1 mb-1">
                            <span className="text-base">{p.emoji ?? "📍"}</span>
                            <span className="text-xs font-medium text-gray-700 truncate">{p.name}</span>
                          </div>
                          <div className="h-2 bg-gray-200 rounded-full overflow-hidden mb-1">
                            <div
                              className={`h-full rounded-full ${score === null ? "bg-gray-400" : score >= 0.3 ? "bg-indigo-500" : score <= -0.3 ? "bg-red-400" : "bg-gray-400"}`}
                              style={{ width: `${barW}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between">
                            <span className={`text-[10px] px-1.5 rounded-full ${badge.cls}`}>{badge.label}</span>
                            <span className="text-[10px] text-gray-400">{p.mappings.length}件</span>
                          </div>
                          {ins?.emotion && (
                            <p className="text-[10px] text-gray-500 mt-0.5 truncate">{ins.emotion}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* ─── 発言詳細ドロワー ─── */}
      {drillPhase && (
        <div className="fixed inset-0 z-50 flex">
          <div className="flex-1 bg-black/30" onClick={() => setDrillPhase(null)} />
          <div className="w-[420px] bg-white shadow-xl overflow-y-auto">
            <div className="p-4 border-b border-gray-200 flex items-center justify-between sticky top-0 bg-white">
              <div>
                <span className="text-lg mr-2">{drillPhase.emoji ?? "📍"}</span>
                <span className="font-semibold text-gray-900">{drillPhase.name}</span>
                <span className="text-xs text-gray-400 ml-2">{drillPhase.mappings.length}件</span>
              </div>
              <button onClick={() => setDrillPhase(null)} className="text-gray-400 hover:text-gray-700 text-xl">×</button>
            </div>

            {/* インサイトサマリー */}
            {parseInsight(drillPhase.description) && (
              <div className="p-4 border-b border-gray-100 bg-indigo-50/60">
                <h4 className="text-xs font-bold text-indigo-700 mb-2">このフェーズのAIインサイト</h4>
                {(() => {
                  const ins = parseInsight(drillPhase.description)!;
                  return (
                    <div className="space-y-1.5 text-xs">
                      <div><span className="text-gray-500">主要テーマ:</span> <span className="font-medium text-gray-800">{ins.mainTheme}</span></div>
                      <div><span className="text-gray-500">顧客感情:</span> <span className="font-medium text-gray-800">{ins.emotion}</span></div>
                      {ins.topPain && <div><span className="text-red-500">ペイン:</span> <span className="text-red-700">{ins.topPain}</span></div>}
                      {ins.topGain && <div><span className="text-indigo-500">ゲイン:</span> <span className="text-indigo-700">{ins.topGain}</span></div>}
                      <div className={`mt-2 rounded p-2 border text-center font-medium ${priorityColor(ins.priority)}`}>
                        🎯 {ins.recommendation}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="p-4 space-y-2">
              {drillPhase.mappings.map((m) => (
                <div key={m.id}
                  className={`text-sm p-3 rounded-lg border ${
                    m.sentence.sentiment === "negative" ? "bg-red-50 border-red-100" :
                    m.sentence.sentiment === "positive" ? "bg-indigo-50 border-indigo-100" :
                    "bg-gray-50 border-gray-100"
                  }`}>
                  <p className="text-gray-700 leading-relaxed">{m.sentence.text}</p>
                  <div className="flex items-center gap-2 mt-1.5">
                    {m.sentence.sentiment && (
                      <Badge variant="outline" className={`text-[10px] ${
                        m.sentence.sentiment === "negative" ? "text-red-600 border-red-200" :
                        m.sentence.sentiment === "positive" ? "text-indigo-600 border-indigo-200" :
                        "text-gray-500"
                      }`}>
                        {m.sentence.sentiment === "positive" ? "ポジ" :
                         m.sentence.sentiment === "negative" ? "ネガ" : "中立"}
                        {m.sentence.sentimentScore !== null && ` ${m.sentence.sentimentScore.toFixed(2)}`}
                      </Badge>
                    )}
                    {m.isManual && (
                      <Badge variant="outline" className="text-[10px] text-gray-400">手動</Badge>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ─── テンプレート作成ダイアログ ─── */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowCreate(false)} />
          <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-lg p-6">
            <h2 className="text-lg font-bold text-gray-900 mb-4">テンプレートからマップを作成</h2>
            <label className="block text-xs font-medium text-gray-500 mb-1">マップ名</label>
            <input
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm mb-4"
              value={newMapName}
              onChange={(e) => setNewMapName(e.target.value)}
            />
            <label className="block text-xs font-medium text-gray-500 mb-2">テンプレート</label>
            <div className="grid grid-cols-2 gap-2 mb-5">
              {TEMPLATES.map((t) => (
                <button key={t.id} onClick={() => setSelectedTemplate(t)}
                  className={`text-sm px-3 py-2 rounded-lg border text-left transition-colors ${
                    selectedTemplate.id === t.id
                      ? "bg-indigo-600 text-white border-indigo-600"
                      : "bg-white text-gray-600 border-gray-200 hover:border-indigo-400"
                  }`}>
                  <div className="font-medium">{t.label}</div>
                  {t.phases.length > 0 && (
                    <div className="text-xs opacity-70 mt-0.5 truncate">
                      {t.phases.map((p) => p.name).join(" → ")}
                    </div>
                  )}
                </button>
              ))}
            </div>
            <p className="text-xs text-gray-400 mb-4">
              💡 テンプレート作成後、「AIでフェーズを自動発見・分析」でデータからインサイトを生成できます
            </p>
            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setShowCreate(false)}>キャンセル</Button>
              <Button className="bg-indigo-600 hover:bg-indigo-700" onClick={createMap} disabled={!newMapName.trim()}>
                作成
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── テーブル行コンポーネント ────────────────────────────────────────
function JourneyRow({
  label, emoji, phases, renderCell, bgClass = "",
}: {
  label: string;
  emoji: string;
  phases: Phase[];
  renderCell: (phase: Phase) => React.ReactNode;
  bgClass?: string;
}) {
  return (
    <tr className={`border-b border-gray-100 ${bgClass}`}>
      <td className="w-28 py-3 px-3 border-r border-gray-100 sticky left-0 bg-white z-10">
        <div className="flex items-center gap-1.5">
          <span className="text-base">{emoji}</span>
          <span className="text-xs font-medium text-gray-600">{label}</span>
        </div>
      </td>
      {phases.map((p) => (
        <td key={p.id} className="py-3 px-3 align-top border-r border-gray-100 last:border-r-0"
          style={{ minWidth: 210 }}>
          {renderCell(p)}
        </td>
      ))}
      <td />
    </tr>
  );
}
