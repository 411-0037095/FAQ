"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CooccurrenceNetwork } from "@/components/analysis/cooccurrence-network";
import { WordCloud } from "@/components/analysis/word-cloud";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, PieChart, Pie, Legend,
} from "recharts";

interface Dataset {
  id: string;
  originalFileName: string;
  rowCount: number;
}

interface Keyword {
  lemma: string;
  pos: string;
  count: number;
  docCount: number;
  docRate: number;
}

interface CoocPair {
  wordA: string;
  wordB: string;
  count: number;
  jaccard: number;
}

interface SentimentSummary {
  positive: number;
  negative: number;
  neutral: number;
  pending: number;
}

interface SentimentSentence {
  id: string;
  text: string;
  sentimentScore: number | null;
}

interface Theme {
  title: string;
  description: string;
  keywords: string[];
  quotes: string[];
  sentiment: "positive" | "negative" | "neutral" | "mixed";
  count: number;
  priority: "high" | "medium" | "low";
  actionable: string;
}

interface DrillSentence {
  id: string;
  text: string;
  sentiment: string | null;
  sentimentScore: number | null;
}

type PosFilter = "all" | "名詞" | "形容詞" | "動詞";

const POS_COLORS: Record<string, string> = {
  名詞: "#6366f1",
  形容詞: "#f59e0b",
  動詞: "#10b981",
  副詞: "#8b5cf6",
};

const SENTIMENT_CONFIG = {
  positive: { label: "ポジティブ", bg: "bg-indigo-50", border: "border-indigo-200", text: "text-indigo-700", badge: "bg-indigo-100 text-indigo-700", dot: "bg-indigo-500" },
  negative: { label: "ネガティブ", bg: "bg-red-50", border: "border-red-200", text: "text-red-700", badge: "bg-red-100 text-red-700", dot: "bg-red-500" },
  neutral:  { label: "ニュートラル", bg: "bg-gray-50", border: "border-gray-200", text: "text-gray-600", badge: "bg-gray-100 text-gray-600", dot: "bg-gray-400" },
  mixed:    { label: "混在", bg: "bg-amber-50", border: "border-amber-200", text: "text-amber-700", badge: "bg-amber-100 text-amber-700", dot: "bg-amber-500" },
};

const PRIORITY_CONFIG = {
  high:   { label: "優先度:高", cls: "bg-red-100 text-red-700 border-red-200" },
  medium: { label: "優先度:中", cls: "bg-yellow-100 text-yellow-700 border-yellow-200" },
  low:    { label: "優先度:低", cls: "bg-green-100 text-green-700 border-green-200" },
};

