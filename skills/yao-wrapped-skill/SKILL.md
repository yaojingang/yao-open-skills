---
name: yao-wrapped-skill
description: "AI 年度报告 / AI Wrapped。读取 Codex、Antigravity、Claude Code、Gemini CLI、Cursor、ZCode、OpenCode 等 AI 工作台的本机日志，生成可离线查看的 HTML 年度报告和手机、电脑 PNG 海报。适用于 AI 年终总结、跨工作台用量统计、全年 Token 趋势、年轮图、模型排行、项目汇总、海报下载、一键提交到排行榜和自建分享榜单。排除述职、单次对话用量、订阅账单、git 提交和团队监控。"
---
# AI 年度报告

默认合并当前用户在本机保留的 AI 工作台记录。只读本地文件和数据库，生成可离线查看的 HTML。默认保留原有九章、五张首页指标卡、年度人格、雷达图、徽章和海报，增加工作台对比、全局筛选和覆盖说明。报告不写入会话 ID、标题、完整对话、代码或完整路径。

## 运行

用本技能目录的绝对路径替换下方的 `$S`，在用户指定的输出目录运行。多工作台模式需要 Node 18+ 和 Python 3.9+ 标准库。先检查版本。

```sh
year=$(date +%Y)
node "$S/scripts/extract.mjs" --year "$year" --out ai-wrapped-data.json
node "$S/scripts/build.mjs" --data ai-wrapped-data.json --out "AI 年度报告-$year.html"
```

- 指定年份时替换 year。明确要求历年全部记录时省略 --year。只要指定工具时加 --source codex,antigravity,claude 等，ID 见 [统计口径](references/data-schema.md)。工作台筛选和全部时间是独立选项。
- 默认扫描本机受支持的位置。支持 CODEX_HOME 和 CLAUDE_CONFIG_DIR。--home 指向完整用户目录的离线副本，忽略这两个环境变量。切勿自动扩展到别人的账号、云服务或凭据目录。
- 用户明确要求仅使用原始 Claude Code 项目日志、复查旧口径时，另跑 --claude-detail 或 --root <Claude 项目日志目录>，使用独立文件名。这个模式沿用原始日志范围。演示数据只用于明确要求的设计演示。
- 海报区直接下载手机竖版 1080 × 1920 与电脑横版 1920 × 1080 PNG。两版随工作台筛选刷新，关键词默认关闭。用户要图片时用隔离浏览器触发下载并核验文件尺寸。个人分享页海报带公开页二维码。本地报告须先提交或加载本人的记录，再按需勾选附码。
- 单年报告默认接入 [AI 年度报告排行榜](https://2026.laoyao.cn)，无需额外参数。用户要纯离线报告时给 extract.mjs 加 `--offline-prices`，给 build.mjs 加 `--no-share`。如指定其他分享后台，用 `--share-url <地址>` 覆盖。跨年和示例数据不接入正式榜单。
- 构建、打开报告和导出图片均在本机完成。请用户在「排行榜」或「海报」中点击「一键提交到排行榜」，预览汇总数据后自行确认。多工作台报告与个人页共用模板。填写昵称后确认即可提交。新版表单默认公开活跃日历、作息和最多 300 个白名单通用词及分工作台词频。点击公开范围可调整或预览数据，更新时沿用上一次在新版表单提交成功的选择。旧链接需用原浏览器、相同路径与榜单范围打开升级后的报告，选择「更新我的提交」。禁止自动提交或用真实数据测试发布。详见 [数据说明](references/data-schema.md)。
- 多工作台缺价时，提取器自动查厂商官网，按同款或同系列相似模型补算。保留全部已有正金额，按[计价规则](references/data-schema.md)去重。出现未匹配系列时，联网模式下继续查该厂商官方美元价格表，在本机按相近档位补算。只访问公开价目表，禁止向外发送日志、用量、模型别名或凭据。报告内沿用估算列，无需补充匹配规则文案。
- 退出 2 检查参数和运行环境。退出 3 说明未发现匹配记录，给出缺失来源，不用模拟值填空。检查 errors 和 skipped，某个来源出现错误时注明可能不完整。
- 用隔离浏览器直接打开本地 HTML，检查首屏、工作台切换和数据表。交付 HTML 和 JSON，说明所选年份、实际覆盖、含缓存和子线程的总量、主要来源及局限。导出 JSON 与 HTML 前移除项目名。报告和海报仍含模型、用量和通用关键词，分享前请检查。

## 数据边界

时间按本机时区。会话汇总归到创建日，日历显示记录日。未标注的模型单列，未标注的目录不计入项目数。只有活动的来源与缺少适配器的来源分别展示，不纳入 Token 合计。不要用文件修改日期、对话长度、订阅价格推算缺失值。由本地脚本在内存中对用户指令做分词和任务分类，不在聊天或产物中引用原文。指令样本含可用的历史首条指令，作息和行动均值仅用可匹配的明细。成本区分会话、历史日汇总、代理账本和按单价估算。仅计可核算部分，估算值须与记录值分列。不要把代理 Token 叠加到工作台用量。来源缺少字段时保留对应模块并解释缺失。

修改 assets/report.template.html 前先读 [UI 规范](references/ui-spec.md)。修改路由后运行 evals/trigger_cases.json 和 evals/semantic_config.json 的触发评测。运行 python3 evals/test_sources.py、python3 evals/test_accounting.py、python3 evals/test_prices.py、node evals/test_privacy.mjs、node evals/test_poster.mjs、node evals/test_share.mjs 和 node evals/test_public.mjs 检查去重、跨年、隐私、海报与分享配置。
