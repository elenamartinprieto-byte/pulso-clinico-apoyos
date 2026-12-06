#!/usr/bin/env python3
"""
Recopilador automático de evidencias científicas en fisioterapia en parálisis cerebral,
atención a personas con grandes necesidades de apoyo e impresión 3D / ayudas técnicas.

Sin dependencias externas (solo librería estándar de Python 3) y sin APIs de pago.
Genera el archivo data/content.json listo para GitHub Pages.
"""

from __future__ import annotations

import datetime as dt
import email.utils
import hashlib
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_FILE = BASE_DIR / "data" / "content.json"

USER_AGENT = (
    "Mozilla/5.0 (compatible; PortalFisioApoyoBot/1.0; "
    "+https://github.com/features/actions)"
)
TIMEOUT_SECONDS = 20
MAX_ITEMS_TOTAL = 120
MAX_ITEMS_PER_CATEGORY = 32

CAT_FISIO = "Evidencia en Fisioterapia"
CAT_APOYO = "Grandes Necesidades de Apoyo"
CAT_3D = "Impresión 3D y Ayudas Técnicas"
CAT_IA = "IA, Agentes y Casos Prácticos"


def http_get(url: str) -> bytes | None:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as resp:
            return resp.read()
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        print(f"[WARN] No se pudo consultar {url}: {exc}", file=sys.stderr)
        return None


def clean_html(raw: str | None) -> str:
    if not raw:
        return ""
    text = html.unescape(raw)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def truncate(text: str, max_len: int = 340) -> str:
    if len(text) <= max_len:
        return text
    cut = text[:max_len].rsplit(" ", 1)[0]
    return cut.rstrip(".,;:") + "…"


def translate_to_spanish(text: str) -> str:
    """Traduce un texto breve de inglés a español usando el endpoint público gratuito.
    Si falla por red o límite, devuelve cadena vacía sin interrumpir el script.
    """
    clean = (text or "").strip()
    if not clean:
        return ""
    params = urllib.parse.urlencode(
        {
            "client": "gtx",
            "sl": "auto",
            "tl": "es",
            "dt": "t",
            "q": clean[:900],
        }
    )
    url = f"https://translate.googleapis.com/translate_a/single?{params}"
    raw = http_get(url)
    if not raw:
        return ""
    try:
        data = json.loads(raw.decode("utf-8"))
        if isinstance(data, list) and data and isinstance(data[0], list):
            parts = [seg[0] for seg in data[0] if isinstance(seg, list) and seg and seg[0]]
            translated = "".join(parts).strip()
            return translated
    except (json.JSONDecodeError, TypeError, IndexError):
        return ""
    return ""


def enrich_spanish_translations(
    items: list[dict[str, Any]], existing_items: list[dict[str, Any]]
) -> None:
    """Añade title_es y summary_es a los artículos en inglés reutilizando traducciones previas."""
    existing_by_id = {it.get("id"): it for it in existing_items if it.get("id")}
    translated_count = 0

    for item in items:
        if item.get("language") == "es":
            continue

        prev = existing_by_id.get(item.get("id"))
        if prev:
            if not item.get("title_es") and prev.get("title_es"):
                item["title_es"] = prev["title_es"]
            if not item.get("summary_es") and prev.get("summary_es"):
                item["summary_es"] = prev["summary_es"]

        if not item.get("title_es") and item.get("title"):
            t_es = translate_to_spanish(item["title"])
            if t_es and normalize_title(t_es) != normalize_title(item["title"]):
                item["title_es"] = t_es
                translated_count += 1
            time.sleep(0.15)

        if not item.get("summary_es") and item.get("summary"):
            # Solo traducir si el extracto no está ya en español
            if detect_language(item["summary"], default="en") != "es":
                s_es = translate_to_spanish(item["summary"])
                if s_es:
                    item["summary_es"] = truncate(s_es, 380)
                time.sleep(0.15)

    if translated_count:
        print(f"[INFO] Traducidos al español {translated_count} títulos nuevos.")


