"""Read only accounting columns. A cost source never contributes extra usage."""
from collections import Counter, defaultdict
from contextlib import closing
from decimal import Decimal, InvalidOperation
import sqlite3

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
    # Preserve unknown rates. Match the exact local model, including the version.
    if not prices or len(parts)!=4 or any(n<0 for n in parts):
        return ZERO
    if any(n and not rate for n,rate in zip(parts,prices)):
        return ZERO
    return sum(n*(r or ZERO) for n,r in zip(parts,prices))/1000000

def account(sources,home):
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
                cols='app_type,model,input_tokens,output_tokens,cache_read_tokens,cache_creation_tokens'
                for table in ('usage_daily_rollups','proxy_request_logs'):
                    if table not in tables:
                        continue
                    keys={r[1] for r in db.execute('pragma table_info('+table+')')}
                    daily=table=='usage_daily_rollups'
                    if not (set(cols.split(','))|{'date' if daily else 'created_at'})<=keys:
                        continue
                    when='date' if daily else "date(case when created_at>1e11 then created_at/1000 else created_at end,'unixepoch','localtime')"
                    charge='total_cost_usd' if 'total_cost_usd' in keys else 'NULL'
                    valid="app_type in ('claude','gemini','codex')" if daily else "app_type='codex'"
                    if not daily and 'status_code' in keys:
                        valid+=' and status_code between 200 and 299'
                    # The proxy archives requests as day totals. Prefer archives on overlapping days.
                    archived=set(ledger)
                    for day,key,m,i,o,r,w,c in db.execute(f'select {when},{cols},{charge} from {table} where {valid}'):
                        if (key,day) in archived or not day:
                            continue
                        try:
                            i,o,r,w=(int(n or 0) for n in (i,o,r,w))
                        except (ValueError,TypeError,OverflowError):
                            continue
                        if min(i,o,r,w)<0:
                            continue
                        parts=(i if key=='claude' else i-r-w,o,r,w)
                        if sum(parts)>0:
                            ledger[key,day].append((m,parts,amount(c) or ZERO))
        except sqlite3.Error:
            for s in sources:
                if s['tokens']:
                    s['errors']['本机计价数据读取不完整']=1
    for s in sources:
        if not s['tokens']:
            continue
        key=s['id']
        detail=s['detail']
        metrics=detail['metrics']
        # Idempotent when revalidating an already enriched snapshot.
        direct=amount(metrics.get('nativeUSD',metrics.get('costUSD') if not any(k in metrics for k in ('proxyUSD','historyUSD','estimateUSD')) else None)) or ZERO
        costs=Counter(nativeUSD=direct)
        days={d['date']:d for d in s['daily'] if d['tokens']}
        if key in ('claude','gemini','codex') and days:
            first,last=min(days),max(days)
            for (app,day),rows in ledger.items():
                if key!=app or not first<=day<=last:
                    continue
                if key=='codex':
                    # Independently itemised Codex invoices take precedence over any estimated usage.
                    if direct:
                        continue
                else:
                    d=days.get(day)
                    if not d or d.get('turns') or d.get('sessions'):
                        continue
                    observed=Counter()
                    for model,parts,_ in rows:
                        observed[model or '模型未标明']+=sum(parts)
                    if observed!=Counter(d['models']):
                        continue
                for model,parts,recorded in rows:
                    if recorded:
                        costs['proxyUSD' if key=='codex' else 'historyUSD']+=recorded
                    else:
                        costs['estimateUSD']+=estimate(parts,rates.get(model))
        if not direct and not any(costs.values()):
            for model,u in detail['modelUsage'].items():
                parts=[u.get(k,0) for k in ('in','out','cacheR','cacheW')]
                costs['estimateUSD']+=estimate(parts,rates.get(model))
        for k in ('costUSD','nativeUSD','historyUSD','proxyUSD','estimateUSD'):
            metrics.pop(k,None)
        if sum(costs.values())>0:
            metrics.update({k:float(v) for k,v in costs.items() if v>0})
            metrics['costUSD']=float(sum(costs.values()))
