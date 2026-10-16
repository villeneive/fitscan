"""FitScan — análise nutricional de pratos por foto (Gemini via emergentintegrations)."""
import base64
import json
import logging
import os
import re
import uuid
from datetime import datetime, timezone
from typing import List, Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, ValidationError
from emergentintegrations.llm.chat import LlmChat, UserMessage, ImageContent, TextDelta, StreamDone

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/scan", tags=["scan"])

MAX_IMAGE_BYTES = 6 * 1024 * 1024
ALLOWED_MIME = {"image/jpeg", "image/png", "image/webp"}
MODEL = ("gemini", "gemini-2.5-flash")

SYSTEM_PROMPT = """Você é o FitScan, um nutricionista esportivo que analisa fotos de pratos.
Responda SEMPRE e SOMENTE com um JSON válido (sem markdown, sem texto antes ou depois), em português do Brasil, neste formato exato:
{
  "is_food": true,
  "dish_name": "nome curto do prato",
  "confidence": "alta" | "media" | "baixa",
  "portion": "descrição curta da porção estimada (ex.: 1 prato médio ~350 g)",
  "calories": 0,
  "protein_g": 0,
  "carbs_g": 0,
  "fat_g": 0,
  "fiber_g": 0,
  "items": [{"name": "alimento identificado", "grams": 0, "calories": 0}],
  "fit_score": 0,
  "tags": ["hiperproteico", "low carb", "pré-treino", "pós-treino", "doce fit", "snack"],
  "tips": ["dica prática e curta", "..."],
  "search_terms": ["ingrediente ou termo para buscar receitas parecidas"]
}
Regras:
- Estime com base em porções brasileiras comuns; números inteiros.
- fit_score de 1 a 10 avalia o quanto o prato é adequado para quem treina (proteína, equilíbrio, processamento).
- tags: use só as que se aplicam (pode ficar vazio). tips: 2 a 4 dicas objetivas (trocas, porções, timing de treino).
- search_terms: 1 a 3 palavras simples (ex.: "frango", "aveia", "doce").
- Se a imagem não for comida, retorne is_food=false, dish_name com o que você vê, demais números 0, listas vazias e uma tip explicando que precisa de uma foto de comida."""


class ScanRequest(BaseModel):
    image_base64: str = Field(..., description="Imagem em base64 (sem prefixo data:)")
    mime_type: str = Field("image/jpeg")


class ScanItem(BaseModel):
    name: str
    grams: int = 0
    calories: int = 0


class ScanResult(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    is_food: bool
    dish_name: str
    confidence: Literal["alta", "media", "baixa"] = "media"
    portion: str = ""
    calories: int = 0
    protein_g: int = 0
    carbs_g: int = 0
    fat_g: int = 0
    fiber_g: int = 0
    items: List[ScanItem] = []
    fit_score: int = Field(0, ge=0, le=10)
    tags: List[str] = []
    tips: List[str] = []
    search_terms: List[str] = []
    model: str = MODEL[1]
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


def _extract_json(text: str) -> dict:
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip(), flags=re.MULTILINE)
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end == -1:
        raise ValueError("Resposta sem JSON")
    return json.loads(text[start : end + 1])


def _normalize(raw: dict) -> dict:
    conf = str(raw.get("confidence", "media")).lower()
    conf = conf.replace("é", "e")
    raw["confidence"] = conf if conf in ("alta", "media", "baixa") else "media"
    for k in ("calories", "protein_g", "carbs_g", "fat_g", "fiber_g", "fit_score"):
        try:
            raw[k] = int(round(float(raw.get(k) or 0)))
        except (TypeError, ValueError):
            raw[k] = 0
    raw["fit_score"] = max(0, min(10, raw["fit_score"]))
    items = []
    for it in raw.get("items") or []:
        if not isinstance(it, dict) or not it.get("name"):
            continue
        try:
            items.append({"name": str(it["name"]), "grams": int(round(float(it.get("grams") or 0))), "calories": int(round(float(it.get("calories") or 0)))})
        except (TypeError, ValueError):
            items.append({"name": str(it["name"])})
    raw["items"] = items
    for k in ("tags", "tips", "search_terms"):
        raw[k] = [str(x) for x in (raw.get(k) or []) if x]
    return raw


def _validate_image(req: ScanRequest) -> str:
    if req.mime_type not in ALLOWED_MIME:
        raise HTTPException(400, "Formato não suportado. Envie JPEG, PNG ou WEBP.")
    b64 = req.image_base64.split(",", 1)[1] if req.image_base64.startswith("data:") else req.image_base64
    try:
        raw = base64.b64decode(b64, validate=True)
    except Exception:
        raise HTTPException(400, "Imagem inválida (base64 corrompido).")
    if not raw:
        raise HTTPException(400, "Imagem vazia.")
    if len(raw) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "Imagem muito grande (máx. 6 MB).")
    return b64


def make_router(db):
    @router.post("", response_model=ScanResult)
    async def scan_dish(req: ScanRequest):
        b64 = _validate_image(req)
        api_key = os.environ.get("EMERGENT_LLM_KEY")
        if not api_key:
            raise HTTPException(500, "Chave de IA não configurada no servidor.")

        chat = LlmChat(api_key=api_key, session_id=f"scan-{uuid.uuid4()}", system_message=SYSTEM_PROMPT).with_model(*MODEL)
        message = UserMessage(
            text="Analise este prato e responda apenas com o JSON pedido.",
            file_contents=[ImageContent(image_base64=b64)],
        )
        chunks: List[str] = []
        try:
            async for ev in chat.stream_message(message):
                if isinstance(ev, TextDelta):
                    chunks.append(ev.content)
                elif isinstance(ev, StreamDone):
                    break
        except Exception as exc:  # erro de rede/provedor
            logger.exception("Falha ao chamar o modelo")
            raise HTTPException(502, f"A IA não respondeu agora. Tente novamente em instantes. ({type(exc).__name__})")

        text = "".join(chunks)
        try:
            result = ScanResult(**_normalize(_extract_json(text)))
        except (ValueError, ValidationError, json.JSONDecodeError) as exc:
            logger.error("Resposta inválida do modelo: %s | %s", exc, text[:500])
            raise HTTPException(502, "Não consegui interpretar a análise. Tente outra foto, com o prato bem visível.")

        await db.scans.insert_one(result.model_dump())
        return result

    @router.get("/recent", response_model=List[ScanResult])
    async def recent_scans(limit: int = 6):
        docs = await db.scans.find({"is_food": True}, {"_id": 0}).sort("created_at", -1).to_list(max(1, min(limit, 20)))
        return [ScanResult(**d) for d in docs]

    return router
