#!/usr/bin/env node
// AI 年度报告 · 日志提取器
// 读取 ~/.claude/projects 下的全部会话日志（JSONL），聚合为一份报告数据 JSON。
// 只做本地只读统计：不联网、不修改任何日志。需要 Node 18+。
// 用法: node extract.mjs [--year 2026] [--out ./ai-wrapped-data.json] [--root ~/.claude/projects]
// 退出码: 0 成功 · 2 日志目录不存在 · 3 所选范围内没有可统计的会话

import fs from 'node:fs';
import {protect} from './privacy.mjs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, arr) => {
    if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]);
    return acc;
  }, [])
);
const ROOT = (args.root || path.join(os.homedir(), '.claude', 'projects')).replace(/^~/, os.homedir());
const YEAR = args.year ? Number(args.year) : null;
const OUT = path.resolve(typeof args.out === 'string' ? args.out : 'ai-wrapped-data.json');
if (!fs.existsSync(ROOT)) { console.error(`找不到日志目录: ${ROOT}（可用 --root 指定）`); process.exit(2); }

// ---------- helpers ----------
const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, value]) => ({ name, value }));

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}

const SKIP_PREFIX = ['{"type":"api-request', '{"type":"data-flow-records"', '{"type":"atis-latch"', '{"type":"relocated"', '{"type":"last-prompt"', '{"type":"tools-used"', '{"type":"queue-operation"'];

