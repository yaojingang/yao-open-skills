import assert from 'node:assert/strict';
import {protect} from '../scripts/privacy.mjs';

const name='SamplePrivateSpace';
const source=days=>({
  projects:[{name,tokens:22}],
  tools:[{name:'Read',value:5},{name:'private-tool',value:3},{name:'custom-tool',value:2}],
  detail:{
    projectDays:{[name]:days},projectSessions:{[name]:1},
    sessionList:[{project:name,title:'PrivateTitle',tokens:22}],
    topSessions:[{project:name,title:'PrivateTitle',model:name+'-v1'}],
    hist:{bashCmds:{['deploy-'+name]:3,'private-launcher':1,git:2},skills:{'private-skill':9}},
    terms:{words:[[name,5],['PrivateKeyword',2],['测试',3]]}
  }
});
const data=protect({
  meta:{root:'/private/path',sources:[source(['2026-02-02','2026-02-03']),source(['2026-02-02','2026-03-01'])]},
  projects:[{name},{name:'目录未标明'}],
  models:[{name,tokens:1},{name:'模型未标明',tokens:2}],
  daily:[{models:{[name]:1,'模型未标明':2}}]
});
assert.deepEqual(data.projectStats,{count:1,bins:[0,1,0,0,0,0],monthly:{'2026-02':1,'2026-03':1}});
assert.deepEqual(data.daily[0].models,{'模型未标明':3});
assert.equal(data.models[0].tokens,3);
for(const s of data.meta.sources){
  assert.equal(s.tools.reduce((a,b)=>a+b.value,0),10);
  assert.deepEqual(s.detail.hist.bashCmds,{'其他命令':4,git:2});
  assert.deepEqual(s.detail.terms.words,[['测试',3]]);
}
const legacy=protect({meta:{},projects:[{name,days:['2026-05-01']}],topSessions:[{project:name,title:'PrivateTitle'}],keywords:[{name,value:5}]});
assert.deepEqual(legacy.projectStats.bins,[1,0,0,0,0,0]);
for(const result of [data,legacy]){
  const text=JSON.stringify(result);
  assert.doesNotMatch(text,/private|custom-tool|"project"|"projectDays"|"projectSessions"/i);
  assert.equal(JSON.stringify(protect(result)),text);
}
console.log('PASS · 项目与会话脱敏、跨来源合并、通用词与调用数、重复构建');
