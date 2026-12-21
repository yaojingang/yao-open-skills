"""Offline usage readers. Only aggregate dimensions cross the output boundary."""
import argparse
import csv
import json
import os
import re
import sqlite3
import sys
import subprocess
from collections import Counter, defaultdict
from contextlib import closing
from datetime import datetime, date, timezone
from pathlib import Path
from urllib.parse import unquote

# -I removes the script directory from sys.path.
sys.path.insert(0,str(Path(__file__).resolve().parent))
from pricing import account, amount, by_model, add_parts, read_ledger
from usage_import import Entry, read_exports, reconcile, model_name
sys.path.pop(0)

parser = argparse.ArgumentParser(description='AI 年度报告 · 本地工作台统计')
parser.add_argument('--home', type=Path, default=Path.home())
parser.add_argument('--source', default='all', help='工作台 ID，多个用逗号分隔')
parser.add_argument('--offline-prices',action='store_true',help='仅使用随包价目表和本机价格')
parser.add_argument('--usage','--import-usage',type=Path,action='append',default=[],help='CSV / JSON / JSONL 用量，按日期和系列补差，可重复')
parser.add_argument('--independent-usage',type=Path,action='append',default=[],help='已确认独立且不与本机重叠的用量文件，可重复')
parser.add_argument('--no-codex-proxy',action='store_true',help='只使用 Codex 原生日志统计 Token，保留旧版计价方式')
parser.add_argument('--year', type=int)
parser.add_argument('--out', type=Path, default=Path('ai-wrapped-data.json'))
args = parser.parse_args()
home = args.home.expanduser().resolve()
support = home / ('Library/Application Support' if sys.platform == 'darwin' else
                  'AppData/Roaming' if os.name == 'nt' else '.config')
year = args.year
if year is not None and not 1970 <= year <= 9999:
    parser.error('年份须为四位数字')
custom = '--home' in sys.argv or any(a.startswith('--home=') for a in sys.argv)
def config(key, default):
    return Path(os.environ[key]).expanduser() if not custom and os.environ.get(key) else home/default

def stamp(v):
    try:
        if isinstance(v, (float, int)) or str(v).isdigit():
            x = float(v)
            return datetime.fromtimestamp(x / 1000 if x > 1e11 else x) if x > 0 else None
        v = re.sub(r'(\.\d{1,9})(?=Z|[+-]\d\d:\d\d|$)', lambda m:(m[1]+'000000')[:7],str(v))
        return datetime.fromisoformat(v.replace('Z', '+00:00')).astimezone().replace(tzinfo=None)
    except (TypeError, ValueError, OverflowError, OSError):
        return None

def number(x):
    try:
        return max(0, int(x or 0))
    except (ValueError, TypeError, OverflowError):
        return 0

def label(x):
    x = re.sub(r'[\x00-\x1f<>|]', '', str(x or '')).strip()
    return x[:80] if x and x not in ('constructor','__proto__','prototype') and not re.search(r'(?:sk-|Bearer |https?://|@|[\w-]{56,})',x,re.I) else ''

def project(path):
    base = unquote(str(path or '')).replace('\\','/').rstrip('/').split('/')[-1]
    if base in ('', '.', '..', home.name, 'Users') or re.fullmatch(r'[a-f0-9-]{24,}',base):
        return ''
    if re.match(r'(?:scratch-\d{4}|draft-[0-9a-f]{8}-)',base):
        return '临时工作区'
    return label(base)

def rows(path, sql, params=()):
    if not path.is_file():
        return
    source.files.add(path)
    try:
        with closing(sqlite3.connect(path.absolute().as_uri() + '?mode=ro', uri=True, timeout=2)) as con:
            con.execute('PRAGMA query_only=ON')
            con.execute('PRAGMA trusted_schema=OFF')
            yield from con.execute(sql,params)
    except sqlite3.Error:
        source.errors['数据库不可读或表结构不兼容'] += 1

def parse(text):
    try:
        obj = json.loads(text)
        if isinstance(obj, dict):
            return obj
    except (ValueError, TypeError, RecursionError):
        pass
    source.errors['格式异常'] += 1
    return {}

def records(f, match=None):
    source.files.add(f)
    try:
        with f.open('rb') as fp:
            if f.suffix == '.json':
                yield parse(fp.read())
            else:
                for line in fp:
                    if line.strip() and (not match or any(key in line for key in match)):
                        yield parse(line)
    except OSError:
        source.errors['文件不可读'] += 1

def ranks(counter):
    return [dict(name=k, tokens=v) for k,v in counter.most_common() if v]

def streak(days):
    best = run = 0
    last = None
    for key in sorted(days):
        day = date.fromisoformat(key)
        run = run + 1 if last and (day-last).days == 1 else 1
        best, last = max(best,run), day
    return best

def split_usage(inp,out,read=0,write=0,thinking=0,inclusive=False):
    i,o,r,w,t=map(number,(inp,out,read,write,thinking))
    return (i-r-w if inclusive else i,o,r,w,min(t,o))

def content_text(content):
    if isinstance(content,str):
        return content
    if not isinstance(content,list):
        return ''
    return ' '.join(str(b.get('text','')) for b in content if isinstance(b,dict) and b.get('type') in ('text','input_text',None))

