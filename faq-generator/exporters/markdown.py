"""Markdown exporter — Copilot Studio / SharePoint-friendly hierarchical layout."""

from __future__ import annotations

from .base import (
    ExportFaq,
    ExportPayload,
    Exporter,
    group_by_category,
    register,
)

_CONFIDENCE_JP = {"high": "高", "medium": "中", "low": "低"}


def _render_faq(faq: ExportFaq, include_sources: bool) -> str:
    out: list[str] = []
    out.append(f"### {faq.question}")
    out.append("")
    out.append(faq.answer.strip() or "_（回答未設定）_")
    out.append("")
    meta_lines = [
        f"- カテゴリ: {faq.category}",
        f"- 出現回数: {faq.occurrences}",
        f"- 確信度: {_CONFIDENCE_JP.get(faq.confidence_label, faq.confidence_label)}",
    ]
    out.extend(meta_lines)
    out.append("")

    if include_sources and faq.sources:
        out.append("<details>")
        out.append("<summary>出典（元会話ログ）</summary>")
        out.append("")
        for src in faq.sources:
            label_parts = [src.session_id]
            if src.ingested_at:
                label_parts.append(f"(取り込み: {src.ingested_at})")
            if src.source_file:
                label_parts.append(f"— {src.source_file}")
            header = " ".join(label_parts)
            if src.excerpt:
                out.append(f"- **{header}**  ")
                out.append(f"  「{src.excerpt}」")
            else:
                out.append(f"- **{header}**")
        out.append("")
        out.append("</details>")
        out.append("")

    return "\n".join(out)


@register
class MarkdownExporter:
    extension = ".md"
    media_type = "text/markdown; charset=utf-8"
    format_name = "markdown"

    def generate(self, payload: ExportPayload) -> bytes:
        meta = payload.metadata
        opts = meta.options
        coverage_pct = f"{meta.coverage_rate * 100:.0f}%"

        lines: list[str] = []
        lines.append("# FAQ エクスポート")
        lines.append("")
        lines.append(f"- 生成日時: {meta.generated_at}")
        if meta.source_files:
            lines.append(f"- 元ファイル: {', '.join(meta.source_files)}")
        lines.append(f"- 元データ行数（トランスクリプト数）: {meta.source_rows}")
        lines.append(f"- FAQ 件数: {meta.total_faqs}")
        lines.append(f"- カバー率: {coverage_pct}")
        lines.append(
            f"- 出力オプション: 出典={'あり' if opts.include_sources else 'なし'}, "
            f"未確定含む={'はい' if opts.include_unconfirmed else 'いいえ'}"
        )
        lines.append("")

        if not payload.faqs:
            lines.append("_出力対象の FAQ がありません_")
            lines.append("")
            return "\n".join(lines).encode("utf-8")

        for category, items in group_by_category(payload.faqs).items():
            lines.append(f"## {category}")
            lines.append("")
            for faq in items:
                lines.append(_render_faq(faq, opts.include_sources))

        return "\n".join(lines).encode("utf-8")