import { cleanPrompt, collectKeywords, TASK_TYPES } from './prompt.mjs';
const EXT_LANG = { ts: 'TypeScript', tsx: 'TypeScript', js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', py: 'Python', md: 'Markdown', html: 'HTML', css: 'CSS', scss: 'CSS', json: 'JSON', yml: 'YAML', yaml: 'YAML', sql: 'SQL', sh: 'Shell', go: 'Go', rs: 'Rust', java: 'Java', vue: 'Vue', svg: 'SVG', toml: 'TOML', prisma: 'Prisma', txt: 'Text', swift: 'Swift', kt: 'Kotlin' };

const TOOL_CAT = { Bash: '执行命令', Read: '阅读检索', Grep: '阅读检索', Glob: '阅读检索', Edit: '编写修改', Write: '编写修改', NotebookEdit: '编写修改', WebSearch: '联网调研', WebFetch: '联网调研', Agent: '委派子代理', Task: '委派子代理', Skill: '技能调用', TodoWrite: '规划协调', ToolSearch: '规划协调', AskUserQuestion: '规划协调', Workflow: '委派子代理' };
// ---------- accumulators ----------
const G = {
  byDay: {},            // day -> {tokens,out,in,cacheR,cacheW,msgs,prompts,sessions:Set,cost}
  hourWeek: Array.from({ length: 7 }, () => Array(24).fill(0)), // [weekday][hour] = prompts+assistant turns
  hourTokens: Array(24).fill(0), hourTurns: Array(24).fill(0),
  models: {},           // model -> {msgs,in,out,cacheR,cacheW,thinking}
  modelByMonth: {},     // month -> model -> tokens(out+in+cacheW)
  toolCats: {}, taskTypes: {},
  tools: {}, mcpServers: {}, skills: {}, subagentTypes: {}, bashCmds: {},
  langs: {}, fileEdits: {}, filesTouched: new Set(),
  keywords: {}, promptLens: [], promptLang: { zh: 0, en: 0, mixed: 0 },
  permissionModes: {}, efforts: {}, entrypoints: {}, versions: {}, stopReasons: {},
  apiErrors: 0, compactions: 0, webSearches: 0, webFetches: 0, thinkingMs: 0, thinkingTokens: 0,
  toolErrors: 0, toolResults: 0, images: 0, pastes: 0,
  sessions: [],
};
const seenUuid = new Set();
const seenMsgId = new Map(); // message.id -> usage counted

const MARKERS = ['package.json', '.git', 'pyproject.toml', 'go.mod', 'Cargo.toml', 'pom.xml', 'README.md', 'index.html', 'SKILL.md', 'docs', 'src', 'prototype'];
const projCache = new Map();
const isProjectDir = (d) => { if (!projCache.has(d)) { let ok = false; try { ok = fs.statSync(d).isDirectory() && MARKERS.some((m) => fs.existsSync(path.join(d, m))); } catch {} projCache.set(d, ok); } return projCache.get(d); };
const ROOT_MARK = ['package.json', '.git', 'pyproject.toml', 'go.mod', 'Cargo.toml', 'pom.xml'];
const rootIsProject = (d) => { const k = 'R' + d; if (!projCache.has(k)) projCache.set(k, ROOT_MARK.some((m) => fs.existsSync(path.join(d, m)))); return projCache.get(k); };

function projectOf(root, p) {
  if (!p || !root || rootIsProject(root)) return null;
  let rel = path.relative(root, p);
  if (rel.startsWith('..')) return null;
  rel = rel.replace(/^\.claude\/worktrees\/[^/]+\/?/, '');
  const first = rel.split(path.sep)[0];
  if (!first || first.startsWith('.') || rel.split(path.sep).length < 2) return null;
  return isProjectDir(path.join(root, first)) ? first : null;
}

async function processFile(file) {
  const projDir = path.relative(ROOT, file).split(path.sep)[0];
  const isSub = file.includes(`${path.sep}subagents${path.sep}`);
  const parentId = isSub ? path.relative(ROOT, file).split(path.sep)[1] : null;
  const S = { id: path.basename(file, '.jsonl'), parentId, projDir, isSub, title: null, root: null, first: null, last: null, activeMs: 0, prompts: 0, turns: 0, tokens: 0, out: 0, cost: 0, linesAdded: 0, linesRemoved: 0, tools: 0, projVotes: {}, models: {}, firstPrompt: null, days: new Set() };
  let lastTs = null;
  const costStates = [];
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line || SKIP_PREFIX.some((p) => line.startsWith(p))) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    const t = o.type;
    if (t === 'custom-title') { continue; }
    if (YEAR && o.timestamp && new Date(o.timestamp).getFullYear() !== YEAR) continue;
    if (t === 'cost-state') { costStates.push(o); continue; }
    if (t === 'file-history-delta') { if (o.trackingPath) { G.filesTouched.add(o.trackingPath); } continue; }
    if (t === 'system') { if (o.subtype === 'compact_boundary') G.compactions++; continue; }
    if (t !== 'user' && t !== 'assistant') continue;
    if (o.uuid) { if (seenUuid.has(o.uuid)) continue; seenUuid.add(o.uuid); }
    const ts = o.timestamp ? new Date(o.timestamp) : null;
    if (!ts || isNaN(ts)) continue;
    if (YEAR && ts.getFullYear() !== YEAR) continue;
    if (!S.root && o.cwd) S.root = o.cwd;
    if (!S.first) S.first = ts; S.last = ts;
    if (lastTs) { const gap = ts - lastTs; if (gap > 0 && gap < 10 * 60e3) S.activeMs += gap; }
    lastTs = ts;
    const dk = dayKey(ts);
    const D = (G.byDay[dk] ||= { tokens: 0, out: 0, in: 0, cacheR: 0, cacheW: 0, msgs: 0, prompts: 0, sessions: new Set(), tools: 0 });
    D.sessions.add(S.id); S.days.add(dk);
    if (o.version) inc(G.versions, o.version.split('.').slice(0, 2).join('.'));
    if (o.entrypoint) inc(G.entrypoints, o.entrypoint);

    if (t === 'user') {
      const c = o.message?.content;
      let text = '';
      let isToolResult = false;
      if (typeof c === 'string') text = c;
      else if (Array.isArray(c)) for (const b of c) {
        if (b.type === 'text') text += b.text + '\n';
        else if (b.type === 'tool_result') { isToolResult = true; G.toolResults++; if (b.is_error) G.toolErrors++; }
        else if (b.type === 'image') G.images++;
      }
      if (isToolResult || o.isMeta || o.isCompactSummary || o.isSidechain || isSub) continue;
      if (/<pasted_content/.test(text)) G.pastes++;
      const clean = cleanPrompt(text);
      if (!clean || clean.length < 2) continue;
      S.prompts++; D.prompts++;

      G.hourWeek[ts.getDay()][ts.getHours()]++;
      G.promptLens.push(clean.length);
      const zh = (clean.match(/[\u4e00-\u9fff]/g) || []).length, en = (clean.match(/[a-zA-Z]/g) || []).length;
      inc(G.promptLang, zh > en * 2 ? 'zh' : en > zh * 2 ? 'en' : 'mixed');
      if (o.permissionMode) inc(G.permissionModes, o.permissionMode);
      collectKeywords(clean, G.keywords);
      inc(G.taskTypes, (TASK_TYPES.find(([, re]) => re.test(clean.slice(0, 400))) || ['日常问答'])[0]);
      continue;
    }

    // assistant
    if (o.isApiErrorMessage) { G.apiErrors++; continue; }
    const m = o.message || {};
    const model = m.model;
    if (!model || model === '<synthetic>') continue;
    if (o.effort) inc(G.efforts, o.effort);
    if (o.thinkingDurationMs) G.thinkingMs += o.thinkingDurationMs;
    for (const b of m.content || []) {
      if (b.type !== 'tool_use') continue;
      S.tools++; D.tools++;
      const name = b.name || '';
      if (name.startsWith('mcp__')) { const srv = name.split('__')[1]; inc(G.mcpServers, /^[0-9a-f-]{36}$/.test(srv) ? 'connector' : srv); inc(G.tools, 'MCP · ' + name.split('__').slice(2).join('__')); }
      else inc(G.tools, name);
      const inp = b.input || {};
      if (name === 'WebSearch') G.webSearches++;
      if (name === 'WebFetch') G.webFetches++;
      inc(G.toolCats, TOOL_CAT[name] || (name.startsWith('mcp__') ? (/Browser|chrome|computer/i.test(name) ? '浏览器/桌面' : 'MCP 连接器') : '其他'));
      if (name === 'Skill' && inp.skill) inc(G.skills, inp.skill);
      if ((name === 'Agent' || name === 'Task')) inc(G.subagentTypes, inp.subagent_type || 'general-purpose');
      if (name === 'Bash' && typeof inp.command === 'string') {
        const cmd = inp.command.replace(/^(export [^;&]+[;&]+\s*|cd [^;&]+[;&]+\s*)+/, '').trim().split(/\s+/)[0]?.replace(/^.*\//, '');
        if (cmd && /^[a-z][\w.-]+$/.test(cmd) && !['for', 'source', 'if', 'while', 'echo', 'export', 'cd', 'true', 'set'].includes(cmd)) inc(G.bashCmds, cmd);
      }
      if ((name === 'Edit' || name === 'Write' || name === 'NotebookEdit') && inp.file_path) {
        const ext = path.extname(inp.file_path).slice(1).toLowerCase();
        inc(G.langs, EXT_LANG[ext] || (ext ? '.' + ext : 'other'));
        G.filesTouched.add(inp.file_path);
        const pj = projectOf(S.root || '', inp.file_path); if (pj) inc(S.projVotes, pj, 3);
      }
      if (name === 'Read' && inp.file_path) { const pj = projectOf(S.root || '', inp.file_path); if (pj) inc(S.projVotes, pj, 1); }
    }
    // usage: dedupe per API message id (one API response is logged once per content block)
    const u = m.usage;
    if (u && m.id) {
      const prev = seenMsgId.get(m.id);
      const cur = { i: u.input_tokens || 0, o: u.output_tokens || 0, r: u.cache_read_input_tokens || 0, w: u.cache_creation_input_tokens || 0, th: u.output_tokens_details?.thinking_tokens || 0, ws: u.server_tool_use?.web_search_requests || 0, wf: u.server_tool_use?.web_fetch_requests || 0 };
      const d = prev ? { i: cur.i - prev.i, o: cur.o - prev.o, r: cur.r - prev.r, w: cur.w - prev.w, th: cur.th - prev.th, ws: cur.ws - prev.ws, wf: cur.wf - prev.wf } : cur;
      if (!prev) { S.turns++; D.msgs++; G.hourTurns[ts.getHours()]++; if (m.stop_reason) inc(G.stopReasons, m.stop_reason); }
      if (!prev || d.o > 0 || d.i > 0) {
        seenMsgId.set(m.id, prev ? { i: Math.max(cur.i, prev.i), o: Math.max(cur.o, prev.o), r: Math.max(cur.r, prev.r), w: Math.max(cur.w, prev.w), th: Math.max(cur.th, prev.th), ws: Math.max(cur.ws, prev.ws), wf: Math.max(cur.wf, prev.wf) } : cur);
        const pos = (x) => Math.max(0, x);
        const tot = pos(d.i) + pos(d.o) + pos(d.r) + pos(d.w);
        const M = (G.models[model] ||= { msgs: 0, in: 0, out: 0, cacheR: 0, cacheW: 0, thinking: 0 });
        if (!prev) M.msgs++;
        M.in += pos(d.i); M.out += pos(d.o); M.cacheR += pos(d.r); M.cacheW += pos(d.w); M.thinking += pos(d.th);
        D.tokens += tot; D.out += pos(d.o); D.in += pos(d.i); D.cacheR += pos(d.r); D.cacheW += pos(d.w);
        S.tokens += tot; S.out += pos(d.o); inc(S.models, model, tot);
        G.hourTokens[ts.getHours()] += tot;
        G.thinkingTokens += pos(d.th); G.webSearches += pos(d.ws); G.webFetches += pos(d.wf);
        const mk = dk.slice(0, 7); inc((G.modelByMonth[mk] ||= {}), model, tot);
        inc((D.models ||= {}), model, tot);
      }
    }
  }
  if (!S.first) return;
  if (costStates.length) {
    const last = costStates[costStates.length - 1];
    S.cost = Math.max(...costStates.map((c) => c.totalCostUSD || 0));
    S.linesAdded = Math.max(...costStates.map((c) => c.totalLinesAdded || 0));
    S.linesRemoved = Math.max(...costStates.map((c) => c.totalLinesRemoved || 0));
    S.toolMs = last.totalToolDuration || 0; S.apiMs = last.totalAPIDuration || 0;
  }
  const rootName = S.root ? path.basename(S.root) : projDir;
  const voted = Object.entries(S.projVotes).sort((a, b) => b[1] - a[1])[0];
  S.project = voted ? voted[0] : rootName;
  if (/^scratch-\d{4}/.test(S.project)) S.project = '临时工作区';
  G.sessions.push(S);
}

