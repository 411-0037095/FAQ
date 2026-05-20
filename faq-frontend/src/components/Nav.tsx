"use client";

import { cn } from "@/lib/utils";
import { Inbox, BookOpen, Activity, Database } from "lucide-react";

export type Tab = 0 | 1 | 2;

const TABS = [
  {
    label: "問い合わせログ",
    sub: "Ingest",
    icon: Inbox,
  },
  {
    label: "FAQ 管理",
    sub: "Knowledge Base",
    icon: BookOpen,
  },
  {
    label: "運用ダッシュボード",
    sub: "Operations",
    icon: Activity,
  },
] as const;

interface NavProps {
  tab: Tab;
  onChange: (t: Tab) => void;
  doneCount: number;
}

export function Nav({ tab, onChange, doneCount }: NavProps) {
  return (
    <aside className="w-56 shrink-0 bg-white border-r border-border flex flex-col select-none">
      {/* Brand */}
      <div className="px-4 py-3 border-b border-border">
        <div className="flex items-center gap-2">
          <div className="h-7 w-7 rounded-md bg-[var(--brand)] flex items-center justify-center shrink-0">
            <Database className="h-4 w-4 text-white" />
          </div>
          <div className="flex flex-col leading-tight min-w-0">
            <span className="text-[13px] font-semibold text-foreground tracking-tight truncate">
              Knowledge Hub
            </span>
            <span className="text-[10px] text-muted-foreground truncate">
              FAQ 運用管理
            </span>
          </div>
        </div>
      </div>

      {/* Nav tabs */}
      <nav className="flex-1 overflow-y-auto px-2 py-3 flex flex-col gap-0.5">
        <div className="px-2 py-1">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
            ワークスペース
          </span>
        </div>
        {TABS.map(({ label, sub, icon: Icon }, i) => {
          const active = tab === i;
          return (
            <button
              key={i}
              onClick={() => onChange(i as Tab)}
              className={cn(
                "group relative flex items-center gap-2 px-2 py-1.5 rounded-md text-[13px] font-medium transition-colors cursor-pointer text-left",
                active
                  ? "bg-[var(--brand-soft)] text-[var(--brand)]"
                  : "text-foreground hover:bg-surface-muted"
              )}
            >
              <Icon
                className={cn(
                  "h-3.5 w-3.5 shrink-0",
                  active ? "text-[var(--brand)]" : "text-muted-foreground group-hover:text-foreground"
                )}
                strokeWidth={2}
              />
              <span className="flex-1 truncate">{label}</span>
              {i === 1 && doneCount > 0 && (
                <span
                  className={cn(
                    "inline-flex items-center justify-center min-w-[20px] h-[18px] px-1 rounded-full text-[10px] font-semibold border",
                    active
                      ? "bg-white text-[var(--brand)] border-[var(--brand-border)]"
                      : "bg-secondary text-secondary-foreground border-border"
                  )}
                >
                  {doneCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="px-3 py-2.5 border-t border-border flex items-center gap-2">
        <div className="h-6 w-6 rounded-full bg-secondary border border-border flex items-center justify-center text-[10px] font-semibold text-muted-foreground shrink-0">
          M
        </div>
        <div className="flex flex-col leading-tight min-w-0">
          <span className="text-[11px] font-medium text-foreground truncate">Default</span>
          <span className="text-[10px] text-muted-foreground truncate">ワークスペース</span>
        </div>
      </div>
    </aside>
  );
}
