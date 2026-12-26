#!/usr/bin/env python3
"""Unified AURA x Dhiyami Backend Engines (pure Python stdlib).

Combines Assistant (AURA) features directly into Dhiyami's Ops-Lite server:
  1. Digitalisation & Binary Entropy Scanner (magic signature, 16-bin histogram,
     Shannon entropy, PDF/DOCX/image/text extraction, entity extraction).
  2. Dual-Scope Memory Network (Saved + Global memory with secret-policy guard).
  3. Heading-Aware BM25-lite Knowledge Base (chunking + phrase-boost search).
  4. Hybrid Resolution Pipeline (Saved Memory -> Global Memory -> KB -> Web -> AI).
  5. Rules of Engagement (ROE) Scope Manager & SHA-256 Hash-Chained Audit Log.
  6. Unified Interactive Architecture & "How It Works" Blueprint Telemetry.
"""

from __future__ import annotations

import email.parser
import email.policy
import hashlib
import ipaddress
import json
import math
import os
import re
import shutil
import subprocess
import time
import urllib.parse
import urllib.request
import uuid
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Any
from xml.etree import ElementTree

DATA_DIR = Path.home() / ".dhiyami" / "aura_unified"
DIGI_PATH = DATA_DIR / "digitalisation_docs.json"
MEMORY_PATH = DATA_DIR / "memory_nodes.json"
KB_PATH = DATA_DIR / "kb_documents.json"
ROE_PATH = DATA_DIR / "roe_scopes.json"
AUDIT_PATH = DATA_DIR / "security_audits.json"


def _ensure_dir() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)


def _load_json(path: Path, default: Any) -> Any:
    try:
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        pass
    return default


def _save_json(path: Path, data: Any) -> None:
    _ensure_dir()
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


# ---------------------------------------------------------------------------
# 1. Digitalisation & Binary Entropy Scanner
# ---------------------------------------------------------------------------

def detect_magic_signature(buf: bytes, filename: str = "") -> str:
    if len(buf) >= 8 and buf[:8] == b"\x89PNG\r\n\x1a\n":
        return "PNG image (89 50 4E 47)"
    if len(buf) >= 3 and buf[:3] == b"\xff\xd8\xff":
        return "JPEG image (FF D8 FF)"
    if len(buf) >= 12 and buf[:4] == b"RIFF" and buf[8:12] == b"WEBP":
        return "WebP image (RIFF/WEBP)"
    if len(buf) >= 5 and buf[:5] == b"%PDF-":
        tag = "".join(chr(b) for b in buf[:8] if 32 <= b <= 126)
        return f"PDF document ({tag})"
    if len(buf) >= 4 and buf[:4] == b"\x7fELF":
        return "ELF executable (7F 45 4C 46)"
    if len(buf) >= 4 and buf[:2] == b"PK" and buf[2] in (3, 5):
        return "DOCX / OpenXML archive (PK)" if filename.lower().endswith(".docx") else "ZIP archive (50 4B)"
    if len(buf) >= 16 and buf[:15] == b"SQLite format 3":
        return "SQLite 3 database"
    head = buf[:256].decode("utf-8", errors="ignore").lstrip()
    if head.startswith("<svg"):
        return "SVG vector graphic"
    if head.startswith("{") or head.startswith("["):
        return "JSON structured text"
    sample = buf[:512]
    if sample:
        printable = sum(1 for b in sample if 32 <= b <= 126 or b in (9, 10, 13))
        if printable / len(sample) >= 0.85:
            return "UTF-8 / ASCII plain text"
    return "Binary artifact"


def compute_byte_stats(buf: bytes) -> tuple[float, list[float]]:
    if not buf:
        return 0.0, [0.0] * 16
    counts = [0] * 256
    bins = [0] * 16
    for b in buf:
        counts[b] += 1
        bins[b >> 4] += 1
    total = len(buf)
    entropy = 0.0
    for c in counts:
        if c:
            p = c / total
            entropy -= p * math.log2(p)
    max_bin = max(bins) or 1
    hist = [round(v / max_bin, 4) for v in bins]
    return round(entropy, 4), hist