// ---------- run ----------
const isSubFile = (f) => f.includes(`${path.sep}subagents${path.sep}`);
const files = walk(ROOT).sort((a, b) => isSubFile(a) - isSubFile(b) || a.localeCompare(b));
const t0 = Date.now();
for (const f of files) await processFile(f);

const byId = new Map(G.sessions.filter((s) => !s.isSub).map((s) => [s.id, s]));
for (const s of G.sessions) if (s.isSub && byId.has(s.parentId)) s.project = byId.get(s.parentId).project;
const main = G.sessions.filter((s) => !s.isSub);
const subs = G.sessions.filter((s) => s.isSub);
const days = Object.keys(G.byDay).sort();
if (!days.length || !G.sessions.some((s) => !s.isSub)) { console.error(`在 ${ROOT} 里没有找到${YEAR ? ' ' + YEAR + ' 年的' : ''}可统计会话`); process.exit(3); }
const sum = (arr, f) => arr.reduce((a, x) => a + (f(x) || 0), 0);

// streaks
let longest = 0, cur = 0, prev = null, streakEnd = null;
for (const d of days) {
  const dt = new Date(d + 'T00:00:00');
  cur = prev && (dt - prev) / 864e5 === 1 ? cur + 1 : 1;
  if (cur > longest) { longest = cur; streakEnd = d; }
  prev = dt;
}

