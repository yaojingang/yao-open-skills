"""Read only accounting columns. A cost source never contributes extra usage."""
from collections import Counter, defaultdict
from contextlib import closing
from decimal import Decimal, InvalidOperation
import sqlite3
from official_prices import Prices, normalize

SCRIPT_INTERFACE = "internal-module"
SCRIPT_INTERFACE_REASON = "Imported by workbenches.py to aggregate local cost records."

ZERO=Decimal(0)
def amount(v):
    try:
        n=Decimal(str(v))
        if n.is_finite() and ZERO<=n<=Decimal('1e13'):
            return n
    except (InvalidOperation, ValueError, TypeError):
        pass
    return None

def estimate(parts,prices):
    if not prices or len(parts)!=4 or any(n<0 for n in parts):
        return ZERO
    if any(n and not rate for n,rate in zip(parts,prices)):
        return ZERO
    return sum(n*(r or ZERO) for n,r in zip(parts,prices))/1000000

def read_ledger(home):
    issues=Counter()
    path=home/'.cc-switch'/'cc-switch.db'
    rates,ledger={},defaultdict(list)
    if path.is_file():
        try:
            with closing(sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True,timeout=2)) as db:
                db.execute('PRAGMA query_only=ON')
                db.execute('PRAGMA trusted_schema=OFF')
                tables={t[0] for t in db.execute("select name from sqlite_master where type='table'")}
                if 'model_pricing' in tables:
                    cols='model_id,input_cost_per_million,output_cost_per_million,cache_read_cost_per_million,cache_creation_cost_per_million'
                    if set(cols.split(','))<={r[1] for r in db.execute('pragma table_info(model_pricing)')}:
                        rates={m:tuple(map(amount,row)) for m,*row in db.execute('select '+cols+' from model_pricing')}
                for table in ('usage_daily_rollups','proxy_request_logs'):
                    if table not in tables:
                        continue
                    keys={r[1] for r in db.execute('pragma table_info('+table+')')}
                    daily=table=='usage_daily_rollups'
                    if not {'app_type','input_tokens','output_tokens','date' if daily else 'created_at'}<=keys:
                        issues['CC Switch 表结构不兼容']+=1
                        continue
                    fields=('model','input_tokens','output_tokens','cache_read_tokens','cache_creation_tokens')
                    cols='lower(app_type),'+','.join(k if k in keys else 'NULL' for k in fields)
                    # SQLite compares a TEXT epoch as greater than any number.
                    when='date' if daily else """case
                      when created_at glob '????-??-??*' then date(created_at,'localtime')
                      when cast(created_at as real)>1e11 then date(cast(created_at as real)/1000,'unixepoch','localtime')
                      when cast(created_at as real)>0 then date(cast(created_at as real),'unixepoch','localtime') end"""
                    charge='total_cost_usd' if 'total_cost_usd' in keys else 'NULL'
                    valid="lower(app_type) in ('claude','gemini','codex','openai','gpt','chatgpt')" if daily else "lower(app_type) in ('codex','openai','gpt','chatgpt')"
                    if not daily and 'status_code' in keys:
                        valid+=' and cast(status_code as integer) between 200 and 299'
                    # The proxy archives requests as day totals. Prefer archives on overlapping days.
                    archived=set(ledger)
                    request='request_id' if not daily and 'request_id' in keys else 'NULL'
                    seen=set()
                    for day,key,m,i,o,r,w,c,rid in db.execute(f'select {when},{cols},{charge},{request} from {table} where {valid}'):
                        if (key,day) in archived or not day or (rid and (key,rid) in seen):
                            continue
                        try:
                            i,o,r,w=(int(n or 0) for n in (i,o,r,w))
                        except (ValueError,TypeError,OverflowError):
                            continue
                        if min(i,o,r,w)<0:
                            continue
                        parts=(i if key=='claude' else i-r-w,o,r,w)
                        if sum(parts)>0 and (min(parts)>=0 or amount(c)):
                            if rid:
                                seen.add((key,rid))
                            ledger[key,day].append((m,parts,amount(c) or ZERO))
        except sqlite3.Error:
            issues['CC Switch 数据库读取不完整']+=1
    return rates,ledger,issues

def account(sources,home,online=True,audit=None,loaded=None):
    rates,ledger,issues=loaded if loaded is not None else read_ledger(home)
    prices=Prices(rates,online)
    for s in sources:
        if s['tokens']:
            s["errors"].update(issues)
            bill(s,ledger,prices,audit)
    return prices

