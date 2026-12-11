# 生成物模板

## 目录结构

```
<输出根目录>/<slug>/
├── SKILL.md                     # 入口：触发描述 + 核心模型索引 + 应用流程（≤ 150 行）
├── USAGE.md                     # 使用方法：怎么触发、怎么提问、示例对话、局限
├── references/
│   ├── methodology.md           # 方法论
│   ├── models.md                # 理论模型
│   ├── scenarios.md             # 应用场景
│   ├── principles-pitfalls.md   # 原则与决策规则 + 反模式
│   ├── glossary.md              # 术语表
│   └── source.md                # 书籍档案、来源清单、保真度
└── reports/
    ├── book-skill-report.md     # skill 报告（源文件）
    └── book-skill-report.html   # 由 render_report.py 生成
```

slug 规则：小写英文、数字和连字符，≤ 64 个字符，不含 `claude` / `anthropic`；优先用原书英文名或作者-概念，
例如 `principles-dalio`、`thinking-fast-and-slow`。中文书用拼音或意译，例如 `sunzi-art-of-war`。
生成前看一眼用户的技能目录（如 `~/.claude/skills/`）有没有同名 skill。

`description` 规则：≤ 1024 字符；同时写书的中文名和外文名、2–4 个核心模型名（中英都写），
让中文和英文提问都能触发；写清 Exclude；填完后不能留下任何 `<…>` 占位符。

models.md、scenarios.md：每个条目一个 `##` 标题，check_book_skill.py 按 `##` 计数。

## SKILL.md 模板

```markdown
---
name: <slug>
description: "Apply the methods and models of 《<中文书名>》 <外文书名> (<作者>, <年份>) to the user's own problems: <一句话说明能解决什么>. Use when the user asks to analyze or decide <领域问题> with this book's approach, or mentions <中文书名>, <外文书名>, <核心模型名（中/英）>. Exclude summarizing the book, reviewing it, or reproducing its text."
---

# 《<书名>》方法 skill

> 来源：<作者>，<版本>。保真度：<全文级/二手级>。<二手级时加一句提醒>

## 核心思想
<3–5 行：这本书最重要的主张>

## 核心模型（详见 references/models.md）
1. <模型名> — <一句话>
...

## 应用流程
1. 弄清用户的处境和目标（问 1–2 个关键问题）
2. 从核心模型中选最贴合的 1–2 个，说明为什么选它
3. 按 references/methodology.md 的步骤带用户走一遍
4. 用 references/principles-pitfalls.md 检查有没有踩反模式
5. 给出结论、下一步行动，以及这本书观点在此处的局限

## 何时读哪个文件
- 需要步骤：references/methodology.md
- 需要解释原理：references/models.md
- 找相似案例：references/scenarios.md
- 判断对错 / 避坑：references/principles-pitfalls.md
- 术语不清：references/glossary.md

## 边界
- 不复述或摘抄原书；需要原文时请用户自行查阅。
- 明确区分“书中观点”和“延伸应用”。
```

## references/source.md 模板

```markdown
# 书籍档案与来源

## 书籍档案
| 字段 | 内容 |
| --- | --- |
| 书名 / 原书名 / 作者 / 所用版本 / 版权状态 / 识别置信度 | … |

## 识别过程
用户输入、打分明细、候选版本、选择理由、决策（自动继续 / 用户确认）

## 保真度
保真度：<全文级/二手级>
一句话说明依据（读了哪些章节；二手级写明未读原书全文）

## 来源清单
| 来源 | 等级 | 用途 | 访问日期 |

## 已知局限
```

`保真度：` 这一行只写一个等级，check_book_skill.py 读它判断保真度。

## USAGE.md 模板

- 这个 skill 能帮你做什么（3 条）
- 怎么触发：5 条示例提问，覆盖不同场景
- 一段示例对话（用户提问 → skill 的回答要点）
- 不适合做什么
- 安装位置与更新方式

## 报告模板（reports/book-skill-report.md）

以下二级标题必须都有，顺序固定（check_book_skill.py 会检查）：

```markdown
# 《<书名>》Skill 报告

## 书籍档案
书名 / 原书名 / 作者 / 版本 / 识别置信度及依据

## 来源与保真度
保真度：<全文级/二手级>；来源等级、来源清单摘要、二手级说明

## Skill 概览
skill 名称、存放位置、能做什么、不能做什么、触发方式

## 方法论
每套方法论：目的 + 步骤概览（详版在 references/methodology.md）

## 理论模型
每个模型：一句话定义 + 要素关系 + 适用边界；建议附一张模型关系表

## 应用场景
场景表：场景 | 用到的模型 | 期望产出

## 使用方法
安装、触发示例、推荐提问方式、示例对话摘要

## 质量检查
check_book_skill.py 的结果摘要（error / warning 数量与处理）

## 局限与后续
保真度局限、未覆盖章节、可以继续深化的方向
```

报告写给人看：先给结论，再给细节；表格不超过 4 列；不要堆砌引用标记。
