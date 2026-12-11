# Yao Book Skill

Turn any book into a callable methods skill. Give it a title (optionally with the author) or a book file. It identifies the exact book and edition, distills the book's methodology, theoretical models and application scenarios, and generates a new skill folder plus a skill report and usage guide.

[简体中文](README.md) · [Usage guide in Chinese](../../docs/skills/yao-book-skill.md) · [Skill entry](SKILL.md)

## What it does

- From a title: searches across languages for the title, author and classic editions, and scores candidates 0–100 on title match, author match, uniqueness and cross-checks.
  - Title and author given, confidence ≥ 85: states the match and continues.
  - Title only: shows the single best match and asks you to confirm.
  - Low confidence: shows up to 5 candidates or asks for one distinguishing detail.
- From a file: PDF, EPUB, DOCX, TXT, MD or HTML. Chinese text files in GBK or UTF-16 are detected, and the book is split into chapters automatically.
- Generates a book skill with methodology, models, principles and decision rules, anti-patterns, scenarios and a glossary.
- Writes a skill report (Markdown and readable HTML): book profile, source and fidelity, methodology, models, scenarios, usage, quality checks and limitations.

## Install and use

Download or clone this repository and place the complete `skills/yao-book-skill/` folder in your AI client's skill directory. Enable or reload it as required by the client. Keep `references/`, `scripts/` and `agents/` together with `SKILL.md`.

Install into the current Codex project with the Skills CLI:

```bash
npx skills add yaojingang/yao-open-skills --skill yao-book-skill --agent codex
```

The scripts use only the Python 3.9+ standard library. PDF input also needs `pypdf` (or a system `pdftotext`):

```bash
pip install -r requirements.txt
```

Explicit request:

```text
Use $yao-book-skill to turn Principles by Ray Dalio into a skill.
```

Natural requests:

```text
Here is an EPUB of a book I own. Distill its methods into a skill.
把《思考，快与慢》做成一个 skill，以后用它的方法分析决策。
```

## Output

```text
book-skills/<slug>/
├── SKILL.md                 # entry: trigger description, core models, how to apply them
├── USAGE.md                 # how to trigger it, example dialogue, limits
├── references/              # methodology, models, scenarios, principles and pitfalls, glossary, sources
└── reports/
    ├── book-skill-report.md
    └── book-skill-report.html
```

`scripts/check_book_skill.py` then checks the result: structure, frontmatter, the 9 report sections, model and scenario counts, fidelity label, broken links, unfilled placeholders, links to shadow libraries, and long verbatim overlap with the book text. The new skill is installed into your client only after you agree.

## Sources and copyright

- Source priority: a file you provide > legal free full text (public-domain books, full text released by the author or publisher) > secondary sources (author talks, interviews, reviews).
- A skill built only from secondary sources is labelled as such, and its SKILL.md and report say the full book was not read.
- It never searches for, downloads or links to pirated copies, and it does not try to bypass encryption or DRM.
- The generated skill holds distilled notes and methods, not a replacement for the book: each quotation is at most 25 English words or 50 Chinese characters, and at most 3 per file.
- Generated book skills are for personal use by default. Check the rights before sharing a skill derived from someone else's book.

## License

The instructions, scripts and documentation of this skill are released under the repository's [MIT License](LICENSE). Rights in any book processed with it remain with its authors or rights holders.
