"""Base types + payload builder for FAQ exporters."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime
from typing import Iterable, Protocol


# ── Public dataclasses ────────────────────────────────────────────────────────

@dataclass(frozen=True)
class ExportOptions:
    include_sources: bool = True
    include_unconfirmed: bool = False


@dataclass(frozen=True)
class ExportFaqSource:
    session_id: str         # transcript_id (= log_xxx)
    source_file: str
    ingested_at: str        # ISO string; rendered as "取り込み: YYYY-MM-DD HH:MM"
    excerpt: str            # ≤ EXCERPT_MAX_LEN chars, single-line


@dataclass(frozen=True)
class ExportFaq:
    id: str
    question: str
    answer: str
    category: str
    occurrences: int
    confidence_score: float
    confidence_label: str   # "high" | "medium" | "low"
    status: str             # "approved" | "pending"
    sources: tuple[ExportFaqSource, ...]


@dataclass(frozen=True)
class ExportMetadata:
    generated_at: str       # ISO 8601 with offset
    source_files: tuple[str, ...]
    source_rows: int        # count of unique transcripts referenced
    total_faqs: int
    coverage_rate: float    # 0.0–1.0; 0 when total inquiries == 0
    options: ExportOptions


@dataclass(frozen=True)
class ExportPayload:
    metadata: ExportMetadata
    faqs: tuple[ExportFaq, ...]


# ── Exporter protocol ─────────────────────────────────────────────────────────

class Exporter(Protocol):
    extension: str          # ".md" / ".json" / ".csv"
    media_type: str         # MIME type for HTTP response
    format_name: str        # "markdown" / "json" / "csv"

    def generate(self, payload: ExportPayload) -> bytes: ...


EXPORTERS: dict[str, type[Exporter]] = {}  # populated by submodules via register()


def register(cls: type[Exporter]) -> type[Exporter]:
    EXPORTERS[cls.format_name] = cls
    return cls


def get_exporter(format_name: str) -> Exporter:
    cls = EXPORTERS.get(format_name)
    if cls is None:
        raise ValueError(f"Unknown export format: {format_name!r}")
    return cls()


# ── Helpers ───────────────────────────────────────────────────────────────────

EXCERPT_MAX_LEN = 200
_BLOCK_SPLIT = re.compile(r"(?=\[会話\s*\d+\])")
_KEY_TOKEN = re.compile(r"[\s　、。？！・/]")


def confidence_label(score: float) -> str:
    """Map 0.0–1.0 score → 'high' / 'medium' / 'low'."""
    if score >= 0.7:
        return "high"
    if score >= 0.4:
        return "medium"
    return "low"


def _score_block(block: str, keywords: list[str], category: str) -> float:
    b = block.lower()
    kw_score = sum(1 for kw in keywords if kw.lower() in b) / len(keywords) if keywords else 0.0
    cat_bonus = 0.2 if category and category.lower() in b else 0.0
    return kw_score + cat_bonus


def _pick_excerpt(content: str, question: str, category: str) -> str:
    """Pick the highest-scoring 会話 block from a transcript, condense to one line."""
    blocks = [b.strip() for b in _BLOCK_SPLIT.split(content) if b.strip()]
    if not blocks:
        return ""
    keywords = [w for w in _KEY_TOKEN.split(question) if len(w) >= 3]
    if keywords:
        best = max(blocks, key=lambda b: _score_block(b, keywords, category))
        if _score_block(best, keywords, category) <= 0:
            best = blocks[0]
    else:
        best = blocks[0]
    # Strip the "[会話 NNN]" header and collapse to a single line
    body = re.sub(r"^\[会話\s*\d+\]\s*", "", best)
    one_line = " ".join(body.split())
    if len(one_line) > EXCERPT_MAX_LEN:
        one_line = one_line[: EXCERPT_MAX_LEN - 1] + "…"
    return one_line


def _normalize_ingested_at(iso_str: str) -> str:
    """Render ISO datetime as 'YYYY-MM-DD HH:MM'; falls back to the raw string if unparseable."""
    try:
        dt = datetime.fromisoformat(iso_str)
        return dt.strftime("%Y-%m-%d %H:%M")
    except (TypeError, ValueError):
        return iso_str or ""


# ── Payload builder ───────────────────────────────────────────────────────────

# Mirror of db.normalize_source_id — kept local so exporters don't depend on db.
_SOURCE_ID_SUFFIX_RE = re.compile(r"_\d{1,4}(?:-\d{1,4})?$")


def _resolve_transcripts(source_ids: list[str], transcripts_by_id: dict[str, dict]) -> list[dict]:
    """Resolve possibly-suffixed source_ids (log_xxx_NNN or log_xxx_NNN-MMM) → unique transcripts."""
    seen: set[str] = set()
    result: list[dict] = []
    for sid in source_ids:
        t = transcripts_by_id.get(sid)
        if t is None:
            base = _SOURCE_ID_SUFFIX_RE.sub("", sid)
            if base != sid:
                t = transcripts_by_id.get(base)
        if t and t["id"] not in seen:
            seen.add(t["id"])
            result.append(t)
    return result


def build_export_payload(
    *,
    faqs: list[dict],
    answers_by_faq: dict[str, dict],
    transcripts: list[dict],
    options: ExportOptions,
    generated_at: datetime | None = None,
) -> ExportPayload:
    """Assemble an ExportPayload from raw DB rows.

    Filters FAQs per options.include_unconfirmed (default: approved + non-empty
    final_answer only). Source excerpts are populated only when
    options.include_sources is True.
    """
    transcripts_by_id = {t["id"]: t for t in transcripts}

    selected: list[ExportFaq] = []
    referenced_transcript_ids: set[str] = set()
    referenced_files: list[str] = []  # ordered, deduped
    seen_files: set[str] = set()

    for faq in faqs:
        ans = answers_by_faq.get(faq["id"])
        final_answer = (ans or {}).get("final_answer") or ""
        if options.include_unconfirmed:
            if not final_answer.strip():
                # Fall back to recommended draft so unconfirmed FAQs still ship with text.
                rec = (ans or {}).get("recommended", "from_operator")
                final_answer = (ans or {}).get(rec) or (ans or {}).get("from_general") or (ans or {}).get("from_operator") or ""
        else:
            if faq.get("status") != "approved" or not final_answer.strip():
                continue

        resolved = _resolve_transcripts(faq.get("source_ids", []), transcripts_by_id)
        sources: tuple[ExportFaqSource, ...] = ()
        if options.include_sources:
            built: list[ExportFaqSource] = []
            for t in resolved:
                excerpt = _pick_excerpt(t.get("content", ""), faq["question"], faq.get("category", ""))
                built.append(
                    ExportFaqSource(
                        session_id=t["id"],
                        source_file=t.get("source_file", ""),
                        ingested_at=_normalize_ingested_at(t.get("created_at", "")),
                        excerpt=excerpt,
                    )
                )
            sources = tuple(built)

        for t in resolved:
            referenced_transcript_ids.add(t["id"])
            sf = t.get("source_file", "")
            if sf and sf not in seen_files:
                seen_files.add(sf)
                referenced_files.append(sf)

        score = float(faq.get("confidence", 0.0) or 0.0)
        selected.append(
            ExportFaq(
                id=faq["id"],
                question=faq["question"],
                answer=final_answer,
                category=faq.get("category", "その他"),
                occurrences=int(faq.get("frequency", 1) or 1),
                confidence_score=score,
                confidence_label=confidence_label(score),
                status=faq.get("status", "pending"),
                sources=sources,
            )
        )

    # Coverage rate: approved frequency / total frequency across *all* FAQs (matches /api/workflow).
    total_freq = sum(int(f.get("frequency", 1) or 1) for f in faqs)
    approved_freq = sum(
        int(f.get("frequency", 1) or 1) for f in faqs if f.get("status") == "approved"
    )
    coverage = (approved_freq / total_freq) if total_freq else 0.0

    metadata = ExportMetadata(
        generated_at=(generated_at or datetime.now().astimezone()).isoformat(timespec="seconds"),
        source_files=tuple(referenced_files),
        source_rows=len(referenced_transcript_ids),
        total_faqs=len(selected),
        coverage_rate=round(coverage, 4),
        options=options,
    )
    return ExportPayload(metadata=metadata, faqs=tuple(selected))


def group_by_category(faqs: Iterable[ExportFaq]) -> dict[str, list[ExportFaq]]:
    """Group FAQs by category, preserving first-seen order."""
    groups: dict[str, list[ExportFaq]] = {}
    for faq in faqs:
        groups.setdefault(faq.category, []).append(faq)
    return groups
