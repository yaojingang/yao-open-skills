# AI 年度报告 · AI Wrapped

[下载最新版 ZIP](https://2026.laoyao.cn/downloads/yao-wrapped-skill.zip) · [查看源码](../../skills/yao-wrapped-skill/) · [在线排行榜](https://2026.laoyao.cn/)

今年哪个月最常用 AI？切换工作台后，最常用的模型变了吗？AI 年度报告从本机保留的用量记录生成 HTML 年报，支持在综合视图和单个工作台之间切换，还可以导出两种尺寸的 PNG 海报。

## 安装

准备 Node.js 18 或更高版本和 Python 3.9 或更高版本。多工作台统计使用标准库。

下载 ZIP 后解压，或从仓库取出完整的 [`yao-wrapped-skill` 文件夹](../../skills/yao-wrapped-skill/)。按客户端选择一个位置，确保 `SKILL.md` 直接位于这个文件夹内。

| 客户端 | 安装后的入口文件 |
| --- | --- |
| Codex | `~/.codex/skills/yao-wrapped-skill/SKILL.md` |
| Claude Code | `~/.claude/skills/yao-wrapped-skill/SKILL.md` |

升级前请备份旧目录中的个人文件。用新版完整替换技能文件，保留 ZIP 中的隐藏索引。改用 GitHub 源码时请使用干净目录，避免沿用旧 ZIP 的报告索引。个人年报请保留原文件路径。

重新加载技能后，在有使用记录的电脑上试试下面的请求。

> 帮我生成 2026 AI 年度报告，汇总全部工作台，标明实际覆盖日期，再导出手机和电脑海报。

也可以限定来源，或只生成离线版。

> 用 AI 年度报告比较 2026 年 Codex 和 Claude Code 的月度用量。只生成纯离线报告，关闭排行榜入口。

## 导入 API 用量

> 帮我汇总 2026 年全部工作台和附带的 API 用量文件，按可能重叠处理。生成年度报告，告诉我 GPT 系列一共用了多少 Token，还有哪些渠道未统计。

支持 CC Switch 本机记录及用户指定的 CSV、JSON、JSONL，可导入 OpenAI Usage API 的 completions 分桶结果和中转站用量。导出文件只在本机读取。ChatGPT 网页和桌面端缺少可核验记录时不计入。

```sh
node scripts/extract.mjs --year 2026 --usage usage.csv --out data.json
node scripts/build.mjs --data data.json --out annual.html
```

同一天，本地 GPT 日志 8000 万，导出汇总 2 亿，默认补 1.2 亿，总计 2 亿。若能确认这 2 亿全部来自另一个独立账户，可把 `--usage` 换成 `--independent-usage`，合计 2.8 亿。打开「覆盖」核对差额，在「模型」查看 GPT、Claude 和 Gemini 等系列的总量。

在技能目录执行上面的命令。详见[列名与去重规则](../../skills/yao-wrapped-skill/references/data-schema.md#导入用量)。

## 安装前检查

解压后可直接打开[技能概览](../../skills/yao-wrapped-skill/reports/skill-overview.html)和[安装审查报告](../../skills/yao-wrapped-skill/reports/review-studio.html)。[权限声明](../../skills/yao-wrapped-skill/security/permission_policy.json)列出本机文件写入、子进程和可选联网的范围。确认分享前可预览公开字段。需要全程离线时，提取命令 `extract.mjs` 加 `--offline-prices`，构建命令 `build.mjs` 加 `--no-share`。

## 查看报告

- 在报告顶部切换工作台，对照每月用量、活跃时段和主力模型。工作台覆盖说明会列出可用记录与统计限制。
- 在「工作台」查看可核算的 API 成本。v0.12.0 保留已有金额，缺价时自动查询厂商公开价目表，按同款或相近模型估算。查询只访问固定价格页，用量数据留在本机。离线时使用随包价格表和本机单价。记录金额与估算金额分列展示，缺少计价依据时显示「—」。实际支出以账单为准。
- 在「关键词」查看词云或切换到数据表。切换工作台后，词频和排版会随所选范围更新。
- 在「海报」下载手机竖版（1080 × 1920）或电脑横版（1920 × 1080）。海报跟随当前筛选，关键词默认隐藏。
- 统计范围取决于本机保留的日志和你提供的导出文件。只有活动记录的来源单列，缺失用量不作估算。Token 合计可能包含缓存和子线程。详见[统计口径](../../skills/yao-wrapped-skill/references/data-schema.md)。

## 自愿上榜

单年报告默认接入 [AI 年度报告排行榜](https://2026.laoyao.cn/)。生成、打开、切换工作台和导出海报都在本机完成。点击「加载实时榜单」可以只看排名。

把下方的「小姚」换成你要公开的昵称，再发给能访问本机日志的 AI 助手。

```text
请安装并运行以下 Skill，汇总本机所有支持的 AI 工作台，生成 2026 年度报告。请自动提交到公开排行榜，署名「小姚」，并把个人分享链接发给我。
https://github.com/yaojingang/yao-open-skills/tree/main/skills/yao-wrapped-skill
```

明确要求自动提交并提供署名后，助手会直接提交。只想在本机查看时，删掉自动提交那句话。首次自动提交默认公开汇总指标、活跃日历、作息和白名单关键词，可以在指令里要求隐藏后三项中的任意一项。

选择「一键提交到排行榜」会先打开预览。核对昵称、时间范围和汇总数据，确认提交后生成公开分享页。综合榜和单工作台榜分别统计，同年同榜满 5 人后显示名次。多工作台个人页与本地报告共用模板，支持筛选已公开的工作台、切换图表与数据表、下载带二维码的海报。

默认公开各工作台日期范围、每月用量、可核算的 API 成本、模型、任务和工具分类、项目计数分布、会话分组等汇总数据。项目名称、会话标题、路径和对话原文留在本机。首次使用新版表单，填写昵称并确认即可同时分享活跃日历、作息、最多 300 个白名单通用词及各工作台词频。点击公开范围可取消任一项或预览提交数据。成功提交后，浏览器会按站点、年份和工作台范围记住选择。

旧记录仍可访问。要给原链接补充完整章节，请在原浏览器用相同文件路径打开新版报告，选择相同年份和工作台范围，确认按钮为「更新我的提交」。如果显示「确认提交」，继续操作将创建新记录。

分享页提供带个人页二维码的手机和电脑海报。在本地报告中提交成功或加载自己的记录后，也可勾选「附上个人页二维码」。展开「统计口径」可查看明细覆盖范围。旧版提交只展示已记录的字段。

跨年报告和示例数据不参与实时排名。请将原始日志、统计 JSON、完整 HTML 和修改凭证保留在本机，公开分享前检查海报内容。

## 命令行用法

以下示例适用于安装在 Codex 用户目录中的 Skill。在存放个人报告的目录运行，文件会写入当前目录。

```sh
S="$HOME/.codex/skills/yao-wrapped-skill"
node "$S/scripts/extract.mjs" --year 2026 --out ai-wrapped-2026.json
node "$S/scripts/build.mjs" --data ai-wrapped-2026.json --out "AI 年度报告-2026.html"
```

- 只统计部分来源时，在提取命令末尾加 `--source codex,claude`。
- 关闭在线榜单和提交入口时，在构建命令末尾加 `--no-share`。
- 使用自建服务时，在构建命令末尾加 `--share-url <服务地址>`。更多选项见 [Skill README](../../skills/yao-wrapped-skill/README.md)。
