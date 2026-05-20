"""Regression test: source_id suffix normalization must handle both single-number
and range suffixes (e.g. `_011` and `_006-009`). Originally the regex only
stripped single numbers, causing all range-suffixed FAQs to fail resolution
against their parent transcript."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from db import normalize_source_id  # noqa: E402
from exporters.base import _SOURCE_ID_SUFFIX_RE  # noqa: E402


@pytest.mark.parametrize(
    "sid,expected",
    [
        ("log_cf9596fc8e50", "log_cf9596fc8e50"),                        # no suffix
        ("log_cf9596fc8e50_011", "log_cf9596fc8e50"),                    # single number
        ("log_cf9596fc8e50_006-009", "log_cf9596fc8e50"),                # range
        ("log_c51a4817a841_001-005", "log_c51a4817a841"),                # real data sample
        ("log_e352c8c6_017", "log_e352c8c6"),                            # short prefix + single
        ("log_abc_1", "log_abc"),                                        # 1-digit
        ("log_abc_1234", "log_abc"),                                     # 4-digit
        ("log_abc_1234-5678", "log_abc"),                                # 4-digit range
        ("log_with_underscore_in_name", "log_with_underscore_in_name"),  # underscore but no num suffix
    ],
)
def test_normalize_source_id(sid, expected):
    assert normalize_source_id(sid) == expected


def test_exporter_regex_matches_db_helper():
    """Exporter keeps a local copy of the regex; both must accept the same patterns."""
    samples = [
        ("log_x_011", "log_x"),
        ("log_x_006-009", "log_x"),
        ("log_x", "log_x"),
    ]
    for sid, expected in samples:
        assert _SOURCE_ID_SUFFIX_RE.sub("", sid) == expected
        assert normalize_source_id(sid) == expected
