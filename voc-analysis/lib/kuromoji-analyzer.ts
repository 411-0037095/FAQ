import kuromoji from "kuromoji";
import path from "path";

export interface TokenResult {
  surface: string;
  lemma: string;
  pos: string;
  pos1: string;
  position: number;
}

// kuromoji は辞書ロードが重いのでサーバー起動時に1回だけ初期化
let tokenizerInstance: kuromoji.Tokenizer<kuromoji.IpadicFeatures> | null = null;
let initPromise: Promise<kuromoji.Tokenizer<kuromoji.IpadicFeatures>> | null = null;

export function getTokenizer(): Promise<kuromoji.Tokenizer<kuromoji.IpadicFeatures>> {
  if (tokenizerInstance) return Promise.resolve(tokenizerInstance);
  if (initPromise) return initPromise;

  initPromise = new Promise((resolve, reject) => {
    const dicPath = path.join(process.cwd(), "node_modules/kuromoji/dict");
    kuromoji.builder({ dicPath }).build((err, tokenizer) => {
      if (err) {
        initPromise = null;
        reject(err);
        return;
      }
      tokenizerInstance = tokenizer;
      resolve(tokenizer);
    });
  });
  return initPromise;
}

// 分析対象にする品詞
const ANALYZABLE_POS = ["名詞", "形容詞", "動詞", "副詞"];
// 名詞のサブカテゴリで除外するもの
const SKIP_POS1 = ["非自立", "代名詞", "数", "接尾"];
// ストップワード（デフォルト）
const DEFAULT_STOPWORDS = new Set([
  "する", "ある", "いる", "なる", "こと", "もの", "ため", "よう", "それ",
  "これ", "あれ", "そこ", "ここ", "あそこ", "どこ", "いう", "思う", "感じ",
  "的", "等", "など", "また", "また", "ない", "ある", "ため", "自分", "方",
  "人", "時", "中", "上", "下", "後", "前", "間", "場合", "という",
]);

export function tokenize(
  tokenizer: kuromoji.Tokenizer<kuromoji.IpadicFeatures>,
  text: string,
  stopwords: Set<string> = DEFAULT_STOPWORDS
): TokenResult[] {
  const raw = tokenizer.tokenize(text);
  const results: TokenResult[] = [];

  raw.forEach((t, i) => {
    const pos = t.pos || "";
    const pos1 = t.pos_detail_1 || "";

    if (!ANALYZABLE_POS.includes(pos)) return;
    if (pos === "名詞" && SKIP_POS1.includes(pos1)) return;

    const lemma = t.basic_form && t.basic_form !== "*" ? t.basic_form : t.surface_form;
    if (stopwords.has(lemma)) return;
    if (lemma.length < 2) return;

    results.push({
      surface: t.surface_form,
      lemma,
      pos,
      pos1,
      position: i,
    });
  });

  return results;
}

// キーワード頻度集計
export interface KeywordFreq {
  lemma: string;
  pos: string;
  count: number;       // 出現トークン数
  docCount: number;    // 出現文書数（文単位）
  docRate: number;     // 文書出現率
}

export function calcKeywordFreq(
  tokensBySentence: TokenResult[][],
  topN = 100
): KeywordFreq[] {
  const countMap = new Map<string, { pos: string; count: number; docs: Set<number> }>();
  const totalDocs = tokensBySentence.length;

  tokensBySentence.forEach((tokens, docIdx) => {
    tokens.forEach((t) => {
      const key = t.lemma;
      if (!countMap.has(key)) {
        countMap.set(key, { pos: t.pos, count: 0, docs: new Set() });
      }
      const entry = countMap.get(key)!;
      entry.count++;
      entry.docs.add(docIdx);
    });
  });

  const result: KeywordFreq[] = [];
  countMap.forEach((v, lemma) => {
    result.push({
      lemma,
      pos: v.pos,
      count: v.count,
      docCount: v.docs.size,
      docRate: totalDocs > 0 ? v.docs.size / totalDocs : 0,
    });
  });

  return result
    .sort((a, b) => b.count - a.count)
    .slice(0, topN);
}

// 共起ペア算出（Jaccard係数）
export interface CooccurrencePair {
  wordA: string;
  wordB: string;
  count: number;
  jaccard: number;
}

export function calcCooccurrence(
  tokensBySentence: TokenResult[][],
  minCount = 2,
  topN = 200
): CooccurrencePair[] {
  const pairCount = new Map<string, number>();
  const wordDocCount = new Map<string, number>();
  const totalDocs = tokensBySentence.length;

  tokensBySentence.forEach((tokens) => {
    const words = [...new Set(tokens.map((t) => t.lemma))];
    words.forEach((w) => {
      wordDocCount.set(w, (wordDocCount.get(w) ?? 0) + 1);
    });
    for (let i = 0; i < words.length; i++) {
      for (let j = i + 1; j < words.length; j++) {
        const key = [words[i], words[j]].sort().join("\t");
        pairCount.set(key, (pairCount.get(key) ?? 0) + 1);
      }
    }
  });

  const pairs: CooccurrencePair[] = [];
  pairCount.forEach((count, key) => {
    if (count < minCount) return;
    const [wordA, wordB] = key.split("\t");
    const docA = wordDocCount.get(wordA) ?? 0;
    const docB = wordDocCount.get(wordB) ?? 0;
    const union = docA + docB - count;
    const jaccard = union > 0 ? count / union : 0;
    pairs.push({ wordA, wordB, count, jaccard });
  });

  return pairs
    .sort((a, b) => b.jaccard - a.jaccard)
    .slice(0, topN);
}
