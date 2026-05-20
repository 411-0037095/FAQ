"""CSV exporter — single flat table, UTF-8 BOM, Excel-friendly."""

from __future__ import annotations

import csv
import io

from .base import ExportPayload, Exporter, register


_HEADER = ["id", "質問", "回答", "カテゴリ", "出現回数", "確信度", "ステータス", "出典"]


def _format_sources_cell(sources) -> str:
    """`S001@2026-05-15 09:12; S005@2026-05-16 09:45` style; semicolon-separated."""
    parts: list[str] = []
    for s in sources:
        if s.ingested_at:
            parts.append(f"{s.session_id}@{s.ingested_at}")
        else:
            parts.append(s.session_id)
    return "; ".join(parts)


def _metadata_comment_lines(payload: ExportPayload) -> list[str]:
    meta = payload.metadata
    opts = meta.options
    return [
        f"# generated_at={meta.generated_at}",
        f"# source_files={'|'.join(meta.source_files)}",
        f"# source_rows={meta.source_rows}",
        f"# total_faqs={meta.total_faqs}",
        f"# coverage_rate={meta.coverage_rate}",
        f"# include_sources={'true' if opts.include_sources else 'false'}",
        f"# include_unconfirmed={'true' if opts.include_unconfirmed else 'false'}",
    ]


@register
class CsvExporter:
    extension = ".csv"
    media_type = "text/csv; charset=utf-8"
    format_name = "csv"

    # When part of a multi-format zip, metadata is shipped as a sibling metadata.txt
    # instead of comment lines — avoids breaking strict CSV parsers.
    def generate(self, payload: ExportPayload, *, include_metadata_comments: bool = True) -> bytes:
        buf = io.StringIO()
        if include_metadata_comments:
            for line in _metadata_comment_lines(payload):
                buf.write(line + "\r\n")

        writer = csv.writer(buf, lineterminator="\r\n", quoting=csv.QUOTE_MINIMAL)
        writer.writerow(_HEADER)
        for f in payload.faqs:
            writer.writerow(
                [
                    f.id,
                    f.question,
                    f.answer,
                    f.category,
                    f.occurrences,
                    f.confidence_label,
                    f.status,
                    _format_sources_cell(f.sources),
                ]
            )

        # UTF-8 BOM so Excel opens it without mojibake.
        return ("﻿" + buf.getvalue()).encode("utf-8")


def render_metadata_txt(payload: ExportPayload) -> bytes:
    """Sidecar metadata file for zip bundles."""
    return ("\n".join(_metadata_comment_lines(payload)) + "\n").encode("utf-8")
