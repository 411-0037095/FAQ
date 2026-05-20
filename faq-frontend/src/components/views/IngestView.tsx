"use client";

import React, { useCallback, useRef, useState } from "react";
import { Upload, FileText, Trash2, Play, AlertCircle, Table } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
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
        <DialogTitle>列マッピング — {preview.filename}</DialogTitle>
        <DialogCloseButton onClick={onCancel} />
      </DialogHeader>
      <DialogBody className="flex flex-col gap-4">
        <p className="text-xs text-muted-foreground">
          {preview.rows.toLocaleString()} 行を検出しました。各列の役割を指定してください。
        </p>

        {/* Column map fields */}
        {[
          { label: "質問・問い合わせ内容の列", required: true, val: qCol, set: setQCol },
          { label: "回答・オペレーター応答の列", required: false, val: aCol, set: setACol },
          { label: "カテゴリ列", required: false, val: catCol, set: setCatCol },
        ].map(({ label, required, val, set }) => (
          <div key={label} className="flex flex-col gap-1.5">
            <Label>
              {label}
              {required && <span className="text-destructive ml-1">*必須</span>}
            </Label>
            <Select value={val} onChange={(e) => set(e.target.value)}>
              <option value="">（なし）</option>
              {preview.columns.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
          </div>
        ))}

        {/* Preview table */}
        <div className="flex flex-col gap-1.5">
          <Label>プレビュー（先頭5行）</Label>
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-muted">
                  {preview.columns.map((c) => (
                    <th key={c} className="px-3 py-2 text-left font-medium text-muted-foreground whitespace-nowrap border-b border-border">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.samples.map((row, i) => (
                  <tr key={i} className="border-b border-border last:border-0 hover:bg-accent/30">
                    {preview.columns.map((c) => (
                      <td key={c} className="px-3 py-1.5 text-foreground/80 max-w-[180px] truncate">{row[c]}</td>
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
          size="sm"
          disabled={!qCol}
          onClick={() => onConfirm(qCol, aCol, catCol)}
        >
          取り込む
        </Button>
      </DialogFooter>
    </DialogPopup>
  );
}

// ── Main View ─────────────────────────────────────────────────────────────────

export function IngestView({ transcripts, onReload, onDone, showToast, withLoading }: Props) {
  const [dragging, setDragging] = useState(false);
  const [mappingTarget, setMappingTarget] = useState<{ file: File; preview: PreviewResult } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const processFile = useCallback(
    async (file: File) => {
      const isTxt = /\.(txt)$/i.test(file.name);
      const isExcel = /\.(csv|xlsx|xls)$/i.test(file.name);

      if (isTxt) {
        await withLoading(async () => {
          const res = await uploadTxt(file);
          showToast(`${file.name} を ${res.conversation_count} 件の会話に整理して取り込みました`);
          await onReload();
        }, `${file.name} を取り込んでいます…\n話者を識別中（10〜30秒程度かかります）`);
      } else if (isExcel) {
        const prev = await withLoading(() => previewFile(file), `${file.name} を読み込んでいます…`);
        if (prev) setMappingTarget({ file, preview: prev });
      } else {
        showToast("CSV / Excel / TXT ファイルを選択してください", "err");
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
    await withLoading(async () => {
      const res = await deleteTranscript(id);
      showToast(`${name} を削除しました（FAQ ${res.deleted_faqs} 件も削除）`);
      await onReload();
    }, `${name} を削除しています…`);
  };

  const handleAnalyze = async () => {
    if (!transcripts.length) {
      showToast("先にファイルを取り込んでください", "err");
      return;
    }
    await withLoading(async () => {
      const res = await analyze();
      showToast(`FAQ ${res.faqs} 件・回答 ${res.answers} 件を生成しました`);
      await onReload();
      onDone();
    }, "FAQ を分析・生成しています…\nClaude が会話ログから頻出質問を抽出し、回答案を作成中です。\n件数によって 30 秒〜数分かかります。");
  };

  return (
    <div className="flex flex-col gap-5 p-8 max-w-3xl w-full mx-auto animate-fade-in">
      <div>
        <h1 className="text-xl font-semibold text-foreground">データ取り込み</h1>
        <p className="text-sm text-muted-foreground mt-1">
          コールセンターの会話ログを CSV / Excel / TXT で取り込み、FAQ を自動生成します。
        </p>
      </div>

      {/* Upload zone */}
      <Card>
        <CardContent className="p-0">
          <div
            className={cn(
              "flex flex-col items-center justify-center gap-3 rounded-xl p-12 border-2 border-dashed transition-colors cursor-pointer",
              dragging ? "border-primary bg-accent" : "border-border hover:border-primary/40 hover:bg-accent/50"
            )}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files); }}
            onClick={() => inputRef.current?.click()}
          >
            <div className="rounded-full bg-secondary p-3">
              <Upload className="h-6 w-6 text-muted-foreground" />
            </div>
            <div className="text-center">
              <p className="text-sm font-medium text-foreground">ファイルをドラッグ＆ドロップ</p>
              <p className="text-xs text-muted-foreground mt-1">または クリックして選択</p>
            </div>
            <div className="flex gap-2">
              <Badge variant="secondary">CSV</Badge>
              <Badge variant="secondary">Excel</Badge>
              <Badge variant="secondary">TXT</Badge>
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
      {transcripts.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">取り込み履歴</CardTitle>
          </CardHeader>
          <Separator />
          <CardContent className="p-0">
            {transcripts.map((t) => {
              const ext = t.source_file.split(".").pop()?.toUpperCase() ?? "FILE";
              const isSheet = ["CSV", "XLSX", "XLS"].includes(ext);
              return (
                <div
                  key={t.id}
                  className="flex items-center gap-3 px-4 py-3 border-b border-border last:border-0 hover:bg-accent/30 transition-colors"
                >
                  <div className="rounded bg-secondary p-1.5">
                    {isSheet
                      ? <Table className="h-4 w-4 text-muted-foreground" />
                      : <FileText className="h-4 w-4 text-muted-foreground" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{t.source_file}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{formatDate(t.created_at)}</p>
                  </div>
                  {t.faq_count > 0 && (
                    <Badge variant="secondary" className="text-xs shrink-0">抽出：{t.faq_count} 件</Badge>
                  )}
                  <Badge variant="outline" className="text-xs shrink-0">{ext}</Badge>
                  <button
                    onClick={() => handleDelete(t.id, t.source_file)}
                    className="ml-1 p-1.5 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                    title="削除"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Analyze box */}
      <Card>
        <CardContent className="flex items-center gap-6 p-5">
          <div className="flex-1">
            <p className="text-sm font-medium text-foreground">FAQ を自動生成</p>
            <p className="text-xs text-muted-foreground mt-1">
              取り込んだ会話ログを AI で分析し、頻出する質問と回答案を作成します。
            </p>
            <div className="flex gap-6 mt-3">
              <span className="text-xs text-muted-foreground">
                <span className="text-lg font-semibold text-foreground block leading-tight">{transcripts.length}</span>
                ファイル取り込み済み
              </span>
            </div>
          </div>
          <Button onClick={handleAnalyze} disabled={transcripts.length === 0} size="lg" className="shrink-0">
            <Play className="h-4 w-4" />
            分析・生成
          </Button>
        </CardContent>
      </Card>

      {transcripts.length === 0 && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground p-3 rounded-lg bg-muted">
          <AlertCircle className="h-4 w-4 shrink-0" />
          まずファイルを取り込んでから「分析・生成」を実行してください。
        </div>
      )}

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