def normalize_url(url: str) -> str:
    parsed = urllib.parse.urlsplit(url.strip())
    query_params = urllib.parse.parse_qsl(parsed.query, keep_blank_values=False)
    filtered = [
        (k, v)
        for k, v in query_params
        if not k.lower().startswith("utm_") and k.lower() not in {"oc", "hl", "gl", "ceid"}
    ]
    clean_query = urllib.parse.urlencode(filtered)
    return urllib.parse.urlunsplit(
        (parsed.scheme.lower(), parsed.netloc.lower(), parsed.path.rstrip("/"), clean_query, "")
    )


def normalize_title(title: str) -> str:
    t = title.lower()
    t = re.sub(r"[^a-z0-9áéíóúüñ]+", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def make_id(url: str, title: str) -> str:
    digest = hashlib.sha1(f"{url}|{title}".encode("utf-8")).hexdigest()
    return digest[:12]


def parse_date(date_str: str | None) -> str:
    if not date_str:
        return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")

    s = date_str.strip()

    # ISO-like YYYY-MM-DD
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", s)
    if m:
        return f"{m.group(1)}-{m.group(2)}-{m.group(3)}"

    # RFC 2822 (RSS pubDate)
    try:
        parsed = email.utils.parsedate_to_datetime(s)
        if parsed:
            return parsed.astimezone(dt.timezone.utc).strftime("%Y-%m-%d")
    except (TypeError, ValueError):
        pass

    # YYYY-MM or YYYY
    m_ym = re.match(r"^(\d{4})-(\d{2})$", s)
    if m_ym:
        return f"{m_ym.group(1)}-{m_ym.group(2)}-01"
    m_y = re.match(r"^(\d{4})$", s)
    if m_y:
        return f"{m_y.group(1)}-01-01"

    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")


def detect_language(text: str, default: str = "en") -> str:
    sample = f" {text.lower()} "
    es_markers = (
        " parálisis ",
        " fisioterapia ",
        " discapacidad ",
        " apoyo ",
        " impresión ",
        " ayudas ",
        " rehabilitación ",
        " comunicación ",
        " accesibilidad ",
        " personas ",
        " infantil ",
        " espasticidad ",
        " pulsador ",
    )
    hits = sum(1 for marker in es_markers if marker in sample)
    if hits >= 2:
        return "es"
    return default


def classify_item(title: str, summary: str, default_category: str) -> str:
    blob = f"{title} {summary}".lower()

    score_3d = 0
    score_apoyo = 0
    score_fisio = 0
    score_ia = 0

    kw_ia = [
        "claude",
        "anthropic",
        "chatgpt",
        "openai",
        "gemini",
        "google deepmind",
        "ai agent",
        "agentes de ia",
        "agente de ia",
        "agentic",
        "mcp",
        "model context protocol",
        "prompt engineering",
        "notebooklm",
        "workflow",
        "flujo de trabajo",
        "llm",
        "inteligencia artificial",
        "casos prácticos",
        "casos practicos",
        "automatización con ia",
        "automatizacion con ia",
    ]

    kw_3d = [
        "3d print",
        "impresión 3d",
        "impresion 3d",
        "stl",
        "open-source assistive",
        "makers making change",
        "ayudas técnicas",
        "ayudas tecnicas",
        "productos de apoyo",
        "assistive device",
        "diy assistive",
        "low-cost assistive",
        "adaptación funcional",
        "adaptacion funcional",
        "switch adapted",
        "pulsador",
        "keyguard",
        "orthosis 3d",
        "splint 3d",
        "férula 3d",
        "ferula 3d",
        "thingiverse",
        "printables",
        "fabricación digital",
        "tecnología de bajo coste",
    ]
    kw_apoyo = [
        "grandes necesidades de apoyo",
        "pluridiscapacidad",
        "profound intellectual",
        "multiple disabilities",
        "pimld",
        "pimd",
        "comunicación aumentativa",
        "comunicacion aumentativa",
        "augmentative and alternative communication",
        " aac ",
        " caa ",
        "causa-efecto",
        "cause and effect",
        "environmental control",
        "control del entorno",
        "microswitch",
        "micro-switch",
        "switch access",
        "ocio adaptado",
        "posicionamiento",
        "aspace",
        "participación en el entorno",
        "severe motor",
        "gmfcs iv",
        "gmfcs v",
    ]
    kw_fisio = [
        "physical therapy",
        "physiotherapy",
        "fisioterapia",
        "rehabilitation",
        "rehabilitación",
        "rehabilitacion",
        "spasticity",
        "espasticidad",
        "gait",
        "marcha",
        "motor function",
        "postural control",
        "systematic review",
        "revisión sistemática",
        "randomized controlled",
        "ensayo clínico",
        "clinical practice guideline",
        "guía de práctica clínica",
        "neurorehabilitation",
        "botulinum",
        "hippotherapy",
        "constraint-induced",
        "treadmill",
        "strength training",
        "tone management",
    ]

    for kw in kw_3d:
        if kw in blob:
            score_3d += 2
    for kw in kw_apoyo:
        if kw in blob:
            score_apoyo += 2
    for kw in kw_fisio:
        if kw in blob:
            score_fisio += 2
    for kw in kw_ia:
        if kw in blob:
            score_ia += 2

    best = max(score_3d, score_apoyo, score_fisio, score_ia)
    if best == 0:
        return default_category
    if score_ia == best:
        return CAT_IA
    if score_3d == best:
        return CAT_3D
    if score_apoyo == best:
        return CAT_APOYO
    return CAT_FISIO


def fetch_europe_pmc(
    query: str,
    default_category: str,
    item_type: str = "cientifico",
    page_size: int = 18,
    tags: list[str] | None = None,
) -> list[dict[str, Any]]:
    params = urllib.parse.urlencode(
        {
            "query": query,
            "resultType": "core",
            "format": "json",
            "pageSize": str(page_size),
            "sort": "P_PDATE_D desc",
        }
    )
    url = f"https://www.ebi.ac.uk/europepmc/webservices/rest/search?{params}"
    raw = http_get(url)
    if not raw:
        return []

    try:
        payload = json.loads(raw.decode("utf-8"))
    except json.JSONDecodeError:
        return []

    results = payload.get("resultList", {}).get("result", [])
    items: list[dict[str, Any]] = []

    for rec in results:
        title = clean_html(rec.get("title"))
        if not title:
            continue

        pmid = rec.get("pmid")
        pmcid = rec.get("pmcid")
        doi = rec.get("doi")
        if pmid:
            link = f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/"
        elif pmcid:
            link = f"https://europepmc.org/article/PMC/{pmcid}"
        elif doi:
            link = f"https://doi.org/{doi}"
        else:
            continue

        abstract = clean_html(rec.get("abstractText"))
        if not abstract:
            journal = rec.get("journalTitle") or "Europe PMC / PubMed"
            pub_type = ", ".join(rec.get("pubTypeList", {}).get("pubType", [])[:2])
            abstract = f"Publicación científica indexada en {journal}." + (
                f" Tipo: {pub_type}." if pub_type else ""
            )

        date_str = (
            rec.get("firstPublicationDate")
            or rec.get("electronicPublicationDate")
            or rec.get("pubYear")
        )
        journal_title = rec.get("journalTitle") or "PubMed / Europe PMC"
        authors = rec.get("authorString") or ""
        lang_code = (rec.get("language") or "eng").lower()
        language = "es" if lang_code.startswith("spa") or lang_code == "es" else "en"

        category = classify_item(title, abstract, default_category)
        pub_types = [
            pt.lower()
            for pt in rec.get("pubTypeList", {}).get("pubType", [])
            if isinstance(pt, str)
        ]
        item_tags = list(tags or [])
        if any("review" in pt for pt in pub_types):
            item_tags.append("Revisión")
        if any("clinical trial" in pt or "randomized" in pt for pt in pub_types):
            item_tags.append("Ensayo clínico")
        if rec.get("isOpenAccess") == "Y":
            item_tags.append("Acceso abierto")

        items.append(
            {
                "id": make_id(link, title),
                "title": title.rstrip("."),
                "summary": truncate(abstract, 360),
                "source": journal_title,
                "authors": truncate(authors, 120) if authors else "",
                "date": parse_date(str(date_str) if date_str else None),
                "url": link,
                "category": category,
                "language": language,
                "type": item_type,
                "tags": list(dict.fromkeys(item_tags))[:4],
            }
        )
    return items


def fetch_rss_feed(
    feed_url: str,
    source_fallback: str,
    default_category: str,
    item_type: str,
    default_lang: str,
    max_items: int = 10,
    tags: list[str] | None = None,
) -> list[dict[str, Any]]:
    raw = http_get(feed_url)
    if not raw:
        return []

    try:
        root = ET.fromstring(raw)
    except ET.ParseError as exc:
        print(f"[WARN] XML inválido en {feed_url}: {exc}", file=sys.stderr)
        return []

    items: list[dict[str, Any]] = []

    # Soporta tanto RSS 2.0 (<item>) como Atom (<entry>)
    rss_entries = root.findall(".//item")
    atom_ns = "{http://www.w3.org/2005/Atom}"
    atom_entries = root.findall(f".//{atom_ns}entry")

    if rss_entries:
        for entry in rss_entries[:max_items]:
            title = clean_html(entry.findtext("title"))
            link = (entry.findtext("link") or "").strip()
            desc = clean_html(entry.findtext("description"))
            pub_date = entry.findtext("pubDate")
            source_el = entry.find("source")
            source = (
                clean_html(source_el.text)
                if source_el is not None and source_el.text
                else source_fallback
            )

            # Google News añade " - Fuente" al final del título
            if source_el is not None and source and title.endswith(f" - {source}"):
                title = title[: -(len(source) + 3)].strip()

            if not title or not link:
                continue

            # Si la descripción de Google News solo repite el título, crear un extracto limpio
            if not desc or normalize_title(desc).startswith(normalize_title(title)[:40]):
                desc = f"Artículo publicado en {source}. Pulsa en «Abrir fuente original» para leer el contenido completo."

            lang = detect_language(f"{title} {desc}", default=default_lang)
            category = classify_item(title, desc, default_category)

            items.append(
                {
                    "id": make_id(link, title),
                    "title": title,
                    "summary": truncate(desc, 320),
                    "source": source,
                    "authors": "",
                    "date": parse_date(pub_date),
                    "url": link,
                    "category": category,
                    "language": lang,
                    "type": item_type,
                    "tags": list(tags or [])[:4],
                }
            )
    elif atom_entries:
        for entry in atom_entries[:max_items]:
            title = clean_html(entry.findtext(f"{atom_ns}title"))
            link_el = entry.find(f"{atom_ns}link")
            link = (link_el.attrib.get("href", "") if link_el is not None else "").strip()
            summary = clean_html(
                entry.findtext(f"{atom_ns}summary") or entry.findtext(f"{atom_ns}content")
            )
            pub_date = entry.findtext(f"{atom_ns}updated") or entry.findtext(
                f"{atom_ns}published"
            )
            if not title or not link:
                continue
            lang = detect_language(f"{title} {summary}", default=default_lang)
            category = classify_item(title, summary, default_category)
            items.append(
                {
                    "id": make_id(link, title),
                    "title": title,
                    "summary": truncate(summary or f"Recurso de {source_fallback}.", 320),
                    "source": source_fallback,
                    "authors": "",
                    "date": parse_date(pub_date),
                    "url": link,
                    "category": category,
                    "language": lang,
                    "type": item_type,
                    "tags": list(tags or [])[:4],
                }
            )

    return items


def google_news_rss(query: str, lang: str = "es") -> str:
    encoded = urllib.parse.quote(query)
    if lang == "es":
        return f"https://news.google.com/rss/search?q={encoded}&hl=es&gl=ES&ceid=ES:es"
    return f"https://news.google.com/rss/search?q={encoded}&hl=en-US&gl=US&ceid=US:en"


def load_existing_items() -> list[dict[str, Any]]:
    if not DATA_FILE.exists():
        return []
    try:
        data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
        return data.get("items", []) if isinstance(data, dict) else []
    except (OSError, json.JSONDecodeError):
        return []


def deduplicate_and_sort(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    seen_urls: set[str] = set()
    seen_titles: set[str] = set()
    unique: list[dict[str, Any]] = []

    # Ordenar primero por fecha descendente para conservar la entrada más reciente
    ordered = sorted(items, key=lambda x: (x.get("date", ""), x.get("title", "")), reverse=True)

    cat_counts: dict[str, int] = {CAT_FISIO: 0, CAT_APOYO: 0, CAT_3D: 0, CAT_IA: 0}

    for item in ordered:
        url_key = normalize_url(item.get("url", ""))
        title_key = normalize_title(item.get("title", ""))
        if not url_key or not title_key:
            continue
        if url_key in seen_urls or title_key in seen_titles:
            continue

        cat = item.get("category", CAT_FISIO)
        if cat_counts.get(cat, 0) >= MAX_ITEMS_PER_CATEGORY:
            continue

        seen_urls.add(url_key)
        seen_titles.add(title_key)
        cat_counts[cat] = cat_counts.get(cat, 0) + 1
        unique.append(item)

        if len(unique) >= MAX_ITEMS_TOTAL:
            break

    return unique


def collect_all() -> list[dict[str, Any]]:
    collected: list[dict[str, Any]] = []

    # 1. Evidencia científica en PubMed / Europe PMC (Fisioterapia en parálisis cerebral)
    print("[INFO] Consultando Europe PMC / PubMed (Fisioterapia en PC)...")
    collected.extend(
        fetch_europe_pmc(
            query=(
                '("cerebral palsy") AND ("physical therapy" OR "physiotherapy" '
                'OR "rehabilitation" OR "spasticity" OR "postural control") '
                "AND (FIRST_PDATE:[2024-01-01 TO 2030-12-31])"
            ),
            default_category=CAT_FISIO,
            item_type="cientifico",
            page_size=20,
            tags=["PubMed / Europe PMC", "Parálisis cerebral"],
        )
    )

    # 2. Evidencia científica en Grandes Necesidades de Apoyo / Causa-efecto / CAA / Pulsadores
    print("[INFO] Consultando Europe PMC / PubMed (Grandes necesidades de apoyo y causa-efecto)...")
    collected.extend(
        fetch_europe_pmc(
            query=(
                '("profound intellectual and multiple disabilities" OR "severe motor" '
                'OR "cerebral palsy") AND ("microswitch" OR "switch access" '
                'OR "environmental control" OR "augmentative and alternative communication" '
                'OR "assistive technology") AND (FIRST_PDATE:[2023-01-01 TO 2030-12-31])'
            ),
            default_category=CAT_APOYO,
            item_type="cientifico",
            page_size=14,
            tags=["PubMed / Europe PMC", "Tecnología de apoyo"],
        )
    )

    # 3. Evidencia científica en Impresión 3D aplicada a ayudas técnicas / discapacidad
    print("[INFO] Consultando Europe PMC / PubMed (Impresión 3D y ayudas técnicas)...")
    collected.extend(
        fetch_europe_pmc(
            query=(
                '("3D printing" OR "additive manufacturing") AND '
                '("assistive technology" OR "assistive device" OR "cerebral palsy" '
                'OR "occupational therapy" OR "adaptive equipment") '
                "AND (FIRST_PDATE:[2023-01-01 TO 2030-12-31])"
            ),
            default_category=CAT_3D,
            item_type="recurso_3d",
            page_size=14,
            tags=["Impresión 3D", "Evidencia aplicada"],
        )
    )

    # 4. Feeds RSS de divulgación y noticias (Google News en español e inglés)
    rss_sources = [
        (
            google_news_rss('"parálisis cerebral" (fisioterapia OR rehabilitación OR espasticidad)', "es"),
            "Noticias Fisioterapia PC",
            CAT_FISIO,
            "noticia",
            "es",
            8,
            ["Divulgación", "Parálisis cerebral"],
        ),
        (
            google_news_rss(
                '("grandes necesidades de apoyo" OR "pluridiscapacidad" OR ASPACE) '
                '(comunicación OR accesibilidad OR tecnología OR autonomía)',
                "es",
            ),
            "Actualidad Grandes Apoyos",
            CAT_APOYO,
            "noticia",
            "es",
            8,
            ["Grandes apoyos", "Participación"],
        ),
        (
            google_news_rss(
                '("impresión 3D" OR "bajo coste") ("productos de apoyo" OR "ayudas técnicas" OR discapacidad OR pulsador)',
                "es",
            ),
            "Innovación 3D y Apoyos",
            CAT_3D,
            "recurso_3d",
            "es",
            8,
            ["Impresión 3D", "Bajo coste"],
        ),
        (
            google_news_rss(
                '("Makers Making Change" OR "3D printed assistive" OR "switch adapted") disability',
                "en",
            ),
            "Open Assistive Tech",
            CAT_3D,
            "recurso_3d",
            "en",
            8,
            ["Open Source", "Impresión 3D"],
        ),
        (
            "https://www.makersmakingchange.com/s/feed",
            "Makers Making Change",
            CAT_3D,
            "recurso_3d",
            "en",
            6,
            ["Makers Making Change", "Diseño abierto"],
        ),
        # 5. IA práctica: Claude, ChatGPT, Gemini, Agentes y Casos Prácticos
        (
            google_news_rss(
                '(Claude OR ChatGPT OR Gemini) (agentes OR "casos prácticos" OR guía OR productividad OR actualización)',
                "es",
            ),
            "Actualidad IA y Agentes",
            CAT_IA,
            "guia_ia",
            "es",
            10,
            ["IA práctica", "Agentes"],
        ),
        (
            google_news_rss(
                '(Claude OR ChatGPT OR Gemini) ("AI agents" OR "MCP" OR "workflow" OR "practical guide" OR "update")',
                "en",
            ),
            "AI Agents & Workflows",
            CAT_IA,
            "guia_ia",
            "en",
            8,
            ["Claude / GPT / Gemini", "Agentes"],
        ),
        (
            "https://openai.com/news/rss.xml",
            "OpenAI News",
            CAT_IA,
            "noticia",
            "en",
            6,
            ["ChatGPT", "OpenAI"],
        ),
        (
            "https://blog.google/technology/ai/rss/",
            "Google AI Blog",
            CAT_IA,
            "noticia",
            "en",
            6,
            ["Gemini", "Google AI"],
        ),
        (
            "https://simonwillison.net/atom/everything/",
            "Simon Willison · IA Práctica",
            CAT_IA,
            "guia_ia",
            "en",
            6,
            ["Claude", "Agentes", "Casos prácticos"],
        ),
    ]

    for url, source_name, cat, item_type, lang, limit, tags in rss_sources:
        print(f"[INFO] Consultando feed: {source_name}...")
        collected.extend(
            fetch_rss_feed(
                feed_url=url,
                source_fallback=source_name,
                default_category=cat,
                item_type=item_type,
                default_lang=lang,
                max_items=limit,
                tags=tags,
            )
        )

    return collected


def main() -> int:
    new_items = collect_all()
    existing_items = load_existing_items()

    if not new_items:
        print(
            "[WARN] No se obtuvieron nuevos elementos (posible fallo de red). "
            "Se mantiene data/content.json sin cambios.",
            file=sys.stderr,
        )
        return 0

    # Combinar con el histórico real (descartando los ejemplos iniciales demo-*)
    real_existing = [
        it for it in existing_items if not str(it.get("id", "")).startswith("demo-")
    ]
    merged = deduplicate_and_sort(new_items + real_existing)
    enrich_spanish_translations(merged, real_existing)

    stats = {
        "total": len(merged),
        CAT_FISIO: sum(1 for i in merged if i.get("category") == CAT_FISIO),
        CAT_APOYO: sum(1 for i in merged if i.get("category") == CAT_APOYO),
        CAT_3D: sum(1 for i in merged if i.get("category") == CAT_3D),
        CAT_IA: sum(1 for i in merged if i.get("category") == CAT_IA),
    }

    output = {
        "updated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stats": stats,
        "items": merged,
    }

    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    DATA_FILE.write_text(
        json.dumps(output, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"[OK] Guardados {len(merged)} elementos en {DATA_FILE}")
    print(f"[OK] Resumen por categoría: {stats}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
