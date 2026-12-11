#!/usr/bin/env python3
"""Render reports/book-skill-report.md into a standalone, readable HTML page.

Supports the Markdown the report template uses: headings, paragraphs, lists,
tables, blockquotes, fenced code, bold/italic/code/links. No dependencies.
Usage: render_report.py <report.md> [--out <report.html>]
"""
import argparse
import html
import re
import sys
from pathlib import Path

CSS = """
:root{--ink:#1f2328;--muted:#5b6470;--line:#e4e1da;--paper:#fbfaf7;--accent:#8a4b2a;--soft:#f3efe7}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.75 -apple-system,"PingFang SC","Hiragino Sans GB","Noto Sans CJK SC","Microsoft YaHei",sans-serif}
.layout{display:grid;grid-template-columns:220px minmax(0,760px);gap:48px;max-width:1080px;margin:0 auto;padding:48px 24px 96px}
nav{position:sticky;top:32px;align-self:start;font-size:14px}
nav b{display:block;color:var(--muted);font-weight:600;margin-bottom:8px;letter-spacing:.04em}
nav a{display:block;color:var(--muted);text-decoration:none;padding:4px 0 4px 10px;border-left:2px solid var(--line)}
nav a:hover{color:var(--accent);border-color:var(--accent)}
h1{font-family:"Songti SC","Noto Serif CJK SC",Georgia,serif;font-size:34px;line-height:1.3;margin:0 0 8px}
.meta{color:var(--muted);font-size:14px;margin-bottom:32px}
h2{font-size:22px;margin:48px 0 12px;padding-top:12px;border-top:1px solid var(--line)}
h3{font-size:18px;margin:28px 0 8px;color:var(--accent)}
h4{font-size:16px;margin:20px 0 6px}
p,ul,ol{margin:0 0 14px}
li{margin:4px 0}
blockquote{margin:16px 0;padding:10px 16px;background:var(--soft);border-left:3px solid var(--accent);color:#3d4248}
table{width:100%;border-collapse:collapse;margin:16px 0 20px;font-size:15px}
th,td{text-align:left;vertical-align:top;padding:9px 12px;border-bottom:1px solid var(--line)}
th{background:var(--soft);font-weight:600}
th:first-child,td:first-child{min-width:6.5em}
code{font-family:"SF Mono",Menlo,Consolas,monospace;font-size:.9em;background:var(--soft);padding:1px 5px;border-radius:4px}
pre{background:#f1ede4;padding:14px 16px;border-radius:6px;overflow:auto;line-height:1.5}
pre code{background:none;padding:0}
a{color:var(--accent)}
@media (max-width:860px){.layout{grid-template-columns:1fr;gap:0}nav{display:none}}
@media print{nav{display:none}.layout{display:block;padding:0}body{background:#fff}}
"""


def inline(text: str) -> str:
    codes = []

    def stash(m):
        codes.append(f"<code>{html.escape(m.group(1))}</code>")
        return f"\x00{len(codes) - 1}\x00"

    text = re.sub(r"`([^`]+)`", stash, text)
    text = html.escape(text, quote=False)
    text = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", text)
    text = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<em>\1</em>", text)
    text = re.sub(
        r"\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)",
        lambda m: f'<a href="{m.group(2).replace(chr(34), "&quot;")}">{m.group(1)}</a>'
        if re.match(r"^(https?:|mailto:|#|\.{0,2}/|[\w-]+\.)", m.group(2))
        else m.group(1),
        text,
    )
    text = re.sub(r"&lt;br\s*/?&gt;", "<br>", text)
    return re.sub(r"\x00(\d+)\x00", lambda m: codes[int(m.group(1))], text)


def split_row(line: str) -> list:
    return [c.strip() for c in line.strip().strip("|").split("|")]


def slugify(text: str, used: set) -> str:
    base = re.sub(r"[^\w一-鿿]+", "-", text).strip("-").lower() or "section"
    slug, n = base, 2
    while slug in used:
        slug, n = f"{base}-{n}", n + 1
    used.add(slug)
    return slug


LIST_RE = re.compile(r"^(\s*)([-*+]|\d+[.)])\s+(.*)$")


def indent_of(line: str) -> int:
    return len(line.expandtabs(4)) - len(line.expandtabs(4).lstrip())