class Detail:
    def __init__(self):
        self.prompts=[]
        self.session={}
        self.usage=defaultdict(Counter)
        self.model_days=defaultdict(Counter)
        self.project_days=defaultdict(set)
        self.projects=defaultdict(set)
        self.day_sids=defaultdict(set)
        self.hist=defaultdict(Counter)
        self.metrics=Counter()
        self.hours=[[0]*24 for _ in range(7)]
        self.turns=[0]*24
        self.events=defaultdict(list)
        self.files=set()
        self.costs=defaultdict(Counter)
        self.billing=defaultdict(by_model)
        self.terms={}

    def prompt(self,ts,sid,text,first=False):
        dt=stamp(ts)
        if dt and (not year or dt.year==year) and isinstance(text,str) and text.strip():
            self.prompts.append((dt,sid,text[:30000],first))

    def record(self,dt,sid,sub,n,kind,m,proj,parts,turn):
        day=dt.date().isoformat()
        if sid:
            self.day_sids[day].add(sid)
            if kind=='明细':
                self.events[sid].append(dt)
            if not sub:
                s=self.session.setdefault(sid,dict(date=day,prompts=0,turns=0,tokens=0,project='',model='',hours=0))
                s['date']=min(s['date'],day)
                s['tokens']+=n
                if n:
                    s.update(project=proj,model=m)
                    self.projects[proj].add(sid)
                if turn:
                    s['turns']+=1
        if n:
            self.model_days[day][m]+=n
            self.project_days[proj].add(day)
        if turn:
            self.turns[dt.hour]+=1
            self.usage[m]['msgs']+=1
            source.days[day]['turns']+=1
        if parts and n and min(parts)>=0 and sum(parts[:4])==n:
            self.usage[m].update(dict(zip(('in','out','cacheR','cacheW','thinking'),parts)))
            self.metrics['split']+=n

    def tool(self,name,inp=None):
        if not name or not isinstance(name,str) or not re.fullmatch(r'[\w.:-]{1,100}',name):
            return
        inp=inp if isinstance(inp,dict) else {}
        # Some Antigravity transcripts JSON-encode the individual scalar arguments.
        def scalar(v):
            if isinstance(v,str) and v.startswith('"') and v.endswith('"'):
                try:
                    decoded=json.loads(v)
                    return decoded if isinstance(decoded,str) else v
                except ValueError:
                    pass
            return v
        k=name.lower()
        category='其他'
        if k.startswith('mcp__') or k=='call_mcp_tool':
            category='MCP 连接器'
            server=k.split('__')[1] if k.startswith('mcp__') else inp.get('ServerName')
            if server:
                self.hist['mcpServers'][label(scalar(server))]+=1
        elif k in ('exec','js','exec_command','bash','run_command','shell','write_stdin','shell_command','terminal'):
            category='执行命令'
            cmd=inp.get('command') or inp.get('cmd') or inp.get('CommandLine')
            cmd=scalar(cmd)
            if isinstance(cmd,str):
                cmd=re.sub(r'^(?:cd [^;&]+[;&]+\s*)+','',cmd.strip())
                command=cmd.split()[0].split('/')[-1] if cmd.split() else ''
                if re.fullmatch(r'[a-z][\w.-]{0,28}',command):
                    self.hist['bashCmds'][command]+=1
        elif k in ('edit','write','edit_file','write_file','notebookedit','apply_patch','replace_file_content','multi_replace_file_content'):
            category='编写修改'
            paths=inp.get('patchPaths') or [inp.get('Path') or inp.get('file_path') or inp.get('filePath') or inp.get('TargetFile')]
            for path in paths:
                path=scalar(path)
                if not isinstance(path,str) or not path:
                    continue
                self.files.add(path)
                ext=Path(path).suffix.lower()[1:]
                lang={'py':'Python','js':'JavaScript','mjs':'JavaScript','cjs':'JavaScript','ts':'TypeScript','tsx':'TypeScript','md':'Markdown','jsx':'JavaScript','html':'HTML','json':'JSON','css':'CSS','sh':'Shell','go':'Go','rs':'Rust'}.get(ext,'.'+ext if re.fullmatch('[a-z0-9]{1,8}',ext) else '其他')
                self.hist['langs'][lang]+=1
        elif k in ('read','read_file','glob','grep','list_dir','search_files','view_file','grep_search','find_by_name','view_image'):
            category='阅读检索'
        elif k in ('websearch','search_web','web_search','webfetch','web_fetch','read_url_content','webview_browser','browser_subagent'):
            category='联网调研'
            if 'search' in k:
                self.metrics['webSearches']+=1
        elif k in ('agent','task','spawn_agent','invoke_subagent'):
            category='委派子代理'
            self.hist['subagentTypes'][label(inp.get('subagent_type') or '通用')]+=1
        elif k=='skill':
            category='技能调用'
            if inp.get('skill'):
                self.hist['skills'][label(inp['skill'])]+=1
        elif k in ('wait','sleep','followup_task','list_agents','send_message','todowrite','update_plan','update_focus','manage_task','update_steps','askuserquestion'):
            category='规划协调'
        self.hist['toolCats'][category]+=1
        self.hist['tools'][name]+=1

    def finish(self):
        if self.prompts:
            result=subprocess.run([os.environ.get('WRAPPED_NODE','node'),str(Path(__file__).with_name('terms.mjs'))],
                 input=json.dumps([p[2] for p in self.prompts]).encode(),stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True)
            self.terms=json.loads(result.stdout)
            for idx in self.terms.pop('valid'):
                dt,sid,_,first=self.prompts[idx]
                if first:
                    self.metrics['firstOnly' if source.key=='codex' else 'undated']+=1
                else:
                    self.hours[(dt.weekday()+1)%7][dt.hour]+=1
                    source.days[dt.date().isoformat()]['prompts']+=1
                if sid in self.session:
                    self.session[sid]['prompts']+=1
            self.prompts.clear()
        for sid,times in self.events.items():
            times.sort()
            secs=sum(d for d in [(b-a).total_seconds() for a,b in zip(times,times[1:])] if 0<d<600)
            self.metrics['seconds']+=secs
            if sid in self.session:
                self.session[sid]['hours']=round(secs/3600,2)
        for sid,c in self.costs.items():
            if sid in self.session:
                self.metrics.update(c)
                self.session[sid].update(c)
        if self.files:
            self.metrics['filesTouched']=len(self.files)
        for day,d in source.days.items():
            d['sessions']=len(self.day_sids[day])
            d['models']=self.model_days[day]
        sessions=[s for s in self.session.values() if s['tokens']]
        self.metrics['identifiedSessions']=len(sessions)
        for s in sessions:
            if s['turns'] and s['prompts']:
                self.metrics['pairedTurns']+=s['turns']
                self.metrics['pairedPrompts']+=s['prompts']
                self.metrics['pairedTokens']+=s['tokens']
        billing={}
        if source.key in ('claude','zcode','opencode','api'):
            pending=by_model()
            for owner,items in self.billing.items():
                if owner in self.session and self.costs.get(owner,{}).get('costUSD'):
                    continue
                for model,parts in items.items():
                    add_parts(pending,model,parts)
            billing['_unpriced']=pending
        return dict(**billing,terms=self.terms,metrics=self.metrics,hist=self.hist,hourWeek=self.hours,hourTurns=self.turns,
                    modelUsage=self.usage,projectDays={p:sorted(ds) for p,ds in self.project_days.items()},
                    projectSessions={p:len(s) for p,s in self.projects.items()},
                    sessionList=[s for s in sessions if s['prompts'] and s['turns']],
                    sessionTokens=sum(s['tokens'] for s in sessions),
                    topSessions=sorted(sessions,key=lambda s:-s['tokens'])[:12])

