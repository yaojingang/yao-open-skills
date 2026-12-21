# AI 年轮 · Yao Wrapped Skill

[下载最新版 ZIP](https://2026.laoyao.cn/downloads/yao-wrapped-skill.zip) · [查看源码](../../skills/yao-wrapped-skill/) · [在线排行榜](https://2026.laoyao.cn/)

今年哪个月最常用 AI？切换工作台后，最常用的模型变了吗？AI 年轮从本机保留的用量记录生成 HTML 年报，支持在综合视图和单个工作台之间切换，还可以导出两种尺寸的 PNG 海报。

## 安装

准备 Node.js 18 或更高版本和 Python 3.9 或更高版本。多工作台统计使用标准库。

下载 ZIP 后解压，或从仓库取出完整的 [`yao-wrapped-skill` 文件夹](../../skills/yao-wrapped-skill/)。按客户端选择一个位置，确保 `SKILL.md` 直接位于这个文件夹内。

| 客户端 | 安装后的入口文件 |
| --- | --- |
| Codex | `~/.codex/skills/yao-wrapped-skill/SKILL.md` |
| Claude Code | `~/.claude/skills/yao-wrapped-skill/SKILL.md` |

重新加载技能后，在有使用记录的电脑上试试下面的请求。

> 用 AI 年轮生成我的 2026 年度报告，汇总全部工作台，标明实际覆盖日期，再导出手机和电脑海报。

也可以限定来源，或只生成离线版。

> 用 AI 年轮比较 2026 年 Codex 和 Claude Code 的月度用量。只生成纯离线报告，关闭排行榜入口。

## 查看报告

- 在报告顶部切换工作台，对照每月用量、活跃时段和主力模型。工作台覆盖说明会列出可用记录与统计限制。
- 在「海报」下载手机竖版（1080 × 1920）或电脑横版（1920 × 1080）。海报跟随当前筛选，关键词默认隐藏。
- 统计范围取决于本机保留的日志。只有活动记录的来源单列，缺失用量不作估算。Token 合计可能包含缓存和子线程。详见[统计口径](../../skills/yao-wrapped-skill/references/data-schema.md)。

## 自愿上榜

单年报告默认接入 [AI 年轮排行榜](https://2026.laoyao.cn/)。生成、打开、切换工作台和导出海报都在本机完成。点击「加载实时榜单」可以只看排名。

选择「一键提交到排行榜」会先打开预览。核对昵称、时间范围和汇总数据，确认提交后生成公开分享页。综合榜和单工作台榜分别统计，同年同榜满 5 人后显示名次。项目只提交数量，公开关键词需另行勾选，最多 10 个。更新时取消勾选可移除已公开的关键词。保留原报告和浏览器中的修改凭证，方便日后更新或删除。

分享页提供带个人页二维码的手机和电脑海报。在本地报告中提交成功或加载自己的记录后，也可勾选「附上个人页二维码」。展开「统计口径」可查看明细覆盖范围。旧版提交只展示已记录的字段。

跨年报告和示例数据不参与实时排名。请将原始日志、统计 JSON、完整 HTML 和修改凭证保留在本机，公开分享前检查海报内容。

## 命令行用法

以下示例适用于安装在 Codex 用户目录中的 Skill。在存放个人报告的目录运行，文件会写入当前目录。

```sh
S="$HOME/.codex/skills/yao-wrapped-skill"
node "$S/scripts/extract.mjs" --year 2026 --out ai-wrapped-2026.json
node "$S/scripts/build.mjs" --data ai-wrapped-2026.json --out AI年轮-2026.html
```

- 只统计部分来源时，在提取命令末尾加 `--source codex,claude`。
- 关闭在线榜单和提交入口时，在构建命令末尾加 `--no-share`。
- 使用自建服务时，在构建命令末尾加 `--share-url <服务地址>`。更多选项见 [Skill README](../../skills/yao-wrapped-skill/README.md)。
