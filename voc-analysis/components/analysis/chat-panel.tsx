"use client";

import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  evidences?: { id: string; text: string; attributes?: Record<string, string> }[];
}

export function ChatPanel({ analysisRunId, onClose }: { analysisRunId: string; onClose: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function send() {
    if (!input.trim() || loading) return;
    const question = input.trim();
    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: question }]);
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, analysisRunId }),
      });
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: data.answer, evidences: data.evidences },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: "エラーが発生しました。再度お試しください。" },
      ]);
    } finally {
      setLoading(false);
    }
  }

  const SUGGESTIONS = [
    "最も多く言及されている不満は何ですか？",
    "解約リスクが高い顧客の特徴を教えてください",
    "推奨者と批判者の発言の違いは何ですか？",
    "競合への言及はありますか？",
  ];

  return (
    <div className="w-80 shrink-0 bg-white border-l border-gray-200 flex flex-col">
      <div className="p-4 border-b border-gray-100 flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-sm text-gray-900">💬 深掘りチャット</h3>
          <p className="text-xs text-gray-400">データに閉じたRAQ応答</p>
        </div>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-600">×</button>
      </div>

      <ScrollArea className="flex-1">
        <div className="p-4 space-y-4">
          {messages.length === 0 && (
            <div className="space-y-2">
              <p className="text-xs text-gray-500 mb-3">よく使われる質問:</p>
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => { setInput(s); }}
                  className="w-full text-left text-xs bg-indigo-50 hover:bg-indigo-100 rounded-lg px-3 py-2 text-indigo-700 transition-colors"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          {messages.map((msg, i) => (
            <div key={i} className={`${msg.role === "user" ? "text-right" : "text-left"}`}>
              <div
                className={`inline-block max-w-full rounded-xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === "user"
                    ? "bg-indigo-600 text-white"
                    : "bg-gray-100 text-gray-800"
                }`}
              >
                {msg.content}
              </div>
              {msg.evidences && msg.evidences.length > 0 && (
                <div className="mt-2 space-y-1">
                  <p className="text-xs text-gray-400">根拠発言:</p>
                  {msg.evidences.slice(0, 3).map((ev) => (
                    <div key={ev.id} className="bg-yellow-50 border border-yellow-200 rounded-lg p-2 text-xs">
                      <p className="text-gray-700">「{ev.text.slice(0, 80)}...」</p>
                      {ev.attributes && Object.values(ev.attributes).slice(0, 2).map((v, vi) => (
                        <Badge key={vi} variant="secondary" className="text-xs mt-1 mr-1">{v as string}</Badge>
                      ))}
                    </div>
                  ))}
                </div>
              )}
              {msg.role === "assistant" && msg.evidences?.length === 0 && (
                <p className="text-xs text-orange-500 mt-1">※ 該当発言なし（データに存在しない情報は回答できません）</p>
              )}
            </div>
          ))}

          {loading && (
            <div className="flex gap-1 items-center text-gray-400 text-sm">
              <span className="animate-bounce">●</span>
              <span className="animate-bounce delay-100">●</span>
              <span className="animate-bounce delay-200">●</span>
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </ScrollArea>

      <div className="p-4 border-t border-gray-100">
        <div className="flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && send()}
            placeholder="データについて質問..."
            className="flex-1 text-sm border border-gray-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-300"
          />
          <Button
            onClick={send}
            disabled={loading || !input.trim()}
            className="bg-indigo-600 hover:bg-indigo-700"
            size="sm"
          >
            送信
          </Button>
        </div>
      </div>
    </div>
  );
}
