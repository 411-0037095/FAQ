"""Exporter unit tests — verify each format produces well-formed output."""

from __future__ import annotations

import csv
import io
import json
import sys
import zipfile
from datetime import datetime
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from exporters import (  # noqa: E402
    CsvExporter,
    ExportOptions,
    JsonExporter,
    MarkdownExporter,
    build_export_payload,
    build_zip_bundle,
)


@pytest.fixture
def db_rows():
    """Mimic the rows db.get_all_faqs() / get_all_transcripts() / get_answer_for_faq() return."""
    transcripts = [
        {
            "id": "log_abc",
            "source_file": "sample.csv",
            "content": "[会話 001]\nお客様: 注文をキャンセルしたい\nオペレーター: 発送前であればキャンセル可能です。",
            "created_at": "2026-05-15T09:12:00+09:00",
        },
        {
            "id": "log_def",
            "source_file": "sample.csv",
            "content": "[会話 002]\nお客様: 注文キャンセルしたいんですが\nオペレーター: マイページからお願いします。",
            "created_at": "2026-05-16T09:45:00+09:00",
        },
        {
            "id": "log_xyz",
            "source_file": "other.txt",
            "content": "[会話 003]\nお客様: 配送日時を変更したい\nオペレーター: 承ります。",
            "created_at": "2026-05-17T10:00:00+09:00",
        },
    ]
    faqs = [
        {
            "id": "faq_001",
            "question": "注文をキャンセルしたい",
            "frequency": 2,
            "source_ids": ["log_abc", "log_def"],
            "category": "注文管理",
            "confidence": 0.85,
            "status": "approved",
        },
        {
            "id": "faq_002",
            "question": "配送日時を変更したい",
            "frequency": 1,
            "source_ids": ["log_xyz"],
            "category": "配送",
            "confidence": 0.55,
            "status": "approved",
        },
        {
            "id": "faq_003",
            "question": "返金について",
            "frequency": 1,
            "source_ids": [],
            "category": "その他",
            "confidence": 0.3,
            "status": "pending",
        },
    ]
    answers = {
        "faq_001": {"final_answer": "発送前であればマイページからキャンセル可能です。", "recommended": "from_operator"},
        "faq_002": {"final_answer": "マイページの注文履歴から変更できます。", "recommended": "from_operator"},
        "faq_003": {"final_answer": "", "from_operator": "ドラフトです", "recommended": "from_operator"},
    }
    return faqs, answers, transcripts


@pytest.fixture
def payload_default(db_rows):
    faqs, answers, transcripts = db_rows
    return build_export_payload(
        faqs=faqs,
        answers_by_faq=answers,
        transcripts=transcripts,
        options=ExportOptions(include_sources=True, include_unconfirmed=False),
        generated_at=datetime(2026, 5, 20, 11, 0, 0).astimezone(),
    )


# ── build_export_payload ──────────────────────────────────────────────────────

def test_payload_filters_unconfirmed_by_default(payload_default):
    ids = [f.id for f in payload_default.faqs]
    assert ids == ["faq_001", "faq_002"]


def test_payload_includes_unconfirmed_when_opted_in(db_rows):
    faqs, answers, transcripts = db_rows
    payload = build_export_payload(
        faqs=faqs,
        answers_by_faq=answers,
        transcripts=transcripts,
        options=ExportOptions(include_sources=False, include_unconfirmed=True),
    )
    ids = [f.id for f in payload.faqs]
    assert "faq_003" in ids
    faq3 = next(f for f in payload.faqs if f.id == "faq_003")
    assert faq3.answer == "ドラフトです"  # falls back to recommended draft


def test_payload_omits_sources_when_disabled(db_rows):
    faqs, answers, transcripts = db_rows
    payload = build_export_payload(
        faqs=faqs,
        answers_by_faq=answers,
        transcripts=transcripts,
        options=ExportOptions(include_sources=False, include_unconfirmed=False),
    )
    assert all(f.sources == () for f in payload.faqs)


def test_payload_metadata_counts(payload_default):
    meta = payload_default.metadata
    assert meta.total_faqs == 2
    assert meta.source_rows == 3  # 3 unique transcripts referenced
    assert set(meta.source_files) == {"sample.csv", "other.txt"}
    assert 0 < meta.coverage_rate <= 1.0


def test_payload_resolves_suffixed_source_ids(db_rows):
    faqs, answers, transcripts = db_rows
    faqs[0]["source_ids"] = ["log_abc_001", "log_def_2"]
    payload = build_export_payload(
        faqs=faqs,
        answers_by_faq=answers,
        transcripts=transcripts,
        options=ExportOptions(include_sources=True, include_unconfirmed=False),
    )
    sources = next(f for f in payload.faqs if f.id == "faq_001").sources
    assert {s.session_id for s in sources} == {"log_abc", "log_def"}