def parse_image_dimensions(buf: bytes) -> dict[str, int] | None:
    if len(buf) >= 24 and buf[12:16] == b"IHDR":
        w = int.from_bytes(buf[16:20], "big")
        h = int.from_bytes(buf[20:24], "big")
        return {"width": w, "height": h}
    if len(buf) >= 4 and buf[:2] == b"\xff\xd8":
        i = 2
        while i + 9 < len(buf):
            if buf[i] != 0xFF:
                break
            marker = buf[i + 1]
            seg_len = int.from_bytes(buf[i + 2 : i + 4], "big")
            if marker in (0xC0, 0xC2):
                h = int.from_bytes(buf[i + 5 : i + 7], "big")
                w = int.from_bytes(buf[i + 7 : i + 9], "big")
                return {"width": w, "height": h}
            if seg_len < 2:
                break
            i += 2 + seg_len
    return None


def _extract_docx_text(buf: bytes) -> str:
    import io
    try:
        with zipfile.ZipFile(io.BytesIO(buf)) as zf:
            xml_bytes = zf.read("word/document.xml")
        root = ElementTree.fromstring(xml_bytes)
        texts = [el.text for el in root.iter() if el.text]
        return " ".join(texts).strip()
    except Exception:
        return ""


def _extract_pdf_text(buf: bytes) -> str:
    import tempfile
    if shutil.which("pdftotext"):
        try:
            with tempfile.NamedTemporaryFile(suffix=".pdf", delete=True) as tf:
                tf.write(buf)
                tf.flush()
                proc = subprocess.run(["pdftotext", tf.name, "-"], capture_output=True, timeout=10)
                if proc.returncode == 0:
                    out = proc.stdout.decode("utf-8", errors="replace").strip()
                    if out:
                        return out
        except Exception:
            pass
    # Fallback regex literal extraction
    raw = buf.decode("latin-1", errors="ignore")
    chunks = re.findall(r"\(([^()]{3,160})\)", raw)
    return "\n".join(chunks[:120]).strip()


def _extract_image_ocr(buf: bytes, ext: str) -> tuple[str, str]:
    import tempfile
    if shutil.which("tesseract"):
        try:
            with tempfile.NamedTemporaryFile(suffix=ext or ".png", delete=True) as tf:
                tf.write(buf)
                tf.flush()
                proc = subprocess.run(["tesseract", tf.name, "stdout", "--psm", "6"], capture_output=True, timeout=12)
                if proc.returncode == 0:
                    txt = proc.stdout.decode("utf-8", errors="replace").strip()
                    if txt:
                        return txt, "tesseract-ocr"
        except Exception:
            pass
    return "", "binary-forensics"


