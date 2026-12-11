#!/usr/bin/env python3
"""Extract plain text, metadata and a chapter outline from a local book file.

Outputs (in --out):
  full_text.txt   normalized text of the whole book
  metadata.json   title/author if found, encoding, size, token estimate, warnings
  outline.json    headings with the line number where each starts in full_text.txt
  chapters/       one text file per top-level chapter (when >= 2 chapters are located)

Supported: .txt .md .html .htm .xhtml .epub .docx .pdf (pdf needs pypdf or pdftotext)
Text files may be UTF-8, UTF-16 or GB18030/GBK/Big5; the encoding is detected.
Standard library only, except the optional PDF backends.
"""
import argparse
import html
import json
import posixpath
import re
import shutil
import subprocess
import sys
import zipfile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote
from xml.etree import ElementTree as ET

BLOCK_TAGS = {"p", "div", "br", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "section", "blockquote", "pre"}
CN_NUM = "一二三四五六七八九十百千零〇两"
HEADING_PATTERNS = [
    re.compile(rf"^第[{CN_NUM}\d]+[章节篇部卷回讲课](\s|$|[:：、])"),
    re.compile(rf"^[{CN_NUM}]{{1,3}}、\S"),
    re.compile(r"^(chapter|part|book|lecture|lesson)\s+([\dIVXLC]+|[a-z]+)\b", re.IGNORECASE),
    re.compile(r"^[IVXLC]{1,6}\.\s+\S"),  # roman numerals must be upper case
    re.compile(r"^\d{1,2}(\.\d{1,2})?\s+[A-Z一-鿿]"),  # "3 Title" / "3.2 Title", not "3. buy milk"
]
FONT_OBFUSCATION = ("http://www.idpf.org/2008/embedding", "http://ns.adobe.com/pdf/enc#RC")
GUTENBERG_START = re.compile(r"^\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG.*$", re.IGNORECASE | re.MULTILINE)
GUTENBERG_END = re.compile(r"^\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG.*$", re.IGNORECASE | re.MULTILINE)


def fail(msg: str):
    raise SystemExit(f"extract_text: {msg}")


def decode_bytes(data: bytes):
    """Return (text, encoding). Handles BOMs, UTF-8, GB18030 (GBK/GB2312) and Big5."""
    for bom, enc in ((b"\xef\xbb\xbf", "utf-8-sig"), (b"\xff\xfe\x00\x00", "utf-32"), (b"\x00\x00\xfe\xff", "utf-32"),
                     (b"\xff\xfe", "utf-16"), (b"\xfe\xff", "utf-16")):
        if data.startswith(bom):
            return data.decode(enc, errors="replace"), enc
    sample = data[:4000]
    if sample and sample.count(b"\x00") > len(sample) // 4:  # BOM-less UTF-16
        enc = "utf-16-le" if sample[1::2].count(0) > sample[0::2].count(0) else "utf-16-be"
        return data.decode(enc, errors="replace"), enc
    for enc in ("utf-8", "gb18030", "big5"):
        try:
            return data.decode(enc), enc
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace"), "utf-8 (lossy)"


class _TextParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts, self.headings, self._skip, self._in_heading = [], [], 0, None
        self._heading_buf, self._in_title, self.title = [], False, ""

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self._skip += 1
        if tag == "title":
            self._in_title = True
        if tag in BLOCK_TAGS:
            self.parts.append("\n")
        if tag in ("h1", "h2", "h3"):
            self._in_heading, self._heading_buf = tag, []

    def handle_endtag(self, tag):
        if tag in ("script", "style") and self._skip:
            self._skip -= 1
        if tag == "title":
            self._in_title = False
        if tag == self._in_heading:
            text = " ".join("".join(self._heading_buf).split())
            if text:
                self.headings.append({"level": int(tag[1]), "title": text})
            self._in_heading = None
        if tag in BLOCK_TAGS:
            self.parts.append("\n")

    def handle_data(self, data):
        if self._in_title:
            self.title += data
            return
        if self._skip:
            return
        self.parts.append(data)
        if self._in_heading:
            self._heading_buf.append(data)