class Source:
    def __init__(self, key, name, note):
        self.key, self.name, self.note = key, name, note
        self.days = defaultdict(Counter)
        self.sessions, self.sub, self.files, self.seen = set(),set(),set(),set()
        self.models, self.projects, self.quality, self.errors = (Counter() for _ in range(4))
        self.tools = Counter()
        self.detail = Detail()

    def add(self, when, sid, tokens=0, model='', cwd='', sub=False, kind='明细', uid=None, calls=(), parts=None, turn=None, text=None):
        dt = stamp(when)
        if not dt or (year and dt.year != year) or dt.year < 1970:
            return
        if uid:
            if uid in self.seen:
                return
            self.seen.add(uid)
        day = dt.date().isoformat()
        d = self.days[day]
        n = number(tokens)
        d['tokens'] += n
        if sid:
            (self.sub if sub else self.sessions).add(sid)
        if sub:
            d['subTokens'] += n
        if kind == '会话汇总':
            d['snapshot'] += n
        m,proj=label(model) or '模型未标明',project(cwd) or '目录未标明'
        if n:
            self.models[m] += n
            self.projects[proj] += n
            self.quality[kind] += n
        self.detail.record(dt,sid,sub,n,kind,m,proj,parts,turn if turn is not None else bool(n and sid and kind=='明细'))
        if text and not sub:
            self.detail.prompt(when,sid,text)
        for tool in calls:
            inp=None
            if isinstance(tool,tuple):
                tool,inp=tool
            self.detail.tool(tool,inp)
            if isinstance(tool,str) and re.fullmatch(r'[\w.:-]{1,72}',tool):
                self.tools[tool] += 1

    def summary(self):
        return dict(detail=self.detail.finish(), id=self.key, name=self.name, note=self.note, files=len(self.files),
                    tokens=sum(self.quality.values()), sessions=len(self.sessions), subagents=len(self.sub),
                    quality=self.quality, errors=self.errors,
                    models=ranks(self.models), projects=ranks(self.projects),
                    tools=[dict(name=k, value=v) for k,v in self.tools.most_common(15)],
                    daily=[dict(date=d,**c) for d,c in sorted(self.days.items())])

def codex():
    root = config('CODEX_HOME','.codex')
    dbs = sorted(root.glob('state_[0-9]*.sqlite'), key=lambda f:number(f.stem.split('_')[-1]))
    state = {}
    if dbs:
        db = dbs[-1]
        cols = {r[1] for r in rows(db,'pragma table_info(threads)')}
        optional = ','.join(k if k in cols else 'NULL' for k in ('model','cwd','source'))
        for sid,start,end,n,model,cwd,origin in rows(db,
                'select id,created_at,updated_at,tokens_used,'+optional+' from threads'):
            state[sid] = (start,end,number(n),model,cwd,'subagent' in str(origin))
    firsts={}
    if dbs and 'first_user_message' in cols:
        effort='reasoning_effort' if 'reasoning_effort' in cols else 'NULL'
        for sid,text,level in rows(db,'select id,substr(first_user_message,1,30000),'+effort+' from threads where tokens_used>0'):
            if sid not in state:
                continue
            start,_,_,_,_,sub=state[sid]
            if not stamp(start) or (year and stamp(start).year!=year):
                continue
            if level:
                source.detail.hist['efforts'][label(level)]+=1
            if not sub:
                firsts[sid]=text
    def tokens(u):
        return split_usage(u.get('input_tokens'),u.get('output_tokens'),u.get('cached_input_tokens'),
                           u.get('cache_write_input_tokens'),u.get('reasoning_output_tokens'),True)
    paths = [f for folder in ('sessions','archived_sessions') for f in (root/folder).rglob('*.jsonl')]
    handled = set()
    def size(p):
        try:
            return p.stat().st_size
        except OSError:
            return 0
    partial={}
    for f in sorted(paths,key=size,reverse=True):
        sid = cwd = model = ''
        sub = False
        counters, usage, calls = [], [], []
        prompts,explicit,compacts=[],[],[]
        start = None
        for obj in records(f,(b'session_meta',b'turn_context',b'token_count',b'token_usage_record',b'function_call"',b'custom_tool_call"',b'"user"',b'user_message',b'compacted')):
            p = obj.get('payload') or {}
            if not isinstance(p,dict):
                continue
            t,ts = obj.get('type'),obj.get('timestamp')
            if t == 'session_meta' and not sid:
                sid = p.get('id') or p.get('session_id')
                cwd,start,sub = p.get('cwd'),p.get('timestamp') or ts,'subagent' in str(p.get('source'))
            elif t == 'turn_context':
                model = p.get('model') or model
            elif t == 'event_msg' and p.get('type') == 'token_count':
                info = p.get('info') or {}
                total = (info.get('total_token_usage') or {}).get('total_tokens')
                if total is not None:
                    counters.append((ts,number(total),model,tokens(info['total_token_usage'])))
            elif t == 'token_usage_record':
                usage.append((ts,number((p.get('usage') or {}).get('total_tokens')),p.get('model') or model,p.get('response_id'),tokens(p.get('usage') or {})))
            elif t=='response_item' and p.get('role')=='user':
                prompts.append((ts,content_text(p.get('content'))))
            elif t=='event_msg' and p.get('type')=='user_message':
                explicit.append((ts,p.get('message')))
            elif t=='compacted':
                compacts.append(ts)
            elif t == 'response_item' and p.get('type') in ('function_call','custom_tool_call'):
                args=p.get('arguments')
                try:
                    args=json.loads(args) if isinstance(args,str) and len(args)<50000 else {}
                except ValueError:
                    args={}
                if p.get('name')=='apply_patch':
                    args={'patchPaths':re.findall(r'^\*\*\* (?:Add|Update|Delete) File: (.+)$',str(p.get('input','')),re.M)}
                calls.append((ts,p.get('name'),p.get('call_id'),args))
        sid = sid or f.stem[-36:]
        if sid in handled or not (counters or usage or start):
            continue
        info = state.get(sid)
        if info:
            start,end,dbtokens,fallback,cwd,sub = info
            # A partial rollout may have lost its prefix. Choose one total per thread.
            if dbtokens and not counters and usage and stamp(start) and stamp(end) and stamp(start).year==stamp(end).year:
                distinct={}
                for row in usage:
                    if row[3]:
                        distinct.setdefault(row[3],row)
                if distinct and all(row[3] for row in usage) and sum(r[1] for r in distinct.values())==dbtokens:
                    usage=list(distinct.values())
                else:
                    usage=[]
            if dbtokens and (counters and max(r[1] for r in counters)<dbtokens or not counters and not usage) and stamp(start) and stamp(end) and stamp(start).year == stamp(end).year:
                # Keep real calls and prompts even when the index is the only complete token counter.
                partial.setdefault(sid,(explicit or prompts,calls,compacts))
                continue
        else:
            fallback = model
        handled.add(sid)
        if not (info and info[2] == 0):
            source.add(start,sid,sub=sub)
        if not sub:
            for ts,text in (explicit or prompts):
                source.detail.prompt(ts,sid,text)
        source.detail.metrics['compactions']+=sum(1 for ts in compacts if stamp(ts) and (not year or stamp(ts).year==year))
        for ts,name,cid,inp in calls:
            source.add(ts,sid,sub=sub,calls=[(name,inp)],uid=('tool',cid) if cid else None)
        if counters:
            prev = 0
            last=(0,)*5
            for ts,n,m,fields in counters:
                if n < prev:
                    continue
                if n > prev:
                    source.add(ts,sid,n-prev,m or fallback,cwd,sub,parts=tuple(a-b for a,b in zip(fields,last)))
                    last=fields
                prev = n
        else:
            for ts,n,m,rid,fields in usage:
                source.add(ts,sid,n,m or fallback,cwd,sub,uid=('response',rid) if rid else None,parts=fields)
    for sid,(start,end,n,m,cwd,sub) in state.items():
        if sid in handled or not n or not stamp(start):
            continue
        if year and stamp(end) and stamp(start).year != stamp(end).year:
            if stamp(start).year <= year <= stamp(end).year:
                source.errors['跨年且无分日数据，已排除'] += 1
            continue
        source.add(start,sid,n,m,cwd,sub,'会话汇总')
        ps,cs,comp=partial.get(sid,([],[],[]))
        if not sub:
            if ps:
                for ts,text in ps:
                    source.detail.prompt(ts,sid,text)
            elif firsts.get(sid):
                source.detail.prompt(start,sid,firsts[sid],first=True)
        for ts,name,cid,inp in cs:
            source.add(ts,sid,sub=sub,calls=[(name,inp)],uid=('tool',cid) if cid else None)
        source.detail.metrics['compactions']+=sum(1 for ts in comp if stamp(ts) and (not year or stamp(ts).year==year))