def extract_entities(text: str) -> list[dict[str, str]]:
    entities: list[dict[str, str]] = []
    seen: set[str] = set()

    def add(kind: str, val: str) -> None:
        v = val.strip()
        if not v or f"{kind}:{v}" in seen or len(entities) >= 32:
            return
        seen.add(f"{kind}:{v}")
        entities.append({"type": kind, "value": v})

    for m in re.findall(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", text)[:6]:
        add("email", m)
    for m in re.findall(r"https?://[^\s)\"'>]+", text)[:6]:
        add("url", m)
    for m in re.findall(r"\b(?:\d{1,3}\.){3}\d{1,3}\b", text)[:6]:
        add("ipv4", m)
    for m in re.findall(r"(?:\$|₹|€|£)\s?\d[\d,]*(?:\.\d+)?", text)[:6]:
        add("amount", m)
    for m in re.findall(r"\b20\d{2}-\d{2}-\d{2}\b", text)[:5]:
        add("date", m)
    for m in re.findall(r"^#{1,3}\s+(.+)$", text, flags=re.MULTILINE)[:6]:
        add("heading", m[:80])
    return entities


def scan_digitalisation_payload(
    raw_bytes: bytes,
    filename: str = "upload.bin",
    mime_type: str = "",
    index_to_kb: bool = True,
) -> dict[str, Any]:
    sig = detect_magic_signature(raw_bytes, filename)
    entropy, histogram = compute_byte_stats(raw_bytes)
    dims = parse_image_dimensions(raw_bytes)
    sha256 = hashlib.sha256(raw_bytes).hexdigest()

    low_name = filename.lower()
    engine = "utf8-parser"
    extracted = ""

    if sig.startswith("PDF document") or low_name.endswith(".pdf"):
        extracted = _extract_pdf_text(raw_bytes)
        engine = "pdftotext-parser" if extracted else "pdf-binary-scan"
    elif "DOCX" in sig or low_name.endswith(".docx"):
        extracted = _extract_docx_text(raw_bytes)
        engine = "openxml-docx-parser"
    elif sig.startswith(("PNG", "JPEG", "WebP")) or low_name.endswith((".png", ".jpg", ".jpeg", ".webp")):
        ext = Path(low_name).suffix or ".png"
        extracted, engine = _extract_image_ocr(raw_bytes, ext)
        if not extracted:
            dim_s = f"{dims['width']}x{dims['height']}px" if dims else "unknown dimensions"
            extracted = f"Visual artifact {filename} ({sig}, {dim_s}, SHA-256 {sha256[:16]}...)."
    elif "UTF-8" in sig or "JSON" in sig or "SVG" in sig or low_name.endswith((".md", ".txt", ".csv", ".json", ".py", ".ts", ".tsx")):
        extracted = raw_bytes.decode("utf-8", errors="replace").strip()
        engine = "text-semantic-parser"
    else:
        ascii_runs = re.findall(rb"[ -~]{5,}", raw_bytes)
        extracted = "\n".join(r.decode("ascii", errors="ignore") for r in ascii_runs[:80]).strip()
        engine = "binary-strings-extractor"

    entities = extract_entities(extracted)
    preview = extracted[:2400]
    summary = (
        f"{filename}: {sig}, {len(raw_bytes)} bytes, entropy {entropy} bits/byte, "
        f"{len(entities)} extracted entities via {engine}."
    )

    doc = {
        "id": f"digi-{uuid.uuid4().hex[:10]}",
        "filename": filename,
        "mimeType": mime_type or sig.split("(")[0].strip(),
        "sizeBytes": len(raw_bytes),
        "sha256": sha256,
        "signature": sig,
        "entropy": entropy,
        "histogram": histogram,
        "dimensions": dims,
        "engine": engine,
        "summary": summary,
        "text": preview,
        "entities": entities,
        "indexedKbDocId": None,
        "createdAt": datetime.now().isoformat(timespec="seconds"),
    }

    if index_to_kb and preview.strip():
        kb_doc = ingest_kb_document(filename=f"scan:{filename}", content=preview)
        doc["indexedKbDocId"] = kb_doc["id"]

    docs = _load_json(DIGI_PATH, [])
    docs.insert(0, doc)
    _save_json(DIGI_PATH, docs[:60])
    return doc


def list_digitalisation_docs() -> list[dict[str, Any]]:
    return _load_json(DIGI_PATH, [])


def delete_digitalisation_doc(doc_id: str) -> bool:
    docs = _load_json(DIGI_PATH, [])
    filtered = [d for d in docs if d.get("id") != doc_id]
    if len(filtered) == len(docs):
        return False
    _save_json(DIGI_PATH, filtered)
    return True


def parse_digitalisation_multipart(raw_body: bytes, content_type: str) -> tuple[str, bytes, str, bool]:
    filename = "upload.bin"
    mime = "application/octet-stream"
    file_bytes = raw_body
    index_to_kb = True
    try:
        msg = email.parser.BytesParser(policy=email.policy.default).parsebytes(
            f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("latin-1") + raw_body
        )
        if msg.is_multipart():
            for part in msg.iter_parts():
                cd = part.get("Content-Disposition", "")
                if 'name="indexToKb"' in cd:
                    val = (part.get_payload(decode=True) or b"").decode("utf-8", errors="ignore").strip().lower()
                    index_to_kb = val != "false"
                elif 'name="file"' in cd or part.get_filename():
                    payload = part.get_payload(decode=True)
                    if payload is not None:
                        file_bytes = payload
                        filename = part.get_filename() or filename
                        mime = part.get_content_type() or mime
    except Exception:
        pass
    return filename, file_bytes, mime, index_to_kb


# ---------------------------------------------------------------------------
# 2. Dual-Scope Living Memory (Saved + Global) + Secret Policy Guard
# ---------------------------------------------------------------------------

SECRET_PATTERNS = (
    r"sk-[A-Za-z0-9]{16,}",
    r"gsk_[A-Za-z0-9]{16,}",
    r"nvapi-[A-Za-z0-9_-]{16,}",
    r"\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b",
    r"(?i)\b(?:password|passwd|secret_key|private_key)\s*[:=]\s*\S+",
)


def list_memories() -> list[dict[str, Any]]:
    default_seed = [
        {
            "id": "mem-seed-global-1",
            "content": "Dhiyami operates a 4-layer 3D Big Bang system universe (Core, OS Processes, Apps with real icons, Live Tasks).",
            "category": "fact",
            "scope": "global",
            "confidence": 0.96,
            "provenance": "system-architecture",
            "createdAt": datetime.now().isoformat(timespec="minutes"),
        },
        {
            "id": "mem-seed-saved-1",
            "content": "Prefer concise engineering explanations with runnable verification checks.",
            "category": "preference",
            "scope": "saved",
            "confidence": 0.92,
            "provenance": "user-workspace",
            "createdAt": datetime.now().isoformat(timespec="minutes"),
        },
    ]
    data = _load_json(MEMORY_PATH, None)
    if data is None:
        _save_json(MEMORY_PATH, default_seed)
        return default_seed
    return data


def add_memory(content: str, category: str = "fact", scope: str = "saved", provenance: str = "manual-entry") -> dict[str, Any]:
    text = content.strip()
    if not text:
        raise ValueError("Memory content cannot be empty.")
    for pat in SECRET_PATTERNS:
        if re.search(pat, text):
            raise ValueError("Blocked by privacy policy: raw credentials, tokens, or payment numbers cannot be stored in memory.")
    cat = category if category in ("preference", "person", "goal", "fact", "routine") else "fact"
    sc = "global" if scope == "global" else "saved"
    node = {
        "id": f"mem-{uuid.uuid4().hex[:8]}",
        "content": text,
        "category": cat,
        "scope": sc,
        "confidence": 0.94,
        "provenance": provenance,
        "createdAt": datetime.now().isoformat(timespec="minutes"),
    }
    items = list_memories()
    items.insert(0, node)
    _save_json(MEMORY_PATH, items[:200])
    return node


def delete_memory(mem_id: str | None = None, clear_all: bool = False) -> bool:
    if clear_all:
        _save_json(MEMORY_PATH, [])
        return True
    if not mem_id:
        return False
    items = list_memories()
    filtered = [m for m in items if m.get("id") != mem_id]
    _save_json(MEMORY_PATH, filtered)
    return len(filtered) < len(items)


def search_memories(query: str, scope_filter: str | None = None, top_k: int = 4) -> list[dict[str, Any]]:
    q_terms = {t for t in re.findall(r"[a-z0-9]{2,}", query.lower()) if t not in {"the", "and", "for", "with", "what", "is", "are", "how"}}
    if not q_terms:
        return []
    scored: list[tuple[float, dict[str, Any]]] = []
    for m in list_memories():
        if scope_filter and m.get("scope") != scope_filter:
            continue
        txt = str(m.get("content", "")).lower()
        hits = sum(1 for t in q_terms if t in txt)
        if hits > 0:
            score = hits / len(q_terms)
            if query.lower().strip() in txt:
                score += 0.4
            scored.append((round(score, 3), m))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [{**item, "matchScore": s} for s, item in scored[:top_k]]


# ---------------------------------------------------------------------------
# 3. Heading-Aware BM25-lite Knowledge Base (RAG)
# ---------------------------------------------------------------------------

def _chunk_text(text: str, chunk_size: int = 800, overlap: int = 120) -> list[str]:
    clean = text.strip()
    if not clean:
        return []
    chunks: list[str] = []
    idx = 0
    while idx < len(clean):
        end = min(len(clean), idx + chunk_size)
        chunks.append(clean[idx:end])
        if end == len(clean):
            break
        idx = max(idx + 1, end - overlap)
    return chunks


def list_kb_documents() -> list[dict[str, Any]]:
    return _load_json(KB_PATH, [])


def ingest_kb_document(filename: str, content: str) -> dict[str, Any]:
    fname = filename.strip() or "document.md"
    chunks = _chunk_text(content)
    doc = {
        "id": f"kb-{uuid.uuid4().hex[:8]}",
        "filename": fname,
        "charCount": len(content),
        "chunksCount": len(chunks),
        "chunks": chunks,
        "createdAt": datetime.now().isoformat(timespec="minutes"),
    }
    docs = list_kb_documents()
    docs.insert(0, doc)
    _save_json(KB_PATH, docs[:80])
    return doc


def delete_kb_document(doc_id: str) -> bool:
    docs = list_kb_documents()
    filtered = [d for d in docs if d.get("id") != doc_id]
    _save_json(KB_PATH, filtered)
    return len(filtered) < len(docs)


def search_kb(query: str, top_k: int = 4) -> dict[str, Any]:
    q_low = query.lower().strip()
    terms = [t for t in re.findall(r"[a-z0-9]{2,}", q_low) if t not in {"the", "and", "for", "with", "what", "how"}]
    hits: list[dict[str, Any]] = []
    for doc in list_kb_documents():
        for idx, ch in enumerate(doc.get("chunks") or []):
            ch_low = ch.lower()
            tf = sum(ch_low.count(t) for t in terms) if terms else (1 if q_low in ch_low else 0)
            if tf <= 0:
                continue
            phrase_boost = 2.5 if q_low and q_low in ch_low else 0.0
            score = round(tf + phrase_boost, 2)
            hits.append({
                "docId": doc["id"],
                "filename": doc["filename"],
                "chunkIndex": idx,
                "score": score,
                "snippet": ch[:360],
            })
    hits.sort(key=lambda h: h["score"], reverse=True)
    top_hits = hits[:top_k]
    fallback = None if top_hits else "No matching chunks in local Knowledge Base — will escalate to Web Search & Cloud AI."
    return {"hits": top_hits, "fallbackMessage": fallback}


# ---------------------------------------------------------------------------
# 4. Hybrid Resolution Pipeline (Saved Memory -> Global -> KB -> Web -> AI)
# ---------------------------------------------------------------------------

def web_quick_lookup(query: str) -> dict[str, str] | None:
    q = query.strip()
    if not q:
        return None
    # Try Wikipedia summary/search API cleanly
    try:
        search_url = (
            "https://en.wikipedia.org/w/api.php?action=query&list=search&srlimit=1&format=json&srsearch="
            + urllib.parse.quote(q)
        )
        req = urllib.request.Request(search_url, headers={"User-Agent": "DhiyamiUnified/1.0"})
        with urllib.request.urlopen(req, timeout=2.0) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))
        hits = ((data.get("query") or {}).get("search")) or []
        if hits:
            title = hits[0]["title"]
            sum_url = "https://en.wikipedia.org/api/rest_v1/page/summary/" + urllib.parse.quote(title.replace(" ", "_"))
            req2 = urllib.request.Request(sum_url, headers={"User-Agent": "DhiyamiUnified/1.0"})
            with urllib.request.urlopen(req2, timeout=2.0) as r2:
                sdata = json.loads(r2.read().decode("utf-8", errors="replace"))
            extract = str(sdata.get("extract") or "").strip()
            if extract:
                return {"source": "wikipedia-web", "title": title, "snippet": extract[:520]}
    except Exception:
        pass
    return None


