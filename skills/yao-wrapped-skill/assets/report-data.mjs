import {common, vocabulary} from './vocabulary.mjs';

// Only aggregate numbers and known category labels cross the sharing boundary.
const reportMetrics = 'tokens addedTokens independentTokens sessions subagentRuns activeDays longestStreak projects toolCalls assistantTurns prompts activeHours thinkingHours sessionTokens inputTokens outputTokens cacheReadTokens cacheWriteTokens thinkingTokens compactions split identifiedSessions pairedTurns pairedPrompts pairedTokens images webSearches filesTouched toolResults toolErrors pastes costUSD nativeUSD proxyUSD estimateUSD historyUSD linesAdded linesRemoved'.split(' ');
const reportLabels = {
  ...vocabulary,
  taskTypes:['其他', '日常问答 调研分析 方案设计 部署运维 调试修复 功能开发 原型界面 内容文档'.split(' ')],
  toolCats:['其他', '执行命令 规划协调 委派子代理 阅读检索 编写修改 技能调用 联网调研'.split(' ').concat('mcp 连接器')],
  efforts:['其他', 'none minimal low medium high xhigh ultra max auto adaptive'.split(' ')]
};
const reportCoverage='tokens tools results files lines cost hours thinking effort compactions search images pastes paired'.split(' ');
const reportQuality=['明细','会话汇总','历史日汇总'];
const reportDays=['tokens','prompts','sessions','turns','subTokens','snapshot'];
const reportModelFields=['tokens','msgs','in','out','cacheR','cacheW','thinking'];
const reportSum=xs=>xs.reduce((n,x)=>n+x,0);
const monthKey=(year,i)=>year+'-'+String(i+1).padStart(2,'0');
const validModel=name=>typeof name==='string' && (name==='模型未标明'||/^(?:gpt|o[1-9]|claude|gemini|codex|glm|deepseek|qwen|kimi|minimax|mistral|llama|grok|doubao|antigravity-gemini|sonnet|opus|haiku|openai|auto)(?:[._:-][a-z0-9]+)*$/i.test(name)) && name.length<=64;
export const publicModel=name=>{
  const id=String(name||'').replace(/^(?:openai|anthropic|google|azure|openrouter)\//i,'');
  return validModel(id)?id:'模型未标明';
};

function reportModels(R,year){
  const groups=new Map();
  for(const m of R.models){
    const name=publicModel(m.name);
    if(!groups.has(name))groups.set(name,{name,counts:reportModelFields.map(()=>null),months:Array(12).fill(0)});
    const row=groups.get(name);
    reportModelFields.forEach((k,i)=>{if(m[k]!=null)row.counts[i]=(row.counts[i]??0)+m[k];});
    row.months.forEach((_,i)=>{row.months[i]+=R.modelByMonth[monthKey(year,i)]?.[m.name]||0;});
  }
  return [...groups.values()].sort((a,b)=>b.counts[0]-a.counts[0]);
}

function projectScope(R,year,opts,terms){
  const t=R.totals, p=R.prompt, stats=R.projectStats||{};
  const labels={};
  for(const [key,[fallback,known]] of Object.entries(reportLabels)){
    const group=new Map();
    for(const {name,value} of R[key]){
      const label=known.includes(name.toLowerCase())?name:fallback;
      group.set(label,(group.get(label)||0)+value);
    }
    labels[key]=[...group].sort((a,b)=>b[1]-a[1]);
  }
  // Bucket session samples by powers of two. No session record or title is sent.
  const cells=new Map();
  for(const s of R.sessionList){
    if(!s.prompts||!s.tokens)continue;
    const key=[Math.floor(Math.log2(s.prompts)),Math.floor(Math.log2(s.tokens))].join(',');
    cells.set(key,(cells.get(key)||0)+1);
  }
  const view={
    range:[t.firstDay,t.lastDay],
    totals:Object.fromEntries(reportMetrics.filter(k=>t[k]!=null).map(k=>[k,t[k]])),
    quality:reportQuality.map(k=>R.quality[k]||0),
    coverage:reportCoverage.filter(k=>R.cover[k]),
    subTokens:R.subTokens??reportSum(R.daily.map(d=>d.subTokens||0)),
    models:reportModels(R,year),labels,
    projectBins:stats.bins||Array(6).fill(0),
    projectMonths:Array.from({length:12},(_,i)=>stats.monthly?.[monthKey(year,i)]||0),
    prompt:[p.lang.zh,p.lang.mixed,p.lang.en,p.median,p.avg,p.p90,...p.buckets.map(b=>b.value)],
    cells:[...cells].map(([key,n])=>[...key.split(',').map(Number),n]),
    largest:[] // 兼容旧版分享协议
  };
  if(R.groupedLengths)view.groupedLengths=true;
  if(R.deviceProjects)view.deviceProjects=true;
  if(opts.calendar)view.daily=R.daily.map(d=>[d.date,...reportDays.map(k=>d[k]||0)]);
  // A one-month drilldown uses the daily or weekly chart in the local template.
  if(opts.calendar&&Object.keys(R.modelByMonth).length===1){
    const indices=new Map(view.models.map((m,i)=>[m.name,i]));
    view.dailyModels=R.daily.map(d=>{
      const row=Array(view.models.length).fill(0);
      for(const [name,n] of Object.entries(d.models))row[indices.get(publicModel(name))]+=n;
      return row;
    });
  }
  if(opts.clock)view.clock=[...R.hourWeek.flat(),...R.hourTurns];
  if(opts.kw)view.wordCounts=terms.map(w=>R.keywords.find(k=>k.name===w)?.value||0);
  return view;
}

export function projectReport(views,year,opts,terms=[]){
  return {version:1,calendar:!!opts.calendar,clock:!!opts.clock,words:!!opts.kw,
    views:views.map(r=>projectScope(r,year,opts,terms))};
}

// Shared validation for the sender's preview and the server's persistence layer.
export function checkReport(report,sub){
  const requireField=(ok,key)=>{if(!ok)throw new Error('报告字段无效 · '+key);};
  const object=(o,keys,key)=>requireField(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k)),key);
  const list=(xs,max,key)=>{requireField(Array.isArray(xs)&&xs.length<=max,key);return xs;};
  const count=(n,max=1e13)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
  const vector=(xs,n,key)=>{requireField(list(xs,n,key).length===n&&xs.every(v=>count(v)),key);return xs;};
  const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&+s.slice(0,4)===sub.year&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
  object(report,['version','calendar','clock','words','views'],'report');
  const {views,calendar,clock,words}=report, terms=sub.keywords;
  requireField(report.version===1&&[calendar,clock,words].every(v=>typeof v==='boolean'),'version');
  requireField(words?Array.isArray(terms)&&terms.length<=300&&new Set(terms.map(w=>String(w).toLowerCase())).size===terms.length&&terms.every(w=>typeof w==='string'&&common.has(w.toLowerCase())):terms===undefined,'keywords');
  requireField(clock||(sub.peakHour===null&&sub.radar['夜战']===null),'clock');
  const benches=sub.workbenches, multi=benches.length>1;
  const scopes=multi?[sub.totals,...benches]:[sub.totals];
  requireField(list(views,scopes.length,'views').length===scopes.length,'views');
  views.forEach((v,i)=>{
    object(v,['range','totals','quality','coverage','subTokens','models','labels','projectBins','projectMonths','prompt','cells','largest','groupedLengths','deviceProjects',...(calendar?['daily','dailyModels']:[]),...(clock?['clock']:[]),...(words?['wordCounts']:[])],'view');
    for(const key of ['groupedLengths','deviceProjects'])if(key in v)requireField(v[key]===true,key);
    const t=v.totals;
    object(t,reportMetrics,'totals');
    for(const [k,n] of Object.entries(t))requireField(count(n)||(['activeHours','thinkingHours','costUSD','nativeUSD','proxyUSD','estimateUSD','historyUSD'].includes(k)&&Number.isFinite(n)&&n>=0&&n<=1e10),k);
    requireField((t.independentTokens||0)<=(t.addedTokens||0)&&(t.addedTokens||0)<=t.tokens,'addedTokens');
    const amounts=['nativeUSD','proxyUSD','estimateUSD','historyUSD'].filter(k=>t[k]!=null);
    if(amounts.length)requireField(t.costUSD!=null&&Math.abs(t.costUSD-reportSum(amounts.map(k=>t[k])))<1e-5,'costUSD');
    requireField(t.tokens===scopes[i].tokens&&(t.sessions||null)===scopes[i].sessions&&t.activeDays>0&&t.longestStreak<=t.activeDays&&count(t.projects)&&count(v.subTokens,t.tokens),'totals');
    requireField(list(v.range,2,'range').length===2&&v.range.every(date)&&v.range[0]>=sub.range[0]&&v.range[1]<=sub.range[1]&&t.activeDays<=(Date.parse(v.range[1])-Date.parse(v.range[0]))/864e5+1,'range');
    if(!i){
      requireField(v.range.join()===sub.range.join(),'range');
      for(const [k,n] of Object.entries(sub.totals))if(n!=null&&k!=='cacheHitRate')requireField(t[k]===n,k);
    }
    requireField(reportSum(vector(v.quality,3,'quality'))===t.tokens,'quality');
    requireField(list(v.coverage,reportCoverage.length,'coverage').every(k=>reportCoverage.includes(k)),'coverage');
    vector(v.projectBins,6,'projectBins');vector(v.projectMonths,12,'projectMonths');
    vector(v.prompt,13,'prompt');
    for(const cell of list(v.cells,1600,'cells')){
      vector(cell,3,'cell');requireField(cell[0]<=44&&cell[1]<=44&&cell[2]>0,'cell');
    }
    requireField(list(v.largest,6,'largest').every(n=>count(n)),'largest');
    object(v.labels,Object.keys(reportLabels),'labels');
    for(const [k,[fallback,known]] of Object.entries(reportLabels)){
      for(const row of list(v.labels[k],256,k)){
        requireField(list(row,2,k).length===2&&typeof row[0]==='string'&&(row[0]===fallback||known.includes(row[0].toLowerCase()))&&count(row[1]),k);
      }
    }
    let total=0;
    for(const m of list(v.models,256,'models')){
      object(m,['name','counts','months'],'models');
      requireField(list(m.counts,7,'counts').length===7&&m.counts.every((n,i)=>count(n)||(i>0&&n===null)),'counts');
      requireField(validModel(m.name)&&reportSum(vector(m.months,12,'months'))===m.counts[0],'models');
      total+=m.counts[0];
    }
    requireField(total===t.tokens,'models.total');
    if(calendar){
      let prev='',tokens=0,run=0,best=0;
      for(const row of list(v.daily,366,'daily')){
        requireField(list(row,7,'day').length===7&&date(row[0])&&row[0]>prev&&row[1]>0,'day');
        vector(row.slice(1),6,'day');
        run=Date.parse(row[0])-Date.parse(prev)===864e5?run+1:1;
        best=Math.max(run,best);prev=row[0];tokens+=row[1];
      }
      requireField(v.daily.length===t.activeDays&&v.daily[0][0]===v.range[0]&&prev===v.range[1]&&tokens===t.tokens&&best===t.longestStreak,'daily');
    }
    if(v.dailyModels!==undefined){
      requireField(list(v.dailyModels,31,'dailyModels').length===v.daily.length,'dailyModels');
      v.dailyModels.forEach((row,i)=>requireField(reportSum(vector(row,v.models.length,'dailyModels'))===v.daily[i][1],'dailyModels'));
    }
    if(clock)vector(v.clock,192,'clock');
    if(words)vector(v.wordCounts,terms.length,'wordCounts');
  });
  const main=views[0];
  if(multi){
    for(const k of ['addedTokens','independentTokens'])requireField((main.totals[k]||0)===reportSum(views.slice(1).map(v=>v.totals[k]||0)),k);
    if(words&&terms.length>10)requireField(main.wordCounts.every((n,i)=>n===reportSum(views.slice(1).map(v=>v.wordCounts[i]))),'wordCounts');
    if(views.some(v=>['nativeUSD','proxyUSD','historyUSD','estimateUSD'].some(k=>k in v.totals))){
      for(const k of ['costUSD','nativeUSD','proxyUSD','historyUSD','estimateUSD'])
        requireField(Math.abs((main.totals[k]||0)-reportSum(views.slice(1).map(v=>v.totals[k]||0)))<1e-5,k);
    }
    for(let i=0;i<12;i++){
      const monthly=v=>reportSum(v.models.map(m=>m.months[i]));
      requireField(monthly(main)===reportSum(views.slice(1).map(monthly)),'views.months');
    }
    if(calendar){
      const dates=new Map();
      for(const v of views.slice(1))for(const [date,n] of v.daily)dates.set(date,(dates.get(date)||0)+n);
      requireField(dates.size===main.daily.length&&main.daily.every(([d,n])=>dates.get(d)===n),'views.daily');
    }
  }
  requireField(sub.mainModel===(main.models.find(m=>m.name!=='模型未标明')||main.models[0]).name&&sub.modelShare.length===Math.min(main.models.length,5)&&sub.modelShare.every((m,i)=>m.model===main.models[i].name&&m.share===+(main.models[i].counts[0]/main.totals.tokens).toFixed(4)),'modelShare');
  return report;
}

