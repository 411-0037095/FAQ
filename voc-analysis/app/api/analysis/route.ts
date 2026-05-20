import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { computeInputHash, computeConfidence } from "@/lib/preprocessing";
import { normalizeRun } from "@/lib/db-helpers";
import {
  runFrameworkAnalysis,
  MODEL_VERSION,
  PROMPT_VERSION,
  InsightOutput,
} from "@/lib/claude";

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const body = await req.json();
    const { projectId, datasetIds, frameworks, segmentAxes } = body;

    if (!projectId || !datasetIds?.length || !frameworks?.length) {
      return NextResponse.json({ error: "必須パラメータが不足しています" }, { status: 400 });
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, OR: [{ ownerId: user.id }, { members: { some: { userId: user.id } } }] },
    });
    if (!project) return NextResponse.json({ error: "プロジェクトが見つかりません" }, { status: 404 });

    const sentences = await prisma.sentence.findMany({
      where: {
        response: {
          datasetId: { in: datasetIds },
          isExcluded: false,
        },
      },
      include: { response: true },
      orderBy: { id: "asc" },
    });

    const inputHash = computeInputHash(
      JSON.stringify({ datasetIds, frameworks, segmentAxes, sentenceIds: sentences.map((s) => s.id) })
    );

    const run = await prisma.analysisRun.create({
      data: {
        projectId,
        datasetIdsJson: JSON.stringify(datasetIds),
        frameworksJson: JSON.stringify(frameworks),
        segmentAxesJson: JSON.stringify(segmentAxes || []),
        modelVersion: MODEL_VERSION,
        promptVersion: PROMPT_VERSION,
        inputHash,
        status: "running",
      },
    });

    runAnalysisInBackground(run.id, sentences, frameworks, project, user.id).catch(console.error);

    await logAudit(user.id, "analysis.start", {
      projectId,
      target: run.id,
      payload: { frameworks, datasetIds } as Record<string, unknown>,
    });

    return NextResponse.json({ runId: run.id, status: "running" }, { status: 202 });
  } catch (e) {
    if ((e as Error).message === "UNAUTHORIZED") return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
    console.error("[Analysis]", e);
    return NextResponse.json({ error: "分析の開始に失敗しました" }, { status: 500 });
  }
}

async function runAnalysisInBackground(
  runId: string,
  sentences: { id: string; text: string; response: { attributesJson?: string | null; score?: number | null } }[],
  frameworks: string[],
  project: { industry?: string | null; serviceDesc?: string | null; hypothesis?: string | null },
  userId: string
) {
  try {
    const context = [
      project.industry ? `業界: ${project.industry}` : "",
      project.serviceDesc ? `サービス概要: ${project.serviceDesc}` : "",
      project.hypothesis ? `既知の仮説: ${project.hypothesis}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const sentenceInputs = sentences.map((s) => ({
      id: s.id,
      text: s.text,
      attributes: s.response.attributesJson ? JSON.parse(s.response.attributesJson) : {},
      score: s.response.score ?? undefined,
    }));

    const totalCount = sentenceInputs.length;

    for (const frameworkId of frameworks) {
      try {
        const result = await runFrameworkAnalysis(frameworkId, sentenceInputs, context);

        if (result.clusters) {
          for (const cluster of result.clusters) {
            const parentCluster = await prisma.cluster.create({
              data: {
                analysisRunId: runId,
                title: cluster.title,
                summary: cluster.summary,
                mentionCount: cluster.sentenceIds.length,
              },
            });

            for (const sid of cluster.sentenceIds) {
              const sentence = sentences.find((s) => s.id === sid);
              if (sentence) {
                await prisma.clusterMember.create({
                  data: { clusterId: parentCluster.id, sentenceId: sid },
                }).catch(() => {});
              }
            }

            for (const sub of cluster.subClusters || []) {
              const childCluster = await prisma.cluster.create({
                data: {
                  analysisRunId: runId,
                  parentClusterId: parentCluster.id,
                  title: sub.title,
                  summary: sub.summary,
                  mentionCount: sub.sentenceIds.length,
                },
              });
              for (const sid of sub.sentenceIds) {
                await prisma.clusterMember.create({
                  data: { clusterId: childCluster.id, sentenceId: sid },
                }).catch(() => {});
              }
            }
          }
        }

        const validInsights = result.insights.filter(
          (ins: InsightOutput) => ins.sentenceIds && ins.sentenceIds.length > 0
        );

        const invalidCount = result.insights.length - validInsights.length;
        if (invalidCount > 0) {
          console.log(`[Analysis] 根拠不足のため${invalidCount}件のInsightを破棄 (framework: ${frameworkId}, runId: ${runId})`);
        }

        for (const ins of validInsights) {
          const mentionCount = ins.sentenceIds.length;
          const uniqueSegments = new Set(
            ins.sentenceIds.map((sid) => {
              const s = sentences.find((x) => x.id === sid);
              return s?.response.attributesJson || "{}";
            })
          ).size;

          const { confidence, reason } = computeConfidence(mentionCount, totalCount, uniqueSegments);

          const insight = await prisma.insight.create({
            data: {
              analysisRunId: runId,
              framework: frameworkId,
              category: ins.category,
              title: ins.title,
              body: ins.body,
              mentionCount,
              totalCount,
              confidence,
              confidenceReason: reason,
              soWhat: ins.soWhat,
              nowWhatShort: ins.nowWhatShort,
              nowWhatMedium: ins.nowWhatMedium,
              nowWhatHypothesis: ins.nowWhatHypothesis,
            },
          });

          for (const sid of ins.sentenceIds) {
            const sentenceExists = sentences.find((s) => s.id === sid);
            if (sentenceExists) {
              await prisma.insightEvidence.create({
                data: { insightId: insight.id, sentenceId: sid, isCounterEvidence: false },
              }).catch(() => {});
            }
          }

          for (const sid of ins.counterSentenceIds || []) {
            const sentenceExists = sentences.find((s) => s.id === sid);
            if (sentenceExists) {
              await prisma.insightEvidence.create({
                data: { insightId: insight.id, sentenceId: sid, isCounterEvidence: true },
              }).catch(() => {});
            }
          }
        }
      } catch (frameworkErr) {
        console.error(`[Analysis] Framework ${frameworkId} failed:`, frameworkErr);
      }
    }

    await prisma.analysisRun.update({
      where: { id: runId },
      data: { status: "completed", completedAt: new Date() },
    });

    await logAudit(userId, "analysis.complete", { target: runId });
  } catch (err) {
    console.error("[Analysis] Background job failed:", err);
    await prisma.analysisRun.update({
      where: { id: runId },
      data: { status: "failed", errorMessage: (err as Error).message },
    });
  }
}
