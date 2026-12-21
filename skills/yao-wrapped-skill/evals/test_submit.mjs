import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {submit} from '../scripts/submit.mjs';

const home=fs.mkdtempSync(path.join(os.tmpdir(),'wrapped-auto-'));
const directory=path.join(home,'owners'), data=path.join(home,'report.json');
const opts=['--data',data,'--auto-submit','--nickname','小姚'];
const id='example1234',editToken='a'.repeat(32),origin='https://2026.laoyao.cn';
const calls=[];
const request=async(url,init)=>{
  calls.push({url,...init});
  return {ok:true,status:201,json:async()=>({id,editToken,url:'https://example.invalid'})};
};
const run=(args=opts,send=request)=>submit(args,{directory,request:send});
delete process.env.AI_WRAPPED_SHARE_URL;
try{
  const logs=path.join(home,'.codex/sessions'),timestamp='2026-01-07T12:00:00';
  fs.mkdirSync(logs,{recursive:true});
  fs.writeFileSync(path.join(logs,'a.jsonl'),[
    {type:'session_meta',payload:{id:'a',cwd:'/private/secret-project',timestamp}},
    {timestamp,type:'event_msg',payload:{type:'token_count',info:{total_token_usage:{total_tokens:130}}}}
  ].map(row=>JSON.stringify(row)).join('\n')+'\n');
  execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/extract.mjs',import.meta.url)),
    '--home',home,'--year','2026','--out',data]);
  for(const args of [opts.filter(a=>a!=='--auto-submit'),opts.slice(0,3),[...opts,'--no-share'],
    ...['xxx',' ','小'.repeat(21),'你的昵称'].map(n=>opts.slice(0,-1).concat(n))])await assert.rejects(run(args));
  process.env.AI_WRAPPED_SHARE_URL='https://example.invalid';
  await assert.rejects(run());
  delete process.env.AI_WRAPPED_SHARE_URL;
  const raw=fs.readFileSync(data,'utf8');
  for(const change of [o=>o.meta.demo=true,o=>o.totals.firstDay='2025-01-01']){
    const input=JSON.parse(raw);change(input);fs.writeFileSync(data,JSON.stringify(input));
    await assert.rejects(run());
  }
  fs.writeFileSync(data,raw);
  assert.equal(calls.length,0);
  assert.equal(await run(),origin+'/u/'+id);
  const first=calls[0];
  assert.equal(first.method,'POST');
  assert.equal(first.url,origin+'/api/v1/submissions');
  assert.equal(first.redirect,'error');
  assert.equal(JSON.parse(first.body).nickname,'小姚');
  assert.doesNotMatch(first.body,/secret-project|editToken|sessionList/);
  if(process.platform!=='win32')assert.equal(fs.statSync(path.join(directory,fs.readdirSync(directory)[0])).mode&0o777,0o600);
  assert.equal(await run([...opts,'--no-keywords','--no-clock','--no-calendar']),origin+'/u/'+id);
  await run();
  for(const call of calls.slice(1)){
    assert.equal(call.method,'PUT');assert.equal(call.url,first.url+'/'+id);
    assert.equal(call.headers.Authorization,'Bearer '+editToken);
    const body=JSON.parse(call.body);
    assert.equal(body.keywords,undefined);
    assert.equal(body.peakHour,null);
    assert.equal(body.report.views[0].daily,undefined);
  }
  await assert.rejects(run(opts,async()=>({status:404})),/404/);
  const other=opts.slice(0,-1).concat('另一位');
  await assert.rejects(run(other,async()=>{throw Error('timeout');}),/核对/);
  await assert.rejects(run(other),/待核实/);
  assert.equal(calls.length,3);
  console.log('auto-submit tests passed');
}finally{fs.rmSync(home,{recursive:true,force:true});}
