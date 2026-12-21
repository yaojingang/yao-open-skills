// Separate entry point. Neither building nor opening a report invokes this script.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {parseArgs} from 'node:util';
import {protect} from './privacy.mjs';
import {crossView,derive,makePayload} from '../assets/share-data.mjs';

const origin='https://2026.laoyao.cn';
const usage='node scripts/submit.mjs --auto-submit --nickname "署名" --data ai-wrapped-data.json [--no-calendar] [--no-clock] [--no-keywords]';
const validOwner=o=>typeof o?.id==="string"&&typeof o.editToken==="string"&&/^[\w-]{11}$/.test(o?.id)&&/^[\w-]{32}$/.test(o?.editToken);
class SubmitError extends Error {}
function stop(message){ throw new SubmitError(message); }

export async function submit(args, {
  request=globalThis.fetch,
  directory=path.join(os.homedir(),'.local','state','yao-wrapped-skill','submissions')
}={}){
  const flag={type:'boolean'}, str={type:'string'};
  const {values:v,tokens}=parseArgs({args,tokens:true,options:{
    'auto-submit':flag,nickname:str,data:str,'no-calendar':flag,'no-clock':flag,'no-keywords':flag
  }});
  if(!v['auto-submit']||!v.data||new Set(tokens.map(t=>t.name)).size!==tokens.length)stop(usage);
  const nick=(v.nickname||'').normalize('NFC').trim().replace(/ +/g,' ');
  if(!nick||[...nick].length>20||/[\p{Cc}\p{Cf}]/u.test(nick)||/^(x{2,}|(你的?|请填写)?(名字|昵称|署名)|署名|昵称|匿名用户|<.*>|\[.*\]|【.*】)$/i.test(nick))
    stop('请提供实际署名，限 1 至 20 个字符。');
  const custom=process.env.AI_WRAPPED_SHARE_URL;
  if(custom&&custom.replace(/\/+$/,'')!==origin)stop('自动提交仅支持官方排行榜，请核对自建服务配置。');
  const raw=protect(JSON.parse(fs.readFileSync(v.data,'utf8')));
  const {firstDay,lastDay}=raw.totals;
  if(raw.meta.demo!==false||!['multi','claude-code'].includes(raw.meta.source)||
     ![firstDay,lastDay].every(d=>/^\d{4}-\d\d-\d\d$/.test(d))||firstDay.slice(0,4)!==lastDay.slice(0,4))
    stop('仅支持本机提取的单年报告。');
  const R=raw.meta.source==='multi'?crossView(raw,''):raw;
  if(!R?.totals.tokens)stop('没有可提交的用量。');
  const D=derive(R);
  if(Number(D.year)!==Number(firstDay.slice(0,4)))stop('报告年份与日期不符。');
  const scope=R.multi?(R.meta.sources.length===1?R.meta.sources[0].id:'all'):'claude-detail';
  const key=createHash('sha256').update(JSON.stringify([origin,D.year,scope,nick])).digest('hex');
  fs.mkdirSync(directory,{recursive:true,mode:0o700});
  const file=path.join(directory,key+'.json'), lock=file+'.pending';
  if(fs.existsSync(lock))stop('上次提交结果待核实，请先查看榜单，避免重复提交。');
  const snapshot=()=>fs.existsSync(file)?fs.readFileSync(file,'utf8'):undefined;
  const previous=snapshot();
  const owner=previous===undefined?undefined:JSON.parse(previous);
  if(owner!==undefined&&!validOwner(owner))stop('本机修改凭证无效，已停止提交。');
  const prefs={calendar:!v['no-calendar'],clock:!v['no-clock'],kw:!v['no-keywords']};
  for(const k of Object.keys(prefs))if(owner?.prefs?.[k]===false)prefs[k]=false;
  const body=JSON.stringify(makePayload({...prefs,submit:true,nick},{R,D},raw,null));
  const headers={'Content-Type':'application/json'};
  if(owner)headers.Authorization='Bearer '+owner.editToken;
  const url=origin+'/api/v1/submissions'+(owner?'/'+owner.id:'');
  // Reserve the identity before POST. Never repeat a POST with an unknown outcome.
  fs.writeFileSync(lock,'',{flag:'wx',mode:0o600});
  try{
    if(snapshot()!==previous){
      fs.unlinkSync(lock);
      stop('另一进程已更新记录，请先核对榜单。');
    }
    const res=await request(url,{method:owner?'PUT':'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(20000)});
    if(res.status>=400&&res.status<500){
      fs.unlinkSync(lock);
      stop('排行榜拒绝了请求（HTTP '+res.status+'），请检查数据或修改凭证。');
    }
    if(!res.ok)throw new Error();
    const result=await res.json();
    const record={id:result.id,editToken:owner?.editToken||result.editToken,prefs};
    if(!validOwner(record)||(owner&&record.id!==owner.id))throw new Error();
    fs.writeFileSync(lock,JSON.stringify(record),{mode:0o600});
    fs.renameSync(lock,file);
    return origin+'/u/'+record.id;
  }catch(e){
    if(e instanceof SubmitError)throw e;
    if(owner)fs.rmSync(lock,{force:true});
    stop('提交结果未能确认，请先核对排行榜，避免重复提交。');
  }
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.argv.includes('--help'))console.log(usage);
  else submit(process.argv.slice(2)).then(url=>console.log(url)).catch(e=>{
    console.error(e instanceof SubmitError?e.message:'请检查命令参数、报告数据和本机凭证目录。');
    process.exitCode=1;
  });
}
