import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { normalizeRun, normalizeInsight } from "@/lib/db-helpers";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireUser();
    const { id } = await params;

    const run = await prisma.analysisRun.findUnique({
      where: { id },
      include: {
        insights: {
          include: {
            evidences: {
              include: {
                sentence: { include: { response: true } },
              },
            },
          },
        },
        clusters: {
          include: {
            members: { include: { sentence: { include: { response: true } } } },
            children: {
              include: {
                members: { include: { sentence: { include: { response: true } } } },
              },
            },
          },
          where: { parentClusterId: null },
        },
      },
    });

    if (!run) return NextResponse.json({ error: "分析が見つかりません" }, { status: 404 });

    const normalized = {
      ...normalizeRun(run),
      insights: run.insights.map((ins) => ({
        ...normalizeInsight(ins),
        evidences: ins.evidences.map((ev) => ({
          ...ev,
          sentence: {
            ...ev.sentence,
            response: {
              ...ev.sentence.response,
              attributes: ev.sentence.response.attributesJson
                ? JSON.parse(ev.sentence.response.attributesJson)
                : {},
            },
          },
        })),
      })),
      clusters: run.clusters.map((c) => ({
        ...c,
        members: c.members.map((m) => ({
          ...m,
          sentence: {
            ...m.sentence,
            response: {
              ...m.sentence.response,
              attributes: m.sentence.response.attributesJson
                ? JSON.parse(m.sentence.response.attributesJson)
                : {},
            },
          },
        })),
        children: c.children.map((child) => ({
          ...child,
          members: child.members.map((m) => ({
            ...m,
            sentence: {
              ...m.sentence,
              response: {
                ...m.sentence.response,
                attributes: m.sentence.response.attributesJson
                  ? JSON.parse(m.sentence.response.attributesJson)
                  : {},
              },
            },
          })),
        })),
      })),
    };

    return NextResponse.json(normalized);
  } catch (e) {
    if ((e as Error).message === "UNAUTHORIZED") return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    console.error(e);
    return NextResponse.json({ error: "サーバーエラー" }, { status: 500 });
  }
}