FIELDS=('in','out','cacheR','cacheW')
EMPTY=('','unknown','模型未标明','auto','default')
DEFAULTS={'cursor':'composer','antigravity':'gemini-4-neon',
          'gemini':'gemini-3-flash-preview','claude':'claude-sonnet-5.5','zcode':'glm',
          'deepseek':'deepseek-v4-pro'}

def add_parts(store,model,parts):
    for i,n in enumerate(parts):
        store[model][i]+=n

def by_model():
    return defaultdict(lambda:[0,0,0,0])

def bill(s,ledger,prices,audit):
    key=s['id']
    detail=s['detail']
    metrics=detail['metrics']
    direct=amount(metrics.get('nativeUSD',metrics.get('costUSD') if not any(
        k in metrics for k in ('proxyUSD','historyUSD','estimateUSD')) else None)) or ZERO
    costs=Counter(nativeUSD=direct)
    models=Counter({m['name']:m['tokens'] for m in s['models']})
    dominant=next((m for m,_ in models.most_common() if normalize(m) not in EMPTY),DEFAULTS.get(key))
    known=by_model()
    for m,u in detail['modelUsage'].items():
        add_parts(known,m,[u.get(k,0) for k in FIELDS])
    covered=Counter()
    samples=by_model()
    pending=by_model()
    days={d['date']:d for d in s['daily'] if d['tokens']}
    if key in ('claude','gemini','codex') and days and not (key=='codex' and direct):
        first,last=min(days),max(days)
        for (app,day),rows in ledger.items():
            if key!=app or not first<=day<=last:
                continue
            if key!='codex':
                d=days.get(day)
                if not d or d.get('turns') or d.get('sessions'):
                    continue
                observed=Counter()
                for m,parts,_ in rows:
                    observed[m or '模型未标明']+=sum(parts)
                if observed!=Counter(d['models']):
                    continue
            for m,parts,recorded in rows:
                m=m or '模型未标明'
                covered[m]+=sum(parts)
                if min(parts)>=0:
                    add_parts(samples,m,parts)
                if recorded:
                    costs['proxyUSD' if key=='codex' else 'historyUSD']+=recorded
                else:
                    add_parts(pending,m,parts)

    def charge(model,parts,origin):
        name=dominant if normalize(model) in EMPTY else model
        if name=='codex-auto-review':
            name='gpt-5.3-codex'
        if not name or name.endswith('-free'):
            return
        target,rates,kind=prices.lookup(name)
        if rates:
            inp,out,hit,write=rates
            rates=(inp,out,hit or inp,write or inp)
        value=estimate(parts,rates)
        costs['estimateUSD']+=value
        if audit is not None:
            audit.append(dict(source=key,model=model,reference=target,kind=kind,origin=origin,
                              tokens=float(sum(parts)),usd=float(value)))
    for m,parts in pending.items():
        charge(m,parts,'ledger')

    # Fresh readers can isolate unpaid messages or complete unpaid session trees.
    missing=detail.get('_unpriced')
    if missing is not None:
        for m,parts in missing.items():
            charge(m,parts,'unpaid')
    elif not direct:
        # Proxy day boundaries and model names can differ. Cap the sum of model
        # residuals by the overall gap, including unmatched proxy aliases.
        gaps=models-covered
        budget=max(0,s['tokens']-sum(covered.values()))
        population=[sum(p[i] for table in (samples,known) for p in table.values()) for i in range(4)]
        # Preserve measured splits first. Distribute any cross-model overlap
        # across the remaining total-only estimates, with a nonnegative budget.
        measured={}
        for m,n in gaps.items():
            data=known[m]
            if key!='codex' and covered[m]:
                data=[max(0,x-y) for x,y in zip(data,samples[m])]
            measured[m]=(min(n,sum(data)),data)
        for mode in ('detail','summary'):
            counts={m:used if mode=='detail' else gaps[m]-used for m,(used,_) in measured.items()}
            total=sum(counts.values())
            if not total or not budget:
                continue
            factor=min(Decimal(1),Decimal(budget)/total)
            for m,n in counts.items():
                if not n:
                    continue
                data=measured[m][1]
                pattern=data if mode=='detail' else next(
                    p for p in (samples[m],data,population,[4,1,0,0]) if sum(p))
                charge(m,[factor*n*x/sum(pattern) for x in pattern],mode)
            budget-=min(total,budget)

    for k in ('costUSD','nativeUSD','historyUSD','proxyUSD','estimateUSD'):
        metrics.pop(k,None)
    if sum(costs.values())>0:
        metrics.update({k:float(v) for k,v in costs.items() if v>0})
        metrics['costUSD']=float(sum(costs.values()))