// projects
const projects = {};
for (const s of G.sessions) {
  const P = (projects[s.project] ||= { name: s.project, sessions: 0, prompts: 0, tokens: 0, out: 0, cost: 0, linesAdded: 0, activeMs: 0, first: s.first, last: s.last, tools: 0, days: new Set() });
  for (const d of s.days) P.days.add(d);
  if (!s.isSub) P.sessions++;
  P.prompts += s.prompts; P.tokens += s.tokens; P.out += s.out; P.cost += s.cost; P.linesAdded += s.linesAdded; P.activeMs += s.activeMs; P.tools += s.tools;
  if (s.first < P.first) P.first = s.first; if (s.last > P.last) P.last = s.last;
}

const totals = {
  tokens: sum(Object.values(G.models), (m) => m.in + m.out + m.cacheR + m.cacheW),
  inputTokens: sum(Object.values(G.models), (m) => m.in),
  outputTokens: sum(Object.values(G.models), (m) => m.out),
  cacheReadTokens: sum(Object.values(G.models), (m) => m.cacheR),
  cacheWriteTokens: sum(Object.values(G.models), (m) => m.cacheW),
  thinkingTokens: G.thinkingTokens,
  costUSD: main.some(s=>s.cost>0) ? +sum(main, (s) => s.cost).toFixed(2) : null,
  sessions: main.length, subagentRuns: Object.values(G.subagentTypes).reduce((a, b) => a + b, 0),
  prompts: sum(main, (s) => s.prompts), assistantTurns: sum(G.sessions, (s) => s.turns),
  toolCalls: sum(G.sessions, (s) => s.tools), toolResults: G.toolResults, toolErrors: G.toolErrors,
  projects: Object.keys(projects).length, activeDays: days.length,
  activeHours: +(sum(G.sessions, (s) => s.activeMs) / 36e5).toFixed(1),
  linesAdded: sum(main, (s) => s.linesAdded), linesRemoved: sum(main, (s) => s.linesRemoved),
  filesTouched: G.filesTouched.size,
  compactions: G.compactions, apiErrors: G.apiErrors, webSearches: G.webSearches, webFetches: G.webFetches,
  thinkingHours: +(G.thinkingMs / 36e5).toFixed(1), images: G.images, pastes: G.pastes,
  longestStreak: longest, streakEnd, firstDay: days[0], lastDay: days[days.length - 1],
};