export default function TextMiningPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [selectedDataset, setSelectedDataset] = useState<string>("");
  const [posFilter, setPosFilter] = useState<PosFilter>("all");
  const [loading, setLoading] = useState(false);
  const [sentimentLoading, setSentimentLoading] = useState(false);
  const [themeLoading, setThemeLoading] = useState(false);

  // テキストマイニング結果
  const [keywords, setKeywords] = useState<Keyword[]>([]);
  const [cooccurrences, setCooccurrences] = useState<CoocPair[]>([]);
  const [sentimentSummary, setSentimentSummary] = useState<SentimentSummary | null>(null);
  const [topNegative, setTopNegative] = useState<SentimentSentence[]>([]);
  const [topPositive, setTopPositive] = useState<SentimentSentence[]>([]);
  const [totalSentences, setTotalSentences] = useState(0);

  // AIテーマ分析
  const [themes, setThemes] = useState<Theme[]>([]);

  // キーワードドリルダウン
  const [drillKeyword, setDrillKeyword] = useState<string | null>(null);
  const [drillSentences, setDrillSentences] = useState<DrillSentence[]>([]);
  const [drillLoading, setDrillLoading] = useState(false);

  useEffect(() => {
    fetch(`/api/projects/${id}`)
      .then((r) => r.json())
      .then((p) => {
        setDatasets(p.datasets ?? []);
        if (p.datasets?.length > 0) setSelectedDataset(p.datasets[0].id);
      });
  }, [id]);

  const runMining = useCallback(async () => {
    if (!selectedDataset) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/textmining?datasetId=${selectedDataset}&pos=${posFilter}&topN=100&minCooc=2`
      );
      const data = await res.json();
      setKeywords(data.keywords ?? []);
      setCooccurrences(data.cooccurrences ?? []);
      setSentimentSummary(data.sentimentSummary ?? null);
      setTotalSentences(data.totalSentences ?? 0);
    } finally {
      setLoading(false);
    }
  }, [selectedDataset, posFilter]);

  const fetchSentiment = useCallback(async () => {
    if (!selectedDataset) return;
    const res = await fetch(`/api/sentiment?datasetId=${selectedDataset}`);
    const data = await res.json();
    setSentimentSummary(data.summary);
    setTopNegative(data.topNegative ?? []);
    setTopPositive(data.topPositive ?? []);
  }, [selectedDataset]);

  useEffect(() => {
    if (selectedDataset) {
      runMining();
      fetchSentiment();
    }
  }, [selectedDataset]);

  const runSentiment = async () => {
    if (!selectedDataset) return;
    setSentimentLoading(true);
    try {
      await fetch("/api/sentiment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ datasetId: selectedDataset }),
      });
      await fetchSentiment();
      await runMining();
    } finally {
      setSentimentLoading(false);
    }
  };

  const runThemeAnalysis = async () => {
    if (!selectedDataset) return;
    setThemeLoading(true);
    try {
      const res = await fetch("/api/textmining", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ datasetId: selectedDataset }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error ?? "テーマ分析に失敗しました");
        return;
      }
      setThemes(data.themes ?? []);
    } finally {
      setThemeLoading(false);
    }
  };

  const openDrill = async (keyword: string) => {
    if (!selectedDataset) return;
    setDrillKeyword(keyword);
    setDrillSentences([]);
    setDrillLoading(true);
    try {
      const res = await fetch(
        `/api/textmining?datasetId=${selectedDataset}&keyword=${encodeURIComponent(keyword)}`
      );
      const data = await res.json();
      setDrillSentences(data.sentences ?? []);
    } finally {
      setDrillLoading(false);
    }
  };

  const pieData = sentimentSummary
    ? [
        { name: "ポジティブ", value: sentimentSummary.positive, fill: "#6366f1" },
        { name: "ネガティブ", value: sentimentSummary.negative, fill: "#ef4444" },
        { name: "ニュートラル", value: sentimentSummary.neutral, fill: "#9ca3af" },
      ].filter((d) => d.value > 0)
    : [];

  const barData = keywords.slice(0, 30).map((k) => ({
    name: k.lemma,
    count: k.count,
    pos: k.pos,
    docRate: Math.round(k.docRate * 100),
  }));

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {/* ヘッダー */}
      <div className="mb-6 flex items-center justify-between">
        <div>
          <Link href={`/projects/${id}`} className="text-sm text-indigo-600 hover:underline">
            ← プロジェクトに戻る
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-2">テキストマイニング</h1>
        </div>
        <Button variant="outline" onClick={() => router.push(`/projects/${id}/journey`)}>
          ジャーニーマップを見る →
        </Button>
      </div>

      {/* データセット選択 + フィルタ */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-6 flex flex-wrap gap-4 items-center">
        <div>
          <label className="text-xs font-medium text-gray-500 block mb-1">データセット</label>
          <select
            className="text-sm border border-gray-300 rounded-lg px-3 py-1.5"
            value={selectedDataset}
            onChange={(e) => setSelectedDataset(e.target.value)}
          >
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.originalFileName} ({d.rowCount}件)
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-xs font-medium text-gray-500 block mb-1">品詞フィルタ（キーワード分析用）</label>
          <div className="flex gap-1">
            {(["all", "名詞", "形容詞", "動詞"] as PosFilter[]).map((p) => (
              <button
                key={p}
                onClick={() => setPosFilter(p)}
                className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                  posFilter === p
                    ? "bg-indigo-600 text-white border-indigo-600"
                    : "bg-white text-gray-600 border-gray-300 hover:border-indigo-400"
                }`}
              >
                {p === "all" ? "すべて" : p}
              </button>
            ))}
          </div>
        </div>
        <Button
          className="bg-indigo-600 hover:bg-indigo-700 mt-4 self-end"
          onClick={runMining}
          disabled={loading || !selectedDataset}
        >
          {loading ? "解析中..." : "再解析"}
        </Button>
        <div className="ml-auto text-xs text-gray-400 self-end pb-1">
          分析対象: {totalSentences}文
        </div>
      </div>

      <Tabs defaultValue="themes">
        <TabsList className="mb-6">
          <TabsTrigger value="themes">🤖 AIテーマ分析</TabsTrigger>
          <TabsTrigger value="ranking">キーワードランキング</TabsTrigger>
          <TabsTrigger value="wordcloud">ワードクラウド</TabsTrigger>
          <TabsTrigger value="sentiment">ポジネガ分析</TabsTrigger>
          <TabsTrigger value="cooccurrence">共起ネットワーク</TabsTrigger>
        </TabsList>

        {/* ─── AIテーマ分析 ─── */}
        <TabsContent value="themes">
          <div className="mb-4 flex items-center gap-3">
            <Button
              onClick={runThemeAnalysis}
              disabled={themeLoading || !selectedDataset}
              className="bg-indigo-600 hover:bg-indigo-700 gap-2"
            >
              {themeLoading ? (
                <><span className="animate-spin inline-block">⟳</span> 分析中（30〜60秒）...</>
              ) : (
                "🤖 AIテーマ分析を実行"
              )}
            </Button>
            <span className="text-xs text-gray-400">
              顧客の声をテーマ別に整理し、何が語られているかを要約します
            </span>
          </div>

          {themes.length === 0 && !themeLoading && (
            <div className="text-center py-20 bg-white rounded-xl border-2 border-dashed border-indigo-200">
              <div className="text-5xl mb-4">🔍</div>
              <h3 className="font-semibold text-gray-700 text-lg mb-2">
                AIテーマ分析を実行してください
              </h3>
              <p className="text-sm text-gray-500 max-w-md mx-auto mb-6">
                単語の羅列ではなく、「顧客が実際に何を語っているか」をテーマ別に整理します。
                代表的な発言の引用と改善のヒントも表示します。
              </p>
              <Button
                onClick={runThemeAnalysis}
                disabled={!selectedDataset}
                className="bg-indigo-600 hover:bg-indigo-700 text-base px-8 py-3 h-auto"
              >
                🤖 AIテーマ分析を実行
              </Button>
            </div>
          )}

          {themeLoading && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-8 text-center">
              <div className="text-4xl mb-3 animate-pulse">🤖</div>
              <p className="font-semibold text-indigo-800 mb-1">顧客の声を分析中...</p>
              <p className="text-sm text-indigo-600">発言をテーマに整理しています。30〜60秒かかります。</p>
            </div>
          )}

          {themes.length > 0 && (
            <>
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-gray-600">
                  <span className="font-semibold text-indigo-700">{themes.length}テーマ</span> を発見しました
                </p>
                <div className="flex gap-2 text-xs text-gray-500">
                  {(["high", "medium", "low"] as const).map((p) => (
                    <span key={p} className={`px-2 py-0.5 rounded-full border ${PRIORITY_CONFIG[p].cls}`}>
                      {PRIORITY_CONFIG[p].label}: {themes.filter((t) => t.priority === p).length}
                    </span>
                  ))}
                </div>
              </div>

              {/* 優先度順でソート */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {[...themes]
                  .sort((a, b) => {
                    const order = { high: 0, medium: 1, low: 2 };
                    return order[a.priority] - order[b.priority];
                  })
                  .map((theme, i) => {
                    const sc = SENTIMENT_CONFIG[theme.sentiment] ?? SENTIMENT_CONFIG.neutral;
                    const pc = PRIORITY_CONFIG[theme.priority] ?? PRIORITY_CONFIG.low;
                    return (
                      <div
                        key={i}
                        className={`rounded-xl border-2 p-5 ${sc.bg} ${sc.border}`}
                      >
                        {/* ヘッダー */}
                        <div className="flex items-start justify-between gap-2 mb-3">
                          <h3 className={`font-bold text-base ${sc.text} leading-snug`}>
                            {theme.title}
                          </h3>
                          <div className="flex gap-1.5 flex-shrink-0">
                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${sc.badge}`}>
                              {sc.label}
                            </span>
                            <span className={`text-[10px] px-2 py-0.5 rounded-full border font-medium ${pc.cls}`}>
                              {pc.label}
                            </span>
                          </div>
                        </div>

                        {/* 要約 */}
                        <p className="text-sm text-gray-700 mb-3 leading-relaxed">
                          {theme.description}
                        </p>

                        {/* 代表発言 */}
                        {theme.quotes?.length > 0 && (
                          <div className="mb-3 space-y-1.5">
                            <p className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide">代表的な発言</p>
                            {theme.quotes.map((q, qi) => (
                              <div
                                key={qi}
                                className="text-xs text-gray-700 bg-white/70 rounded-lg px-3 py-2 border border-white/50 leading-relaxed"
                              >
                                「{q}」
                              </div>
                            ))}
                          </div>
                        )}

                        {/* キーワード */}
                        {theme.keywords?.length > 0 && (
                          <div className="flex flex-wrap gap-1 mb-3">
                            {theme.keywords.map((kw, ki) => (
                              <button
                                key={ki}
                                onClick={() => openDrill(kw)}
                                className="text-[10px] px-2 py-0.5 rounded-full bg-white/80 border border-gray-200 text-gray-600 hover:bg-indigo-50 hover:border-indigo-300 hover:text-indigo-700 transition-colors"
                                title={`「${kw}」を含む発言を表示`}
                              >
                                #{kw}
                              </button>
                            ))}
                          </div>
                        )}

                        {/* 改善ヒント */}
                        {theme.actionable && (
                          <div className="flex items-start gap-2 bg-white/60 rounded-lg px-3 py-2 border border-white/50">
                            <span className="text-sm flex-shrink-0">💡</span>
                            <p className="text-xs text-gray-700 leading-relaxed">{theme.actionable}</p>
                          </div>
                        )}

                        {/* 件数 */}
                        <div className="mt-2 text-right">
                          <span className="text-[10px] text-gray-400">推定 約{theme.count}件の発言</span>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </>
          )}
        </TabsContent>

        {/* ─── キーワードランキング ─── */}
        <TabsContent value="ranking">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* 棒グラフ */}
            <div className="bg-white rounded-xl border border-gray-200 p-5">
              <h2 className="text-sm font-semibold text-gray-700 mb-1">頻出キーワード Top30</h2>
              <p className="text-xs text-gray-400 mb-4">クリックすると実際の発言を確認できます</p>
              {loading ? (
                <div className="h-64 flex items-center justify-center text-gray-400 text-sm">解析中...</div>
              ) : (
                <ResponsiveContainer width="100%" height={500}>
                  <BarChart
                    data={barData}
                    layout="vertical"
                    margin={{ left: 8, right: 24, top: 4, bottom: 4 }}
                  >
                    <XAxis type="number" tick={{ fontSize: 11 }} />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={80}
                      tick={{ fontSize: 11 }}
                      onClick={(data) => {
                        if (data?.value) openDrill(String(data.value));
                      }}
                      style={{ cursor: "pointer" }}
                    />
                    <Tooltip
                      formatter={(value, name) =>
                        name === "count" ? [`${value}回`, "出現数"] : [`${value}%`, "文書出現率"]
                      }
                    />
                    <Bar
                      dataKey="count"
                      radius={[0, 4, 4, 0]}
                      cursor="pointer"
                      onClick={(data) => {
                        if (data?.name) openDrill(String(data.name));
                      }}
                    >
                      {barData.map((entry, i) => (
                        <Cell key={i} fill={POS_COLORS[entry.pos] ?? "#6366f1"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>

            {/* テーブル */}
            <div className="bg-white rounded-xl border border-gray-200 p-5">
              <h2 className="text-sm font-semibold text-gray-700 mb-1">詳細テーブル</h2>
              <p className="text-xs text-gray-400 mb-3">キーワードをクリック → 実際の発言を表示</p>
              <div className="overflow-auto max-h-[520px]">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <th className="text-left py-2 pr-3 text-xs text-gray-500 font-medium">順位</th>
                      <th className="text-left py-2 pr-3 text-xs text-gray-500 font-medium">キーワード</th>
                      <th className="text-left py-2 pr-3 text-xs text-gray-500 font-medium">品詞</th>
                      <th className="text-right py-2 pr-3 text-xs text-gray-500 font-medium">件数</th>
                      <th className="text-right py-2 text-xs text-gray-500 font-medium">出現率</th>
                    </tr>
                  </thead>
                  <tbody>
                    {keywords.slice(0, 50).map((k, i) => (
                      <tr
                        key={k.lemma}
                        className="border-b border-gray-50 hover:bg-indigo-50 cursor-pointer transition-colors"
                        onClick={() => openDrill(k.lemma)}
                        title={`「${k.lemma}」を含む発言を表示`}
                      >
                        <td className="py-1.5 pr-3 text-gray-400 text-xs">{i + 1}</td>
                        <td className="py-1.5 pr-3 font-medium text-indigo-700 underline decoration-dotted">
                          {k.lemma}
                        </td>
                        <td className="py-1.5 pr-3">
                          <span
                            className="text-xs px-1.5 py-0.5 rounded"
                            style={{
                              background: (POS_COLORS[k.pos] ?? "#6366f1") + "22",
                              color: POS_COLORS[k.pos] ?? "#6366f1",
                            }}
                          >
                            {k.pos}
                          </span>
                        </td>
                        <td className="py-1.5 pr-3 text-right text-gray-700">{k.count}</td>
                        <td className="py-1.5 text-right text-gray-500 text-xs">
                          {Math.round(k.docRate * 100)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {keywords.length === 0 && !loading && (
                  <p className="text-sm text-gray-400 text-center py-8">
                    データがありません。データセットを選択して再解析してください。
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* 品詞凡例 */}
          <div className="mt-4 flex gap-4 flex-wrap">
            {Object.entries(POS_COLORS).map(([pos, color]) => (
              <div key={pos} className="flex items-center gap-1.5 text-xs text-gray-600">
                <span className="w-3 h-3 rounded-full inline-block" style={{ background: color }} />
                {pos}
              </div>
            ))}
          </div>
        </TabsContent>

        {/* ─── ワードクラウド ─── */}
        <TabsContent value="wordcloud">
          <div className="bg-white rounded-xl border border-gray-200 p-6">
            <h2 className="text-sm font-semibold text-gray-700 mb-4">ワードクラウド</h2>
            {loading ? (
              <div className="h-96 flex items-center justify-center text-gray-400">解析中...</div>
            ) : keywords.length === 0 ? (
              <div className="h-96 flex items-center justify-center text-gray-400">データがありません</div>
            ) : (
              <WordCloud
                words={keywords.slice(0, 80).map((k) => ({
                  text: k.lemma,
                  value: k.count,
                  sentiment: undefined,
                }))}
                width={800}
                height={480}
              />
            )}
          </div>
        </TabsContent>

        {/* ─── ポジネガ分析 ─── */}
        <TabsContent value="sentiment">
          <div className="mb-4 flex items-center gap-3">
            <Button
              onClick={runSentiment}
              disabled={sentimentLoading || !selectedDataset}
              className="bg-indigo-600 hover:bg-indigo-700"
            >
              {sentimentLoading ? "判定中..." : "ポジネガ判定を実行（Claude AI）"}
            </Button>
            {sentimentSummary?.pending != null && sentimentSummary.pending > 0 && (
              <span className="text-xs text-amber-600">未判定: {sentimentSummary.pending}文</span>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="bg-white rounded-xl border border-gray-200 p-5">
              <h2 className="text-sm font-semibold text-gray-700 mb-4">全体比率</h2>
              {pieData.length > 0 ? (
                <ResponsiveContainer width="100%" height={280}>
                  <PieChart>
                    <Pie
                      data={pieData}
                      cx="50%"
                      cy="45%"
                      innerRadius={60}
                      outerRadius={100}
                      dataKey="value"
                      label={({ name, percent }) =>
                        `${name} ${Math.round((percent ?? 0) * 100)}%`
                      }
                      labelLine={false}
                    >
                      {pieData.map((entry, i) => (
                        <Cell key={i} fill={entry.fill} />
                      ))}
                    </Pie>
                    <Legend />
                    <Tooltip formatter={(v) => [`${v}文`]} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-48 flex items-center justify-center text-gray-400 text-sm">
                  まずポジネガ判定を実行してください
                </div>
              )}
              {sentimentSummary && (
                <div className="mt-3 space-y-1.5">
                  {[
                    { label: "ポジティブ", v: sentimentSummary.positive, color: "bg-indigo-500" },
                    { label: "ネガティブ", v: sentimentSummary.negative, color: "bg-red-500" },
                    { label: "ニュートラル", v: sentimentSummary.neutral, color: "bg-gray-400" },
                  ].map(({ label, v, color }) => (
                    <div key={label} className="flex items-center gap-2 text-xs">
                      <span className={`w-2.5 h-2.5 rounded-full ${color}`} />
                      <span className="text-gray-600 w-20">{label}</span>
                      <span className="font-medium text-gray-900">{v}文</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl border border-gray-200 p-5">
              <h2 className="text-sm font-semibold text-gray-700 mb-4 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-red-500 inline-block" />
                ネガティブ上位発言
              </h2>
              <div className="space-y-2 overflow-auto max-h-72">
                {topNegative.map((s) => (
                  <div key={s.id} className="text-xs p-2.5 rounded-lg bg-red-50 border border-red-100 text-gray-700 leading-relaxed">
                    {s.text}
                    {s.sentimentScore != null && (
                      <Badge variant="outline" className="ml-2 text-red-600 border-red-200 text-[10px]">
                        {s.sentimentScore.toFixed(2)}
                      </Badge>
                    )}
                  </div>
                ))}
                {topNegative.length === 0 && (
                  <p className="text-xs text-gray-400 text-center py-6">まだ判定されていません</p>
                )}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-gray-200 p-5">
              <h2 className="text-sm font-semibold text-gray-700 mb-4 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-indigo-500 inline-block" />
                ポジティブ上位発言
              </h2>
              <div className="space-y-2 overflow-auto max-h-72">
                {topPositive.map((s) => (
                  <div key={s.id} className="text-xs p-2.5 rounded-lg bg-indigo-50 border border-indigo-100 text-gray-700 leading-relaxed">
                    {s.text}
                    {s.sentimentScore != null && (
                      <Badge variant="outline" className="ml-2 text-indigo-600 border-indigo-200 text-[10px]">
                        {s.sentimentScore.toFixed(2)}
                      </Badge>
                    )}
                  </div>
                ))}
                {topPositive.length === 0 && (
                  <p className="text-xs text-gray-400 text-center py-6">まだ判定されていません</p>
                )}
              </div>
            </div>
          </div>
        </TabsContent>

        {/* ─── 共起ネットワーク ─── */}
        <TabsContent value="cooccurrence">
          <div className="bg-white rounded-xl border border-gray-200 p-5">
            <h2 className="text-sm font-semibold text-gray-700 mb-1">共起ネットワーク</h2>
            <p className="text-xs text-gray-400 mb-4">
              ノードをドラッグして配置を調整できます。ノードサイズ = 出現頻度、エッジの太さ = Jaccard係数。
            </p>
            {loading ? (
              <div className="h-[600px] flex items-center justify-center text-gray-400">解析中...</div>
            ) : cooccurrences.length === 0 ? (
              <div className="h-[600px] flex items-center justify-center text-gray-400">
                共起データがありません（データを再解析してください）
              </div>
            ) : (
              <CooccurrenceNetwork
                pairs={cooccurrences}
                keywords={keywords}
                width={900}
                height={600}
              />
            )}
          </div>
        </TabsContent>
      </Tabs>

      {/* ─── キーワードドリルダウン パネル ─── */}
      {drillKeyword && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/40"
          onClick={() => setDrillKeyword(null)}>
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[70vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <div>
                <h3 className="font-bold text-gray-900">
                  「{drillKeyword}」を含む発言
                </h3>
                {!drillLoading && (
                  <p className="text-xs text-gray-400 mt-0.5">{drillSentences.length}件</p>
                )}
              </div>
              <button
                onClick={() => setDrillKeyword(null)}
                className="text-gray-400 hover:text-gray-600 text-xl leading-none"
              >
                ×
              </button>
            </div>
            <div className="overflow-y-auto flex-1 p-4 space-y-2">
              {drillLoading && (
                <div className="text-center py-8 text-gray-400 text-sm">読み込み中...</div>
              )}
              {!drillLoading && drillSentences.length === 0 && (
                <div className="text-center py-8 text-gray-400 text-sm">該当する発言がありません</div>
              )}
              {drillSentences.map((s) => (
                <div
                  key={s.id}
                  className={`text-sm p-3 rounded-lg leading-relaxed border ${
                    s.sentiment === "negative"
                      ? "bg-red-50 border-red-100 text-gray-700"
                      : s.sentiment === "positive"
                      ? "bg-indigo-50 border-indigo-100 text-gray-700"
                      : "bg-gray-50 border-gray-100 text-gray-700"
                  }`}
                >
                  {s.text}
                  {s.sentiment && (
                    <span className={`ml-2 text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                      s.sentiment === "negative" ? "bg-red-100 text-red-600" :
                      s.sentiment === "positive" ? "bg-indigo-100 text-indigo-600" :
                      "bg-gray-100 text-gray-500"
                    }`}>
                      {s.sentiment === "negative" ? "ネガ" : s.sentiment === "positive" ? "ポジ" : "中立"}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
