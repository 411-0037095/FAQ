import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import {
  getTokenizer,
  tokenize,
  calcKeywordFreq,
  calcCooccurrence,
  TokenResult,
} from "@/lib/kuromoji-analyzer";
import Anthropic from "@anthropic-ai/sdk";
import { MODEL_VERSION } from "@/lib/claude";
import { getApiKey } from "@/lib/settings";

function getClient() {
  const key = getApiKey();
  if (!key) throw new Error("Anthropic APIキーが設定されていません。設定画面からAPIキーを入力してください。");
  return new Anthropic({ apiKey: key });
}

// GET /api/textmining?datasetId=xxx&pos=名詞&topN=50&minCooc=2&keyword=xxx
export async function GET(req: NextRequest) {
  try {
    await requireUser();
  } catch {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { searchParams } = req.nextUrl;
  const datasetId = searchParams.get("datasetId");
  if (!datasetId) {
    return NextResponse.json({ error: "datasetId required" }, { status: 400 });
  }

  // キーワードドリルダウン: keyword パラメータがあれば該当文を返す
  const keyword = searchParams.get("keyword");
  if (keyword) {
    const matched = await prisma.sentence.findMany({
      where: {
        response: { datasetId },
        text: { contains: keyword },
        NOT: { text: "" },
      },
      select: { id: true, text: true, sentiment: true, sentimentScore: true },
      take: 30,
      orderBy: { sentimentScore: "asc" },
    });
    return NextResponse.json({ sentences: matched });
  }

  const posFilter = searchParams.get("pos") ?? "all";
  const topN = Math.min(parseInt(searchParams.get("topN") ?? "100"), 300);
  const minCooc = Math.max(parseInt(searchParams.get("minCooc") ?? "2"), 1);

  const sentences = await prisma.sentence.findMany({
    where: {
      response: { datasetId },
      NOT: { text: "" },
    },
    select: { id: true, text: true, sentiment: true, sentimentScore: true },
    take: 5000,
  });

  if (sentences.length === 0) {
    return NextResponse.json({
      keywords: [],
      cooccurrences: [],
      sentimentSummary: { positive: 0, negative: 0, neutral: 0 },
    });
  }

  const tokenizer = await getTokenizer();
  const tokensBySentence: TokenResult[][] = sentences.map((s) =>
    tokenize(tokenizer, s.text)
  );

  const filtered =
    posFilter === "all"
      ? tokensBySentence
      : tokensBySentence.map((tokens) =>
          tokens.filter((t) => t.pos === posFilter)
        );

  const keywords = calcKeywordFreq(filtered, topN);
  const cooccurrences = calcCooccurrence(filtered, minCooc, 300);

  const sentimentSummary = { positive: 0, negative: 0, neutral: 0 };
  sentences.forEach((s) => {
    if (s.sentiment === "positive") sentimentSummary.positive++;
    else if (s.sentiment === "negative") sentimentSummary.negative++;
    else sentimentSummary.neutral++;
  });

  return NextResponse.json({
    keywords,
    cooccurrences,
    sentimentSummary,
    totalSentences: sentences.length,
  });
}

// POST /api/textmining  { datasetId }  → AIテーマ分析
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

  const allSentences = await prisma.sentence.findMany({
    where: {
      response: { datasetId },
      NOT: { text: "" },
    },
    select: { id: true, text: true, sentiment: true, sentimentScore: true },
    take: 400,
  });

  if (allSentences.length === 0) {
    return NextResponse.json({ error: "発言データがありません" }, { status: 400 });
  }

  // ポジ/ネガ/中立をバランスよくサンプリング
  const neg = allSentences.filter((s) => (s.sentimentScore ?? 0) < -0.2).slice(0, 40);
  const pos = allSentences.filter((s) => (s.sentimentScore ?? 0) > 0.2).slice(0, 40);
  const neu = allSentences.filter((s) => {
    const sc = s.sentimentScore ?? 0;
    return sc >= -0.2 && sc <= 0.2;
  }).slice(0, 30);
  const sample = shuffle([...neg, ...pos, ...neu]).slice(0, 100);

  const sentenceList = sample
    .map((s, i) => `[${i + 1}] ${s.text}`)
    .join("\n");

  try {
    const res = await getClient().messages.create({
      model: MODEL_VERSION,
      max_tokens: 3000,
      messages: [{
        role: "user",
        content: `あなたはVoC（顧客の声）分析の専門家です。
以下は顧客から収集した発言データ（${sample.length}件）です。

これらの発言を分析し、顧客が実際に語っている主要テーマを5〜8個に整理してください。
テーマは「単語」ではなく「顧客が言っていること・感じていること」を表す形で名付けてください。

必ず以下のJSON配列のみを返してください（説明文は不要）:
[
  {
    "title": "テーマ名（20文字以内。単語ではなく顧客の声を表す表現で）",
    "description": "このテーマで顧客が言っていること・感じていることの要約（80文字以内）",
    "keywords": ["関連キーワード1", "キーワード2", "キーワード3"],
    "quotes": ["代表的な発言をそのまま引用1", "引用2", "引用3"],
    "sentiment": "positive / negative / neutral / mixed のいずれか",
    "count": このテーマに該当する発言の推定件数（整数）,
    "priority": "high / medium / low",
    "actionable": "このテーマへの対応・改善のヒント（50文字以内）"
  }
]

--- 顧客発言 ---
${sentenceList}`,
      }],
    });

    const text = res.content[0].type === "text" ? res.content[0].text : "[]";
    const match = text.match(/\[[\s\S]*\]/);
    if (!match) {
      return NextResponse.json({ error: "AIの応答を解析できませんでした" }, { status: 500 });
    }

    const themes = JSON.parse(match[0]);
    return NextResponse.json({ themes, totalSentences: allSentences.length });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
