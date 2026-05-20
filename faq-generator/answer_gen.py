"""Generate draft answers (operator-based and general-based) for each FAQ."""

import asyncio
import json
import logging
import os
from datetime import datetime

import anthropic

import db

logger = logging.getLogger(__name__)

_SYSTEM_ANSWER = """\
あなたはコールセンターのFAQ回答作成の専門家です。
指定された形式のJSONのみを返してください。説明文は不要です。"""

_ANSWER_PROMPT_TMPL = """\
以下のFAQ質問について、2種類の仮回答を作成してください。

FAQ ID: {faq_id}
質問: {question}
カテゴリ: {category}

実際のオペレーター回答例（参考）:
{operator_examples}

指示:
- タイプA（from_operator）: 上記オペレーター実績ログを参考に、口語的・具体的なトーンで回答してください。
  オペレーター例がない場合は「実績データなし」と記載してください。
- タイプB（from_general）: 業界標準・一般知識を基に、丁寧語・公式トーンで回答してください。
- recommended: 品質が高い方を "from_operator" または "from_general" で指定してください。
- confidence: 0.0〜1.0 の信頼スコア。
- requires_review: 要確認事項があれば true、なければ false。
- review_notes: 担当者への確認依頼メモ（不要なら空文字）。

出力JSON:
{{
  "faq_id": "{faq_id}",
  "question": "{question}",
  "answer_draft": {{
    "from_operator": "...",
    "from_general": "...",
    "recommended": "from_operator",
    "confidence": 0.72,
    "requires_review": true,
    "review_notes": "..."
  }}
}}"""


async def _call_claude(client: anthropic.AsyncAnthropic, prompt: str, max_retries: int = 4) -> str:
    for attempt in range(max_retries):
        try:
            response = await client.messages.create(
                model=os.getenv("CLAUDE_MODEL", "claude-sonnet-4-20250514"),
                max_tokens=2048,
                system=_SYSTEM_ANSWER,
                messages=[{"role": "user", "content": prompt}],
            )
            if not response.content:
                raise RuntimeError("Claude returned no content (likely refusal or filter)")
            return response.content[0].text
        except anthropic.RateLimitError:
            wait = 2 ** attempt
            logger.warning("Rate limit, retrying in %ds", wait)
            await asyncio.sleep(wait)
        except anthropic.APIError as exc:
            logger.error("API error: %s", exc)
            raise
    raise RuntimeError("Max retries exceeded")


def _extract_operator_examples(faq: dict, transcripts: list[dict]) -> str:
    """Pull relevant operator Q&A blocks from transcripts for the given FAQ."""
    import re as _re
    # Claude が `log_xxx_NNN` / `log_xxx_NNN-MMM` のような合成 ID を返すため、末尾を剥がして突合
    resolved_ids: set[str] = set()
    for sid in faq.get("source_ids", []):
        resolved_ids.add(sid)
        base = db.normalize_source_id(sid)
        if base != sid:
            resolved_ids.add(base)
    question = faq.get("question", "")
    keywords = [w for w in _re.split(r'[\s　、。？！・/　]', question) if len(w) >= 2]

    # Use only transcripts referenced by source_ids. Falling back to all transcripts
    # leaks unrelated conversations into the prompt and contaminates the answer.
    candidates = [t for t in transcripts if t["id"] in resolved_ids]
    if not candidates:
        return "（このFAQに紐づく実績データなし）"

    matched_blocks: list[str] = []
    for t in candidates:
        content = t["content"]
        # Split into individual conversation blocks
        blocks = _re.split(r'(?=\[会話\s*\d+\])', content)
        for block in blocks:
            if not block.strip():
                continue
            block_lower = block.lower()
            if any(kw.lower() in block_lower for kw in keywords):
                matched_blocks.append(block.strip())
            if len(matched_blocks) >= 8:
                break
        if len(matched_blocks) >= 8:
            break

    if matched_blocks:
        return "\n---\n".join(matched_blocks)

    # Fall back: first 2000 chars of the best candidate
    for t in candidates[:1]:
        if t["content"]:
            return t["content"][:2000]

    return "（実績データなし）"


def _parse_answer(raw: str) -> dict | None:
    if "```" in raw:
        raw = raw.split("```")[1]
        if raw.startswith("json"):
            raw = raw[4:]
    try:
        return json.loads(raw.strip())
    except json.JSONDecodeError as exc:
        logger.error("Failed to parse answer JSON: %s", exc)
        return None


async def _generate_one(
    client: anthropic.AsyncAnthropic,
    faq: dict,
    transcripts: list[dict],
) -> dict | None:
    examples = _extract_operator_examples(faq, transcripts)
    prompt = _ANSWER_PROMPT_TMPL.format(
        faq_id=faq["id"],
        question=faq["question"],
        category=faq.get("category", "その他"),
        operator_examples=examples,
    )
    raw = await _call_claude(client, prompt)
    parsed = _parse_answer(raw)
    if not parsed:
        return None

    draft = parsed.get("answer_draft", {})
    now = datetime.now().isoformat()
    answer = {
        "id": f"ans_{faq['id']}",
        "faq_id": faq["id"],
        "from_operator": draft.get("from_operator"),
        "from_general": draft.get("from_general"),
        "final_answer": None,
        "recommended": draft.get("recommended", "from_operator"),
        "confidence": draft.get("confidence", 0.0),
        "requires_review": draft.get("requires_review", True),
        "review_notes": draft.get("review_notes", ""),
        "status": "draft",
        "created_at": now,
        "updated_at": now,
    }
    db.save_answer(answer)
    logger.info("Generated answer for %s", faq["id"])
    return answer


async def generate_all_answers(concurrency: int = 3) -> list[dict]:
    """Generate draft answers for FAQs that don't yet have an answer record.

    Skips FAQs that already have an answer (approved or draft) so we never
    overwrite a user-edited or user-approved final_answer.
    """
    faqs = db.get_all_faqs()
    transcripts = db.get_all_transcripts()

    if not faqs:
        logger.warning("No FAQs found. Run 'analyze' first.")
        return []

    pending = [f for f in faqs if db.get_answer_for_faq(f["id"]) is None]
    if not pending:
        logger.info("All FAQs already have answers; skipping generation.")
        return []

    client = anthropic.AsyncAnthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))

    # Limit concurrency to avoid rate limits
    sem = asyncio.Semaphore(concurrency)

    async def guarded(faq):
        async with sem:
            return await _generate_one(client, faq, transcripts)

    results = await asyncio.gather(*[guarded(f) for f in pending], return_exceptions=True)
    answers = [r for r in results if isinstance(r, dict)]
    logger.info("Generated %d answer(s) (skipped %d with existing answer)",
                len(answers), len(faqs) - len(pending))
    return answers
