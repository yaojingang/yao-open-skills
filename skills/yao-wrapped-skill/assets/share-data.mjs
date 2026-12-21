import {common} from './vocabulary.mjs';
import {projectReport, checkReport, restoreReport, publicModel} from './report-data.mjs';

const pd = (s) => new Date(s + 'T00:00:00');
const sum = (a, f = (x) => x) => a.reduce((t, x) => t + (f(x) || 0), 0);
const CAT = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => `var(--c${i})`);
const WD = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const Phi = (z) => { const t = 1 / (1 + .2316419 * Math.abs(z)); const d = .3989423 * Math.exp(-z * z / 2); const p = d * t * (.3193815 + t * (-.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
export function derive(R) {
  const T = R.totals, D = {};
  D.year = R.meta.year || pd(T.lastDay).getFullYear();
  D.spanDays = Math.round((pd(T.lastDay) - pd(T.firstDay)) / 864e5) + 1;
  D.period = D.spanDays > 366 ? '这些年' : D.spanDays >= 300 ? '这一年' : `这 ${D.spanDays} 天`;
  D.cacheHit = T.cacheReadTokens / Math.max(1, T.cacheReadTokens + T.cacheWriteTokens + T.inputTokens);
  D.autonomy = R.multi?(T.pairedTurns||0)/Math.max(1,T.pairedPrompts||0):T.assistantTurns / Math.max(1, T.prompts);
  D.hourP = Array.from({ length: 24 }, (_, h) => sum(R.hourWeek, (w) => w[h]));
  const totP = Math.max(1, sum(D.hourP));
  D.night = sum([22, 23, 0, 1, 2, 3, 4], (h) => D.hourP[h]) / totP;
  D.morning = sum([5, 6, 7, 8], (h) => D.hourP[h]) / totP;
  D.peakHour = D.hourP.indexOf(Math.max(...D.hourP));
  D.aiPeakHour = R.hourTurns.indexOf(Math.max(...R.hourTurns));
  const wdP = [1, 2, 3, 4, 5, 6, 0].map((w) => sum(R.hourWeek[w]));
  D.peakWd = WD[wdP.indexOf(Math.max(...wdP))];
  D.weekend = (wdP[5] + wdP[6]) / totP;
  D.busiest = R.daily.reduce((a, b) => (b.tokens > a.tokens ? b : a), R.daily[0]);
  D.words = T.outputTokens * .6;
  D.main = R.models.find(m=>m.name!=="模型未标明")||R.models[0]; D.mainShare = D.main.tokens / Math.max(1, T.tokens);
  D.toolOk = T.toolResults ? Math.max(0,1-(T.toolErrors||0)/T.toolResults) : null;
  D.avgSession = (R.multi?T.sessionTokens:T.tokens) / Math.max(1, R.multi?T.identifiedSessions||0:T.sessions);
  const cl = (x) => Math.round(Math.max(8, Math.min(100, x * 100)));
  // Shannon entropy against the eight task families, normalized to 0–100.
  const counts=R.taskTypes.map(t=>t.value).filter(v=>v>0), sampleSize=sum(counts);
  const diversity=sampleSize ? Math.min(100,Math.round(100*sum(counts,v=>-(v/sampleSize)*Math.log(v/sampleSize))/Math.log(8))) : null;
  D.radar = [
    { name: '强度', value: cl(Math.log10(Math.max(10, T.tokens)) / Math.log10(3e10)), note: 'tokens 总量' },
    { name: '持续', value: cl(T.activeDays / Math.max(30, D.spanDays)), note: '活跃日占比' },
    { name: '广度', value: cl(T.projects / 20), note: '项目数量' },
    { name: '深度', value: cl(Math.log10(Math.max(10, D.avgSession)) / Math.log10(2e8)), note: '单会话体量' },
    { name: '多样性', value: diversity, note: '任务类型分布' },
    { name: '夜战', value: cl(D.night / .35), note: '深夜指令占比' },
  ];
  const P = { 强度: ['Token 重工业', '别人用 AI 写函数，你用 AI 开工厂'], 持续: ['全勤马拉松选手', '不追求爆发，胜在每天都在场'], 广度: ['多线程游牧者', '同时推进的项目，比别人一年做的还多'], 深度: ['深潜工程师', '一次会话，就要把一件事做到底'], 多样性: ['全能探索者', '你把 AI 用在多种不同类型的任务中'], 夜战: ['深夜架构师', '灵感和上下文，都在零点之后加载'] };
  if (R.multi) for(const dim of D.radar)if(R.missing.has(dim.name))dim.value=null;
  const topDim = D.radar.filter(d=>d.value!=null).sort((a, b) => b.value - a.value)[0];
  D.persona = { title: P[topDim.name][0], line: P[topDim.name][1], dim: topDim.name };
  if(R.multi && R.missing.size>2) D.persona={title:'画像待补充',line:'现有记录不足以判断年度人格',dim:topDim.name};
  // 排行榜（示例算法：对数正态分布假设）
  D.N = 12480;
  D.pct = { tokens: Phi((Math.log(T.tokens) - Math.log(8e8)) / 1.7), activeDays: Phi((T.activeDays - 95) / 70), projects: Phi((T.projects - 6) / 5), longestStreak: Phi((T.longestStreak - 6) / 6) };
  D.rank = Object.fromEntries(Object.entries(D.pct).map(([k, p]) => [k, Math.max(1, Math.round((1 - p) * D.N))]));
  const mods = R.models.slice(0, 5).map((m) => m.name);
  D.modelColor = (name) => { const i = mods.indexOf(name); return i < 0 ? 'var(--c-other)' : CAT[i]; };
  D.modelsTop = mods;
  return D;
}
/* Merge only the current workbench selection. No prompt text or IDs in this payload. */
// Older offline reports have length buckets rather than individual lengths.
// Only quantiles of the combined distribution need interpolation.
function includeGroupedPrompt(R,hist,details){
  const grouped=details.flatMap(d=>d.groupedPrompts||[]);
  if(!grouped.length)return;
  R.groupedLengths=true;
  const p=R.prompt;
  let chars=sum(hist,([len,n])=>len*n);
  const intervals=[];
  for(const extra of grouped){
    const points=new Map([[-1,0]]);
    let running=0;
    extra.buckets.forEach(({value},i)=>{
      p.buckets[i].value+=value;running+=value;
      points.set([19,49,99,199,499,999,extra.max][i],running);
    });
    for(const [value,q] of [[extra.median,.5],[extra.p90,.9]])
      if(!points.has(value))points.set(value,Math.floor((extra.count-1)*q)+1);
    intervals.push([...points].sort(([a],[b])=>a-b));
    p.count+=extra.count;
    chars+=extra.avg*extra.count;
  }
  function cdf(points,n){
    const i=points.findIndex(([len])=>len>n);
    if(i<0)return points.at(-1)[1];
    const [a,ca]=points[i-1],[b,cb]=points[i];
    return ca+(cb-ca)*(n-a)/(b-a);
  }
  p.max=Math.max(p.max,...grouped.map(x=>x.max));
  function q(f){
    const rank=Math.floor((p.count-1)*f)+1;
    let lo=0,hi=p.max;
    while(lo<hi){
      const mid=Math.floor((lo+hi)/2);
      const n=sum(hist,([len,v])=>len<=mid?v:0)+sum(intervals,pts=>cdf(pts,mid));
      if(n+1e-9>=rank)hi=mid;else lo=mid+1;
    }
    return lo;
  }
  p.median=q(.5);p.p90=q(.9);p.avg=Math.round(chars/p.count);
}
export function crossView(raw, filter) {
  const sources=raw.meta.sources.filter(s=>s.tokens && (!filter||s.id===filter));
  if (!sources.length) return null;
  const base=filter?sources[0]:raw;
  const meta={...raw.meta,sources,files:sum(sources,s=>s.files)};
  const R={multi:true,meta,quality:base.quality,modelByMonth:{},hourWeek:[],hourTurns:[],prompt:{}};
  const T=R.totals={tokens:sum(sources,s=>s.tokens),sessions:sum(sources,s=>s.sessions),subagentRuns:sum(sources,s=>s.subagents)};
  const details=sources.map(s=>s.detail||{});
  const names=f=>sources.filter(s=>f(s.detail||{},s)).map(s=>s.name).join('、');
  R.cover={time:names(d=>d.hourWeek?.flat().some(Boolean)),turn:names(d=>d.hourTurns?.some(Boolean)),words:names(d=>d.terms?.lengths),
    tokens:names(d=>d.metrics?.split),tools:names(d=>d.hist?.tools),results:names(d=>d.metrics?.toolResults),
    files:names(d=>d.metrics?.filesTouched),lines:names(d=>d.metrics?.linesAdded!=null),cost:names(d=>d.metrics?.costUSD!=null),
    hours:names(d=>d.metrics?.seconds),thinking:names(d=>d.metrics?.thinkingMs),effort:names(d=>d.hist?.efforts),
    compactions:names(d=>d.metrics?.compactions),search:names(d=>d.metrics?.webSearches),images:names(d=>d.metrics?.images),
    pastes:names(d=>d.metrics?.pastes),paired:names(d=>d.metrics?.pairedPrompts)};
  const combine=(list)=>{const o=Object.create(null);for(const obj of list)for(const [k,v] of Object.entries(obj||{}))o[k]=(o[k]||0)+v;return o;};
  const ranked=list=>Object.entries(combine(list)).sort((a,b)=>b[1]-a[1]).map(([name,value])=>({name,value}));
  const M=R.metrics=combine(details.map(d=>d.metrics));
  const groups=new Map();
  for(const s of sources)for(const d of s.daily){
    if(!groups.has(d.date))groups.set(d.date,[]);
    groups.get(d.date).push(d);
  }
  const dayRows=[...groups].sort(([a],[b])=>a.localeCompare(b)).map(([date,ds])=>{
    const models=combine(ds.map(d=>d.models)), month=date.slice(0,7);
    R.modelByMonth[month]=combine([R.modelByMonth[month],models]);
    const row={date,models};
    for(const key of ['tokens','turns','prompts','sessions','subTokens','snapshot'])row[key]=sum(ds,d=>d[key]);
    return row;
  });
  R.daily=dayRows.filter(d=>d.tokens);
  T.firstDay=R.daily[0].date; T.lastDay=R.daily.at(-1).date; T.activeDays=R.daily.length;
  let run=0,prev=0; T.longestStreak=0;
  for(const d of R.daily){const now=Date.parse(d.date);run=now-prev===86400000?run+1:1;prev=now;if(run>T.longestStreak){T.longestStreak=run;T.streakEnd=d.date;}}
  for(let i=0;i<7;i++) R.hourWeek.push(Array.from({length:24},(_,h)=>sum(details,d=>d.hourWeek?.[i]?.[h])));
  R.hourTurns=Array.from({length:24},(_,h)=>sum(details,d=>d.hourTurns?.[h]));
  R.models=base.models.map(m=>({...m,...combine(details.map(d=>d.modelUsage?.[m.name]))}));
  R.projectStats=base.projectStats;
  T.projects=R.projectStats?.count||0;
  for(const k of ['tools','efforts','toolCats','langs','bashCmds','mcpServers','skills','subagentTypes'])
    R[k]=ranked(details.map(d=>d.hist?.[k]));
  if(!R.tools.length)R.tools=ranked(sources.map(s=>Object.fromEntries((s.tools||[]).map(t=>[t.name,t.value]))));
  R.taskTypes=ranked(details.map(d=>d.terms?.tasks));
  const wordCounts=new Map();
  for(const d of details)for(const [term,n] of d.terms?.words||[]){
    const name=term.toLowerCase();
    if(common.has(name)&&Number.isSafeInteger(n)&&n>0)wordCounts.set(name,(wordCounts.get(name)||0)+n);
  }
  R.keywords=[...wordCounts].map(([name,value])=>({name,value})).sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name,'zh-CN')).slice(0,300);
  const hist=Object.entries(combine(details.map(d=>d.terms?.lengths))).map(([len,n])=>[+len,n]).sort((a,b)=>a[0]-b[0]);
  const count=sum(hist,h=>h[1]);
  function quantile(q){let idx=Math.floor((count-1)*q);for(const [len,n] of hist){if(idx<n)return len;idx-=n;}return 0;}
  R.prompt={count,lang:combine([{zh:0,mixed:0,en:0},...details.map(d=>d.terms?.lang)]),
    median:quantile(.5),p90:quantile(.9),max:quantile(1),avg:Math.round(sum(hist,([len,n])=>len*n)/Math.max(count,1)),
    buckets:[0,20,50,100,200,500,1000].map((lo,i,a)=>({label:i===6?'1000+':lo+'–'+a[i+1],value:sum(hist,([len,n])=>len>=lo&&len<(a[i+1]||Infinity)?n:0)}))};
  includeGroupedPrompt(R,hist,details);
  R.deviceProjects=details.some(d=>d.deviceProjects);
  R.subTokens=sum(R.daily,d=>d.subTokens)+sum(details,d=>d.extraSubTokens);
  R.sessionList=details.flatMap(d=>d.sessionList||[]);
  Object.assign(T,{...M,toolCalls:sum(R.tools,t=>t.value),assistantTurns:sum(R.hourTurns),prompts:R.prompt.count,
    timed:sum(R.hourWeek.flat()),activeHours:M.seconds?+(M.seconds/3600).toFixed(1):null,thinkingHours:M.thinkingMs?+(M.thinkingMs/3600000).toFixed(1):null,
    sessionTokens:sum(details,d=>d.sessionTokens),inputTokens:sum(R.models,m=>m.in),outputTokens:sum(R.models,m=>m.out),
    cacheReadTokens:sum(R.models,m=>m.cacheR),cacheWriteTokens:sum(R.models,m=>m.cacheW),thinkingTokens:sum(R.models,m=>m.thinking)});
  R.missing=new Set();
  if(!T.identifiedSessions)R.missing.add('深度');
  if(!R.taskTypes.length)R.missing.add('多样性');
  if(!T.timed)R.missing.add('夜战');
  if(!T.projects)R.missing.add('广度');
  return R;
}

export function makePayload(opts,state,raw,PUBLIC) {
  const {R,D}=state, T=R.totals, multi=R.multi;
  const partial=(v,has)=>multi&&!has?null:v??null;
  const o={schema:multi?'ai-wrapped/v2':'ai-wrapped/v1',year:Number(D.year),nickname:opts.nick?.trim()||'匿名用户',range:[T.firstDay,T.lastDay],
    totals:{tokens:T.tokens,outputTokens:partial(T.outputTokens,T.split),cacheHitRate:partial(+D.cacheHit.toFixed(4),T.split),
      sessions:partial(T.sessions,T.sessions),prompts:partial(T.prompts,T.prompts),assistantTurns:partial(T.assistantTurns,T.assistantTurns),
      toolCalls:partial(T.toolCalls,T.toolCalls),projects:T.projects,activeDays:T.activeDays,activeHours:T.activeHours??null,
      longestStreak:T.longestStreak,linesAdded:T.linesAdded??null},
    mainModel:D.main.name,modelShare:R.models.slice(0,5).map(m=>({model:m.name,share:+(m.tokens/T.tokens).toFixed(4)})),
    persona:D.persona.title,radar:Object.fromEntries(D.radar.filter(d=>multi||d.value!=null).map(d=>[d.name,d.value])),
    peakHour:partial(D.peakHour,T.timed),sources:(R.meta.sources||[]).map(s=>s.name)};
  if(multi)o.workbenches=R.meta.sources.map(({id,tokens,sessions})=>({id,tokens,sessions:sessions||null}));
  if(multi && !PUBLIC){
    const ids=f=>R.meta.sources.filter(s=>f(s.detail?.metrics||{})).map(s=>s.id);
    o.coverage={splitTokens:T.split||0,lines:ids(m=>m.linesAdded!=null),hours:ids(m=>m.seconds)};
  }
  if(opts.kw)o.keywords=R.keywords.map(k=>k.name).filter(k=>[...k].length<=24&&common.has(k.toLowerCase())).slice(0,opts.submit&&multi?300:10);
  if(multi && opts.submit && !PUBLIC){
    const views=[R];
    if(R.meta.sources.length>1)for(const s of R.meta.sources)views.push(crossView(raw,s.id));
    o.report=projectReport(views,o.year,opts,o.keywords);
    const models=o.report.views[0].models;
    o.mainModel=(models.find(m=>m.name!=='模型未标明')||models[0]).name;
    o.modelShare=models.slice(0,5).map(m=>({model:m.name,share:+(m.counts[0]/T.tokens).toFixed(4)}));
    const visible=derive(restoreReport(o,'').R);
    o.persona=visible.persona.title;
    o.radar=Object.fromEntries(visible.radar.map(d=>[d.name,d.value]));
    if(!opts.clock)o.peakHour=null;
    checkReport(o.report,o);
    if(new TextEncoder().encode(JSON.stringify(o)).length>512*1024)throw new Error('公开数据超过 512 KB，请减少勾选项或切换单个工作台');
  }
  return o;
}
