"""Web UI — 4-screen FAQ generator."""

import asyncio, io, os, sys, re, hashlib, logging
from pathlib import Path
from datetime import datetime

if sys.platform == "win32" and hasattr(sys.stdout, "buffer"):
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
    sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")

from dotenv import load_dotenv
load_dotenv(Path(__file__).parent / ".env", override=True)

import anthropic
from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.responses import HTMLResponse, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Literal
from urllib.parse import quote

import db
import exporters
from ingest import mask_pii
import speaker_attribution

logging.basicConfig(level=logging.INFO)
app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
db.init_db()

def make_transcript_id(filename: str, content: str) -> str:
    """Stable ID derived from filename + content. Same payload → same ID (idempotent);
    different content under the same filename → different ID (no silent overwrite)."""
    h = hashlib.sha1(f"{filename}\x00{content}".encode("utf-8")).hexdigest()[:12]
    return f"log_{h}"

# ── Excel column detection ─────────────────────────────────────────────────────
_COL_PATTERNS = {
    "question": ["質問", "問い合わせ", "お問い合わせ", "内容", "件名", "問題", "要望", "inquiry", "question"],
    "answer":   ["回答", "対応", "オペレーター回答", "対応内容", "回答内容", "reply", "answer", "response"],
    "category": ["カテゴリ", "分類", "種別", "区分", "ジャンル", "category", "type"],
    "date":     ["日付", "日時", "受付日", "対応日", "発生日", "date", "timestamp"],
}

def detect_columns(cols: list[str]) -> dict:
    result = {}
    for col in cols:
        cl = col.lower().replace(" ", "").replace("　", "")
        for role, pats in _COL_PATTERNS.items():
            if role in result:
                continue
            if any(p.lower().replace(" ", "") in cl or cl in p.lower().replace(" ", "") for p in pats):
                result[role] = col
                break
    return result

def rows_to_transcript(rows: list[dict], q_col: str, a_col: str, cat_col: str) -> str:
    lines = []
    for i, row in enumerate(rows):
        q = str(row.get(q_col, "") or "").strip()
        a = str(row.get(a_col, "") or "").strip() if a_col else ""
        cat = str(row.get(cat_col, "") or "").strip() if cat_col else ""
        if not q:
            continue
        lines.append(f"[会話 {i+1:03d}]")
        if cat:
            lines.append(f"カテゴリ: {cat}")
        lines.append(f"お客様: {q}")
        if a:
            lines.append(f"オペレーター: {a}")
        lines.append("")
    return "\n".join(lines)

# ── Pydantic models ────────────────────────────────────────────────────────────
class IngestTextReq(BaseModel):
    content: str
    filename: str = "paste.txt"

class ApproveReq(BaseModel):
    answer_type: Literal["from_operator", "from_general"]

class EditReq(BaseModel):
    final_answer: str

class EditDraftReq(BaseModel):
    field: Literal["from_operator", "from_general", "final_answer"]
    value: str

class ChatReq(BaseModel):
    message: str
    history: list[dict]

# ── API: stats / transcripts ───────────────────────────────────────────────────
@app.get("/api/stats")
def get_stats():
    faqs = db.get_all_faqs()
    ts = db.get_all_transcripts()
    total = len(faqs)
    approved = sum(1 for f in faqs if f["status"] == "approved")
    return {"total": total, "approved": approved, "pending": total - approved, "transcripts": len(ts)}

@app.get("/api/transcripts")
def get_transcripts():
    transcripts = db.get_all_transcripts()
    # transcript ID → そのファイルから抽出された FAQ 件数
    counts: dict[str, int] = {t["id"]: 0 for t in transcripts}
    for f in db.get_all_faqs():
        for t in _resolve_source_transcripts(f.get("source_ids", [])):
            if t["id"] in counts:
                counts[t["id"]] += 1
    return [{**t, "faq_count": counts.get(t["id"], 0)} for t in transcripts]

@app.delete("/api/transcripts/{tid}")
def delete_transcript(tid: str):
    if not db.get_transcript(tid):
        raise HTTPException(404)
    deleted_faqs = db.delete_transcript(tid)
    return {"ok": True, "deleted_faqs": deleted_faqs}

# ── API: ingest ────────────────────────────────────────────────────────────────
def _save_raw_transcript(filename: str, raw_text: str) -> dict:
    """Save raw (PII-masked) transcript without running speaker identification."""
    masked = mask_pii(raw_text)
    if not masked.strip():
        raise HTTPException(400, "ファイルが空、または有効な文字が含まれていません")
    tid = make_transcript_id(filename, masked)
    out = Path(__file__).parent / "data" / "transcripts" / f"{tid}.txt"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(masked, encoding="utf-8")
    db.save_transcript(tid, filename, masked, labeled=False)
    return {"id": tid}

@app.post("/api/ingest-text")
async def ingest_text(req: IngestTextReq):
    return _save_raw_transcript(req.filename, req.content)

@app.post("/api/ingest-file")
async def ingest_file(file: UploadFile = File(...)):
    raw = await file.read()
    content = ""
    for enc in ["utf-8", "cp932"]:
        try:
            content = raw.decode(enc)
            break
        except Exception:
            content = raw.decode("utf-8", errors="replace")
    return _save_raw_transcript(file.filename, content)

@app.post("/api/transcripts/{tid}/label-speakers")
async def label_speakers(tid: str):
    """Run speaker identification on a previously-uploaded transcript."""
    if not os.getenv("ANTHROPIC_API_KEY"):
        raise HTTPException(400, "ANTHROPIC_API_KEY が設定されていません。.env を確認してください。")
    t = db.get_transcript(tid)
    if not t:
        raise HTTPException(404, "対象のファイルが見つかりません")
    try:
        labeled, conversation_count, chunks_processed = await speaker_attribution.label_speakers(t["content"])
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except RuntimeError as exc:
        raise HTTPException(502, f"話者識別に失敗しました: {exc}")
    # Persist labeled content back to DB and file
    out = Path(__file__).parent / "data" / "transcripts" / f"{tid}.txt"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(labeled, encoding="utf-8")
    db.update_transcript_content(tid, labeled, mark_labeled=True)
    return {
        "id": tid,
        "conversation_count": conversation_count,
        "chunks_processed": chunks_processed,
    }

def _read_df(raw: bytes, fname: str):
    import pandas as pd
    df = None
    if fname.endswith(".csv"):
        for enc in ["utf-8-sig", "utf-8", "cp932", "shift_jis", "latin-1"]:
            try:
                df = pd.read_csv(io.BytesIO(raw), encoding=enc)
                break
            except Exception:
                pass
        if df is None:
            raise ValueError("CSVファイルのエンコーディングを判定できませんでした")
    else:
        df = pd.read_excel(io.BytesIO(raw))
    return df

@app.post("/api/preview-excel")
async def preview_excel(file: UploadFile = File(...)):
    raw = await file.read()
    fname = file.filename.lower()
    try:
        df = _read_df(raw, fname)
        df = df.dropna(how="all").fillna("")
        cols = list(df.columns)
        samples = df.head(5).astype(str).to_dict("records")
        auto = detect_columns(cols)
        return {"columns": cols, "samples": samples, "auto_map": auto, "filename": file.filename, "rows": len(df)}
    except Exception as e:
        raise HTTPException(400, f"ファイルの読み込みに失敗しました: {e}")

@app.post("/api/ingest-excel")
async def ingest_excel(
    file: UploadFile = File(...),
    question_col: str = Form(""),
    answer_col: str = Form(""),
    category_col: str = Form(""),
):
    raw = await file.read()
    fname = file.filename.lower()
    try:
        df = _read_df(raw, fname)
        df = df.dropna(how="all").fillna("")
        rows = df.astype(str).to_dict("records")
    except Exception as e:
        raise HTTPException(400, str(e))

    content = rows_to_transcript(rows, question_col, answer_col, category_col)
    if not content.strip():
        raise HTTPException(400, "有効な行が見つかりませんでした")
    content = mask_pii(content)
    tid = make_transcript_id(file.filename, content)
    out = Path(__file__).parent / "data" / "transcripts" / f"{tid}.txt"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(content, encoding="utf-8")
    # CSV/Excel are already structured (Q/A by column) — no speaker identification needed.
    db.save_transcript(tid, file.filename, content, labeled=True)
    return {"id": tid, "rows": len(rows)}

_analyze_lock = asyncio.Lock()


class AnalyzeReq(BaseModel):
    transcript_ids: list[str]
    limit: int = 50


@app.post("/api/analyze")
async def run_analyze(req: AnalyzeReq):
    if not os.getenv("ANTHROPIC_API_KEY"):
        raise HTTPException(400, "ANTHROPIC_API_KEY が設定されていません。.env を確認してください。")
    if not req.transcript_ids:
        raise HTTPException(400, "抽出対象のファイルを 1 件以上選択してください")
    # Validate all IDs exist and are labeled (TXT must be speaker-identified before extraction)
    found = []
    for tid in req.transcript_ids:
        t = db.get_transcript(tid)
        if not t:
            raise HTTPException(404, f"指定されたファイルが見つかりません: {tid}")
        if not t.get("labeled_at"):
            raise HTTPException(
                400,
                f"話者識別が未実行のファイルが含まれています: {t['source_file']}",
            )
        found.append(t)
    if _analyze_lock.locked():
        raise HTTPException(409, "別の分析処理が実行中です。完了をお待ちください。")
    async with _analyze_lock:
        import analyzer, answer_gen
        faqs = await analyzer.extract_faqs(transcript_ids=req.transcript_ids, limit=req.limit)
        answers = await answer_gen.generate_all_answers()
        db.mark_transcripts_analyzed(req.transcript_ids)
        return {"faqs": len(faqs), "answers": len(answers)}

# ── API: FAQs ──────────────────────────────────────────────────────────────────
def _resolve_source_transcripts(source_ids: list[str]) -> list[dict]:
    """Claude が `log_xxx_NNN` / `log_xxx_NNN-MMM` のような合成 ID を返すケースに対応し、
    末尾ブロック番号を剥がして DB の transcript と突合する。重複は除いて返す。"""
    seen: set[str] = set()
    result: list[dict] = []
    for sid in source_ids:
        # まずそのまま試す
        t = db.get_transcript(sid)
        if t is None:
            base = db.normalize_source_id(sid)
            if base != sid:
                t = db.get_transcript(base)
        if t and t["id"] not in seen:
            seen.add(t["id"])
            result.append(t)
    return result


def _faq_with_sources(f: dict) -> dict:
    """FAQ に source_files（紐づくファイル名）と answer を追加して返す。"""
    transcripts = _resolve_source_transcripts(f.get("source_ids", []))
    source_files = [{"id": t["id"], "source_file": t["source_file"]} for t in transcripts]
    return {**f, "answer": db.get_answer_for_faq(f["id"]), "source_files": source_files}


@app.get("/api/faqs")
def get_faqs():
    return [_faq_with_sources(f) for f in db.get_all_faqs()]