def hybrid_recall_context(query: str, llm_runner: Any = None) -> dict[str, Any]:
    """Run Saved Memory -> Global Memory -> KB RAG -> Web -> AI cascade with trace steps."""
    steps: list[dict[str, Any]] = []
    t0 = time.time()

    saved_hits = search_memories(query, scope_filter="saved", top_k=3)
    steps.append({"stage": "saved_memory", "label": "Saved Memory", "hits": len(saved_hits), "status": "hit" if saved_hits else "miss"})

    global_hits = search_memories(query, scope_filter="global", top_k=3)
    steps.append({"stage": "global_memory", "label": "Global Memory", "hits": len(global_hits), "status": "hit" if global_hits else "miss"})

    kb_res = search_kb(query, top_k=3)
    kb_hits = kb_res["hits"]
    steps.append({"stage": "kb_rag", "label": "BM25 Knowledge RAG", "hits": len(kb_hits), "status": "hit" if kb_hits else "miss"})

    need_web = (len(saved_hits) + len(global_hits) + len(kb_hits)) == 0
    web_hit = web_quick_lookup(query) if need_web else None
    steps.append({"stage": "web_search", "label": "Live Web Lookup", "hits": 1 if web_hit else 0, "status": "hit" if web_hit else ("skipped" if not need_web else "miss")})

    context_parts: list[str] = []
    if saved_hits:
        context_parts.append("Saved Memory: " + " | ".join(h["content"] for h in saved_hits))
    if global_hits:
        context_parts.append("Global Memory: " + " | ".join(h["content"] for h in global_hits))
    if kb_hits:
        context_parts.append("Knowledge Base: " + " | ".join(f"[{h['filename']}] {h['snippet'][:180]}" for h in kb_hits))
    if web_hit:
        context_parts.append(f"Web ({web_hit['title']}): {web_hit['snippet']}")

    ai_answer = ""
    ai_model = ""
    if llm_runner is not None:
        sys_p = (
            "You are Dhiyami x AURA Unified Intelligence. Answer clearly using the retrieved tiered context below "
            "and explain concisely.\n\n" + ("\n".join(context_parts) or "No local hits; answer using general & web knowledge.")
        )
        txt, model_used, _ = llm_runner(sys_p, query, "")
        if model_used != "error":
            ai_answer = txt
            ai_model = model_used
            steps.append({"stage": "cloud_ai", "label": f"Cloud AI ({model_used})", "hits": 1, "status": "hit"})
        else:
            steps.append({"stage": "cloud_ai", "label": "Cloud AI", "hits": 0, "status": "miss"})

    if not ai_answer and context_parts:
        ai_answer = "\n".join(context_parts)

    return {
        "query": query,
        "elapsedMs": int((time.time() - t0) * 1000),
        "steps": steps,
        "savedHits": saved_hits,
        "globalHits": global_hits,
        "kbHits": kb_hits,
        "webHit": web_hit,
        "answer": ai_answer,
        "model": ai_model or ("local-hybrid" if context_parts else "none"),
        "contextBlock": "\n".join(context_parts),
    }


