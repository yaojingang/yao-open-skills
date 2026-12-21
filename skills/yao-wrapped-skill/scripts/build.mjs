#!/usr/bin/env node
// AI 年度报告 · 报告构建器：把数据 JSON 注入模板，生成单文件 HTML 报告（可离线打开）。需要 Node 18+。
// 用法:
//   node build.mjs --data ./ai-wrapped-data.json --out "./AI 年度报告-2026.html"
//   node build.mjs --showcase --demo ./ai-wrapped-sample.json [--data ./ai-wrapped-data.json] --out ./showcase.html
//   node build.mjs --data ./ai-wrapped-data.json --share-url https://你的分享系统地址 --out "./AI 年度报告-2026.html"
// 真实单年报告默认启用榜单。--share-url 或 AI_WRAPPED_SHARE_URL 可换站，--no-share 关闭。
// --showcase 会额外渲染排行榜与提交演示（榜单为模拟数据），只用于展示设计，不要当作真实报告分发。
// 退出码: 0 成功 · 2 参数或输入文件有误
import fs from 'node:fs';
import {protect} from './privacy.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null; };
const showcase = argv.includes('--showcase');
const fail = (msg) => { console.error(msg); process.exit(2); };

const load = (p, label) => {
  if (!p) return null;
  const file = path.resolve(p);
  if (!fs.existsSync(file)) fail(`找不到${label}: ${file}`);
  let json;
  try { json = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { fail(`${label}不是合法 JSON: ${file}`); }
  if (!json.totals || !Array.isArray(json.daily) || !json.daily.length) fail(`${label}缺少 totals / daily，请先运行 extract.mjs: ${file}`);
  return protect(json);
};
const real = load(opt('data'), '数据文件');
const demo = load(opt('demo'), '示例数据');
if (!real && !demo) fail('需要 --data <extract.mjs 的输出>；展示版另加 --showcase --demo <sample.mjs 的输出>');
if (showcase && !demo) fail('--showcase 需要 --demo <sample.mjs 的输出>');
if (!opt('out')) fail('需要 --out <报告.html>');
const defaultShareUrl = 'https://2026.laoyao.cn';
const customUrl = opt('share-url');
if (argv.includes('--share-url') && !customUrl) fail('--share-url 需要提供分享后台地址');
const rawShare = customUrl || process.env.AI_WRAPPED_SHARE_URL || defaultShareUrl;
const {firstDay, lastDay} = real?.totals || {};
const annual = /^\d{4}-\d{2}-\d{2}$/.test(firstDay) && /^\d{4}-\d{2}-\d{2}$/.test(lastDay)
  && firstDay.slice(0,4) === lastDay.slice(0,4);
let shareUrl = null;
if (real?.meta?.source==='multi' && showcase) fail('多工作台数据与展示版请分开构建');
if (annual && !showcase && !real.meta?.demo && !argv.includes('--no-share')) {
  let u; try { u = new URL(rawShare); } catch { fail('请检查 --share-url 或 AI_WRAPPED_SHARE_URL 的网址格式'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') fail('--share-url 必须以 http:// 或 https:// 开头');
  if (u.username || u.password || u.search || u.hash) fail('--share-url 只需要站点地址，不要带账号、查询参数或 #');
  shareUrl = (u.origin + u.pathname).replace(/\/+$/, '');
}

const safe = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
const tpl = fs.readFileSync(path.join(here, '..', 'assets', 'report.template.html'), 'utf8');
for (const mark of ['/*__DEMO__*/null', '/*__REAL__*/null', '/*__CONFIG__*/{ showcase: false, shareUrl: null }']) if (!tpl.includes(mark)) fail(`模板缺少占位符 ${mark}`);
const inlineModule = name => fs.readFileSync(path.join(here,'..','assets',name),'utf8')
  .replace(/^import .* from .*;$/gm,'').replace(/^export default qrcode;$/gm,'').replace(/^export /gm,'');
const renderer = [inlineModule('topbar.mjs'),inlineModule('vocabulary.mjs'),inlineModule('report-data.mjs'),inlineModule('share-data.mjs'),inlineModule('poster.mjs'), ...(shareUrl ? [inlineModule('qrcode.mjs'),inlineModule('poster-link.mjs')] : [])].join('\n');
if(!tpl.includes('/*__POSTER__*/')) fail('模板缺少海报占位符');
const out = path.resolve(opt('out'));
const html = tpl
  .replace('/*__TOPBAR_CSS__*/', () => fs.readFileSync(path.join(here,'..','assets','topbar.css'),'utf8'))
  .replace('/*__POSTER__*/', () => renderer)
  .replace('/*__DEMO__*/null', () => safe(showcase ? demo : real ? null : demo))
  .replace('/*__REAL__*/null', () => safe(real))
  .replace('/*__CONFIG__*/{ showcase: false, shareUrl: null }', () => safe({ showcase, shareUrl }));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(JSON.stringify({ out, kb: Math.round(html.length / 1024), showcase, shareUrl, datasets: [real && '本机实测', (showcase || !real) && demo && '示例'].filter(Boolean) }));
