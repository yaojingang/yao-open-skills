#!/usr/bin/env node
// 生成一份「全年示例数据」（模拟数据），字段结构与 extract.mjs 的输出完全一致，仅用于展示版报告。
// 用法: node sample.mjs [--out ./ai-wrapped-sample.json]
import fs from 'node:fs';
import {protect} from './privacy.mjs';
import path from 'node:path';
const oi = process.argv.indexOf('--out');
const OUT = path.resolve(oi > 0 && process.argv[oi + 1] ? process.argv[oi + 1] : 'ai-wrapped-sample.json');
let seed = 20261221;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rn = (a, b) => a + rnd() * (b - a);
const pick = (arr, w) => { let r = rnd() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < arr.length; i++) { r -= w[i]; if (r <= 0) return arr[i]; } return arr[arr.length - 1]; };
const pad = (n) => String(n).padStart(2, '0');
const dk = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const YEAR = 2026, END = new Date(YEAR, 11, 21);

// 模型随月份更替（示例）
const MODEL_MIX = (m) => m < 3 ? { 'claude-sonnet-4-5': 0.62, 'claude-opus-4-5': 0.2, 'gpt-5.1-codex': 0.14, 'claude-haiku-4-5': 0.04 }
  : m < 6 ? { 'claude-opus-4-5': 0.48, 'claude-sonnet-4-5': 0.3, 'gpt-5.1-codex': 0.17, 'claude-haiku-4-5': 0.05 }
  : m < 9 ? { 'claude-opus-5-5': 0.55, 'claude-sonnet-5-5': 0.24, 'gpt-5.1-codex': 0.12, 'claude-opus-4-5': 0.06, 'claude-haiku-5-5': 0.03 }
  : { 'claude-opus-5-5': 0.6, 'claude-fable-5-2': 0.2, 'claude-sonnet-5-5': 0.12, 'gpt-5.1-codex': 0.05, 'claude-haiku-5-5': 0.03 };

const PROJECTS = [['知识库平台', 1, 0, 12], ['growth-agent', .82, 1.5, 12], ['官网改版 2026', .5, 2, 6], ['atlas-console', .62, 0, 4.5], ['投放数据看板', .55, 4.5, 12], ['白皮书·海外能源', .3, 8.5, 10.2], ['视频脚本工坊', .26, 6, 12], ['内部工具集', .22, 0, 12], ['crawler-kit', .2, 3, 7.5], ['培训课件', .16, 9, 12], ['订阅阅读器原型', .14, 10, 12], ['skill-forge', .12, 9.5, 12], ['设计系统', .1, 1, 5], ['客服机器人', .09, 5, 8], ['财务对账脚本', .06, 2, 11], ['个人博客', .05, 0, 12]];

