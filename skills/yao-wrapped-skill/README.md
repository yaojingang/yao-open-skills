# AI 年轮 · Yao Wrapped 0.7.0

把本机工作台的年度用量、日期、模型和项目数整理成一份可离线查看的 HTML。右上角可切换工作台，月度表逐列对照来源。保留原版节奏、作息、Token、模型、项目、任务、工具、关键词和画像九章。手机和电脑海报随筛选更新，默认隐藏关键词。

## 安装和运行

解压后将整个 yao-wrapped-skill 目录放入 ~/.codex/skills/ 或 ~/.claude/skills/。在技能目录下运行以下命令。需要 Node 18+ 与 Python 3.9+，使用标准库。

```sh
node scripts/extract.mjs --year 2026 --out ai-wrapped-data.json
node scripts/build.mjs --data ai-wrapped-data.json --out AI年轮-2026.html
```

默认扫描本地适配器支持的全部工作台。命令行也可用 --source codex,antigravity,claude 指定来源。省略 --year 包含历年记录。使用 --claude-detail 可单独生成原来的 Claude Code 九章报告。多工作台统计保持离线，手动打开 HTML 即可查看。

## 海报和分享

打开 HTML，选择全部或某个工作台，进入末尾「海报」。两张预览图下方均可下载 PNG，手机为 1080 × 1920，电脑为 1920 × 1080。「海报显示关键词」只影响图片，最多显示五个通用词。

单年报告默认连接 [AI 年轮排行榜](https://2026.laoyao.cn)。生成和打开报告、切换工作台、下载海报均不联网。点击「加载实时榜单」可查看排名，无需提交个人数据。

在「排行榜」或「海报」点击「一键提交到排行榜」，核对昵称、工作台和汇总指标，点击「确认提交」后生成公开分享页。仅发送预览中的字段，项目只公开数量，关键词默认关闭。保留原报告和浏览器数据，以便更新或删除提交。跨年和示例数据不参与正式排名。

构建时可选以下参数。

- `--no-share` 隐藏线上榜单和提交入口，优先于地址配置。
- `--share-url http://127.0.0.1:18942` 连接本机分享后台。也可用环境变量 `AI_WRAPPED_SHARE_URL` 指向自建服务。命令行地址优先。多工作台报告需配套 share-server 0.2.0 或更高版本。

## 统计边界

每个工具保留的字段和历史跨度不同。工作台列表、去重规则和缺失数据处理见 [数据说明](references/data-schema.md)。项目章按记录天数和月份汇总。六维雷达的多样性反映八类任务的分布。JSON 和 HTML 均移除项目名与会话标题，自定义工具等标识归入通用类别。报告仍含日期、模型、用量和通用关键词，分享前请检查这些信息。

## 自测

在技能目录执行 python3 evals/test_sources.py、node evals/test_privacy.mjs、node evals/test_poster.mjs 和 node evals/test_share.mjs。测试在临时目录构造独立样本，不依赖真实日志。
