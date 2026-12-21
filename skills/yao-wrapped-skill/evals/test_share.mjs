import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const build = fileURLToPath(new URL('../scripts/build.mjs', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'wrapped-share-'));
const data = join(dir, 'input.json'), out = join(dir, 'output.html');
const local = 'http://127.0.0.1:18942';
function check(expected, {args = [], envUrl, demo = false, lastDay = '2026-02-01', source = 'multi', bad = false} = {}) {
  const env = {...process.env};
  delete env.AI_WRAPPED_SHARE_URL;
  if (envUrl !== undefined) env.AI_WRAPPED_SHARE_URL = envUrl;
  writeFileSync(data, JSON.stringify({
    meta: {source, demo}, totals: {tokens: 12, firstDay: '2026-01-01', lastDay},
    daily: [{date:'2026-01-01', tokens:12}]
  }));
  const input = args.includes('--showcase') ? '--demo' : '--data';
  const result = spawnSync(process.execPath, [build, input, data, '--out', out, ...args], {env, encoding:'utf8'});
  assert.equal(result.status, bad ? 2 : 0, result.stderr);
  if (bad) return;
  assert.equal(JSON.parse(result.stdout).shareUrl, expected);
  const html = readFileSync(out, 'utf8');
  for (const file of ['topbar.css', 'topbar.mjs']) {
    const asset = readFileSync(new URL('../assets/' + file, import.meta.url), 'utf8');
    assert.ok(html.includes(asset), '离线文件应内嵌 ' + file);
  }
  const config = html.match(/^const CONFIG = (.+);$/m);
  assert.equal(JSON.parse(config[1]).shareUrl, expected);
}
try {
  check('https://2026.laoyao.cn');
  check('https://2026.laoyao.cn', {source:'claude-code'});
  check(local, {envUrl:local + '/'});
  check(local, {args:['--share-url',local], envUrl:'https://example.org'});
  check(null, {args:['--no-share']});
  check(null, {args:['--no-share'], envUrl:local});
  check(null, {lastDay:'2027-01-01'});
  check(null, {demo:true});
  check(null, {demo:true, args:['--showcase'], envUrl:local});
  check(null, {bad:true, args:['--share-url']});
  check(null, {bad:true, args:['--share-url','file:///tmp']});
  check(null, {bad:true, envUrl:'https://example.org/?token=test'});
  console.log('PASS · 默认榜单、自定义地址、离线模式、跨年、演示与错误参数');
} finally {
  rmSync(dir, {recursive:true, force:true});
}
