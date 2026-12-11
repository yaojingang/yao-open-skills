---
name: yao-book-skill
description: "Turn any book into a reusable agent skill. Takes a book title (optionally with author) or a user-supplied book file, identifies the exact book via web search with candidate confirmation, distills its methodology, theoretical models and application scenarios, and generates a skill folder plus a skill report and usage guide. Use for 把一本书变成 skill, 书籍转 skill, 把《某书》做成技能, 从书里提炼方法论/理论模型做成 skill, book to skill. Exclude plain book summaries, book reviews, reading lists, translation, and any request to find, download or share pirated copies."
---

# Yao Book Skill · 书籍技能工坊

把一本书变成一个能直接调用的 skill：用户以后可以让 agent“按这本书的方法”分析自己的问题。
产出物 = 生成的 skill 文件夹 + skill 报告（含使用方法、方法论、理论模型、应用场景）。

## 输入

- 书名（可带作者、出版年、语言），或
- 本地书籍文件：PDF / EPUB / DOCX / TXT / MD / HTML，或
- 用户明确指定的合法在线全文链接。

## 工作流

1. **识别书籍**：按 [identify-book.md](references/identify-book.md) 检索并给候选打分。
   - 置信度 ≥ 85 且用户给了书名 + 作者：一句话说明识别结果，然后直接继续。
   - 置信度 ≥ 85 但只给了书名：给出最佳候选一行（书名 / 作者 / 版本），问“是这本吗？”，确认后继续。
   - 60–84：列出 ≤ 5 个候选（书名 / 原书名 / 作者 / 年份 / 版本差异），请用户选一个。
   - < 60：请用户补作者、年份、语言或直接给文件。
   - 用户给了文件：从文件元数据和前几页识别，只有和用户说法冲突时才确认。
2. **确定来源**：按 [source-policy.md](references/source-policy.md) 选来源并标注保真度（全文级 / 二手级）。
   没有文件且书仍在版权期时，问一次：用户提供文件，还是接受二手级。不得使用影子图书馆。
3. **提取全文**（有文件时）：
   `$PY scripts/extract_text.py <书籍文件> --out <工作目录>`
   工作目录默认 `<输出根目录>/.work/<slug>/`，不进入生成的 skill。得到 `full_text.txt`、`metadata.json`、
   `outline.json`（每章起始行号）和 `chapters/`（按章切好的文本）。脚本报错（加密、DRM、损坏、格式不支持）时，
   把原因告诉用户并给出替代办法，不要绕过加密。`metadata.json` 里有 `warnings` 时写进报告的“局限”。
4. **提炼**：按 [distill-method.md](references/distill-method.md) 逐章读 `chapters/` 做笔记，再综合成：
   方法论、理论模型、原则与决策规则、反模式、应用场景、术语表。用自己的话写，标注出处。
5. **生成 skill**：按 [output-templates.md](references/output-templates.md) 写入
   `<输出根目录>/<slug>/`（默认 `./book-skills/<slug>/`），包含 SKILL.md、references/、USAGE.md、reports/。
   目标目录已存在时先问用户：覆盖，还是另存为 `<slug>-v2`。
6. **校验**：
   `$PY scripts/check_book_skill.py <skill目录> [--source <工作目录>/full_text.txt]`
   修好所有 error 再继续；warning 写进报告的“局限”部分。
7. **出报告**：
   `$PY scripts/render_report.py <skill目录>/reports/book-skill-report.md`
   生成同名 `.html`，再跑一次第 6 步确认 0 error，然后把报告路径和摘要交给用户。
8. **安装（需用户同意）**：询问是否复制到用户 AI 客户端的技能目录（如 Claude Code 的 `~/.claude/skills/<slug>/`）。未经同意不写入；
   该位置已有同名 skill 时说明冲突，请用户选择覆盖或改名。

## 交付给用户的内容

- 一段话：识别到的书（含置信度）、来源保真度、生成位置。
- 报告要点：3–7 个核心模型、方法论步骤、3 个以上应用场景、使用方法（触发示例）。
- 局限：二手级来源、缺失章节、校验 warning。

## 边界

- 只做“把书变成可调用的方法 skill”。单纯写摘要、书评、书单、翻译不在此列，直接回答即可，不建 skill。
- 不搜索、不下载、不链接盗版资源；用户要求时说明原因并提供合法替代（自备文件、公版全文、二手资料）。
- 生成的 skill 不得大段复制原文：单处引文 ≤ 25 个英文单词或 50 个汉字，每个文件最多 3 处。
- 区分“作者原话 / 作者观点 / 提炼者推断”；书里没有明确命名的模型要标“提炼模型（非原书命名）”。
- 生成的 skill 默认仅供用户个人使用；提醒用户：公开分享第三方书籍的衍生 skill 前自行确认版权。

## 运行说明

- `scripts/` 路径相对本 skill 目录。`$PY` = 本 skill 目录下的 `.venv/bin/python`（存在时），否则 `python3`。
- 脚本只依赖 Python 3.9+ 标准库；PDF 需要 `pypdf` 或系统 `pdftotext`，都没有时请用户转成 TXT/EPUB。
- MOBI / AZW3 等格式请用户先用 Calibre 转成 EPUB；扫描版 PDF 需要先 OCR。
- 长书先按 `chapters/` 逐章写中间笔记到工作目录，再综合；不要一次把全文塞进上下文。
- 修改触发描述后，用 `evals/trigger_cases.json` 和 `evals/semantic_config.json` 重跑触发评测。
