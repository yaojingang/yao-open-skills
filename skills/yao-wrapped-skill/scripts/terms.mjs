// Structured, in-memory input only. Return frequency tables, lengths and task labels.
import fs from 'node:fs';
import {common} from '../assets/vocabulary.mjs';
import {cleanPrompt, collectKeywords, TASK_TYPES} from './prompt.mjs';
const input=JSON.parse(fs.readFileSync(0,'utf8'));
const tasks={}, lengths={}, lang={zh:0,mixed:0,en:0}, counts=Object.create(null), valid=[];
const skip=new Set('user request task model system tool assistant profile local workspace file files mentioned please image attached default skill instructions context codexrequested current chat output users documents always thinking started reminder steps message response work this should requested materials attachment myrequest document conversation 任务 用户 相关 文件 提示 信息 上下文 页面描述 使用情况'.split(' '));
for(const [index,raw] of input.entries()){
  if (raw.includes('<USER_REQUEST>')) {
    const request=raw.split('<USER_REQUEST>')[1].split(/<\/USER_REQUEST>|<ADDITIONAL_METADATA>/)[0];
    input[index]=request;
  }
  const value=input[index];
  if (/^\s*(?:<USER_SETTINGS_CHANGE>|\[BACKGROUND TASK|<turn_aborted>|<subagent_notification>|<environment_context>|<system-reminder>|User has approved|The user has approved|<skill>)/i.test(value)) continue;
  let text=cleanPrompt(value.replace(/(?:file:\/\/)?\/Users\/[^\s"'<>]+/g,' ').replace(/^[\s\S]*?# My request:\s*/i,'')
    .replace(/<([a-z_-]+)(?:\s[^>]*)?>[\s\S]*?<\/\1>/gi,' ')
    .replace(/```[\s\S]*?```|https?:\/\/\S+|\S+@\S+|\b[\w-]{19,}\b|(?:^|\s)[~/][^\s]+/gm,' '));
  if(text.length<2||/^(?:# AGENTS\.md|<|\[Request interrupted|You are |Continue from where|This session is being continued)/i.test(text))continue;
  valid.push(index);
  const key=(TASK_TYPES.find(([,re])=>re.test(text.slice(0,400)))||['日常问答'])[0];
  tasks[key]=(tasks[key]||0)+1;
  const zh=(text.match(/[\u4e00-\u9fff]/g)||[]).length,en=(text.match(/[a-z]/gi)||[]).length;
  lang[zh>en*2?'zh':en>zh*2?'en':'mixed']++;
  lengths[text.length]=(lengths[text.length]||0)+1;
  const words=Object.create(null);
  collectKeywords(text,words);
  for(const [w,n] of Object.entries(words))if(common.has(w.toLowerCase())&&!skip.has(w.toLowerCase())&&/^[\p{L}][\p{L}\d]{1,15}$/u.test(w)){
    const a=counts[w.toLowerCase()]??=[0,0];a[0]+=n;a[1]++;
  }
}
const words=Object.entries(counts).filter(([,a])=>a[1]>=2).sort((a,b)=>b[1][0]-a[1][0]).slice(0,300).map(([w,a])=>[w,a[0]]);
process.stdout.write(JSON.stringify({tasks,lengths,lang,words,valid}));
