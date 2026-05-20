"use client";

import { useMemo } from "react";

interface WordItem {
  text: string;
  value: number;
  sentiment?: "positive" | "negative" | "neutral";
}

interface Props {
  words: WordItem[];
  width?: number;
  height?: number;
}

// シンプルな矩形パッキングによるワードクラウド（外部ライブラリ不要）
export function WordCloud({ words, width = 800, height = 480 }: Props) {
  const placed = useMemo(() => {
    const maxVal = Math.max(...words.map((w) => w.value), 1);
    const minVal = Math.min(...words.map((w) => w.value), 1);
    const range = maxVal - minVal || 1;

    // フォントサイズ計算
    const items = words.slice(0, 60).map((w) => ({
      ...w,
      fontSize: Math.round(12 + ((w.value - minVal) / range) * 40),
    }));

    // 簡易配置アルゴリズム：スパイラル状に配置
    const placed: Array<{
      text: string;
      x: number;
      y: number;
      fontSize: number;
      color: string;
      sentiment?: string;
    }> = [];

    const cx = width / 2;
    const cy = height / 2;

    for (const item of items) {
      const charW = item.fontSize * 0.7;
      const w = item.text.length * charW;
      const h = item.fontSize * 1.2;

      let placed_ = false;
      for (let r = 0; r < Math.max(width, height); r += 8) {
        for (let angle = 0; angle < Math.PI * 2; angle += 0.3) {
          const x = cx + r * Math.cos(angle) - w / 2;
          const y = cy + r * Math.sin(angle) - h / 2;

          if (x < 4 || y < 4 || x + w > width - 4 || y + h > height - 4) continue;

          const overlap = placed.some((p) => {
            const pw = p.text.length * p.fontSize * 0.7;
            const ph = p.fontSize * 1.2;
            return !(
              x + w < p.x ||
              x > p.x + pw ||
              y + h < p.y ||
              y > p.y + ph
            );
          });

          if (!overlap) {
            const color =
              item.sentiment === "positive"
                ? "#6366f1"
                : item.sentiment === "negative"
                ? "#ef4444"
                : `hsl(${(placed.length * 47) % 360}, 60%, 45%)`;
            placed.push({ text: item.text, x, y, fontSize: item.fontSize, color });
            placed_ = true;
            break;
          }
        }
        if (placed_) break;
      }
    }

    return placed;
  }, [words, width, height]);

  return (
    <svg
      width={width}
      height={height}
      className="w-full"
      style={{ background: "#fafafa", borderRadius: 8 }}
      viewBox={`0 0 ${width} ${height}`}
    >
      {placed.map((w, i) => (
        <text
          key={i}
          x={w.x}
          y={w.y + w.fontSize}
          fontSize={w.fontSize}
          fill={w.color}
          style={{ cursor: "default", userSelect: "none" }}
          className="hover:opacity-70 transition-opacity"
        >
          {w.text}
        </text>
      ))}
    </svg>
  );
}
