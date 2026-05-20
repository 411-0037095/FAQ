"""FAQ extraction from transcripts using Claude API."""

import asyncio
import json
import logging
import os
import re
import time
from datetime import datetime

import anthropic

import db

logger = logging.getLogger(__name__)

_SYSTEM_PROMPT = """\
あなたはコールセンターの会話ログを分析する専門家です。
会話ログを読み込み、頻出する問い合わせカテゴリを抽出して構造化JSONを返してください。
必ずJSON形式のみを返し、説明文は不要です。"""

_USER_PROMPT_TMPL = """\
以下のコールセンター会話ログを分析し、頻出する問い合わせカテゴリを抽出せよ。
同じ趣旨の質問はひとつのFAQにまとめ、出現回数をfrequencyに反映すること。

会話ログ:
{transcripts}

出力形式（JSON）:
{{
  "faqs": [
    {{
      "id": "faq_001",
      "question": "よく聞かれる質問（正規化済み）",
      "frequency": 12,
      "source_ids": ["log_003", "log_017"],
      "category": "料金/手続き/障害/その他",
      "confidence": 0.85
    }}
  ]
}}"""


async def _call_claude_with_backoff(client: anthropic.AsyncAnthropic, prompt: str, max_retries: int = 4) -> str:
    """Call Claude API with exponential backoff on rate limit errors."""
    for attempt in range(max_retries):
        try:
            response = await client.messages.create(
                model=os.getenv("CLAUDE_MODEL", "claude-sonnet-4-20250514"),
                max_tokens=4096,
                system=_SYSTEM_PROMPT,
                messages=[{"role": "user", "content": prompt}],
            )
            if not response.content:
                raise RuntimeError("Claude returned no content (likely refusal or filter)")
            return response.content[0].text
        except anthropic.RateLimitError:
            wait = 2 ** attempt
            logger.warning("Rate limit hit, retrying in %ds (attempt %d/%d)", wait, attempt + 1, max_retries)
            await asyncio.sleep(wait)
        except anthropic.APIError as exc:
            logger.error("Claude API error: %s", exc)
            raise
    raise RuntimeError("Max retries exceeded for Claude API call")


def _parse_faq_json(raw: str) -> list[dict]:
    """Extract and parse JSON from Claude response."""
    # Strip markdown code fences if present
    if "```" in raw:
        raw = raw.split("```")[1]
        if raw.startswith("json"):
            raw = raw[4:]
    try:
        data = json.loads(raw.strip())
        return data.get("faqs", [])
    except json.JSONDecodeError as exc:
        logger.error("Failed to parse FAQ JSON: %s\nRaw: %s", exc, raw[:500])
        return []


async def extract_faqs(
    transcript_ids: list[str] | None = None,
    limit: int = 50,
) -> list[dict]:
    """Load transcripts from DB, call Claude, and persist extracted FAQs.

    If transcript_ids is provided, only those transcripts are used. Otherwise,
    all transcripts in the DB are used.
    """
    all_transcripts = db.get_all_transcripts()
    if transcript_ids:
        selected = set(transcript_ids)
        transcripts = [t for t in all_transcripts if t["id"] in selected]
    else:
        transcripts = all_transcripts
    if not transcripts:
        logger.warning("No transcripts found for extraction.")
        return []

    # Build combined log text with source IDs
    log_blocks = []
    for t in transcripts:
        log_blocks.append(f"[{t['id']}]\n{t['content']}")
    combined = "\n\n---\n\n".join(log_blocks)

    # Truncate if very large (keep within token budget)
    max_chars = 80_000
    if len(combined) > max_chars:
        combined = combined[:max_chars] + "\n...(省略)"

    prompt = _USER_PROMPT_TMPL.format(transcripts=combined)

    client = anthropic.AsyncAnthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))
    logger.info("Calling Claude to extract FAQs from %d transcript(s)...", len(transcripts))
    raw = await _call_claude_with_backoff(client, prompt)

    faqs = _parse_faq_json(raw)
    faqs = faqs[:limit]

    # Claude always emits sequential IDs starting at faq_001 — colliding with
    # prior runs would silently overwrite existing FAQs via INSERT OR REPLACE.
    # Renumber from `max(existing) + 1` to keep IDs unique and append-only.
    existing_max = 0
    for f in db.get_all_faqs():
        m = re.match(r"^faq_(\d+)$", f["id"])
        if m:
            existing_max = max(existing_max, int(m.group(1)))

    now = datetime.now().isoformat()
    for idx, faq in enumerate(faqs, start=1):
        new_id = f"faq_{existing_max + idx:03d}"
        if faq.get("id") and faq["id"] != new_id:
            logger.info("Renumbering FAQ %s -> %s to avoid collision", faq.get("id"), new_id)
        faq["id"] = new_id
        faq.setdefault("status", "pending")
        faq.setdefault("created_at", now)
        db.save_faq(faq)

    logger.info("Extracted and saved %d FAQ(s) (IDs %d-%d)",
                len(faqs), existing_max + 1, existing_max + len(faqs))
    return faqs