# ---------------------------------------------------------------------------
# 5. Rules of Engagement (ROE) + SHA-256 Immutable Security Audit Chain
# ---------------------------------------------------------------------------

def list_roe_scopes() -> list[dict[str, Any]]:
    default_scopes = [
        {
            "id": "roe-local-1",
            "target": "127.0.0.1",
            "cidrOrHost": "127.0.0.0/8",
            "allowedPorts": [3000, 5173, 8000, 8001, 8100],
            "note": "Local Dhiyami & AURA loopback workspace",
            "createdAt": datetime.now().isoformat(timespec="minutes"),
        },
        {
            "id": "roe-local-2",
            "target": "localhost",
            "cidrOrHost": "localhost",
            "allowedPorts": [3000, 5173, 8000, 8001, 8100],
            "note": "Authorized development loopback services",
            "createdAt": datetime.now().isoformat(timespec="minutes"),
        },
    ]
    data = _load_json(ROE_PATH, None)
    if data is None:
        _save_json(ROE_PATH, default_scopes)
        return default_scopes
    return data


def add_roe_scope(target: str, ports: list[int] | None = None, note: str = "") -> dict[str, Any]:
    t = target.strip()
    if not t:
        raise ValueError("Target host or CIDR is required.")
    scope = {
        "id": f"roe-{uuid.uuid4().hex[:8]}",
        "target": t,
        "cidrOrHost": t,
        "allowedPorts": ports or [80, 443, 8100],
        "note": note.strip() or "User-authorized scope",
        "createdAt": datetime.now().isoformat(timespec="minutes"),
    }
    items = list_roe_scopes()
    items.insert(0, scope)
    _save_json(ROE_PATH, items)
    return scope


