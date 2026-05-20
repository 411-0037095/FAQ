import crypto from "crypto";

const NOISE_PATTERNS = [
  /^特になし$/,
  /^なし$/,
  /^無回答$/,
  /^\.+$/,
  /^ー+$/,
  /^－+$/,
  /^-+$/,
  /^n\/a$/i,
  /^NA$/,
  /^無し$/,
  /^特にありません$/,
  /^ありません$/,
  /^わかりません$/,
];

const PII_PATTERNS = [
  { pattern: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, label: "[メール]" },
  { pattern: /\b0\d{1,4}[-\s]?\d{1,4}[-\s]?\d{4}\b/g, label: "[電話番号]" },
  { pattern: /\b\d{3}-\d{4}\b/g, label: "[郵便番号]" },
  { pattern: /[〒]\s*\d{3}-\d{4}/g, label: "[郵便番号]" },
];

const SENTENCE_DELIMITERS = /(?<=[。！？\n])|(?<=\.)\s+(?=[A-Z])/;

export function isNoiseResponse(text: string): { isNoise: boolean; reason: string } {
  const trimmed = text.trim();
  if (trimmed.length < 3) return { isNoise: true, reason: "テキストが短すぎる（3文字未満）" };

  for (const pattern of NOISE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return { isNoise: true, reason: `無意味な回答パターン: "${trimmed}"` };
    }
  }

  const wordCount = trimmed.replace(/\s/g, "").length;
  if (wordCount < 5) return { isNoise: true, reason: `文字数が少なすぎる（${wordCount}文字）` };

  return { isNoise: false, reason: "" };
}

export function maskPII(text: string): { masked: string; found: string[] } {
  let masked = text;
  const found: string[] = [];

  for (const { pattern, label } of PII_PATTERNS) {
    const matches = text.match(pattern);
    if (matches) {
      found.push(...matches.map((m) => `${label}: ${m}`));
      masked = masked.replace(pattern, label);
    }
  }

  return { masked, found };
}

export function splitIntoSentences(text: string): string[] {
  const raw = text
    .split(SENTENCE_DELIMITERS)
    .map((s) => s.trim())
    .filter((s) => s.length > 3);

  return raw.length > 0 ? raw : [text.trim()];
}

export function applyDictionary(
  text: string,
  dictionary: Record<string, string>
): string {
  let result = text;
  for (const [from, to] of Object.entries(dictionary)) {
    result = result.replace(new RegExp(from, "g"), to);
  }
  return result;
}

export function computeInputHash(data: string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

export function computeConfidence(
  mentionCount: number,
  totalCount: number,
  segmentCount: number
): { confidence: "high" | "medium" | "low"; reason: string } {
  if (mentionCount >= 10 && segmentCount >= 2) {
    return {
      confidence: "high",
      reason: `N=${mentionCount}（${Math.round((mentionCount / totalCount) * 100)}%）、複数セグメントで言及`,
    };
  }
  if (mentionCount >= 5) {
    return {
      confidence: "medium",
      reason: `N=${mentionCount}（${Math.round((mentionCount / totalCount) * 100)}%）`,
    };
  }
  return {
    confidence: "low",
    reason: `N=${mentionCount}（${Math.round((mentionCount / totalCount) * 100)}%）、サンプル数が少ない`,
  };
}
