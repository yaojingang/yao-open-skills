// Collapse project identifiers before writing data or embedding an older export.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

import {common, vocabulary} from '../assets/vocabulary.mjs';
const canonical=x=>String(x).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const known=x=>x&&x!=='目录未标明';

function grouped(entries, key, sensitive) {
  const [other, safe]=vocabulary[key], totals=new Map();
  for(const [label, n] of entries){
    const name=safe.includes(String(label).toLowerCase())&&!sensitive(label)?label:other;
    totals.set(name,(totals.get(name)||0)+n);
  }
  return [...totals].sort((a,b)=>b[1]-a[1]);
}

function projectStats(rows, sets) {
  const list=rows.filter(p=>known(p.name));
  const bins=[1,2,4,8,15,31].map((lo,i,a)=>({lo,hi:a[i+1]||Infinity,count:0}));
  const monthly={};
  for(const p of list){
    const days=new Set(p.days||sets.flatMap(m=>Object.hasOwn(m,p.name)?m[p.name]:[]));
    const bin=bins.find(b=>b.lo<=days.size&&days.size<b.hi);
    if(bin)bin.count++;
    for(const month of new Set([...days].map(d=>d.slice(0,7))))monthly[month]=(monthly[month]||0)+1;
  }
  return {count:list.length,bins:bins.map(b=>b.count),monthly};
}

export function protect(data) {
  const sources=(data.meta??={}).sources||[];
  const groups=[data,...sources];
  const names=new Set();
  for(const g of groups){
    for(const p of g.projects||[])if(known(p.name))names.add(canonical(p.name));
    for(const name of Object.keys(g.detail?.projectDays||{}))if(known(name))names.add(canonical(name));
    for(const k of ['sessionList','topSessions'])for(const s of (g.detail||g)[k]||[])if(known(s.project))names.add(canonical(s.project));
  }
  const fragments=[...names].filter(n=>n.length>=4);
  const sensitive=x=>{
    const word=canonical(x);
    return names.has(word)||fragments.some(n=>word.includes(n));
  };
  const safeTerm=x=>common.has(String(x).toLowerCase())&&!sensitive(x);
  const sets=sources.map(s=>s.detail?.projectDays||{});
  for(const g of groups){
    const d=g.detail||g;
    if(Array.isArray(g.projects)){
      g.projectStats=projectStats(g.projects,g===data?sets:[d.projectDays||{}]);
      delete g.projects;
    }
    delete d.projectDays;
    delete d.projectSessions;
    for(const key of ['sessionList','topSessions']){
      for(const s of d[key]||[]){
        delete s.project;
        delete s.title;
        if(s.model&&sensitive(s.model))s.model='模型未标明';
      }
    }
    if(d.terms?.words)d.terms.words=d.terms.words.filter(([w])=>safeTerm(w));
    if(g.keywords)g.keywords=g.keywords.filter(k=>safeTerm(k.name));
    for(const key of Object.keys(vocabulary)){
      if(Array.isArray(g[key])){
        const pairs=g[key].map(v=>[v.name,v.value]);
        g[key]=grouped(pairs,key,sensitive).map(([name,value])=>({name,value}));
      }
      const obj=d.hist?.[key];
      if(obj)d.hist[key]=Object.fromEntries(grouped(Object.entries(obj),key,sensitive));
    }
    const renameModel=m=>sensitive(m)?'模型未标明':m;
    if(g.models){
      const models=new Map();
      for(const m of g.models){
        const name=renameModel(m.name);
        if(!models.has(name))models.set(name,{...m,name});
        else for(const [k,v] of Object.entries(m))if(typeof v==='number')models.get(name)[k]=(models.get(name)[k]||0)+v;
      }
      g.models=[...models.values()].sort((a,b)=>b.tokens-a.tokens);
    }
    for(const obj of [...(g.daily||[]).map(day=>day.models),...Object.values(g.modelByMonth||{}),d.modelUsage]){
      if(!obj)continue;
      for(const [k,v] of Object.entries(obj)){
        if(renameModel(k)===k)continue;
        if(typeof v==='number')obj['模型未标明']=(obj['模型未标明']||0)+v;
        else for(const [field,n] of Object.entries(v)){
          const dest=obj['模型未标明']??={};
          dest[field]=(dest[field]||0)+n;
        }
        delete obj[k];
      }
    }
  }
  delete data.meta.root;
  data.meta.projectPrivacy='aggregate-only';
  return data;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  process.stdout.write(JSON.stringify(protect(JSON.parse(fs.readFileSync(0,'utf8')))));
}