@app.get("/api/faqs/{faq_id}")
def get_faq(faq_id: str):
    f = db.get_faq(faq_id)
    if not f:
        raise HTTPException(404)
    return _faq_with_sources(f)

@app.get("/api/faqs/{faq_id}/answer")
def get_faq_answer(faq_id: str):
    ans = db.get_answer_for_faq(faq_id)
    if not ans:
        raise HTTPException(404)
    return ans

def _score_block(block: str, keywords: list[str], category: str) -> float:
    import re as _re
    b = block.lower()
    kw_score = sum(1 for kw in keywords if kw.lower() in b) / len(keywords) if keywords else 0
    # カテゴリ行が一致すれば加点
    cat_bonus = 0.2 if category and category.lower() in b else 0
    return kw_score + cat_bonus

@app.get("/api/faqs/{faq_id}/sources")
def get_sources(faq_id: str):
    import re as _re
    f = db.get_faq(faq_id)
    if not f:
        raise HTTPException(404)

    matched_ts = _resolve_source_transcripts(f.get("source_ids", []))
    all_ts = matched_ts if matched_ts else db.get_all_transcripts()

    question = f.get("question", "")
    category = f.get("category", "")
    # 3文字以上のキーワードのみ使用（助詞・短い語を除外）
    keywords = [w for w in _re.split(r'[\s　、。？！・/・]', question) if len(w) >= 3]

    result = []
    for t in all_ts:
        content = t.get("content", "")
        blocks = [b.strip() for b in _re.split(r'(?=\[会話\s*\d+\])', content) if b.strip()]

        if keywords:
            # スコア計算して閾値以上のブロックのみ抽出
            threshold = 0.35
            scored = [(b, _score_block(b, keywords, category)) for b in blocks]
            relevant = [b for b, score in sorted(scored, key=lambda x: -x[1]) if score >= threshold]
        else:
            relevant = blocks

        if not relevant:
            continue  # 全く一致しないファイルは表示しない

        result.append({**t, "content": "\n\n".join(relevant), "matched_count": len(relevant)})

    return result

@app.post("/api/faqs/{faq_id}/approve")
def approve(faq_id: str, req: ApproveReq):
    ans = db.get_answer_for_faq(faq_id)
    if not ans:
        raise HTTPException(404)
    text = ans.get(req.answer_type, "")
    db.update_answer(faq_id, {"final_answer": text, "status": "approved"})
    db.update_faq_status(faq_id, "approved")
    db.log_review_action(faq_id, f"adopted_{req.answer_type}", None, text)
    return {"ok": True}

@app.post("/api/faqs/{faq_id}/edit")
def edit(faq_id: str, req: EditReq):
    if not db.get_faq(faq_id):
        raise HTTPException(404)
    ans = db.get_answer_for_faq(faq_id)
    now = datetime.now().isoformat()
    if ans:
        db.update_answer(faq_id, {"final_answer": req.final_answer, "status": "approved"})
    else:
        db.save_answer({"id": f"ans_{faq_id}", "faq_id": faq_id, "from_operator": None,
            "from_general": None, "final_answer": req.final_answer, "recommended": "from_general",
            "confidence": 1.0, "requires_review": False, "review_notes": "", "status": "approved", "created_at": now})
    db.update_faq_status(faq_id, "approved")
    db.log_review_action(faq_id, "manual_edit", ans.get("final_answer") if ans else None, req.final_answer)
    return {"ok": True}

@app.post("/api/faqs/{faq_id}/edit-draft")
def edit_draft(faq_id: str, req: EditDraftReq):
    ans = db.get_answer_for_faq(faq_id)
    if not ans:
        raise HTTPException(404)
    updates = {req.field: req.value}
    if req.field == "final_answer":
        updates["status"] = "approved"
        db.update_faq_status(faq_id, "approved")
    db.update_answer(faq_id, updates)
    db.log_review_action(faq_id, f"edit_{req.field}", ans.get(req.field), req.value)
    return {"ok": True}

@app.delete("/api/faqs/{faq_id}")
def delete_faq_one(faq_id: str):
    if not db.get_faq(faq_id):
        raise HTTPException(404)
    db.delete_faq(faq_id)
    return {"ok": True}

class BulkDeleteReq(BaseModel):
    ids: list[str]

@app.post("/api/faqs/bulk-delete")
def bulk_delete_faqs(req: BulkDeleteReq):
    for fid in req.ids:
        if db.get_faq(fid):
            db.delete_faq(fid)
    return {"ok": True, "deleted": len(req.ids)}


class BulkApproveReq(BaseModel):
    ids: list[str]

@app.post("/api/faqs/bulk-approve")
def bulk_approve_faqs(req: BulkApproveReq):
    approved = 0
    skipped: list[dict] = []
    for fid in req.ids:
        if not db.get_faq(fid):
            skipped.append({"id": fid, "reason": "not_found"})
            continue
        ans = db.get_answer_for_faq(fid)
        if not ans:
            skipped.append({"id": fid, "reason": "no_answer"})
            continue
        rec = ans.get("recommended") if ans.get("recommended") in ("from_operator", "from_general") else "from_general"
        text = ans.get(rec) or ans.get("from_general") or ans.get("from_operator") or ""
        if not text.strip():
            skipped.append({"id": fid, "reason": "empty_answer"})
            continue
        db.update_answer(fid, {"final_answer": text, "status": "approved"})
        db.update_faq_status(fid, "approved")
        db.log_review_action(fid, f"bulk_adopted_{rec}", None, text)
        approved += 1
    return {"ok": True, "approved": approved, "skipped": skipped}

class ExportReq(BaseModel):
    formats: list[Literal["markdown", "json", "csv"]]
    include_sources: bool = True
    include_unconfirmed: bool = False


@app.post("/api/faqs/export")
def export_faqs(req: ExportReq):
    if not req.formats:
        raise HTTPException(400, "少なくとも 1 つの形式を指定してください")
    # De-dupe but preserve order.
    formats: list[str] = []
    for fmt in req.formats:
        if fmt not in formats:
            formats.append(fmt)

    faqs = db.get_all_faqs()
    transcripts = db.get_all_transcripts()
    answers_by_faq = {f["id"]: db.get_answer_for_faq(f["id"]) for f in faqs}
    answers_by_faq = {k: v for k, v in answers_by_faq.items() if v is not None}

    payload = exporters.build_export_payload(
        faqs=faqs,
        answers_by_faq=answers_by_faq,
        transcripts=transcripts,
        options=exporters.ExportOptions(
            include_sources=req.include_sources,
            include_unconfirmed=req.include_unconfirmed,
        ),
    )

    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    base_name = f"faq_export_{stamp}"

    if len(formats) == 1:
        exporter = exporters.get_exporter(formats[0])
        content = exporter.generate(payload)
        filename = f"{base_name}{exporter.extension}"
        media_type = exporter.media_type
    else:
        content = exporters.build_zip_bundle(payload, formats, base_name=base_name)
        filename = f"{base_name}.zip"
        media_type = "application/zip"

    # RFC 5987 encoding so non-ASCII (e.g. Japanese) filenames survive.
    headers = {
        "Content-Disposition": (
            f'attachment; filename="{filename}"; '
            f"filename*=UTF-8''{quote(filename)}"
        ),
        "X-FAQ-Export-Count": str(payload.metadata.total_faqs),
    }
    return Response(content=content, media_type=media_type, headers=headers)


@app.post("/api/faqs/{faq_id}/skip")
def skip(faq_id: str):
    db.log_review_action(faq_id, "skipped")
    return {"ok": True}

@app.post("/api/faqs/{faq_id}/chat")
async def chat(faq_id: str, req: ChatReq):
    f = db.get_faq(faq_id)
    if not f:
        raise HTTPException(404)
    ans = db.get_answer_for_faq(faq_id)
    sys_p = "あなたはコールセンターFAQ作成アシスタントです。修正指示に従って回答文だけを返してください。"
    msgs = list(req.history)
    if not msgs:
        ctx = (f"FAQ: {f['question']}\nカテゴリ: {f.get('category','')}\n"
               f"A案: {ans.get('from_operator','なし') if ans else 'なし'}\n"
               f"B案: {ans.get('from_general','なし') if ans else 'なし'}")
        msgs = [{"role": "user", "content": f"このFAQの回答を手伝ってください。\n{ctx}"},
                {"role": "assistant", "content": "はい、お手伝いします。どのような修正や質問がありますか？"}]
    msgs.append({"role": "user", "content": req.message})
    client = anthropic.AsyncAnthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))
    r = await client.messages.create(
        model=os.getenv("CLAUDE_MODEL", "claude-sonnet-4-20250514"),
        max_tokens=1024, system=sys_p, messages=msgs)
    if not r.content:
        raise HTTPException(502, "Claude returned no content (likely refusal or filter)")
    ai = r.content[0].text
    msgs.append({"role": "assistant", "content": ai})
    return {"reply": ai, "history": msgs}

# ── API: Workflow ──────────────────────────────────────────────────────────────
@app.get("/api/workflow")
def get_workflow():
    faqs = db.get_all_faqs()
    ts = db.get_all_transcripts()
    total_freq = sum(f["frequency"] for f in faqs) if faqs else 0

    cats: dict = {}
    for f in faqs:
        cat = f.get("category", "その他")
        if cat not in cats:
            cats[cat] = {"name": cat, "frequency": 0, "faq_count": 0, "approved": 0, "faqs": []}
        cats[cat]["frequency"] += f["frequency"]
        cats[cat]["faq_count"] += 1
        if f["status"] == "approved":
            cats[cat]["approved"] += 1
        cats[cat]["faqs"].append({
            "id": f["id"], "question": f["question"],
            "frequency": f["frequency"], "status": f["status"],
            "confidence": (db.get_answer_for_faq(f["id"]) or {}).get("confidence", 0),
        })

    approved_total = sum(1 for f in faqs if f["status"] == "approved")
    pending_total = len(faqs) - approved_total
    covered_freq = sum(f["frequency"] for f in faqs if f["status"] == "approved")

    return {
        "total_inquiries": total_freq,
        "transcript_count": len(ts),
        "faq_count": len(faqs),
        "approved_count": approved_total,
        "pending_count": pending_total,
        "covered_frequency": covered_freq,
        "categories": sorted(cats.values(), key=lambda x: -x["frequency"]),
    }

# ── HTML ───────────────────────────────────────────────────────────────────────
@app.get("/", response_class=HTMLResponse)
def index():
    return HTML

