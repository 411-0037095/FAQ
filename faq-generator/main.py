"""CLI entry point for the FAQ Generator tool."""

import argparse
import asyncio
import csv
import io
import json
import logging
import os
import sys
from pathlib import Path

# Force UTF-8 output on Windows to avoid cp932 encoding errors with Rich/Japanese text
if sys.platform == "win32" and hasattr(sys.stdout, "buffer"):
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
    sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")

from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env", override=True)

# Configure logging
log_level = os.getenv("LOG_LEVEL", "INFO").upper()
logging.basicConfig(
    level=log_level,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[
        logging.FileHandler(Path(__file__).parent / "faq_generator.log", encoding="utf-8"),
        logging.StreamHandler(sys.stderr),
    ],
)
logger = logging.getLogger(__name__)

import db


# ── sub-commands ───────────────────────────────────────────────────────────────

async def cmd_ingest(args: argparse.Namespace) -> None:
    from rich.console import Console
    from rich.progress import Progress, SpinnerColumn, TextColumn
    import ingest as ing

    db.init_db()
    console = Console()
    console.print(f"[cyan]取り込み開始:[/cyan] {args.dir}")

    with Progress(SpinnerColumn(), TextColumn("{task.description}"), console=console) as prog:
        task = prog.add_task("ファイルを処理中...", total=None)
        ids = await ing.ingest_directory(args.dir)
        prog.update(task, completed=True)

    console.print(f"[bold green]完了:[/bold green] {len(ids)} ファイルを取り込みました。")


async def cmd_analyze(args: argparse.Namespace) -> None:
    from rich.console import Console
    from rich.progress import Progress, SpinnerColumn, TextColumn
    import analyzer
    import answer_gen

    db.init_db()
    console = Console()

    if not os.getenv("ANTHROPIC_API_KEY"):
        console.print("[bold red]エラー:[/bold red] ANTHROPIC_API_KEY が設定されていません。.env を確認してください。")
        sys.exit(1)

    with Progress(SpinnerColumn(), TextColumn("{task.description}"), console=console) as prog:
        t1 = prog.add_task("FAQを抽出中...", total=None)
        faqs = await analyzer.extract_faqs(limit=args.limit)
        prog.update(t1, completed=True)

        t2 = prog.add_task("仮回答を生成中...", total=None)
        answers = await answer_gen.generate_all_answers()
        prog.update(t2, completed=True)

    console.print(f"[bold green]完了:[/bold green] FAQ {len(faqs)} 件、回答 {len(answers)} 件を生成しました。")

    # Save draft JSON
    out_path = Path(__file__).parent / "output" / "faq_draft.json"
    out_path.parent.mkdir(exist_ok=True)
    draft = []
    for faq in faqs:
        ans = db.get_answer_for_faq(faq["id"])
        entry = {**faq}
        if ans:
            entry["answer_draft"] = {
                "from_operator": ans.get("from_operator"),
                "from_general": ans.get("from_general"),
                "recommended": ans.get("recommended"),
                "confidence": ans.get("confidence"),
                "requires_review": bool(ans.get("requires_review")),
                "review_notes": ans.get("review_notes"),
            }
        draft.append(entry)
    out_path.write_text(json.dumps(draft, ensure_ascii=False, indent=2), encoding="utf-8")
    console.print(f"ドラフトを保存しました: [dim]{out_path}[/dim]")


async def cmd_review(_args: argparse.Namespace) -> None:
    from review_cli import run_review

    db.init_db()
    await run_review()


async def cmd_export(args: argparse.Namespace) -> None:
    from rich.console import Console

    db.init_db()
    console = Console()

    faqs = db.get_all_faqs()
    out_path = Path(args.output) if args.output else (
        Path(__file__).parent / "output" / f"faq_final.{args.format}"
    )
    out_path.parent.mkdir(parents=True, exist_ok=True)

    rows = []
    for faq in faqs:
        ans = db.get_answer_for_faq(faq["id"])
        rows.append({
            "id": faq["id"],
            "question": faq["question"],
            "category": faq["category"],
            "frequency": faq["frequency"],
            "confidence": faq["confidence"],
            "status": faq["status"],
            "final_answer": ans.get("final_answer") if ans else "",
            "from_operator": ans.get("from_operator") if ans else "",
            "from_general": ans.get("from_general") if ans else "",
            "review_notes": ans.get("review_notes") if ans else "",
        })

    if args.format == "json":
        out_path.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
    else:
        with out_path.open("w", encoding="utf-8-sig", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()) if rows else [])
            writer.writeheader()
            writer.writerows(rows)

    console.print(f"[bold green]エクスポート完了:[/bold green] {out_path}  ({len(rows)} 件)")


# ── argument parser ────────────────────────────────────────────────────────────

def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="faq-generator",
        description="コールセンターFAQ自動生成ツール",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    # ingest
    p_ingest = sub.add_parser("ingest", help="データ取り込み")
    p_ingest.add_argument("--dir", default="./data/raw", help="取り込みディレクトリ")

    # analyze
    p_analyze = sub.add_parser("analyze", help="FAQ抽出・仮回答生成")
    p_analyze.add_argument("--limit", type=int, default=50, help="最大FAQ件数")

    # review
    sub.add_parser("review", help="担当者レビューUI起動")

    # export
    p_export = sub.add_parser("export", help="FAQ一覧エクスポート")
    p_export.add_argument("--format", choices=["json", "csv"], default="json")
    p_export.add_argument("--output", default=None, help="出力ファイルパス")

    return parser


def main() -> None:
    parser = build_parser()
    args = parser.parse_args()

    command_map = {
        "ingest": cmd_ingest,
        "analyze": cmd_analyze,
        "review": cmd_review,
        "export": cmd_export,
    }

    handler = command_map[args.command]
    asyncio.run(handler(args))


if __name__ == "__main__":
    main()