def antigravity():
    roots = [home/'.gemini'/x for x in ('antigravity','antigravity-cli','antigravity-ide','antigravity-backup')]
    roots += list((home/'.t3/userdata/providers/antigravity').glob('*/antigravity-acp'))
    done = set()
    for root in roots:
        lookup = {}
        for sid,uri,depth,last,count in rows(root/'conversation_summaries.db',
                'select conversation_id,workspace_uris,nesting_depth,last_modified_time,step_count from conversation_summaries'):
            try:
                cwd = (json.loads(uri) or [''])[0] if uri else ''
            except (ValueError,IndexError,TypeError):
                cwd = ''
            lookup[sid] = cwd,bool(depth),last,count
        for folder in (root/'brain').glob('*/.system_generated/logs'):
            sid = folder.parents[1].name
            if sid in done:
                continue
            cwd,sub,_,_ = lookup.get(sid,('',False,None,0))
            usable = False
            for f in [folder/'transcript.jsonl',folder/'transcript_full.jsonl']:
                if not f.is_file():
                    continue
                for i,o in enumerate(records(f,(b'input_tokens',b'output_tokens',b'USER_INPUT',b'PLANNER_RESPONSE'))):
                    k = o.get('type')
                    if k not in ('PLANNER_RESPONSE','CHECKPOINT','USER_INPUT') or not o.get('created_at'):
                        continue
                    usable = True
                    if k=='USER_INPUT' and not sub and stamp(o['created_at']) and (not year or stamp(o['created_at']).year==year):
                        source.detail.metrics['images']+=len(o.get('media') or [])
                    n = sum(number(o.get(a)) for a in ('input_tokens','cache_read_tokens','cache_write_tokens','output_tokens'))
                    source.add(o['created_at'],sid,n,o.get('model'),cwd,sub,uid=(sid,o.get('step_index',i)),
                               parts=split_usage(o.get('input_tokens'),o.get('output_tokens'),o.get('cache_read_tokens'),o.get('cache_write_tokens')),
                               text=content_text(o.get('content')) if k=='USER_INPUT' else None,turn=k=='PLANNER_RESPONSE',
                               calls=[(c.get('name'),c.get('args')) for c in o.get('tool_calls') or [] if isinstance(c,dict)])
                    if k=='CHECKPOINT' and (not year or (stamp(o['created_at']) and stamp(o['created_at']).year==year)):
                        source.detail.metrics['compactions']+=1
                if usable:
                    done.add(sid)
                    break
        for sid,(cwd,sub,last,count) in lookup.items():
            if sid not in done and count:
                source.add(last,sid,sub=sub)

