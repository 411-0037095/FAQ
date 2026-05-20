"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  Search, Trash2, CheckCircle, ChevronLeft, MessageSquare, ChevronRight, Check, Minus, FileText, FolderOpen,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { Progress } from "@/components/ui/progress";
import {
  type Faq, type Answer, type SourceBlock,
  getAnswer, editDraft, approveFaq, setFinalAnswer, getSources, deleteFaq, bulkDeleteFaqs, bulkApproveFaqs,
} from "@/lib/api";
import { cn } from "@/lib/utils";

interface Props {
  faqs: Faq[];
  onReload: () => Promise<void>;
  showToast: (msg: string, type?: "ok" | "err") => void;
  withLoading: <T>(fn: () => Promise<T>, message?: string) => Promise<T | undefined>;
}

function CategoryBadge({ cat }: { cat: string }) {
  return <Badge variant="secondary" className="text-xs">{cat}</Badge>;
}

// ── File grouping helpers ────────────────────────────────────────────────────

type FileGroup = { id: string; name: string; count: number };

function groupFaqsByFile(faqs: Faq[]): FileGroup[] {
  const map = new Map<string, FileGroup>();
  for (const f of faqs) {
    const sfs = f.source_files ?? [];
    if (sfs.length === 0) {
      const g = map.get("__unmapped__") ?? { id: "__unmapped__", name: "（ソース不明）", count: 0 };
      g.count++;
      map.set("__unmapped__", g);
    } else {
      for (const sf of sfs) {
        const g = map.get(sf.id) ?? { id: sf.id, name: sf.source_file, count: 0 };
        g.count++;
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

// ── Files panel (landing) ────────────────────────────────────────────────────

function FilesPanel({
  faqs, onOpenFile, onOpenAll,
}: {
  faqs: Faq[];
  onOpenFile: (fileId: string) => void;
  onOpenAll: () => void;
}) {
  const groups = groupFaqsByFile(faqs);
  const total = faqs.length;
  const approved = faqs.filter((f) => f.status === "approved").length;

  return (
    <div className="flex flex-col gap-4 p-6 max-w-5xl mx-auto w-full animate-fade-in">
      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: "FAQ 総数", value: total },
          { label: "確定済み", value: approved },
          { label: "未確定", value: total - approved },
          { label: "ソースファイル", value: groups.filter((g) => g.id !== "__unmapped__").length },
        ].map(({ label, value }) => (
          <Card key={label}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="text-2xl font-semibold text-foreground mt-1">{value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="py-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-muted-foreground" />
            取り込み元ファイル
          </CardTitle>
        </CardHeader>
        <Separator />
        {/* "すべて" 行 */}
        <div
          className="flex items-center gap-3 px-4 py-3 border-b border-border hover:bg-accent/40 transition-colors cursor-pointer group"
          onClick={onOpenAll}
        >
          <div className="rounded bg-secondary p-1.5">
            <FolderOpen className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground">すべての FAQ</p>
            <p className="text-xs text-muted-foreground mt-0.5">ファイル横断で全件表示</p>
          </div>
          <Badge variant="secondary" className="text-xs shrink-0">{total} 件</Badge>
          <ChevronRight className="h-4 w-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
        </div>
        {/* ファイル行 */}
        {groups.length === 0 ? (
          <div className="px-4 py-12 text-center text-sm text-muted-foreground">
            FAQ がまだありません。データを取り込んで分析してください。
          </div>
        ) : (
          groups.map((g) => (
            <div
              key={g.id}
              className="flex items-center gap-3 px-4 py-3 border-b border-border last:border-0 hover:bg-accent/40 transition-colors cursor-pointer group"
              onClick={() => onOpenFile(g.id)}
            >
              <div className="rounded bg-secondary p-1.5">
                <FileText className="h-4 w-4 text-muted-foreground" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-foreground truncate">{g.name}</p>
              </div>
              <Badge variant="secondary" className="text-xs shrink-0">抽出：{g.count} 件</Badge>
              <ChevronRight className="h-4 w-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
            </div>
          ))
        )}
      </Card>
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
        "shrink-0 h-6 w-6 rounded-md border-2 flex items-center justify-center transition-colors cursor-pointer",
        checked || indeterminate
          ? "bg-primary border-primary text-primary-foreground"
          : "border-muted-foreground/50 bg-background hover:border-foreground hover:bg-accent"
      )}
    >
      {indeterminate
        ? <Minus className="h-4 w-4" strokeWidth={3} />
        : checked
          ? <Check className="h-4 w-4" strokeWidth={3} />
          : null}
    </button>
  );
}

// ── Overview panel ───────────────────────────────────────────────────────────

function OverviewPanel({
  faqs, filterFileId, onFilterFileChange, onBack, selected, onSelect, onSelectAll, onDelete, onBulkApprove, onOpen,
}: {
  faqs: Faq[];
  filterFileId: string | null;
  onFilterFileChange: (id: string | null) => void;
  onBack: () => void;
  selected: Set<string>;
  onSelect: (id: string, checked: boolean) => void;
  onSelectAll: (ids: string[], checked: boolean) => void;
  onDelete: (ids: string[]) => void;
  onBulkApprove: (ids: string[]) => void;
  onOpen: (faq: Faq) => void;
}) {
  const [search, setSearch] = useState("");
  const fileGroups = groupFaqsByFile(faqs);
  const scoped = faqs.filter((f) => faqMatchesFile(f, filterFileId));
  const filtered = scoped.filter((f) =>
    f.question.toLowerCase().includes(search.toLowerCase()) ||
    f.category.toLowerCase().includes(search.toLowerCase())
  );
  const total = scoped.length;
  const approved = scoped.filter((f) => f.status === "approved").length;
  const currentFileName = filterFileId
    ? (fileGroups.find((g) => g.id === filterFileId)?.name ?? filterFileId)
    : "すべての FAQ";

  return (
    <div className="flex flex-col gap-4 p-6 max-w-5xl mx-auto w-full animate-fade-in">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm">
        <button
          onClick={onBack}
          className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
        >
          <ChevronLeft className="h-4 w-4" />
          ファイル一覧へ
        </button>
        <span className="text-muted-foreground">/</span>
        <span className="font-medium text-foreground truncate">{currentFileName}</span>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: "対象FAQ数", value: total },
          { label: "確定済み", value: approved },
          { label: "未確定", value: total - approved },
          { label: "カバー率", value: `${total ? Math.round((approved / total) * 100) : 0}%` },
        ].map(({ label, value }) => (
          <Card key={label}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="text-2xl font-semibold text-foreground mt-1">{value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* List */}
      <Card>
        <CardHeader className="flex-row items-center justify-between gap-3 py-3 flex-wrap">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 max-w-xs">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <input
                className="w-full h-8 pl-8 pr-3 text-sm rounded-md border border-input bg-background focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 outline-none transition-colors"
                placeholder="検索…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Select
              value={filterFileId ?? ""}
              onChange={(e) => onFilterFileChange(e.target.value || null)}
              className="max-w-[200px]"
            >
              <option value="">すべてのファイル</option>
              {fileGroups.map((g) => (
                <option key={g.id} value={g.id}>{g.name} ({g.count})</option>
              ))}
            </Select>
          </div>
          {selected.size > 0 && (
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => onBulkApprove(Array.from(selected))}
              >
                <CheckCircle className="h-3.5 w-3.5" />
                {selected.size} 件確定
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => onDelete(Array.from(selected))}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {selected.size} 件削除
              </Button>
            </div>
          )}
        </CardHeader>
        <Separator />
        {/* Header row */}
        <div className="flex items-center gap-3 px-4 py-2 text-xs text-muted-foreground border-b border-border bg-muted/30">
          <SelectBox
            checked={filtered.length > 0 && filtered.every((f) => selected.has(f.id))}
            indeterminate={filtered.some((f) => selected.has(f.id)) && !filtered.every((f) => selected.has(f.id))}
            onToggle={() =>
              onSelectAll(filtered.map((f) => f.id), !filtered.every((f) => selected.has(f.id)))
            }
          />
          <span className="flex-1">質問</span>
          <span className="w-20 text-right hidden md:block">出現回数</span>
          <span className="w-16 text-right">ステータス</span>
          <span className="w-8" />
        </div>
        {filtered.length === 0 ? (
          <div className="px-4 py-12 text-center text-sm text-muted-foreground">
            {faqs.length === 0 ? "FAQ がありません。データ取り込みから分析してください。" : "検索結果がありません"}
          </div>
        ) : (
          filtered.map((faq) => (
            <div
              key={faq.id}
              className={cn(
                "flex items-center gap-3 px-4 py-3 border-b border-border last:border-0 hover:bg-accent/40 transition-colors group cursor-pointer",
                faq.status === "approved" && "border-l-2 border-l-foreground"
              )}
              onClick={() => onOpen(faq)}
            >
              <SelectBox
                checked={selected.has(faq.id)}
                onToggle={() => onSelect(faq.id, !selected.has(faq.id))}
              />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-foreground line-clamp-2">{faq.question}</p>
                <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                  <CategoryBadge cat={faq.category} />
                  <span className="text-xs text-muted-foreground">信頼度 {Math.round(faq.confidence * 100)}%</span>
                  {(faq.source_files ?? []).length > 0 && (
                    <span
                      className="text-xs text-muted-foreground flex items-center gap-1 truncate max-w-[260px]"
                      title={(faq.source_files ?? []).map((s) => s.source_file).join(", ")}
                    >
                      <FileText className="h-3 w-3 shrink-0" />
                      <span className="truncate">{faq.source_files[0].source_file}</span>
                      {faq.source_files.length > 1 && (
                        <span className="shrink-0">+{faq.source_files.length - 1} 件</span>
                      )}
                    </span>
                  )}
                </div>
              </div>
              <span className="text-sm text-muted-foreground w-20 text-right hidden md:block shrink-0">
                {faq.frequency} 回
              </span>
              <span className="w-16 text-right shrink-0">
                {faq.status === "approved" ? (
                  <Badge variant="default" className="text-xs">確定</Badge>
                ) : (
                  <Badge variant="outline" className="text-xs">未確定</Badge>
                )}
              </span>
              <ChevronRight className="h-4 w-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
            </div>
          ))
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
      showToast("保存しました");
      setEditing((prev) => { const n = { ...prev }; delete n[field]; return n; });
      await load();
    });
  };

  const handleApprove = async (answerType: "from_operator" | "from_general") => {
    await withLoading(async () => {
      await approveFaq(faq.id, answerType);
      showToast("確定しました");
      await onReload();
      await load();
    });
  };

  const handleApproveFinal = async (text: string) => {
    await withLoading(async () => {
      await setFinalAnswer(faq.id, text);
      showToast("確定しました");
      await onReload();
      await load();
    });
  };

  const handleDeleteThis = async () => {
    await withLoading(async () => {
      await deleteFaq(faq.id);
      showToast("FAQ を削除しました");
      await onReload();
      onBack();
    });
  };

  const panels: { key: string; label: string; value: string | null; rec: boolean }[] = answer
    ? [
        { key: "from_operator", label: "A案：オペレーター実績ベース", value: answer.from_operator, rec: answer.recommended === "from_operator" },
        { key: "from_general", label: "B案：一般論ベース", value: answer.from_general, rec: answer.recommended === "from_general" },
        { key: "final_answer", label: "確定済み回答", value: answer.final_answer, rec: false },
      ]
    : [];

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Top bar */}
      <div className="flex items-start gap-3 px-5 py-3 border-b border-border bg-background shrink-0">
        <button
          onClick={onBack}
          className="mt-0.5 p-1 rounded text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-foreground leading-snug">{faq.question}</p>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <CategoryBadge cat={faq.category} />
            <span className="text-xs text-muted-foreground">{faq.frequency} 回出現</span>
            <span className="text-xs text-muted-foreground">信頼度 {Math.round(faq.confidence * 100)}%</span>
            {faq.status === "approved"
              ? <Badge variant="default" className="text-xs">確定</Badge>
              : <Badge variant="outline" className="text-xs">未確定</Badge>}
          </div>
        </div>
        <Button variant="destructive" size="sm" onClick={handleDeleteThis}>
          <Trash2 className="h-3.5 w-3.5" />削除
        </Button>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Sources pane */}
        <div className="w-72 shrink-0 border-r border-border flex flex-col overflow-hidden bg-muted/20">
          <div className="px-3 py-2 border-b border-border bg-background">
            <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
              <MessageSquare className="h-3.5 w-3.5" />
              関連会話ログ
            </p>
          </div>
          <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
            {sources.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-8">関連するログなし</p>
            ) : (
              sources.map((s, si) => (
                <Card key={si} className="overflow-hidden">
                  <div className="flex items-center justify-between px-3 py-1.5 bg-muted border-b border-border">
                    <p className="text-xs text-muted-foreground truncate">{s.source_file}</p>
                    <Badge variant="secondary" className="text-[10px] ml-2 shrink-0">{s.matched_count}件</Badge>
                  </div>
                  <div className="divide-y divide-border max-h-80 overflow-y-auto">
                    {s.content.split("\n\n").map((b, bi) => (
                      <p key={bi} className="px-3 py-2 text-xs text-foreground/80 whitespace-pre-wrap leading-relaxed">
                        {b}
                      </p>
                    ))}
                  </div>
                </Card>
              ))
            )}
          </div>
        </div>

        {/* Answer pane */}
        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
          {answer?.requires_review && answer.review_notes && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-muted text-xs text-muted-foreground">
              <span className="font-medium shrink-0">確認事項：</span>
              {answer.review_notes}
            </div>
          )}

          {panels.map(({ key, label, value, rec }) => {
            const isFinal = key === "final_answer";
            const editVal = editing[key];
            const displayVal = editVal !== undefined ? editVal : (value ?? "");

            return (
              <Card
                key={key}
                className={cn(
                  isFinal && faq.status === "approved" && "ring-2 ring-foreground/20"
                )}
              >
                <CardHeader className="py-2.5 px-4 flex-row items-center justify-between gap-2 bg-muted/30">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-foreground">{label}</span>
                    {rec && <Badge variant="default" className="text-xs">★ 推奨</Badge>}
                    {isFinal && faq.status === "approved" && (
                      <CheckCircle className="h-3.5 w-3.5 text-foreground" />
                    )}
                  </div>
                  {!isFinal && value && (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => handleApprove(key as "from_operator" | "from_general")}
                    >
                      <CheckCircle className="h-3 w-3" />確定
                    </Button>
                  )}
                </CardHeader>
                <CardContent className="p-3 flex flex-col gap-2">
                  <Textarea
                    value={displayVal}
                    onChange={(e) => setEditing((prev) => ({ ...prev, [key]: e.target.value }))}
                    className="min-h-[80px] text-sm"
                    placeholder={isFinal ? "確定した回答がここに表示されます" : "回答を入力…"}
                  />
                  {editVal !== undefined && (
                    <div className="flex gap-2 justify-end">
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => setEditing((prev) => { const n = { ...prev }; delete n[key]; return n; })}
                      >
                        キャンセル
                      </Button>
                      <Button size="xs" onClick={() => saveField(key)}>保存</Button>
                      {isFinal && (
                        <Button size="xs" onClick={() => handleApproveFinal(editVal)}>
                          <CheckCircle className="h-3 w-3" />確定
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}

          {!answer && (
            <div className="text-center py-12 text-sm text-muted-foreground">
              回答がまだ生成されていません
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main ─────────────────────────────────────────────────────────────────────

export function FaqView({ faqs, onReload, showToast, withLoading }: Props) {
  const [active, setActive] = useState<Faq | null>(null);
  const [view, setView] = useState<"files" | "list">("files");
  const [filterFileId, setFilterFileId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const handleSelect = (id: string, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      checked ? next.add(id) : next.delete(id);
      return next;
    });
  };

  const handleSelectAll = (ids: string[], checked: boolean) => {
    setSelected(checked ? new Set(ids) : new Set());
  };

  const handleDelete = async (ids: string[]) => {
    if (!window.confirm(`${ids.length} 件のFAQを削除します。よろしいですか？`)) return;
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
    if (!window.confirm(`${ids.length} 件のFAQを推奨回答で一括確定します。よろしいですか？`)) return;
    await withLoading(async () => {
      const res = await bulkApproveFaqs(ids);
      const skippedMsg = res.skipped.length ? `（${res.skipped.length} 件スキップ：回答未生成など）` : "";
      showToast(`${res.approved} 件確定しました${skippedMsg}`);
      setSelected(new Set());
      await onReload();
    }, `${ids.length} 件の FAQ を確定しています…`);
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

  if (view === "files") {
    return (
      <FilesPanel
        faqs={faqs}
        onOpenFile={(id) => {
          setFilterFileId(id);
          setSelected(new Set());
          setView("list");
        }}
        onOpenAll={() => {
          setFilterFileId(null);
          setSelected(new Set());
          setView("list");
        }}
      />
    );
  }

  return (
    <OverviewPanel
      faqs={faqs}
      filterFileId={filterFileId}
      onFilterFileChange={(id) => {
        setFilterFileId(id);
        setSelected(new Set());
      }}
      onBack={() => {
        setSelected(new Set());
        setView("files");
      }}
      selected={selected}
      onSelect={handleSelect}
      onSelectAll={handleSelectAll}
      onDelete={handleDelete}
      onBulkApprove={handleBulkApprove}
      onOpen={setActive}
    />
  );
}
