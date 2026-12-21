import assert from 'node:assert/strict';
import {posterSvg} from '../assets/poster.mjs';
const sample={year:2026,sources:['Codex','Claude Code'],range:['2026-01-01','2026-12-20'],
  persona:'专题测试',mainModel:'gpt-test',totals:{tokens:1234567890,sessions:null,projects:10,activeDays:155,longestStreak:12},
  projects:[{name:'PrivateName'}],detail:{title:'PrivateTitle'},nickname:'A & B'};
for(const [fmt,size] of [['mobile','1080 1920'],['desktop','1920 1080']]){
  const result=posterSvg(sample,fmt);
  assert.ok(result.includes('viewBox="0 0 '+size+'"'));
  assert.match(result,/2 个工作台/);
  assert.match(result,/>我的 2026 AI 年度报告<\/text>/);
  assert.match(result,/A &amp; B/);
  assert.doesNotMatch(result,/PrivateName|PrivateTitle|undefined|NaN|null|<script/);
  const single=posterSvg({...sample,sources:['Codex'],keywords:['文档','<foo>']},fmt);
  assert.match(single,/Codex/);
  assert.ok(single.includes('&lt;foo&gt;'));
  assert.ok(!result.includes('文档'));
}
console.log('PASS · 双版海报尺寸、工作台、缺失值、转义和隐私');

const {posterCode}=await import('../assets/poster-link.mjs');
const qr=posterCode('https://example.org','public-id');
assert.ok(qr.path && qr.side>28);
assert.equal(posterCode('file:///local','private-id'),null);
for(const format of ['mobile','desktop']){
  const card=posterSvg({...sample,keywords:['开发']},format,null,qr);
  assert.match(card,/个人页二维码/);
  assert.match(card,/example\.org/);
  assert.match(card,/开发/);
  assert.doesNotMatch(posterSvg(sample,format),/个人页二维码/);
}
console.log('PASS · 二维码与关键词独立，未提交时无二维码');
