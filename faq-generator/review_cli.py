"""Interactive FAQ review UI using Rich."""

import asyncio
import os
import sys
from typing import Optional

import anthropic
from rich.columns import Columns
from rich.console import Console
from rich.panel import Panel
from rich.prompt import Prompt
from rich.rule import Rule
from rich.table import Table
from rich.text import Text

import db

console = Console()

_AI_SYSTEM = """\
あなたはコールセンターFAQの作成を支援するアシスタントです。
担当者の質問や修正指示に応じて、より良い回答文を提案してください。
回答は簡潔・丁寧に、かつ実用的にしてください。"""


def _header(faq: dict, index: int, total: int) -> Panel:
    cat = faq.get("category", "その他")
    freq = faq.get("frequency", 1)
    title = f"FAQ #{faq['id']} （{index}/{total}件）  [カテゴリ: {cat}]  出現回数: {freq}"
    return Panel(
        Text(faq["question"], style="bold white"),
        title=title,
        border_style="cyan",
    )


def _answer_panels(answer: Optional[dict]) -> list[Panel]:
    if not answer:
        return [Panel("（回答データなし）", title="回答未生成", border_style="red")]

    panels = []
    rec = answer.get("recommended", "from_operator")

    op_text = answer.get("from_operator") or "（データなし）"
    op_style = "green" if rec == "from_operator" else "white"
    op_label = "[A案: オペレーター実績ベース]" + (" ★推奨" if rec == "from_operator" else "")
    panels.append(Panel(op_text, title=op_label, border_style=op_style))

    gen_text = answer.get("from_general") or "（データなし）"
    gen_style = "green" if rec == "from_general" else "white"
    gen_label = "[B案: 一般論ベース]" + (" ★推奨" if rec == "from_general" else "")
    panels.append(Panel(gen_text, title=gen_label, border_style=gen_style))

    if answer.get("requires_review"):
        notes = answer.get("review_notes", "")
        panels.append(Panel(
            f"[yellow]要確認[/yellow] {notes}",
            title="レビューメモ",
            border_style="yellow",
        ))

    final = answer.get("final_answer")
    if final:
        panels.append(Panel(final, title="[bold green]確定済み回答[/bold green]", border_style="green"))

    return panels


def _ops_panel(final_done: bool) -> Panel:
    ops = (
        "[a] A案採用  [b] B案採用  [e] 手動編集\n"
        "[s] スキップ  [q] 終了  [?] AIに質問"
    )
    if final_done:
        ops = "[s] 次へ  [q] 終了  [e] 再編集  [?] AIに質問"
    return Panel(ops, title="操作", border_style="dim")


async def _ai_chat(faq: dict, answer: Optional[dict]) -> Optional[str]:
    """Interactive AI dialogue mode. Returns new answer text or None."""
    console.print(Rule("[bold magenta]AIアシスタント モード[/bold magenta]"))
    console.print("[dim]AIに質問や修正指示を入力してください。「確定」と入力すると回答を保存します。[/dim]\n")

    client = anthropic.AsyncAnthropic(api_key=os.getenv("ANTHROPIC_API_KEY"))
    history = []

    context = (
        f"対象FAQ: {faq['question']}\n"
        f"カテゴリ: {faq.get('category', 'その他')}\n"
        f"A案(オペレーター): {answer.get('from_operator', 'なし') if answer else 'なし'}\n"
        f"B案(一般論): {answer.get('from_general', 'なし') if answer else 'なし'}"
    )
    history.append({
        "role": "user",
        "content": f"以下のFAQについてサポートをお願いします。\n{context}",
    })
    history.append({
        "role": "assistant",
        "content": "はい、このFAQについてお手伝いします。質問や修正指示をどうぞ。",
    })
    console.print("[bold cyan]AI>[/bold cyan] はい、このFAQについてお手伝いします。質問や修正指示をどうぞ。\n")

    new_answer: Optional[str] = None

    while True:
        user_input = Prompt.ask("[bold yellow]あなた[/bold yellow]")
        if not user_input.strip():
            continue
        if user_input.strip() in ("確定", "exit", "quit", "戻る"):
            break

        history.append({"role": "user", "content": user_input})

        try:
            resp = await client.messages.create(
                model=os.getenv("CLAUDE_MODEL", "claude-sonnet-4-20250514"),
                max_tokens=1024,
                system=_AI_SYSTEM,
                messages=history,
            )
            ai_text = resp.content[0].text
            history.append({"role": "assistant", "content": ai_text})
            console.print(f"\n[bold cyan]AI>[/bold cyan] {ai_text}\n")

            # If AI provides a revised answer, offer to adopt it
            if any(kw in user_input for kw in ("修正", "書き直", "更新", "作成", "生成")):
                adopt = Prompt.ask("この回答を採用しますか？", choices=["y", "n"], default="y")
                if adopt == "y":
                    new_answer = ai_text
                    console.print("[bold green]回答を更新しました。[/bold green]\n")
                    break
        except Exception as exc:
            console.print(f"[red]APIエラー: {exc}[/red]")
            break

    console.print(Rule())
    return new_answer


