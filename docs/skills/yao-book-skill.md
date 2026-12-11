# Yao Book Skill

`yao-book-skill`（书籍技能工坊）把任意一本书变成一个可以直接调用的方法 skill。输入书名（可带作者）或书籍文件，它会识别具体是哪本书、哪个版本，提炼书中的方法论、理论模型和应用场景，生成新的 skill 文件夹，并输出 skill 报告和使用方法。

## 安装

1. 下载或克隆 `yaojingang/yao-open-skills`。
2. 取出完整的 `skills/yao-book-skill/` 文件夹，保留其中的 `SKILL.md`、`references/`、`scripts/` 和 `agents/`。
3. 放入所用 AI 客户端支持的技能目录，并按该客户端的要求启用或重新加载。
4. 如果要处理 PDF，安装 `pypdf`：`pip install -r requirements.txt`。其他格式只需要 Python 3.9+ 标准库。

使用 Skills CLI 安装到 Codex 的当前项目：

```bash
npx skills add yaojingang/yao-open-skills --skill yao-book-skill --agent codex
```

客户端的技能路径与启用方式可能不同，按当前客户端说明操作。

## 显式调用

```text
使用 $yao-book-skill，把《原则》（Ray Dalio）这本书变成一个 skill。
```

```text
使用 $yao-book-skill，把我上传的这本 EPUB 提炼成 skill，附上报告和使用方法。
```

## 自然触发场景

| 场景 | 可以直接这样问 | 它会做什么 |
| --- | --- | --- |
| 书名 + 作者 | 把《思考，快与慢》（卡尼曼）做成一个 skill | 高置信度时说明识别结果后直接继续 |
| 只有书名 | 帮我把《原则》变成 skill | 给出最可能的一本，请你确认 |
| 书名有歧义 | 把《自控力》做成技能 | 列出最多 5 个候选，说明差异，等你选择 |
| 自备文件 | 我上传了一本 PDF，帮我提炼方法论生成 skill | 提取全文、按章切分，从文件识别书籍 |
| 英文书 | Turn Thinking in Systems by Donella Meadows into a skill | 同上，模型名同时给出中英文 |

单纯写摘要、书评、书单、翻译，或者要求找盗版下载，不会触发这个 skill。

## 工作流程

1. **识别书籍**：至少 3 组跨语言检索，按书名（40）、作者（30）、唯一性（20）、交叉印证（10）打分。
   - ≥ 85 且给了书名和作者：直接继续。
   - ≥ 85 但只给了书名：确认一次。
   - 60–84：给候选卡片。
   - < 60：最多追问两轮。
2. **确定来源**：你的文件 > 合法免费全文 > 二手资料，并标注保真度（全文级 / 二手级）。书仍在版权期且没有文件时，先问你：自己提供文件，还是接受二手级。
3. **提取全文**：`scripts/extract_text.py` 输出全文、元数据、带行号的目录和按章切好的文本。
   - 自动识别 UTF-8、UTF-16、GBK、Big5 编码。
   - 遇到加密、DRM 或损坏的文件，会直接说明原因，不会尝试绕过。
4. **提炼**：逐章做笔记，再综合成方法论、理论模型、原则与决策规则、反模式、应用场景和术语表。全部用自己的话写，并标注出处。
5. **生成 skill**：写入 `./book-skills/<slug>/`，包含 SKILL.md、USAGE.md、references/ 和 reports/。
6. **校验**：`scripts/check_book_skill.py` 检查以下内容，有 error 就修完再继续：
   - 结构、frontmatter、报告章节；
   - 模型和场景数量、保真度；
   - 断链、未填占位符、盗版站链接；
   - 与原文的大段逐字重合。
7. **出报告**：`scripts/render_report.py` 把报告渲染成带目录导航的 HTML。
8. **安装**：征得你同意后，才把新 skill 复制到客户端的技能目录。

## 输出内容

```text
book-skills/<slug>/
├── SKILL.md
├── USAGE.md
├── references/
│   ├── methodology.md
│   ├── models.md
│   ├── scenarios.md
│   ├── principles-pitfalls.md
│   ├── glossary.md
│   └── source.md
└── reports/
    ├── book-skill-report.md
    └── book-skill-report.html
```

报告固定包含 9 个部分：书籍档案、来源与保真度、Skill 概览、方法论、理论模型、应用场景、使用方法、质量检查、局限与后续。

## 使用边界

- 不搜索、不下载、不链接影子图书馆或其他盗版资源。
- 生成的 skill 是提炼笔记和应用方法，不是原书替代品：单处引文不超过 25 个英文单词或 50 个汉字，每个文件最多 3 处。
- 二手级 skill 会在 SKILL.md 和报告中写明“未读原书全文”。
- 书中没有明确命名的模型标为“提炼模型（非原书命名）”，延伸应用和书中观点分开写。
- 生成的书籍 skill 默认仅供个人使用；公开分享前请自行确认版权。
- 识别书籍依赖客户端的网络检索能力；没有检索能力时，请直接提供书籍文件。

## 目录入口

- [中文 README](../../skills/yao-book-skill/README.md)
- [English README](../../skills/yao-book-skill/README.en.md)
- [技能入口](../../skills/yao-book-skill/SKILL.md)
- [识别书籍与置信度](../../skills/yao-book-skill/references/identify-book.md)
- [来源政策与保真度](../../skills/yao-book-skill/references/source-policy.md)
- [提炼方法](../../skills/yao-book-skill/references/distill-method.md)
- [生成物模板](../../skills/yao-book-skill/references/output-templates.md)

公开副本只保留技能指令、脚本、模板和评测用例。书籍原文、提取出的全文、工作目录和生成的书籍 skill 都留在本地。
