"use client";

import { ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from "recharts";
import type { Insight } from "@/lib/types";

export { type Insight };

const CATEGORY_COLORS: Record<string, string> = {
  functional_pain: "#EF4444",
  process_pain: "#F97316",
  emotional_pain: "#EC4899",
  financial_pain: "#8B5CF6",
  functional_gain: "#10B981",
  emotional_gain: "#06B6D4",
  social_gain: "#6366F1",
  financial_gain: "#84CC16",
};

export function PainGainChart({ insights, onSelect }: { insights: Insight[]; onSelect: (i: Insight) => void }) {
  const data = insights
    .filter((i) => i.intensity && i.frequency)
    .map((i) => ({
      ...i,
      x: i.frequency || 1,
      y: i.intensity || 1,
    }));

  if (data.length === 0) return null;

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 mb-4">
      <h3 className="text-sm font-semibold text-gray-700 mb-3">強度 × 頻度マトリクス</h3>
      <div className="flex gap-4 text-xs text-gray-500 mb-3 flex-wrap">
        {Object.entries(CATEGORY_COLORS).map(([cat, color]) => (
          <div key={cat} className="flex items-center gap-1">
            <div className="w-3 h-3 rounded-full" style={{ backgroundColor: color }} />
            <span>{cat.replace(/_/g, " ")}</span>
          </div>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={280}>
        <ScatterChart margin={{ top: 10, right: 20, bottom: 20, left: 20 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
          <XAxis
            type="number"
            dataKey="x"
            name="頻度"
            domain={[0, 6]}
            label={{ value: "頻度 →", position: "insideBottom", offset: -10, style: { fontSize: 11 } }}
          />
          <YAxis
            type="number"
            dataKey="y"
            name="強度"
            domain={[0, 6]}
            label={{ value: "強度 →", angle: -90, position: "insideLeft", style: { fontSize: 11 } }}
          />
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const d = payload[0].payload as Insight & { x: number; y: number };
              return (
                <div className="bg-white border border-gray-200 rounded-lg p-3 shadow-lg text-xs max-w-48">
                  <p className="font-semibold text-gray-900 mb-1">{d.title}</p>
                  <p className="text-gray-500">強度:{d.y} / 頻度:{d.x} / N={d.mentionCount}</p>
                </div>
              );
            }}
          />
          <Scatter
            data={data}
            onClick={(d) => onSelect(d as unknown as Insight)}
            cursor="pointer"
          >
            {data.map((entry, i) => (
              <Cell key={i} fill={CATEGORY_COLORS[entry.category] || "#6366F1"} fillOpacity={0.8} />
            ))}
          </Scatter>
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}
