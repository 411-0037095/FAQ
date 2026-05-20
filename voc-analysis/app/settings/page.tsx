"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export default function SettingsPage() {
  const [keyInput, setKeyInput] = useState("");
  const [keyPreview, setKeyPreview] = useState<string | null>(null);
  const [hasKey, setHasKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => r.json())
      .then((d) => {
        setHasKey(d.hasKey);
        setKeyPreview(d.keyPreview);
      });
  }, []);

  async function handleSave() {
    if (!keyInput.trim()) return;
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: keyInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "保存に失敗しました");
        return;
      }
      toast.success("APIキーを保存しました");
      setHasKey(true);
      setKeyPreview(`${keyInput.trim().slice(0, 10)}...${keyInput.trim().slice(-4)}`);
      setKeyInput("");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    await fetch("/api/settings", { method: "DELETE" });
    setHasKey(false);
    setKeyPreview(null);
    toast.success("APIキーを削除しました");
  }

  async function handleLogout() {
    await fetch("/api/auth/demo", { method: "DELETE" });
    window.location.href = "/";
  }

  return (
    <div className="p-8 max-w-2xl">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900">設定</h1>
        <p className="text-sm text-gray-500 mt-1">システム設定とアカウント情報</p>
      </div>

      {/* APIキー設定 */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 mb-6">
        <h2 className="font-semibold text-gray-900 mb-1">Anthropic APIキー</h2>
        <p className="text-xs text-gray-500 mb-4">
          AI分析・ジャーニーマップ・センチメント分析に使用します。
          キーは{" "}
          <a
            href="https://console.anthropic.com/settings/keys"
            target="_blank"
            rel="noopener noreferrer"
            className="text-indigo-600 underline"
          >
            Anthropic Console
          </a>{" "}
          で取得できます。
        </p>

        {hasKey ? (
          <div className="flex items-center gap-3 p-3 bg-green-50 border border-green-200 rounded-lg mb-4">
            <span className="text-green-600 text-lg">✅</span>
            <div className="flex-1">
              <p className="text-sm font-medium text-green-800">APIキーが設定されています</p>
              <p className="text-xs text-green-600 font-mono mt-0.5">{keyPreview}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleDelete}
              className="text-red-500 border-red-200 hover:bg-red-50 text-xs"
            >
              削除
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-3 p-3 bg-orange-50 border border-orange-200 rounded-lg mb-4">
            <span className="text-orange-500 text-lg">⚠️</span>
            <p className="text-sm text-orange-700">
              APIキーが未設定です。AI機能を使用するには設定が必要です。
            </p>
          </div>
        )}

        <div className="space-y-3">
          <Label className="text-xs font-medium text-gray-600">
            {hasKey ? "新しいAPIキーに更新" : "APIキーを入力"}
          </Label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Input
                type={showKey ? "text" : "password"}
                placeholder="sk-ant-api03-xxxxxxxxxxxx..."
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSave()}
                className="pr-10 font-mono text-sm"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs"
              >
                {showKey ? "隠す" : "表示"}
              </button>
            </div>
            <Button
              onClick={handleSave}
              disabled={saving || !keyInput.trim()}
              className="bg-indigo-600 hover:bg-indigo-700 whitespace-nowrap"
            >
              {saving ? "保存中..." : "保存"}
            </Button>
          </div>
          <p className="text-xs text-gray-400">
            キーはサーバー上のローカルファイルに保存され、外部には送信されません。
          </p>
        </div>
      </div>

      {/* アカウント */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 mb-6">
        <h2 className="font-semibold text-gray-900 mb-4">アカウント</h2>
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-indigo-100 flex items-center justify-center text-xl font-bold text-indigo-700">
            D
          </div>
          <div>
            <p className="font-medium text-gray-900">デモユーザー</p>
            <p className="text-sm text-gray-400">demo@voc-analysis.local</p>
            <p className="text-xs text-indigo-600 mt-0.5">管理者権限</p>
          </div>
        </div>
        <div className="mt-4 pt-4 border-t border-gray-100">
          <Button
            variant="outline"
            size="sm"
            onClick={handleLogout}
            className="text-red-600 border-red-200 hover:bg-red-50"
          >
            ログアウト
          </Button>
        </div>
      </div>

      {/* システム情報 */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h2 className="font-semibold text-gray-900 mb-4">システム情報</h2>
        <div className="space-y-2 text-sm text-gray-600">
          <div className="flex justify-between">
            <span className="text-gray-400">AIモデル</span>
            <span>claude-sonnet-4-20250514</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-400">フレームワーク数</span>
            <span>9種類</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-400">データベース</span>
            <span>SQLite (ローカル)</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-400">バージョン</span>
            <span>1.0.0</span>
          </div>
        </div>
      </div>
    </div>
  );
}