# ── MarkdownExporter ──────────────────────────────────────────────────────────

def test_markdown_contains_metadata_and_category_headings(payload_default):
    out = MarkdownExporter().generate(payload_default).decode("utf-8")
    assert "# FAQ エクスポート" in out
    assert "FAQ 件数: 2" in out
    assert "## 注文管理" in out
    assert "## 配送" in out
    assert "### 注文をキャンセルしたい" in out


def test_markdown_renders_details_block_with_sources(payload_default):
    out = MarkdownExporter().generate(payload_default).decode("utf-8")
    assert "<details>" in out
    assert "<summary>出典（元会話ログ）</summary>" in out
    assert "log_abc" in out
    assert "取り込み: 2026-05-15 09:12" in out


def test_markdown_skips_details_when_no_sources(db_rows):
    faqs, answers, transcripts = db_rows
    payload = build_export_payload(
        faqs=faqs,
        answers_by_faq=answers,
        transcripts=transcripts,
        options=ExportOptions(include_sources=False, include_unconfirmed=False),
    )
    out = MarkdownExporter().generate(payload).decode("utf-8")
    assert "<details>" not in out


# ── JsonExporter ──────────────────────────────────────────────────────────────

def test_json_is_parseable_and_well_structured(payload_default):
    out = JsonExporter().generate(payload_default).decode("utf-8")
    doc = json.loads(out)
    assert set(doc.keys()) == {"metadata", "faqs"}
    assert doc["metadata"]["total_faqs"] == 2
    assert doc["metadata"]["options"] == {"include_sources": True, "include_unconfirmed": False}
    assert len(doc["faqs"]) == 2
    first = doc["faqs"][0]
    assert first["confidence"] == "high"
    assert first["sources"][0]["session_id"] == "log_abc"


# ── CsvExporter ───────────────────────────────────────────────────────────────

def test_csv_starts_with_bom_and_metadata(payload_default):
    out = CsvExporter().generate(payload_default)
    assert out.startswith("﻿".encode("utf-8")), "CSV must start with UTF-8 BOM"
    text = out.decode("utf-8")
    assert text.startswith("﻿# generated_at=")


def test_csv_rows_parse_correctly(payload_default):
    out = CsvExporter().generate(payload_default).decode("utf-8").lstrip("﻿")
    # Strip metadata comments.
    body = "\n".join(line for line in out.splitlines() if not line.startswith("#"))
    reader = csv.reader(io.StringIO(body))
    rows = list(reader)
    assert rows[0] == ["id", "質問", "回答", "カテゴリ", "出現回数", "確信度", "ステータス", "出典"]
    assert len(rows) == 3  # header + 2 FAQs
    first = dict(zip(rows[0], rows[1]))
    assert first["id"] == "faq_001"
    assert "log_abc@2026-05-15 09:12" in first["出典"]
    assert "log_def@2026-05-16 09:45" in first["出典"]


def test_csv_bundle_mode_omits_metadata_comments(payload_default):
    out = CsvExporter().generate(payload_default, include_metadata_comments=False).decode("utf-8")
    assert not out.lstrip("﻿").startswith("#")


# ── Zip bundle ────────────────────────────────────────────────────────────────

def test_zip_bundle_contains_all_formats_and_metadata(payload_default):
    blob = build_zip_bundle(payload_default, ["markdown", "json", "csv"], base_name="faq")
    with zipfile.ZipFile(io.BytesIO(blob)) as zf:
        names = set(zf.namelist())
        assert {"faq.md", "faq.json", "faq.csv", "metadata.txt"} <= names
        # CSV in bundle should NOT have comment lines
        csv_text = zf.read("faq.csv").decode("utf-8")
        assert not csv_text.lstrip("﻿").startswith("#")
        # metadata.txt should
        meta_text = zf.read("metadata.txt").decode("utf-8")
        assert meta_text.startswith("# generated_at=")


def test_empty_payload_renders_gracefully(db_rows):
    faqs, answers, transcripts = db_rows
    # All approved have empty final_answers
    for ans in answers.values():
        ans["final_answer"] = ""
    payload = build_export_payload(
        faqs=faqs,
        answers_by_faq=answers,
        transcripts=transcripts,
        options=ExportOptions(include_sources=True, include_unconfirmed=False),
    )
    assert payload.faqs == ()
    md = MarkdownExporter().generate(payload).decode("utf-8")
    assert "出力対象の FAQ がありません" in md
    js = json.loads(JsonExporter().generate(payload))
    assert js["faqs"] == []
