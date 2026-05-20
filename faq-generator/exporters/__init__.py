"""FAQ exporters — Strategy-pattern formatters for shipping FAQs to external systems."""

from .base import (
    EXPORTERS,
    ExportFaq,
    ExportFaqSource,
    ExportMetadata,
    ExportOptions,
    ExportPayload,
    Exporter,
    build_export_payload,
    confidence_label,
    get_exporter,
)
from .markdown import MarkdownExporter
from .json_exporter import JsonExporter
from .csv_exporter import CsvExporter
from .bundle import build_zip_bundle

__all__ = [
    "EXPORTERS",
    "ExportFaq",
    "ExportFaqSource",
    "ExportMetadata",
    "ExportOptions",
    "ExportPayload",
    "Exporter",
    "MarkdownExporter",
    "JsonExporter",
    "CsvExporter",
    "build_export_payload",
    "build_zip_bundle",
    "confidence_label",
    "get_exporter",
]
