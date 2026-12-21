"""Read user-selected API exports. Never serialize provider or request identifiers."""
from collections import Counter, defaultdict
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
import csv
import hashlib
import json
import re

SCRIPT_INTERFACE = "internal-module"
SCRIPT_INTERFACE_REASON = "Called by workbenches.py for offline usage reconciliation."

UNKNOWN = '模型未标明'
MAX_TOKENS = 10**13

def model_name(value):
    # Only a provider model identifier can leave the import boundary.
    name = str(value or '').strip().lower().rsplit('/',1)[-1]
    if 0 < len(name) <= 64 and re.fullmatch(
        r'(?:gpt|o[1-9]|claude|gemini|codex|glm|deepseek|qwen|kimi|minimax|mistral|llama|grok|doubao|sonnet|opus|haiku)(?:[._:-][a-z0-9]+)*',name
    ) and not re.search(r'(?:[a-z0-9]{24,}|sk-|bearer)',name):
        return name
    return UNKNOWN

def family(value):
    name = model_name(value)
    if name==UNKNOWN:
        return UNKNOWN
    key = re.split(r'[._:-]',name)[0]
    if key in ('gpt','codex') or re.fullmatch(r'o[1-9]',key):
        return 'gpt'
    if key in ('sonnet','opus','haiku'):
        return 'claude'
    return key

@dataclass(frozen=True)
class Entry:
    day: str
    model: str
    tokens: int
    parts: tuple = None
    usd: Decimal = None
    request: str = ''

def first(row,*keys):
    return next((row[k] for k in keys if row.get(k) not in ('',None)),None)

def integer(value):
    if value is None:
        return None
    s = str(value).strip()
    if not re.fullmatch(r'(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.0+)?',s):
        raise ValueError()
    n = int(s.split('.')[0].replace(',',''))
    if n>MAX_TOKENS:
        raise ValueError()
    return n

def entry(row,stamp):
    if not isinstance(row,dict):
        raise ValueError()
    usage = row.get('usage')
    if isinstance(usage,dict):
        row = {**row,**usage}
    d = {re.sub(r'[\s_-]+','',str(k).lower()):v for k,v in row.items()}
    status = first(d,'statuscode','httpstatus')
    if status is not None and not 200<=int(status)<300:
        return None
    if str(d.get('success','')).lower() in ('false','0') or str(d.get('status','')).lower() in ('error','failed','failure','cancelled'):
        return None
    if re.fullmatch(r'\d{3}',str(d.get('status',''))) and not 200<=int(d['status'])<300:
        return None
    when = first(d,'date','day','starttime','starttimeiso','timestamp','createdat','created','time','日期','时间','请求时间')
    dt = stamp(when)
    if not dt or dt.year<1970:
        raise ValueError()
    model = model_name(first(d,'model','modelname','modelid','模型','模型名称'))
    total = integer(first(d,'totaltokens','tokens','tokencount','总tokens','总token','总用量'))
    inp = integer(first(d,'inputtokens','prompttokens','输入tokens','输入token','提示tokens'))
    out = integer(first(d,'outputtokens','completiontokens','输出tokens','输出token','补全tokens'))
    details = first(d,'inputtokensdetails','prompttokensdetails')
    cache = integer(first(d,'inputcachedtokens','cachedinputtokens','cachedtokens','cachereadtokens','cachereadinputtokens','缓存读取tokens'))
    if cache is None and isinstance(details,dict):
        cache = integer(details.get('cached_tokens'))
    cache = cache or 0
    write = integer(first(d,'cachecreationinputtokens','cachecreationtokens','cachewriteinputtokens')) or 0
    parts = None
    if inp is not None and out is not None:
        # OpenAI includes cached input. Anthropic's separate cache fields are additive.
        separate = 'cachereadinputtokens' in d or 'cachecreationinputtokens' in d
        if total is None:
            total = inp + out + (cache+write if separate else 0)
        if total==inp+out and inp>=cache+write:
            parts=(inp-cache-write,out,cache,write)
        elif total==inp+out+cache+write:
            parts=(inp,out,cache,write)
    if total is None or total>MAX_TOKENS or (inp is not None and out is not None and total<inp+out):
        raise ValueError()
    if not total:
        return None
    usd = first(d,'costusd','totalcostusd','amountusd')
    if usd is not None:
        try:
            usd = Decimal(str(usd))
            if not usd.is_finite() or not 0<=usd<=10**10:
                usd = None
        except InvalidOperation:
            usd = None
    rid = first(d,'requestid','responseid','请求id')
    if not rid and isinstance(usage,dict):
        rid = d.get('id')
    return Entry(dt.date().isoformat(),model,total,parts,usd,str(rid or '').strip())

