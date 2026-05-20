"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import {
  Search, Trash2, CheckCircle2, ChevronLeft, MessageSquare, ChevronRight,
  Check, Minus, FileText, FolderOpen, Filter, Download,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  type Faq, type Answer, type SourceBlock,
  getAnswer, editDraft, approveFaq, setFinalAnswer, getSources, deleteFaq, bulkDeleteFaqs, bulkApproveFaqs,
} from "@/lib/api";
import { ExportDialog } from "@/components/ExportDialog";
import { cn } from "@/lib/utils";

interface Props {
  faqs: Faq[];
  onReload: () => Promise<void>;
  showToast: (msg: string, type?: "ok" | "err") => void;
  withLoading: <T>(fn: () => Promise<T>, message?: string) => Promise<T | undefined>;
  initialFaq?: Faq | null;
}

// ── Status / Category Badges ──────────────────────────────────────────────────

function StatusBadge({ status }: { status: Faq["status"] }) {
  if (status === "approved") {
    return (
      <Badge variant="approved">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-approved-fg)] mr-0.5" />
        公開中
      </Badge>
    );
  }
  return (
    <Badge variant="pending">
      <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-pending-fg)] mr-0.5" />
      レビュー待ち
    </Badge>
  );
}

function CategoryBadge({ cat }: { cat: string }) {
  return <Badge variant="neutral">{cat}</Badge>;
}

// ── File grouping helpers ────────────────────────────────────────────────────

type FileGroup = { id: string; name: string; count: number; approved: number };

