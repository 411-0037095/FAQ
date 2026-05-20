import Anthropic from "@anthropic-ai/sdk";
import fs from "fs";
import path from "path";
import { getApiKey } from "@/lib/settings";

function getClient() {
  const key = getApiKey();
  if (!key) throw new Error("Anthropic APIキーが設定されていません。設定画面からAPIキーを入力してください。");
  return new Anthropic({ apiKey: key });
}

export const MODEL_VERSION = "claude-sonnet-4-6";
export const PROMPT_VERSION = "v1.0";

export interface FrameworkConfig {
  id: string;
  name: string;
  nameEn: string;
  description: string;
  icon: string;
  color: string;
  promptVersion: string;
  categories: { id: string; name: string; description: string }[];
  outputSchema: Record<string, unknown>;
  systemPrompt: string;
  userPromptTemplate: string;
}

export function loadFramework(frameworkId: string): FrameworkConfig {
  const filePath = path.join(process.cwd(), "frameworks", `${frameworkId}.json`);
  const raw = fs.readFileSync(filePath, "utf-8");
  return JSON.parse(raw) as FrameworkConfig;
}

export function loadAllFrameworks(): FrameworkConfig[] {
  const dir = path.join(process.cwd(), "frameworks");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
  return files.map((f) => {
    const raw = fs.readFileSync(path.join(dir, f), "utf-8");
    return JSON.parse(raw) as FrameworkConfig;
  });
}

export interface SentenceInput {
  id: string;
  text: string;
  respondentId?: string;
  attributes?: Record<string, string>;
  score?: number;
}

export interface InsightOutput {
  framework: string;
  category: string;
  title: string;
  body: string;
  sentenceIds: string[];
  counterSentenceIds: string[];
  soWhat?: string;
  nowWhatShort?: string;
  nowWhatMedium?: string;
  nowWhatHypothesis?: string;
  intensity?: number;
  frequency?: number;
  emotionScore?: number;
  segment?: string;
  riskLevel?: string;
  competitorName?: string;
  subType?: string;
  treeId?: string;
  parentTitle?: string;
}

export interface ClusterOutput {
  title: string;
  summary: string;
  sentenceIds: string[];
  subClusters?: { title: string; summary: string; sentenceIds: string[] }[];
}

export interface AnalysisResult {
  insights: InsightOutput[];
  clusters?: ClusterOutput[];
}

function buildSentenceText(sentences: SentenceInput[]): string {
  return sentences
    .map((s) => {
      const attrs = s.attributes
        ? Object.entries(s.attributes)
            .map(([k, v]) => `${k}:${v}`)
            .join(", ")
        : "";
      const score = s.score !== undefined ? ` スコア:${s.score}` : "";
      return `[ID:${s.id}]${attrs ? ` (${attrs})` : ""}${score}\n${s.text}`;
    })
    .join("\n\n");
}

export async function runFrameworkAnalysis(
  frameworkId: string,
  sentences: SentenceInput[],
  context: string = ""
): Promise<AnalysisResult> {
  const framework = loadFramework(frameworkId);
  const sentenceText = buildSentenceText(sentences);

  const userPrompt = framework.userPromptTemplate
    .replace("{sentences}", sentenceText)
    .replace("{context}", context || "特になし");

  const response = await getClient().messages.create({
    model: MODEL_VERSION,
    max_tokens: 8000,
    system: framework.systemPrompt,
    messages: [{ role: "user", content: userPrompt }],
  });

  const content = response.content[0];
  if (content.type !== "text") throw new Error("Unexpected response type");

  const jsonMatch = content.text.match(/\[[\s\S]*\]|\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error("No JSON found in response");

  const parsed = JSON.parse(jsonMatch[0]);

  if (frameworkId === "kj-method" && parsed.clusters) {
    return { clusters: parsed.clusters, insights: parsed.insights || [] };
  }

  const insights: InsightOutput[] = Array.isArray(parsed) ? parsed : parsed.insights || [];
  return { insights };
}

export async function runChatQuery(
  question: string,
  sentences: SentenceInput[],
  context: string = ""
): Promise<{ answer: string; sentenceIds: string[] }> {
  const sentenceText = buildSentenceText(sentences);

  const response = await getClient().messages.create({
    model: MODEL_VERSION,
    max_tokens: 2000,
    system: `あなたはVoC（顧客の声）分析アシスタントです。提供された顧客発言データのみを根拠として質問に答えてください。
データに存在しない情報については「該当発言なし」と明示し、推測は行わないでください。
回答は必ず以下のJSON形式で返してください:
{"answer": "回答テキスト", "sentenceIds": ["根拠となる発言IDの配列"]}`,
    messages: [
      {
        role: "user",
        content: `【顧客発言データ】\n${sentenceText}\n\n【サービス文脈】\n${context || "特になし"}\n\n【質問】\n${question}`,
      },
    ],
  });

  const content = response.content[0];
  if (content.type !== "text") throw new Error("Unexpected response type");

  const jsonMatch = content.text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return { answer: content.text, sentenceIds: [] };

  return JSON.parse(jsonMatch[0]);
}
