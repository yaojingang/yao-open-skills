"""Offline regression. Native, proxy and daily reports describe overlapping usage."""
import json, sqlite3, tempfile, subprocess
from pathlib import Path
root=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as tmp:
    home=Path(tmp)
    for name in ['.claude/projects/a','.cc-switch','.codex/sessions','.zcode/cli/db']:
        (home/name).mkdir(parents=True)
    def write(name,rows):
        (home/name).write_text(''.join(json.dumps(x)+'\n' for x in rows))
    ts='2026-02-01T12:00:00'
    write('.claude/projects/a/x.jsonl',[
      dict(type='assistant',sessionId='x',timestamp=ts,message=dict(id='a',model='claude',usage=dict(input_tokens=50))),
      dict(type='cost-state',timestamp=ts,totalCostUSD=1.2),dict(type='cost-state',timestamp=ts,totalCostUSD=1)])
    write('.codex/sessions/one.jsonl',[dict(type='session_meta',timestamp=ts,payload=dict(id='a',timestamp=ts)),
        dict(type='event_msg',timestamp=ts,payload=dict(type='token_count',info=dict(total_token_usage=dict(total_tokens=100))))])
    with sqlite3.connect(home/'.cc-switch/cc-switch.db') as db:
        db.executescript("""
        create table usage_daily_rollups(app_type,date,model,input_tokens,output_tokens,cache_read_tokens,cache_creation_tokens,total_cost_usd);
        insert into usage_daily_rollups values
        ('claude','2026-02-01','claude',100,0,0,0,99),('claude','2026-02-02','claude',40,3,50,7,'2.4'),
        ('gemini','2026-02-01','gemini',90,10,70,0,'0'),('gemini','2025-02-01','gemini',99,0,0,0,'99'),
        ('codex','2026-02-01','gpt',70,5,20,0,'0.20');
        create table proxy_request_logs(app_type,created_at,model,input_tokens,output_tokens,cache_read_tokens,cache_creation_tokens,total_cost_usd,status_code);
        insert into proxy_request_logs values ('codex',strftime('%s','2026-02-01 12:00','utc'),'gpt',70,5,20,0,'0.20',200);
        create table model_pricing(model_id,input_cost_per_million,output_cost_per_million,cache_read_cost_per_million,cache_creation_cost_per_million);
        insert into model_pricing values ('gemini','1','3','0.5','0');
        """)
    with sqlite3.connect(home/'.zcode/cli/db/db.sqlite') as db:
        db.executescript("""create table message(id, session_id, time_created, data);create table session(id,directory,parent_id);
        insert into message values ('msg','s','2026-02-01T12:00:00','{"modelId":"glm-demo","role":"assistant","tokens":{"input":10,"output":2}}');""")
    out=home/'out.json'
    subprocess.run(['node',root/'scripts/extract.mjs','--home',home,'--year','2026','--out',out],check=True,stdout=subprocess.DEVNULL)
    d=json.loads(out.read_text())
    apps={s['id']:s for s in d['meta']['sources']}
    assert apps['zcode']['models'][0]['name']=='glm-demo'
    assert d['totals']['tokens']==362
    def m(k):return apps[k]['detail']['metrics']
    assert abs(m('claude')['costUSD']-3.6)<1e-9
    assert m('claude')['historyUSD']==2.4
    assert m('codex')['costUSD']==.2 and apps['codex']['tokens']==100
    assert m('gemini')['estimateUSD']==.000085
    assert 'costUSD' not in m('zcode')
    print('PASS models, distinct billing sources, zero/missing amounts, cache, overlap, year')
