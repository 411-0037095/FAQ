"use client";

import { cn } from "@/lib/utils";

interface ToastProps {
  msg: string;
  type: "ok" | "err";
}

export function Toast({ msg, type }: ToastProps) {
  return (
    <div
      className={cn(
        "fixed bottom-5 left-1/2 -translate-x-1/2 z-[999] px-4 py-2.5 rounded-lg text-sm font-medium text-white shadow-lg pointer-events-none animate-fade-in",
        type === "err" ? "bg-destructive" : "bg-foreground"
      )}
    >
      {msg}
    </div>
  );
}