def claude():
    root = config('CLAUDE_CONFIG_DIR','.claude')/'projects'
    best = {}
    seen=set()
    for f in sorted(root.rglob('*.jsonl'),key=lambda p:'subagents' in p.parts):
        sub = 'subagents' in f.parts
        for i,o in enumerate(records(f,(b'"assistant"',b'"user"',b'"cost-state"',b'compact_boundary'))):
            if o.get('type')=='cost-state' and not sub and (not year or not stamp(o.get('timestamp')) or stamp(o['timestamp']).year==year):
                c=source.detail.costs[f.stem]
                for k,alias in [('totalCostUSD','costUSD'),('totalLinesAdded','linesAdded'),('totalLinesRemoved','linesRemoved')]:
                    v=amount(o.get(k))
                    if v is not None:
                        c[alias]=max(c[alias],float(v) if alias=='costUSD' else int(v))
                continue
            if o.get('subtype')=='compact_boundary' and stamp(o.get('timestamp')) and (not year or stamp(o['timestamp']).year==year):
                source.detail.metrics['compactions']+=1
            ts = o.get('timestamp')
            if o.get('type') not in ('user','assistant') or not ts:
                continue
            if not stamp(ts) or (year and stamp(ts).year!=year) or o.get('uuid') in seen:
                continue
            if o.get('uuid'):
                seen.add(o['uuid'])
            sid = f.stem if sub else o.get('sessionId') or f.stem
            if o['type']=='user':
                if not o.get('isMeta') and not o.get('isCompactSummary'):
                    content=(o.get('message') or {}).get('content')
                    blocks=[x for x in content if isinstance(x,dict)] if isinstance(content,list) else []
                    results=[x for x in blocks if x.get('type')=='tool_result']
                    source.detail.metrics['toolResults']+=len(results)
                    source.detail.metrics['toolErrors']+=sum(bool(x.get('is_error')) for x in results)
                    source.detail.metrics['images']+=sum(x.get('type')=='image' for x in blocks)
                    text=content_text(content) if not results and not o.get('isSidechain') else ''
                    if '<pasted_content' in text:
                        source.detail.metrics['pastes']+=1
                    source.add(ts,sid,sub=sub,uid=('user',o.get('uuid') or (sid,i)),text=text)
                continue
            m = o.get('message') or {}
            if o.get('isApiErrorMessage') or m.get('model')=='<synthetic>':
                continue
            if o.get('effort'):
                source.detail.hist['efforts'][label(o['effort'])]+=1
            source.detail.metrics['thinkingMs']+=number(o.get('thinkingDurationMs'))
            for b in m.get('content') or []:
                if isinstance(b,dict) and b.get('type')=='tool_use':
                    source.add(ts,sid,sub=sub,uid=('tool',b.get('id') or (sid,i)),calls=[(b.get('name'),b.get('input'))])
            u = m.get('usage') or {}
            if not u:
                continue
            mid = m.get('id') or o.get('uuid') or (sid,i)
            cur = [number(u.get(k)) for k in ('input_tokens','output_tokens','cache_read_input_tokens','cache_creation_input_tokens')]
            cur.append(number((u.get('output_tokens_details') or {}).get('thinking_tokens')))
            old = best.get(mid,[0]*5)
            best[mid] = [max(v,w) for v,w in zip(old,cur)]
            delta=[v-w for v,w in zip(best[mid],old)]
            n=sum(delta[:4])
            if n:
                owner=f.parent.parent.name if sub else sid
                add_parts(source.detail.billing[owner],label(m.get('model')) or '模型未标明',delta[:4])
                source.add(ts,sid,n,m.get('model'),o.get('cwd'),sub,parts=delta,turn=not sum(old[:4]))
    rollup('claude')

def rollup(app):
    # Native data takes precedence for the entire source-day.
    native = {k for k,v in source.days.items() if v['tokens']}
    sql = """select date,model,input_tokens,output_tokens,cache_read_tokens,cache_creation_tokens
             from usage_daily_rollups where app_type=?"""
    for day,m,i,o,r,w in rows(home/'.cc-switch/cc-switch.db',sql,(app,)):
        if day in native:
            continue
        n = number(i)+number(o)
        if app == 'claude':
            n += number(r)+number(w)
        if n:
            source.add(day,None,n,m,kind='历史日汇总',parts=split_usage(i,o,r,w,inclusive=app=='gemini'))

def gemini():
    for f in (home/'.gemini/tmp').glob('*/chats/session-*.json*'):
        if f.suffix not in ('.json','.jsonl'):
            continue
        sid = f.stem
        for i,o in enumerate(records(f)):
            sid = o.get('sessionId') or sid
            if sid == 'a2a-server' and not o.get('tokens') and not any(isinstance(m,dict) and m.get('tokens') for m in (o.get('$set',{}).get('messages') or [])):
                continue
            for m in o.get('$set',o).get('messages', [o] if 'type' in o else []):
                if not isinstance(m,dict) or m.get('type') not in ('user','gemini','assistant'):
                    continue
                u = m.get('tokens') or {}
                n = number(u.get('total')) or sum(number(u.get(k)) for k in ('input','output','thoughts','tool'))
                source.add(m.get('timestamp'),sid,n,m.get('model'),f.parents[1].name,
                           parts=split_usage(u.get('input'),number(u.get('output'))+number(u.get('thoughts')),u.get('cached'),0,u.get('thoughts'),True) if 'input' in u and 'output' in u else None,
                           text=content_text(m.get('content')) if m.get('type')=='user' else None,
                           uid=(sid,m.get('id') or (m.get('timestamp'),m.get('type')),bool(n)))
    rollup('gemini')

