"use client";

import { cn } from "@/lib/utils";
import { Upload, ListChecks, GitBranch } from "lucide-react";

export type Tab = 0 | 1 | 2;

const TABS = [
  { label: "データ取り込み", icon: Upload },
  { label: "FAQ 管理", icon: ListChecks },
  { label: "ワークフロー", icon: GitBranch },
] as const;

interface NavProps {
  tab: Tab;
  onChange: (t: Tab) => void;
  doneCount: number;
}

export function Nav({ tab, onChange, doneCount }: NavProps) {
  return (
    <nav className="bg-primary text-primary-foreground flex items-stretch px-6 h-13 shrink-0 select-none">
      <span className="flex items-center font-semibold text-base mr-8 whitespace-nowrap opacity-90">
        FAQ 自動生成ツール
      </span>
      <div className="flex flex-1 gap-0">
        {TABS.map(({ label, icon: Icon }, i) => {
          const active = tab === i;
          const done = i === 0 && doneCount > 0;
          return (
            <button
              key={i}
              onClick={() => onChange(i as Tab)}
              className={cn(
                "flex items-center gap-2 px-4 h-full text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap",
                active
                  ? "border-primary-foreground text-primary-foreground"
                  : "border-transparent text-primary-foreground/50 hover:text-primary-foreground/80 hover:bg-white/5"
              )}
            >
              <span
                className={cn(
                  "flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold shrink-0",
                  active
                    ? "bg-primary-foreground text-primary"
                    : done
                    ? "bg-primary-foreground/60 text-primary"
                    : "bg-white/10 text-primary-foreground/60"
                )}
              >
                {done && !active ? <span className="text-[10px]">✓</span> : i + 1}
              </span>
              {label}
              {i === 1 && doneCount > 0 && (
                <span className="ml-1 rounded-full bg-primary-foreground/20 px-1.5 py-px text-[10px] font-semibold">
                  {doneCount}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
