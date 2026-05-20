"""Claude による話者識別前処理。

raw な文字起こしテキストを受け取り、各発話に「お客様」/「オペレーター」の
ラベルを付与して `[会話 NNN]\\n{speaker}: {text}` 形式の整形済みテキストに変換する。

後段の analyzer.py / answer_gen.py が Excel 経由で生成される形式と同じ表現になるため、
これら下流ロジックは一切変更不要で品質改善の恩恵を受けられる。
"""

import asyncio
import json
import logging
import os
import re

import anthropic

logger = logging.getLogger(__name__)

MAX_CHUNK_CHARS = 20_000
CONCURRENT_CHUNKS = 4
MAX_RETRIES = 4

_SYSTEM_PROMPT = """あなたは日本語コールセンターの文字起こしを整理する専門家です。
入力テキストを発話単位に分け、各発話の話者を「お客様」または「オペレーター」に分類してください。

判定基準:
- 質問・要望・困りごとを述べているのが「お客様」
- 案内・確認・回答・手続きを進めるのが「オペレーター」
- 文脈から確実に判定できない発話は「オペレーター」に寄せてください

出力は JSON のみ。説明文や前置きは一切不要。"""

_USER_PROMPT_TMPL = """以下のコールセンター文字起こしから発話単位に分け、各発話の話者を判定してください。

入力テキスト:
{chunk_text}

出力形式（必ずこの JSON 形式で・他の文字は一切含めない）:
{{
  "turns": [
    {{"speaker": "お客様", "text": "発話そのまま"}},
    {{"speaker": "オペレーター", "text": "発話そのまま"}}
  ]
}}"""


def _split_into_chunks(text: str, max_chars: int = MAX_CHUNK_CHARS) -> list[str]:
    """段落境界 → 文末（。！？）の優先順で max_chars 以下のチャンクに分割。"""
    if len(text) <= max_chars:
        return [text]

    chunks: list[str] = []
    remaining = text
    while len(remaining) > max_chars:
        window = remaining[:max_chars]
        # 段落境界（連続改行）を優先
        cut = window.rfind("\n\n")
        if cut < max_chars // 2:
            # 段落境界が無い or 早すぎる位置なら文末
            for marker in ("。\n", "。", "！", "？", "\n"):
                cut = window.rfind(marker)
                if cut >= max_chars // 2:
                    cut += len(marker)
                    break
        if cut < max_chars // 2:
            # フォールバック：max_chars でぶった切る
            cut = max_chars
        chunks.append(remaining[:cut].strip())
        remaining = remaining[cut:].lstrip()
    if remaining:
        chunks.append(remaining.strip())
    return [c for c in chunks if c]


def _parse_turns(raw: str) -> list[dict]:
    """Claude の返答から turns 配列を抽出。"""
    text = raw.strip()
    if "```" in text:
        text = text.split("```")[1]
        if text.startswith("json"):
            text = text[4:]
        text = text.strip()
    data = json.loads(text)
    turns = data.get("turns", [])
    out: list[dict] = []
    for t in turns:
        speaker = t.get("speaker", "").strip()
        utterance = t.get("text", "").strip()
        if not utterance:
            continue
        # 既定で「オペレーター」に寄せる（プラン合意通り）
        if speaker != "お客様":
            speaker = "オペレーター"
        out.append({"speaker": speaker, "text": utterance})
    return out


async def _label_chunk(
    client: anthropic.AsyncAnthropic, chunk: str, semaphore: asyncio.Semaphore
) -> list[dict]:
    """チャンク1つを Claude に投げて turns を返す。レート制限はバックオフ。"""
    async with semaphore:
        for attempt in range(MAX_RETRIES):
            try:
                response = await client.messages.create(
                    model=os.getenv("CLAUDE_MODEL", "claude-sonnet-4-20250514"),
                    max_tokens=4096,
                    system=_SYSTEM_PROMPT,
                    messages=[
                        {"role": "user", "content": _USER_PROMPT_TMPL.format(chunk_text=chunk)}
                    ],
                )
                if not response.content:
                    raise RuntimeError("Claude returned no content (likely refusal or filter)")
                return _parse_turns(response.content[0].text)
            except anthropic.RateLimitError:
                wait = 2 ** attempt
                logger.warning("Rate limit hit, retrying in %ds (attempt %d/%d)", wait, attempt + 1, MAX_RETRIES)
                await asyncio.sleep(wait)
            except json.JSONDecodeError as exc:
                logger.error("Failed to parse speaker labeling JSON: %s", exc)
                raise RuntimeError(f"話者識別の応答 JSON 解析に失敗: {exc}")
        raise RuntimeError("Max retries exceeded for speaker labeling")


def _merge_consecutive_same_speaker(turns: list[dict]) -> list[dict]:
    """隣接する同一話者のターンを 1 つにまとめる（チャンク境界の不連続を吸収）。"""
    if not turns:
        return turns
    merged: list[dict] = [turns[0]]
    for t in turns[1:]:
        if t["speaker"] == merged[-1]["speaker"]:
            merged[-1]["text"] += "\n" + t["text"]
        else:
            merged.append(t)
    return merged


def _format_as_blocks(turns: list[dict]) -> str:
    """`[会話 NNN]\\n{speaker}: {text}` 形式に整形（既存 Excel パスと同じ）。"""
    # 1 turn = 1 ブロックではなく、お客様→オペレーター のペアを 1 ブロックとして扱う。
    # ペアにできない場合は単独で 1 ブロック。
    blocks: list[str] = []
    i = 0
    while i < len(turns):
        block_lines = [f"[会話 {len(blocks) + 1:03d}]"]
        block_lines.append(f"{turns[i]['speaker']}: {turns[i]['text']}")
        # 次が異なる話者ならペアにする
        if i + 1 < len(turns) and turns[i + 1]["speaker"] != turns[i]["speaker"]:
            block_lines.append(f"{turns[i + 1]['speaker']}: {turns[i + 1]['text']}")
            i += 2
        else:
            i += 1
        blocks.append("\n".join(block_lines))
    return "\n\n".join(blocks)


async def label_speakers(raw_text: str) -> tuple[str, int, int]:
    """エントリポイント。

    Returns:
        (formatted_text, conversation_count, chunks_processed)
    Raises:
        ValueError: 入力が空 / 空白のみ
        RuntimeError: Claude API 呼び出し失敗
    """
    if not raw_text or not raw_text.strip():
        raise ValueError("入力テキストが空です")

    chunks = _split_into_chunks(raw_text)
    logger.info("Splitting into %d chunk(s) (input %d chars)", len(chunks), len(raw_text))

    client = anthropic.AsyncAnthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))
    semaphore = asyncio.Semaphore(CONCURRENT_CHUNKS)

    results = await asyncio.gather(*[_label_chunk(client, c, semaphore) for c in chunks])
    all_turns: list[dict] = []
    for r in results:
        all_turns.extend(r)

    if not all_turns:
        raise RuntimeError("Claude が話者ラベルを返しませんでした（入力が会話形式でない可能性）")

    merged = _merge_consecutive_same_speaker(all_turns)
    formatted = _format_as_blocks(merged)
    # ブロック数を再カウント
    conversation_count = len(re.findall(r"^\[会話\s*\d+\]", formatted, flags=re.MULTILINE))
    return formatted, conversation_count, len(chunks)