def open_message(m, sid, when, cwd, sub, zcode=False):
    if m.get('role') not in ('assistant','user'):
        return
    u = m.get('tokens') or {}
    cache = u.get('cache') or {}
    # ZCode embeds cached input in input. OpenCode legacy stores cache separately.
    n = number(u.get('total')) or (number(u.get('input'))+number(u.get('output'))+
           (0 if zcode else number(cache.get('read'))+number(cache.get('write'))+number(u.get('reasoning'))))
    # Input and reasoning inclusion differ by provider.
    parts=split_usage(u.get('input'),number(u.get('output'))+(0 if zcode else number(u.get('reasoning'))),
                      cache.get('read'),cache.get('write'),u.get('reasoning'),zcode)
    before=sum(source.quality.values())
    source.add(when,sid,n,m.get('modelID') or m.get('modelId'),cwd,sub,uid=m.get('id'),parts=parts)
    cost=amount(m.get('cost'))
    if n and cost and sum(source.quality.values())>before:
        source.detail.metrics['costUSD']+=float(cost)
    elif n and sum(source.quality.values())>before:
        model=label(m.get('modelID') or m.get('modelId')) or '模型未标明'
        if not parts or min(parts)<0 or sum(parts[:4])!=n:
            parts=[n-n//5,n//5,0,0]
        add_parts(source.detail.billing[None],model,parts[:4])

def record_tool(tool,inp,status):
    source.detail.tool(tool,inp)
    if status in ('completed','error'):
        source.detail.metrics['toolResults']+=1
        source.detail.metrics['toolErrors']+=int(status=='error')

def opencode(zcode=False):
    root = home / ('.zcode/cli' if zcode else '.local/share/opencode')
    db = root / ('db/db.sqlite' if zcode else 'opencode.db')
    if db.exists():
        # Extract numeric fields in SQLite to avoid loading tool payloads.
        query = """select m.id,m.session_id,m.time_created,s.directory,s.parent_id,
              json_extract(m.data,'$.role'),coalesce(nullif(json_extract(m.data,'$.modelID'),''),json_extract(m.data,'$.modelId')),json_extract(m.data,'$.tokens'),json_extract(m.data,'$.cost')
              from message m left join session s on s.id=m.session_id where json_valid(m.data)"""
        for mid,sid,ts,cwd,parent,role,model,u,cost in rows(db,query):
            open_message(dict(id=mid,role=role,modelID=model,cost=cost,tokens=parse(u) if u else {}),
                         sid,ts,cwd,bool(parent),zcode)
        if any(t[0]=='part' for t in rows(db,"select name from sqlite_master where type='table'")):
            sql='''select p.session_id,p.time_created,json_extract(p.data,'$.type'),
                    json_extract(p.data,'$.tool'),json_extract(p.data,'$.state.status'),
                    case when m.role='user' and s.parent_id is null and not coalesce(json_extract(p.data,'$.synthetic'),0)
                    then substr(json_extract(p.data,'$.text'),1,30000) end,
                    json_extract(p.data,'$.state.input.file_path'),substr(json_extract(p.data,'$.state.input.command'),1,250)
                    from part p join (select id,json_extract(data,'$.role') role from message where json_valid(data)) m on m.id=p.message_id
                    left join session s on s.id=p.session_id where json_valid(p.data)
                    and json_extract(p.data,'$.type') in ('tool','text','compaction')'''
            for sid,ts,k,tool,status,text,path,cmd in rows(db,sql):
                if not stamp(ts) or (year and stamp(ts).year!=year):
                    continue
                if k=='tool':
                    record_tool(tool,dict(file_path=path,command=cmd),status)
                elif k=='compaction':
                    source.detail.metrics['compactions']+=1
                elif text:
                    source.detail.prompt(ts,sid,text)
    sessions = {}
    for f in (root/'storage/session').glob('*/*.json'):
        for o in records(f):
            sessions[o.get('id')] = (o.get('directory'),bool(o.get('parentID')))
    for f in (root/'storage/message').glob('*/*.json'):
        for m in records(f):
            sid = m.get('sessionID') or f.parent.name
            cwd,sub = sessions.get(sid, ((m.get('path') or {}).get('cwd'),False))
            ts=(m.get('time') or {}).get('created')
            open_message(m,sid,ts,cwd,sub,zcode)
            if not stamp(ts) or (year and stamp(ts).year!=year):
                continue
            for part in (root/'storage/part'/f.stem).glob('*.json'):
                for b in records(part):
                    if b.get('type')=='text' and m.get('role')=='user' and not sub and not b.get('synthetic'):
                        source.detail.prompt(ts,sid,b.get('text'))
                    if b.get('type')=='tool':
                        state=b.get('state') or {}
                        record_tool(b.get('tool'),state.get('input'),state.get('status'))

def cursor():
    db = support/'Cursor/User/globalStorage/state.vscdb'
    lookup = {}
    for sid,created,updated,sub in rows(db,"""select substr(key,14),json_extract(value,'$.createdAt'),
                json_extract(value,'$.lastUpdatedAt'),json_type(value,'$.subagentInfo')
                from cursorDiskKV where key like 'composerData:%' and json_valid(value)"""):
        lookup[sid] = (created,updated,sub=='object')
    for key,ts,role,inp,out,model,text in rows(db,"""select key,json_extract(value,'$.createdAt'),json_extract(value,'$.type'),
                json_extract(value,'$.tokenCount.inputTokens'),json_extract(value,'$.tokenCount.outputTokens'),
                json_extract(value,'$.modelInfo.modelName'),case when json_extract(value,'$.type')=1 then substr(json_extract(value,'$.text'),1,30000) end from cursorDiskKV
                where key like 'bubbleId:%' and json_valid(value)"""):
        sid = key.split(':')[1]
        start,end,sub = lookup.get(sid,(None,None,False))
        if not ts and (not stamp(start) or not stamp(end) or stamp(start).year != stamp(end).year):
            continue
        n = (number(inp)+number(out)) if role==2 else 0
        if n or role==1:
            source.add(ts or start,sid,n,model,sub=sub,kind='明细' if ts else '会话汇总',uid=key,text=text if ts else None,
                       parts=split_usage(inp,out) if n and inp is not None and out is not None else None)

def claw(folder):
    for f in (home/folder/'agents').glob('*/sessions/*.jsonl'):
        cwd = ''
        for o in records(f):
            if o.get('type') == 'session':
                cwd = o.get('cwd')
            m = o.get('message') or {}
            if m.get('role') not in ('user','assistant'):
                continue
            u = m.get('usage') or {}
            n = number(u.get('totalTokens')) or sum(number(u.get(k)) for k in ('input','output','cacheRead','cacheWrite'))
            source.add(o.get('timestamp') or m.get('timestamp'),f.stem,n,m.get('model'),cwd,
                       text=content_text(m.get('content')) if m.get('role')=='user' else None,
                       uid=m.get('responseId') or (f.stem,o.get('id') or o.get('timestamp')))

def deepseek():
    for f in (home/'.deepseek/sessions').glob('*.json'):
        for o in records(f):
            m = o.get('metadata') or {}
            if not m.get('message_count') and not m.get('total_tokens'):
                continue
            start,end=stamp(m.get('created_at')),stamp(m.get('updated_at'))
            if year and start and end and start.year != end.year:
                source.errors['跨年汇总已排除'] += 1
                continue
            for msg in o.get('messages') or []:
                if msg.get('role')=='user':
                    source.detail.prompt(m.get('created_at'),f.stem,content_text(msg.get('content')),first=True)
            source.add(m.get('created_at'),f.stem,m.get('total_tokens'),m.get('model'),m.get('workspace'),kind='会话汇总',uid=f.stem)

def qoder():
    db = support/'Qoder/SharedClientCache/cache/db/local.db'
    for sid,ts,role,u in rows(db,'select session_id,gmt_create,role,token_info from chat_message'):
        if role not in ('user','assistant'):
            continue
        info = parse(u) if u else {}
        source.add(ts,sid,number(info.get('prompt_tokens'))+number(info.get('completion_tokens')))

def craft():
    for f in (home/'.craft-agent/workspaces').glob('*/sessions/*/session.jsonl'):
        for o in records(f):
            if o.get('type') in ('user','assistant'):
                source.add(o.get('timestamp'),f.parent.name)

def goose():
    for sid,ts,end,n in rows(home/'.local/share/goose/sessions/sessions.db',
                       'select id,created_at,updated_at,accumulated_total_tokens from sessions'):
        if year and stamp(ts) and stamp(end) and stamp(ts).year!=stamp(end).year:
            source.errors['跨年汇总已排除'] += 1
            continue
        source.add(ts,sid,n,kind='会话汇总')

def codepilot():
    for sid,ts in rows(home/'.codepilot/codepilot.db',"select session_id,created_at from messages where role='user'"):
        source.add(ts,sid)

def cline():
    for folder in [home/'.cline/data/tasks',support/'Code/User/globalStorage/saoudrizwan.claude-dev/tasks',
                   support/'Code/User/globalStorage/rooveterinaryinc.roo-cline/tasks']:
        for f in folder.glob('*/ui_messages.json'):
            source.files.add(f)
            for m in json.loads(f.read_bytes()):
                if m.get('say') != 'api_req_started':
                    continue
                u = parse(m.get('text'))
                n = sum(number(u.get(k)) for k in ('tokensIn','tokensOut','cacheWrites','cacheReads'))
                source.add(m.get('ts'),f.parent.name,n,uid=(f.parent.name,m.get('ts')))

def overlay(db, sql):
    for sid,ts in rows(db,sql):
        source.add(ts,sid)

def proxy_entries(keys):
    for (app,day),items in ledger.items():
        if app not in keys:
            continue
        dt=stamp(day)
        if not dt or (year and dt.year!=year):
            continue
        for model,parts,cost in items:
            yield Entry(dt.date().isoformat(),model_name(model),sum(parts),parts if min(parts)>=0 else None,cost)

def apply_usage(entries):
    for e in entries:
        source.add(e.day,None,e.tokens,e.model,kind='历史日汇总',parts=e.parts)
        source.detail.metrics['addedTokens']+=e.tokens
        if source.key=='api':
            if e.usd:
                source.detail.metrics['costUSD']+=float(e.usd)
            elif e.parts:
                add_parts(source.detail.billing[None],e.model,e.parts)
            else:
                add_parts(source.detail.billing[None],e.model,(e.tokens-e.tokens//5,e.tokens//5,0,0))

def codex_with_proxy():
    codex()
    if args.no_codex_proxy:
        return
    entries=list(proxy_entries({'codex'}))
    if entries:
        source.files.add(home/'.cc-switch/cc-switch.db')
        native=[(d,source.detail.model_days[d],v['snapshot']) for d,v in source.days.items()]
        apply_usage(reconcile(entries,native,'codex',diagnosis,by_app=True))

def api_usage():
    # This reader runs last. All selected workbenches have already been counted.
    native=[(d['date'],d['models'],d.get('snapshot',0)) for s in sources for d in s['daily']]
    gateway=list(proxy_entries({'openai','gpt','chatgpt'}))
    if gateway:
        source.files.add(home/'.cc-switch/cc-switch.db')
        apply_usage(reconcile(gateway,native,'gateway',diagnosis))
        native.extend((d,models,0) for d,models in source.detail.model_days.items())
    source.files.update(args.usage+args.independent_usage)
    apply_usage(reconcile(imports,native,'import',diagnosis))
    if independent:
        n=sum(e.tokens for e in independent)
        diagnosis['independent']=dict(observed=n,added=n,overlap=0)
        source.detail.metrics['independentTokens']=n
        apply_usage(independent)

REGISTRY = [
 ('codex','Codex','优先取每轮累计值的增量。历史线程按创建日和索引模型归档，含独立子线程。'+('' if args.no_codex_proxy else 'CC Switch 只补充差额。'),codex_with_proxy),
 ('antigravity','Antigravity','每个会话只读一份 transcript，按步骤去重。含检查点、缓存读取和本机 T3 的 Antigravity 记录。',antigravity),
 ('claude','Claude Code','按消息 ID 合并内容块。明细缺失的日期使用 CC Switch 的 Claude 日汇总。',claude),
 ('gemini','Gemini CLI','使用本地聊天记录和 CC Switch 的 Gemini 缺失日汇总，跳过无用量的 a2a-server 占位记录。',gemini),
 ('cursor','Cursor','读取编辑器本地消息计数，缺少日期时仅使用起止年份一致的会话索引。',cursor),
 ('opencode','OpenCode','合并 SQLite 与旧版 JSON 消息，按消息 ID 去重。',opencode),
 ('zcode','ZCode','读取会话消息中的总量，跳过重复的请求表与轮次表。',lambda:opencode(True)),
 ('deepseek','DeepSeek','使用本机 CLI 会话汇总，按创建日归档。',deepseek),
 ('qoder','Qoder','使用聊天消息中的输入和输出计数。',qoder),
 ('openclaw','OpenClaw','按智能体会话中的回复 ID 去重。',lambda:claw('.openclaw')),
 ('qclaw','QClaw','只计有明确用量的回复，保留缺少计数的会话日期。',lambda:claw('.qclaw')),
 ('goose','Goose','会话索引，优先取累计用量。',goose),
 ('cline','Cline / Roo Code','只计任务内 API 请求的结构化用量。',cline),
 ('craft','Craft Agents','本地会话活动，调用底层模型的用量可能重叠。',craft),
 ('codepilot','CodePilot','本地会话活动，底层 SDK 用量可能重叠。',codepilot),
 ('t3','T3 Code','转接多个工作台，仅列有用户消息的线程。',lambda:overlay(home/'.t3/userdata/statev2.sqlite',
     "select thread_id,created_at from orchestration_v2_projection_messages where role='user'")),
 ('vscode','VS Code Agent Host','本地代理索引，可能与提供方日志重复。',lambda:overlay(support/'Code/User/globalStorage/agent-host.db',
     'select session_uri,start_time from sessions')),
 ('api','API 用量','CC Switch 的 OpenAI 记录及指定导出文件。默认按日期和模型系列补差，独立用量单列相加。',api_usage),
]
# Presence alone is never counted as activity.
DETECT = {'ChatGPT':'com.openai.chat','Claude Desktop':'Claude','Trae':'Trae','Windsurf':'Windsurf',
          'CodeBuddy':'CodeBuddy','Kimi':'Kimi','Grok Bot':'Grok Bot','QoderWork':'QoderWork',
          'Gemini 桌面版':'com.google.GeminiMacOS','Warp':'dev.warp.Warp-Stable','Copilot':str(home/'.copilot')}
selected = {a.strip().lower() for a in args.source.split(',')}
unknown = selected - {'all'} - {r[0] for r in REGISTRY}
if unknown:
    parser.error('未知来源，可选 '+','.join(r[0] for r in REGISTRY))
sources, skipped = [], []
diagnosis={}
stats=Counter()
if (args.usage or args.independent_usage) and not selected.intersection({'all','api'}):
    parser.error('导入用量需要选择 all 或在 --source 中加入 api')
try:
    imports,independent=read_exports(args.usage,args.independent_usage,year,stamp,stats)
except (OSError,ValueError,TypeError,OverflowError,RecursionError,csv.Error):
    parser.error('请检查每份用量文件的 UTF-8 编码、格式、请求编号冲突和所选年份的有效用量。原文件未上传。')
if stats:
    diagnosis['files']=dict(stats)
loaded=read_ledger(home)
ledger=loaded[1]
for key,name,note,reader in REGISTRY:
    if 'all' not in selected and key not in selected:
        continue
    source = Source(key,name,note)
    try:
        reader()
    except (OSError,ValueError,TypeError,AttributeError,IndexError,KeyError) as exc:
        source.errors['读取中断 '+type(exc).__name__] += 1
    if source.days:
        sources.append(source.summary())
        for row in sources[-1]['daily']:
            if row['tokens'] != sum(row['models'].values()):
                raise ValueError('日汇总与模型分布不一致')
    elif key=='api' and not source.errors:
        reason='用量已由其他来源覆盖' if source.files else '没有导入用量文件或可识别的网关记录'
        skipped.append(dict(name=name,reason=reason))
    else:
        skipped.append(dict(name=name,reason='、'.join(source.errors) or ('所选时段缺少可用记录' if source.files else '未发现匹配的本地日志')))
if 'all' in selected:
    for name,p in DETECT.items():
        if (support/p).exists():
            skipped.append(dict(name=name,reason='检测到本地目录，当前没有独立用量适配器'))
    if not any(x['name']=='ChatGPT' for x in skipped):
        skipped.append(dict(name='ChatGPT',reason='网页与桌面端没有接入可核验的 Token 用量'))
account(sources,home,online=not (custom or args.offline_prices),loaded=loaded)
for item in sources:
    item['detail'].pop('_unpriced',None)
sources.sort(key=lambda s:-s['tokens'])
measured = [s for s in sources if s['tokens']]
if not sources:
    print(json.dumps(skipped,ensure_ascii=False),file=sys.stderr)
    sys.exit(3)
days = defaultdict(Counter)
models,projects,quality=Counter(),Counter(),Counter()
for s in measured:
    for d in s['daily']:
        if d['tokens']:
            days[d['date']].update({k:v for k,v in d.items() if k not in ('date','models')})
    for counter,items in [(models,s['models']),(projects,s['projects'])]:
        counter.update({i['name']:i['tokens'] for i in items})
    quality.update(s['quality'])
if not measured:
    for s in sources:
        for d in s['daily']:
            days[d['date']]['tokens']=0
daily=[dict(date=k,**v) for k,v in sorted(days.items())]
totals=dict(tokens=sum(quality.values()),sessions=sum(s['sessions'] for s in measured),
            subagentRuns=sum(s['subagents'] for s in measured),subTokens=sum(d.get('subTokens',0) for d in daily),
            activeDays=len(daily),longestStreak=streak(days),firstDay=daily[0]['date'],lastDay=daily[-1]['date'],
            projects=len(projects)-int('目录未标明' in projects))
assert totals['tokens']==sum(x['tokens'] for x in daily)==sum(models.values())==sum(projects.values())==sum(s['tokens'] for s in sources)
meta=dict(source='multi',schema='ai-wrapped/multi-v3',demo=False,year=year,generatedAt=datetime.now(timezone.utc).isoformat(),
          tz=datetime.now().astimezone().tzname(),sources=sources,skipped=skipped,reconciliation=diagnosis)
result=dict(meta=meta,totals=totals,daily=daily,quality=quality,models=ranks(models),projects=ranks(projects))
# Apply the same disclosure rules as the HTML builder before any disk write.
safe = subprocess.run([os.environ.get('WRAPPED_NODE','node'),str(Path(__file__).with_name('privacy.mjs'))],
                      input=json.dumps(result).encode(),stdout=subprocess.PIPE,check=True)
result=json.loads(safe.stdout)
args.out.parent.mkdir(exist_ok=True,parents=True)
with args.out.open('w',encoding='utf-8') as fp:
    json.dump(result,fp,ensure_ascii=False,indent=1)
print(json.dumps(dict(totals=totals,quality=quality,models=result['models'][:4],
      sources=[{k:s[k] for k in ('name','sessions','subagents','tokens','errors','quality','files')} for s in sources],
      reconciliation=diagnosis,skipped=[s['name'] for s in skipped]),ensure_ascii=False,indent=1))
