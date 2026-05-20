"use client";

import React from "react";
import { ArrowDown, CheckCircle, Clock, PhoneIncoming, Brain, FileCheck, Archive } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { type Faq } from "@/lib/api";
import { cn } from "@/lib/utils";

interface Props {
  faqs: Faq[];
  onOpenFaq: (faq: Faq) => void;
}

function FlowNode({
  icon: Icon,
  label,
  sub,
  count,
  onClick,
  accent,
}: {
  icon: React.ElementType;
  label: string;
  sub?: string;
  count?: number | string;
  onClick?: () => void;
  accent?: boolean;
}) {
  return (
    <Card
      className={cn(
        "min-w-[160px] text-center transition-all",
        onClick && "cursor-pointer hover:ring-2 hover:ring-foreground/20 hover:-translate-y-0.5",
        accent && "ring-2 ring-foreground/20"
      )}
      onClick={onClick}
    >
      <CardContent className="p-4 flex flex-col items-center gap-1.5">
        <div className={cn("rounded-full p-2", accent ? "bg-foreground text-background" : "bg-secondary text-foreground")}>
          <Icon className="h-4 w-4" />
        </div>
        <p className="text-xs font-semibold text-foreground">{label}</p>
        {count !== undefined && (
          <p className="text-2xl font-semibold text-foreground leading-none">{count}</p>
        )}
        {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
      </CardContent>
    </Card>
  );
}

function FlowArrow() {
  return (
    <div className="flex justify-center py-1">
      <ArrowDown className="h-4 w-4 text-muted-foreground" />
    </div>
  );
}

function CategoryCards({ faqs, onOpen }: { faqs: Faq[]; onOpen: (f: Faq) => void }) {
  const cats = faqs.reduce<Record<string, Faq[]>>((acc, f) => {
    (acc[f.category] ??= []).push(f);
    return acc;
  }, {});

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 w-full">
      {Object.entries(cats).map(([cat, items]) => {
        const approved = items.filter((f) => f.status === "approved").length;
        const pct = Math.round((approved / items.length) * 100);
        return (
          <Card key={cat} className="overflow-hidden">
            <div className="px-3 pt-3 pb-2">
              <p className="text-xs font-semibold text-foreground truncate">{cat}</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">{items.length} FAQ</p>
              <Progress value={pct} className="mt-2 h-1" />
              <p className="text-[10px] text-muted-foreground mt-1">{approved}/{items.length} 確定</p>
            </div>
            <div className="border-t border-border divide-y divide-border max-h-48 overflow-y-auto">
              {items.map((f) => (
                <button
                  key={f.id}
                  onClick={() => onOpen(f)}
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-left hover:bg-accent/50 transition-colors"
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full shrink-0",
                      f.status === "approved" ? "bg-foreground" : "bg-border"
                    )}
                  />
                  <span className="text-[11px] text-foreground truncate flex-1">{f.question}</span>
                </button>
              ))}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

export function WorkflowView({ faqs, onOpenFaq }: Props) {
  const total = faqs.length;
  const approved = faqs.filter((f) => f.status === "approved").length;
  const pending = total - approved;
  const covPct = total ? Math.round((approved / total) * 100) : 0;

  return (
    <div className="flex flex-col gap-6 p-8 max-w-6xl mx-auto w-full animate-fade-in">
      <div>
        <h1 className="text-xl font-semibold text-foreground">問い合わせ処理ワークフロー</h1>
        <p className="text-sm text-muted-foreground mt-1">
          着信からナレッジ化までの全体フローと、各カテゴリの FAQ カバレッジを表示します。
        </p>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card><CardContent className="p-4">
          <p className="text-xs text-muted-foreground">FAQ 総数</p>
          <p className="text-2xl font-semibold mt-1">{total}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <p className="text-xs text-muted-foreground">確定済み</p>
          <p className="text-2xl font-semibold mt-1">{approved}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <p className="text-xs text-muted-foreground">未確定</p>
          <p className="text-2xl font-semibold mt-1">{pending}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <p className="text-xs text-muted-foreground">カバー率</p>
          <p className="text-2xl font-semibold mt-1">{covPct}%</p>
          <Progress value={covPct} className="mt-2 h-1" />
        </CardContent></Card>
      </div>

      {/* Flow */}
      <Card>
        <CardContent className="p-6">
          <div className="flex flex-col items-center gap-0">
            <FlowNode icon={PhoneIncoming} label="着信・問い合わせ受付" sub="全チャネル対応" />
            <FlowArrow />
            <FlowNode icon={Brain} label="AI FAQ 自動分析" sub="会話ログ解析" count={total} accent />
            <FlowArrow />

            {/* Branch */}
            <div className="flex gap-8 w-full justify-center">
              <div className="flex flex-col items-center gap-0">
                <FlowNode icon={CheckCircle} label="確定済み FAQ" sub="即時回答可能" count={approved} />
                <FlowArrow />
                <FlowNode icon={Archive} label="ナレッジベース蓄積" sub="継続的改善" />
              </div>
              <div className="flex flex-col items-center gap-0">
                <FlowNode icon={Clock} label="レビュー待ち" sub="担当者確認" count={pending} />
                <FlowArrow />
                <FlowNode icon={FileCheck} label="回答承認・確定" sub="FAQ 管理で実施" />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Category breakdown */}
      {faqs.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-foreground">カテゴリ別 FAQ</h2>
          <CategoryCards faqs={faqs} onOpen={onOpenFaq} />
        </div>
      )}

      {faqs.length === 0 && (
        <div className="text-center py-12 text-sm text-muted-foreground">
          FAQ がありません。データ取り込みから分析してください。
        </div>
      )}
    </div>
  );
}