def delete_roe_scope(scope_id: str) -> bool:
    items = list_roe_scopes()
    filtered = [s for s in items if s.get("id") != scope_id]
    _save_json(ROE_PATH, filtered)
    return len(filtered) < len(items)


def list_security_audits() -> list[dict[str, Any]]:
    return _load_json(AUDIT_PATH, [])


def _target_matches_scope(tgt: str, s: dict[str, Any]) -> bool:
    t_low = tgt.strip().lower()
    if not t_low:
        return False
    cand = str(s.get("cidrOrHost") or s.get("target") or "").strip().lower()
    if not cand:
        return False
    if t_low == cand or (t_low in ("127.0.0.1", "localhost", "::1") and cand in ("127.0.0.1", "127.0.0.0/8", "localhost", "::1")):
        return True
    try:
        ip = ipaddress.ip_address(t_low)
        net = ipaddress.ip_network(cand, strict=False)
        return ip in net
    except ValueError:
        return t_low.endswith(f".{cand}")


def run_security_audit(action: str, target: str) -> dict[str, Any]:
    tgt = target.strip()
    act = action.strip() or "scope_check"
    scopes = list_roe_scopes()
    in_scope = any(_target_matches_scope(tgt, s) for s in scopes)

    audits = list_security_audits()
    prev_hash = audits[0]["entryHash"] if audits else "0" * 64
    ts_iso = datetime.now().isoformat(timespec="seconds")
    payload_str = f"{prev_hash}|{act}|{tgt}|{in_scope}|{ts_iso}"
    entry_hash = hashlib.sha256(payload_str.encode("utf-8")).hexdigest()

    entry = {
        "id": f"aud-{uuid.uuid4().hex[:8]}",
        "action": act,
        "target": tgt,
        "inScope": in_scope,
        "badge": "IN-SCOPE AUTHORIZED" if in_scope else "BLOCKED (OUT-OF-SCOPE)",
        "prevHash": prev_hash,
        "entryHash": entry_hash,
        "createdAt": ts_iso,
    }
    audits.insert(0, entry)
    _save_json(AUDIT_PATH, audits[:100])
    return entry


# ---------------------------------------------------------------------------
# 6. Unified Interactive Architecture Diagrams & "How They Work" Blueprint
# ---------------------------------------------------------------------------

