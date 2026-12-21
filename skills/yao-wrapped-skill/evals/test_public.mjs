import assert from 'node:assert/strict';
import {projectReport,checkReport,restoreReport} from '../assets/report-data.mjs';

const date='2026-02-02';
const totals={firstDay:date,lastDay:date,activeDays:1,longestStreak:1,tokens:20,sessions:1,projects:1,assistantTurns:1};
const raw={totals,cover:{},quality:{明细:20},models:[{name:'private-workspace',tokens:20}],
  modelByMonth:{'2026-02':{'private-workspace':20}},daily:[{date,tokens:20,models:{'private-workspace':20}}],
  prompt:{lang:{zh:1,en:0,mixed:0},median:6,avg:6,p90:6,buckets:[1,0,0,0,0,0,0].map(value=>({value}))},
  sessionList:[{prompts:1,tokens:20,id:'private-id'}],topSessions:[{title:'private-title',tokens:20}],
  taskTypes:[],toolCats:[],efforts:[],tools:[{name:'private-command',value:3}],mcpServers:[],subagentTypes:[],skills:[],bashCmds:[],langs:[],
  hourWeek:Array.from({length:7},()=>Array(24).fill(1)),hourTurns:Array(24).fill(0),keywords:[{name:'报告',value:6},{name:'private-word',value:1}]};
for(const calendar of [false,true])for(const clock of [false,true])for(const kw of [false,true]){
  const opts={calendar,clock,kw},keywords=kw?['报告']:undefined;
  const report=projectReport([raw],2026,opts,keywords);
  const sub={year:2026,range:[date,date],totals:{tokens:20,sessions:1,projects:1},radar:{夜战:null},peakHour:null,keywords,report,
    workbenches:[{id:'codex',tokens:20,sessions:1}],sources:['Codex'],mainModel:'模型未标明',modelShare:[{model:'模型未标明',share:1}]};
  checkReport(report,sub);
  assert.doesNotMatch(JSON.stringify(report),/private-|sessionList|topSessions|projectDays/);
  const [view]=report.views;
  assert.equal('daily' in view,calendar);
  assert.equal('dailyModels' in view,calendar);
  assert.equal('clock' in view,clock);
  assert.equal('wordCounts' in view,kw);
  const {R}=restoreReport(sub,'');
  assert.equal(R.totals.tokens,20);
  assert.equal(R.daily.length,+calendar);
  assert.equal(R.missing.has('夜战'),!clock);
  assert.equal(R.keywords.length,+kw);
  assert.equal(R.models[0].out,null);
  for(const change of [{path:'private-path'},{models:[]},{quality:[5,6,9,10]},{totals:{...view.totals,tokens:19}},
    {labels:{...view.labels,tools:[['private-command',1]]}},{daily:[[date,99,0,0,0,0,0]]},{clock:[2]},{wordCounts:[0,1]}]){
    assert.throws(()=>checkReport({...report,views:[{...view,...change}]},sub));
  }
}
console.log('PASS · 分享白名单、八组公开选项、字段缺失、会话分组与非法数据拒绝');
