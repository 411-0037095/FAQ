"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";

interface Framework {
  id: string;
  name: string;
  nameEn: string;
  description: string;
  categories: { id: string; name: string; description: string }[];
}

const FRAMEWORK_ICONS: Record<string, string> = {
  "jtbd": "🎯",
  "empathy-map": "💡",
  "customer-journey": "🗺️",
  "pain-gain": "⚖️",
  "five-why": "🔍",
  "kj-method": "🗂️",
  "nps-analysis": "📊",
  "churn-analysis": "🔄",
  "competitive-analysis": "🏆",
};

export default function FrameworksPage() {
  const [frameworks, setFrameworks] = useState<Framework[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/frameworks")
      .then((r) => r.json())
      .then((data) => setFrameworks(Array.isArray(data) ? data : []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900">分析フレームワーク</h1>
        <p className="text-sm text-gray-500 mt-1">
          利用可能な{frameworks.length}種類のコンサルティングフレームワーク。
          プロジェクトの分析設計画面から選択できます。
        </p>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="bg-white rounded-xl border border-gray-200 p-6 animate-pulse">
              <div className="h-4 bg-gray-200 rounded w-3/4 mb-3" />
              <div className="h-3 bg-gray-100 rounded w-full mb-2" />
              <div className="h-3 bg-gray-100 rounded w-2/3" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {frameworks.map((fw) => (
            <div key={fw.id} className="bg-white rounded-xl border border-gray-200 p-6 hover:border-indigo-300 hover:shadow-md transition-all">
              <div className="flex items-start gap-3 mb-3">
                <span className="text-2xl">{FRAMEWORK_ICONS[fw.id] || "📋"}</span>
                <div>
                  <h3 className="font-semibold text-gray-900 text-sm">{fw.name}</h3>
                  <p className="text-xs text-gray-400">{fw.nameEn}</p>
                </div>
              </div>
              <p className="text-xs text-gray-600 mb-4 leading-relaxed">{fw.description}</p>
              <div className="flex flex-wrap gap-1">
                {fw.categories.map((cat) => (
                  <Badge key={cat.id} variant="secondary" className="text-xs">
                    {cat.name}
                  </Badge>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