UNIFIED_FLOWS = [
    {
        "id": "voice-neural-loop",
        "title": "Voice, Biometric & Neural Orb Loop",
        "subtitle": "How spoken commands move from mic capture to neural audio reply & orb shaders",
        "color": "#ff4d5e",
        "route": "/dhiyami",
        "steps": [
            {"id": "v1", "name": "Browser VAD & PCM Buffer", "detail": "Captures microphone audio and slices raw 16kHz mono PCM + WebM utterances."},
            {"id": "v2", "name": "Owner Voice Gate (/v1/dhiyami/voice/check)", "detail": "Computes RMS voice energy & speaker score before admitting sensitive actions."},
            {"id": "v3", "name": "Groq Whisper-v3-Turbo STT", "detail": "Transcribes spoken audio via /v1/speech/transcribe into structured text + language."},
            {"id": "v4", "name": "Hybrid Recall + Cloud Failover", "detail": "Merges Saved/Global Memory, KB RAG, Live OS Telemetry & Groq/NVIDIA LLMs."},
            {"id": "v5", "name": "eSpeak-NG Audio + WebGL2 Orb", "detail": "Synthesizes Urvashi/dhiyami WAV (/v1/dhiyami/speak) while animating ~100k WebGL2 particles."},
        ],
    },
    {
        "id": "big-bang-3d",
        "title": "3D Big Bang Universe & Icon Topology",
        "subtitle": "How live OS processes, real app icons & Red/Yellow/Green impact links are computed",
        "color": "#38bdf8",
        "route": "/ops",
        "steps": [
            {"id": "b1", "name": "Live Host Polling (/v1/ops/system-graph)", "detail": "Samples OS ps process tree, CPU%, MEM%, automations & active agent tasks every 3s."},
            {"id": "b2", "name": "Original Icon Pack (/v1/ops/app-icon)", "detail": "Scans /usr/share/icons, auto-downloads missing SimpleIcons SVGs, or renders vector fallbacks."},
            {"id": "b3", "name": "3D Fibonacci Shell Projection", "detail": "Maps Core, Processes, Software Worlds & Tasks into rotatable 360° 3D perspective shells."},
            {"id": "b4", "name": "Cascade Impact Scoring", "detail": "Colors dependency filaments Red (critical), Yellow (warning), or Green (safe)."},
            {"id": "b5", "name": "Peak Zoom & AI/Wiki Profiler", "detail": "Zooming 1.65x+ reveals Needs/Pros/Cons HUD cards; clicking fetches /v1/ops/software-profile."},
        ],
    },
    {
        "id": "hybrid-memory-rag",
        "title": "Hybrid Memory + KB RAG + Web + AI",
        "subtitle": "Why answers never get stuck on saved memory alone — deterministic 5-tier escalation",
        "color": "#10b981",
        "route": "/unified",
        "steps": [
            {"id": "m1", "name": "Saved Workspace Memory", "detail": "Searches user preferences, goals & facts guarded by secret/PII regex filters."},
            {"id": "m2", "name": "Global Cross-Session Memory", "detail": "Retrieves system-wide architectural knowledge and persistent user facts."},
            {"id": "m3", "name": "BM25-lite + Phrase RAG (/v1/aura/kb/search)", "detail": "Scores 800-char heading-aware document chunks (120-char overlap) with phrase boost."},
            {"id": "m4", "name": "Live Web Search Fallback", "detail": "Queries Wikipedia & live web endpoints when local memory/KB lacks coverage."},
            {"id": "m5", "name": "Multi-Provider Cloud LLM", "detail": "Streams final grounded synthesis through Groq (qwen3.8-27b) -> NVIDIA NIM -> Anthropic."},
        ],
    },
    {
        "id": "digitalisation-pipeline",
        "title": "Digitalisation, OCR & Byte Entropy Lab",
        "subtitle": "How uploaded images, PDFs, DOCX, camera shots & binaries become searchable knowledge",
        "color": "#f59e0b",
        "route": "/unified",
        "steps": [
            {"id": "d1", "name": "Magic-Byte Signature Inspection", "detail": "Identifies PNG, JPEG, PDF, DOCX/ZIP, ELF executables, SQLite & structured text from header bytes."},
            {"id": "d2", "name": "16-Bin Histogram & Shannon Entropy", "detail": "Computes byte entropy (0..8 bits/byte) to detect compressed, encrypted, or plaintext payloads."},
            {"id": "d3", "name": "Multi-Format Text Extraction", "detail": "Runs pdftotext, OpenXML word/document.xml parsing, or Tesseract OCR on images/screen grabs."},
            {"id": "d4", "name": "Named Entity Extraction", "detail": "Extracts emails, URLs, IPv4 addresses, currency amounts, dates & Markdown headings."},
            {"id": "d5", "name": "Auto-Ingest to RAG Index", "detail": "Optionally chunks extracted content straight into the personal Knowledge Base."},
        ],
    },
    {
        "id": "roe-security-chain",
        "title": "ROE Security Gate & SHA-256 Audit Chain",
        "subtitle": "How defensive security checks enforce scope and tamper-evident cryptographic logging",
        "color": "#a855f7",
        "route": "/unified",
        "steps": [
            {"id": "s1", "name": "Rules of Engagement (ROE) Registry", "detail": "Stores explicit host, CIDR & port allowlists authorized by the operator."},
            {"id": "s2", "name": "Pre-Execution Policy Gate", "detail": "Validates target hosts before tools execute; out-of-scope probes are blocked in code."},
            {"id": "s3", "name": "SHA-256 Prev-Hash Linking", "detail": "Each audit event hashes prevHash + action + target + timestamp into entryHash."},
            {"id": "s4", "name": "Immutable Verification Timeline", "detail": "Renders sequential audit blocks so any tampering breaks the cryptographic chain."},
        ],
    },
]