HTML = r"""<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>FAQ 自動生成ツール</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'游ゴシック Medium','游ゴシック','Yu Gothic Medium','Yu Gothic','Meiryo',sans-serif;font-weight:500;background:#f8f9fa;color:#202124;min-height:100vh;display:flex;flex-direction:column;-webkit-font-smoothing:antialiased;font-size:13px}

/* NAV */
nav{background:#1b3a6b;display:flex;align-items:stretch;padding:0 24px;height:52px;flex-shrink:0}
.nav-brand{font-family:'游ゴシック Medium','游ゴシック','Yu Gothic Medium','Yu Gothic','Meiryo',sans-serif;font-size:16px;font-weight:500;color:#e8eaed;margin-right:32px;white-space:nowrap;display:flex;align-items:center;letter-spacing:0}
.nav-steps{display:flex;flex:1;gap:0}
.ns{display:flex;align-items:center;gap:6px;padding:0 16px;cursor:pointer;font-size:13px;font-weight:500;
  color:#9aa0a6;border-bottom:3px solid transparent;transition:all .15s;white-space:nowrap;margin-bottom:-1px}
.ns:hover{color:#e8eaed;background:rgba(255,255,255,.06)}
.ns.active{color:#fff;border-bottom-color:#7aa3d4}
.ns.done{color:#7aa3d4}
.ns.done.active{color:#fff;border-bottom-color:#7aa3d4}
.sn{width:18px;height:18px;border-radius:50%;background:rgba(255,255,255,.12);display:flex;align-items:center;
  justify-content:center;font-size:10px;font-weight:700;flex-shrink:0;color:#9aa0a6}
.ns.active .sn{background:#7aa3d4;color:#202124}
.ns.done .sn{background:#7aa3d4;color:#202124}
.na{color:#5f6368;font-size:14px;margin:0;align-self:center;padding:0 2px}
.progress-strip{height:2px;background:#14305a;flex-shrink:0}
.progress-fill{height:100%;background:#7aa3d4;transition:width .5s ease}

/* VIEWS */
.view{display:none;flex:1;overflow-y:auto}.view.active{display:flex;flex-direction:column}

/* COMMON */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:7px 16px;border-radius:4px;
  border:1px solid transparent;cursor:pointer;font-size:13px;font-weight:500;transition:all .1s;white-space:nowrap;font-family:inherit}
.btn:disabled{opacity:.4;cursor:not-allowed}
.bp{background:#1b3a6b;color:#fff;border-color:#1b3a6b}.bp:hover:not(:disabled){background:#14305a;box-shadow:0 1px 3px rgba(27,58,107,.3)}
.bg{background:#2d5a9e;color:#fff;border-color:#2d5a9e}.bg:hover:not(:disabled){background:#244d8a}
.bgh{background:#fff;color:#3c4043;border-color:#dadce0}.bgh:hover:not(:disabled){background:#f8f9fa;border-color:#c6c9ca}
.bv{background:#1b3a6b;color:#fff;border-color:#1b3a6b}.bv:hover:not(:disabled){background:#14305a}
.full{width:100%}.lg{padding:9px 24px;font-size:14px}

.card{background:#fff;border:1px solid #e8eaed;border-radius:8px;overflow:hidden}
.ch{padding:12px 16px;border-bottom:1px solid #e8eaed;font-size:14px;font-weight:500;color:#202124;font-family:'游ゴシック Medium','游ゴシック','Yu Gothic Medium','Yu Gothic','Meiryo',sans-serif;display:flex;align-items:center;justify-content:space-between}
.cb{padding:16px}

.badge{padding:2px 8px;border-radius:4px;font-size:11px;font-weight:500}
.b-cat{background:#e8eef8;color:#1b3a6b}
.b-ok{background:#e8eef8;color:#1b3a6b}
.b-ng{background:#e8eef8;color:#1b3a6b}
.b-conf{background:#e8eef8;color:#1b3a6b}

textarea{width:100%;background:#fff;border:1px solid #dadce0;border-radius:4px;color:#202124;
  font-size:13px;line-height:1.75;padding:10px 12px;resize:vertical;font-family:inherit;transition:border-color .1s}
textarea:focus{outline:none;border-color:#1b3a6b;box-shadow:inset 0 0 0 1px #1b3a6b}

.stat-box{background:#f8f9fa;border:1px solid #e8eaed;border-radius:4px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center}
.stat-box .sl{font-size:12px;color:#5f6368}.stat-box .sv{font-size:20px;font-weight:500;color:#202124}

/* Toast + Loading */
.toast{position:fixed;bottom:20px;left:50%;transform:translateX(-50%) translateY(60px);background:#323232;border-radius:4px;padding:10px 20px;
  font-size:13px;opacity:0;transition:all .2s;z-index:999;pointer-events:none;color:#fff;white-space:nowrap}
.toast.show{transform:translateX(-50%) translateY(0);opacity:1}
.toast.err{background:#b31412}
.lov{position:fixed;inset:0;background:rgba(248,249,250,.92);display:none;flex-direction:column;
  align-items:center;justify-content:center;gap:16px;z-index:200}
.lov.show{display:flex}
.spin{border:3px solid #e8eaed;border-top-color:#1b3a6b;border-radius:50%;animation:sp .8s linear infinite}
@keyframes sp{to{transform:rotate(360deg)}}
.lmsg{font-size:14px;color:#5f6368}

/* Modal */
.modal-bg{position:fixed;inset:0;background:rgba(32,33,36,.4);display:none;align-items:center;justify-content:center;z-index:300}
.modal-bg.show{display:flex}
.modal{background:#fff;border-radius:8px;width:880px;max-width:95vw;
  max-height:90vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 8px 32px rgba(0,0,0,.2)}
.modal-head{padding:20px 24px;border-bottom:1px solid #e8eaed;font-size:16px;font-weight:500;color:#202124;font-family:'游ゴシック Medium','游ゴシック','Yu Gothic Medium','Yu Gothic','Meiryo',sans-serif;
  display:flex;justify-content:space-between;align-items:center}
.modal-body{flex:1;overflow-y:auto;padding:24px;display:flex;flex-direction:column;gap:20px}
.modal-foot{padding:14px 24px;border-top:1px solid #e8eaed;display:flex;justify-content:flex-end;gap:8px}

.col-map-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.col-map-item label{font-size:12px;color:#5f6368;display:block;margin-bottom:6px;font-weight:500}
.col-map-item select{width:100%;background:#fff;border:1px solid #dadce0;border-radius:4px;
  color:#202124;font-size:13px;padding:8px 10px;font-family:inherit;transition:border-color .1s}
.col-map-item select:focus{outline:none;border-color:#1b3a6b;box-shadow:inset 0 0 0 1px #1b3a6b}

.preview-tbl-wrap{overflow-x:auto;border:1px solid #e8eaed;border-radius:4px}
.preview-tbl{width:100%;border-collapse:collapse;font-size:12px}
.preview-tbl th{background:#f8f9fa;padding:10px 12px;text-align:left;color:#5f6368;font-weight:500;
  border-bottom:1px solid #e8eaed;white-space:nowrap}
.preview-tbl td{padding:9px 12px;border-bottom:1px solid #f1f3f4;color:#3c4043;
  max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.preview-tbl tr:hover td{background:#f8f9fa}
.preview-tbl tr:last-child td{border-bottom:none}
.thl{background:#e8eef8 !important;color:#1b3a6b !important}

/* ═══ SCREEN 1: Ingest ═══ */
.ig-layout{display:flex;flex-direction:column;gap:16px;padding:28px 32px;max-width:900px;width:100%;margin:0 auto}
.ig-page-title{font-family:'游ゴシック Medium','游ゴシック','Yu Gothic Medium','Yu Gothic','Meiryo',sans-serif;font-size:22px;font-weight:400;color:#202124;margin-bottom:4px}
.ig-page-sub{font-size:13px;color:#5f6368;margin-bottom:8px}
.upload-zone{border:1px dashed #dadce0;border-radius:8px;padding:48px 32px;text-align:center;
  cursor:pointer;transition:all .15s;position:relative;background:#fff}
.upload-zone:hover,.upload-zone.drag{border-color:#1b3a6b;background:#eef3fb}
.upload-zone input{position:absolute;inset:0;opacity:0;cursor:pointer}
.uz-icon{font-size:32px;margin-bottom:12px;opacity:.5}
.uz-hint{font-size:12px;color:#80868b;margin-top:6px}
.file-item{display:flex;align-items:center;gap:12px;padding:10px 14px;background:#fff;border-bottom:1px solid #f1f3f4;font-size:13px;transition:background .1s}
.file-item:first-child{border-top:1px solid #f1f3f4}
.file-item:hover{background:#f8f9fa}
.fi-icon{font-size:14px;flex-shrink:0;color:#5f6368}
.fi-name{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#202124}
.fi-bytes{color:#80868b;font-size:12px;white-space:nowrap}
.fi-date{font-size:12px;color:#80868b;white-space:nowrap}
.fi-del{margin-left:4px;background:none;border:none;cursor:pointer;color:#c5c8ca;font-size:12px;padding:2px 4px;border-radius:3px;line-height:1;flex-shrink:0}
.fi-del:hover{background:#fce8e6;color:#d93025}
.analyze-box{background:#fff;border:1px solid #e8eaed;border-radius:8px;padding:20px 24px;display:flex;align-items:center;gap:24px}
.analyze-box-info{flex:1}
.analyze-box-info p{font-size:13px;color:#3c4043;line-height:1.65}
.analyze-box-info .ab-stats{display:flex;gap:28px;margin-top:14px}
.ab-stat{font-size:12px;color:#80868b}
.ab-stat strong{color:#202124;font-size:20px;font-weight:500;display:block;line-height:1.2;margin-bottom:1px;font-family:'游ゴシック Medium','游ゴシック','Yu Gothic Medium','Yu Gothic','Meiryo',sans-serif}

/* ═══ SCREEN 2: Overview ═══ */
.ov-layout{padding:24px 32px;display:flex;flex-direction:column;gap:20px;max-width:1280px;width:100%;margin:0 auto}
.stat-cards{display:flex;gap:16px;flex-wrap:wrap}
.sc{background:#fff;border:1px solid #e8eaed;border-radius:8px;padding:16px 20px;flex:1;min-width:130px}
.sc-l{font-size:12px;color:#5f6368;font-weight:400;margin-bottom:8px}
.sc-v{font-size:30px;font-weight:400;color:#202124;font-family:'游ゴシック Medium','游ゴシック','Yu Gothic Medium','Yu Gothic','Meiryo',sans-serif}
.sc-s{font-size:12px;color:#80868b;margin-top:4px}
.sec-title{font-size:14px;font-weight:500;color:#202124;margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;font-family:'游ゴシック Medium','游ゴシック','Yu Gothic Medium','Yu Gothic','Meiryo',sans-serif}
.cat-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}
.cat-card{background:#fff;border:1px solid #e8eaed;border-radius:8px;padding:14px 16px;cursor:pointer;transition:all .1s}
.cat-card:hover{border-color:#1b3a6b;box-shadow:0 1px 4px rgba(27,58,107,.15)}
.cat-name{font-size:13px;font-weight:500;margin-bottom:8px;color:#202124}
.cat-bar{background:#f1f3f4;border-radius:2px;height:4px;margin-bottom:6px}
.cat-fill{height:100%;border-radius:2px;transition:width .6s}
.cat-meta{font-size:12px;color:#80868b}
.freq-tbl{width:100%;border-collapse:collapse}
.freq-item{background:#fff;border-bottom:1px solid #f1f3f4;padding:11px 14px;
  cursor:pointer;transition:background .1s;display:flex;align-items:center;gap:14px}
.freq-item:hover{background:#f8f9fa}
.freq-item:first-child{border-top:1px solid #e8eaed}
.freq-item.approved{border-left:3px solid #2d5a9e}
.freq-item.pending{border-left:3px solid #7aa3d4}
.freq-rank{font-size:13px;color:#80868b;width:24px;text-align:right;flex-shrink:0}
.freq-main{flex:1;min-width:0}
.freq-q{font-size:13px;line-height:1.45;margin-bottom:3px;color:#202124}
.freq-meta{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.freq-bar-w{width:120px;flex-shrink:0}
.freq-bar-t{background:#f1f3f4;border-radius:2px;height:4px}
.freq-bar-f{height:100%;border-radius:2px;background:#1b3a6b;transition:width .5s}
.freq-cnt{font-size:12px;color:#80868b;text-align:right;margin-top:3px}

/* ═══ SCREEN 3: Review ═══ */
.rv-layout{display:flex;flex:1;overflow:hidden;height:calc(100vh - 54px)}
.rv-sidebar{width:256px;min-width:256px;background:#fff;border-right:1px solid #e8eaed;display:flex;flex-direction:column;overflow:hidden}
.rs-hd{padding:12px;border-bottom:1px solid #e8eaed;display:flex;flex-direction:column;gap:8px;background:#f8f9fa}
.rs-search{background:#fff;border:1px solid #dadce0;border-radius:24px;color:#202124;font-size:13px;padding:7px 14px;width:100%;font-family:inherit;transition:all .1s}
.rs-search:focus{outline:none;border-color:#1b3a6b;box-shadow:0 0 0 1px #1b3a6b}
.rs-list{flex:1;overflow-y:auto;background:#fff}
.rs-item{padding:10px 16px;border-bottom:1px solid #f1f3f4;cursor:pointer;transition:background .1s}
.rs-item:hover{background:#f8f9fa}.rs-item.active{background:#e8eef8}.rs-item.sel{background:#fff3cd}
.rs-item.approved{border-left:3px solid #2d5a9e}.rs-item.pending{border-left:3px solid #7aa3d4}
.rs-q{font-size:13px;line-height:1.45;margin-bottom:3px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;color:#202124}
.rs-m{font-size:11px;color:#80868b;display:flex;gap:5px}
.rv-main{flex:1;display:flex;flex-direction:column;overflow:hidden;background:#f8f9fa}
.rv-overview{flex:1;overflow-y:auto;display:flex;flex-direction:column}
.rv-top{padding:14px 20px;border-bottom:1px solid #e8eaed;background:#fff;display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-shrink:0}
.rt-q{font-size:15px;font-weight:500;line-height:1.5;flex:1;color:#202124;font-family:'游ゴシック Medium','游ゴシック','Yu Gothic Medium','Yu Gothic','Meiryo',sans-serif}
.rt-m{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px}
.rv-body{flex:1;display:flex;overflow:hidden}
.src-pane{width:300px;min-width:300px;border-right:1px solid #e8eaed;display:flex;flex-direction:column;overflow:hidden;background:#f8f9fa}
.pane-hd{padding:10px 16px;background:#f8f9fa;border-bottom:1px solid #e8eaed;font-size:12px;font-weight:500;color:#5f6368;flex-shrink:0}
.src-list{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px}
.src-conv{background:#fff;border:1px solid #e8eaed;border-radius:8px;overflow:hidden}
.src-ch{padding:8px 12px;background:#f8f9fa;font-size:11px;color:#80868b;border-bottom:1px solid #e8eaed;display:flex;justify-content:space-between}
.src-cb{padding:8px 12px;font-size:12px;line-height:1.6;max-height:400px;overflow-y:auto;color:#3c4043}
.src-block{white-space:pre-wrap;padding:8px 0;border-bottom:1px solid #f1f3f4}
.src-block:last-child{border-bottom:none}
.ans-pane{flex:1;display:flex;flex-direction:column;overflow:hidden;background:#f8f9fa}
.ans-content{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px}
.ac{background:#fff;border:1px solid #e8eaed;border-radius:8px;overflow:hidden}
.ac.rec{border-top:3px solid #2d5a9e}.ac.warn{border-top:3px solid #7aa3d4}.ac.final{border-top:3px solid #1b3a6b}
.ac-h{padding:10px 14px;background:#f8f9fa;border-bottom:1px solid #e8eaed;font-size:12px;font-weight:500;color:#5f6368}
.ac.rec .ac-h{color:#1b3a6b}.ac.warn .ac-h{color:#1b3a6b}.ac.final .ac-h{color:#1b3a6b}
.ac-b{padding:14px;font-size:13px;line-height:1.8;white-space:pre-wrap;color:#3c4043}
.ans-acts{padding:10px 16px;border-top:1px solid #e8eaed;display:flex;gap:8px;flex-wrap:wrap;background:#fff;flex-shrink:0}
.edit-panel{display:none;padding:12px 16px;background:#fff;border-top:1px solid #e8eaed;flex-shrink:0}
.edit-panel.show{display:block}
.edit-panel textarea{min-height:90px;margin-bottom:8px}
.ep-btns{display:flex;gap:8px}
.chat-panel{display:none;border-top:1px solid #e8eaed;background:#fff;flex-direction:column;flex-shrink:0;max-height:300px}
.chat-panel.show{display:flex}
.cp-hd{padding:10px 16px;background:#f8f9fa;border-bottom:1px solid #e8eaed;font-size:12px;font-weight:500;color:#5f6368;display:flex;justify-content:space-between;align-items:center}
.cp-msgs{flex:1;overflow-y:auto;padding:12px 16px;display:flex;flex-direction:column;gap:8px}
.msg{padding:8px 12px;border-radius:18px;font-size:13px;line-height:1.65;max-width:85%}
.msg-user{background:#1b3a6b;color:#fff;align-self:flex-end;border-radius:18px 18px 4px 18px}
.msg-ai{background:#f1f3f4;color:#202124;align-self:flex-start;white-space:pre-wrap;border-radius:18px 18px 18px 4px}
.cp-adopt{padding:6px 16px;background:#f8f9fa;border-top:1px solid #e8eaed;display:none;align-items:center;gap:8px;flex-shrink:0}
.cp-adopt.show{display:flex}
.cp-adopt-prev{flex:1;font-size:12px;color:#5f6368;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cp-row{display:flex;gap:8px;padding:8px 16px;border-top:1px solid #e8eaed;flex-shrink:0;background:#fff;align-items:center}
.cp-input{flex:1;background:#f1f3f4;border:1px solid transparent;border-radius:24px;color:#202124;font-size:13px;padding:8px 16px;font-family:inherit;transition:all .1s}
.cp-input:focus{outline:none;border-color:#1b3a6b;background:#fff}

/* ═══ SCREEN 4: Workflow ═══ */
.wf-layout{padding:24px 32px;display:flex;flex-direction:column;gap:20px;max-width:1280px;width:100%;margin:0 auto}
.wf-top{display:flex;gap:16px;flex-wrap:wrap}
.wf-kpi{background:#fff;border:1px solid #e8eaed;border-radius:8px;padding:16px 20px;flex:1;min-width:130px;display:flex;flex-direction:column;gap:4px}
.wk-l{font-size:12px;color:#5f6368}
.wk-v{font-size:28px;font-weight:400;color:#202124;font-family:'游ゴシック Medium','游ゴシック','Yu Gothic Medium','Yu Gothic','Meiryo',sans-serif}
.wk-s{font-size:12px;color:#80868b}

/* Flowchart */
.flow-wrap{background:#f8f9fa;border:1px solid #e8eaed;border-radius:8px;padding:28px 20px;overflow-x:auto}
.flow-col{display:flex;flex-direction:column;align-items:center;min-width:580px}
.fc{background:#fff;border:1px solid #e8eaed;border-radius:8px;padding:12px 24px;text-align:center;min-width:180px;box-shadow:0 1px 3px rgba(0,0,0,.06)}
.fc.blue{border-top:3px solid #1b3a6b}.fc.purple{border-top:3px solid #2d5a9e}
.fc.green{border-top:3px solid #2d5a9e}.fc.amber{border-top:3px solid #3a6bbf}
.fc.teal{border-top:3px solid #1b3a6b}
.fc.clickable{cursor:pointer;transition:box-shadow .15s,transform .1s}
.fc.clickable:hover{box-shadow:0 3px 10px rgba(0,0,0,.1);transform:translateY(-1px)}
.fc-label{font-size:11px;font-weight:600;color:#5f6368;margin-bottom:4px;letter-spacing:.2px;text-transform:uppercase}
.fc-count{font-size:26px;font-weight:400;color:#202124;line-height:1.2;font-family:'游ゴシック Medium','游ゴシック','Yu Gothic Medium','Yu Gothic','Meiryo',sans-serif}
.fc-sub{font-size:11px;color:#9aa0a6;margin-top:3px}
.flow-line{width:2px;height:22px;background:#dadce0;margin:0 auto}
.flow-split-wrap{display:flex;width:100%;justify-content:center;align-items:flex-start;gap:12px}
.flow-branch{display:flex;flex-direction:column;align-items:center;flex:1}
.flow-cats{display:flex;gap:10px;width:100%;justify-content:center}
.fcc{flex:1;min-width:130px;max-width:210px;background:#fff;border:1px solid #e8eaed;border-radius:8px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.05)}
.fcc-hd{padding:10px 12px;cursor:pointer;border-bottom:1px solid #e8eaed;transition:background .1s}
.fcc-hd:hover{background:#f8f9fa}
.fcc-name{font-size:12px;font-weight:600;margin-bottom:2px}
.fcc-meta{font-size:10px;color:#9aa0a6}
.fcc-faqs{max-height:190px;overflow-y:auto}
.fcc-faq{display:flex;align-items:center;gap:6px;padding:6px 10px;cursor:pointer;border-top:1px solid #f1f3f4;font-size:11px;color:#3c4043;transition:background .1s}
.fcc-faq:hover{background:#e8eef8}
.fcc-dot{width:6px;height:6px;border-radius:50%;flex-shrink:0}
.fcc-q{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fcc-arr{color:#1b3a6b;font-size:10px;flex-shrink:0;opacity:0;transition:opacity .1s}
.fcc-faq:hover .fcc-arr{opacity:1}

/* Coverage donut */
.coverage-row{display:flex;gap:20px;align-items:flex-start}
.donut-wrap{position:relative;width:120px;height:120px;flex-shrink:0}
.donut-svg{width:120px;height:120px}
.donut-center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}
.donut-pct{font-size:22px;font-weight:400;color:#1b3a6b;font-family:'游ゴシック Medium','游ゴシック','Yu Gothic Medium','Yu Gothic','Meiryo',sans-serif}
.donut-lbl{font-size:11px;color:#80868b}
.legend-list{display:flex;flex-direction:column;gap:8px;padding-top:4px}
.legend-item{display:flex;align-items:center;gap:8px;font-size:13px;color:#3c4043}
.legend-dot{width:8px;height:8px;border-radius:50%;flex-shrink:0}

::-webkit-scrollbar{width:6px;height:6px}
::-webkit-scrollbar-track{background:transparent}
::-webkit-scrollbar-thumb{background:#dadce0;border-radius:3px}
::-webkit-scrollbar-thumb:hover{background:#bdc1c6}
</style>
</head>
<body>

<nav>
  <div class="nav-brand">FAQ Studio</div>
  <div class="nav-steps">
    <div class="ns active" id="tab0" onclick="goto(0)">データ取り込み</div>
    <div class="ns" id="tab1" onclick="goto(1)">FAQ 管理</div>
    <div class="ns" id="tab2" onclick="goto(2)">ワークフロー</div>
  </div>
</nav>
<div class="progress-strip"><div class="progress-fill" id="pFill" style="width:0%"></div></div>

<div class="lov" id="lov"><div class="spin" style="width:34px;height:34px"></div><div class="lmsg" id="lmsg">処理中...</div></div>

<!-- ══════════════════════════════════════════
     EXCEL COLUMN MAP MODAL
══════════════════════════════════════════ -->
<div class="modal-bg" id="xlModal">
  <div class="modal">
    <div class="modal-head">
      <span>📊 Excel 列マッピング</span>
      <button class="btn bgh" style="padding:4px 10px;font-size:12px" onclick="closeXlModal()">✕</button>
    </div>
    <div class="modal-body">
      <div style="font-size:13px;color:#94a3b8" id="xlInfo"></div>
      <div class="col-map-grid">
        <div class="col-map-item">
          <label>❓ 質問・問い合わせ内容の列 <span style="color:#1b3a6b">*必須</span></label>
          <select id="xlQ"></select>
        </div>
        <div class="col-map-item">
          <label>💬 オペレーター回答の列</label>
          <select id="xlA"></select>
        </div>
        <div class="col-map-item">
          <label>🏷 カテゴリの列</label>
          <select id="xlCat"></select>
        </div>
        <div class="col-map-item" style="display:flex;align-items:flex-end">
          <div style="font-size:12px;color:#475569;line-height:1.6">
            ※ 回答列・カテゴリ列は省略可。<br>質問列だけでもFAQ抽出できます。
          </div>
        </div>
      </div>
      <div>
        <div style="font-size:12px;font-weight:600;color:#64748b;margin-bottom:8px">データプレビュー（先頭5行）</div>
        <div class="preview-tbl-wrap"><table class="preview-tbl" id="xlPreviewTbl"></table></div>
      </div>
    </div>
    <div class="modal-foot">
      <button class="btn bgh" onclick="closeXlModal()">キャンセル</button>
      <button class="btn bg" onclick="confirmXlIngest()">✓ この設定で取り込む</button>
    </div>
  </div>
</div>

<!-- ══════════════════════════════════════════
     VIEW 0: データ取り込み
══════════════════════════════════════════ -->
<div class="view active" id="view0">
  <div class="ig-layout">
    <div>
      <div class="ig-page-title">データ取り込み</div>
      <div class="ig-page-sub">Excel・CSV ファイルをアップロードして FAQ を自動生成します</div>
    </div>

    <!-- Upload zone -->
    <div class="card">
      <div class="ch">📊 Excel / CSV アップロード
        <span style="color:#475569;font-weight:400;margin-left:6px">.xlsx / .xls / .csv 対応・列マッピング自動検出</span>
      </div>
      <div class="cb">
        <div class="upload-zone" id="uzXl">
          <input type="file" id="fiXl" accept=".xlsx,.xls,.csv" onchange="handleExcelFile(this.files[0])">
          <div class="uz-icon">📊</div>
          <div style="font-size:15px;font-weight:600;color:#e2e8f0">ファイルをドラッグ＆ドロップ</div>
          <div style="font-size:13px;color:#94a3b8;margin-top:4px">または クリックして選択</div>
          <div class="uz-hint">.xlsx / .xls / .csv — 質問列・回答列・カテゴリ列を自動で検出します</div>
        </div>
      </div>
    </div>

    <!-- Analyze button -->
    <div class="analyze-box">
      <div class="analyze-box-info">
        <p>ファイルを取り込んだら <strong style="color:#fff">分析を実行</strong> してください。<br>Claude が FAQ を自動抽出し、仮回答を生成します。</p>
        <div class="ab-stats">
          <div class="ab-stat"><strong id="stTs">—</strong>取り込み済み</div>
          <div class="ab-stat"><strong id="stFq">—</strong>抽出 FAQ</div>
          <div class="ab-stat"><strong id="stAp">—</strong>確定済み回答</div>
        </div>
      </div>
      <button class="btn bg lg" id="anlBtn" onclick="runAnalyze()" style="padding:14px 28px;font-size:15px;flex-shrink:0">✨ 分析を実行</button>
    </div>

    <!-- History -->
    <div class="card">
      <div class="ch">📁 分析履歴
        <span style="color:#475569;font-weight:400;margin-left:6px">取り込み済みファイル一覧</span>
      </div>
      <div class="cb" style="display:flex;flex-direction:column;gap:7px" id="fileList">
        <div style="font-size:12px;color:#475569;padding:8px 0">まだファイルが取り込まれていません</div>
      </div>
    </div>

  </div>
</div>

<!-- ══════════════════════════════════════════
     VIEW 1: FAQ 管理（一覧 + レビュー統合）
══════════════════════════════════════════ -->
<div class="view" id="view1">
  <div class="rv-layout">
    <div class="rv-sidebar">
      <div class="rs-hd">
        <input class="rs-search" placeholder="FAQを検索..." oninput="filterSb(this.value)">
        <div style="display:flex;align-items:center;gap:8px">
          <label style="display:flex;align-items:center;gap:4px;font-size:12px;color:#5f6368;cursor:pointer;user-select:none">
            <input type="checkbox" id="chkAll" onchange="toggleSelectAll(this.checked)" style="cursor:pointer">全選択
          </label>
          <span style="font-size:10px;color:#475569;flex:1" id="sbCount"></span>
          <button class="btn" id="btnBulkDel" style="display:none;padding:3px 10px;font-size:11px;background:#fce8e6;color:#d93025;border-color:#f5c6c2" onclick="bulkDeleteFaqs()">🗑 削除</button>
        </div>
      </div>
      <div class="rs-list" id="sbList"></div>
    </div>
    <div class="rv-main" id="rvMain">
      <div class="rv-overview" id="rvOverview">
        <div class="stat-cards" id="ovStats" style="padding:20px 24px 0"></div>
        <div style="padding:16px 24px">
          <div class="sec-title">📂 カテゴリ別</div>
          <div class="cat-grid" id="ovCats"></div>
        </div>
        <div style="padding:0 24px 24px">
          <div class="sec-title">🔥 頻度ランキング</div>
          <div id="ovFreq"></div>
        </div>
      </div>
      <div id="rvDetail" style="display:none;flex:1;overflow:hidden;flex-direction:column"></div>
    </div>
  </div>
</div>

<!-- ══════════════════════════════════════════
     VIEW 2: ワークフロー可視化
══════════════════════════════════════════ -->
<div class="view" id="view2">
  <div class="wf-layout">
    <div class="wf-top" id="wfKpis"></div>
    <div style="display:flex;gap:18px;flex-wrap:wrap">
      <!-- Flowchart -->
      <div style="flex:1;min-width:300px">
        <div class="sec-title">🔄 問い合わせ処理フロー</div>
        <div class="flow-wrap" id="flowChart"></div>
      </div>
      <!-- Coverage -->
      <div style="width:260px;display:flex;flex-direction:column;gap:14px">
        <div class="sec-title">✅ FAQ カバレッジ</div>
        <div class="card">
          <div class="cb" style="display:flex;align-items:center;gap:20px" id="coverageCard"></div>
        </div>
        <div class="card">
          <div class="ch">📈 カテゴリ別 確定率</div>
          <div class="cb" id="catRates"></div>
        </div>
      </div>
    </div>
    <!-- FAQ list in workflow context -->
    <div class="sec-title">📋 未確定FAQ一覧（優先対応推奨）</div>
    <div id="wfPending"></div>
  </div>
</div>

<div class="toast" id="toast"></div>

<script>
// ════════════════ STATE ════════════════
let faqs=[], transcripts=[], curFaq=null, chatHist=[], lastAi='', xlFile=null, xlData=null;

// ════════════════ NAV ════════════════
function goto(n){
  document.querySelectorAll('.view').forEach((v,i)=>v.classList.toggle('active',i===n));
  document.querySelectorAll('.ns').forEach((t,i)=>{t.classList.remove('active');if(i===n)t.classList.add('active')});
  if(n===1){renderOverview();renderSb();}
  if(n===2) renderWorkflow();
}

// ════════════════ LOADING / TOAST ════════════════
const LOV=document.getElementById('lov'), LMSG=document.getElementById('lmsg');
function showL(m='処理中...'){LMSG.textContent=m;LOV.classList.add('show')}
function hideL(){LOV.classList.remove('show')}
function toast(m,t='ok'){const el=document.getElementById('toast');el.textContent=m;el.className='toast show '+t;setTimeout(()=>el.className='toast',2500)}

// ════════════════ DATA ════════════════
async function loadAll(){
  const [s,f,t]=await Promise.all([
    fetch('/api/stats').then(r=>r.json()),
    fetch('/api/faqs').then(r=>r.json()),
    fetch('/api/transcripts').then(r=>r.json()),
  ]);
  faqs=f; transcripts=t;
  document.getElementById('stTs').textContent=s.transcripts;
  document.getElementById('stFq').textContent=s.total;
  document.getElementById('stAp').textContent=s.approved;
  const pct=s.total?(s.approved/s.total*100):0;
  document.getElementById('pFill').style.width=pct+'%';
  renderFileList();
  if(t.length>0) document.getElementById('tab0').classList.add('done');
  if(f.length>0) document.getElementById('tab1').classList.add('done');
  loadOverview();
}

function renderFileList(){
  const el=document.getElementById('fileList');
  if(!transcripts.length){el.innerHTML='<div style="font-size:12px;color:#475569;padding:8px 0">まだファイルが取り込まれていません</div>';return}
  const ext=f=>{const m=f.match(/\.(\w+)$/);return m?m[1].toUpperCase():'FILE'};
  const extCol=e=>({XLSX:'#2d5a9e',XLS:'#2d5a9e',CSV:'#1b3a6b',TXT:'#1b3a6b'}[e]||'#94a3b8');
  const fmtDate=s=>{if(!s)return'';try{const d=new Date(s);return`${d.getFullYear()}/${String(d.getMonth()+1).padStart(2,'0')}/${String(d.getDate()).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`}catch{return''}};
  el.innerHTML=transcripts.map((t,i)=>{
    const e=ext(t.source_file),col=extCol(e),chars=t.content.length;
    return `<div class="file-item">
      <span class="fi-icon">📄</span>
      <span class="fi-name">${esc(t.source_file)}</span>
      <span class="fi-bytes" style="background:${col}22;color:${col}">${e}</span>
      <span class="fi-bytes">${chars.toLocaleString()}字</span>
      <span class="fi-date">${fmtDate(t.created_at)}</span>
      <button class="fi-del" onclick="deleteTranscript('${t.id}','${esc(t.source_file)}')" title="削除">✕</button>
    </div>`;
  }).join('');
}

async function deleteTranscript(id, name){
  if(!confirm(`「${name}」を削除しますか？\n紐づいているFAQも合わせて削除されます。`)) return;
  const r=await fetch('/api/transcripts/'+id,{method:'DELETE'});
  const d=await r.json();
  toast(d.deleted_faqs>0?`削除しました（FAQ ${d.deleted_faqs}件も削除）`:'削除しました','ok');
  await loadAll();
}

// ════════════════ INGEST: Excel modal ════════════════
async function handleExcelFile(file){
  if(!file) return;
  xlFile=file;
  showL('列を読み込み中...');
  const fd=new FormData(); fd.append('file',file);
  const res=await fetch('/api/preview-excel',{method:'POST',body:fd});
  if(!res.ok){hideL();toast('ファイルの読み込みに失敗しました','err');return}
  xlData=await res.json();
  hideL();
  openXlModal(xlData);
}
const uzXl=document.getElementById('uzXl');
uzXl.addEventListener('dragover',e=>{e.preventDefault();uzXl.classList.add('drag')});
uzXl.addEventListener('dragleave',()=>uzXl.classList.remove('drag'));
uzXl.addEventListener('drop',e=>{e.preventDefault();uzXl.classList.remove('drag');handleExcelFile(e.dataTransfer.files[0])});
document.getElementById('fiXl').onchange=e=>handleExcelFile(e.target.files[0]);

function openXlModal(data){
  document.getElementById('xlInfo').textContent=`ファイル: ${data.filename}　全 ${data.rows} 行　${data.columns.length} 列を検出しました`;
  const none='<option value="">（使用しない）</option>';
  ['xlQ','xlA','xlCat'].forEach(id=>{
    const sel=document.getElementById(id);
    sel.innerHTML=none+data.columns.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('');
  });
  if(data.auto_map.question) document.getElementById('xlQ').value=data.auto_map.question;
  if(data.auto_map.answer)   document.getElementById('xlA').value=data.auto_map.answer;
  if(data.auto_map.category) document.getElementById('xlCat').value=data.auto_map.category;
  // Preview table
  const qv=document.getElementById('xlQ').value, av=document.getElementById('xlA').value, cv=document.getElementById('xlCat').value;
  renderPreviewTbl(data.columns, data.samples, {question:qv,answer:av,category:cv});
  ['xlQ','xlA','xlCat'].forEach(id=>document.getElementById(id).onchange=()=>{
    renderPreviewTbl(data.columns,data.samples,{question:document.getElementById('xlQ').value,answer:document.getElementById('xlA').value,category:document.getElementById('xlCat').value});
  });
  document.getElementById('xlModal').classList.add('show');
}
function renderPreviewTbl(cols,samples,map){
  const hl=new Set(Object.values(map).filter(Boolean));
  const th=cols.map(c=>`<th class="${hl.has(c)?'thl':''}">${esc(c)}</th>`).join('');
  const rows=samples.map(r=>`<tr>${cols.map(c=>`<td>${esc(String(r[c]||''))}</td>`).join('')}</tr>`).join('');
  document.getElementById('xlPreviewTbl').innerHTML=`<thead><tr>${th}</tr></thead><tbody>${rows}</tbody>`;
}
function closeXlModal(){document.getElementById('xlModal').classList.remove('show')}
async function confirmXlIngest(){
  const q=document.getElementById('xlQ').value;
  if(!q){toast('質問列を選択してください','err');return}
  closeXlModal();
  showL(`Excelを取り込み中: ${xlFile.name}`);
  const fd=new FormData();
  fd.append('file',xlFile);
  fd.append('question_col',q);
  fd.append('answer_col',document.getElementById('xlA').value);
  fd.append('category_col',document.getElementById('xlCat').value);
  const res=await fetch('/api/ingest-excel',{method:'POST',body:fd});
  const d=await res.json();
  hideL(); await loadAll();
  toast(`✓ Excel ${d.rows}行を取り込みました`,'ok');
  // reset file input
  document.getElementById('fiXl').value='';
}

// ════════════════ ANALYZE ════════════════
async function runAnalyze(){
  if(!transcripts.length){toast('先にログを取り込んでください','err');return}
  showL('Claude がFAQを抽出中... しばらくお待ちください');
  document.getElementById('anlBtn').disabled=true;
  try{
    const r=await fetch('/api/analyze',{method:'POST'});
    const d=await r.json();
    await loadAll();
    toast(`✓ FAQ ${d.faqs}件・回答 ${d.answers}件を生成しました`,'ok');
    goto(1);
  }catch(e){toast('エラーが発生しました','err')}
  finally{hideL();document.getElementById('anlBtn').disabled=false}
}

// ════════════════ OVERVIEW ════════════════
const CAT_COL={'料金':'#1b3a6b','手続き':'#2d5a9e','障害':'#1b3a6b','アカウント':'#3a6bbf','その他':'#5a7aa0'};
function cc(cat){for(const[k,v]of Object.entries(CAT_COL))if(cat.includes(k))return v;return '#5a7aa0'}
function renderOverview(){
  const total=faqs.length, apv=faqs.filter(f=>f.status==='approved').length, mf=Math.max(...faqs.map(f=>f.frequency),1);
  document.getElementById('ovStats').innerHTML=`
    <div class="sc"><div class="sc-l">FAQ 総数</div><div class="sc-v" style="color:#1b3a6b">${total}</div><div class="sc-s">抽出済み質問カテゴリ</div></div>
    <div class="sc"><div class="sc-l">確定済み</div><div class="sc-v" style="color:#2d5a9e">${apv}</div><div class="sc-s">レビュー完了</div></div>
    <div class="sc"><div class="sc-l">未確定</div><div class="sc-v" style="color:#7aa3d4">${total-apv}</div><div class="sc-s">レビュー待ち</div></div>
    <div class="sc"><div class="sc-l">最大出現</div><div class="sc-v" style="color:#1b3a6b">${mf}</div><div class="sc-s">件のログに登場</div></div>`;
  const cats={};
  faqs.forEach(f=>{cats[f.category]=(cats[f.category]||0)+f.frequency});
  const mc=Math.max(...Object.values(cats),1);
  document.getElementById('ovCats').innerHTML=Object.entries(cats).sort((a,b)=>b[1]-a[1]).map(([c,n])=>{
    const col=cc(c),pct=Math.round(n/mc*100);
    return `<div class="cat-card" onclick="filterGoto('${esc(c)}')">
      <div class="cat-name" style="color:${col}">${esc(c)}</div>
      <div class="cat-bar"><div class="cat-fill" style="width:${pct}%;background:${col}"></div></div>
      <div class="cat-meta">${n}件のログに登場</div></div>`;
  }).join('');
  const sorted=[...faqs].sort((a,b)=>b.frequency-a.frequency);
  document.getElementById('ovFreq').innerHTML=sorted.map((f,i)=>{
    const pct=Math.round(f.frequency/mf*100),ans=f.answer,conf=ans?Math.round((ans.confidence||0)*100):null;
    return `<div class="freq-item ${f.status}" onclick="openRv('${f.id}')">
      <div class="freq-rank">${i+1}</div>
      <div class="freq-main">
        <div class="freq-q">${esc(f.question)}</div>
        <div class="freq-meta">
          <span class="badge b-cat">${esc(f.category)}</span>
          <span class="badge ${f.status==='approved'?'b-ok':'b-ng'}">${f.status==='approved'?'✓ 確定':'未確定'}</span>
          ${conf!==null?`<span class="badge b-conf">信頼度 ${conf}%</span>`:''}
        </div>
      </div>
      <div class="freq-bar-w">
        <div class="freq-bar-t"><div class="freq-bar-f" style="width:${pct}%"></div></div>
        <div class="freq-cnt">${f.frequency}回</div>
      </div></div>`;
  }).join('');
}
function filterGoto(cat){goto(1);setTimeout(()=>filterSb(cat),80)}
function openRv(id){goto(1);setTimeout(()=>selectFaq(id),80)}

// ════════════════ REVIEW SIDEBAR ════════════════
let selectedIds=new Set();
function renderSb(filter=''){
  const list=filter?faqs.filter(f=>f.question.includes(filter)||f.category.includes(filter)):faqs;
  document.getElementById('sbCount').textContent=`${list.length}/${faqs.length}件`;
  document.getElementById('sbList').innerHTML=list.map((f,i)=>`
    <div class="rs-item ${f.status} ${f.id===curFaq?.id?'active':''} ${selectedIds.has(f.id)?'sel':''}" onclick="selectFaq('${f.id}')">
      <div style="display:flex;align-items:flex-start;gap:6px">
        <input type="checkbox" class="sb-chk" ${selectedIds.has(f.id)?'checked':''} onclick="event.stopPropagation();toggleSelect('${f.id}',this.checked)" style="margin-top:2px;cursor:pointer;flex-shrink:0">
        <div style="flex:1;min-width:0">
          <div class="rs-q">${i+1}. ${esc(f.question)}</div>
          <div class="rs-m">
            <span>${esc(f.category)}</span><span>出現${f.frequency}回</span><span>${f.status==='approved'?'✓確定':'未確定'}</span>
            <button class="fi-del" style="margin-left:auto" onclick="event.stopPropagation();deleteFaq('${f.id}')" title="削除">✕</button>
          </div>
        </div>
      </div>
    </div>`).join('');
  updateBulkBar();
}
function toggleSelect(id, checked){
  checked ? selectedIds.add(id) : selectedIds.delete(id);
  updateBulkBar();
  // チェックボックスの見た目だけ更新（再描画なし）
  document.querySelectorAll('.rs-item').forEach(el=>{
    const chk=el.querySelector('.sb-chk');
    if(!chk) return;
    const onclick=chk.getAttribute('onclick')||'';
    const m=onclick.match(/'([^']+)'/);
    if(m) el.classList.toggle('sel', selectedIds.has(m[1]));
  });
}
function toggleSelectAll(checked){
  const list=getCurrentList();
  list.forEach(f=> checked ? selectedIds.add(f.id) : selectedIds.delete(f.id));
  renderSb(document.querySelector('.rs-search')?.value||'');
}
function updateBulkBar(){
  const n=selectedIds.size;
  const btn=document.getElementById('btnBulkDel');
  const chkAll=document.getElementById('chkAll');
  if(btn) btn.style.display=n>0?'':'none';
  if(btn && n>0) btn.textContent=`🗑 削除（${n}件）`;
  const list=getCurrentList();
  if(chkAll) chkAll.checked=list.length>0&&list.every(f=>selectedIds.has(f.id));
}
function getCurrentList(){
  const v=document.querySelector('.rs-search')?.value||'';
  return v?faqs.filter(f=>f.question.includes(v)||f.category.includes(v)):faqs;
}
async function bulkDeleteFaqs(){
  if(!selectedIds.size) return;
  if(!confirm(`選択した${selectedIds.size}件のFAQを削除しますか？`)) return;
  const ids=[...selectedIds];
  await fetch('/api/faqs/bulk-delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})});
  selectedIds.clear();
  toast(`${ids.length}件のFAQを削除しました`,'ok');
  if(curFaq && ids.includes(curFaq.id)) curFaq=null;
  await loadAll();
  if(faqs.length>0) selectFaq(faqs[0].id);
  else showRvOverview();
}
function filterSb(v){const el=document.querySelector('.rs-search');if(el)el.value=v;renderSb(v)}

// ════════════════ REVIEW MAIN ════════════════
async function selectFaq(id){
  chatHist=[];lastAi='';
  const [f,src]=await Promise.all([
    fetch('/api/faqs/'+id).then(r=>r.json()),
    fetch('/api/faqs/'+id+'/sources').then(r=>r.json()),
  ]);
  curFaq=f;
  renderSb(document.querySelector('.rs-search')?.value||'');
  renderRvMain(f,src);
}
function showRvOverview(){
  document.getElementById('rvOverview').style.display='';
  document.getElementById('rvDetail').style.display='none';
}
function showRvDetail(){
  document.getElementById('rvOverview').style.display='none';
  const d=document.getElementById('rvDetail');
  d.style.display='flex';
}
function renderRvMain(faq,sources){
  showRvDetail();
  const ans=faq.answer, rec=ans?.recommended||'from_general', idx=faqs.findIndex(f=>f.id===faq.id)+1;
  document.getElementById('rvDetail').innerHTML=`
    <div class="rv-top">
      <div>
        <div class="rt-q">${esc(faq.question)}</div>
        <div class="rt-m">
          <span class="badge b-cat">${esc(faq.category)}</span>
          <span class="badge ${faq.status==='approved'?'b-ok':'b-ng'}">${faq.status==='approved'?'✓ 確定':'未確定'}</span>
          <span style="font-size:11px;color:#475569">${idx}/${faqs.length}件 ・ 出現${faq.frequency}回</span>
        </div>
      </div>
      <div style="display:flex;gap:7px">
        <button class="btn bgh" style="padding:5px 11px;font-size:12px" onclick="showRvOverview();curFaq=null;renderSb(document.querySelector('.rs-search')?.value||'')">≡ 概要</button>
        <button class="btn bgh" style="padding:5px 11px;font-size:12px" onclick="prevFaq()">← 前</button>
        <button class="btn bgh" style="padding:5px 11px;font-size:12px" onclick="nextFaq()">次 →</button>
      </div>
    </div>
    <div class="rv-body">
      <div class="src-pane">
        <div class="pane-hd">📞 元の会話ログ（${sources.length}件）</div>
        <div class="src-list">
          ${sources.length?sources.map((s,i)=>{
            const blocks=s.content.split(/\n\n(?=\[会話\s*\d+\])/).filter(b=>b.trim());
            const cnt=s.matched_count||blocks.length;
            const preview=blocks.map(b=>`<div class="src-block">${esc(b.trim())}</div>`).join('');
            return `<div class="src-conv">
              <div class="src-ch"><span>${esc(s.source_file)}</span><span style="color:#1b3a6b;font-weight:500">${cnt}件の関連会話</span></div>
              <div class="src-cb">${preview}</div>
            </div>`;
          }).join(''):'<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#334155;font-size:12px">元データなし</div>'}
        </div>
      </div>
      <div class="ans-pane">
        <div class="ans-content" id="ansContent">
          ${ans?`
            <div class="ac ${rec==='from_operator'?'rec':''}" id="ac-op">
              <div class="ac-h">
                <span>A案：オペレーター実績ベース ${rec==='from_operator'?'<span style="color:#2d5a9e">★推奨</span>':''}</span>
                <button class="btn bgh" style="padding:2px 8px;font-size:11px" onclick="editDraft('from_operator')">✏ 編集</button>
              </div>
              <div class="ac-b" id="ac-b-op">${esc(ans.from_operator||'（データなし）')}</div>
              <div id="ac-edit-op" style="display:none">
                <textarea id="ac-ta-op" rows="5" style="width:100%;padding:8px;font-size:13px;font-family:inherit;border:1px solid #dadce0;border-radius:4px;resize:vertical;line-height:1.6">${esc(ans.from_operator||'')}</textarea>
                <div style="display:flex;gap:8px;margin-top:8px">
                  <button class="btn bp" onclick="saveDraft('from_operator')">保存</button>
                  <button class="btn bgh" onclick="cancelEditDraft('from_operator')">キャンセル</button>
                </div>
              </div>
            </div>
            <div class="ac ${rec==='from_general'?'rec':''}" id="ac-gen">
              <div class="ac-h">
                <span>B案：一般論ベース ${rec==='from_general'?'<span style="color:#2d5a9e">★推奨</span>':''}</span>
                <button class="btn bgh" style="padding:2px 8px;font-size:11px" onclick="editDraft('from_general')">✏ 編集</button>
              </div>
              <div class="ac-b" id="ac-b-gen">${esc(ans.from_general||'（データなし）')}</div>
              <div id="ac-edit-gen" style="display:none">
                <textarea id="ac-ta-gen" rows="5" style="width:100%;padding:8px;font-size:13px;font-family:inherit;border:1px solid #dadce0;border-radius:4px;resize:vertical;line-height:1.6">${esc(ans.from_general||'')}</textarea>
                <div style="display:flex;gap:8px;margin-top:8px">
                  <button class="btn bp" onclick="saveDraft('from_general')">保存</button>
                  <button class="btn bgh" onclick="cancelEditDraft('from_general')">キャンセル</button>
                </div>
              </div>
            </div>
            ${ans.requires_review?`<div class="ac warn"><div class="ac-h">⚠ 要確認メモ</div><div class="ac-b">${esc(ans.review_notes||'')}</div></div>`:''}
            <div class="ac final" id="ac-fin">
              <div class="ac-h">
                <span>✅ 確定済み回答 ${ans.final_answer?'<span style="color:#2d5a9e">●</span>':'<span style="color:#9aa0a6">（未確定）</span>'}</span>
                <button class="btn bgh" style="padding:2px 8px;font-size:11px" onclick="editDraft('final_answer')">✏ 編集</button>
              </div>
              <div class="ac-b" id="ac-b-fin">${ans.final_answer?esc(ans.final_answer):'<span style="color:#9aa0a6;font-style:italic">A案またはB案を採用するか、直接入力してください</span>'}</div>
              <div id="ac-edit-fin" style="display:none">
                <textarea id="ac-ta-fin" rows="5" style="width:100%;padding:8px;font-size:13px;font-family:inherit;border:1px solid #dadce0;border-radius:4px;resize:vertical;line-height:1.6">${esc(ans.final_answer||'')}</textarea>
                <div style="display:flex;gap:8px;margin-top:8px">
                  <button class="btn bp" onclick="saveDraft('final_answer')">保存して確定</button>
                  <button class="btn bgh" onclick="cancelEditDraft('final_answer')">キャンセル</button>
                </div>
              </div>
            </div>
          `:'<div style="color:#475569;font-size:13px">回答データがありません</div>'}
        </div>
        <div class="ans-acts">
          <button class="btn bp" onclick="approve('from_operator')">A案を採用</button>
          <button class="btn bg" onclick="approve('from_general')">B案を採用</button>
          <button class="btn bv" onclick="togChat()">💬 AIに相談</button>
          <button class="btn bgh" onclick="skipFaq()">スキップ</button>
          <button class="btn" style="background:#fce8e6;color:#d93025;border-color:#f5c6c2;margin-left:auto" onclick="deleteFaq('${faq.id}')">🗑 削除</button>
        </div>
        <div class="chat-panel" id="cpanel">
          <div class="cp-hd"><span>💬 AIアシスタント</span><button class="btn bgh" style="padding:3px 8px;font-size:10px" onclick="togChat()">閉じる</button></div>
          <div class="cp-msgs" id="cpmsgs">
            <div class="msg msg-ai">修正指示や質問を入力してください。例：「もっと短く」「敬語を統一」「料金の数字を追加して」</div>
          </div>
          <div class="cp-adopt" id="cpadopt">
            <div class="cp-adopt-prev" id="cpadoptprev"></div>
            <button class="btn bg" style="padding:5px 10px;font-size:11px" onclick="adoptAI()">この回答を採用</button>
          </div>
          <div class="cp-row">
            <input class="cp-input" id="cpinput" placeholder="修正指示を入力..." onkeydown="if(event.key==='Enter')sendChat()">
            <button class="btn bv" style="padding:6px 12px;font-size:12px" onclick="sendChat()">送信</button>
          </div>
        </div>
      </div>
    </div>`;
}
async function approve(type){
  await fetch('/api/faqs/'+curFaq.id+'/approve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({answer_type:type})});
  toast('✓ 採用しました','ok');
  await loadAll();
  const r=await fetch('/api/faqs/'+curFaq.id);curFaq=await r.json();
  renderSb(document.querySelector('.rs-search')?.value||'');
  const src=await fetch('/api/faqs/'+curFaq.id+'/sources').then(r=>r.json());
  renderRvMain(curFaq,src);
  setTimeout(nextFaq,500);
}
async function skipFaq(){await fetch('/api/faqs/'+curFaq.id+'/skip',{method:'POST'});nextFaq()}
async function deleteFaq(id){
  if(!confirm('このFAQを削除しますか？')) return;
  await fetch('/api/faqs/'+id,{method:'DELETE'});
  toast('FAQを削除しました','ok');
  if(curFaq?.id===id) curFaq=null;
  await loadAll();
  if(faqs.length>0) selectFaq(faqs[0].id); else showRvOverview();
}
function togChat(){document.getElementById('cpanel').classList.toggle('show')}
function editDraft(field){
  const k=field==='from_operator'?'op':field==='from_general'?'gen':'fin';
  document.getElementById('ac-b-'+k).style.display='none';
  document.getElementById('ac-edit-'+k).style.display='block';
}
function cancelEditDraft(field){
  const k=field==='from_operator'?'op':field==='from_general'?'gen':'fin';
  document.getElementById('ac-b-'+k).style.display='';
  document.getElementById('ac-edit-'+k).style.display='none';
}
async function saveDraft(field){
  const k=field==='from_operator'?'op':field==='from_general'?'gen':'fin';
  const val=document.getElementById('ac-ta-'+k).value.trim();
  await fetch('/api/faqs/'+curFaq.id+'/edit-draft',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({field,value:val})});
  toast(field==='final_answer'?'✓ 確定済み回答を保存しました':'✓ 保存しました','ok');
  await loadAll();
  const r=await fetch('/api/faqs/'+curFaq.id);curFaq=await r.json();
  renderSb(document.querySelector('.rs-search')?.value||'');
  const src=await fetch('/api/faqs/'+curFaq.id+'/sources').then(r=>r.json());
  renderRvMain(curFaq,src);
}
async function sendChat(){
  const inp=document.getElementById('cpinput'),msg=inp.value.trim();
  if(!msg)return;inp.value='';addMsg(msg,'user');
  const r=await fetch('/api/faqs/'+curFaq.id+'/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:msg,history:chatHist})});
  const d=await r.json();chatHist=d.history;lastAi=d.reply;
  addMsg(d.reply,'ai');
  document.getElementById('cpadoptprev').textContent=d.reply.slice(0,55)+'...';
  document.getElementById('cpadopt').classList.add('show');
}
function addMsg(text,role){const el=document.getElementById('cpmsgs');const d=document.createElement('div');d.className='msg msg-'+role;d.textContent=text;el.appendChild(d);el.scrollTop=el.scrollHeight}
async function adoptAI(){
  if(!lastAi)return;
  await fetch('/api/faqs/'+curFaq.id+'/edit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({final_answer:lastAi})});
  toast('✓ AIの回答を採用しました','ok');
  await loadAll();
  const r=await fetch('/api/faqs/'+curFaq.id);curFaq=await r.json();
  renderSb(document.querySelector('.rs-search')?.value||'');
  const src=await fetch('/api/faqs/'+curFaq.id+'/sources').then(r=>r.json());
  renderRvMain(curFaq,src);
}
function nextFaq(){const i=faqs.findIndex(f=>f.id===curFaq?.id);if(i<faqs.length-1)selectFaq(faqs[i+1].id)}
function prevFaq(){const i=faqs.findIndex(f=>f.id===curFaq?.id);if(i>0)selectFaq(faqs[i-1].id)}

// ════════════════ WORKFLOW ════════════════
async function renderWorkflow(){
  const d=await fetch('/api/workflow').then(r=>r.json());
  const total=d.total_inquiries, apv=d.approved_count, pend=d.pending_count, fcount=d.faq_count;
  const covPct=total?Math.round(d.covered_frequency/total*100):0;
  // KPIs
  document.getElementById('wfKpis').innerHTML=`
    <div class="wf-kpi"><div class="wk-l">総問い合わせ</div><div class="wk-v">${total}<span style="font-size:14px;font-weight:500;color:#a1a1aa;margin-left:3px">件</span></div><div class="wk-s">全ログの合計出現数</div></div>
    <div class="wf-kpi"><div class="wk-l">FAQ 総数</div><div class="wk-v">${fcount}<span style="font-size:14px;font-weight:500;color:#a1a1aa;margin-left:3px">件</span></div><div class="wk-s">抽出カテゴリ数</div></div>
    <div class="wf-kpi"><div class="wk-l">確定済み回答</div><div class="wk-v" style="color:#16a34a">${apv}<span style="font-size:14px;font-weight:500;color:#a1a1aa;margin-left:3px">件</span></div><div class="wk-s">レビュー完了</div></div>
    <div class="wf-kpi"><div class="wk-l">未確定</div><div class="wk-v" style="color:#d97706">${pend}<span style="font-size:14px;font-weight:500;color:#a1a1aa;margin-left:3px">件</span></div><div class="wk-s">要レビュー</div></div>
    <div class="wf-kpi"><div class="wk-l">FAQカバー率</div><div class="wk-v" style="color:${covPct>=70?'#16a34a':covPct>=40?'#d97706':'#dc2626'}">${covPct}<span style="font-size:14px;font-weight:500;color:#a1a1aa;margin-left:2px">%</span></div><div class="wk-s">確定済みFAQのカバー率</div></div>`;

  // Flowchart
  const cats=d.categories.slice(0,6);
  const catNodes=cats.map(c=>{
    const col=cc(c.name);
    const faqs=(c.faqs||[]).sort((a,b)=>b.frequency-a.frequency).map(f=>`
      <div class="fcc-faq" onclick="event.stopPropagation();openRv('${f.id}')">
        <span class="fcc-dot" style="background:${f.status==='approved'?'#2d5a9e':'#7aa3d4'}"></span>
        <span class="fcc-q">${esc(f.question)}</span>
        <span class="fcc-arr">→</span>
      </div>`).join('');
    return `<div class="fcc">
      <div class="fcc-hd" style="border-top:3px solid ${col}" onclick="filterGoto('${esc(c.name)}')">
        <div class="fcc-name" style="color:${col}">${esc(c.name)}</div>
        <div class="fcc-meta">${c.frequency}件 · FAQ ${c.faq_count}件</div>
      </div>
      <div class="fcc-faqs">${faqs}</div>
    </div>`;
  }).join('');

  const autoAns=d.covered_frequency, manual=total-autoAns;
  document.getElementById('flowChart').innerHTML=`
    <div class="flow-col">
      <div class="fc blue">
        <div class="fc-label">問い合わせ受信</div>
        <div class="fc-count">${total}<span style="font-size:14px;color:#9aa0a6;margin-left:4px">件</span></div>
        <div class="fc-sub">全ログの合計</div>
      </div>
      <div class="flow-line"></div>
      <div class="fc purple">
        <div class="fc-label">AI 自動カテゴリ分類</div>
        <div class="fc-count">${d.categories.length}<span style="font-size:14px;color:#9aa0a6;margin-left:4px">カテゴリ</span></div>
        <div class="fc-sub">問い合わせ内容を自動分類</div>
      </div>
      <div class="flow-line"></div>
      <div class="flow-cats">${catNodes}</div>
      <div class="flow-line"></div>
      <div class="fc teal">
        <div class="fc-label">FAQ データベース照合</div>
        <div class="fc-count">${fcount}<span style="font-size:14px;color:#9aa0a6;margin-left:4px">件</span></div>
        <div class="fc-sub">登録済み FAQ 数</div>
      </div>
      <div class="flow-line"></div>
      <div class="flow-split-wrap">
        <div class="flow-branch">
          <div class="flow-line"></div>
          <div class="fc green clickable" onclick="goto(1);setTimeout(()=>{selectedIds.clear();filterSb('');},80)">
            <div class="fc-label">FAQ 自動回答</div>
            <div class="fc-count">${autoAns}<span style="font-size:14px;color:#9aa0a6;margin-left:4px">件</span></div>
            <div class="fc-sub">確定済み回答あり · クリックで一覧へ</div>
          </div>
          <div class="flow-line"></div>
          <div class="fc green">
            <div class="fc-label">解決</div>
            <div class="fc-count" style="color:#2d5a9e">${covPct}<span style="font-size:14px;margin-left:2px">%</span></div>
            <div class="fc-sub">カバー率</div>
          </div>
        </div>
        <div class="flow-branch">
          <div class="flow-line"></div>
          <div class="fc amber clickable" onclick="goto(1);setTimeout(()=>{selectedIds.clear();filterSb('');},80)">
            <div class="fc-label">要確認・手動対応</div>
            <div class="fc-count">${manual}<span style="font-size:14px;color:#9aa0a6;margin-left:4px">件</span></div>
            <div class="fc-sub">未確定 FAQ · クリックで一覧へ</div>
          </div>
          <div class="flow-line"></div>
          <div class="fc amber">
            <div class="fc-label">オペレーター対応</div>
            <div class="fc-count">${pend}<span style="font-size:14px;color:#9aa0a6;margin-left:4px">件</span></div>
            <div class="fc-sub">レビュー待ち</div>
          </div>
        </div>
      </div>
    </div>`;

  // Coverage donut
  const r=52,circ=2*Math.PI*r,filled=circ*(covPct/100);
  document.getElementById('coverageCard').innerHTML=`
    <div class="donut-wrap">
      <svg class="donut-svg" viewBox="0 0 120 120">
        <circle cx="60" cy="60" r="${r}" fill="none" stroke="#1e293b" stroke-width="12"/>
        <circle cx="60" cy="60" r="${r}" fill="none" stroke="${covPct>=70?'#2d5a9e':covPct>=40?'#3a6bbf':'#1b3a6b'}"
          stroke-width="12" stroke-dasharray="${filled} ${circ}" stroke-dashoffset="${circ/4}" stroke-linecap="round"/>
      </svg>
      <div class="donut-center"><div class="donut-pct" style="color:${covPct>=70?'#2d5a9e':covPct>=40?'#7aa3d4':'#7aa3d4'}">${covPct}%</div><div class="donut-lbl">カバー率</div></div>
    </div>
    <div class="legend-list">
      <div class="legend-item"><div class="legend-dot" style="background:#2d5a9e"></div><span>確定済み: ${autoAns}件</span></div>
      <div class="legend-item"><div class="legend-dot" style="background:#7aa3d4"></div><span>未確定: ${manual}件</span></div>
      <div class="legend-item"><div class="legend-dot" style="background:#1b3a6b"></div><span>FAQ総数: ${fcount}件</span></div>
    </div>`;

  // Category approval rates
  document.getElementById('catRates').innerHTML=d.categories.map(c=>{
    const rate=c.faq_count?Math.round(c.approved/c.faq_count*100):0;
    const col=cc(c.name);
    return `<div style="margin-bottom:10px">
      <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px">
        <span style="color:${col};font-weight:600">${esc(c.name)}</span>
        <span style="color:#64748b">${c.approved}/${c.faq_count}件 (${rate}%)</span>
      </div>
      <div style="background:#0f172a;border-radius:4px;height:7px"><div style="height:100%;border-radius:4px;width:${rate}%;background:${col};transition:width .6s"></div></div>
    </div>`;
  }).join('');

  // Pending FAQs
  const pending=faqs.filter(f=>f.status!=='approved').sort((a,b)=>b.frequency-a.frequency);
  document.getElementById('wfPending').innerHTML=pending.length
    ? pending.map(f=>`
        <div class="freq-item pending" onclick="openRv('${f.id}')" style="margin-bottom:7px">
          <div class="freq-rank" style="color:#7aa3d4;font-size:14px">⚠</div>
          <div class="freq-main">
            <div class="freq-q">${esc(f.question)}</div>
            <div class="freq-meta"><span class="badge b-cat">${esc(f.category)}</span><span class="badge b-ng">未確定</span></div>
          </div>
          <div class="freq-bar-w">
            <div style="font-size:12px;color:#7aa3d4;text-align:right;font-weight:600">${f.frequency}回</div>
            <div style="font-size:10px;color:#64748b;text-align:right">クリックでレビュー</div>
          </div>
        </div>`).join('')
    : '<div style="color:#2d5a9e;font-size:13px;padding:12px">✅ 全FAQが確定済みです</div>';
}

// ════════════════ UTILS ════════════════
function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'&#10;')}

loadAll();
</script>
</body>
</html>
"""

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("web_app:app", host="127.0.0.1", port=8000, reload=True)
