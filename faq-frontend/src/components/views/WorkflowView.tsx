"use client";

import React, { useMemo } from "react";
import {
  Inbox, ListChecks,
  Clock, ChevronRight, Layers, MessageSquare, CheckCircle2, FileCheck, Archive, AlertCircle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { type Faq, type Transcript } from "@/lib/api";
import { cn } from "@/lib/utils";

interface Props {
  faqs: Faq[];
  transcripts: Transcript[];
  onOpenFaq: (faq: Faq) => void;
  onJumpToIngest: () => void;
  onJumpToFaq: () => void;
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
      <p className="text-[22px] font-semibold text-foreground leading-tight mt-1">{value}</p>
      {hint && <p className="text-[11px] text-muted-foreground mt-0.5">{hint}</p>}
    </div>
  );
}

// ── Flow Diagram ──────────────────────────────────────────────────────────────

function FlowNode({
  step,
  icon: Icon,
  label,
  sub,
  count,
  onClick,
}: {
  step?: string;
  icon: React.ElementType;
  label: string;
  sub?: string;
  count?: number | string;
  onClick?: () => void;
}) {
  return (
    <div
      className={cn(
        "w-full max-w-[280px] rounded-md border border-border bg-white px-3.5 py-2.5 transition-colors",
        onClick && "cursor-pointer hover:border-border-strong hover:bg-surface-muted/40"
      )}
      onClick={onClick}
    >
      <div className="flex items-center gap-3">
        {step && (
          <span className="text-[10px] font-semibold text-muted-foreground tabular-nums shrink-0 w-6">
            {step}
          </span>
        )}
        <Icon className="h-3.5 w-3.5 text-muted-foreground shrink-0" strokeWidth={1.75} />
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-semibold text-foreground leading-tight">{label}</p>
          {sub && <p className="text-[11px] text-muted-foreground mt-0.5 leading-tight">{sub}</p>}
        </div>
        {count !== undefined && (
          <span className="text-[14px] font-semibold text-foreground tabular-nums shrink-0">
            {typeof count === "number" ? count.toLocaleString() : count}
            <span className="text-[10px] text-muted-foreground font-normal ml-0.5">件</span>
          </span>
        )}
      </div>
    </div>
  );
}

function FlowConnector() {
  return <div className="w-px h-4 bg-border my-0.5" />;
}

function FlowBranchConnector() {
  return (
    <div className="relative w-full max-w-[640px] mx-auto my-0.5" style={{ height: 24 }}>
      {/* drop from trunk */}
      <div className="absolute left-1/2 top-0 -translate-x-px w-px h-3 bg-border" />
      {/* horizontal split */}
      <div className="absolute left-[25%] right-[25%] top-3 h-px bg-border" />
      {/* legs to each branch */}
      <div className="absolute left-[25%] -translate-x-px top-3 w-px h-3 bg-border" />
      <div className="absolute right-[25%] translate-x-px top-3 w-px h-3 bg-border" />
    </div>
  );
}

// ── Main ──────────────────────────────────────────────────────────────────────