def html_to_text(markup: str):
    parser = _TextParser()
    parser.feed(markup)
    parser.close()
    return html.unescape("".join(parser.parts)), parser.headings, " ".join(parser.title.split())


def local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def attr(el, name: str):
    """Namespace-agnostic attribute lookup (w:val, opf:file-as ...)."""
    for key, value in el.attrib.items():
        if local(key) == name:
            return value
    return None


def open_zip(path: Path, kind: str) -> zipfile.ZipFile:
    try:
        return zipfile.ZipFile(path)
    except zipfile.BadZipFile:
        fail(f"{path.name} is not a valid {kind} file (damaged, or not really a {kind}).")


def epub_drm_files(zf: zipfile.ZipFile) -> list:
    """Content files encrypted by DRM. Font obfuscation is harmless and ignored."""
    if "META-INF/encryption.xml" not in zf.namelist():
        return []
    root = ET.fromstring(zf.read("META-INF/encryption.xml"))
    locked = []
    for data in (el for el in root.iter() if local(el.tag) == "EncryptedData"):
        method = next((attr(el, "Algorithm") for el in data.iter() if local(el.tag) == "EncryptionMethod"), "")
        uri = next((attr(el, "URI") for el in data.iter() if local(el.tag) == "CipherReference"), "") or ""
        if method in FONT_OBFUSCATION or re.search(r"\.(otf|ttf|woff2?)$", uri, re.IGNORECASE):
            continue
        locked.append(uri or "?")
    return locked


def read_epub(path: Path):
    meta, texts, headings = {}, [], []
    with open_zip(path, "EPUB") as zf:
        locked = epub_drm_files(zf)
        if locked:
            fail(f"{path.name} is DRM-protected ({len(locked)} encrypted content files). "
                 "Ask the user for a DRM-free copy they own, or use the secondary-source route.")
        try:
            container = ET.fromstring(zf.read("META-INF/container.xml"))
            opf_path = next(el.get("full-path") for el in container.iter() if local(el.tag) == "rootfile")
            opf = ET.fromstring(zf.read(opf_path))
        except (KeyError, StopIteration, ET.ParseError):
            fail(f"{path.name}: cannot read the EPUB package (container.xml / OPF missing or broken).")
        base = posixpath.dirname(opf_path)
        for el in opf.iter():
            name = local(el.tag)
            if name in ("title", "creator", "language", "date", "publisher", "identifier") and el.text:
                key = "author" if name == "creator" else name
                meta.setdefault(key, el.text.strip())
        manifest = {el.get("id"): el.get("href") for el in opf.iter() if local(el.tag) == "item"}
        spine = [el.get("idref") for el in opf.iter() if local(el.tag) == "itemref"]
        for idref in spine:
            href = manifest.get(idref)
            if not href:
                continue
            member = posixpath.normpath(posixpath.join(base, unquote(href.split("#", 1)[0])))
            try:
                raw, _ = decode_bytes(zf.read(member))
            except KeyError:
                continue
            text, heads, _ = html_to_text(raw)
            texts.append(text)
            headings.extend(heads)
    return "\n".join(texts), meta, headings


