"""Bundle multiple exporter outputs into a single zip."""

from __future__ import annotations

import io
import zipfile

from .base import ExportPayload, get_exporter
from .csv_exporter import CsvExporter, render_metadata_txt


def build_zip_bundle(payload: ExportPayload, formats: list[str], base_name: str) -> bytes:
    """Build a zip containing one file per format plus a metadata.txt sidecar."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for fmt in formats:
            exporter = get_exporter(fmt)
            # CSV in a bundle drops the comment header — metadata lives in the sidecar.
            if isinstance(exporter, CsvExporter):
                content = exporter.generate(payload, include_metadata_comments=False)
            else:
                content = exporter.generate(payload)
            zf.writestr(f"{base_name}{exporter.extension}", content)
        zf.writestr("metadata.txt", render_metadata_txt(payload))
    return buf.getvalue()