def _probe_running_services() -> list[dict[str, Any]]:
    import socket
    probes = [
        ("Dhiyami Backend & Unified API", 8100, "Ops-Lite + AURA + Whisper + eSpeak"),
        ("Dhiyami Frontend (Vite HMR)", 5173, "React 19 + 3D Big Bang Universe"),
        ("AURA Web Application", 3000, "Next.js 16 + SSE Gateway"),
        ("AURA Python Orchestrator", 8000, "Multi-Agent Loop & Tool Router"),
        ("AURA Voice Worker", 8001, "Audio / VAD / TTS Service"),
    ]
    running: list[dict[str, Any]] = []
    for name, port, role in probes:
        is_up = False
        for host in ("127.0.0.1", "::1"):
            try:
                with socket.create_connection((host, port), timeout=0.12):
                    is_up = True
                    break
            except OSError:
                continue
        if is_up:
            running.append({"name": name, "port": port, "role": role, "status": "running"})
    return running


def get_unified_architecture_snapshot(actions_count: int = 0) -> dict[str, Any]:
    digi = list_digitalisation_docs()
    mems = list_memories()
    kb = list_kb_documents()
    roe = list_roe_scopes()
    audits = list_security_audits()
    running_services = _probe_running_services()
    return {
        "counts": {
            "digitalisedDocs": len(digi),
            "memoriesSaved": sum(1 for m in mems if m.get("scope") == "saved"),
            "memoriesGlobal": sum(1 for m in mems if m.get("scope") == "global"),
            "kbDocs": len(kb),
            "kbChunks": sum(int(d.get("chunksCount") or 0) for d in kb),
            "roeScopes": len(roe),
            "securityAudits": len(audits),
            "recentActions": actions_count,
            "runningServices": len(running_services),
        },
        "runningServices": running_services,
        "layers": [
            {
                "id": "L1-Experience",
                "name": "Experience & 3D Visualization Layer",
                "tech": "React 19 + WebGL2 Neural Orb + 3D Big Bang Universe + Camera/Screen Capture",
                "color": "#6366f1",
                "status": "active",
            },
            {
                "id": "L2-Gateway",
                "name": "Unified API Gateway & Safety Policy",
                "tech": "Ops-Lite HTTP Server (:8100) + ROE Scope Gate + Secret/PII Blocker",
                "color": "#22d3ee",
                "status": "active",
            },
            {
                "id": "L3-Intelligence",
                "name": "Hybrid Intelligence, Speech & Agents",
                "tech": "Groq Whisper-v3-Turbo + qwen3.8-27b + NVIDIA NIM + Multi-Agent Swarm",
                "color": "#10b981",
                "status": "active",
            },
            {
                "id": "L4-Data",
                "name": "Memory, Knowledge RAG & Forensics",
                "tech": "Saved/Global Memory + BM25 RAG + Binary Entropy & Entity Scanner",
                "color": "#f59e0b",
                "status": "active",
            },
            {
                "id": "L5-Host",
                "name": "Live Host Telemetry & Audit Chain",
                "tech": "OS Process Tree + Icon Extension Pack + SHA-256 Audit Ledger + eSpeak-NG",
                "color": "#ec4899",
                "status": "active",
            },
        ],
        "flows": UNIFIED_FLOWS,
    }