function groupFaqsByFile(faqs: Faq[]): FileGroup[] {
  const map = new Map<string, FileGroup>();
  for (const f of faqs) {
    const sfs = f.source_files ?? [];
    if (sfs.length === 0) {
      const g = map.get("__unmapped__") ?? { id: "__unmapped__", name: "（ソース未紐付け）", count: 0, approved: 0 };
      g.count++;
      if (f.status === "approved") g.approved++;
      map.set("__unmapped__", g);
    } else {
      for (const sf of sfs) {
        const g = map.get(sf.id) ?? { id: sf.id, name: sf.source_file, count: 0, approved: 0 };
        g.count++;
        if (f.status === "approved") g.approved++;
        map.set(sf.id, g);
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count);
}

function faqMatchesFile(faq: Faq, fileId: string | null): boolean {
  if (fileId === null) return true;
  const sfs = faq.source_files ?? [];
  if (fileId === "__unmapped__") return sfs.length === 0;
  return sfs.some((sf) => sf.id === fileId);
}

// ── KPI Tile ──────────────────────────────────────────────────────────────────

function KpiTile({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-md border border-border bg-white px-4 py-3">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="text-[20px] font-semibold text-foreground leading-tight mt-1">{value}</p>
      {hint && <p className="text-[11px] text-muted-foreground mt-0.5">{hint}</p>}
    </div>
  );
}

// ── Checkbox ─────────────────────────────────────────────────────────────────

function SelectBox({
  checked, indeterminate, onToggle,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? "mixed" : checked}
      onClick={(e) => { e.stopPropagation(); onToggle(); }}
      className={cn(
        "shrink-0 h-4 w-4 rounded border flex items-center justify-center transition-colors cursor-pointer",
        checked || indeterminate
          ? "bg-[var(--brand)] border-[var(--brand)] text-white"
          : "border-border-strong bg-white hover:border-foreground"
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

// ── Overview panel ───────────────────────────────────────────────────────────

type StatusFilter = "all" | "pending" | "approved";

function OverviewPanel({
  faqs, filterFileId, onFilterFileChange, selected, onSelect, onSelectAll, onDelete, onBulkApprove, onOpen, onExport,
}: {
  faqs: Faq[];
  filterFileId: string | null;
  onFilterFileChange: (id: string | null) => void;
  selected: Set<string>;
  onSelect: (id: string, checked: boolean) => void;
  onSelectAll: (ids: string[], checked: boolean) => void;
  onDelete: (ids: string[]) => void;
  onBulkApprove: (ids: string[]) => void;
  onOpen: (faq: Faq) => void;
  onExport: () => void;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("");

  const fileGroups = useMemo(() => groupFaqsByFile(faqs), [faqs]);
  const scoped = useMemo(
    () => faqs.filter((f) => faqMatchesFile(f, filterFileId)),
    [faqs, filterFileId]
  );
  const categories = useMemo(() => {
    const set = new Set<string>();
    scoped.forEach((f) => set.add(f.category));
    return Array.from(set).sort();
  }, [scoped]);

  const filtered = useMemo(() => {
    return scoped.filter((f) => {
      if (statusFilter !== "all" && f.status !== statusFilter) return false;
      if (categoryFilter && f.category !== categoryFilter) return false;
      if (search) {
        const q = search.toLowerCase();
        return f.question.toLowerCase().includes(q) || f.category.toLowerCase().includes(q);
      }
      return true;
    });
  }, [scoped, statusFilter, categoryFilter, search]);

  const total = scoped.length;
  const approved = scoped.filter((f) => f.status === "approved").length;
  const pending = total - approved;
  const categoryCount = useMemo(() => {
    const set = new Set<string>();
    scoped.forEach((f) => set.add(f.category));
    return set.size;
  }, [scoped]);

  const allSelected = filtered.length > 0 && filtered.every((f) => selected.has(f.id));
  const someSelected = filtered.some((f) => selected.has(f.id)) && !allSelected;

  return (
    <div className="px-8 py-6 max-w-7xl mx-auto w-full animate-fade-in">
      {/* Page header */}
      <div className="pb-5 border-b border-border mb-5">
        <div>
          <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Knowledge Base</p>
          <h1 className="text-[20px] font-semibold text-foreground mt-0.5">FAQ 管理</h1>
          <p className="text-[12px] text-muted-foreground mt-1">
            抽出された FAQ 候補をレビューし、ナレッジベースに反映します。
          </p>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        <KpiTile label="対象 FAQ 数" value={total} />
        <KpiTile label="公開中" value={approved} />
        <KpiTile label="レビュー待ち" value={pending} />
        <KpiTile label="カテゴリ数" value={categoryCount} />
      </div>

      {/* File tabs */}
      <div className="mb-0 border-b border-border bg-surface-muted/30 rounded-t-md flex items-stretch overflow-x-auto">
        <button
          onClick={() => onFilterFileChange(null)}
          className={cn(
            "relative flex items-center gap-1.5 px-3 py-2 text-[12px] font-medium transition-colors whitespace-nowrap cursor-pointer border-r border-border",
            filterFileId === null
              ? "bg-white text-foreground"
              : "text-muted-foreground hover:text-foreground hover:bg-white/60"
          )}
        >
          <FolderOpen
            className={cn(
              "h-3.5 w-3.5",
              filterFileId === null ? "text-[var(--brand)]" : "text-muted-foreground"
            )}
          />
          <span>すべて</span>
          <span
            className={cn(
              "inline-flex items-center justify-center min-w-[20px] h-[16px] px-1 rounded text-[10px] font-semibold border",
              filterFileId === null
                ? "bg-[var(--brand-soft)] text-[var(--brand)] border-[var(--brand-border)]"
                : "bg-secondary text-secondary-foreground border-border"
            )}
          >
            {faqs.length}
          </span>
          {filterFileId === null && (
            <span className="absolute left-0 right-0 bottom-[-1px] h-[2px] bg-[var(--brand)]" />
          )}
        </button>
        {fileGroups.map((g) => {
          const active = filterFileId === g.id;
          return (
            <button
              key={g.id}
              onClick={() => onFilterFileChange(g.id)}
              className={cn(
                "relative flex items-center gap-1.5 px-3 py-2 text-[12px] font-medium transition-colors whitespace-nowrap cursor-pointer border-r border-border last:border-r-0",
                active
                  ? "bg-white text-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-white/60"
              )}
              title={g.name}
            >
              <FileText
                className={cn(
                  "h-3.5 w-3.5",
                  active ? "text-[var(--brand)]" : "text-muted-foreground"
                )}
              />
              <span className="truncate max-w-[180px]">{g.name}</span>
              <span
                className={cn(
                  "inline-flex items-center justify-center min-w-[20px] h-[16px] px-1 rounded text-[10px] font-semibold border",
                  active
                    ? "bg-[var(--brand-soft)] text-[var(--brand)] border-[var(--brand-border)]"
                    : "bg-secondary text-secondary-foreground border-border"
                )}
              >
                {g.count}
              </span>
              {active && (
                <span className="absolute left-0 right-0 bottom-[-1px] h-[2px] bg-[var(--brand)]" />
              )}
            </button>
          );
        })}
      </div>

      {/* Table */}
      <Card className="rounded-t-none border-t-0">
        {/* Filter bar */}
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border bg-surface-muted/40 flex-wrap">
          <div className="relative flex-1 max-w-xs min-w-[180px]">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              className="w-full h-7 pl-8 pr-3 text-[12px] rounded-md border border-input bg-white focus-visible:border-[var(--brand)] focus-visible:ring-2 focus-visible:ring-[var(--brand)]/20 outline-none transition-colors"
              placeholder="質問・カテゴリで検索"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Filter className="h-3 w-3" />
            <span>絞り込み</span>
          </div>

          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="!h-7 !text-[12px] max-w-[140px]"
          >
            <option value="all">ステータス：すべて</option>
            <option value="pending">レビュー待ち</option>
            <option value="approved">公開中</option>
          </Select>

          {categories.length > 0 && (
            <Select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="!h-7 !text-[12px] max-w-[160px]"
            >
              <option value="">カテゴリ：すべて</option>
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
          )}

          <div className="ml-auto flex items-center gap-2">
            <span className="text-[11px] text-muted-foreground">
              {filtered.length} / {total} 件
            </span>
            {selected.size > 0 && (
              <>
                <span className="text-[11px] text-foreground font-medium pl-2 border-l border-border">
                  {selected.size} 件選択中
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onBulkApprove(Array.from(selected))}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  ナレッジベース反映
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => onDelete(Array.from(selected))}
                >
                  <Trash2 className="h-3 w-3" />
                  削除
                </Button>
              </>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={onExport}
              disabled={faqs.length === 0}
              title="FAQ をファイルにエクスポート"
            >
              <Download className="h-3 w-3" />
              エクスポート
            </Button>
          </div>
        </div>

        {/* Table */}
        {filtered.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <Search className="h-5 w-5 text-muted-foreground mx-auto mb-2" />
            <p className="text-[13px] text-foreground">
              {faqs.length === 0 ? "FAQ 候補がありません" : "条件に該当する候補がありません"}
            </p>
            <p className="text-[12px] text-muted-foreground mt-1">
              {faqs.length === 0
                ? "問い合わせログ画面で取り込みと抽出を実行してください"
                : "検索キーワードや絞り込みを変更してください"}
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
                    onToggle={() => onSelectAll(filtered.map((f) => f.id), !allSelected)}
                  />
                </th>
                <th>質問</th>
                <th style={{ width: 140 }}>カテゴリ</th>
                <th style={{ width: 80 }}>出現</th>
                <th style={{ width: 130 }}>ステータス</th>
                <th style={{ width: 180 }}>ソース</th>
                <th style={{ width: 40 }}></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((faq) => (
                <tr
                  key={faq.id}
                  className="cursor-pointer"
                  onClick={() => onOpen(faq)}
                >
                  <td>
                    <SelectBox
                      checked={selected.has(faq.id)}
                      onToggle={() => onSelect(faq.id, !selected.has(faq.id))}
                    />
                  </td>
                  <td>
                    <p className="text-foreground font-medium line-clamp-2 leading-snug">
                      {faq.question}
                    </p>
                  </td>
                  <td>
                    <CategoryBadge cat={faq.category} />
                  </td>
                  <td className="text-foreground tabular-nums">
                    {faq.frequency}
                    <span className="text-muted-foreground text-[11px] ml-0.5">回</span>
                  </td>
                  <td>
                    <StatusBadge status={faq.status} />
                  </td>
                  <td>
                    {(faq.source_files ?? []).length > 0 ? (
                      <span
                        className="text-[12px] text-muted-foreground flex items-center gap-1 truncate"
                        title={(faq.source_files ?? []).map((s) => s.source_file).join(", ")}
                      >
                        <FileText className="h-3 w-3 shrink-0" />
                        <span className="truncate">{faq.source_files[0].source_file}</span>
                        {faq.source_files.length > 1 && (
                          <span className="shrink-0 text-[11px]">+{faq.source_files.length - 1}</span>
                        )}
                      </span>
                    ) : (
                      <span className="text-[12px] text-muted-foreground">—</span>
                    )}
                  </td>
                  <td>
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

// ── Detail panel ─────────────────────────────────────────────────────────────

function DetailPanel({
  faq, onBack, onReload, showToast, withLoading,
}: {
  faq: Faq;
  onBack: () => void;
  onReload: () => Promise<void>;
  showToast: (msg: string, type?: "ok" | "err") => void;
  withLoading: <T>(fn: () => Promise<T>, message?: string) => Promise<T | undefined>;
}) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [sources, setSources] = useState<SourceBlock[]>([]);
  const [editing, setEditing] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const [ans, src] = await Promise.all([
      getAnswer(faq.id).catch(() => null),
      getSources(faq.id).catch(() => [] as SourceBlock[]),
    ]);
    setAnswer(ans);
    setSources(src);
  }, [faq.id]);

  useEffect(() => { load(); }, [load]);

  const saveField = async (field: string) => {
    const val = editing[field];
    if (val === undefined) return;
    await withLoading(async () => {
      await editDraft(faq.id, field, val);
      showToast("ドラフトを保存しました");
      setEditing((prev) => { const n = { ...prev }; delete n[field]; return n; });
      await load();
    });
  };

  const handleApprove = async (answerType: "from_operator" | "from_general") => {
    await withLoading(async () => {
      await approveFaq(faq.id, answerType);
      showToast("ナレッジベースに反映しました");
      await onReload();
      await load();
    });
  };

  const handleApproveFinal = async (text: string) => {
    await withLoading(async () => {
      await setFinalAnswer(faq.id, text);
      showToast("ナレッジベースに反映しました");
      await onReload();
      await load();
    });
  };

  const handleDeleteThis = async () => {
    if (!window.confirm("この FAQ を削除します。よろしいですか？")) return;
    await withLoading(async () => {
      await deleteFaq(faq.id);
      showToast("FAQ を削除しました");
      await onReload();
      onBack();
    });
  };

  const panels: { key: string; label: string; desc: string; value: string | null; rec: boolean }[] = answer
    ? [
        {
          key: "from_operator",
          label: "回答案 A：オペレーター実績ベース",
          desc: "過去の応対ログから合成",
          value: answer.from_operator,
          rec: answer.recommended === "from_operator",
        },
        {
          key: "from_general",
          label: "回答案 B：一般論ベース",
          desc: "一般的な対応指針から生成",
          value: answer.from_general,
          rec: answer.recommended === "from_general",
        },
        {
          key: "final_answer",
          label: "確定回答",
          desc: "ナレッジベースに反映される最終内容",
          value: answer.final_answer,
          rec: false,
        },
      ]
    : [];

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Top bar */}
      <div className="border-b border-border bg-white px-6 py-3 shrink-0">
        <div className="flex items-center gap-1.5 text-[12px] text-muted-foreground mb-2">
          <button
            onClick={onBack}
            className="hover:text-foreground transition-colors cursor-pointer flex items-center gap-1"
          >
            <ChevronLeft className="h-3 w-3" />
            FAQ 一覧
          </button>
        </div>
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <p className="text-[15px] font-semibold text-foreground leading-snug">{faq.question}</p>
            <div className="flex items-center gap-2 mt-1.5 flex-wrap">
              <StatusBadge status={faq.status} />
              <CategoryBadge cat={faq.category} />
              <span className="text-[12px] text-muted-foreground">
                出現 <span className="text-foreground font-medium">{faq.frequency}</span> 回
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="destructive" size="sm" onClick={handleDeleteThis}>
              <Trash2 className="h-3.5 w-3.5" />削除
            </Button>
          </div>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Sources pane */}
        <aside className="w-80 shrink-0 border-r border-border flex flex-col overflow-hidden bg-surface-muted/30">
          <div className="px-4 py-2.5 border-b border-border bg-white">
            <p className="text-[12px] font-semibold text-foreground flex items-center gap-1.5">
              <MessageSquare className="h-3.5 w-3.5 text-muted-foreground" />
              関連する問い合わせログ
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              この FAQ の根拠となった会話を確認できます
            </p>
          </div>
          <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2.5">
            {sources.length === 0 ? (
              <p className="text-[12px] text-muted-foreground text-center py-8">
                関連ログが見つかりません
              </p>
            ) : (
              sources.map((s, si) => (
                <Card key={si} className="overflow-hidden">
                  <div className="flex items-center justify-between px-3 py-1.5 bg-surface-muted border-b border-border">
                    <span className="text-[11px] text-muted-foreground truncate flex items-center gap-1">
                      <FileText className="h-3 w-3" />
                      {s.source_file}
                    </span>
                    <Badge variant="outline">{s.matched_count} 件</Badge>
                  </div>
                  <div className="divide-y divide-border max-h-72 overflow-y-auto">
                    {s.content.split("\n\n").map((b, bi) => (
                      <p key={bi} className="px-3 py-2 text-[12px] text-foreground/85 whitespace-pre-wrap leading-relaxed">
                        {b}
                      </p>
                    ))}
                  </div>
                </Card>
              ))
            )}
          </div>
        </aside>

        {/* Answer pane */}
        <div className="flex-1 overflow-y-auto px-6 py-5 flex flex-col gap-4 bg-background">
          {answer?.requires_review && answer.review_notes && (
            <div className="flex items-start gap-2 px-3 py-2.5 rounded-md bg-[var(--status-pending-bg)] border border-[var(--status-pending-border)]">
              <Badge variant="pending" className="shrink-0">要確認</Badge>
              <p className="text-[12px] text-[var(--status-pending-fg)] leading-relaxed">
                {answer.review_notes}
              </p>
            </div>
          )}

          {panels.map(({ key, label, desc, value, rec }) => {
            const isFinal = key === "final_answer";
            const editVal = editing[key];
            const displayVal = editVal !== undefined ? editVal : (value ?? "");
            const isApproved = isFinal && faq.status === "approved";

            return (
              <Card
                key={key}
                className={cn(isApproved && "border-[var(--status-approved-border)]")}
              >
                <CardHeader className="border-b border-border flex-row items-center justify-between gap-2">
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold text-foreground">{label}</span>
                      {rec && <Badge variant="brand">推奨</Badge>}
                      {isApproved && <Badge variant="approved">反映済み</Badge>}
                    </div>
                    <p className="text-[11px] text-muted-foreground">{desc}</p>
                  </div>
                  {!isFinal && value && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleApprove(key as "from_operator" | "from_general")}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      これで反映
                    </Button>
                  )}
                </CardHeader>
                <CardContent className="p-3 flex flex-col gap-2">
                  <Textarea
                    value={displayVal}
                    onChange={(e) => setEditing((prev) => ({ ...prev, [key]: e.target.value }))}
                    className="min-h-[96px] text-[13px]"
                    placeholder={isFinal ? "反映済みの回答がここに表示されます" : "回答を入力…"}
                  />
                  {editVal !== undefined && (
                    <div className="flex gap-2 justify-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditing((prev) => { const n = { ...prev }; delete n[key]; return n; })}
                      >
                        キャンセル
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => saveField(key)}>
                        下書き保存
                      </Button>
                      {isFinal && (
                        <Button variant="primary" size="sm" onClick={() => handleApproveFinal(editVal)}>
                          <CheckCircle2 className="h-3 w-3" />
                          ナレッジベースに反映
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}

          {!answer && (
            <div className="text-center py-12 text-[13px] text-muted-foreground">
              この FAQ の回答案はまだ生成されていません
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main ─────────────────────────────────────────────────────────────────────

export function FaqView({ faqs, onReload, showToast, withLoading, initialFaq }: Props) {
  // initialFaq is consumed once on mount (FaqView is remounted via `key` when the
  // operations dashboard requests a specific FAQ — see app/page.tsx).
  const [active, setActive] = useState<Faq | null>(initialFaq ?? null);
  const [filterFileId, setFilterFileId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [exportOpen, setExportOpen] = useState(false);

  const handleSelect = (id: string, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const handleSelectAll = (ids: string[], checked: boolean) => {
    setSelected(checked ? new Set(ids) : new Set());
  };

  const handleDelete = async (ids: string[]) => {
    if (!window.confirm(`${ids.length} 件の FAQ を削除します。よろしいですか？`)) return;
    await withLoading(async () => {
      if (ids.length === 1) {
        await deleteFaq(ids[0]);
      } else {
        await bulkDeleteFaqs(ids);
      }
      showToast(`${ids.length} 件削除しました`);
      setSelected(new Set());
      await onReload();
    }, `${ids.length} 件の FAQ を削除しています…`);
  };

  const handleBulkApprove = async (ids: string[]) => {
    if (!window.confirm(`${ids.length} 件をナレッジベースに反映します。よろしいですか？`)) return;
    await withLoading(async () => {
      const res = await bulkApproveFaqs(ids);
      const skippedMsg = res.skipped.length ? `（${res.skipped.length} 件スキップ：回答未生成など）` : "";
      showToast(`${res.approved} 件をナレッジベースに反映しました${skippedMsg}`);
      setSelected(new Set());
      await onReload();
    }, `${ids.length} 件の FAQ を反映しています…`);
  };

  if (active) {
    return (
      <DetailPanel
        faq={active}
        onBack={() => setActive(null)}
        onReload={onReload}
        showToast={showToast}
        withLoading={withLoading}
      />
    );
  }

  return (
    <>
      <OverviewPanel
        faqs={faqs}
        filterFileId={filterFileId}
        onFilterFileChange={(id) => {
          setFilterFileId(id);
          setSelected(new Set());
        }}
        selected={selected}
        onSelect={handleSelect}
        onSelectAll={handleSelectAll}
        onDelete={handleDelete}
        onBulkApprove={handleBulkApprove}
        onOpen={setActive}
        onExport={() => setExportOpen(true)}
      />
      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        faqs={faqs}
        showToast={showToast}
      />
    </>
  );
}
