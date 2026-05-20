"use client";

import { useEffect, useRef, useCallback } from "react";
import * as d3 from "d3";

interface CoocPair {
  wordA: string;
  wordB: string;
  count: number;
  jaccard: number;
}

interface Keyword {
  lemma: string;
  pos: string;
  count: number;
}

interface Props {
  pairs: CoocPair[];
  keywords: Keyword[];
  width?: number;
  height?: number;
  jaccardThreshold?: number;
}

interface D3Node extends d3.SimulationNodeDatum {
  id: string;
  count: number;
  pos: string;
}

interface D3Link extends d3.SimulationLinkDatum<D3Node> {
  jaccard: number;
  count: number;
}

const POS_COLORS: Record<string, string> = {
  名詞: "#6366f1",
  形容詞: "#f59e0b",
  動詞: "#10b981",
  副詞: "#8b5cf6",
};

export function CooccurrenceNetwork({
  pairs,
  keywords,
  width = 900,
  height = 600,
  jaccardThreshold = 0.05,
}: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  const keywordMap = new Map(keywords.map((k) => [k.lemma, k]));

  const build = useCallback(() => {
    if (!svgRef.current) return;

    // Jaccard でフィルタ
    const filteredPairs = pairs.filter((p) => p.jaccard >= jaccardThreshold).slice(0, 150);

    // ノード構築（ペアに出現する語のみ）
    const nodeSet = new Set<string>();
    filteredPairs.forEach((p) => {
      nodeSet.add(p.wordA);
      nodeSet.add(p.wordB);
    });

    const nodes: D3Node[] = Array.from(nodeSet).map((id) => {
      const kw = keywordMap.get(id);
      return { id, count: kw?.count ?? 1, pos: kw?.pos ?? "名詞" };
    });

    const links: D3Link[] = filteredPairs.map((p) => ({
      source: p.wordA,
      target: p.wordB,
      jaccard: p.jaccard,
      count: p.count,
    }));

    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();

    const maxCount = d3.max(nodes, (n) => n.count) ?? 1;
    const nodeRadius = d3.scaleSqrt().domain([1, maxCount]).range([6, 22]);
    const linkWidth = d3.scaleLinear()
      .domain([jaccardThreshold, d3.max(filteredPairs, (p) => p.jaccard) ?? 1])
      .range([1, 5]);

    // ズーム/パン
    const g = svg.append("g");
    svg.call(
      d3.zoom<SVGSVGElement, unknown>()
        .scaleExtent([0.3, 4])
        .on("zoom", (event) => g.attr("transform", event.transform))
    );

    // Force simulation
    const simulation = d3
      .forceSimulation<D3Node>(nodes)
      .force(
        "link",
        d3
          .forceLink<D3Node, D3Link>(links)
          .id((d) => d.id)
          .distance(80)
          .strength(0.5)
      )
      .force("charge", d3.forceManyBody().strength(-200))
      .force("center", d3.forceCenter(width / 2, height / 2))
      .force("collision", d3.forceCollide<D3Node>().radius((d) => nodeRadius(d.count) + 4));

    // エッジ
    const link = g
      .append("g")
      .selectAll("line")
      .data(links)
      .enter()
      .append("line")
      .attr("stroke", "#d1d5db")
      .attr("stroke-width", (d) => linkWidth(d.jaccard))
      .attr("stroke-opacity", 0.7);

    // ノード
    const node = g
      .append("g")
      .selectAll("g")
      .data(nodes)
      .enter()
      .append("g")
      .attr("cursor", "pointer")
      .call(
        d3
          .drag<SVGGElement, D3Node>()
          .on("start", (event, d) => {
            if (!event.active) simulation.alphaTarget(0.3).restart();
            d.fx = d.x;
            d.fy = d.y;
          })
          .on("drag", (event, d) => {
            d.fx = event.x;
            d.fy = event.y;
          })
          .on("end", (event, d) => {
            if (!event.active) simulation.alphaTarget(0);
            d.fx = null;
            d.fy = null;
          })
      );

    node
      .append("circle")
      .attr("r", (d) => nodeRadius(d.count))
      .attr("fill", (d) => POS_COLORS[d.pos] ?? "#6366f1")
      .attr("fill-opacity", 0.85)
      .attr("stroke", "#fff")
      .attr("stroke-width", 1.5);

    node
      .append("text")
      .text((d) => d.id)
      .attr("text-anchor", "middle")
      .attr("dy", (d) => nodeRadius(d.count) + 11)
      .attr("font-size", (d) => Math.max(9, Math.min(13, nodeRadius(d.count) * 0.8)))
      .attr("fill", "#374151")
      .attr("pointer-events", "none");

    // ツールチップ
    node
      .on("mouseover", (event, d) => {
        if (!tooltipRef.current) return;
        const rect = svgRef.current!.getBoundingClientRect();
        tooltipRef.current.style.display = "block";
        tooltipRef.current.style.left = `${event.clientX - rect.left + 10}px`;
        tooltipRef.current.style.top = `${event.clientY - rect.top - 30}px`;
        tooltipRef.current.innerHTML = `<strong>${d.id}</strong><br/>出現数: ${d.count}<br/>品詞: ${d.pos}`;
      })
      .on("mousemove", (event) => {
        if (!tooltipRef.current) return;
        const rect = svgRef.current!.getBoundingClientRect();
        tooltipRef.current.style.left = `${event.clientX - rect.left + 10}px`;
        tooltipRef.current.style.top = `${event.clientY - rect.top - 30}px`;
      })
      .on("mouseout", () => {
        if (tooltipRef.current) tooltipRef.current.style.display = "none";
      });

    simulation.on("tick", () => {
      link
        .attr("x1", (d) => (d.source as D3Node).x ?? 0)
        .attr("y1", (d) => (d.source as D3Node).y ?? 0)
        .attr("x2", (d) => (d.target as D3Node).x ?? 0)
        .attr("y2", (d) => (d.target as D3Node).y ?? 0);

      node.attr("transform", (d) => `translate(${d.x ?? 0},${d.y ?? 0})`);
    });

    return () => simulation.stop();
  }, [pairs, keywords, width, height, jaccardThreshold]);

  useEffect(() => {
    const cleanup = build();
    return () => {
      cleanup?.();
    };
  }, [build]);

  return (
    <div className="relative" style={{ width, height }}>
      <svg
        ref={svgRef}
        width={width}
        height={height}
        className="w-full h-full"
        style={{ background: "#fafafa", borderRadius: 8 }}
      />
      <div
        ref={tooltipRef}
        className="absolute pointer-events-none hidden bg-white border border-gray-200 rounded-lg shadow-lg px-3 py-2 text-xs text-gray-700 z-10 leading-relaxed"
      />
    </div>
  );
}
