"""Synthetic source, privacy, and regression checks. No real configuration required."""
import json
import sqlite3
import subprocess
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
secret = 'PRIVATE_CONTENT_NOT_FOR_EXPORT'
ts = '2026-01-07T12:00:00'
with tempfile.TemporaryDirectory() as directory:
    home = Path(directory)
    def write(name, *items):
        p = home/name
        p.parent.mkdir(parents=True,exist_ok=True)
        p.write_text(''.join(json.dumps(i)+'\n' for i in items))
        return p

    def extract(*extra,expected=0):
        out = home/'report.json'
        proc = subprocess.run(['node',root/'scripts/extract.mjs','--home',home,'--year','2026','--out',out,*extra],
                              capture_output=True,text=True)
        assert proc.returncode == expected, proc.stderr
        if expected == 0:
            assert secret not in out.read_text()+proc.stdout
            return json.loads(out.read_text())

    extract(expected=3)
    def counter(ts,n):
        return dict(type='event_msg',timestamp=ts,payload=dict(type='token_count',info=dict(total_token_usage=dict(total_tokens=n))))
    meta=dict(type='session_meta',payload=dict(id='a',cwd='/path/proj',timestamp=ts))
    events=[meta,counter(ts,50),counter(ts,50),counter(ts,130),
            dict(type='token_usage_record',timestamp=ts,payload=dict(usage=dict(total_tokens=130)))]
    write('.codex/sessions/2026/a.jsonl',*events)
    write('.codex/archived_sessions/a.jsonl',*events)
    write('.codex/sessions/b.jsonl',dict(type='session_meta',payload=dict(id='b')),
          counter('2025-12-31T11:00:00',100),counter(ts,121))
    with sqlite3.connect(home/'.codex/state_5.sqlite') as db:
        db.executescript("""create table threads(id,created_at,updated_at,tokens_used,model,cwd,source);
        insert into threads values ('a',1767800000,1767800100,130,'test','/path/proj','vscode'),
          ('child',1767800000,1767800100,22,'agent','/path/proj','{"subagent":{}}'),
          ('cross',1751000000,1767800100,900,'foo','/path','cli');""")
    step=dict(type='PLANNER_RESPONSE',step_index=1,created_at=ts,input_tokens=12,output_tokens=4,
              cache_read_tokens=7,content=secret)
    for file in ['transcript','transcript_full','chunks/log']:
        write('.gemini/antigravity/brain/x/.system_generated/logs/'+file+'.jsonl',step,step)
    msg=dict(type='assistant',timestamp=ts,message=dict(id='c',model='claude',content=secret,usage=dict(input_tokens=9,output_tokens=3)))
    write('.claude/projects/test/c.jsonl',msg,msg)
    (home/'.cc-switch').mkdir()
    with sqlite3.connect(home/'.cc-switch/cc-switch.db') as db:
        db.executescript("""create table usage_daily_rollups(app_type,date,model,input_tokens,output_tokens,cache_read_tokens,cache_creation_tokens);
        insert into usage_daily_rollups values ('claude','2026-01-07','c',999,0,0,0),('claude','2026-01-09','c',5,1,2,1),
        ('gemini','2026-01-09','g',10,1,8,0),('codex','2026-01-09','x',888,0,0,0);""")
    write('.qclaw/agents/main/sessions/one.jsonl',dict(timestamp=ts,message=dict(role='user',content=secret)))
    with_proxy=extract()
    assert with_proxy['meta']['reconciliation']['codex']==dict(observed=888,added=866,snapshot=22,partial=866,overlap=22)
    assert with_proxy['totals']['tokens']==228+866
    r=extract('--no-codex-proxy')
    assert {s['id']:s['tokens'] for s in r['meta']['sources']}==dict(codex=173,antigravity=23,claude=21,gemini=11,qclaw=0)
    assert r['totals']['tokens']==228 and r['totals']['subTokens']==22
    assert r['totals']['activeDays']==2
    assert extract('--source','codex,claude','--no-codex-proxy')['totals']['tokens']==194
    assert extract('--source','qclaw')['totals']['tokens']==0
    extract('--source','unsupported',expected=2)
    print('PASS · 年度边界、快照回退、重复记录、子线程、缓存、活动、隔离筛选、隐私')
    r=extract('--source','codex,antigravity,claude,gemini')
    src={s['id']:s for s in r['meta']['sources']}
    assert src['antigravity']['detail']['metrics']['split']==23
    assert src['claude']['detail']['metrics']['split']==21
    assert src['gemini']['detail']['metrics']['split']==11
    assert sum(src['codex']['detail']['hourTurns'])==3
    steps=[dict(type='USER_INPUT',step_index=i,created_at=ts,
                content='<USER_REQUEST>生成年度报告</USER_REQUEST><ADDITIONAL_METADATA>'+secret+'</ADDITIONAL_METADATA>') for i in (1,2)]
    step.update(step_index=3,tool_calls=[dict(name='edit_file',args=dict(Path='"/private/example.ts"'))])
    write('.gemini/antigravity/brain/x/.system_generated/logs/transcript.jsonl',*steps,step)
    d=extract('--source','antigravity')['meta']['sources'][0]['detail']
    assert sum(map(sum,d['hourWeek']))==2 and sum(d['hourTurns'])==1
    assert d['terms']['words'] and sum(d['terms']['tasks'].values())==2
    assert d['hist']['langs']=={'TypeScript':1}
    assert '/private/' not in json.dumps(d) and '生成年度报告' not in json.dumps(d,ensure_ascii=False)
    print('PASS · 九章数据、工具字段、分词、附加元数据排除')
