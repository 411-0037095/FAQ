"use client";

import React, { useMemo, useState } from "react";
import { Download, FileText, FileJson, FileSpreadsheet, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  type ExportFormat,
  type Faq,
  exportFaqs,
  triggerBrowserDownload,
} from "@/lib/api";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  faqs: Faq[];
  showToast: (msg: string, type?: "ok" | "err") => void;
}

type FormatMeta = {
  id: ExportFormat;
  label: string;
  ext: string;
  hint: string;
  Icon: React.ComponentType<{ className?: string }>;
};

const FORMATS: FormatMeta[] = [
  { id: "markdown", label: "Markdown", ext: ".md", hint: "Copilot Studio / SharePoint 向け", Icon: FileText },
  { id: "json", label: "JSON", ext: ".json", hint: "API・検索インデックス用", Icon: FileJson },
  { id: "csv", label: "CSV", ext: ".csv", hint: "汎用・Excel で開ける", Icon: FileSpreadsheet },
];

export function ExportDialog({ open, onOpenChange, faqs, showToast }: Props) {
  const [selected, setSelected] = useState<Set<ExportFormat>>(new Set(["markdown"]));
  const [includeSources, setIncludeSources] = useState(true);
  const [includeUnconfirmed, setIncludeUnconfirmed] = useState(false);
  const [busy, setBusy] = useState(false);

  const approvedCount = useMemo(
    () => faqs.filter((f) => f.status === "approved").length,
    [faqs]
  );
  const totalCount = faqs.length;
  const targetCount = includeUnconfirmed ? totalCount : approvedCount;

  const toggleFormat = (fmt: ExportFormat) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(fmt)) next.delete(fmt);
      else next.add(fmt);
      return next;
    });
  };

  const handleDownload = async () => {
    if (selected.size === 0) {
      showToast("形式を 1 つ以上選択してください", "err");
      return;
    }
    setBusy(true);
    try {
      const result = await exportFaqs({
        formats: Array.from(selected),
        include_sources: includeSources,
        include_unconfirmed: includeUnconfirmed,
      });
      triggerBrowserDownload(result.blob, result.filename);
      showToast(`${result.count} 件をエクスポートしました（${result.filename}）`);
      onOpenChange(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "エクスポートに失敗しました";
      showToast(msg, "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-md">
        <DialogHeader>
          <DialogTitle>FAQ をエクスポート</DialogTitle>
          <DialogCloseButton />
        </DialogHeader>
        <DialogBody className="flex flex-col gap-5">
          {/* Format selection */}
          <section>
            <p className="text-[12px] font-medium text-foreground mb-2">
              形式（複数選択可）
            </p>
            <div className="flex flex-col gap-1.5">
              {FORMATS.map(({ id, label, ext, hint, Icon }) => {
                const checked = selected.has(id);
                return (
                  <label
                    key={id}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2 rounded-md border cursor-pointer transition-colors",
                      checked
                        ? "border-[var(--brand)] bg-[var(--brand-soft)]"
                        : "border-border bg-white hover:border-foreground/40"
                    )}
                  >
                    <Checkbox checked={checked} onCheckedChange={() => toggleFormat(id)} />
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0",
                        checked ? "text-[var(--brand)]" : "text-muted-foreground"
                      )}
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-medium text-foreground">
                        {label} <span className="text-muted-foreground font-normal">({ext})</span>
                      </p>
                      <p className="text-[11px] text-muted-foreground">{hint}</p>
                    </div>
                  </label>
                );
              })}
            </div>
            {selected.size >= 2 && (
              <p className="text-[11px] text-muted-foreground mt-1.5">
                複数選択時は zip でまとめてダウンロードされます。
              </p>
            )}
          </section>

          {/* Options */}
          <section>
            <p className="text-[12px] font-medium text-foreground mb-2">オプション</p>
            <div className="flex flex-col gap-2">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <Checkbox checked={includeSources} onCheckedChange={setIncludeSources} />
                <div>
                  <p className="text-[13px] text-foreground leading-tight">
                    出典（元ログへの参照）を含める
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Markdown は折りたたみ、JSON は配列、CSV は 1 セルに集約します。
                  </p>
                </div>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <Checkbox checked={includeUnconfirmed} onCheckedChange={setIncludeUnconfirmed} />
                <div>
                  <p className="text-[13px] text-foreground leading-tight">
                    未確定 FAQ も含める
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    OFF の場合は公開中（確定回答あり）のみが対象です。
                  </p>
                </div>
              </label>
            </div>
          </section>

          {/* Summary */}
          <div className="rounded-md bg-surface-muted border border-border px-3 py-2.5 text-[12px] text-muted-foreground">
            出力対象:{" "}
            <span className="text-foreground font-medium">
              {targetCount} 件
            </span>{" "}
            / 全 {totalCount} 件
            {!includeUnconfirmed && (
              <span className="text-[11px] block mt-0.5">
                （公開中 {approvedCount} 件のみ）
              </span>
            )}
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>
            キャンセル
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleDownload}
            disabled={busy || selected.size === 0 || targetCount === 0}
          >
            {busy ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                生成中…
              </>
            ) : (
              <>
                <Download className="h-3 w-3" />
                ダウンロード
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
