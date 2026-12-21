"""Offline end-to-end accounting tests. No real accounts, logs, or uploads."""
import json
from pathlib import Path
import sqlite3
import subprocess
import tempfile

root=Path(__file__).resolve().parents[1]
ts='2026-06-14T12:00:00'
secret='PRIVATE_EXPORT_TEST'
with tempfile.TemporaryDirectory() as tmp:
    home=Path(tmp)
    out=home/'report.json'
    def run(*args,bad=False):
        p=subprocess.run(['node',root/'scripts/extract.mjs','--home',home,'--year','2026','--out',out,*args],
                         text=True,capture_output=True)
        assert secret not in p.stdout+p.stderr
        if bad:
            assert p.returncode==2,p
            return
        assert not p.returncode,p.stderr
        assert secret not in out.read_text()
        obj=json.loads(out.read_text())
        total=obj['totals']['tokens']
        assert sum(m['tokens'] for m in obj['models'])==sum(d['tokens'] for d in obj['daily'])==total
        assert sum(s['tokens'] for s in obj['meta']['sources'])==total
        return obj
    def totals(*args):
        return run(*args)['totals']['tokens']
    def source(x,key):
        return next(s for s in x['meta']['sources'] if s['id']==key)
    daily=home/'a.csv'
    daily.write_text('\ufeffdate,model,input_tokens,output_tokens,input_cached_tokens,project_id\n'
                     '2026-06-14,openai/gpt-5.4,190000000,10000000,120000000,'+secret+'\n'
                     '2025-06-14,gpt-5,50,10,0,\n'
                     'bad,unknown,1,2,0,\n')
    x=run('--usage',daily)
    assert x['totals']['tokens']==200_000_000 and x['totals']['sessions']==0
    assert x['meta']['reconciliation']['files']==dict(invalid=1,outOfRange=1)
    assert source(x,'api')['detail']['modelUsage']['gpt-5.4']['in']==70_000_000
    assert totals('--usage',daily,'--usage',daily)==200_000_000
    api=home/'openai.json'
    api.write_text(json.dumps({'object':'page','data':[{'object':'bucket','start_time':ts,'results':[
        dict(model='gpt-5.4',input_tokens=190_000_000,input_cached_tokens=120_000_000,
             output_tokens=10_000_000,api_key_id=secret,user_id=secret,project_id=secret)]}]}))
    assert totals('--usage',api,'--usage',daily)==200_000_000
    lines=home/'export.jsonl'
    event=dict(created_at=ts,model_name='gpt-5',prompt_tokens=190,completion_tokens=10,request_id=secret)
    lines.write_text(''.join(json.dumps(r)+'\n' for r in (event,event,{**event,'status_code':500})))
    assert totals('--usage',lines)==200
    nested=home/'response.json'
    nested.write_text(json.dumps(dict(model='gpt-5',created=ts,id=secret,usage=dict(
        input_tokens=100,output_tokens=40,input_tokens_details=dict(cached_tokens=70)))))
    assert totals('--usage',nested)==140
    nested.write_text(json.dumps(dict(model='claude-sonnet-4',created=ts,usage=dict(
        input_tokens=100,output_tokens=40,cache_read_input_tokens=70,cache_creation_input_tokens=5))))
    assert totals('--usage',nested)==215
    sessions=home/'.codex/sessions'
    sessions.mkdir(parents=True)
    (sessions/'a.jsonl').write_text(''.join(json.dumps(v)+'\n' for v in [
        dict(type='session_meta',timestamp=ts,payload=dict(id='a',timestamp=ts)),
        dict(type='turn_context',timestamp=ts,payload=dict(model='gpt-5')),
        dict(type='event_msg',timestamp=ts,payload=dict(type='token_count',info=dict(total_token_usage=dict(total_tokens=80_000_000))))]))
    assert totals()==80_000_000
    x=run('--usage',api)
    assert x['totals']['tokens']==200_000_000 and source(x,'api')['tokens']==120_000_000
    assert 'split' not in source(x,'api')['detail']['metrics']
    assert totals('--independent-usage',daily)==280_000_000
    assert totals('--source','api','--usage',daily)==200_000_000
    assert totals('--usage',lines)==80_000_000
    bad=home/'bad.csv'
    bad.write_text('date,model,total_tokens\n2026-06-14,gpt-5,-1\n')
    run('--usage',bad,bad=True)
    run('--source','codex','--usage',api,bad=True)
    run('--usage',home/'not-on-disk.csv',bad=True)
    (home/'.cc-switch').mkdir()
    db=home/'.cc-switch/cc-switch.db'
    with sqlite3.connect(db) as con:
        con.executescript("""
        create table usage_daily_rollups(app_type,date,model,input_tokens,output_tokens,cache_read_tokens,cache_creation_tokens,total_cost_usd);
        insert into usage_daily_rollups values ('codex','2026-06-14','gpt-5',190000000,10000000,120000000,0,42);
        create table proxy_request_logs(app_type,created_at,model,input_tokens,output_tokens,total_cost_usd,status_code,request_id);
        insert into proxy_request_logs values ('codex',strftime('%s','2026-06-14 12:00','utc'),'gpt-5',190000000,10000000,42,200,'a');
        insert into proxy_request_logs values ('codex',strftime('%s','2026-06-15 12:00','utc'),'gpt-5',900,100,11,500,'bad');
        """)
    x=run('--usage',daily)
    assert x['totals']['tokens']==200_000_000
    assert source(x,'codex')['detail']['metrics']['costUSD']==42
    assert x['meta']['reconciliation']['codex']['added']==120_000_000
    assert x['meta']['reconciliation']['import']['overlap']==200_000_000
    assert totals('--no-codex-proxy')==80_000_000
    with sqlite3.connect(db) as con:
        con.executescript("""delete from usage_daily_rollups;
        insert into proxy_request_logs select * from proxy_request_logs;
        insert into proxy_request_logs values ('openai',strftime('%s','2026-06-15 12:00','utc'),'gpt-5',100,50,1,200,'new');
        """)
    x=run()
    assert x['totals']['tokens']==200_000_150 and source(x,'api')['tokens']==150
    assert totals('--source','codex')==200_000_000
    (sessions/'a.jsonl').unlink()
    assert totals()==200_000_150
    print('PASS · API 导入、缓存、脱敏、CC Switch、失败请求、去重、差额与独立账户')