const lens = G.promptLens.sort((a, b) => a - b);
const q = (p) => lens[Math.floor((lens.length - 1) * p)] || 0;
const lenBuckets = [[0, 20], [20, 50], [50, 100], [100, 200], [200, 500], [500, 1000], [1000, 1e9]].map(([a, b]) => ({ label: b > 1e8 ? `${a}+` : `${a}–${b}`, value: lens.filter((x) => x >= a && x < b).length }));

const report = {
  meta: { demo: false, sources: [{ name: 'Claude Code', sessions: main.length, tokens: totals.tokens }], generatedAt: new Date().toISOString(), source: 'claude-code', root: ROOT.replace(os.homedir(), '~'), files: files.length, year: YEAR, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, extractMs: Date.now() - t0 },
  totals,
  daily: days.map((d) => { const x = G.byDay[d]; return { date: d, tokens: x.tokens, out: x.out, in: x.in, cacheR: x.cacheR, cacheW: x.cacheW, turns: x.msgs, prompts: x.prompts, sessions: x.sessions.size, tools: x.tools, models: x.models || {} }; }),
  hourWeek: G.hourWeek, hourTokens: G.hourTokens, hourTurns: G.hourTurns,
  toolCats: top(G.toolCats, 10), taskTypes: top(G.taskTypes, 10),
  sessionList: main.map((s) => ({ date: dayKey(s.first), project: s.project, prompts: s.prompts, turns: s.turns, tokens: s.tokens, hours: +(s.activeMs / 36e5).toFixed(2), tools: s.tools })),
  models: Object.entries(G.models).map(([name, m]) => ({ name, ...m, tokens: m.in + m.out + m.cacheR + m.cacheW })).sort((a, b) => b.tokens - a.tokens),
  modelByMonth: G.modelByMonth,
  tools: top(G.tools, 20), mcpServers: top(G.mcpServers, 10), skills: top(G.skills, 10), subagentTypes: top(G.subagentTypes, 8), bashCmds: top(G.bashCmds, 15),
  langs: top(G.langs, 12),
  keywords: top(G.keywords, Object.keys(G.keywords).length),
  prompt: { count: lens.length, median: q(0.5), p90: q(0.9), max: lens[lens.length - 1] || 0, avg: Math.round(sum(lens, (x) => x) / (lens.length || 1)), buckets: lenBuckets, lang: G.promptLang },
  permissionModes: top(G.permissionModes, 6), efforts: top(G.efforts, 6), entrypoints: top(G.entrypoints, 6), versions: top(G.versions, 8), stopReasons: top(G.stopReasons, 6),
  projects: Object.values(projects).sort((a, b) => b.tokens - a.tokens).map((p) => ({ ...p, cost: +p.cost.toFixed(2), activeHours: +(p.activeMs / 36e5).toFixed(1), first: dayKey(p.first), last: dayKey(p.last), activeMs: undefined, days: [...p.days].sort() })),
  topSessions: main.sort((a, b) => b.tokens - a.tokens).slice(0, 12).map((s) => ({ title: 'Claude Code · ' + dayKey(s.first), project: s.project, date: dayKey(s.first), tokens: s.tokens, out: s.out, prompts: s.prompts, turns: s.turns, tools: s.tools, cost: +s.cost.toFixed(2), activeHours: +(s.activeMs / 36e5).toFixed(1), linesAdded: s.linesAdded, model: Object.entries(s.models).sort((a, b) => b[1] - a[1])[0]?.[0] })),
};

protect(report);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report, null, 1));
// 给调用方（agent）的精简摘要：只含聚合数字，用于写聊天里的三五句亮点
console.log(JSON.stringify({ out: OUT, range: [totals.firstDay, totals.lastDay], files: files.length, totals, mainModel: report.models[0]?.name, topKeywords: report.keywords.slice(0, 12).map((k) => k.name), topTaskType: report.taskTypes[0]?.name, topTool: report.tools[0]?.name }, null, 1));
