"""JSON exporter — RAG / search-index friendly flat array with metadata header."""

from __future__ import annotations

import json
from dataclasses import asdict

from .base import ExportPayload, Exporter, register


@register
class JsonExporter:
    extension = ".json"
    media_type = "application/json; charset=utf-8"
    format_name = "json"

    def generate(self, payload: ExportPayload) -> bytes:
        meta = payload.metadata
        opts = meta.options

        doc = {
            "metadata": {
                "generated_at": meta.generated_at,
                "source_files": list(meta.source_files),
                "source_rows": meta.source_rows,
                "total_faqs": meta.total_faqs,
                "coverage_rate": meta.coverage_rate,
                "options": {
                    "include_sources": opts.include_sources,
                    "include_unconfirmed": opts.include_unconfirmed,
                },
            },
            "faqs": [
                {
                    "id": f.id,
                    "question": f.question,
                    "answer": f.answer,
                    "category": f.category,
                    "occurrences": f.occurrences,
                    "confidence": f.confidence_label,
                    "confidence_score": f.confidence_score,
                    "status": f.status,
                    "sources": [asdict(s) for s in f.sources],
                }
                for f in payload.faqs
            ],
        }
        return json.dumps(doc, ensure_ascii=False, indent=2).encode("utf-8")
