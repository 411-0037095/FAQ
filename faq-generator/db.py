"""SQLite database operations for FAQ generator."""

import sqlite3
import json
import logging
import re
from pathlib import Path
from datetime import datetime
from typing import Optional

DB_PATH = Path(__file__).parent / "faq_generator.db"
logger = logging.getLogger(__name__)

# Claude が source_ids として返す合成 ID の末尾を剥がして、DB の transcript_id に
# 突合できるベース ID に正規化する。
# 観測されたパターン:
#   log_xxxxxxxx_011        — 単一会話番号
#   log_xxxxxxxx_006-009    — 会話番号レンジ
# それ以外（純粋な transcript_id）はそのまま返す。
_SOURCE_ID_SUFFIX_RE = re.compile(r"_\d{1,4}(?:-\d{1,4})?$")


def normalize_source_id(sid: str) -> str:
    """Strip the trailing conversation-block suffix from a Claude-returned source_id."""
    return _SOURCE_ID_SUFFIX_RE.sub("", sid)


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db() -> None:
    with get_connection() as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS transcripts (
                id          TEXT PRIMARY KEY,
                source_file TEXT NOT NULL,
                content     TEXT NOT NULL,
                created_at  TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS faqs (
                id          TEXT PRIMARY KEY,
                question    TEXT NOT NULL,
                frequency   INTEGER DEFAULT 1,
                source_ids  TEXT NOT NULL DEFAULT '[]',
                category    TEXT NOT NULL DEFAULT 'その他',
                confidence  REAL NOT NULL DEFAULT 0.0,
                status      TEXT NOT NULL DEFAULT 'pending',
                created_at  TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS answers (
                id              TEXT PRIMARY KEY,
                faq_id          TEXT NOT NULL REFERENCES faqs(id),
                from_operator   TEXT,
                from_general    TEXT,
                final_answer    TEXT,
                recommended     TEXT NOT NULL DEFAULT 'from_operator',
                confidence      REAL NOT NULL DEFAULT 0.0,
                requires_review INTEGER NOT NULL DEFAULT 1,
                review_notes    TEXT,
                status          TEXT NOT NULL DEFAULT 'draft',
                created_at      TEXT NOT NULL,
                updated_at      TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS review_log (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                faq_id      TEXT NOT NULL REFERENCES faqs(id),
                action      TEXT NOT NULL,
                old_value   TEXT,
                new_value   TEXT,
                reviewer    TEXT DEFAULT 'operator',
                created_at  TEXT NOT NULL
            );
        """)
        _migrate_transcripts(conn)
    logger.info("Database initialized at %s", DB_PATH)


def _migrate_transcripts(conn: sqlite3.Connection) -> None:
    """Add labeled_at / analyzed_at columns to existing transcripts table and backfill."""
    cols = {row[1] for row in conn.execute("PRAGMA table_info(transcripts)").fetchall()}
    added_labeled = "labeled_at" not in cols
    added_analyzed = "analyzed_at" not in cols
    if added_labeled:
        conn.execute("ALTER TABLE transcripts ADD COLUMN labeled_at TEXT")
        # Existing TXT was auto-labeled on ingest; CSV/Excel never need labeling.
        # Backfilling all rows is safe since the UI hides this for non-TXT extensions.
        conn.execute("UPDATE transcripts SET labeled_at = created_at WHERE labeled_at IS NULL")
    if added_analyzed:
        conn.execute("ALTER TABLE transcripts ADD COLUMN analyzed_at TEXT")
        # Mark any transcript referenced by an existing FAQ as analyzed.
        try:
            rows = conn.execute("SELECT source_ids FROM faqs").fetchall()
            analyzed_ids: set[str] = set()
            for row in rows:
                ids = json.loads(row["source_ids"])
                for sid in ids:
                    analyzed_ids.add(sid)
                    analyzed_ids.add(normalize_source_id(sid))
            if analyzed_ids:
                now = datetime.now().isoformat()
                placeholders = ",".join("?" * len(analyzed_ids))
                conn.execute(
                    f"UPDATE transcripts SET analyzed_at=? WHERE id IN ({placeholders})",
                    (now, *list(analyzed_ids)),
                )
        except Exception as exc:
            logger.warning("Failed to backfill analyzed_at: %s", exc)


# ── transcripts ────────────────────────────────────────────────────────────────

def save_transcript(
    transcript_id: str,
    source_file: str,
    content: str,
    labeled: bool = False,
) -> None:
    """Insert or replace a transcript. `labeled=True` marks it as already speaker-labeled."""
    now = datetime.now().isoformat()
    labeled_at = now if labeled else None
    with get_connection() as conn:
        conn.execute(
            """INSERT OR REPLACE INTO transcripts
               (id, source_file, content, created_at, labeled_at, analyzed_at)
               VALUES (?,?,?,?,?,NULL)""",
            (transcript_id, source_file, content, now, labeled_at),
        )


def update_transcript_content(transcript_id: str, content: str, mark_labeled: bool = False) -> None:
    """Replace content for an existing transcript. Optionally stamp labeled_at."""
    with get_connection() as conn:
        if mark_labeled:
            conn.execute(
                "UPDATE transcripts SET content=?, labeled_at=? WHERE id=?",
                (content, datetime.now().isoformat(), transcript_id),
            )
        else:
            conn.execute("UPDATE transcripts SET content=? WHERE id=?", (content, transcript_id))


def mark_transcripts_analyzed(transcript_ids: list[str]) -> None:
    """Stamp analyzed_at for the given transcript IDs."""
    if not transcript_ids:
        return
    now = datetime.now().isoformat()
    placeholders = ",".join("?" * len(transcript_ids))
    with get_connection() as conn:
        conn.execute(
            f"UPDATE transcripts SET analyzed_at=? WHERE id IN ({placeholders})",
            (now, *transcript_ids),
        )


def get_all_transcripts() -> list[dict]:
    with get_connection() as conn:
        rows = conn.execute("SELECT * FROM transcripts ORDER BY created_at").fetchall()
    return [dict(r) for r in rows]


def get_transcript(transcript_id: str) -> Optional[dict]:
    with get_connection() as conn:
        row = conn.execute("SELECT * FROM transcripts WHERE id=?", (transcript_id,)).fetchone()
    return dict(row) if row else None


def delete_transcript(transcript_id: str) -> int:
    """Delete a transcript and all FAQs whose source_ids contain only this transcript. Returns deleted FAQ count."""
    with get_connection() as conn:
        rows = conn.execute("SELECT id, source_ids FROM faqs").fetchall()
        faq_ids_to_delete = []
        for row in rows:
            ids = json.loads(row["source_ids"])
            # Match against the normalized base ID so suffixed entries like
            # `log_xxx_011` / `log_xxx_006-009` are also removed.
            updated = [i for i in ids if normalize_source_id(i) != transcript_id]
            if not updated:
                # No remaining sources — delete the FAQ
                faq_ids_to_delete.append(row["id"])
            elif len(updated) < len(ids):
                # Still has other sources — just update source_ids
                conn.execute("UPDATE faqs SET source_ids=? WHERE id=?",
                             (json.dumps(updated, ensure_ascii=False), row["id"]))
        for fid in faq_ids_to_delete:
            conn.execute("DELETE FROM review_log WHERE faq_id=?", (fid,))
            conn.execute("DELETE FROM answers WHERE faq_id=?", (fid,))
            conn.execute("DELETE FROM faqs WHERE id=?", (fid,))
        conn.execute("DELETE FROM transcripts WHERE id=?", (transcript_id,))
    return len(faq_ids_to_delete)


# ── faqs ───────────────────────────────────────────────────────────────────────

def save_faq(faq: dict) -> None:
    with get_connection() as conn:
        conn.execute(
            """INSERT OR REPLACE INTO faqs
               (id, question, frequency, source_ids, category, confidence, status, created_at)
               VALUES (?,?,?,?,?,?,?,?)""",
            (
                faq["id"],
                faq["question"],
                faq.get("frequency", 1),
                json.dumps(faq.get("source_ids", []), ensure_ascii=False),
                faq.get("category", "その他"),
                faq.get("confidence", 0.0),
                faq.get("status", "pending"),
                faq.get("created_at", datetime.now().isoformat()),
            ),
        )


def get_all_faqs(status: Optional[str] = None) -> list[dict]:
    with get_connection() as conn:
        if status:
            rows = conn.execute("SELECT * FROM faqs WHERE status=? ORDER BY frequency DESC", (status,)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM faqs ORDER BY frequency DESC").fetchall()
    result = []
    for r in rows:
        d = dict(r)
        d["source_ids"] = json.loads(d["source_ids"])
        result.append(d)
    return result


def get_faq(faq_id: str) -> Optional[dict]:
    with get_connection() as conn:
        row = conn.execute("SELECT * FROM faqs WHERE id=?", (faq_id,)).fetchone()
    if not row:
        return None
    d = dict(row)
    d["source_ids"] = json.loads(d["source_ids"])
    return d


def update_faq_status(faq_id: str, status: str) -> None:
    with get_connection() as conn:
        conn.execute("UPDATE faqs SET status=? WHERE id=?", (status, faq_id))


def delete_faq(faq_id: str) -> None:
    with get_connection() as conn:
        conn.execute("DELETE FROM review_log WHERE faq_id=?", (faq_id,))
        conn.execute("DELETE FROM answers WHERE faq_id=?", (faq_id,))
        conn.execute("DELETE FROM faqs WHERE id=?", (faq_id,))


# ── answers ────────────────────────────────────────────────────────────────────

def save_answer(answer: dict) -> None:
    now = datetime.now().isoformat()
    with get_connection() as conn:
        conn.execute(
            """INSERT OR REPLACE INTO answers
               (id, faq_id, from_operator, from_general, final_answer,
                recommended, confidence, requires_review, review_notes,
                status, created_at, updated_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                answer["id"],
                answer["faq_id"],
                answer.get("from_operator"),
                answer.get("from_general"),
                answer.get("final_answer"),
                answer.get("recommended", "from_operator"),
                answer.get("confidence", 0.0),
                int(answer.get("requires_review", True)),
                answer.get("review_notes"),
                answer.get("status", "draft"),
                answer.get("created_at", now),
                now,
            ),
        )


def get_answer_for_faq(faq_id: str) -> Optional[dict]:
    with get_connection() as conn:
        row = conn.execute("SELECT * FROM answers WHERE faq_id=?", (faq_id,)).fetchone()
    return dict(row) if row else None


def update_answer(faq_id: str, updates: dict) -> None:
    updates["updated_at"] = datetime.now().isoformat()
    fields = ", ".join(f"{k}=?" for k in updates)
    values = list(updates.values()) + [faq_id]
    with get_connection() as conn:
        conn.execute(f"UPDATE answers SET {fields} WHERE faq_id=?", values)


# ── review_log ─────────────────────────────────────────────────────────────────

def log_review_action(faq_id: str, action: str, old_value: str = None, new_value: str = None) -> None:
    with get_connection() as conn:
        conn.execute(
            "INSERT INTO review_log (faq_id, action, old_value, new_value, created_at) VALUES (?,?,?,?,?)",
            (faq_id, action, old_value, new_value, datetime.now().isoformat()),
        )


def get_review_history(faq_id: str) -> list[dict]:
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT * FROM review_log WHERE faq_id=? ORDER BY created_at",
            (faq_id,),
        ).fetchall()
    return [dict(r) for r in rows]
