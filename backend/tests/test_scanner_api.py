"""Testes de integração HTTP de /api/scan contra o backend público (REACT_APP_BACKEND_URL)."""
import base64
import os
import pathlib

import pytest
import requests

# Lê URL base do frontend/.env (sem defaults)
ENV_PATH = pathlib.Path("/app/frontend/.env")
BASE_URL = None
for line in ENV_PATH.read_text().splitlines():
    if line.startswith("REACT_APP_BACKEND_URL="):
        BASE_URL = line.split("=", 1)[1].strip().rstrip("/")
assert BASE_URL, "REACT_APP_BACKEND_URL ausente no frontend/.env"

IMG_PATH = pathlib.Path("/tmp/prato.jpg")


@pytest.fixture(scope="module")
def image_b64():
    assert IMG_PATH.exists(), "Imagem de teste /tmp/prato.jpg ausente"
    return base64.b64encode(IMG_PATH.read_bytes()).decode()


# --- Validation errors (fast) ---
def test_scan_rejects_bad_mime():
    r = requests.post(f"{BASE_URL}/api/scan",
                      json={"image_base64": "aGVsbG8=", "mime_type": "image/gif"}, timeout=20)
    assert r.status_code == 400, r.text


def test_scan_rejects_bad_base64():
    r = requests.post(f"{BASE_URL}/api/scan",
                      json={"image_base64": "!!!not-b64!!!", "mime_type": "image/jpeg"}, timeout=20)
    assert r.status_code == 400, r.text


def test_scan_rejects_too_large():
    big = base64.b64encode(b"x" * (6 * 1024 * 1024 + 1)).decode()
    r = requests.post(f"{BASE_URL}/api/scan",
                      json={"image_base64": big, "mime_type": "image/jpeg"}, timeout=30)
    assert r.status_code == 413, r.text


# --- Live Gemini call ---
def test_scan_real_food_image(image_b64):
    r = requests.post(f"{BASE_URL}/api/scan",
                      json={"image_base64": image_b64, "mime_type": "image/jpeg"}, timeout=120)
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["is_food"] is True
    assert isinstance(data["dish_name"], str) and data["dish_name"]
    assert data["calories"] > 0
    assert data["protein_g"] >= 0
    assert data["confidence"] in ("alta", "media", "baixa")
    assert 0 <= data["fit_score"] <= 10
    for k in ("items", "tips", "search_terms"):
        assert isinstance(data[k], list)
    assert "_id" not in data


def test_scan_recent_list():
    r = requests.get(f"{BASE_URL}/api/scan/recent?limit=3", timeout=30)
    assert r.status_code == 200, r.text
    data = r.json()
    assert isinstance(data, list)
    assert len(data) <= 3
    for item in data:
        assert item["is_food"] is True
        assert "_id" not in item
