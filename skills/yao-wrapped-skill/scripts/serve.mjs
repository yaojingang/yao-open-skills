#!/usr/bin/env node
// 本地预览用的极简静态服务器，仅监听 127.0.0.1。需要 Node 18+。
// 用法: node serve.mjs <报告.html> [port]   （只对外提供这一个文件所在目录，首页即该文件）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const file = path.resolve(process.argv[2] || 'report.html');
if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { console.error(`找不到报告文件: ${file}`); process.exit(2); }
const root = path.dirname(file);
const port = Number(process.argv[3] || 18940);
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const target = rel === '/' ? file : path.join(root, rel);
  if (!target.startsWith(root) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(target)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(target).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`));