async def run_review() -> None:
    """Main review loop."""
    faqs = db.get_all_faqs()
    if not faqs:
        console.print("[bold red]FAQが見つかりません。先に 'analyze' を実行してください。[/bold red]")
        return

    total = len(faqs)
    index = 0

    while index < total:
        faq = faqs[index]
        answer = db.get_answer_for_faq(faq["id"])

        console.clear()
        console.print(_header(faq, index + 1, total))
        for panel in _answer_panels(answer):
            console.print(panel)
        console.print(_ops_panel(bool(answer and answer.get("final_answer"))))

        choice = Prompt.ask("操作を選択").strip().lower()

        if choice == "q":
            console.print("[dim]レビューを終了します。[/dim]")
            break

        elif choice == "s":
            index += 1

        elif choice in ("a", "b") and answer:
            selected_key = "from_operator" if choice == "a" else "from_general"
            selected_text = answer.get(selected_key, "")
            db.update_answer(faq["id"], {"final_answer": selected_text, "status": "approved"})
            db.update_faq_status(faq["id"], "approved")
            db.log_review_action(faq["id"], f"adopted_{selected_key}", None, selected_text)
            console.print(f"[bold green]{'A案' if choice == 'a' else 'B案'}を採用しました。[/bold green]")
            await asyncio.sleep(0.8)
            index += 1

        elif choice == "e":
            current = (answer.get("final_answer") or answer.get("from_operator", "") if answer else "")
            console.print(Panel(current or "（空欄）", title="現在の回答", border_style="dim"))
            new_text = Prompt.ask("新しい回答を入力（Enterで現状維持）")
            if new_text.strip():
                if answer:
                    db.update_answer(faq["id"], {"final_answer": new_text, "status": "approved"})
                    db.log_review_action(faq["id"], "manual_edit", current, new_text)
                else:
                    now = __import__("datetime").datetime.now().isoformat()
                    db.save_answer({
                        "id": f"ans_{faq['id']}",
                        "faq_id": faq["id"],
                        "from_operator": None,
                        "from_general": None,
                        "final_answer": new_text,
                        "recommended": "from_operator",
                        "confidence": 1.0,
                        "requires_review": False,
                        "review_notes": "",
                        "status": "approved",
                        "created_at": now,
                    })
                db.update_faq_status(faq["id"], "approved")
                console.print("[bold green]回答を保存しました。[/bold green]")
                await asyncio.sleep(0.8)
            index += 1

        elif choice == "?":
            new_answer = await _ai_chat(faq, answer)
            if new_answer:
                if answer:
                    db.update_answer(faq["id"], {"final_answer": new_answer, "status": "approved"})
                    db.log_review_action(faq["id"], "ai_assisted", answer.get("final_answer"), new_answer)
                else:
                    now = __import__("datetime").datetime.now().isoformat()
                    db.save_answer({
                        "id": f"ans_{faq['id']}",
                        "faq_id": faq["id"],
                        "from_operator": None,
                        "from_general": None,
                        "final_answer": new_answer,
                        "recommended": "from_general",
                        "confidence": 0.9,
                        "requires_review": False,
                        "review_notes": "AI対話で生成",
                        "status": "approved",
                        "created_at": now,
                    })
                db.update_faq_status(faq["id"], "approved")
        else:
            console.print("[dim]不明な操作です。[/dim]")

    console.print(Rule())
    approved = len([f for f in db.get_all_faqs() if f["status"] == "approved"])
    console.print(f"[bold]レビュー完了: {approved}/{total} 件が確定済みです。[/bold]")