def render_list(lines: list, i: int):
    """Render a (possibly nested) list starting at lines[i]; return (html, next index)."""
    first = LIST_RE.match(lines[i])
    base = indent_of(lines[i])
    ordered = first.group(2)[0].isdigit()
    start = int(re.match(r"\d+", first.group(2)).group()) if ordered else 1
    items = []  # each: [text parts, child html list]
    while i < len(lines):
        line = lines[i]
        if not line.strip():
            # a blank line continues the list only if the next item keeps the same type and depth
            nxt = i + 1
            m2 = LIST_RE.match(lines[nxt]) if nxt < len(lines) else None
            if m2 and indent_of(lines[nxt]) >= base and m2.group(2)[0].isdigit() == ordered:
                i = nxt
                continue
            break
        m = LIST_RE.match(line)
        ind = indent_of(line)
        if m and ind > base and items:
            child, i = render_list(lines, i)
            items[-1][1].append(child)
            continue
        if m and ind == base or (m and ind < base and not items):
            if m.group(2)[0].isdigit() != ordered:
                break
            items.append([[m.group(3)], []])
            i += 1
            continue
        if m and ind < base:
            break
        if ind > base and items:  # continuation line of the current item
            items[-1][0].append(line.strip())
            i += 1
            continue
        break
    tag = "ol" if ordered else "ul"
    attr = f' start="{start}"' if ordered and start != 1 else ""
    lis = "".join(f"<li>{inline(' '.join(parts))}{''.join(kids)}</li>" for parts, kids in items)
    return f"<{tag}{attr}>{lis}</{tag}>", i


def render(md: str):
    lines = md.splitlines()
    out, toc, used = [], [], set()
    title = None
    i = 0
    while i < len(lines):
        line = lines[i]
        stripped = line.strip()
        if not stripped:
            i += 1
            continue
        if stripped.startswith("```"):
            lang = stripped[3:].strip()
            body = []
            i += 1
            while i < len(lines) and not lines[i].strip().startswith("```"):
                body.append(lines[i])
                i += 1
            i += 1
            cls = f' class="language-{html.escape(lang)}"' if lang else ""
            out.append(f"<pre><code{cls}>{html.escape(chr(10).join(body))}</code></pre>")
            continue
        m = re.match(r"^(#{1,6})\s+(.+)$", stripped)
        if m:
            level, text = len(m.group(1)), m.group(2).strip()
            if level == 1 and title is None:
                title = text
                i += 1
                continue
            anchor = slugify(text, used)
            if level == 2:
                toc.append((anchor, text))
            out.append(f'<h{level} id="{anchor}">{inline(text)}</h{level}>')
            i += 1
            continue
        if re.fullmatch(r"(\*\s*){3,}|(-\s*){3,}|(_\s*){3,}", stripped):
            out.append("<hr>")
            i += 1
            continue
        if stripped.startswith("|") and i + 1 < len(lines) and re.match(r"^\s*\|?\s*:?-{2,}", lines[i + 1]):
            head = split_row(stripped)
            i += 2
            rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                rows.append(split_row(lines[i]))
                i += 1
            th = "".join(f"<th>{inline(c)}</th>" for c in head)
            trs = "".join("<tr>" + "".join(f"<td>{inline(c)}</td>" for c in r) + "</tr>" for r in rows)
            out.append(f"<table><thead><tr>{th}</tr></thead><tbody>{trs}</tbody></table>")
            continue
        if stripped.startswith(">"):
            body = []
            while i < len(lines) and lines[i].strip().startswith(">"):
                body.append(lines[i].strip()[1:].strip())
                i += 1
            out.append(f"<blockquote>{inline(' '.join(body))}</blockquote>")
            continue
        if LIST_RE.match(line):
            html_list, i = render_list(lines, i)
            out.append(html_list)
            continue
        para = [stripped]
        i += 1
        while i < len(lines) and lines[i].strip() and not re.match(r"^\s*(#{1,6}\s|\||>|```|[-*+]\s|\d+[.)]\s|---+\s*$)", lines[i]):
            para.append(lines[i].strip())
            i += 1
        out.append(f"<p>{inline(' '.join(para))}</p>")
    return title or "Book Skill Report", toc, "\n".join(out)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("report_md")
    ap.add_argument("--out")
    args = ap.parse_args()
    src = Path(args.report_md).expanduser().resolve()
    if not src.is_file():
        raise SystemExit(f"Report not found: {src}")
    title, toc, body = render(src.read_text(encoding="utf-8"))
    nav = "".join(f'<a href="#{a}">{html.escape(t)}</a>' for a, t in toc)
    page = (
        "<!DOCTYPE html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">"
        "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        f"<title>{html.escape(title)}</title><style>{CSS}</style></head><body>"
        f"<div class=\"layout\"><nav><b>目录</b>{nav}</nav><main>"
        f"<h1>{inline(title)}</h1><div class=\"meta\">由 yao-book-skill 生成</div>{body}</main></div></body></html>"
    )
    out = Path(args.out).expanduser().resolve() if args.out else src.with_suffix(".html")
    out.write_text(page, encoding="utf-8")
    print(out)


if __name__ == "__main__":
    sys.exit(main())