const daily = [], hourWeek = Array.from({ length: 7 }, () => Array(24).fill(0)), hourTokens = Array(24).fill(0), hourTurns = Array(24).fill(0);
const HOURW = [1.2, .6, .25, .1, .05, .05, .1, .4, 1.6, 3.4, 4.6, 4.2, 2, 2.6, 4.4, 4.8, 4.5, 3.6, 2.2, 2.4, 3.6, 4.2, 3.6, 2.2];
const models = {}, modelByMonth = {}, projAgg = Object.fromEntries(PROJECTS.map(([n]) => [n, { name: n, sessions: 0, prompts: 0, tokens: 0, out: 0, cost: 0, linesAdded: 0, activeHours: 0, tools: 0, days: [] }]));
const sessionList = [];
for (let d = new Date(YEAR, 0, 1); d <= END; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
  const m = d.getMonth(), doy = (d - new Date(YEAR, 0, 1)) / 864e5, wd = d.getDay();
  const holiday = (m === 1 && d.getDate() >= 14 && d.getDate() <= 22) || (m === 9 && d.getDate() <= 6) || (m === 4 && d.getDate() <= 3);
  let p = (wd === 0 ? .42 : wd === 6 ? .55 : .93) * (holiday ? .15 : 1) * (.72 + doy / 355 * .28);
  if (rnd() > p) continue;
  const growth = .35 + Math.pow(doy / 355, 1.5) * 1.5, burst = rnd() < .07 ? rn(2.5, 5) : 1;
  const base = Math.exp(rn(-1.1, 1.0)) * growth * burst * (wd === 0 || wd === 6 ? .6 : 1) * 62e6;
  const out = Math.round(base * rn(.005, .009)), cacheW = Math.round(base * rn(.016, .03)), inp = Math.round(base * rn(.0004, .0012));
  const cacheR = Math.round(base - out - cacheW - inp), tokens = out + cacheW + inp + cacheR;
  const prompts = Math.max(1, Math.round(base / 62e6 * rn(14, 30))), sessions = Math.max(1, Math.round(prompts / rn(3.5, 7)));
  const turns = Math.round(prompts * rn(18, 60) * (.5 + doy / 355)), tools = Math.round(turns * rn(.9, 1.3));
  const mix = MODEL_MIX(m), dm = {};
  for (const [name, w] of Object.entries(mix)) {
    const share = Math.max(0, w * rn(.5, 1.5)); dm[name] = share;
  }
  const tot = Object.values(dm).reduce((a, b) => a + b, 0), mk = dk(d).slice(0, 7);
  for (const name of Object.keys(dm)) {
    const f = dm[name] / tot; dm[name] = Math.round(tokens * f);
    const M = (models[name] ||= { name, msgs: 0, in: 0, out: 0, cacheR: 0, cacheW: 0, thinking: 0, tokens: 0 });
    M.msgs += Math.round(turns * f); M.in += Math.round(inp * f); M.out += Math.round(out * f); M.cacheR += Math.round(cacheR * f); M.cacheW += Math.round(cacheW * f); M.thinking += Math.round(out * f * .24); M.tokens += dm[name];
    (modelByMonth[mk] ||= {})[name] = (modelByMonth[mk][name] || 0) + dm[name];
  }
  daily.push({ date: dk(d), tokens, out, in: inp, cacheR, cacheW, turns, prompts, sessions, tools, models: dm });
  const nightShift = rnd() < .22 ? 1 : 0;
  for (let i = 0; i < prompts; i++) { const h = pick([...Array(24).keys()], HOURW.map((w, h) => w * (nightShift && (h >= 21 || h <= 1) ? 3 : 1) * ((wd === 0 || wd === 6) && h < 10 ? .4 : 1))); hourWeek[wd][h]++; hourTurns[h] += Math.round(turns / prompts); hourTokens[h] += Math.round(tokens / prompts); }
  const live = PROJECTS.filter(([, , a, b]) => doy / 30.4 >= a && doy / 30.4 <= b);
  for (let i = 0; i < sessions; i++) {
    const pj = pick(live, live.map((x) => x[1]))[0], P = projAgg[pj], sp = Math.max(1, Math.round(prompts / sessions * rn(.4, 1.8))), st = Math.round(tokens / sessions * rn(.3, 1.9)), hrs = +(rn(.1, 1.6) * Math.sqrt(st / 2e7)).toFixed(2);
    P.sessions++; P.prompts += sp; P.tokens += st; P.out += Math.round(st * .007); P.cost += st / 1e6 * rn(.42, .6); P.linesAdded += Math.round(st / 1e6 * rn(40, 160)); P.activeHours += hrs; P.tools += Math.round(tools / sessions);
    if (P.days[P.days.length - 1] !== dk(d)) P.days.push(dk(d));
    sessionList.push({ date: dk(d), project: pj, prompts: sp, turns: Math.round(sp * rn(12, 70)), tokens: st, hours: hrs, tools: Math.round(tools / sessions) });
  }
}
const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
const projects = Object.values(projAgg).filter((p) => p.sessions).map((p) => ({ ...p, cost: +p.cost.toFixed(2), activeHours: +p.activeHours.toFixed(1), first: p.days[0], last: p.days[p.days.length - 1] })).sort((a, b) => b.tokens - a.tokens);
let longest = 0, cur = 0, prev = null, streakEnd = null;
for (const x of daily) { const t = new Date(x.date + 'T00:00:00'); cur = prev && (t - prev) / 864e5 === 1 ? cur + 1 : 1; if (cur > longest) { longest = cur; streakEnd = x.date; } prev = t; }
const mv = Object.values(models).sort((a, b) => b.tokens - a.tokens);
const prompts = sum(daily, (d) => d.prompts), turns = sum(daily, (d) => d.turns), toolCalls = sum(daily, (d) => d.tools);
const totals = {
  tokens: sum(daily, (d) => d.tokens), inputTokens: sum(daily, (d) => d.in), outputTokens: sum(daily, (d) => d.out), cacheReadTokens: sum(daily, (d) => d.cacheR), cacheWriteTokens: sum(daily, (d) => d.cacheW),
  thinkingTokens: Math.round(sum(daily, (d) => d.out) * .24), costUSD: +sum(projects, (p) => p.cost).toFixed(2), sessions: sessionList.length, subagentRuns: 1846, prompts, assistantTurns: turns, toolCalls, toolResults: toolCalls, toolErrors: Math.round(toolCalls * .021),
  projects: projects.length, activeDays: daily.length, activeHours: +sum(projects, (p) => p.activeHours).toFixed(1), linesAdded: sum(projects, (p) => p.linesAdded), linesRemoved: Math.round(sum(projects, (p) => p.linesAdded) * .31), filesTouched: 9412,
  compactions: 613, apiErrors: 208, webSearches: 3127, webFetches: 1422, thinkingHours: 96.4, images: 487, pastes: 902, longestStreak: longest, streakEnd, firstDay: daily[0].date, lastDay: daily[daily.length - 1].date,
};
const share = (pairs, total) => pairs.map(([name, w]) => ({ name, value: Math.round(total * w) }));
const KW = '原型 系统 设计 方案 数据 接口 API 部署 调研 重构 后台 报告 agent 知识库 页面 指标 脚本 文档 测试 skill 性能 权限 登录 看板 投放 架构 数据库 迁移 组件 样式 导出 PPT 白皮书 视频 爬虫 缓存 队列 日志 监控 评审 review 发布 配置 Docker 本地 workflow 模板 检索 向量 提示词 自动化 排行榜 可视化 图表 表格 筛选 搜索 订阅 通知 支付 对账 博客 SEO GEO 关键词 竞品 用户 增长 转化 留存 埋点 灰度 回滚 CI 类型 TypeScript Python React Tailwind Postgres Redis 鉴权 上传 富文本 编辑器 时间线 甘特图 热力图 词云 分享 海报 国际化 多语言 暗色 响应式 动画 无障碍 压测 限流 重试 幂等 定时 任务 Webhook MCP 子代理 浏览器 截图 验证 回归'.split(' ');
const report = {
  meta: { demo: true, sources: [{ name: 'Claude Code', sessions: Math.round(sessionList.length * .78), tokens: Math.round(totals.tokens * .86) }, { name: 'Codex CLI', sessions: Math.round(sessionList.length * .15), tokens: Math.round(totals.tokens * .1) }, { name: 'Cursor', sessions: Math.round(sessionList.length * .07), tokens: Math.round(totals.tokens * .04) }], generatedAt: new Date(YEAR, 11, 21, 9).toISOString(), source: 'sample', root: '~/.claude · ~/.codex · Cursor', files: 3170, year: YEAR, tz: 'Asia/Shanghai' },
  totals, daily, hourWeek, hourTokens, hourTurns,
  toolCats: share([['执行命令', .41], ['阅读检索', .24], ['编写修改', .17], ['联网调研', .06], ['浏览器/桌面', .05], ['委派子代理', .03], ['MCP 连接器', .025], ['规划协调', .01], ['技能调用', .005]], toolCalls),
  taskTypes: share([['功能开发', .27], ['调试修复', .19], ['方案设计', .15], ['原型界面', .13], ['调研分析', .1], ['日常问答', .08], ['部署运维', .05], ['内容文档', .03]], prompts),
  sessionList: sessionList.filter((_, i) => i % 4 === 0),
  models: mv, modelByMonth,
  tools: share([['Bash', .41], ['Read', .17], ['Edit', .12], ['Grep', .07], ['Write', .05], ['WebSearch', .034], ['MCP · computer', .03], ['Agent', .028], ['WebFetch', .022], ['Glob', .02], ['MCP · read_page', .016], ['TodoWrite', .01], ['Skill', .005]], toolCalls),
  mcpServers: share([['Claude_Browser', .5], ['github', .2], ['linear', .12], ['claude-artifacts', .1], ['postgres', .08]], Math.round(toolCalls * .08)),
  skills: [{ name: 'dataviz', value: 86 }, { name: 'docx', value: 54 }, { name: 'code-review', value: 47 }, { name: 'pptx', value: 39 }, { name: 'deep-research', value: 28 }, { name: 'xlsx', value: 17 }],
  subagentTypes: [{ name: 'general-purpose', value: 1104 }, { name: 'Explore', value: 512 }, { name: 'fork', value: 173 }, { name: 'Plan', value: 57 }],
  bashCmds: share([['grep', .2], ['git', .15], ['sed', .12], ['cat', .1], ['node', .09], ['npm', .07], ['ls', .06], ['curl', .05], ['docker', .04], ['pnpm', .035], ['python3', .03], ['psql', .02]], Math.round(toolCalls * .41)),
  langs: share([['TypeScript', .44], ['HTML', .14], ['Python', .12], ['Markdown', .11], ['CSS', .06], ['SQL', .04], ['JSON', .04], ['Go', .03], ['Shell', .02]], 41280),
  keywords: KW.map((name, i) => ({ name, value: Math.round(1900 * Math.pow(i + 1, -.72) * rn(.85, 1.15)) })).sort((a, b) => b.value - a.value),
  prompt: { count: prompts, median: 46, p90: 380, max: 9214, avg: 131, buckets: share([['0–20', .27], ['20–50', .25], ['50–100', .17], ['100–200', .13], ['200–500', .1], ['500–1000', .05], ['1000+', .03]], prompts).map((b) => ({ label: b.name, value: b.value })), lang: { zh: Math.round(prompts * .71), en: Math.round(prompts * .11), mixed: Math.round(prompts * .18) } },
  permissionModes: share([['auto', .52], ['default', .3], ['acceptEdits', .14], ['plan', .04]], prompts),
  efforts: share([['high', .7], ['medium', .2], ['xhigh', .08], ['low', .02]], turns),
  entrypoints: share([['claude-desktop', .55], ['cli', .38], ['vscode', .07]], turns), versions: [], stopReasons: [],
  projects,
  topSessions: [['知识库平台 · 权限模型重构', '知识库平台', '2026-11-18', 9.4, 4.8], ['growth-agent · 多渠道分发流水线', 'growth-agent', '2026-12-09', 8.1, 4.1], ['投放数据看板 · 指标口径统一', '投放数据看板', '2026-10-27', 6.6, 3.7], ['白皮书·海外能源 · 全文调研与成稿', '白皮书·海外能源', '2026-09-15', 5.9, 3.2], ['atlas-console · 从 0 到可演示原型', 'atlas-console', '2026-03-22', 4.7, 3.4], ['视频脚本工坊 · 批量生成与审校', '视频脚本工坊', '2026-08-04', 4.2, 2.6]].map(([title, project, date, t, h], i) => ({ title, project, date, tokens: Math.round(t * 1e8), out: Math.round(t * 7e5), prompts: 14 - i, turns: Math.round(t * 95), tools: Math.round(t * 118), cost: +(t * 48).toFixed(2), activeHours: h, linesAdded: Math.round(t * 5200), model: i < 4 ? 'claude-opus-5-5' : 'claude-opus-4-5' })),
};
protect(report);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report));
console.log(JSON.stringify({ out: OUT, demo: true, tokens: totals.tokens, activeDays: totals.activeDays }));
