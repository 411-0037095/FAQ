"use client";

import { CheckCircle2, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";

interface ToastProps {
  msg: string;
  type: "ok" | "err";
}

export function Toast({ msg, type }: ToastProps) {
  return (
    <div
      className={cn(
        "fixed bottom-5 left-1/2 -translate-x-1/2 z-[999] flex items-center gap-2 px-3.5 py-2.5 rounded-md text-[13px] font-medium pointer-events-none animate-fade-in shadow-md border",
        type === "err"
          ? "bg-white text-destructive border-destructive/30"
          : "bg-white text-foreground border-border"
      )}
    >
      {type === "err"
        ? <AlertCircle className="h-3.5 w-3.5 text-destructive shrink-0" />
        : <CheckCircle2 className="h-3.5 w-3.5 text-[var(--status-approved-fg)] shrink-0" />}
      {msg}
    </div>
  );
}
