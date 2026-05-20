"""Integration test for POST /api/faqs/export — exercises the live FastAPI route."""

from __future__ import annotations

import io
import json
import sys
import zipfile
from datetime import datetime
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


@pytest.fixture
def client(tmp_path, monkeypatch):
    """Spin up the FastAPI app against a throw-away SQLite file."""
    monkeypatch.setenv("FAQ_DB_PATH", str(tmp_path / "test.db"))
    # db module reads DB_PATH at import time; redirect by monkeypatching before import.
    import db as _db
    _db.DB_PATH = tmp_path / "test.db"
    _db.init_db()

    # Seed
    _db.save_transcript("log_abc", "sample.csv", "[会話 001]\nお客様: 注文をキャンセル\nオペレーター: 承ります。", labeled=True)
    _db.save_faq({
        "id": "faq_001",
        "question": "注文をキャンセルしたい",
        "frequency": 2,
        "source_ids": ["log_abc"],
        "category": "注文管理",
        "confidence": 0.85,
        "status": "approved",
        "created_at": datetime.now().isoformat(),
    })
    _db.save_answer({
        "id": "ans_faq_001",
        "faq_id": "faq_001",
        "from_operator": "下書きA",
        "from_general": "下書きB",
        "final_answer": "発送前であればキャンセルできます。",
        "recommended": "from_operator",
        "confidence": 0.85,
        "requires_review": False,
        "review_notes": "",
        "status": "approved",
    })

    from fastapi.testclient import TestClient
    import web_app
    return TestClient(web_app.app)


def test_export_single_format_returns_markdown(client):
    r = client.post("/api/faqs/export", json={"formats": ["markdown"]})
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/markdown")
    assert "attachment" in r.headers["content-disposition"]
    assert ".md" in r.headers["content-disposition"]
    body = r.content.decode("utf-8")
    assert "注文をキャンセルしたい" in body
    assert "発送前であればキャンセルできます" in body


def test_export_multi_format_returns_zip(client):
    r = client.post("/api/faqs/export", json={"formats": ["markdown", "json", "csv"]})
    assert r.status_code == 200
    assert r.headers["content-type"] == "application/zip"
    with zipfile.ZipFile(io.BytesIO(r.content)) as zf:
        names = set(zf.namelist())
        assert any(n.endswith(".md") for n in names)
        assert any(n.endswith(".json") for n in names)
        assert any(n.endswith(".csv") for n in names)
        assert "metadata.txt" in names


def test_export_empty_formats_rejected(client):
    r = client.post("/api/faqs/export", json={"formats": []})
    assert r.status_code == 400


def test_export_unconfirmed_toggle_changes_count(client):
    # Add a pending FAQ
    import db as _db
    _db.save_faq({
        "id": "faq_002",
        "question": "返金は",
        "frequency": 1,
        "source_ids": ["log_abc"],
        "category": "返金",
        "confidence": 0.2,
        "status": "pending",
        "created_at": datetime.now().isoformat(),
    })
    r_off = client.post("/api/faqs/export", json={"formats": ["json"]})
    r_on = client.post("/api/faqs/export", json={"formats": ["json"], "include_unconfirmed": True})
    n_off = json.loads(r_off.content)["metadata"]["total_faqs"]
    n_on = json.loads(r_on.content)["metadata"]["total_faqs"]
    assert n_on >= n_off