def read_docx(path: Path):
    meta = {}
    with open_zip(path, "DOCX") as zf:
        names = zf.namelist()
        if "word/document.xml" not in names:
            fail(f"{path.name}: word/document.xml missing; not a Word document.")
        doc = ET.fromstring(zf.read("word/document.xml"))
        if "docProps/core.xml" in names:
            for el in ET.fromstring(zf.read("docProps/core.xml")).iter():
                name = local(el.tag)
                if name in ("title", "creator") and el.text:
                    meta["author" if name == "creator" else name] = el.text.strip()
        # Map style ids to names: localized Word uses ids like "1" for the style named "heading 1".
        style_names = {}
        if "word/styles.xml" in names:
            for st in ET.fromstring(zf.read("word/styles.xml")).iter():
                if local(st.tag) == "style":
                    name_el = next((c for c in st if local(c.tag) == "name"), None)
                    style_names[attr(st, "styleId") or ""] = (attr(name_el, "val") if name_el is not None else "") or ""
    lines, headings = [], []
    for para in doc.iter():
        if local(para.tag) != "p":
            continue
        parts = []
        for node in para.iter():
            tag = local(node.tag)
            if tag == "t":
                parts.append(node.text or "")
            elif tag == "tab":
                parts.append(" ")
            elif tag in ("br", "cr"):
                parts.append("\n")
        text = "".join(parts)
        style_id = next((attr(s, "val") for s in para.iter() if local(s.tag) == "pStyle"), "") or ""
        style = f"{style_id} {style_names.get(style_id, '')}".lower()
        hm = re.search(r"(heading|标题|titre|überschrift)\s*(\d)", style)
        if text.strip() and (hm or re.fullmatch(r"\s*title\s*", style_names.get(style_id, "").lower())):
            headings.append({"level": int(hm.group(2)) if hm else 1, "title": " ".join(text.split())})
        lines.append(text)
    return "\n".join(lines), meta, headings


def pdf_outline(reader) -> list:
    out = []

    def walk(items, level):
        for item in items:
            if isinstance(item, list):
                walk(item, level + 1)
                continue
            try:
                page = reader.get_destination_page_number(item)
            except Exception:
                page = None
            title = " ".join(str(getattr(item, "title", "")).split())
            if title:
                out.append({"level": level, "title": title, "page": page})

    try:
        walk(reader.outline, 1)
    except Exception:
        return []
    return out


def read_pdf(path: Path):
    meta = {}
    try:
        from pypdf import PdfReader  # type: ignore
        from pypdf.errors import PdfReadError  # type: ignore
    except ImportError:
        PdfReader = None
    if PdfReader is not None:
        try:
            reader = PdfReader(str(path))
            if reader.is_encrypted and not reader.decrypt(""):
                fail(f"{path.name} is password-protected. Ask the user for an unlocked copy.")
            info = reader.metadata or {}
            if info.get("/Title"):
                meta["title"] = str(info["/Title"])
            if info.get("/Author"):
                meta["author"] = str(info["/Author"])
            pages = []
            for page in reader.pages:
                try:
                    pages.append(page.extract_text() or "")
                except Exception:  # one broken page should not lose the book
                    pages.append("")
            headings = pdf_outline(reader)
            meta["pages"] = len(pages)
            text = "\f".join(pages)
            if text.strip() or not shutil.which("pdftotext"):
                return text, meta, headings
        except SystemExit:
            raise
        except PdfReadError as exc:
            if not shutil.which("pdftotext"):
                fail(f"{path.name}: pypdf cannot read it ({exc}). The file may be damaged.")
        except Exception as exc:  # e.g. AES encryption without the cryptography package
            if not shutil.which("pdftotext"):
                fail(f"{path.name}: pypdf failed ({type(exc).__name__}: {exc}). Convert the book to TXT/EPUB.")
    if shutil.which("pdftotext"):
        proc = subprocess.run(["pdftotext", "-layout", str(path), "-"], capture_output=True, text=True)
        if proc.returncode != 0:
            fail(f"pdftotext failed on {path.name}: {proc.stderr.strip()[:200]}")
        return proc.stdout, meta, []
    fail("PDF needs `pypdf` (pip install pypdf) or the `pdftotext` command. Or convert the book to TXT/EPUB.")


