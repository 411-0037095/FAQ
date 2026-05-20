"""Data ingestion and preprocessing for FAQ generator."""

import asyncio
import hashlib
import logging
import re
from pathlib import Path

import aiofiles

import db

logger = logging.getLogger(__name__)

SUPPORTED_TEXT = {".txt", ".csv"}
SUPPORTED_AUDIO = {".mp3", ".wav", ".m4a"}

# Personal information masking patterns
_PHONE_RE = re.compile(r"0\d{1,4}[-\s]?\d{1,4}[-\s]?\d{4}")
_NAME_SUFFIXES = re.compile(r"[^\s　]{1,8}(様|さん|氏|くん|君|ちゃん)")


def mask_pii(text: str) -> str:
    """Replace phone numbers and names with placeholders."""
    text = _PHONE_RE.sub("[電話番号]", text)
    text = _NAME_SUFFIXES.sub("[お客様]", text)
    return text


def _make_id(path: Path) -> str:
    return "log_" + hashlib.md5(str(path).encode()).hexdigest()[:8]


async def _read_text(path: Path) -> str:
    async with aiofiles.open(path, encoding="utf-8", errors="replace") as f:
        return await f.read()


async def _transcribe_audio(path: Path) -> str:
    """Transcribe audio file using Whisper (runs in thread pool to avoid blocking)."""
    import os
    whisper_model = os.getenv("WHISPER_MODEL", "base")

    def _run():
        try:
            import whisper  # type: ignore
            model = whisper.load_model(whisper_model)
            result = model.transcribe(str(path), language="ja")
            return result["text"]
        except ImportError:
            logger.warning("whisper not installed — returning placeholder for %s", path.name)
            return f"[音声ファイル {path.name} の文字起こし未実施 — whisperをインストールしてください]"

    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, _run)


async def _save_transcript(source_path: Path, content: str) -> str:
    transcript_id = _make_id(source_path)
    masked = mask_pii(content)

    out_dir = Path(__file__).parent / "data" / "transcripts"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / f"{transcript_id}.txt"
    async with aiofiles.open(out_path, "w", encoding="utf-8") as f:
        await f.write(masked)

    db.save_transcript(transcript_id, str(source_path), masked)
    logger.info("Saved transcript %s ← %s", transcript_id, source_path.name)
    return transcript_id


async def ingest_file(path: Path) -> str | None:
    """Ingest a single file. Returns transcript_id or None on failure."""
    suffix = path.suffix.lower()
    try:
        if suffix in SUPPORTED_TEXT:
            content = await _read_text(path)
        elif suffix in SUPPORTED_AUDIO:
            content = await _transcribe_audio(path)
        else:
            logger.warning("Unsupported file type: %s", path.name)
            return None
        return await _save_transcript(path, content)
    except Exception as exc:
        logger.error("Failed to ingest %s: %s", path.name, exc, exc_info=True)
        return None


async def ingest_directory(directory: str) -> list[str]:
    """Ingest all supported files from a directory. Returns list of transcript IDs."""
    dir_path = Path(directory)
    if not dir_path.is_dir():
        raise FileNotFoundError(f"Directory not found: {directory}")

    all_ext = SUPPORTED_TEXT | SUPPORTED_AUDIO
    files = [p for p in dir_path.iterdir() if p.suffix.lower() in all_ext]

    if not files:
        logger.warning("No supported files found in %s", directory)
        return []

    logger.info("Ingesting %d file(s) from %s", len(files), directory)
    tasks = [ingest_file(f) for f in files]
    results = await asyncio.gather(*tasks)
    ids = [r for r in results if r is not None]
    logger.info("Ingested %d/%d files successfully", len(ids), len(files))
    return ids
