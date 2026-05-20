import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import Anthropic from "@anthropic-ai/sdk";
import { MODEL_VERSION } from "@/lib/claude";
import { getApiKey } from "@/lib/settings";

function getClient() {
  const key = getApiKey();
  if (!key) throw new Error("Anthropic APIキーが設定されていません。サイドバーの「設定」からAPIキーを入力してください。");
  return new Anthropic({ apiKey: key });
}

// GET /api/journey/[mapId]
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ mapId: string }> }
) {
  try { await requireUser(); } catch {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { mapId } = await params;
  const map = await prisma.journeyMap.findUnique({
    where: { id: mapId },
    include: {
      phases: {
        orderBy: { order: "asc" },
        include: {
          mappings: {
            include: {
              sentence: {
                select: { id: true, text: true, sentiment: true, sentimentScore: true },
              },
            },
          },
        },
      },
    },
  });

  if (!map) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(map);
}

// POST /api/journey/[mapId]
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ mapId: string }> }
) {
  try { await requireUser(); } catch {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { mapId } = await params;
  const body = await req.json();
  const { action } = body as { action: string };

  // ─── フェーズ追加 ───
  if (action === "addPhase") {
    try {
      const { name, emoji } = body as { name: string; emoji?: string };
      const last = await prisma.journeyPhase.findFirst({
        where: { journeyMapId: mapId },
        orderBy: { order: "desc" },
      });
      const phase = await prisma.journeyPhase.create({
        data: { journeyMapId: mapId, name, emoji, order: (last?.order ?? 0) + 1 },
      });
      return NextResponse.json(phase);
    } catch (e) {
      console.error("[addPhase]", e);
      return NextResponse.json({ error: String(e) }, { status: 500 });
    }
  }

  // ─── フェーズ更新 ───
  if (action === "updatePhase") {
    try {
      const { phaseId, name, emoji, description } = body as {
        phaseId: string; name?: string; emoji?: string; description?: string;
      };
      const phase = await prisma.journeyPhase.update({
        where: { id: phaseId },
        data: { name, emoji, description },
      });
      return NextResponse.json(phase);
    } catch (e) {
      console.error("[updatePhase]", e);
      return NextResponse.json({ error: String(e) }, { status: 500 });
    }
  }

  // ─── フェーズ削除 ───
  if (action === "deletePhase") {
    try {
      const { phaseId } = body as { phaseId: string };
      await prisma.journeyPhase.delete({ where: { id: phaseId } });
      return NextResponse.json({ ok: true });
    } catch (e) {
      console.error("[deletePhase]", e);
      return NextResponse.json({ error: String(e) }, { status: 500 });
    }
  }

  // ─── マッピング手動操作 ───
  if (action === "toggleMapping") {
    try {
      const { phaseId, sentenceId } = body as { phaseId: string; sentenceId: string };
      const existing = await prisma.journeyMapping.findUnique({
        where: { journeyPhaseId_sentenceId: { journeyPhaseId: phaseId, sentenceId } },
      });
      if (existing) {
        await prisma.journeyMapping.delete({
          where: { journeyPhaseId_sentenceId: { journeyPhaseId: phaseId, sentenceId } },
        });
        return NextResponse.json({ removed: true });
      }
      const m = await prisma.journeyMapping.create({
        data: { journeyPhaseId: phaseId, sentenceId, isManual: true },
      });
      return NextResponse.json(m);
    } catch (e) {
      console.error("[toggleMapping]", e);
      return NextResponse.json({ error: String(e) }, { status: 500 });
    }
  }

  // ─── AI 自動マッピング（既存フェーズへの割り当て） ───
  if (action === "autoMap") {
    try {
      const { datasetId } = body as { datasetId: string };
      if (!datasetId) return NextResponse.json({ error: "datasetId required" }, { status: 400 });

      const phases = await prisma.journeyPhase.findMany({
        where: { journeyMapId: mapId },
        orderBy: { order: "asc" },
      });
      if (phases.length === 0) return NextResponse.json({ error: "No phases defined" }, { status: 400 });

      await prisma.journeyMapping.deleteMany({
        where: { journeyPhase: { journeyMapId: mapId }, isManual: false },
      });

      const sentences = await prisma.sentence.findMany({
        where: { response: { datasetId }, text: { not: "" } },
        select: { id: true, text: true },
        take: 300,
      });

      await mapSentencesToPhases(sentences, phases);
      await generatePhaseInsights(phases.map((p) => p.id));

      return NextResponse.json({ ok: true, processed: sentences.length });
    } catch (e) {
      console.error("[autoMap]", e);
      return NextResponse.json({ error: String(e) }, { status: 500 });
    }
  }

  // ─── AI 自動フェーズ分解・分析（ワンクリック完全分析） ───
  if (action === "autoDecompose") {
    try {
      const { datasetId } = body as { datasetId: string };
      if (!datasetId) return NextResponse.json({ error: "datasetId required" }, { status: 400 });

      // Step 1: 全文を取得
      const allSentences = await prisma.sentence.findMany({
        where: { response: { datasetId }, text: { not: "" } },
        select: { id: true, text: true, sentiment: true, sentimentScore: true },
        take: 400,
      });

      if (allSentences.length === 0) {
        return NextResponse.json(
          { error: "データセットに文データがありません。先にデータをアップロードしてください。" },
          { status: 400 }
        );
      }

      // Step 2: フェーズ発見用サンプル（ネガ・ポジ・中立をバランス良く）
      const neg = allSentences.filter((s) => (s.sentimentScore ?? 0) < -0.2).slice(0, 25);
      const pos = allSentences.filter((s) => (s.sentimentScore ?? 0) > 0.2).slice(0, 25);
      const neu = allSentences.filter((s) => {
        const sc = s.sentimentScore ?? 0;
        return sc >= -0.2 && sc <= 0.2;
      }).slice(0, 20);
      const sample = shuffleArray([...neg, ...pos, ...neu]).slice(0, 70);

      // Step 3: Claude でフェーズを発見
      const discoveryRes = await getClient().messages.create({
        model: MODEL_VERSION,
        max_tokens: 1500,
        messages: [{
          role: "user",
          content: `あなたはカスタマーサクセスのコンサルタントです。
以下は顧客から収集したVoC（顧客の声）データです（${sample.length}件）。

このデータを分析し、顧客が経験するカスタマージャーニーのフェーズを4〜6段階で定義してください。
テンプレートではなく、実際のデータの内容から帰納的にフェーズを発見してください。
時系列・体験の流れが自然になるよう順序を考慮してください。

以下のJSON配列のみを返してください（説明文は不要）:
[
  {
    "name": "フェーズ名（12文字以内）",
    "emoji": "このフェーズを象徴する絵文字1文字",
    "description": "このフェーズの顧客心理・行動の特徴（40文字以内）"
  }
]

--- VoCデータ ---
${sample.map((s, i) => `${i + 1}. ${s.text}`).join("\n")}`,
        }],
      });

      const discoveryText =
        discoveryRes.content[0].type === "text" ? discoveryRes.content[0].text : "[]";
      const discoveryMatch = discoveryText.match(/\[[\s\S]*\]/);
      if (!discoveryMatch) {
        return NextResponse.json({ error: "フェーズの発見に失敗しました（Claude応答パースエラー）" }, { status: 500 });
      }

      type DiscoveredPhase = { name: string; emoji: string; description: string };
      const discoveredPhases = JSON.parse(discoveryMatch[0]) as DiscoveredPhase[];

      if (!Array.isArray(discoveredPhases) || discoveredPhases.length === 0) {
        return NextResponse.json({ error: "フェーズ発見結果が空でした" }, { status: 500 });
      }

      // Step 4: 既存フェーズを削除して新フェーズを作成
      await prisma.journeyPhase.deleteMany({ where: { journeyMapId: mapId } });

      const createdPhases = [];
      for (let i = 0; i < discoveredPhases.length; i++) {
        const p = discoveredPhases[i];
        const phase = await prisma.journeyPhase.create({
          data: {
            journeyMapId: mapId,
            name: p.name,
            emoji: p.emoji ?? "📍",
            order: i + 1,
            description: p.description,
          },
        });
        createdPhases.push(phase);
      }

      // Step 5: 全文をフェーズにマッピング
      const sentencesForMapping = allSentences.map((s) => ({ id: s.id, text: s.text }));
      await mapSentencesToPhases(sentencesForMapping, createdPhases);

      // Step 6: フェーズごとにインサイト生成（並列実行）
      await generatePhaseInsights(createdPhases.map((p) => p.id));

      return NextResponse.json({
        ok: true,
        phases: createdPhases.length,
        processed: allSentences.length,
      });
    } catch (e) {
      console.error("[autoDecompose]", e);
      const msg = e instanceof Error ? e.message : String(e);
      const isAuthError = msg.includes("authentication") || msg.includes("apiKey") || msg.includes("api_key") || msg.includes("401");
      const userMsg = isAuthError
        ? "Anthropic APIキーが設定されていません。.envファイルの ANTHROPIC_API_KEY に有効なキーを設定してください。"
        : msg;
      return NextResponse.json({ error: userMsg }, { status: 500 });
    }
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}

// DELETE /api/journey/[mapId]
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ mapId: string }> }
) {
  try { await requireUser(); } catch {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  const { mapId } = await params;
  await prisma.journeyMap.delete({ where: { id: mapId } });
  return NextResponse.json({ ok: true });
}

// ─── ヘルパー関数 ─────────────────────────────────────────────────────

function shuffleArray<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function mapSentencesToPhases(
  sentences: { id: string; text: string }[],
  phases: { id: string; name: string; order: number }[]
) {
  const BATCH = 30;
  const phaseNames = phases.map((p) => `${p.order}:${p.name}`).join(", ");
  const phaseOrderMap = new Map(phases.map((p) => [p.order, p.id]));

  for (let i = 0; i < sentences.length; i += BATCH) {
    const batch = sentences.slice(i, i + BATCH);
    const input = batch.map((s, idx) => `[${idx}] ${s.text}`).join("\n");

    try {
      const res = await getClient().messages.create({
        model: MODEL_VERSION,
        max_tokens: 2000,
        system: `あなたはカスタマージャーニーの専門家です。顧客発言を以下のジャーニーフェーズに分類してください。
フェーズ: ${phaseNames}
1つの発言が複数フェーズに該当する場合は複数指定可。
必ずJSON配列で返答: [{"idx":0,"phases":[1,3]},...]
phasesにはフェーズ番号（order番号）を入れること。該当なしは空配列[]。`,
        messages: [{ role: "user", content: input }],
      });

      const text = res.content[0].type === "text" ? res.content[0].text : "";
      const jsonMatch = text.match(/\[[\s\S]*\]/);
      if (!jsonMatch) continue;

      const results = JSON.parse(jsonMatch[0]) as { idx: number; phases: number[] }[];

      await Promise.all(
        results.flatMap((r) => {
          const s = batch[r.idx];
          if (!s) return [];
          return (r.phases ?? []).map((order) => {
            const phaseId = phaseOrderMap.get(order);
            if (!phaseId) return Promise.resolve();
            return prisma.journeyMapping.upsert({
              where: { journeyPhaseId_sentenceId: { journeyPhaseId: phaseId, sentenceId: s.id } },
              update: {},
              create: { journeyPhaseId: phaseId, sentenceId: s.id, isManual: false },
            });
          });
        })
      );
    } catch (e) {
      console.error("[mapSentencesToPhases batch]", e);
    }
  }
}

async function generatePhaseInsights(phaseIds: string[]) {
  await Promise.all(
    phaseIds.map(async (phaseId) => {
      try {
        const phase = await prisma.journeyPhase.findUnique({ where: { id: phaseId } });
        if (!phase) return;

        const mappings = await prisma.journeyMapping.findMany({
          where: { journeyPhaseId: phaseId },
          include: { sentence: { select: { text: true, sentiment: true, sentimentScore: true } } },
        });

        if (mappings.length < 2) return;

        const sentenceList = mappings
          .slice(0, 40)
          .map((m) => `[${m.sentence.sentiment ?? "?"}] ${m.sentence.text}`)
          .join("\n");

        const res = await getClient().messages.create({
          model: MODEL_VERSION,
          max_tokens: 600,
          messages: [{
            role: "user",
            content: `フェーズ「${phase.name}」に属する顧客の発言${mappings.length}件を分析してください。
以下のJSON形式のみを返してください（説明文不要）:
{
  "mainTheme": "このフェーズの主要テーマ（20文字以内）",
  "emotion": "顧客の支配的な感情（10文字以内）",
  "topPain": "最重要ペインポイント（30文字以内、なければnull）",
  "topGain": "主要なゲイン・価値（30文字以内、なければnull）",
  "recommendation": "このフェーズで最優先すべき改善アクション（40文字以内）",
  "priority": "high/medium/low"
}

発言:
${sentenceList}`,
          }],
        });

        const text = res.content[0].type === "text" ? res.content[0].text : "";
        const match = text.match(/\{[\s\S]*\}/);
        if (!match) return;

        const insight = JSON.parse(match[0]);
        await prisma.journeyPhase.update({
          where: { id: phaseId },
          data: { description: JSON.stringify(insight) },
        });
      } catch (e) {
        console.error("[generatePhaseInsights]", phaseId, e);
      }
    })
  );
}
