"""Testes de regressão da API /api/scan (validação de entrada e utilitários)."""
import base64
import os
import sys

import pytest
from fastapi import HTTPException

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from scanner import ScanRequest, ScanResult, _extract_json, _normalize, _validate_image  # noqa: E402


def test_validate_image_rejects_bad_mime():
    with pytest.raises(HTTPException) as exc:
        _validate_image(ScanRequest(image_base64="aGVsbG8=", mime_type="image/gif"))
    assert exc.value.status_code == 400


def test_validate_image_rejects_bad_base64():
    with pytest.raises(HTTPException) as exc:
        _validate_image(ScanRequest(image_base64="!!!not-base64!!!", mime_type="image/jpeg"))
    assert exc.value.status_code == 400


def test_validate_image_rejects_too_large():
    big = base64.b64encode(b"x" * (6 * 1024 * 1024 + 1)).decode()
    with pytest.raises(HTTPException) as exc:
        _validate_image(ScanRequest(image_base64=big, mime_type="image/png"))
    assert exc.value.status_code == 413


def test_validate_image_strips_data_url_prefix():
    raw = base64.b64encode(b"\xff\xd8\xff\xe0fake").decode()
    assert _validate_image(ScanRequest(image_base64="data:image/jpeg;base64," + raw, mime_type="image/jpeg")) == raw


def test_extract_json_handles_markdown_fences():
    text = '```json\n{"is_food": true, "dish_name": "Omelete"}\n```'
    assert _extract_json(text)["dish_name"] == "Omelete"


def test_normalize_coerces_types_and_builds_result():
    raw = {
        "is_food": True, "dish_name": "Frango", "confidence": "Média",
        "calories": "420.4", "protein_g": 42.6, "carbs_g": None, "fat_g": "x", "fiber_g": 3,
        "items": [{"name": "Frango", "grams": "150", "calories": 250}, {"nome": "sem name"}],
        "fit_score": 14, "tags": ["hiperproteico", None], "tips": ["dica"], "search_terms": ["frango"],
    }
    result = ScanResult(**_normalize(raw))
    assert result.confidence == "media"
    assert result.calories == 420 and result.protein_g == 43 and result.carbs_g == 0 and result.fat_g == 0
    assert result.fit_score == 10
    assert [i.name for i in result.items] == ["Frango"]
    assert result.tags == ["hiperproteico"]
