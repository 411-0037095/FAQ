import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { runChatQuery } from "@/lib/claude";
import { parseJsonField } from "@/lib/db-helpers";

export async function POST(req: NextRequest) {
  try {
    await requireUser();
    const { question, analysisRunId } = await req.json();

    if (!question || !analysisRunId) {
      return NextResponse.json({ error: "questionとanalysisRunIdは必須です" }, { status: 400 });
    }

    const run = await prisma.analysisRun.findUnique({ where: { id: analysisRunId } });
    if (!run) return NextResponse.json({ error: "分析が見つかりません" }, { status: 404 });

    const project = await prisma.project.findUnique({ where: { id: run.projectId } });

    const datasetIds = parseJsonField<string[]>(run.datasetIdsJson, []);

    const sentences = await prisma.sentence.findMany({
      where: { response: { datasetId: { in: datasetIds }, isExcluded: false } },
      include: { response: true },
    });

    const sentenceInputs = sentences.map((s) => ({
      id: s.id,
      text: s.text,
      attributes: parseJsonField<Record<string, string>>(s.response.attributesJson, {}),
      score: s.response.score ?? undefined,
    }));

    const context = [
      project?.industry ? `業界: ${project.industry}` : "",
      project?.serviceDesc ? `サービス概要: ${project.serviceDesc}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const result = await runChatQuery(question, sentenceInputs, context);

    const evidenceSentences =
      result.sentenceIds.length > 0
        ? await prisma.sentence.findMany({
            where: { id: { in: result.sentenceIds } },
            include: { response: true },
          })
        : [];

    return NextResponse.json({
      answer: result.answer,
      evidences: evidenceSentences.map((s) => ({
        id: s.id,
        text: s.text,
        respondentId: s.response.respondentId,
        attributes: parseJsonField<Record<string, string>>(s.response.attributesJson, {}),
      })),
    });
  } catch (e) {
    if ((e as Error).message === "UNAUTHORIZED") return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    console.error("[Chat]", e);
    return NextResponse.json({ error: "チャットエラー" }, { status: 500 });
  }
}
