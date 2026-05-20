"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export default function Home() {
  const router = useRouter();

  async function loginAsDemo() {
    await fetch("/api/auth/demo", { method: "POST" });
    router.push("/projects");
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-br from-indigo-50 to-white">
      <div className="max-w-md w-full mx-auto p-8 text-center">
        <div className="mb-8">
          <div className="text-5xl mb-4">📊</div>
          <h1 className="text-3xl font-bold text-gray-900 mb-2">VoC分析ツール</h1>
          <p className="text-gray-500 text-sm">
            コンサルティング型のVoC・インタビュー分析プラットフォーム
          </p>
        </div>

        <div className="bg-white rounded-2xl shadow-lg p-8 space-y-4">
          <div className="text-left space-y-2 mb-6">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">主な機能</p>
            {[
              "JTBD / 共感マップ / カスタマージャーニーなど9種のフレームワーク",
              "すべての示唆に根拠発言を紐付け（トレーサビリティ）",
              "N数・出現率・確信度を自動付与",
              "経営サマリ・PPT/PDF出力",
            ].map((f) => (
              <div key={f} className="flex items-start gap-2">
                <span className="text-indigo-500 mt-0.5">✓</span>
                <span className="text-sm text-gray-600">{f}</span>
              </div>
            ))}
          </div>

          <Button onClick={loginAsDemo} className="w-full bg-indigo-600 hover:bg-indigo-700" size="lg">
            デモアカウントでログイン
          </Button>
          <p className="text-xs text-gray-400">認証不要・すぐに試せるデモ環境です</p>
        </div>
      </div>
    </div>
  );
}
