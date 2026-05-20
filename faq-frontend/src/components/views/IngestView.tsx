"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  UploadCloud, FileText, Trash2, Play, AlertCircle, Table as TableIcon,
  Inbox, UserCheck, Check, Minus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogBody,
  DialogFooter,
  DialogCloseButton,
} from "@/components/ui/dialog";
import {
  type Transcript,
  type PreviewResult,
  previewFile,
  uploadTxt,
  uploadExcel,
  deleteTranscript,
  analyze,
  labelSpeakers,
} from "@/lib/api";
import { cn } from "@/lib/utils";

interface Props {
  transcripts: Transcript[];
  onReload: () => Promise<void>;
  onDone: () => void;
  showToast: (msg: string, type?: "ok" | "err") => void;
  withLoading: <T>(fn: () => Promise<T>, message?: string) => Promise<T | undefined>;
}

function formatDate(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function isTxtFile(filename: string) {
  return /\.txt$/i.test(filename);
}

// ── Column Mapping Dialog ─────────────────────────────────────────────────────

function MappingDialog({
  preview,
  onConfirm,
  onCancel,
}: {
  preview: PreviewResult;
  onConfirm: (q: string, a: string, cat: string) => void;
  onCancel: () => void;
}) {
  const [qCol, setQCol] = useState(preview.auto_map["question"] ?? "");
  const [aCol, setACol] = useState(preview.auto_map["answer"] ?? "");
  const [catCol, setCatCol] = useState(preview.auto_map["category"] ?? "");

  return (
    <DialogPopup>
      <DialogHeader>
        <DialogTitle>列マッピング設定</DialogTitle>
        <DialogCloseButton onClick={onCancel} />
      </DialogHeader>
      <DialogBody className="flex flex-col gap-4">
        <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-surface-muted border border-border text-xs">
          <FileText className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          <span className="font-medium text-foreground truncate">{preview.filename}</span>
          <span className="text-muted-foreground ml-auto shrink-0">
            {preview.rows.toLocaleString()} 行 / {preview.columns.length} 列
          </span>
        </div>

        <p className="text-xs text-muted-foreground">
          各列の役割を指定してください。質問列は必須です。
        </p>

        {[
          { label: "質問・問い合わせ内容", required: true, val: qCol, set: setQCol },
          { label: "回答・オペレーター応答", required: false, val: aCol, set: setACol },
          { label: "カテゴリ", required: false, val: catCol, set: setCatCol },
        ].map(({ label, required, val, set }) => (
          <div key={label} className="grid grid-cols-[180px_1fr] items-center gap-3">
            <Label className="text-[12px]">
              {label}
              {required && <span className="text-destructive ml-0.5">*</span>}
            </Label>
            <Select value={val} onChange={(e) => set(e.target.value)}>
              <option value="">— 指定しない —</option>
              {preview.columns.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
          </div>
        ))}

        <div className="flex flex-col gap-1.5 mt-1">
          <Label className="text-[11px] text-muted-foreground uppercase tracking-wide">
            プレビュー（先頭5行）
          </Label>
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="data-table">
              <thead>
                <tr>
                  {preview.columns.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.samples.map((row, i) => (
                  <tr key={i}>
                    {preview.columns.map((c) => (
                      <td key={c} className="max-w-[200px] truncate text-foreground/80">{row[c]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" size="sm" onClick={onCancel}>キャンセル</Button>
        <Button
          variant="primary"
          size="sm"
          disabled={!qCol}
          onClick={() => onConfirm(qCol, aCol, catCol)}
        >
          取り込み実行
        </Button>
      </DialogFooter>
    </DialogPopup>
  );
}

// ── KPI Tile ──────────────────────────────────────────────────────────────────

function KpiTile({
  label, value, hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div className="rounded-md border border-border bg-white px-4 py-3">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="text-[20px] font-semibold text-foreground leading-tight mt-1">{value}</p>
      {hint && <p className="text-[11px] text-muted-foreground mt-0.5">{hint}</p>}
    </div>
  );
}

// ── SelectBox ──────────────────────────────────────────────────────────────────

function SelectBox({
  checked, indeterminate, disabled, onToggle, title,
}: {
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  onToggle: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? "mixed" : checked}
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); if (!disabled) onToggle(); }}
      title={title}
      className={cn(
        "shrink-0 h-4 w-4 rounded border flex items-center justify-center transition-colors",
        disabled
          ? "bg-surface-muted border-border cursor-not-allowed opacity-50"
          : "cursor-pointer",
        !disabled && (checked || indeterminate)
          ? "bg-[var(--brand)] border-[var(--brand)] text-white"
          : !disabled
            ? "border-border-strong bg-white hover:border-foreground"
            : ""
      )}
    >
      {indeterminate
        ? <Minus className="h-3 w-3" strokeWidth={3} />
        : checked
          ? <Check className="h-3 w-3" strokeWidth={3} />
          : null}
    </button>
  );
}

// ── Main View ─────────────────────────────────────────────────────────────────

export function IngestView({ transcripts, onReload, onDone, showToast, withLoading }: Props) {
  const [dragging, setDragging] = useState(false);
  const [mappingTarget, setMappingTarget] = useState<{ file: File; preview: PreviewResult } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const inputRef = useRef<HTMLInputElement>(null);

  const totalFaqs = transcripts.reduce((sum, t) => sum + t.faq_count, 0);
  const labeledCount = transcripts.filter((t) => !!t.labeled_at).length;
  const pendingLabelCount = transcripts.filter(
    (t) => isTxtFile(t.source_file) && !t.labeled_at
  ).length;

  // A row is "selectable" if it's labeled (TXT must be speaker-identified first; CSV is always labeled).
  const isSelectable = useCallback(
    (t: Transcript) => !!t.labeled_at,
    []
  );

  const selectableTranscripts = useMemo(
    () => transcripts.filter(isSelectable),
    [transcripts, isSelectable]
  );
  const allSelected = selectableTranscripts.length > 0
    && selectableTranscripts.every((t) => selected.has(t.id));
  const someSelected = selectableTranscripts.some((t) => selected.has(t.id)) && !allSelected;

  const selectedAnalyzed = useMemo(
    () => transcripts.filter((t) => selected.has(t.id) && !!t.analyzed_at),
    [transcripts, selected]
  );

  const handleToggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleAll = () => {
    if (allSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(selectableTranscripts.map((t) => t.id)));
    }
  };

  const processFile = useCallback(
    async (file: File) => {
      const txt = isTxtFile(file.name);
      const isExcel = /\.(csv|xlsx|xls)$/i.test(file.name);

      if (txt) {
        await withLoading(async () => {
          await uploadTxt(file);
          showToast(`${file.name} を取り込みました。話者識別を実行してください`);
          await onReload();
        }, `${file.name} を取り込んでいます…`);
      } else if (isExcel) {
        const prev = await withLoading(() => previewFile(file), `${file.name} を解析しています…`);
        if (prev) setMappingTarget({ file, preview: prev });
      } else {
        showToast("CSV / Excel / TXT 形式のファイルを選択してください", "err");
      }
    },
    [onReload, showToast, withLoading]
  );

  const handleFiles = useCallback(
    (files: FileList | File[]) => {
      Array.from(files).forEach(processFile);
    },
    [processFile]
  );

  const handleMappingConfirm = async (q: string, a: string, cat: string) => {
    if (!mappingTarget) return;
    const { file, preview } = mappingTarget;
    setMappingTarget(null);
    await withLoading(async () => {
      await uploadExcel(file, q, a, cat);
      showToast(`${preview.filename} を取り込みました`);
      await onReload();
    }, `${file.name} を取り込んでいます…`);
  };

  const handleDelete = async (id: string, name: string) => {
    if (!window.confirm(`「${name}」を削除します。\nこのファイルから抽出された FAQ も併せて削除されます。\nよろしいですか？`)) return;
    await withLoading(async () => {
      const res = await deleteTranscript(id);
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      showToast(`${name} を削除しました（紐づく FAQ ${res.deleted_faqs} 件も削除）`);
      await onReload();
    }, `${name} を削除しています…`);
  };

  const handleLabel = async (t: Transcript) => {
    await withLoading(async () => {
      const res = await labelSpeakers(t.id);
      showToast(`${t.source_file} の話者識別を完了しました（${res.conversation_count} 件の会話）`);
      await onReload();
    }, `${t.source_file} の話者を識別しています…\nClaude が会話の流れを解析中（10〜30秒）`);
  };

  const handleAnalyze = async () => {
    const ids = Array.from(selected);
    if (ids.length === 0) {
      showToast("抽出対象のファイルを 1 件以上選択してください", "err");
      return;
    }
    if (selectedAnalyzed.length > 0) {
      const names = selectedAnalyzed.map((t) => t.source_file).join("、");
      const ok = window.confirm(
        `選択中に FAQ 抽出済みのファイルが ${selectedAnalyzed.length} 件含まれています。\n\n${names}\n\n再抽出すると同じ内容から重複した FAQ が生成される可能性があります。続行しますか？`
      );
      if (!ok) return;
    }
    await withLoading(async () => {
      const res = await analyze(ids);
      showToast(`FAQ 候補 ${res.faqs} 件・回答案 ${res.answers} 件を抽出しました`);
      setSelected(new Set());
      await onReload();
      onDone();
    }, `選択した ${ids.length} 件のファイルから FAQ 候補を抽出しています…\n頻出する質問パターンと回答案を作成中です。\n件数によって 30 秒〜数分かかります。`);
  };

  return (
    <div className="px-8 py-6 max-w-7xl mx-auto w-full animate-fade-in">
      {/* Page header */}
      <div className="pb-5 border-b border-border mb-5">
        <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Ingest</p>
        <h1 className="text-[20px] font-semibold text-foreground mt-0.5">問い合わせログの取り込み</h1>
        <p className="text-[12px] text-muted-foreground mt-1">
          ログをアップロードし、話者識別を実行した上で FAQ 候補を抽出します。
        </p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        <KpiTile label="取り込み済みファイル" value={transcripts.length} hint="累計" />
        <KpiTile
          label="話者識別待ち"
          value={pendingLabelCount}
          hint={pendingLabelCount > 0 ? "TXT に話者識別が必要" : "—"}
        />
        <KpiTile label="抽出可能" value={labeledCount} hint="識別済み + 表形式" />
        <KpiTile label="抽出済み FAQ 候補" value={totalFaqs} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-5">
        {/* Left column: Upload + History */}
        <div className="flex flex-col gap-5">
          {/* Upload zone */}
          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle className="flex items-center gap-2">
                <UploadCloud className="h-3.5 w-3.5 text-muted-foreground" />
                ファイルを取り込む
              </CardTitle>
              <p className="text-[11px] text-muted-foreground">
                CSV / Excel は列マッピング後に取り込み、TXT は取り込み後に手動で話者識別を実行します。
              </p>
            </CardHeader>
            <CardContent className="p-4">
              <div
                className={cn(
                  "flex flex-col items-center justify-center gap-2 rounded-md py-10 border-2 border-dashed transition-colors cursor-pointer",
                  dragging
                    ? "border-[var(--brand)] bg-[var(--brand-soft)]"
                    : "border-border bg-surface-muted hover:border-border-strong"
                )}
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files); }}
                onClick={() => inputRef.current?.click()}
              >
                <div className="rounded-md bg-white border border-border p-2">
                  <UploadCloud className="h-4 w-4 text-muted-foreground" />
                </div>
                <p className="text-[13px] font-medium text-foreground">
                  ドラッグ & ドロップ
                  <span className="text-muted-foreground font-normal"> または </span>
                  <span className="text-[var(--brand)]">クリックして選択</span>
                </p>
                <div className="flex gap-1.5 mt-1">
                  <Badge variant="outline">CSV</Badge>
                  <Badge variant="outline">XLSX</Badge>
                  <Badge variant="outline">XLS</Badge>
                  <Badge variant="outline">TXT</Badge>
                </div>
                <input
                  ref={inputRef}
                  type="file"
                  accept=".csv,.xlsx,.xls,.txt"
                  multiple
                  className="hidden"
                  onChange={(e) => { if (e.target.files) handleFiles(e.target.files); e.target.value = ""; }}
                />
              </div>
            </CardContent>
          </Card>

          {/* File list */}
          <Card>
            <CardHeader className="border-b border-border flex-row items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Inbox className="h-3.5 w-3.5 text-muted-foreground" />
                  取り込み履歴
                </CardTitle>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  抽出対象としたいファイルを選択し、上部の抽出ボタンを実行してください
                </p>
              </div>
              <div className="flex items-center gap-2">
                {selected.size > 0 && (
                  <Badge variant="brand">{selected.size} 件選択中</Badge>
                )}
                <Badge variant="neutral">{transcripts.length} 件</Badge>
              </div>
            </CardHeader>
            {transcripts.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <Inbox className="h-5 w-5 text-muted-foreground mx-auto mb-2" />
                <p className="text-[13px] text-foreground">取り込み済みファイルはありません</p>
                <p className="text-[12px] text-muted-foreground mt-1">
                  上の領域から問い合わせログをアップロードしてください
                </p>
              </div>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 36 }}>
                      <SelectBox
                        checked={allSelected}
                        indeterminate={someSelected}
                        disabled={selectableTranscripts.length === 0}
                        onToggle={handleToggleAll}
                        title="抽出可能なファイルをすべて選択"
                      />
                    </th>
                    <th>ファイル</th>
                    <th style={{ width: 150 }}>取り込み日時</th>
                    <th style={{ width: 80 }}>形式</th>
                    <th style={{ width: 200 }}>話者識別</th>
                    <th style={{ width: 130 }}>抽出ステータス</th>
                    <th style={{ width: 60 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {transcripts.map((t) => {
                    const ext = t.source_file.split(".").pop()?.toUpperCase() ?? "FILE";
                    const isSheet = ["CSV", "XLSX", "XLS"].includes(ext);
                    const txt = !isSheet;
                    const labeled = !!t.labeled_at;
                    const analyzed = !!t.analyzed_at;
                    const selectable = isSelectable(t);
                    const checked = selected.has(t.id);

                    return (
                      <tr key={t.id} className={cn(!selectable && "bg-surface-muted/30")}>
                        <td>
                          <SelectBox
                            checked={checked}
                            disabled={!selectable}
                            onToggle={() => handleToggle(t.id)}
                            title={
                              !selectable
                                ? "話者識別を先に実行してください"
                                : checked
                                  ? "選択解除"
                                  : "選択"
                            }
                          />
                        </td>
                        <td>
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="rounded bg-surface-muted border border-border p-1 shrink-0">
                              {isSheet
                                ? <TableIcon className="h-3 w-3 text-muted-foreground" />
                                : <FileText className="h-3 w-3 text-muted-foreground" />}
                            </div>
                            <span className="text-foreground truncate font-medium">{t.source_file}</span>
                          </div>
                        </td>
                        <td className="text-muted-foreground text-[12px]">{formatDate(t.created_at)}</td>
                        <td>
                          <Badge variant="outline">{ext}</Badge>
                        </td>
                        <td>
                          {!txt ? (
                            <Badge variant="muted">識別不要</Badge>
                          ) : labeled ? (
                            <Badge variant="approved">
                              <UserCheck className="h-2.5 w-2.5" />
                              識別済み
                            </Badge>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <Badge variant="pending">未識別</Badge>
                              <Button
                                variant="outline"
                                size="xs"
                                onClick={() => handleLabel(t)}
                              >
                                話者を識別
                              </Button>
                            </div>
                          )}
                        </td>
                        <td>
                          {analyzed ? (
                            <Badge variant="approved">{t.faq_count} 件抽出済み</Badge>
                          ) : (
                            <Badge variant="neutral">未抽出</Badge>
                          )}
                        </td>
                        <td>
                          <button
                            onClick={() => handleDelete(t.id, t.source_file)}
                            className="p-1.5 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                            title="削除"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
        </div>

        {/* Right column: action panel */}
        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle>FAQ 候補の抽出</CardTitle>
              <p className="text-[11px] text-muted-foreground">
                取り込み履歴で選択したファイルからのみ抽出を実行します。
              </p>
            </CardHeader>
            <CardContent className="p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-muted-foreground">選択中</span>
                <span className="font-semibold text-foreground">{selected.size} 件</span>
              </div>
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-muted-foreground">抽出可能なファイル</span>
                <span className="font-semibold text-foreground">{selectableTranscripts.length} 件</span>
              </div>
              {pendingLabelCount > 0 && (
                <div className="flex items-start gap-1.5 px-2.5 py-2 rounded-md bg-[var(--status-pending-bg)] border border-[var(--status-pending-border)] text-[11px] text-[var(--status-pending-fg)]">
                  <AlertCircle className="h-3 w-3 mt-0.5 shrink-0" />
                  話者識別が未完了の TXT が {pendingLabelCount} 件あります。識別を実行してから抽出対象に含めてください。
                </div>
              )}
              {selectedAnalyzed.length > 0 && (
                <div className="flex items-start gap-1.5 px-2.5 py-2 rounded-md bg-[var(--status-info-bg)] border border-[var(--status-info-border)] text-[11px] text-[var(--status-info-fg)]">
                  <AlertCircle className="h-3 w-3 mt-0.5 shrink-0" />
                  抽出済みのファイルが {selectedAnalyzed.length} 件含まれています。再抽出すると重複する可能性があります。
                </div>
              )}
              <Button
                variant="primary"
                onClick={handleAnalyze}
                disabled={selected.size === 0}
                className="w-full mt-1"
              >
                <Play className="h-3.5 w-3.5" />
                抽出を実行
              </Button>
              {transcripts.length === 0 && (
                <div className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                  <AlertCircle className="h-3 w-3 mt-0.5 shrink-0" />
                  まずファイルを取り込んでください。
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle>運用フロー</CardTitle>
            </CardHeader>
            <CardContent className="p-4 flex flex-col gap-3">
              {[
                { n: "01", t: "取り込み", d: "ファイルをアップロード" },
                { n: "02", t: "話者識別", d: "TXT は会話の話者を識別（CSV は不要）" },
                { n: "03", t: "抽出対象を選択", d: "抽出したいファイルにチェック" },
                { n: "04", t: "候補抽出", d: "頻出質問と回答案ドラフトを作成" },
                { n: "05", t: "レビュー", d: "FAQ 管理画面で確認・編集" },
                { n: "06", t: "公開", d: "承認後ナレッジベースへ反映" },
              ].map((s, i, arr) => (
                <div key={s.n} className="flex items-start gap-3">
                  <div className="flex flex-col items-center">
                    <div className="h-5 w-5 rounded-full border border-border bg-white text-[10px] font-semibold text-muted-foreground flex items-center justify-center">
                      {s.n}
                    </div>
                    {i < arr.length - 1 && <div className="w-px h-6 bg-border mt-1" />}
                  </div>
                  <div className="flex-1 pb-1">
                    <p className="text-[12px] font-medium text-foreground">{s.t}</p>
                    <p className="text-[11px] text-muted-foreground">{s.d}</p>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Column mapping dialog */}
      <Dialog open={!!mappingTarget}>
        {mappingTarget && (
          <MappingDialog
            preview={mappingTarget.preview}
            onConfirm={handleMappingConfirm}
            onCancel={() => setMappingTarget(null)}
          />
        )}
      </Dialog>
    </div>
  );
}