export function WorkflowView({ faqs, transcripts, onOpenFaq, onJumpToIngest, onJumpToFaq }: Props) {
  const total = faqs.length;
  const approved = faqs.filter((f) => f.status === "approved").length;
  const pending = total - approved;
  const transcriptCount = transcripts.length;
  const unprocessedTranscripts = transcripts.filter((t) => t.faq_count === 0).length;

  // Pending queue, sorted by frequency desc (scrollable inside the card)
  const pendingQueue = useMemo(
    () => faqs.filter((f) => f.status === "pending").sort((a, b) => b.frequency - a.frequency),
    [faqs]
  );

  const categoryStats = useMemo(() => {
    const map = new Map<string, number>();
    faqs.forEach((f) => {
      map.set(f.category, (map.get(f.category) ?? 0) + 1);
    });
    return Array.from(map.entries())
      .map(([cat, count]) => ({ cat, count }))
      .sort((a, b) => b.count - a.count);
  }, [faqs]);

  const maxCategoryCount = categoryStats[0]?.count ?? 1;

  return (
    <div className="px-8 py-6 max-w-7xl mx-auto w-full animate-fade-in">
      {/* Header */}
      <div className="pb-5 border-b border-border mb-5">
        <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Operations</p>
        <h1 className="text-[20px] font-semibold text-foreground mt-0.5">運用ダッシュボード</h1>
        <p className="text-[12px] text-muted-foreground mt-1">
          問い合わせログから FAQ ナレッジベース化までの処理状況を一覧表示します。
        </p>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        <KpiTile label="取り込み済みログ" value={transcriptCount} hint={`未処理 ${unprocessedTranscripts} 件`} />
        <KpiTile label="FAQ 候補 総数" value={total} />
        <KpiTile label="レビュー待ち" value={pending} hint="要対応" />
        <KpiTile label="公開中 FAQ" value={approved} hint="ナレッジベース反映済み" />
      </div>

      {/* Flow diagram */}
      <Card className="mb-5">
        <CardHeader className="border-b border-border flex-row items-center justify-between">
          <CardTitle>処理フロー</CardTitle>
          <span className="text-[11px] text-muted-foreground">
            問い合わせ受付からナレッジベース反映までの全体像
          </span>
        </CardHeader>
        <CardContent className="p-6">
          <div className="flex flex-col items-center max-w-[640px] mx-auto">
            <FlowNode
              step="01"
              icon={MessageSquare}
              label="問い合わせ受付"
              sub="電話・メール・チャット等"
            />
            <FlowConnector />
            <FlowNode
              step="02"
              icon={Inbox}
              label="ログ取り込み"
              sub="CSV / Excel / TXT を取り込み"
              count={transcriptCount}
            />
            <FlowConnector />
            <FlowNode
              step="03"
              icon={Layers}
              label="FAQ 候補抽出"
              sub="頻出質問パターンを集約"
              count={total}
            />

            {/* Branch — レビュー / 公開 の分岐 */}
            <FlowBranchConnector />
            <div className="grid grid-cols-2 gap-6 w-full">
              <div className="flex flex-col items-center gap-0">
                <FlowNode
                  step="04"
                  icon={Clock}
                  label="レビュー待ち"
                  sub="担当者による確認"
                  count={pending}
                />
                <FlowConnector />
                <FlowNode
                  step="05"
                  icon={FileCheck}
                  label="承認・編集"
                  sub="FAQ 管理画面で実施"
                  onClick={onJumpToFaq}
                />
              </div>
              <div className="flex flex-col items-center gap-0">
                <FlowNode
                  step="04"
                  icon={CheckCircle2}
                  label="公開中 FAQ"
                  sub="ナレッジベース反映済み"
                  count={approved}
                />
                <FlowConnector />
                <FlowNode
                  step="05"
                  icon={Archive}
                  label="ナレッジベース"
                  sub="運用・継続的改善"
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Two columns — bottom-aligned with internal scroll */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-5 lg:h-[560px]">
        {/* Review queue */}
        <Card className="flex flex-col overflow-hidden">
          <CardHeader className="border-b border-border flex-row items-center justify-between shrink-0">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                レビュー待ち
              </CardTitle>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                出現頻度の高い候補から順に対応してください
              </p>
            </div>
            <Badge variant="pending">{pending} 件</Badge>
          </CardHeader>
          <div className="flex-1 overflow-y-auto min-h-0">
            {pendingQueue.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <div className="h-8 w-8 rounded-full bg-[var(--status-approved-bg)] border border-[var(--status-approved-border)] flex items-center justify-center mx-auto mb-2">
                  <ListChecks className="h-4 w-4 text-[var(--status-approved-fg)]" />
                </div>
                <p className="text-[13px] text-foreground">レビュー待ちはありません</p>
                <p className="text-[11px] text-muted-foreground mt-1">
                  {total === 0
                    ? "ログを取り込み、FAQ 候補を抽出してください"
                    : "すべての候補がナレッジベースに反映されています"}
                </p>
              </div>
            ) : (
              <table className="data-table">
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th>質問</th>
                    <th style={{ width: 110 }}>カテゴリ</th>
                    <th style={{ width: 80 }}>出現</th>
                    <th style={{ width: 40 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {pendingQueue.map((f) => (
                    <tr key={f.id} className="cursor-pointer" onClick={() => onOpenFaq(f)}>
                      <td>
                        <p className="text-foreground line-clamp-1 font-medium">{f.question}</p>
                      </td>
                      <td>
                        <Badge variant="neutral">{f.category}</Badge>
                      </td>
                      <td className="text-foreground tabular-nums">
                        {f.frequency}
                        <span className="text-muted-foreground text-[11px] ml-0.5">回</span>
                      </td>
                      <td>
                        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>

        {/* Category distribution */}
        <Card className="flex flex-col overflow-hidden min-h-0">
          <CardHeader className="border-b border-border shrink-0">
            <CardTitle>カテゴリ別 FAQ 件数</CardTitle>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              抽出された候補の分布
            </p>
          </CardHeader>
          <div className="flex-1 overflow-y-auto min-h-0 p-3 flex flex-col gap-1.5">
            {categoryStats.length === 0 ? (
              <p className="text-[12px] text-muted-foreground text-center py-6">
                データがありません
              </p>
            ) : (
              categoryStats.map(({ cat, count }) => {
                const pct = Math.round((count / maxCategoryCount) * 100);
                return (
                  <div key={cat} className="px-2 py-1.5 rounded hover:bg-surface-muted/60 transition-colors">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-[12px] text-foreground font-medium truncate">{cat}</span>
                      <span className="text-[11px] text-muted-foreground shrink-0 tabular-nums">
                        {count} 件
                      </span>
                    </div>
                    <div className="h-1 rounded-full bg-surface-muted overflow-hidden">
                      <div
                        className="h-full bg-[var(--brand)]/70"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>
      </div>

      {total === 0 && transcriptCount === 0 && (
        <div className="flex items-start gap-2 px-3 py-2.5 rounded-md bg-[var(--brand-soft)] border border-[var(--brand-border)] mt-5">
          <AlertCircle className="h-3.5 w-3.5 text-[var(--brand)] mt-0.5 shrink-0" />
          <div className="flex-1 text-[12px] text-foreground">
            まずは
            <button onClick={onJumpToIngest} className="text-[var(--brand)] hover:underline mx-1 cursor-pointer font-medium">
              問い合わせログ画面
            </button>
            から CSV / Excel / TXT を取り込み、FAQ 候補抽出を開始してください。
          </div>
        </div>
      )}
    </div>
  );
}