def normalize(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("﻿", "")
    text = re.sub(r"[ \t　\xa0]+", " ", text)
    text = re.sub(r"\n[ \t]+", "\n", text)
    return re.sub(r"\n\s*\n\s*\n+", "\n\n", text).strip() + "\n"


def strip_gutenberg(text: str):
    start, end = GUTENBERG_START.search(text), GUTENBERG_END.search(text)
    if start and end and end.start() > start.end():
        return text[start.end():end.start()], True
    return text, False


def key(s: str) -> str:
    return re.sub(r"\W+", "", s).lower()


def guess_headings(lines: list) -> list:
    found = []
    for i, line in enumerate(lines):
        s = line.strip()
        if not 2 <= len(s) <= 50 or s.endswith(("。", "，", "；", "：", ",", ";", ":")):
            continue
        if any(p.match(s) for p in HEADING_PATTERNS):
            found.append({"level": 1, "title": s, "line": i + 1})
    # Drop tables of contents: 3+ heading-like lines packed within 2 lines of each other.
    kept, cluster = [], []
    for h in found + [{"line": float("inf")}]:
        if cluster and h["line"] - cluster[-1]["line"] > 2:
            if len(cluster) < 3:
                kept.extend(cluster)
            else:  # the book's first real heading often sits right after the TOC, one blank line further
                gaps = [b["line"] - a["line"] for a, b in zip(cluster, cluster[1:])]
                if gaps[-1] > min(gaps[:-1]):
                    kept.append(cluster[-1])
            cluster = []
        cluster.append(h)
    return kept


def locate(headings: list, lines: list) -> list:
    """Attach the 1-based line where each heading starts in full_text.txt.

    Walks backwards and takes the last match before the next heading, so a table of
    contents at the front of the book does not capture the chapter positions.
    """
    index = {}
    for i, line in enumerate(lines):
        k = key(line)
        if k and len(line) <= 120:
            index.setdefault(k, []).append(i + 1)
    limit = len(lines) + 1
    for h in reversed(headings):
        if h.get("line"):
            limit = h["line"]
            continue
        hits = [n for n in index.get(key(h["title"]), []) if n < limit]
        h["line"] = hits[-1] if hits else None
        if hits:
            limit = hits[-1]
    return headings


def write_chapters(out: Path, lines: list, headings: list) -> int:
    located = [h for h in headings if h.get("line")]
    if not located:
        return 0
    levels = sorted({h["level"] for h in located})
    top = next((lv for lv in levels if sum(1 for h in located if h["level"] == lv) >= 2), None)
    if top is None:
        return 0
    starts = sorted({h["line"]: h for h in located if h["level"] == top}.values(), key=lambda h: h["line"])
    chap_dir = out / "chapters"
    if chap_dir.exists():
        shutil.rmtree(chap_dir)
    chap_dir.mkdir()
    bounds = [(1, "front-matter")] + [(h["line"], h["title"]) for h in starts]
    written = 0
    for n, (begin, title) in enumerate(bounds):
        end = bounds[n + 1][0] if n + 1 < len(bounds) else len(lines) + 1
        body = "\n".join(lines[begin - 1:end - 1]).strip()
        if not body:
            continue
        slug = re.sub(r"[^\w]+", "-", title).strip("-")[:40] or "part"
        (chap_dir / f"{n:02d}-{slug}.txt").write_text(body + "\n", encoding="utf-8")
        written += 1
    return written


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("book", help="Path to the book file")
    ap.add_argument("--out", required=True, help="Work directory for extracted output (not part of the generated skill)")
    ap.add_argument("--keep-boilerplate", action="store_true", help="Keep Project Gutenberg license header/footer")
    args = ap.parse_args()

    src = Path(args.book).expanduser().resolve()
    if not src.is_file():
        fail(f"file not found: {src}")
    out = Path(args.out).expanduser().resolve()
    out.mkdir(parents=True, exist_ok=True)

    ext = src.suffix.lower()
    meta, headings, notes = {}, [], []
    if ext == ".epub":
        text, meta, headings = read_epub(src)
    elif ext == ".docx":
        text, meta, headings = read_docx(src)
    elif ext == ".pdf":
        text, meta, headings = read_pdf(src)
    elif ext in (".html", ".htm", ".xhtml"):
        raw, meta["encoding"] = decode_bytes(src.read_bytes())
        text, headings, title = html_to_text(raw)
        if title:
            meta["title"] = title
    elif ext in (".txt", ".md", ".markdown", ".rst", ".text"):
        text, meta["encoding"] = decode_bytes(src.read_bytes())
    elif ext in (".mobi", ".azw", ".azw3", ".kfx", ".fb2", ".djvu", ".doc", ".rtf", ".pages"):
        fail(f"{ext} is not supported directly. Convert it to EPUB/PDF/DOCX/TXT first "
             "(for example with Calibre's `ebook-convert book{ext} book.epub`, or macOS `textutil -convert txt`).")
    else:
        fail(f"unsupported format: {ext or '(none)'}. Use PDF, EPUB, DOCX, TXT, MD or HTML.")
    if meta.get("encoding", "").endswith("(lossy)"):
        notes.append("Text encoding could not be detected; some characters may be garbled.")

    page_starts = []
    if ext == ".pdf" and "\f" in text:  # remember where each page begins, for outline line numbers
        pages = text.split("\f")
        text = "\n\n".join(f"\x01{i}\x01\n{p}" for i, p in enumerate(pages))

    if not args.keep_boilerplate:
        text, stripped = strip_gutenberg(text)
        if stripped:
            notes.append("Project Gutenberg license header/footer removed (use --keep-boilerplate to keep it).")
    text = normalize(text)
    lines = text.splitlines()
    if ext == ".pdf":
        clean = []
        for line in lines:
            m = re.fullmatch(r"\x01(\d+)\x01", line.strip())
            if m:
                page_starts.append(len(clean) + 1)
                continue
            clean.append(line)
        lines = clean
        text = "\n".join(lines).strip() + "\n"
        for h in headings:
            p = h.pop("page", None)
            if p is not None and p < len(page_starts):
                h["line"] = page_starts[p]

    if ext in (".md", ".markdown"):
        headings = [
            {"level": len(m.group(1)), "title": m.group(2).strip(), "line": i + 1}
            for i, line in enumerate(lines)
            for m in [re.match(r"^(#{1,3})\s+(.+)$", line)] if m
        ]
    if not headings:
        headings = guess_headings(lines)
        if len(headings) > 400:
            notes.append(f"{len(headings)} heading-like lines found; the outline is unreliable, read by line ranges instead.")
            headings = []
    headings = locate(headings, lines)
    chapters = write_chapters(out, lines, headings)

    chars = len(text)
    cjk = len(re.findall(r"[一-鿿㐀-䶿]", text))
    words = len(re.findall(r"[A-Za-z]+", text))
    meta.update({
        "source_file": src.name,
        "format": ext.lstrip("."),
        "characters": chars,
        "lines": len(lines),
        "cjk_characters": cjk,
        "latin_words": words,
        "estimated_tokens": int(cjk + (chars - cjk) / 4),
        "headings_found": len(headings),
        "headings_located": sum(1 for h in headings if h.get("line")),
        "chapter_files": chapters,
    })
    if chars < 2000:
        notes.append("Very little text extracted; the file may be scanned images (needs OCR) or DRM-protected.")
    elif ext == ".pdf" and meta.get("pages") and chars / meta["pages"] < 200:
        notes.append("Under 200 characters per page; parts of the PDF may be scanned images that need OCR.")
    if notes:
        meta["warnings"] = notes

    (out / "full_text.txt").write_text(text, encoding="utf-8")
    (out / "metadata.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    (out / "outline.json").write_text(json.dumps(headings, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"ok": True, "out": str(out), **meta}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
