"use client";

import { useCallback, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

// ─── 役割定義 ──────────────────────────────────────────────────
const ROLES = [
  {
    id: "freeText",
    label: "自由記述",
    emoji: "💬",
    desc: "分析対象のコメント・意見・感想テキスト（必須）",
    color: "bg-indigo-50 border-indigo-300 text-indigo-700",
    badgeColor: "bg-indigo-100 text-indigo-700",
    required: true,
  },
  {
    id: "score",
    label: "スコア",
    emoji: "⭐",
    desc: "NPS・満足度など数値評価（任意）",
    color: "bg-green-50 border-green-300 text-green-700",
    badgeColor: "bg-green-100 text-green-700",
    required: false,
  },
  {
    id: "respondentId",
    label: "回答者ID",
    emoji: "🔑",
    desc: "回答者を識別するID・番号（任意）",
    color: "bg-blue-50 border-blue-300 text-blue-700",
    badgeColor: "bg-blue-100 text-blue-700",
    required: false,
  },
  {
    id: "attribute",
    label: "属性",
    emoji: "🏷️",
    desc: "年代・性別・部署など属性情報（任意・複数可）",
    color: "bg-purple-50 border-purple-300 text-purple-700",
    badgeColor: "bg-purple-100 text-purple-700",
    required: false,
  },
] as const;

type RoleId = "freeText" | "score" | "respondentId" | "attribute" | "ignore";

// ─── 自動推定ロジック ──────────────────────────────────────────
function autoDetectRole(header: string, samples: string[]): RoleId {
  const h = header.toLowerCase();

  // テキスト系ヒント
  if (/コメント|感想|意見|回答|フィードバック|自由|記述|内容|理由|詳細|voice|comment|feedback|text|reason/.test(h))
    return "freeText";

  // スコア系ヒント
  if (/nps|スコア|点数|評価|満足|score|rating|point|grade/.test(h))
    return "score";

  // ID系ヒント
  if (/^id$|^no$|^番号|respondent|顧客id|customer_id|user_id/.test(h))
    return "respondentId";

  // 属性系ヒント
  if (/年代|年齢|性別|地域|部署|職種|プラン|age|gender|region|dept|plan|segment/.test(h))
    return "attribute";

  // データの内容で推定
  const nonEmpty = samples.filter(Boolean);
  if (nonEmpty.length === 0) return "ignore";

  const avgLen = nonEmpty.reduce((s, v) => s + v.length, 0) / nonEmpty.length;
  const allNumeric = nonEmpty.every((v) => /^[\d.]+$/.test(v.trim()));
  const numericRange = allNumeric
    ? nonEmpty.map((v) => parseFloat(v))
    : [];
  const isNPSRange =
    numericRange.length > 0 &&
    numericRange.every((n) => n >= 0 && n <= 10);

  if (isNPSRange) return "score";
  if (allNumeric && numericRange.every((n) => n >= 0 && n <= 100)) return "score";
  if (avgLen > 20) return "freeText";
  if (avgLen < 8 && nonEmpty.length > 0) return "respondentId";

  return "ignore";
}

// ─── メインコンポーネント ──────────────────────────────────────
export default function UploadPage() {
  const { id: projectId } = useParams<{ id: string }>();
  const router = useRouter();

  const [file, setFile] = useState<File | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [preview, setPreview] = useState<Record<string, string>[]>([]);
  // 各列に割り当てられた役割
  const [roleMap, setRoleMap] = useState<Record<string, RoleId>>({});
  // クリックして役割を選んでいる列
  const [selectingRole, setSelectingRole] = useState<string | null>(null);
  const [enablePII, setEnablePII] = useState(true);
  const [enableNoise, setEnableNoise] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  // ─── ファイル解析 ──────────────────────────────────────────
  async function parseFile(f: File) {
    setFile(f);
    let hdrs: string[] = [];
    let rows: Record<string, string>[] = [];

    if (f.name.endsWith(".csv")) {
      const { default: Papa } = await import("papaparse");
      const text = new TextDecoder("utf-8").decode(await f.arrayBuffer());
      const result = Papa.parse(text, { header: true, skipEmptyLines: true, preview: 20 });
      hdrs = (result.meta as { fields?: string[] }).fields || [];
      rows = result.data as Record<string, string>[];
    } else {
      const XLSX = await import("xlsx");
      const buf = await f.arrayBuffer();
      const wb = XLSX.read(buf, { type: "buffer" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json(sheet, { defval: "", header: 1 }) as unknown[][];
      hdrs = (raw[0] || []) as string[];
      rows = raw.slice(1, 21).map((row) => {
        const r = row as string[];
        return Object.fromEntries(hdrs.map((h, i) => [h, r[i] ?? ""]));
      });
    }

    setHeaders(hdrs);
    setPreview(rows);

    // 自動推定して初期マッピング
    const auto: Record<string, RoleId> = {};
    hdrs.forEach((h) => {
      const samples = rows.slice(0, 5).map((r) => r[h] ?? "");
      auto[h] = autoDetectRole(h, samples);
    });
    setRoleMap(auto);
    setSelectingRole(null);
  }

  const onDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f) await parseFile(f);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── 役割割り当て ─────────────────────────────────────────
  function assignRole(header: string, role: RoleId) {
    setRoleMap((prev) => {
      const next = { ...prev };
      // freeText / score / respondentId は1列のみ → 既存の割り当てを解除
      if (role !== "attribute" && role !== "ignore") {
        Object.keys(next).forEach((h) => {
          if (next[h] === role && h !== header) next[h] = "ignore";
        });
      }
      next[header] = role;
      return next;
    });
    setSelectingRole(null);
  }

  // ─── アップロード ─────────────────────────────────────────
  async function upload() {
    const freeTextCol = Object.entries(roleMap).find(([, r]) => r === "freeText")?.[0];
    if (!file || !freeTextCol) {
      toast.error("「自由記述」の列を指定してください");
      return;
    }
    setUploading(true);

    const attrCols = Object.entries(roleMap)
      .filter(([, r]) => r === "attribute")
      .map(([h]) => h);
    const scoreCol = Object.entries(roleMap).find(([, r]) => r === "score")?.[0] ?? "";
    const idCol = Object.entries(roleMap).find(([, r]) => r === "respondentId")?.[0] ?? "";

    const formData = new FormData();
    formData.append("projectId", projectId);
    formData.append("file", file);
    formData.append(
      "columnMapping",
      JSON.stringify({ freeText: freeTextCol, score: scoreCol, respondentId: idCol, attributes: attrCols })
    );
    formData.append("enablePIIMasking", String(enablePII));
    formData.append("enableNoiseFilter", String(enableNoise));

    try {
      const res = await fetch("/api/datasets", { method: "POST", body: formData });
      if (res.ok) {
        const data = await res.json();
        toast.success(`アップロード完了: 総${data.profileData.totalRows}件 / 有効${data.profileData.validRows}件`);
        router.push(`/projects/${projectId}`);
      } else {
        const err = await res.json();
        toast.error(err.error || "アップロードに失敗しました");
      }
    } finally {
      setUploading(false);
    }
  }

  // ─── ヘルパー ─────────────────────────────────────────────
  function getRoleInfo(roleId: RoleId) {
    return ROLES.find((r) => r.id === roleId);
  }

  const freeTextCol = Object.entries(roleMap).find(([, r]) => r === "freeText")?.[0];
  const assignedCount = Object.values(roleMap).filter((r) => r !== "ignore").length;

  // ─── UI ───────────────────────────────────────────────────
  return (
    <div className="p-6 max-w-5xl mx-auto">
      <Link href={`/projects/${projectId}`} className="text-sm text-indigo-600 hover:underline">
        ← プロジェクトに戻る
      </Link>
      <h1 className="text-2xl font-bold text-gray-900 mt-4 mb-2">データアップロード</h1>
      <p className="text-sm text-gray-500 mb-6">CSV または Excel ファイルをアップロードしてください</p>

      {/* ─── ドロップゾーン ─── */}
      <div
        onDrop={onDrop}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        className={`border-2 border-dashed rounded-xl p-10 text-center mb-8 transition-colors ${
          dragOver ? "border-indigo-400 bg-indigo-50" : file ? "border-indigo-300 bg-indigo-50/50" : "border-gray-300 bg-white"
        }`}
      >
        {file ? (
          <div>
            <div className="text-3xl mb-2">✅</div>
            <p className="font-medium text-indigo-700">{file.name}</p>
            <p className="text-xs text-gray-500 mt-1">{headers.length}列 / {preview.length}行（プレビュー）</p>
            <label className="mt-3 inline-block cursor-pointer text-sm text-indigo-500 underline">
              別のファイルを選択
              <input type="file" accept=".csv,.xlsx,.xls" className="hidden"
                onChange={(e) => e.target.files?.[0] && parseFile(e.target.files[0])} />
            </label>
          </div>
        ) : (
          <div>
            <div className="text-4xl mb-3">📂</div>
            <p className="text-gray-600 font-medium">CSV / Excel をここにドロップ</p>
            <p className="text-xs text-gray-400 mt-1 mb-3">または</p>
            <label className="cursor-pointer bg-indigo-600 text-white text-sm px-5 py-2 rounded-lg hover:bg-indigo-700 transition-colors">
              ファイルを選択
              <input type="file" accept=".csv,.xlsx,.xls" className="hidden"
                onChange={(e) => e.target.files?.[0] && parseFile(e.target.files[0])} />
            </label>
            <p className="text-xs text-gray-400 mt-3">.csv / .xlsx / .xls 対応</p>
          </div>
        )}
      </div>

      {headers.length > 0 && (
        <>
          {/* ─── 列マッピング ─── */}
          <div className="bg-white rounded-xl border border-gray-200 p-6 mb-6">
            <div className="flex items-center justify-between mb-2">
              <div>
                <h2 className="font-semibold text-gray-900">列の役割を確認・設定</h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  ファイルの各列がどのデータかを確認してください。自動で推定しています。
                  変更したい列をクリックしてください。
                </p>
              </div>
              {freeTextCol && (
                <Badge className="bg-green-100 text-green-700 border-green-200">
                  ✓ 自由記述: {freeTextCol}
                </Badge>
              )}
            </div>

            {/* 凡例 */}
            <div className="flex flex-wrap gap-2 mb-5 mt-4">
              {ROLES.map((r) => (
                <span key={r.id} className={`text-xs px-2.5 py-1 rounded-full border font-medium ${r.badgeColor}`}>
                  {r.emoji} {r.label}{r.required ? " *" : ""}
                </span>
              ))}
              <span className="text-xs px-2.5 py-1 rounded-full border bg-gray-50 text-gray-400">
                ➖ 使用しない
              </span>
            </div>

            {/* 列カード一覧 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {headers.map((h) => {
                const role = roleMap[h] ?? "ignore";
                const roleInfo = getRoleInfo(role as RoleId);
                const samples = preview.slice(0, 3).map((r) => r[h] ?? "").filter(Boolean);
                const isSelecting = selectingRole === h;

                return (
                  <div key={h} className="relative">
                    <button
                      onClick={() => setSelectingRole(isSelecting ? null : h)}
                      className={`w-full text-left p-3 rounded-xl border-2 transition-all ${
                        isSelecting
                          ? "border-indigo-500 shadow-md bg-indigo-50"
                          : role === "ignore"
                          ? "border-gray-200 bg-gray-50 hover:border-gray-300"
                          : `border-2 ${roleInfo?.color ?? ""} hover:shadow-sm`
                      }`}
                    >
                      {/* ヘッダー行 */}
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-bold text-gray-700 truncate max-w-[70%]">{h}</span>
                        {roleInfo && role !== "ignore" ? (
                          <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${roleInfo.badgeColor}`}>
                            {roleInfo.emoji} {roleInfo.label}
                          </span>
                        ) : (
                          <span className="text-xs text-gray-400 px-2 py-0.5 rounded-full bg-gray-100">
                            ➖ 未使用
                          </span>
                        )}
                      </div>

                      {/* サンプルデータ */}
                      <div className="space-y-1">
                        {samples.slice(0, 2).map((s, i) => (
                          <p key={i} className="text-xs text-gray-500 truncate bg-white/80 rounded px-1.5 py-0.5">
                            {s.length > 50 ? s.slice(0, 50) + "…" : s}
                          </p>
                        ))}
                        {samples.length === 0 && (
                          <p className="text-xs text-gray-300 italic">データなし</p>
                        )}
                      </div>

                      <p className="text-[10px] text-gray-400 mt-2 text-right">
                        クリックして変更
                      </p>
                    </button>

                    {/* 役割選択ポップアップ */}
                    {isSelecting && (
                      <div className="absolute z-20 top-full left-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-xl p-3 w-64">
                        <p className="text-xs font-semibold text-gray-500 mb-2">「{h}」の役割を選択</p>
                        <div className="space-y-1">
                          {ROLES.map((r) => (
                            <button
                              key={r.id}
                              onClick={() => assignRole(h, r.id)}
                              className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors hover:bg-gray-50 border ${
                                role === r.id ? `${r.color} border-current` : "border-transparent"
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <span>{r.emoji}</span>
                                <div>
                                  <span className="font-medium text-gray-800">{r.label}</span>
                                  {r.required && <span className="text-red-400 ml-1">*</span>}
                                  <p className="text-xs text-gray-400 leading-tight">{r.desc}</p>
                                </div>
                              </div>
                            </button>
                          ))}
                          <button
                            onClick={() => assignRole(h, "ignore")}
                            className={`w-full text-left px-3 py-2 rounded-lg text-sm border transition-colors hover:bg-gray-50 ${
                              role === "ignore" ? "border-gray-300 bg-gray-50" : "border-transparent"
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span>➖</span>
                              <div>
                                <span className="font-medium text-gray-600">使用しない</span>
                                <p className="text-xs text-gray-400">この列は分析に使わない</p>
                              </div>
                            </div>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 自由記述未選択の警告 */}
            {!freeTextCol && (
              <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2">
                <span className="text-amber-500">⚠️</span>
                <p className="text-sm text-amber-700">
                  <strong>「自由記述」の列を1つ選んでください</strong>
                  —— 分析対象のテキストが入っている列です
                </p>
              </div>
            )}
          </div>

          {/* ─── 前処理オプション ─── */}
          <div className="bg-white rounded-xl border border-gray-200 p-6 mb-6">
            <h2 className="font-semibold text-gray-900 mb-4">前処理オプション</h2>
            <div className="space-y-3">
              {[
                {
                  id: "noise", label: "ノイズ除去", val: enableNoise, set: setEnableNoise,
                  desc: "「特になし」「無回答」など意味のない回答を自動除外します",
                },
                {
                  id: "pii", label: "個人情報マスキング", val: enablePII, set: setEnablePII,
                  desc: "メールアドレス・電話番号・住所などを自動的に「[メール]」等に置換します",
                },
              ].map(({ id, label, desc, val, set }) => (
                <label key={id} className="flex items-start gap-3 cursor-pointer p-3 rounded-lg hover:bg-gray-50">
                  <input
                    type="checkbox"
                    checked={val}
                    onChange={(e) => set(e.target.checked)}
                    className="mt-0.5 accent-indigo-600 w-4 h-4"
                  />
                  <div>
                    <p className="text-sm font-medium text-gray-900">{label}</p>
                    <p className="text-xs text-gray-500 mt-0.5">{desc}</p>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* ─── データプレビュー ─── */}
          <div className="bg-white rounded-xl border border-gray-200 p-6 mb-6 overflow-auto">
            <h2 className="font-semibold text-gray-900 mb-4">
              データプレビュー
              <span className="text-xs font-normal text-gray-400 ml-2">（先頭5行）</span>
            </h2>
            <table className="text-xs w-full min-w-max">
              <thead>
                <tr>
                  {headers.map((h) => {
                    const role = roleMap[h];
                    const roleInfo = getRoleInfo(role as RoleId);
                    return (
                      <th key={h} className="text-left px-3 py-2 bg-gray-50 border border-gray-200 font-medium text-gray-600 whitespace-nowrap">
                        {h}
                        {roleInfo && role !== "ignore" && (
                          <span className={`ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${roleInfo.badgeColor}`}>
                            {roleInfo.emoji}
                          </span>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {preview.slice(0, 5).map((row, i) => (
                  <tr key={i} className="border-b border-gray-100 hover:bg-gray-50">
                    {headers.map((h) => {
                      const role = roleMap[h];
                      return (
                        <td
                          key={h}
                          className={`px-3 py-1.5 text-gray-600 max-w-xs border border-gray-100 ${
                            role === "freeText" ? "text-indigo-700 font-medium" : ""
                          }`}
                        >
                          <span className="line-clamp-2 block max-w-[200px]">{row[h]}</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* ─── アップロードボタン ─── */}
          <div className="flex items-center gap-4">
            <Button
              onClick={upload}
              disabled={uploading || !freeTextCol}
              className="bg-indigo-600 hover:bg-indigo-700 px-8"
              size="lg"
            >
              {uploading ? "アップロード中..." : "✓ アップロードして保存"}
            </Button>
            {!freeTextCol && (
              <p className="text-sm text-amber-600">⚠️ 自由記述列を選んでからアップロードできます</p>
            )}
            {freeTextCol && (
              <p className="text-sm text-green-600">
                自由記述: <strong>{freeTextCol}</strong>
                {assignedCount > 1 && ` ＋ 他${assignedCount - 1}列`}
              </p>
            )}
          </div>
        </>
      )}

      {/* ポップアップ外クリックで閉じる */}
      {selectingRole && (
        <div className="fixed inset-0 z-10" onClick={() => setSelectingRole(null)} />
      )}
    </div>
  );
}
