import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import Anthropic from "@anthropic-ai/sdk";
import { MODEL_VERSION } from "@/lib/claude";
import { getApiKey } from "@/lib/settings";

function getClient() {
  const key = getApiKey();
  if (!key) throw new Error("Anthropic APIキーが設定されていません。設定画面からAPIキーを入力してください。");
  return new Anthropic({ apiKey: key });
}

// POST /api/sentiment  { datasetId }
// 未判定の文に対してポジネガ判定を実行し DB に保存する
export async function POST(req: NextRequest) {
  try {
    await requireUser();
  } catch {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { datasetId } = await req.json();
  if (!datasetId) {
    return NextResponse.json({ error: "datasetId required" }, { status: 400 });
  }

  // 未判定の文を最大 500 件取得
  const sentences = await prisma.sentence.findMany({
    where: {
      response: { datasetId },
      sentiment: null,
      NOT: { text: "" },
    },
    select: { id: true, text: true },
    take: 500,
  });

  if (sentences.length === 0) {
    return NextResponse.json({ processed: 0, message: "No pending sentences" });
  }

  // Claude API でバッチ判定（30件ずつ）
  const BATCH = 30;
  let processed = 0;

  for (let i = 0; i < sentences.length; i += BATCH) {
    const batch = sentences.slice(i, i + BATCH);
    const input = batch
      .map((s, idx) => `[${idx}] ${s.text}`)
      .join("\n");

    const systemPrompt = `あなたは日本語テキストのポジティブ/ネガティブ感情を分析する専門家です。
各文の感情極性を判定してください。
- 否定表現（「飲まない」「使わない」「良くない」等）も文脈を考慮して正確に判定すること
- 中立・事実記述はneutralとすること
必ずJSON配列で返答してください。例: [{"idx":0,"sentiment":"positive","score":0.8},...]
sentimentは"positive"/"negative"/"neutral"のいずれか、scoreは-1.0(最ネガ)〜1.0(最ポジ)の数値。`;

    try {
      const response = await getClient().messages.create({
        model: MODEL_VERSION,
        max_tokens: 2000,
        system: systemPrompt,
        messages: [
          {
            role: "user",
            content: `以下の文をポジネガ判定してください:\n${input}`,
          },
        ],
      });

      const text = response.content[0].type === "text" ? response.content[0].text : "";
      const jsonMatch = text.match(/\[[\s\S]*\]/);
      if (!jsonMatch) continue;

      const results = JSON.parse(jsonMatch[0]) as {
        idx: number;
        sentiment: string;
        score: number;
      }[];

      // DBに一括更新
      await Promise.all(
        results.map((r) => {
          const s = batch[r.idx];
          if (!s) return;
          return prisma.sentence.update({
            where: { id: s.id },
            data: {
              sentiment: r.sentiment,
              sentimentScore: r.score,
            },
          });
        })
      );

      processed += batch.length;
    } catch {
      // バッチ失敗は無視して続行
    }
  }

  return NextResponse.json({ processed });
}

// GET /api/sentiment?datasetId=xxx  集計結果を返す
export async function GET(req: NextRequest) {
  try {
    await requireUser();
  } catch {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const datasetId = req.nextUrl.searchParams.get("datasetId");
  if (!datasetId) {
    return NextResponse.json({ error: "datasetId required" }, { status: 400 });
  }

  const sentences = await prisma.sentence.findMany({
    where: {
      response: { datasetId },
      NOT: { text: "" },
    },
    select: {
      id: true,
      text: true,
      sentiment: true,
      sentimentScore: true,
      response: {
        select: {
          score: true,
          attributesJson: true,
          createdAt: true,
        },
      },
    },
    orderBy: { sentimentScore: "asc" },
  });

  const summary = { positive: 0, negative: 0, neutral: 0, pending: 0 };
  sentences.forEach((s) => {
    if (s.sentiment === "positive") summary.positive++;
    else if (s.sentiment === "negative") summary.negative++;
    else if (s.sentiment === "neutral") summary.neutral++;
    else summary.pending++;
  });

  // 上位ネガティブ発言（スコア低い順）
  const topNegative = sentences
    .filter((s) => s.sentiment === "negative")
    .sort((a, b) => (a.sentimentScore ?? 0) - (b.sentimentScore ?? 0))
    .slice(0, 20);

  // 上位ポジティブ発言
  const topPositive = sentences
    .filter((s) => s.sentiment === "positive")
    .sort((a, b) => (b.sentimentScore ?? 0) - (a.sentimentScore ?? 0))
    .slice(0, 20);

  return NextResponse.json({
    summary,
    total: sentences.length,
    topNegative,
    topPositive,
  });
}
