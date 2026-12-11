# 书籍技能工坊 Yao Book Skill

把任意一本书变成一个可以直接调用的方法 skill。给书名（可带作者）或书籍文件，它会识别是哪一本书、哪个版本，提炼书中的方法论、理论模型和应用场景，生成一个新的 skill 文件夹，并附上一份 skill 报告和使用方法。

[English](README.en.md) · [详细使用指南](../../docs/skills/yao-book-skill.md) · [技能入口](SKILL.md)

## 可以用来做什么

- 输入书名：多语言检索书名、作者和经典版本，按书名、作者、唯一性、交叉印证打出 0–100 的置信度。
  - 书名和作者都给了、置信度 ≥ 85：说明识别结果后直接继续。
  - 只给了书名：列出最可能的一本，请你确认。
  - 置信度不够：列出最多 5 个候选，或请你补充信息。
- 输入书籍文件：支持 PDF、EPUB、DOCX、TXT、MD、HTML，中文 TXT 的 GBK / UTF-16 编码也能识别，并自动按章切分。
- 生成一个新的书籍 skill，包含方法论、理论模型、原则与决策规则、反模式、应用场景和术语表。
- 输出一份 skill 报告（Markdown + 可读 HTML），包括书籍档案、来源与保真度、方法论、理论模型、应用场景、使用方法、质量检查和局限。

## 安装与使用

下载或克隆本仓库，将整个 `skills/yao-book-skill/` 文件夹放到 AI 客户端支持的技能目录，按客户端要求启用并重新加载。保留 `references/`、`scripts/` 和 `agents/`。

使用 Skills CLI 安装到 Codex 的当前项目：

```bash
npx skills add yaojingang/yao-open-skills --skill yao-book-skill --agent codex
```

脚本只依赖 Python 3.9+ 标准库。处理 PDF 需要额外安装 `pypdf`（或系统里有 `pdftotext`）：

```bash
pip install -r requirements.txt
```

显式调用：

```text
使用 $yao-book-skill，把《原则》（Ray Dalio）这本书变成一个 skill。
```

自然提问：

```text
我上传了一本 epub，帮我从这本书里提炼方法论生成 skill。
Turn Thinking in Systems by Donella Meadows into a skill.
```

## 会得到什么

```text
book-skills/<slug>/
├── SKILL.md                 # 新 skill 的入口：触发描述、核心模型、应用流程
├── USAGE.md                 # 使用方法：触发示例、示例对话、局限
├── references/              # 方法论、理论模型、应用场景、原则与反模式、术语表、来源
└── reports/
    ├── book-skill-report.md
    └── book-skill-report.html
```

生成后由 `scripts/check_book_skill.py` 检查：结构、frontmatter、报告的 9 个章节、模型和场景数量、保真度标注、断链、未填占位符、盗版站链接，以及与原文的大段逐字重合。新 skill 只有在你同意后才会装进客户端。

## 来源与版权边界

- 来源优先级：你提供的文件 > 合法免费全文（公版书、作者或出版社官方开放全文）> 二手资料（作者演讲、访谈、书评等）。
- 只用二手资料生成的 skill 会标“二手级”，并在 SKILL.md 和报告里明确写出“未读原书全文”。
- 不搜索、不下载、不链接盗版资源；加密或 DRM 文件不会尝试绕过。
- 生成的 skill 是提炼笔记和应用方法，不是原书替代品：单处引文不超过 25 个英文单词或 50 个汉字，每个文件最多 3 处。
- 生成的书籍 skill 默认仅供个人使用；公开分享第三方书籍的衍生 skill 前，请自行确认版权。

## 目录

| 路径 | 作用 |
| --- | --- |
| `SKILL.md` | 入口：触发描述、8 步工作流、边界 |
| `references/identify-book.md` | 检索、候选卡片、置信度打分与决策阈值 |
| `references/source-policy.md` | 合法来源等级、禁止来源、保真度标注、引文上限 |
| `references/distill-method.md` | 逐章笔记 → 方法论 / 模型 / 原则 / 反模式 / 场景 / 术语 |
| `references/output-templates.md` | 生成 skill 的目录、SKILL.md / source.md / USAGE.md / 报告模板 |
| `scripts/extract_text.py` | 提取全文、元数据和带行号的章节目录，按章切分 |
| `scripts/check_book_skill.py` | 校验生成的 skill |
| `scripts/render_report.py` | 把报告 Markdown 渲染成可读的 HTML |
| `evals/` | 触发评测用例与语义配置 |
| `reports/skill-ir.json` | yao-meta-skill 生成的 Skill IR |

## 许可

本技能的指令、脚本和说明按本仓库 [MIT 许可证](LICENSE) 发布。用它生成的书籍 skill 涉及的原书内容，权利归相应作者或权利人所有。