export function restoreReport(sub,filter){
  const {year,workbenches,sources,report,keywords=[]}=sub;
  const each=workbenches.length>1?report.views.slice(1):report.views;
  const index=filter?workbenches.findIndex(w=>w.id===filter):-1;
  const view=index<0?report.views[0]:each[index];
  const rows=each.map((v,i)=>({
    id:workbenches[i].id,name:sources[i],tokens:v.totals.tokens,sessions:v.totals.sessions,subagents:v.totals.subagentRuns,
    range:v.range,coverage:v.coverage,metrics:v.totals,months:v.projectMonths.map((_,j)=>reportSum(v.models.map(m=>m.months[j])))
  }));
  const selected=index<0?rows:[rows[index]];
  const assign=(keys,vals)=>Object.fromEntries(keys.map((k,i)=>[k,vals[i]]));
  const t={...view.totals,firstDay:view.range[0],lastDay:view.range[1]};
  const daily=(view.daily||[]).map(([date,...nums])=>({date,...assign(reportDays,nums)}));
  if(view.dailyModels)daily.forEach((d,i)=>{d.models=assign(view.models.map(m=>m.name),view.dailyModels[i]);});
  let prev=0,run=0;
  for(const d of daily){
    run=Date.parse(d.date)-prev===864e5?run+1:1;prev=Date.parse(d.date);
    if(run===t.longestStreak&&!t.streakEnd)t.streakEnd=d.date;
  }
  const modelByMonth={};
  for(const m of view.models)m.months.forEach((n,i)=>{
    if(n)(modelByMonth[monthKey(year,i)]??={})[m.name]=n;
  });
  const clock=view.clock||Array(192).fill(0);
  t.timed=reportSum(clock.slice(0,168));
  const missing=new Set();
  if(!t.timed)missing.add('夜战');
  if(!t.identifiedSessions)missing.add('深度');
  if(!t.projects)missing.add('广度');
  if(!view.labels.taskTypes.length)missing.add('多样性');
  const [zh,mixed,en,median,avg,p90,...lengths]=view.prompt;
  const R={multi:true,groupedLengths:view.groupedLengths,deviceProjects:view.deviceProjects,meta:{sources:selected,year},totals:t,missing,daily,subTokens:view.subTokens,
    cover:Object.fromEntries(reportCoverage.map(k=>[k,selected.filter(s=>s.coverage.includes(k)).map(s=>s.name).join('、')])),
    quality:assign(reportQuality,view.quality),modelByMonth,
    models:view.models.map(m=>({name:m.name,...assign(reportModelFields,m.counts)})),
    projectStats:{bins:view.projectBins,monthly:assign(view.projectMonths.map((_,i)=>monthKey(year,i)),view.projectMonths)},
    prompt:{lang:{zh,mixed,en},median,avg,p90,buckets:lengths.map((value,i)=>({label:['0–20','20–50','50–100','100–200','200–500','500–1000','1000+'][i],value}))},
    hourWeek:Array.from({length:7},(_,i)=>clock.slice(i*24,i*24+24)),hourTurns:clock.slice(168),
    keywords:(report.words?keywords:[]).map((name,i)=>({name,value:view.wordCounts[i]})).filter(w=>w.value).sort((a,b)=>b.value-a.value),
    sessionList:view.cells.map(([x,y,n])=>({prompts:2**x,tokens:2**y,hours:n}))};
  for(const [k,items] of Object.entries(view.labels))R[k]=items.map(([name,value])=>({name,value}));
  return {R,raw:{meta:{year,sources:rows}}};
}
