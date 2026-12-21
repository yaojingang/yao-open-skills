#!/usr/bin/env node
// 统一入口。保留原有的 --root 单目录用法。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const args = process.argv.slice(2);
const legacy = args.includes('--root') || args.includes('--claude-detail');
if (legacy && args.some(v=>/^--(?:source|home|usage|independent-usage|import-usage|no-codex-proxy)(?:=|$)/.test(v))) {
  console.error('--root / --claude-detail 仅用于 Claude Code 独立分析，不能与多工作台或用量导入参数同用');
  process.exit(2);
}
if (legacy) {
  await import('./claude.mjs');
} else {
  const script = fileURLToPath(new URL('./workbenches.py', import.meta.url));
  const result = spawnSync(process.platform === 'win32' ? 'python' : 'python3',
    ['-I', '-B', script, ...args], { stdio: 'inherit', env: { ...process.env, WRAPPED_NODE: process.execPath } });
  if (result.error) console.error('多工作台模式需要 Python 3.9+，请检查 Python 可执行文件');
  process.exitCode = result.status ?? 2;
}