def rows(path):
    with path.open(encoding='utf-8-sig',newline='') as fp:
        if path.suffix.lower()=='.csv':
            yield from csv.DictReader(fp,strict=True)
            return
        if path.suffix.lower()=='.jsonl':
            for line in fp:
                if line.strip():
                    yield json.loads(line)
            return
        if path.suffix.lower()!='.json':
            raise ValueError()
        payload=json.load(fp)
        if isinstance(payload,dict):
            payload=payload.get('data',[payload])
            if isinstance(payload,dict):
                payload=payload.get('items',payload.get('list',[payload]))
        if not isinstance(payload,list):
            raise ValueError()
        for row in payload:
            if isinstance(row,dict) and isinstance(row.get('results'),list):
                for item in row['results']:
                    if isinstance(item,dict):
                        yield {**item,'start_time':row.get('start_time',row.get('date'))}
                    else:
                        yield None
            else:
                yield row

def read_exports(files,independent,year,stamp,stats):
    """Merge overlapping summary files by maximum per day/series, requests by ID."""
    digests=set()
    seen={}
    totals={}
    identified=[]
    extra=[]
    for add,paths in [(False,files),(True,independent)]:
        for path in paths:
            path=path.expanduser()
            if not path.is_file():
                raise ValueError()
            digest=hashlib.sha256()
            with path.open('rb') as fp:
                for buf in iter(lambda:fp.read(1024*1024),b''):
                    digest.update(buf)
            if digest.digest() in digests:
                stats['duplicateFiles']+=1
                continue
            digests.add(digest.digest())
            groups=defaultdict(list)
            valid=0
            for row in rows(path):
                try:
                    item=entry(row,stamp)
                except (ValueError,InvalidOperation,TypeError,OverflowError):
                    stats['invalid']+=1
                    continue
                if not item:
                    stats['ignored']+=1
                    continue
                if year and not item.day.startswith(str(year)+'-'):
                    stats['outOfRange']+=1
                    continue
                valid+=1
                if item.request:
                    if item.request in seen:
                        if item!=seen[item.request]:
                            raise ValueError()
                        stats['duplicateRows']+=1
                        continue
                    seen[item.request]=item
                    (extra if add else identified).append(item)
                elif add:
                    extra.append(item)
                else:
                    groups[item.day,family(item.model)].append(item)
            if not valid:
                raise ValueError()
            for key,entries in groups.items():
                if key in totals:
                    stats['overlapGroups']+=1
                if sum(x.tokens for x in entries)>sum(x.tokens for x in totals.get(key,())):
                    totals[key]=entries
    detailed=defaultdict(list)
    for item in identified:
        detailed[item.day,family(item.model)].append(item)
    for key,entries in detailed.items():
        if key in totals:
            stats['overlapGroups']+=1
        if sum(x.tokens for x in entries)>=sum(x.tokens for x in totals.get(key,())):
            totals[key]=entries
    return [item for group in totals.values() for item in group],extra

def reconcile(entries,native,channel,stats,by_app=False):
    """Subtract each native token at most once, even with multiple proxy aliases.

    Use a separate annual reserve for Codex snapshots whose actual usage date
    is unknown. A partial match has no defensible split or dollar attribution.
    """
    by_day=defaultdict(Counter)
    snapshots=Counter()
    for day,models,snapshot in native:
        if by_app:
            snapshots[day[:4]]+=snapshot
            by_day[day]['*']+=sum(models.values())-snapshot
        else:
            for name,n in models.items():
                by_day[day][family(name)]+=n
    info=Counter()
    remaining=[]
    for item in sorted(entries,key=lambda e:(e.day,family(e.model)==UNKNOWN,e.model)):
        day=item.day
        info['observed']+=item.tokens
        n=item.tokens
        key='*' if by_app else family(item.model)
        keys=[key]
        if not by_app:
            if key==UNKNOWN:
                keys.extend(sorted(k for k in by_day[day] if k!=UNKNOWN))
            else:
                keys.append(UNKNOWN)
        for k in keys:
            used=min(n,by_day[day][k])
            by_day[day][k]-=used
            n-=used
            if not n:
                break
        if n:
            remaining.append((item,n))
    result=[]
    for item,n in remaining:
        year=item.day[:4]
        used=min(n,snapshots[year])
        snapshots[year]-=used
        info['snapshot']+=used
        n-=used
        if n:
            info['added']+=n
            if n!=item.tokens:
                info['partial']+=n
                item=Entry(item.day,item.model,n)
            result.append(item)
    if entries:
        info['overlap']=info['observed']-info['added']
        stats[channel]=dict(info)
    return result
